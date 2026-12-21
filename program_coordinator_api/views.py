# views.py
import io
import json
import logging
from typing import List, Tuple
from .models import (
    AttendanceData,
    TrainingPerformance,
    TrainingPerformanceCategory,
)
from .serializers import (
    StudentAnalyticsSerializer,
)
import openpyxl
from django.db import connection, IntegrityError, DatabaseError, transaction
from django.db.models import Prefetch, Q, Count, Avg, Min, Max, StdDev
from django.http import JsonResponse, HttpResponse
from django.views.decorators.csrf import csrf_exempt
from rest_framework import status, viewsets, views
from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import MultiPartParser, FormParser
from django.utils import timezone
from rest_framework.authentication import SessionAuthentication, BasicAuthentication
from rest_framework.permissions import IsAuthenticated
from base.permissions import ROLES, DepartmentScopedMixin, HasRole, scope_queryset_to_department
from rest_framework.response import Response
from rest_framework.views import APIView
from datetime import datetime
from base.models import FacultyResponsibility, User
from base.error_utils import safe_error_payload
from student.models import (
    Student,
)

try:
    from .models import TrainingPerformance, TrainingPerformanceCategory
except Exception:
    TrainingPerformance = None
    TrainingPerformanceCategory = None

logger = logging.getLogger(__name__)

TRAINING_CONFIG = {
    "Aptitude": [
        "Arithmetic",
        "Logical Reasoning",
        "Probability",
        "Verbal Ability",
        "Verbal Reasoning",
    ],
    "Technical": ["OS", "DBMS", "DSA", "CN", "OOPS"],
    "Coding": ["Coding Marks"],
}

BASE_HEADERS = ["UID", "Full Name", "Branch"]


def _normalize_header(h):
    return str(h).strip() if h else ""


def _split_department_and_division(value):
    cleaned = str(value).strip() if value else ""
    if not cleaned:
        return "", "A"
    if "-" not in cleaned:
        return cleaned, "A"
    head, _, tail = cleaned.rpartition("-")
    if head and 1 <= len(tail) <= 2:
        return head, tail.upper()
    return cleaned, "A"


