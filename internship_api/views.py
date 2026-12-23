from django.http import JsonResponse, HttpResponse
import json
import logging
from base.error_utils import safe_error_payload

logger = logging.getLogger(__name__)
from rest_framework.decorators import (
    api_view,
    permission_classes,
    authentication_classes,
    parser_classes,
)
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework import status
from .models import (
    InternshipRegistration,
    Offers,
    InternshipNotice,
    InternshipAcceptance,
)
from .serializers import (
    InternshipRegistrationSerializer,
    OffersSerializer,
    InternshipNoticeSerializer,
    InternshipAcceptanceSerializer,
    InternshipApplicationSerializer,
)
from rest_framework.permissions import IsAuthenticated
from base.permissions import ROLES, HasRole
from .models import InternshipApplication
from notifications.models import Notification
from uuid import uuid4
from rest_framework.authentication import SessionAuthentication, BasicAuthentication
from student.models import Student
from base.models import User
from datetime import datetime
import pandas as pd
import io


def _parse_batch_year(raw_batch):
    """Extract numeric batch year from strings like '2027' or '2027 Batch'."""
    if raw_batch is None:
        return None
    import re
    m = re.search(r"\b(20\d{2})\b", str(raw_batch))
    return int(m.group(1)) if m else None


_DEPT_ALIASES = {
    "COMP": {"COMP", "CMPN", "COMPUTER", "COMPUTER ENGINEERING"},
    "CMPN": {"COMP", "CMPN", "COMPUTER", "COMPUTER ENGINEERING"},
    "IT": {"IT", "INFT", "INFORMATION TECHNOLOGY"},
    "INFT": {"IT", "INFT", "INFORMATION TECHNOLOGY"},
    "AI&DS": {"AI&DS", "AIDS", "AI & DS"},
    "AI&ML": {"AI&ML", "AIML", "AI & ML", "AL & ML"},
    "CS&E": {"CS&E", "CSE", "CS & E"},
    "E&TC": {"E&TC", "EXTC", "ENTC", "ELECTRONICS & TELECOMMUNICATION"},
    "E&CS": {"E&CS", "ECS", "ELEX", "ELECTRONICS"},
    "MECH": {"MECH", "MECHANICAL", "MECHANICAL ENGINEERING"},
    "CIVIL": {"CIVIL", "CIVIL ENGINEERING"},
    "MCA": {"MCA"},
    "IOT": {"IOT"},
    "MME": {"MME"},
    "BBA": {"BBA"},
    "MBA": {"MBA"},
    "BCA": {"BCA"},
    "BVOC": {"BVOC", "B.VOC"},
}


def _eligible_internship_students(company_reg):
    """Return Student instances (with active user accounts) eligible for an InternshipRegistration."""
    qs = Student.objects.filter(
        is_blacklisted=False,
        user__isnull=False,
    ).select_related("user")

    if company_reg.batch:
        qs = qs.filter(batch=str(company_reg.batch).strip())
    if not company_reg.is_kt:
        qs = qs.filter(is_kt=False)

    depts_raw = (company_reg.departments or "").strip()
    allowed_dept_tokens = None
    if depts_raw and depts_raw.lower() != "all":
        allowed_dept_tokens = set()
        for raw_part in depts_raw.split(","):
            token = raw_part.strip().upper()
            if not token:
                continue
            allowed_dept_tokens.update(_DEPT_ALIASES.get(token, {token}))

    min_10 = float(company_reg.min_tenth_marks or 0)
    min_12 = float(company_reg.min_higher_secondary_marks or 0)
    min_cgpa = float(company_reg.min_cgpa or 0)
    min_att = float(company_reg.min_attendance or 0)

    eligible = []
    for s in qs:
        if allowed_dept_tokens is not None:
            s_dept = (s.department or "").strip().upper()
            base_dept = s_dept.split("-")[0].strip()
            if s_dept not in allowed_dept_tokens and base_dept not in allowed_dept_tokens:
                continue
        if (s.tenth_grade or 0) < min_10:
            continue
        if (s.higher_secondary_grade or 0) < min_12:
            continue
        if (s.cgpa or 0) < min_cgpa:
            continue
        if (s.attendance or 0) < min_att:
            continue
        eligible.append(s)
    return eligible


