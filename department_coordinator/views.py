from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from base.models import FacultyResponsibility, User
from base.permissions import ROLES, DepartmentScopedMixin, HasRole
from student.models import (
    Student,
    AcademicAttendanceSemester,
    AcademicPerformanceSemester,
    StudentOffer,
)
from program_coordinator_api.models import TrainingPerformanceCategory
from .utils import validate_upload_file, importExcelAndReturnJSON
from django.db import models,transaction
from django.db.models import Avg, Count, Q, Max
from .serializers import DepartmentStudentSerializer
from rest_framework.views import APIView
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.authentication import SessionAuthentication, BasicAuthentication
from internship_api.models import InternshipAcceptance
import pandas as pd
import statistics
import re
import os
import traceback
from django.contrib.auth.hashers import make_password
from base.error_utils import safe_error_payload

DEFAULT_SEED_PASSWORD = os.getenv("DEFAULT_SEED_PASSWORD", "tcet@1234")
DEFAULT_STUDENT_PASSWORD_HASH = make_password(DEFAULT_SEED_PASSWORD)

def _extract_department_from_uid(uid):
    """Extract department code from UID like '24-AI&DSA01-28' -> 'AI&DSA'."""
    parts = str(uid).strip().split("-")
    if len(parts) >= 2:
        # The middle part usually contains dept code + number, e.g. 'AI&DSA01' or 'ITC70'
        middle = parts[1]
        # Strip trailing digits to get the department prefix
        dept = re.sub(r'\d+$', '', middle)
        return dept if dept else middle
    return "Unknown"


_DEPT_ALIAS_GROUPS = [
    {"COMP", "CMPN", "COMPUTER", "COMPUTER ENGINEERING"},
    {"IT", "INFT", "INFORMATION TECHNOLOGY"},
    {"AI&DS", "AIDS", "AI-DS"},
    {"AI&ML", "AIML", "AI-ML"},
    {"E&TC", "EXTC", "ELECTRONICS", "ELECTRONICS & TELECOMMUNICATION"},
    {"MECH", "MECHANICAL"},
    {"CS&E", "CSE"},
    {"E&CS", "ECS"},
]


def _expand_dept_variants(department):
    clean = str(department or "").strip().upper()
    if not clean:
        return set()
    for group in _DEPT_ALIAS_GROUPS:
        if clean in group:
            return set(group)
    return {clean}


def _dept_matches(candidate_dept, coordinator_dept):
    cand = str(candidate_dept or "").strip().upper()
    if not cand:
        return False
    for variant in _expand_dept_variants(coordinator_dept):
        if (
            cand == variant
            or cand.startswith(f"{variant}-")
            or cand.startswith(f"{variant} ")
        ):
            return True
    return False


def _uid_matches_department(uid, coordinator_dept):
    uid_dept = _extract_department_from_uid(uid)
    if not uid_dept or uid_dept == "Unknown":
        return True
    uid_upper = uid_dept.strip().upper()
    # Strip trailing division letters only when prefix length matches known variant + 1..2 alpha division chars
    for variant in _expand_dept_variants(coordinator_dept):
        if uid_upper == variant or uid_upper.startswith(f"{variant}-"):
            return True
        if (
            uid_upper.startswith(variant)
            and 0 < len(uid_upper) - len(variant) <= 2
            and uid_upper[len(variant):].isalpha()
        ):
            return True
    return False


def _get_or_create_student(uid, department):
    """Get an existing student by UID or create a new User + Student record."""
    try:
        return Student.objects.get(uid=uid)
    except Student.DoesNotExist:
        # Build a placeholder email from the UID
        safe_uid = uid.lower().replace("&", "").replace(" ", "")
        email = f"{safe_uid}@student.tcet.ac.in"
        # Create the User with pre-computed hashed password to avoid timeouts
        user, _ = User.objects.get_or_create(
            email=email,
            defaults={
                "full_name": uid,
                "role": "student",
                "password": DEFAULT_STUDENT_PASSWORD_HASH,
            },
        )
        student = Student.objects.create(
            user=user,
            uid=uid,
            department=department,
        )
        return student


from rest_framework.pagination import PageNumberPagination
from rest_framework.generics import ListAPIView

class StandardResultsSetPagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = 'page_size'
    max_page_size = 100