@csrf_exempt
@api_view(["GET"])
@permission_classes([HasRole.of(*ROLES.TRAINING_ALL)])
def download_training_template(request, training_type: str):
    training_type = str(training_type).strip()
    if training_type not in TRAINING_CONFIG:
        return JsonResponse(
            {
                "error": "Unknown training_type",
                "valid_types": list(TRAINING_CONFIG.keys()),
            },
            status=400,
        )

    headers = BASE_HEADERS + TRAINING_CONFIG[training_type]

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = f"{training_type}_Template"
    ws.append(headers)

    # sample data rows
    import random
    sample_rows = [
        ["101", "John Doe", "CMPN-A"] + [random.randint(60, 95) for _ in TRAINING_CONFIG[training_type]],
        ["102", "Jane Smith", "CMPN-B"] + [random.randint(60, 95) for _ in TRAINING_CONFIG[training_type]],
        ["103", "Alice Johnson", "IT-A"] + [random.randint(60, 95) for _ in TRAINING_CONFIG[training_type]],
        ["104", "Bob Brown", "EXTC-A"] + [random.randint(60, 95) for _ in TRAINING_CONFIG[training_type]],
        ["105", "Charlie Davis", "INFT-A"] + [random.randint(60, 95) for _ in TRAINING_CONFIG[training_type]],
    ]
    for row in sample_rows:
        ws.append(row)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    filename = f"training_template_{training_type}.xlsx"
    response = HttpResponse(
        output.read(),
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response


class UploadTrainingPerformanceView(APIView):
    permission_classes = [HasRole.of(*ROLES.TRAINING_ADMIN)]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, *args, **kwargs):
        training_type = request.POST.get("training_type")
        semester = request.POST.get("semester")
        date = request.POST.get("date")

        if not training_type:
            return Response(
                {"error": "training_type is required (Aptitude/Technical/Coding)."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not semester:
            return Response(
                {"error": "semester is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        semester = str(semester).strip()
        if semester.lower().startswith("sem ") and not semester.lower().startswith("semester "):
            sem_num = semester.split()[-1]
            semester = f"Semester {sem_num}"

        training_type = str(training_type).strip()
        if training_type not in TRAINING_CONFIG:
            return Response(
                {
                    "error": "Unknown training_type",
                    "valid_types": list(TRAINING_CONFIG.keys()),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        file = request.FILES.get("file")
        if not file:
            return Response(
                {"error": "No file uploaded."}, status=status.HTTP_400_BAD_REQUEST
            )

        expected_headers = BASE_HEADERS + TRAINING_CONFIG[training_type]

        try:
            wb = openpyxl.load_workbook(file, data_only=True)
            sheet = wb.active

            header_cells = next(
                sheet.iter_rows(min_row=1, max_row=1, values_only=False)
            )
            read_headers = [_normalize_header(c.value) for c in header_cells]
            read_headers_trim = read_headers[: len(expected_headers)]

            if read_headers_trim != expected_headers:
                return Response(
                    {
                        "error": "Invalid header format.",
                        "expected": expected_headers,
                        "found": read_headers_trim,
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            errors = []
            processed = created_student = updated_student = 0
            created_tp = updated_tp = created_cat = updated_cat = 0
            parsed_rows: List[dict] = []

            for row_idx, row in enumerate(
                sheet.iter_rows(min_row=2, values_only=True), start=2
            ):
                row_list = list(row)
                if len(row_list) < len(expected_headers):
                    row_list += [None] * (len(expected_headers) - len(row_list))

                uid, full_name, branch_div = row_list[:3]
                sub_vals = row_list[3 : 3 + len(TRAINING_CONFIG[training_type])]

                row_errs = []
                if not uid:
                    row_errs.append("UID is required.")
                if not full_name:
                    row_errs.append("Full Name is required.")
                if not branch_div:
                    row_errs.append("Branch is required.")

                sub_marks: List[Tuple[str, float]] = []
                for j, val in enumerate(sub_vals):
                    cat_name = TRAINING_CONFIG[training_type][j]
                    if val is None or str(val).strip() == "":
                        row_errs.append(f"Marks required for '{cat_name}'.")
                    else:
                        try:
                            m = float(val)
                            if m < 0 or m > 100:
                                row_errs.append(
                                    f"Marks out of range (0–100) for '{cat_name}'."
                                )
                            sub_marks.append((cat_name, m))
                        except Exception:
                            row_errs.append(f"Marks must be numeric for '{cat_name}'.")

                if row_errs:
                    errors.append({"row": row_idx, "errors": row_errs})
                else:
                    parsed_rows.append(
                        {
                            "row": row_idx,
                            "uid": str(uid).strip(),
                            "full_name": str(full_name).strip(),
                            "branch_div": str(branch_div).strip(),
                            "sub_marks": sub_marks,
                        }
                    )

            parsed_date = None
            if date:
                try:
                    date_str = str(date).strip()
                    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"):
                        try:
                            parsed_date = datetime.strptime(date_str, fmt).date()
                            break
                        except ValueError:
                            pass
                except Exception:
                    parsed_date = None

            uploader = request.user if request.user.is_authenticated else None

            with transaction.atomic():
                for item in parsed_rows:
                    uid = item["uid"]
                    full_name = item["full_name"]
                    branch_div = item["branch_div"]
                    dept, div = _split_department_and_division(branch_div)

                    student_obj = Student.objects.filter(uid=uid).first()
                    student_created = False

                    if student_obj:
                        updated_fields = []
                        if dept and student_obj.department != dept:
                            student_obj.department = dept
                            updated_fields.append("department")
                        if div and student_obj.division != div:
                            student_obj.division = div
                            updated_fields.append("division")
                        if updated_fields:
                            student_obj.save(update_fields=updated_fields)

                        if student_obj.user:
                            if full_name and student_obj.user.full_name != full_name:
                                student_obj.user.full_name = full_name
                                student_obj.user.save(update_fields=["full_name"])
                        else:
                            clean_uid = uid.lower().replace("-", "").replace("&", "")
                            user, _ = User.objects.get_or_create(
                                email=f"{clean_uid}@tcet.in",
                                defaults={"full_name": full_name, "role": "student"},
                            )
                            student_obj.user = user
                            student_obj.save(update_fields=["user"])
                    else:
                        clean_uid = uid.lower().replace("-", "").replace("&", "")
                        user, _ = User.objects.get_or_create(
                            email=f"{clean_uid}@tcet.in",
                            defaults={"full_name": full_name, "role": "student"},
                        )
                        student_obj = Student.objects.create(
                            user=user,
                            uid=uid,
                            department=dept or "IT",
                            division=div or "A",
                            academic_year="TE",
                        )
                        student_created = True

                    created_student += int(student_created)
                    updated_student += int(not student_created)

                    tp_defaults = {"uploaded_by": uploader}
                    if parsed_date:
                        tp_defaults["date"] = parsed_date

                    tp_obj, created_flag = TrainingPerformance.objects.update_or_create(
                        student=student_obj,
                        training_type=training_type,
                        semester=semester,
                        defaults=tp_defaults,
                    )
                    created_tp += int(created_flag)
                    updated_tp += int(not created_flag)
                    processed += 1

                    for cat_name, marks in item["sub_marks"]:
                        cat_obj, cat_created = (
                            TrainingPerformanceCategory.objects.update_or_create(
                                performance=tp_obj,
                                category_name=cat_name,
                                defaults={"marks": marks},
                            )
                        )
                        created_cat += int(cat_created)
                        updated_cat += int(not cat_created)

            resp = {
                "message": "Upload processed successfully.",
                "training_type": training_type,
                "semester": semester,
                "processed_rows": processed,
                "created_students": created_student,
                "updated_students": updated_student,
                "created_training_performance": created_tp,
                "updated_training_performance": updated_tp,
                "created_category_rows": created_cat,
                "updated_category_rows": updated_cat,
                "errors_count": len(errors),
                "errors": errors,
            }

            return Response(
                resp,
                status=status.HTTP_201_CREATED
                if len(errors) == 0
                else status.HTTP_207_MULTI_STATUS,
            )

        except openpyxl.utils.exceptions.InvalidFileException:
            return Response(
                {"error": "Invalid Excel file; cannot read."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except Exception as e:
            return Response(
                safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


@api_view(["GET"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.TRAINING_ADMIN)])
def get_attendance_data(request, table_name):
    try:
        valid_tables = [
            "attendance_data",
            "another_table",
        ]  # Add valid table names here
        if table_name not in valid_tables:
            return JsonResponse({"error": "Invalid table name"}, status=400)

        batch_param = request.query_params.get("batch") or request.query_params.get("year")
        params = []
        if batch_param:
            query = f"""
                SELECT batch, late, name, present, program_name, session, timestamp, uid, year
                FROM {table_name}
                WHERE batch = %s
            """
            params.append(batch_param)
        else:
            query = f"""
                SELECT batch, late, name, present, program_name, session, timestamp, uid, year
                FROM {table_name}
            """

        with connection.cursor() as cursor:
            cursor.execute(query, params)
            rows = cursor.fetchall()
            # Convert the rows into a list of dictionaries
            columns = [col[0] for col in cursor.description]
            result = [dict(zip(columns, row)) for row in rows]

        return JsonResponse(result, safe=False)

    except Exception as e:
        return JsonResponse(safe_error_payload(e), status=500)


@api_view(["POST"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.TRAINING_ADMIN)])
def save_branch_attendance(request, table_name):
    if request.method == "POST":
        try:
            # Validate table_name to prevent SQL injection
            valid_tables = [
                "batch_attendance",
                "another_batch_table",
            ]  # Add valid table names here
            if table_name not in valid_tables:
                return JsonResponse({"error": "Invalid table name"}, status=400)

            branch_data = request.data.get("branchData")
            if not branch_data:
                return JsonResponse({"error": "No data provided"}, status=400)

            for batch in branch_data:
                batch_name = batch["batch"]
                program_name = batch["program_name"]
                year = batch["year"]
                total_students = batch.get("totalStudents", 0)
                total_present = batch.get("totalPresent", 0)
                total_absent = batch.get("totalAbsent", 0)
                total_late = batch.get("totalLate", 0)

                # Validate each session in batch
                for session, session_data in batch.items():
                    # Skip non-session fields
                    if session in [
                        "batch",
                        "program_name",
                        "year",
                        "totalStudents",
                        "totalPresent",
                        "totalAbsent",
                        "totalLate",
                    ]:
                        continue

                    # Ensure session data has a 'date'
                    if "date" not in session_data:
                        logger.warning(
                            f"Date is missing for session {session} in batch {batch_name}"
                        )
                        return JsonResponse(
                            {"error": f"Date is missing for session {session}"},
                            status=400,
                        )

                    # Get the date from session data
                    session_date = session_data.get("date")

                    # Format the session as "date - session"
                    session_name = f"{session_date} - {session}"

                    # Insert or update batch attendance via raw SQL
                    query = f"""
                        INSERT INTO {table_name} (batch, session, program_name, year, total_students, total_present, total_absent, total_late)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                        ON DUPLICATE KEY UPDATE
                            total_students = VALUES(total_students),
                            total_present = VALUES(total_present),
                            total_absent = VALUES(total_absent),
                            total_late = VALUES(total_late)
                    """
                    try:
                        with connection.cursor() as cursor:
                            cursor.execute(
                                query,
                                (
                                    batch_name,
                                    session_name,  # Use the formatted session name
                                    program_name,
                                    year,
                                    total_students,
                                    total_present,
                                    total_absent,
                                    total_late,
                                ),
                            )
                    except Exception as e:
                        logger.exception(
                            "Error saving batch attendance for batch %s, session %s",
                            batch_name,
                            session_name,
                        )
                        return JsonResponse(safe_error_payload(e), status=500)

            return JsonResponse(
                {
                    "success": True,
                    "message": "Batch-wise attendance saved successfully!",
                }
            )

        except Exception as e:
            logger.exception("Unexpected error occurred while saving batch attendance")
            return JsonResponse(safe_error_payload(e), status=500)


@api_view(["GET"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.ANALYTICS)])
def get_avg_data(request, table_name):
    try:
        from student.models import Student
        from .models import AttendanceData, TrainingPerformance
        from django.db.models import Avg, Count, Q

        # 1. Fetch Students to map uid -> (Branch_Div, Year)
        # ROLES.ANALYTICS mixes department-owning roles (faculty,
        # program_coordinator, department_coordinator) with college-wide ones
        # (training_officer, principal) under one permission class. Scope the
        # former to their own department; `scope_queryset_to_department`
        # passes the latter through untouched (base/permissions.py).
        batch_param = request.query_params.get("batch") or request.query_params.get("year")
        students_qs = scope_queryset_to_department(Student.objects.all(), request.user)
        if batch_param:
            students_qs = students_qs.filter(batch=batch_param)
        students = students_qs.values('uid', 'department', 'division', 'batch')
        # AttendanceData.uid is free text with no FK to Student, joined here
        # in Python by string equality - normalize both sides so a stray
        # space or case difference from an uploaded sheet doesn't silently
        # drop the row.
        student_map = {
            s['uid'].strip().upper(): {
                'Branch_Div': f"{s['department']}-{s['division']}",
                'Year': s['batch']
            } for s in students if s['uid']
        }

        stats_map = {}

        # 2. Process Attendance Data
        att_aggs = AttendanceData.objects.values('uid', 'program_name').annotate(
            total=Count('id'),
            present=Count('id', filter=Q(present='Present'))
        )
        for att in att_aggs:
            uid = (att['uid'] or '').strip().upper()
            if uid not in student_map:
                continue

            branch_div = student_map[uid]['Branch_Div']
            year = student_map[uid]['Year']
            program = att['program_name']
            key = (branch_div, year, program)

            if key not in stats_map:
                stats_map[key] = {'att_total': 0, 'att_present': 0, 'perf_sum': 0, 'perf_count': 0}
            
            stats_map[key]['att_total'] += att['total']
            stats_map[key]['att_present'] += att['present']

        # 3. Process Performance Data
        perf_aggs = TrainingPerformance.objects.values('student__uid', 'training_type').annotate(
            avg_marks=Avg('categories__marks')
        ).filter(avg_marks__isnull=False)

        for perf in perf_aggs:
            uid = (perf['student__uid'] or '').strip().upper()
            if uid not in student_map:
                continue

            branch_div = student_map[uid]['Branch_Div']
            year = student_map[uid]['Year']
            program = perf['training_type']
            key = (branch_div, year, program)

            if key not in stats_map:
                stats_map[key] = {'att_total': 0, 'att_present': 0, 'perf_sum': 0, 'perf_count': 0}

            stats_map[key]['perf_sum'] += perf['avg_marks']
            stats_map[key]['perf_count'] += 1

        # 4. Format Result
        result = []
        for (branch_div, year, program), stats in stats_map.items():
            try:
                year_num = int(year)
            except (ValueError, TypeError):
                year_num = year

            avg_attendance = 0
            if stats['att_total'] > 0:
                avg_attendance = round((stats['att_present'] / stats['att_total']) * 100, 2)

            avg_performance = 0
            if stats['perf_count'] > 0:
                avg_performance = round(stats['perf_sum'] / stats['perf_count'], 2)

            if stats['att_total'] > 0 or stats['perf_count'] > 0:
                result.append({
                    "Branch_Div": branch_div,
                    "Year": year_num,
                    "Program_name": program,
                    "avg_attendance": avg_attendance,
                    "avg_performance": avg_performance
                })

        return JsonResponse(result, safe=False)

    except Exception as e:
        logger.exception("Failed to fetch average data")
        return JsonResponse(safe_error_payload(e), status=500)


@api_view(["POST"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.TRAINING_ADMIN)])
def update_attendance(request, table_name):
    if request.method == "POST":
        try:
            # Parse JSON data from request
            data = request.data
            uid = data.get("uid")
            session = data.get("session")
            new_status = data.get("new_status")

            if not uid or not session or new_status not in ["Present", "Absent"]:
                return JsonResponse({"error": "Invalid data provided"}, status=400)

            # Validate table_name to prevent SQL injection
            valid_tables = ["attendance_data"]
            if table_name not in valid_tables:
                return JsonResponse({"error": "Invalid table name"}, status=400)

            # Raw SQL query to update attendance
            query = f"""
                UPDATE {table_name}
                SET present = %s
                WHERE uid = %s AND session = %s
            """
            with connection.cursor() as cursor:
                cursor.execute(query, [new_status, uid, session])

            return JsonResponse(
                {"message": "Attendance updated successfully"}, status=200
            )
        except Exception as e:
            logger.exception("Failed to update attendance")
            return JsonResponse(safe_error_payload(e), status=500)
    else:
        return JsonResponse({"error": "Invalid HTTP method"}, status=405)


class CreateAttendanceRecord(APIView):
    permission_classes = [HasRole.of(*ROLES.TRAINING_DELIVERY)]

    def post(self, request, *args, **kwargs):
        data = request.data
        if not request.user.is_superuser:
            faculty = FacultyResponsibility.objects.filter(user=request.user).first()
            if not faculty or not faculty.program:
                return Response(
                    {"error": "Faculty is not assigned to any program"},
                    status=status.HTTP_403_FORBIDDEN,
                )

        # Validate required fields
        required_fields = [
            "phase",
            "semester",
            "year",
            "num_sessions",
            "num_days",
            "dates",
            "file_headers",
            "attendance_data",
        ]
        if not all(field in data for field in required_fields):
            return Response(
                {"error": "Missing required fields"}, status=status.HTTP_400_BAD_REQUEST
            )

        # Check if 'dates', 'file_headers', and 'attendance_data' are lists
        if (
            not isinstance(data["dates"], list)
            or not isinstance(data["file_headers"], list)
            or not isinstance(data["attendance_data"], list)
        ):
            return Response(
                {"error": "Dates, file_headers, and attendance_data must be lists"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Clean the 'attendance_data' to remove unnecessary fields
        cleaned_attendance_data = []
        attendance_objects = []
        now = timezone.now()

        for record in data["attendance_data"]:
            if "student_data" in record:
                student_data = record["student_data"]
                sessions_data = record.get("sessions", [])
                if isinstance(student_data, list) and len(student_data) == 3:
                    uid, name, batch = student_data[:3]
                    cleaned_attendance_data.append({"student_data": student_data, "sessions": sessions_data})
                    
                    # Create AttendanceData records for ORM queries
                    for day_idx, date_str in enumerate(data.get("dates", [])):
                        if day_idx < len(sessions_data):
                            day_sessions = sessions_data[day_idx]
                            for sess_idx, present_val in enumerate(day_sessions):
                                session_name = f"{date_str} - Session {sess_idx + 1}"
                                
                                if not present_val:
                                    present_val = "Absent"
                                
                                attendance_objects.append(
                                    AttendanceData(
                                        uid=uid,
                                        name=name,
                                        batch=batch,
                                        program_name=data.get("program_name"),
                                        year=data.get("year"),
                                        semester=data.get("semester"),
                                        session=session_name,
                                        present=present_val,
                                        late="Not Late",
                                        timestamp=now
                                    )
                                )
                else:
                    return Response(
                        {
                            "error": 'Each "student_data" entry must be a list with 3 elements (UID, Name, Batch)'
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
        
        if attendance_objects:
            AttendanceData.objects.bulk_create(attendance_objects)

        # Prepare the SQL insert statement for attendance record
        program_name = data["program_name"]
        year = data["year"]
        num_sessions = data["num_sessions"]
        semester = data["semester"]
        phase = data["phase"]
        num_days = data["num_days"]
        dates = json.dumps(data["dates"])  # Convert list to JSON string
        file_headers = json.dumps(data["file_headers"])  # Convert list to JSON string
        student_data = json.dumps(
            cleaned_attendance_data
        )  # Convert list of student data to JSON string

        # Create raw SQL insert query
        query = """
            INSERT INTO attendance_attendancerecord (
                program_name, year, num_sessions, num_days, dates, file_headers, student_data, semester, phase
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """

        # Execute the query using Django's connection cursor
        with connection.cursor() as cursor:
            cursor.execute(
                query,
                [
                    program_name,
                    year,
                    num_sessions,
                    num_days,
                    dates,
                    file_headers,
                    student_data,
                    semester,
                    phase,
                ],
            )

        # Get the ID of the newly inserted record
        record_id = cursor.lastrowid

        # Return success response with created record ID
        return Response(
            {
                "message": "Attendance record successfully created!",
                "record_id": record_id,
            },
            status=status.HTTP_201_CREATED,
        )


class StudentAnalyticsPagination(PageNumberPagination):
    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 200


def _department_filter_q(dept_value, field="department"):
    from reports.department_utils import get_db_department_variants

    cleaned = str(dept_value or "").strip()
    if not cleaned:
        return Q()
    q = Q()
    variants = set(get_db_department_variants(cleaned)) | {cleaned}
    for v in variants:
        v = str(v).strip()
        if not v:
            continue
        q |= Q(**{f"{field}__iexact": v}) | Q(**{f"{field}__istartswith": f"{v}-"})
    return q


def _normalize_sem_label(sem_value):
    text = str(sem_value or "").strip()
    if not text:
        return ""
    if text.lower().startswith("sem ") and not text.lower().startswith("semester "):
        return f"Semester {text.split()[-1]}"
    return text


class AnalyticsFilterOptionsView(DepartmentScopedMixin, views.APIView):
    """Returns real filter dropdown values scoped to the caller's department."""

    permission_classes = [HasRole.of(*ROLES.ANALYTICS)]

    def get(self, request, *args, **kwargs):
        students = self.scope_to_department(Student.objects.all())
        batches = sorted(
            {str(b).strip() for b in students.values_list("batch", flat=True) if b},
            reverse=True,
        )
        departments = sorted(
            {str(d).strip() for d in students.values_list("department", flat=True) if d}
        )
        perf_sems = {
            _normalize_sem_label(s)
            for s in TrainingPerformance.objects.filter(
                student__in=students
            ).values_list("semester", flat=True)
            if s
        }
        default_sems = [f"Semester {i}" for i in range(1, 9)]
        semesters = sorted(perf_sems | set(default_sems), key=lambda x: (
            int(x.split()[-1]) if x.split() and x.split()[-1].isdigit() else 99, x
        ))
        return Response(
            {
                "batches": batches,
                "departments": departments,
                "semesters": semesters,
            }
        )


class StudentAnalyticsViewSet(DepartmentScopedMixin, viewsets.ReadOnlyModelViewSet):
    permission_classes = [HasRole.of(*ROLES.ANALYTICS)]
    serializer_class = StudentAnalyticsSerializer
    pagination_class = StudentAnalyticsPagination

    def get_queryset(self):
        queryset = Student.objects.select_related("user").order_by("uid")

        # Department scoping lives in one place now (T-10). It fails closed:
        # a caller with no FacultyResponsibility sees nothing.
        queryset = self.scope_to_department(queryset)

        batch = (self.request.query_params.get("batch") or "").strip()
        department = (self.request.query_params.get("department") or "").strip()
        search = (self.request.query_params.get("search") or "").strip()
        if batch:
            queryset = queryset.filter(batch__iexact=batch)
        if department:
            queryset = queryset.filter(_department_filter_q(department, "department"))
        if search:
            queryset = queryset.filter(
                Q(uid__icontains=search)
                | Q(user__full_name__icontains=search)
                | Q(department__icontains=search)
            )
        queryset = queryset.prefetch_related(
            Prefetch(
                "training_performance",
                queryset=TrainingPerformance.objects.prefetch_related("categories"),
            )
        )
        return queryset

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        page = self.paginate_queryset(queryset)

        # Optimize by only getting attendance for students on the current page
        students_to_process = page if page is not None else queryset
        student_uids = [student.uid for student in students_to_process]

        attendance_query = AttendanceData.objects.filter(uid__in=student_uids)

        semester = _normalize_sem_label(request.query_params.get("semester"))
        if semester:
            attendance_query = attendance_query.filter(semester__iexact=semester)

        attendance_stats = attendance_query.values("uid").annotate(
            total_sessions=Count("id"),
            present_count=Count("id", filter=Q(present="Present")),
            late_count=Count("id", filter=Q(late="Late")),
        )

        attendance_map = {item["uid"]: item for item in attendance_stats}

        context = {
            "request": request,
            "attendance_map": attendance_map,
        }

        if page is not None:
            serializer = self.get_serializer(page, many=True, context=context)
            return self.get_paginated_response(serializer.data)

        serializer = self.get_serializer(queryset, many=True, context=context)
        return Response(serializer.data)


class AggregateAnalyticsView(DepartmentScopedMixin, views.APIView):
    permission_classes = [HasRole.of(*ROLES.ANALYTICS)]

    def get(self, request, *args, **kwargs):
        group_by = (request.query_params.get("group_by") or "batch").strip().lower()
        if group_by not in ("batch", "department", "semester"):
            group_by = "batch"

        batch_filter = (request.query_params.get("batch") or "").strip()
        dept_filter = (request.query_params.get("department") or "").strip()
        sem_filter = _normalize_sem_label(request.query_params.get("semester"))

        performance_qs = TrainingPerformance.objects.all()
        attendance_qs = AttendanceData.objects.all()

        # Department scoping (T-10)
        performance_qs = self.scope_to_department(performance_qs, field="student__department")
        scoped_student_uids = set(
            self.scope_to_department(Student.objects.all()).values_list("uid", flat=True)
        )
        attendance_qs = attendance_qs.filter(uid__in=scoped_student_uids)

        if batch_filter:
            performance_qs = performance_qs.filter(student__batch__iexact=batch_filter)
            attendance_qs = attendance_qs.filter(batch__iexact=batch_filter)
        if dept_filter:
            dept_q = _department_filter_q(dept_filter, "student__department")
            performance_qs = performance_qs.filter(dept_q)
            dept_uids = set(
                self.scope_to_department(Student.objects.all())
                .filter(_department_filter_q(dept_filter, "department"))
                .values_list("uid", flat=True)
            )
            attendance_qs = attendance_qs.filter(uid__in=dept_uids)
        if sem_filter:
            performance_qs = performance_qs.filter(semester__iexact=sem_filter)
            attendance_qs = attendance_qs.filter(semester__iexact=sem_filter)

        # Map attendance UIDs -> student department when grouping by department
        if group_by == "batch":
            perf_group_field = "student__batch"
            att_group_field = "batch"
        elif group_by == "department":
            perf_group_field = "student__department"
            att_group_field = None  # resolved via Student map below
        else:
            perf_group_field = "semester"
            att_group_field = "semester"

        performance_overview_aggs = (
            performance_qs.values(perf_group_field)
            .annotate(
                average_score=Avg("categories__marks"),
                min_score=Min("categories__marks"),
                max_score=Max("categories__marks"),
                std_dev_score=StdDev("categories__marks"),
                total_students_tested=Count("student", distinct=True),
            )
            .order_by(perf_group_field)
        )

        perf_overview_map = {}
        for item in performance_overview_aggs:
            key = str(item[perf_group_field] or "").strip()
            if not key:
                continue
            perf_overview_map[key] = {
                "average_score": round(item["average_score"], 2) if item["average_score"] is not None else 0,
                "min_score": round(item["min_score"], 2) if item["min_score"] is not None else 0,
                "max_score": round(item["max_score"], 2) if item["max_score"] is not None else 0,
                "std_dev_score": round(item["std_dev_score"], 2) if item["std_dev_score"] is not None else 0,
                "total_students_tested": item["total_students_tested"],
            }

        category_aggs = (
            performance_qs.values(perf_group_field, "categories__category_name")
            .annotate(average_score=Avg("categories__marks"))
            .filter(categories__category_name__isnull=False)
            .order_by(perf_group_field, "categories__category_name")
        )
        category_map = {}
        for item in category_aggs:
            key = str(item[perf_group_field] or "").strip()
            if not key:
                continue
            cat_name = item["categories__category_name"]
            avg_score = round(item["average_score"], 2) if item["average_score"] is not None else 0
            category_map.setdefault(key, {})[cat_name] = avg_score

        attendance_map = {}
        if att_group_field:
            attendance_aggs = (
                attendance_qs.values(att_group_field)
                .annotate(
                    total_sessions=Count("id"),
                    present_count=Count("id", filter=Q(present="Present")),
                    late_count=Count("id", filter=Q(late="Late")),
                    total_students_attended=Count("uid", distinct=True),
                )
                .order_by(att_group_field)
            )
            for item in attendance_aggs:
                key = str(item[att_group_field] or "").strip()
                if key:
                    attendance_map[key] = item
        else:
            uid_to_dept = dict(
                self.scope_to_department(Student.objects.all()).values_list("uid", "department")
            )
            dept_buckets = {}
            for row in attendance_qs.values("uid", "present", "late"):
                dept = str(uid_to_dept.get(row["uid"]) or "").strip()
                if not dept:
                    continue
                b = dept_buckets.setdefault(
                    dept,
                    {"total_sessions": 0, "present_count": 0, "late_count": 0, "uids": set()},
                )
                b["total_sessions"] += 1
                if row["present"] == "Present":
                    b["present_count"] += 1
                if row["late"] == "Late":
                    b["late_count"] += 1
                b["uids"].add(row["uid"])
            for dept, b in dept_buckets.items():
                attendance_map[dept] = {
                    "total_sessions": b["total_sessions"],
                    "present_count": b["present_count"],
                    "late_count": b["late_count"],
                    "total_students_attended": len(b["uids"]),
                }

        all_keys = sorted(
            set(perf_overview_map.keys())
            | set(category_map.keys())
            | set(attendance_map.keys())
        )

        final_data = []
        for key in all_keys:
            att_data = attendance_map.get(key)
            perf_overview_stats = perf_overview_map.get(key, {})
            category_stats = category_map.get(key, {})
            if att_data:
                total = att_data.get("total_sessions", 0)
                present = att_data.get("present_count", 0)
                late = att_data.get("late_count", 0)
                absent = total - present
                attendance_summary = {
                    "average_attendance": round((present / total) * 100, 2) if total > 0 else 0,
                    "late_percentage": round((late / total) * 100, 2) if total > 0 else 0,
                    "absent_percentage": round((absent / total) * 100, 2) if total > 0 else 0,
                    "total_students_attended": att_data.get("total_students_attended", 0),
                    "total_sessions": total,
                    "late_sessions": late,
                    "absent_sessions": absent,
                }
            else:
                attendance_summary = {}

            final_data.append({
                "group_by": group_by,
                "label": key,
                "batch": key if group_by == "batch" else (batch_filter or "All"),
                "department": key if group_by == "department" else (dept_filter or "All"),
                "semester": key if group_by == "semester" else (sem_filter or "All"),
                "attendance_summary": attendance_summary,
                "performance_overview": perf_overview_stats,
                "performance_by_category": category_stats,
            })

        return Response(final_data)