def _notify_eligible_internship_students(company_reg, offers, creator):
    """Send a targeted internship notification directly to eligible students."""
    if not creator or not getattr(creator, "is_authenticated", False):
        return 0

    eligible_students = _eligible_internship_students(company_reg)
    eligible_users = [s.user for s in eligible_students if s.user]
    if not eligible_users:
        return 0

    offer_lines = []
    for off in offers or []:
        pos = getattr(off, "position", None) or (off.get("position") if isinstance(off, dict) else "Intern")
        stipend = getattr(off, "stipend", None) if not isinstance(off, dict) else off.get("stipend")
        stipend_text = f"₹{int(stipend):,}/month" if stipend else "As per norms"
        offer_lines.append(f"- {pos} ({stipend_text})")

    roles_summary = "\n".join(offer_lines) if offer_lines else "- Internship Role"
    message = (
        f"Dear Student,\n\n"
        f"You are eligible for the corporate internship drive by {company_reg.name} (Batch {company_reg.batch}).\n\n"
        f"Positions & Stipend:\n{roles_summary}\n\n"
        f"Minimum Criteria: {company_reg.min_cgpa} CGPA | {company_reg.min_attendance}% Attendance\n\n"
        f"Apply directly here: /student/internship/registration/{company_reg.id}\n\n"
        f"Your profile details and saved resume from Personal Info will be auto-filled on the form."
    )

    notification = Notification.objects.create(
        title=f"Internship Drive: {company_reg.name} (Batch {company_reg.batch})",
        message=message,
        creator=creator,
        category="internship",
        target_audience="department_students",
        target_departments=["__eligible__"],
        target_academic_years=[],
    )
    notification.recipients.set(eligible_users)
    return len(eligible_users)


@api_view(["POST"])
@authentication_classes([SessionAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def create_company_with_offers(request):
    try:
        data = request.data
        company_data = dict(data.get("company") or {})
        min_batch_raw = request.query_params.get("min_batch") or data.get("min_batch")
        if min_batch_raw:
            batch_year = _parse_batch_year(company_data.get("batch"))
            try:
                min_year = int(min_batch_raw)
            except (TypeError, ValueError):
                min_year = 2027
            if batch_year is None or batch_year < min_year:
                return JsonResponse(
                    {"error": f"Only batch {min_year} onwards is allowed for new internship drives."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        company_serializer = InternshipRegistrationSerializer(data=company_data)
        if company_serializer.is_valid():
            company = company_serializer.save()
        else:
            return JsonResponse(
                company_serializer.errors, status=status.HTTP_400_BAD_REQUEST
            )
        # Create Offers
        created_offers = []
        created_offer_objs = []
        offers_data = data.get("offers", [])
        for offer_data in offers_data:
            offer_payload = dict(offer_data)
            offer_payload["company"] = company
            try:
                offer_obj = Offers.objects.create(**offer_payload)
                created_offer_objs.append(offer_obj)
                created_offers.append(OffersSerializer(offer_obj).data)
            except Exception:
                logger.exception("Failed to create offer for company")

        notified_count = 0
        try:
            notified_count = _notify_eligible_internship_students(
                company, created_offer_objs, request.user
            )
        except Exception:
            logger.exception("Failed to send automatic eligible internship notification")

        return JsonResponse(
            {
                "message": "Company and related offers created successfully!",
                "company": InternshipRegistrationSerializer(company).data,
                "offers": created_offers,
                "notified_count": notified_count,
            },
            status=status.HTTP_201_CREATED,
        )
    except Exception as e:
        return JsonResponse(
            safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


@api_view(["POST"])
@authentication_classes([SessionAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def notify_eligible_internship_students(request, pk):
    try:
        company_reg = InternshipRegistration.objects.filter(id=pk).first()
        if not company_reg:
            return JsonResponse(
                {"error": "Internship drive not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        offers = list(Offers.objects.filter(company=company_reg))
        count = _notify_eligible_internship_students(company_reg, offers, request.user)
        if count == 0:
            return JsonResponse(
                {
                    "message": "No eligible students matched this drive's batch, marks, CGPA, or department criteria.",
                    "notified_count": 0,
                },
                status=status.HTTP_200_OK,
            )
        return JsonResponse(
            {
                "message": f"Notification sent to {count} eligible student{'s' if count != 1 else ''}.",
                "notified_count": count,
            },
            status=status.HTTP_201_CREATED,
        )
    except Exception as e:
        return JsonResponse(
            safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


@api_view(["GET"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([IsAuthenticated])
def get_company_with_offers(request, pk=None):
    try:
        from placements.models import Company
        if pk:
            # Check Company in placements first
            company = None
            try:
                company = Company.objects.filter(id=int(pk)).first()
            except (ValueError, TypeError):
                company = Company.objects.filter(name__iexact=str(pk)).first()

            if company:
                opps = company.opportunities.all()
                latest_opp = opps.order_by("-id").first()
                comp_data = {
                    "id": company.id,
                    "name": company.name,
                    "website": company.website or "",
                    "description": company.description or f"{company.name} is offering internship opportunities.",
                    "batch": latest_opp.batch if latest_opp else "",
                    "departments": ", ".join(latest_opp.eligible_departments) if latest_opp and latest_opp.eligible_departments else "all",
                    "domain": "IT" if latest_opp and getattr(latest_opp, "tech_nontech", "").lower() == "tech" else "Core",
                    "min_cgpa": 6.5,
                    "min_attendance": 75,
                    "is_kt": False,
                    "is_backlog": False,
                }
                offers_data = [
                    {
                        "id": o.id,
                        "position": o.designation or "Intern",
                        "stipend": o.emolument_value or 0,
                        "type": o.placement_internship or "Internship",
                        "skills": o.skills or [],
                    }
                    for o in opps
                ]
                return JsonResponse({"company": comp_data, "offers": offers_data}, status=status.HTTP_200_OK)

            # Fallback to InternshipRegistration (UUIDField primary key or name)
            company_reg = None
            try:
                from uuid import UUID
                parsed_uuid = UUID(str(pk))
                company_reg = InternshipRegistration.objects.filter(id=parsed_uuid).first()
            except (ValueError, TypeError):
                company_reg = InternshipRegistration.objects.filter(name__iexact=str(pk)).first()

            if not company_reg:
                return JsonResponse(
                    {"error": "Company not found"}, status=status.HTTP_404_NOT_FOUND
                )
            company_serializer = InternshipRegistrationSerializer(company_reg)
            offers = Offers.objects.filter(company=company_reg)
            offers_serializer = OffersSerializer(offers, many=True)

            return JsonResponse(
                {
                    "company": company_serializer.data,
                    "offers": offers_serializer.data,
                },
                status=status.HTTP_200_OK,
            )
        else:
            return get_all_companies(request)
    except Exception as e:
        return JsonResponse(
            safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


@api_view(["GET"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def get_all_companies(request):
    try:
        source = request.query_params.get("source", "")
        min_batch_param = request.query_params.get("min_batch")
        min_batch_year = None
        if min_batch_param:
            try:
                min_batch_year = int(min_batch_param)
            except (TypeError, ValueError):
                min_batch_year = None

        # Always include newly registered InternshipRegistration drives
        reg_qs = InternshipRegistration.objects.prefetch_related("company_offers").order_by("-created_at")
        company_data = []
        for reg in reg_qs:
            if min_batch_year is not None:
                yr = _parse_batch_year(reg.batch)
                if yr is None or yr < min_batch_year:
                    continue
            company_data.append(
                {
                    "company": {
                        "id": str(reg.id),
                        "name": reg.name,
                        "batch": reg.batch,
                        "departments": reg.departments or "all",
                        "domain": reg.domain,
                        "min_cgpa": reg.min_cgpa,
                        "min_attendance": reg.min_attendance,
                        "is_kt": reg.is_kt,
                        "is_backlog": reg.is_backlog,
                        "source": "registered",
                    },
                    "offers": [
                        {
                            "id": str(o.id),
                            "position": o.position or "Intern",
                            "stipend": o.stipend or 0,
                            "type": o.type or "Internship",
                        }
                        for o in reg.company_offers.all()
                    ],
                }
            )

        if source == "registered":
            return JsonResponse(company_data, safe=False, status=status.HTTP_200_OK)

        from placements.models import Company
        companies = Company.objects.all().order_by("name")
        for c in companies:
            opp = c.opportunities.order_by("-id").first()
            batch_val = opp.batch if opp else ""
            if min_batch_year is not None:
                yr = _parse_batch_year(batch_val)
                if yr is None or yr < min_batch_year:
                    continue
            company_data.append(
                {
                    "company": {
                        "id": c.id,
                        "name": c.name,
                        "batch": batch_val,
                        "departments": ", ".join(opp.eligible_departments) if opp and opp.eligible_departments else "all",
                        "domain": "IT" if opp and getattr(opp, "tech_nontech", "").lower() == "tech" else "Core",
                        "website": c.website or "",
                        "description": c.description or "",
                        "source": "master",
                    },
                    "offers": [
                        {
                            "id": o.id,
                            "position": o.designation or "Intern",
                            "stipend": o.emolument_value or 0,
                            "type": o.placement_internship or "Internship",
                            "skills": o.skills or [],
                        }
                        for o in c.opportunities.all()
                    ],
                }
            )
        return JsonResponse(company_data, safe=False, status=status.HTTP_200_OK)
    except Exception as e:
        return JsonResponse(
            safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


@api_view(["DELETE"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def delete_registered_company(request, pk):
    try:
        reg = InternshipRegistration.objects.filter(id=pk).first()
        if not reg:
            return JsonResponse(
                {"error": "Registered internship drive not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        reg.delete()
        return JsonResponse({"message": "Internship drive deleted."}, status=status.HTTP_200_OK)
    except Exception as e:
        return JsonResponse(
            safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


@api_view(["POST"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.STUDENT)])
def job_application(request, pk):
    try:
        user = User.objects.get(email=request.user.email)
        student = Student.objects.get(user=user)
        company = InternshipRegistration.objects.get(pk=pk)
        if InternshipApplication.objects.filter(
            company=company, student=str(student)
        ).exists():
            return JsonResponse(
                {"error": "You have already applied for this internship drive."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        InternshipApplication.objects.create(
            company=company, id=uuid4(), student=student
        )
        return JsonResponse(
            {"success": "Job application submitted successfully"},
            status=status.HTTP_200_OK,
        )
    except Exception as e:
        return JsonResponse(
            safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


@api_view(["GET"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def get_all_applied_students(request, pk):
    try:
        company = InternshipApplication(pk=pk)
        students = InternshipApplicationSerializer(company)
        pass
        return JsonResponse({"students": students.data})
    except Exception as e:
        return JsonResponse(
            safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


@api_view(["POST"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.STUDENT)])
@parser_classes([MultiPartParser, FormParser])
def create_job_acceptance(request):
    try:
        user = request.user
        student = Student.objects.filter(user=user).first()
        if not student:
            return JsonResponse(
                {"error": "Student profile not found for current user."},
                status=status.HTTP_404_NOT_FOUND,
            )

        data = request.data
        start_date_str = data.get("startDate")
        end_date_str = data.get("endDate")

        start_date = None
        completion_date = None
        if start_date_str:
            for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"):
                try:
                    start_date = datetime.strptime(str(start_date_str).strip(), fmt).date()
                    break
                except ValueError:
                    pass

        if end_date_str:
            for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"):
                try:
                    completion_date = datetime.strptime(str(end_date_str).strip(), fmt).date()
                    break
                except ValueError:
                    pass

        try:
            stipend_val = float(data.get("stipend") or 0)
        except (ValueError, TypeError):
            stipend_val = 0.0

        select_option = data.get("selectOption") or "Corporate"

        if select_option == "in_house":
            InternshipAcceptance.objects.create(
                student=student,
                year=data.get("year") or student.academic_year or "TE",
                domain_name=data.get("domain") or "General",
                start_date=start_date,
                completion_date=completion_date,
                company_name=data.get("companyName") or "Thakur College of Engineering and Technology",
                offer_type="in_house",
                salary=stipend_val,
                is_verified=False,
            )
        else:
            if not request.FILES.get("offerLetter"):
                return JsonResponse(
                    {"error": "Offer letter document is required."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            InternshipAcceptance.objects.create(
                student=student,
                year=data.get("year") or student.academic_year or "TE",
                company_name=data.get("companyName") or "Corporate Company",
                offer_letter=request.FILES.get("offerLetter"),
                offer_type=select_option,
                salary=stipend_val,
                is_verified=False,
                domain_name=data.get("domain") or "General",
                start_date=start_date,
                completion_date=completion_date,
            )
        from django.core.cache import cache
        cache.delete(f"student_internships_{user.id}_page_1")
        return JsonResponse(
            {"message": "Internship offer letter uploaded successfully and submitted for verification."},
            status=status.HTTP_201_CREATED,
        )
    except Exception as e:
        return JsonResponse(
            safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


@api_view(["GET"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def get_job_acceptance_by_id(request, pk):
    try:
        job_acceptance = InternshipAcceptance.objects.get(id=pk)
    except InternshipAcceptance.DoesNotExist:
        return JsonResponse(
            {"error": "Job acceptance not found."}, status=status.HTTP_404_NOT_FOUND
        )

    serializer = InternshipAcceptanceSerializer(job_acceptance)
    return JsonResponse(serializer.data)


@api_view(["GET"])
@authentication_classes([SessionAuthentication, BasicAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def get_jobs_by_company_name(request, company_name):
    jobs = InternshipAcceptance.objects.filter(company_name=company_name)
    if not jobs.exists():
        return JsonResponse(
            {"error": "No jobs found for this company name."},
            status=status.HTTP_404_NOT_FOUND,
        )

    serializer = InternshipAcceptanceSerializer(jobs, many=True)
    return JsonResponse(serializer.data)


@api_view(["GET"])
@authentication_classes([SessionAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def get_unverified_internships(request):
    acceptances = InternshipAcceptance.objects.filter(is_verified=False).select_related('student', 'student__user')
    data = []
    for acc in acceptances:
        data.append({
            "id": str(acc.id),
            "batch": acc.student.batch if acc.student else "",
            "company_name": acc.company_name or "In House",
            "offer_letter": acc.offer_letter.url if acc.offer_letter else "",
            "verified": acc.is_verified,
            "uid": acc.student.uid if acc.student else "",
            "student_name": acc.student.user.full_name if (acc.student and acc.student.user) else "",
            "domain_name": acc.domain_name,
        })
    return JsonResponse(data, safe=False)

@api_view(["POST"])
@authentication_classes([SessionAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def verify_selected_internships(request):
    job_ids = request.data.get("jobIds", [])
    InternshipAcceptance.objects.filter(id__in=job_ids).update(is_verified=True)
    return JsonResponse({"success": "Jobs verified successfully"})

@api_view(["GET"])
@authentication_classes([SessionAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def get_verified_internships(request):
    batch = request.query_params.get("batch") or request.query_params.get("year")
    acceptances = InternshipAcceptance.objects.filter(is_verified=True)
    if batch:
        acceptances = acceptances.filter(student__batch=batch)
    acceptances = acceptances.select_related('student', 'student__user')
    data = []
    for acc in acceptances:
        data.append({
            "id": str(acc.id),
            "student_name": acc.student.user.full_name if (acc.student and acc.student.user) else "",
            "uid": acc.student.uid if acc.student else "",
            "company_name": acc.company_name or "In House",
            "domain_name": acc.domain_name,
            "start_date": acc.start_date.isoformat() if acc.start_date else "",
            "completion_date": acc.completion_date.isoformat() if acc.completion_date else "",
            "total_hours": acc.total_hours,
            "type": acc.type,
            "salary": acc.salary,
            "is_verified": acc.is_verified,
            "year": acc.year,
            "branch": acc.student.department if acc.student else "",
        })
    return JsonResponse(data, safe=False)

@api_view(["GET"])
@authentication_classes([SessionAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def download_verified_internships(request):
    try:
        batch = request.query_params.get("batch") or request.query_params.get("year")
        acceptances = InternshipAcceptance.objects.filter(is_verified=True)
        if batch:
            acceptances = acceptances.filter(student__batch=batch)
        acceptances = acceptances.select_related('student', 'student__user')
        
        data = []
        for index, acc in enumerate(acceptances):
            data.append({
                "Sr. No.": index + 1,
                "Department": acc.student.department if acc.student else "",
                "UID": acc.student.uid if acc.student else "",
                "Student Name": acc.student.user.full_name if (acc.student and acc.student.user) else "",
                "Start Date": acc.start_date.strftime("%Y-%m-%d") if acc.start_date else "",
                "Completion Date": acc.completion_date.strftime("%Y-%m-%d") if acc.completion_date else "",
                "Company Name": acc.company_name or "In House",
                "Stipend": acc.salary,
            })
        
        df = pd.DataFrame(data)
        
        output = io.BytesIO()
        writer = pd.ExcelWriter(output, engine='openpyxl')
        df.to_excel(writer, sheet_name='Verified Internships', index=False)
        
        statistics_str = request.GET.get('statistics')
        if statistics_str:
            try:
                statistics = json.loads(statistics_str)
                stat_data = statistics.get("data", [])
                if len(stat_data) > 0:
                    stat_df = pd.DataFrame(stat_data[1:], columns=stat_data[0])
                    stat_df.to_excel(writer, sheet_name='Stipend Statistics', index=False)
            except Exception as e:
                logger.exception("Error parsing statistics")
                
        writer.close()
        output.seek(0)
        
        response = HttpResponse(
            output.read(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        response['Content-Disposition'] = 'attachment; filename=internship_report.xlsx'
        return response
    except Exception as e:
        return JsonResponse(safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["POST"])
@authentication_classes([SessionAuthentication])
@permission_classes([HasRole.of(*ROLES.INTERNSHIP)])
def create_or_update_internship_notice(request, company_pk):
    """Create or update the InternshipNotice for the given company."""
    company = None
    try:
        company = InternshipRegistration.objects.filter(pk=int(company_pk)).first()
    except (ValueError, TypeError):
        company = InternshipRegistration.objects.filter(name__iexact=str(company_pk)).first()
    if not company:
        return JsonResponse({"error": "Company not found."}, status=status.HTTP_404_NOT_FOUND)

    from django.db import transaction
    from placements.notice_service import generate_next_serial_number

    data = request.data
    with transaction.atomic():
        notice, created = InternshipNotice.objects.select_for_update().get_or_create(company=company)

        if created or not notice.sr_no:
            notice.sr_no = generate_next_serial_number("Internship", lock=True)

        notice.to = data.get("to", notice.to)
        notice.subject = data.get("subject", notice.subject)
        notice.date = data.get("date", notice.date)
        notice.intro = data.get("intro", notice.intro)
        notice.eligibility_criteria = data.get("eligibility_criteria", notice.eligibility_criteria)
        notice.about = data.get("about", notice.about)
        notice.location = data.get("location", notice.location)
        notice.documents_to_carry = data.get("Documents_to_Carry", notice.documents_to_carry)
        notice.walk_in_interview = data.get("Walk_in_interview", notice.walk_in_interview)
        notice.company_registration_link = data.get("Company_registration_Link", notice.company_registration_link)
        notice.note = data.get("Note", notice.note)
        notice.from_field = data.get("From", notice.from_field)
        notice.from_designation = data.get("From_designation", notice.from_designation)
        notice.save()

    serializer = InternshipNoticeSerializer(notice)
    http_status = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    return JsonResponse(
        {"message": "Notice saved.", "data": serializer.data},
        status=http_status,
    )


@api_view(["GET"])
@authentication_classes([SessionAuthentication])
@permission_classes([IsAuthenticated])
def get_internship_next_serial_number(request):
    """Fetch next institutional serial number for internship notice."""
    from placements.notice_service import generate_next_serial_number
    sr_no = generate_next_serial_number("Internship")
    return JsonResponse({"sr_no": sr_no}, status=status.HTTP_200_OK)


@api_view(["GET"])
@authentication_classes([SessionAuthentication])
@permission_classes([IsAuthenticated])
def get_internship_notice(request, company_pk):
    """Retrieve the InternshipNotice for the given company."""
    company = None
    try:
        company = InternshipRegistration.objects.filter(pk=int(company_pk)).first()
    except (ValueError, TypeError):
        company = InternshipRegistration.objects.filter(name__iexact=str(company_pk)).first()
    if not company:
        return JsonResponse({"error": "Company not found."}, status=status.HTTP_404_NOT_FOUND)
    try:
        notice = InternshipNotice.objects.get(company=company)
    except InternshipNotice.DoesNotExist:
        return JsonResponse({"error": "Notice not found."}, status=status.HTTP_404_NOT_FOUND)

    serializer = InternshipNoticeSerializer(notice)
    return JsonResponse({"data": serializer.data}, status=status.HTTP_200_OK)