class DepartmentStudentDataView(DepartmentScopedMixin, ListAPIView):
    permission_classes = [HasRole.of(*ROLES.DEPARTMENT)]
    serializer_class = DepartmentStudentSerializer
    pagination_class = StandardResultsSetPagination

    def get_queryset(self):
        # Scoping is the permission layer's job now (T-10); it fails closed
        # when the coordinator has no department assigned.
        queryset = self.scope_to_department(Student.objects.all()).select_related(
            'user'
        ).prefetch_related(
            'academic_performance',
            'academic_attendance',
            'resume__activities_and_achievements',
            'student_offers__company',
            'student_offers__job_offer',
            'applied_companies__company',
            'applied_companies__job_offer',
            'applied_companies__application',
            'training_performance',
            'internship_offer_acceptance',
        ).order_by('uid')

        # Advanced search filter
        student_uid = self.request.query_params.get("uid")
        if student_uid:
            queryset = queryset.filter(uid__icontains=student_uid)
            
        batch = self.request.query_params.get("batch") or self.request.query_params.get("year")
        if batch:
            queryset = queryset.filter(batch=batch)

        return queryset
class AttendanceViewSet(DepartmentScopedMixin, viewsets.ViewSet):
    permission_classes = [HasRole.of(*ROLES.DEPARTMENT)]

    @staticmethod
    def _evaluate_academic_rows(records, department, value_field):
        """Parse and validate all rows against department ownership and required fields."""
        if not records:
            return {
                "columns": [],
                "rows": [],
                "valid_rows": [],
                "valid_count": 0,
                "mismatch_count": 0,
                "invalid_count": 0,
                "errors": ["Uploaded file contains no data rows."],
                "mismatched_details": [],
                "students_map": {},
            }

        columns = list(records[0].keys())
        required_cols = {"uid", "semester", value_field}
        missing_cols = sorted(col for col in required_cols if col not in columns)
        if missing_cols:
            return {
                "columns": columns,
                "rows": [],
                "valid_rows": [],
                "valid_count": 0,
                "mismatch_count": 0,
                "invalid_count": len(records),
                "errors": [f"Missing required column(s): {', '.join(missing_cols)}"],
                "mismatched_details": [],
                "students_map": {},
            }

        uids = [str(r.get("uid")).strip() for r in records if r.get("uid") is not None and str(r.get("uid")).strip()]
        students_map = {
            student.uid: student
            for student in Student.objects.filter(uid__in=uids)
        }

        evaluated_rows = []
        valid_rows = []
        mismatched_details = []
        errors = []
        valid_count = 0
        mismatch_count = 0
        invalid_count = 0

        for idx, record in enumerate(records, start=2):
            raw_uid = record.get("uid")
            uid = str(raw_uid).strip() if raw_uid is not None else ""
            semester = record.get("semester")
            raw_val = record.get(value_field)
            row_dept_raw = record.get("department") or record.get("branch")
            row_dept = str(row_dept_raw).strip() if row_dept_raw is not None and str(row_dept_raw).strip() else None

            row_status = "valid"
            reason = ""

            if not uid or semester is None or str(semester).strip() == "" or raw_val is None or str(raw_val).strip() == "":
                row_status = "invalid"
                reason = f"Missing required uid, semester, or {value_field}."
                invalid_count += 1
            else:
                # Validate numeric value
                try:
                    numeric_val = float(raw_val)
                except (TypeError, ValueError):
                    numeric_val = None
                    row_status = "invalid"
                    reason = f"Invalid numeric value for {value_field}: '{raw_val}'."
                    invalid_count += 1

                if row_status == "valid":
                    existing_student = students_map.get(uid)
                    existing_dept = (
                        (existing_student.department or "").strip()
                        if existing_student
                        else ""
                    )
                    if row_dept and not _dept_matches(row_dept, department):
                        row_status = "department_mismatch"
                        reason = f"Row department '{row_dept}' does not match your department '{department}'."
                    elif (
                        existing_student
                        and existing_dept
                        and existing_dept.upper() != "UNKNOWN"
                        and not _dept_matches(existing_dept, department)
                    ):
                        row_status = "department_mismatch"
                        reason = (
                            f"Student '{uid}' belongs to '{existing_dept}', "
                            f"not '{department}'."
                        )
                    elif (not existing_student or not existing_dept or existing_dept.upper() == "UNKNOWN") and not _uid_matches_department(uid, department):
                        extracted = _extract_department_from_uid(uid)
                        row_status = "department_mismatch"
                        reason = (
                            f"UID '{uid}' belongs to '{extracted}', "
                            f"not '{department}'."
                        )

                    if row_status == "department_mismatch":
                        mismatch_count += 1
                        detail = f"Row {idx} ({uid}: {reason})"
                        mismatched_details.append(detail)
                    else:
                        valid_count += 1
                        valid_rows.append(
                            {
                                "uid": uid,
                                "semester": str(semester).strip(),
                                "value": numeric_val,
                            }
                        )

            evaluated_rows.append(
                {
                    "row_number": idx,
                    "uid": uid or "—",
                    "semester": str(semester).strip() if semester is not None else "—",
                    value_field: raw_val,
                    "department": (
                        row_dept
                        or (students_map[uid].department if uid in students_map else _extract_department_from_uid(uid))
                    ),
                    "status": row_status,
                    "reason": reason,
                }
            )

        if mismatched_details:
            preview_list = "; ".join(mismatched_details[:5])
            extra = (
                f" (+{len(mismatched_details) - 5} more)"
                if len(mismatched_details) > 5
                else ""
            )
            errors.append(
                f"Department mismatch: You are only permitted to upload records for '{department}'. {preview_list}{extra}"
            )

        return {
            "columns": columns,
            "rows": evaluated_rows,
            "valid_rows": valid_rows,
            "valid_count": valid_count,
            "mismatch_count": mismatch_count,
            "invalid_count": invalid_count,
            "errors": errors,
            "mismatched_details": mismatched_details,
            "students_map": students_map,
        }

    def _handle_academic_upload(
        self,
        request,
        file_key,
        value_field,
        record_model,
        avg_target_field,
    ):
        department = self.get_scoped_department()
        if not department:
            return Response(
                {"error": "No department is assigned to your account."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        uploaded_file = request.FILES.get(file_key)
        is_valid_file, file_error = validate_upload_file(uploaded_file)
        if not is_valid_file:
            return Response({"error": file_error}, status=status.HTTP_400_BAD_REQUEST)

        is_preview = str(request.query_params.get("preview", "")).lower() == "true"

        try:
            records = importExcelAndReturnJSON(uploaded_file)
            evaluation = self._evaluate_academic_rows(records, department, value_field)

            if is_preview:
                return Response(
                    {
                        "preview": True,
                        "department": department,
                        "file_name": getattr(uploaded_file, "name", ""),
                        "file_size": getattr(uploaded_file, "size", 0),
                        "columns": evaluation["columns"],
                        "total_rows": len(records),
                        "valid_count": evaluation["valid_count"],
                        "mismatch_count": evaluation["mismatch_count"],
                        "invalid_count": evaluation["invalid_count"],
                        "can_import": (
                            evaluation["mismatch_count"] == 0
                            and evaluation["valid_count"] > 0
                            and not evaluation["errors"]
                        ),
                        "errors": evaluation["errors"],
                        "rows": evaluation["rows"][:200],
                    },
                    status=status.HTTP_200_OK,
                )

            if evaluation["errors"] or evaluation["mismatch_count"] > 0:
                return Response(
                    {
                        "error": evaluation["errors"][0]
                        if evaluation["errors"]
                        else "Upload rejected due to invalid rows."
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if not evaluation["valid_rows"]:
                return Response(
                    {"error": "No valid records found to import."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            students_map = evaluation["students_map"]
            valid_rows = evaluation["valid_rows"]

            with transaction.atomic():
                for row in valid_rows:
                    uid = row["uid"]
                    if uid not in students_map:
                        students_map[uid] = _get_or_create_student(uid, department)

                existing_records = record_model.objects.filter(
                    student__in=students_map.values()
                )
                record_map = {(r.student_id, r.semester): r for r in existing_records}

                to_create = []
                to_update = []
                updated_students = set()

                for row in valid_rows:
                    student = students_map[row["uid"]]
                    semester = row["semester"]
                    val = row["value"]

                    key = (student.id, semester)
                    if key in record_map:
                        rec = record_map[key]
                        if getattr(rec, value_field) != val:
                            setattr(rec, value_field, val)
                            to_update.append(rec)
                    else:
                        new_rec = record_model(
                            student=student,
                            semester=semester,
                            **{value_field: val},
                        )
                        to_create.append(new_rec)
                        record_map[key] = new_rec

                    updated_students.add(student)

                if to_create:
                    record_model.objects.bulk_create(to_create)
                if to_update:
                    record_model.objects.bulk_update(to_update, [value_field])

                if updated_students:
                    student_ids = [s.id for s in updated_students]
                    averages = (
                        record_model.objects.filter(student_id__in=student_ids)
                        .values("student_id")
                        .annotate(avg=models.Avg(value_field))
                    )
                    avg_map = {item["student_id"]: item["avg"] for item in averages}
                    students_to_update = []
                    for student in updated_students:
                        setattr(student, avg_target_field, avg_map.get(student.id, 0))
                        students_to_update.append(student)
                    Student.objects.bulk_update(students_to_update, [avg_target_field])

            return Response(
                {
                    "message": f"Data imported successfully ({len(valid_rows)} records for {department}).",
                    "imported_count": len(valid_rows),
                },
                status=status.HTTP_200_OK,
            )
        except Exception as e:
            return Response(safe_error_payload(e), status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=["post"])
    def upload_attendance(self, request):
        return self._handle_academic_upload(
            request=request,
            file_key="file_attendance",
            value_field="attendance",
            record_model=AcademicAttendanceSemester,
            avg_target_field="attendance",
        )

    @action(detail=False, methods=["post"])
    def upload_performance(self, request):
        return self._handle_academic_upload(
            request=request,
            file_key="file_performance",
            value_field="performance",
            record_model=AcademicPerformanceSemester,
            avg_target_field="cgpa",
        )

@api_view(['POST'])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.DEPARTMENT)])
def upload_inhouse_internship(request):
    # Was gated on merely *having* a FacultyResponsibility with a department,
    # so any faculty member could bulk-create internship acceptance records.
    # The role check is now declarative; this only resolves the scope.
    responsibility = FacultyResponsibility.objects.filter(user=request.user).first()
    department = responsibility.department if responsibility else None
    if not department and not request.user.is_superuser:
        return Response(
            {"error": "No department is assigned to your account."},
            status=status.HTTP_400_BAD_REQUEST
        )

    if 'file' not in request.FILES:
        return Response({'error': 'No file provided'}, status=status.HTTP_400_BAD_REQUEST)

    file = request.FILES['file']
    if not file.name.endswith('.csv'):
        return Response({'error': 'Only CSV files are allowed'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        # Read CSV file
        df = pd.read_csv(file)

        # Validate required columns
        required_columns = [
            'uid', 'year', 'type', 'stipend', 'is_verified', 'domain_name', 'total_hours', 'start_date', 'end_date'
        ]
        missing_columns = [col for col in required_columns if col not in df.columns]
        if missing_columns:
            return Response({
                'error': f'Missing required columns: {", ".join(missing_columns)}'
            }, status=status.HTTP_400_BAD_REQUEST)

        # Validate data types and formats
        try:
            df['start_date'] = pd.to_datetime(df['start_date'])
            df['end_date'] = pd.to_datetime(df['end_date'])
            df['stipend'] = pd.to_numeric(df['stipend'])
            df['total_hours'] = pd.to_numeric(df['total_hours'])
            df['is_verified'] = df['is_verified'].astype(str).str.lower().map({'true': True, 'false': False})
            if df['is_verified'].isnull().any():
                raise ValueError('is_verified must be true or false')
        except Exception as e:
            return Response({
                'error': f'Invalid data format: {str(e)}'
            }, status=status.HTTP_400_BAD_REQUEST)

        # Process each row
        success_count = 0
        error_rows = []

        with transaction.atomic():
            for index, row in df.iterrows():
                try:
                    student = Student.objects.get(uid=row['uid'])
                    # Match the department itself or any of its divisions
                    # ("IT" -> "IT" or "IT-A") the same way DepartmentScopedMixin
                    # does - a bare startswith("IT") would also admit "ITC".
                    student_department = (student.department or "").strip().lower()
                    dept_lower = department.strip().lower() if department else None
                    if dept_lower and student_department != dept_lower and not student_department.startswith(f"{dept_lower}-"):
                        error_rows.append({
                            'row': index + 2,
                            'error': f'Student {row["uid"]} does not belong to your department'
                        })
                        continue
                    InternshipAcceptance.objects.create(
                        student=student,
                        year=row['year'],
                        type=row['type'],
                        salary=float(row['stipend']),
                        is_verified=row['is_verified'],
                        domain_name=row['domain_name'],
                        total_hours=int(row['total_hours']),
                        start_date=row['start_date'],
                        completion_date=row['end_date'],
                        offer_type='in_house',
                        company_name="Inhouse"  # or set as needed
                    )
                    success_count += 1
                except Student.DoesNotExist:
                    error_rows.append({
                        'row': index + 2,
                        'error': f'Student with ID {row["uid"]} not found'
                    })
                except Exception as e:
                    error_rows.append({
                        'row': index + 2,
                        'error': str(e)
                    })

        return Response({
            'message': f'Successfully processed {success_count} records',
            'errors': error_rows if error_rows else None
        }, status=status.HTTP_200_OK)

    except Exception as e:
        return Response({
            'error': f'Error processing file: {str(e)}'
        }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

class DepartmentDashboardSummaryView(DepartmentScopedMixin, APIView):
    permission_classes = [HasRole.of(*ROLES.DEPARTMENT)]

    def get(self, request):
        try:
            department = self.get_scoped_department()
            students_qs = self.scope_to_department(Student.objects.all())
            batches = students_qs.values_list('batch', flat=True).distinct().order_by('-batch')

            summary_by_batch = {}
            all_batches_consent = []
            for batch in batches:
                batch_students = students_qs.filter(batch=batch)
                total_students = batch_students.count()

                if total_students == 0:
                    continue
                academic_and_consent_data = batch_students.aggregate(
                    total_students=Count('id'),
                    average_cgpa=Avg('cgpa'),
                    students_with_kt=Count('id', filter=Q(is_kt=True)),

                    consent_placement=Count('id', filter=Q(consent__startswith='placement')),
                    consent_higher_studies=Count('id', filter=Q(consent='Higher studies')),
                    consent_entrepreneurship=Count('id', filter=Q(consent='Entrepreneurship'))
                )
                placed_offers = StudentOffer.objects.filter(
                    student__in=batch_students,
                    status__in=['accepted', 'joined']
                )

                placed_student_ids = placed_offers.values_list('student_id', flat=True).distinct()
                actual_placed_count = len(placed_student_ids)
                salary_data = placed_offers.aggregate(
                    average_salary=Avg('salary'),
                    highest_salary=Max('salary')
                )
                salaries = list(placed_offers.values_list('salary', flat=True))
                median_salary = 0
                if salaries:
                    median_salary = statistics.median(salaries)
                internship_data = InternshipAcceptance.objects.filter(
                    student__in=batch_students
                ).aggregate(
                    total_internships=Count('id'),
                    in_house_internships=Count('id', filter=Q(offer_type='in_house')),
                    outhouse_internships=Count('id', filter=~Q(offer_type='in_house'))
                )
                training_data = TrainingPerformanceCategory.objects.filter(
                    performance__student__in=batch_students
                ).values(
                    'category_name'
                ).annotate(
                    average_marks=Avg('marks')
                ).order_by('category_name')

                training_stats = {
                    item['category_name']: round(item['average_marks'], 2)
                    for item in training_data if item['average_marks'] is not None
                }
                summary_by_batch[batch] = {
                    "total_students": total_students,
                    "average_cgpa": round(academic_and_consent_data['average_cgpa'] or 0, 2),
                    "students_with_kt": academic_and_consent_data['students_with_kt'],
                    "consent_breakdown": {
                        "placement": academic_and_consent_data['consent_placement'],
                        "higher_studies": academic_and_consent_data['consent_higher_studies'],
                        "entrepreneurship": academic_and_consent_data['consent_entrepreneurship'],
                    },
                    "placement_stats": {
                        "actual_placed_count": actual_placed_count,
                        "average_salary_lpa": round((salary_data['average_salary'] or 0) / 100000, 2),
                        "median_salary_lpa": round(median_salary / 100000, 2), # <-- Use Python variable
                        "highest_salary_lpa": round((salary_data['highest_salary'] or 0) / 100000, 2),
                    },
                    "internship_stats": {
                        "total_internships": internship_data['total_internships'],
                        "in_house": internship_data['in_house_internships'],
                        "outhouse": internship_data['outhouse_internships'],
                    },
                    "training_stats": training_stats
                }
            overall_consent = students_qs.values('consent').annotate(count=Count('id')).order_by()
            consent_chart_data = [{"name": item['consent'], "value": item['count']} for item in overall_consent]
            top_companies = self.scope_to_department(
                StudentOffer.objects.filter(status__in=['accepted', 'joined']),
                field="student__department",
            ).values('company__name').annotate(hires_count=Count('id')).order_by('-hires_count')[:10]

            company_chart_data = [{"company_name": item['company__name'], "hires": item['hires_count']} for item in top_companies]
            overall_training_stats = self.scope_to_department(
                TrainingPerformanceCategory.objects.all(),
                field="performance__student__department",
            ).values('category_name').annotate(
                average_marks=Avg('marks')
            ).order_by('category_name')

            overall_training_summary = {
                item['category_name']: round(item['average_marks'], 2)
                for item in overall_training_stats if item['average_marks'] is not None
            }
            response_data = {
                "department_name": department,
                "summary_by_batch": summary_by_batch,
                "overall_consent_summary": consent_chart_data,
                "overall_top_companies": company_chart_data,
                "overall_training_summary": overall_training_summary
            }

            return Response(response_data, status=status.HTTP_200_OK)

        except Exception as e:
            return Response(safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR)