"""HTTP adapters for placement drives and reports (T-19 / T-21).

Everything that decides *what is true* lives in `placements/services.py`. These
views parse a request, call one service function, and serialise the result.
They replace `staff/views.py` (376 LOC) and `placement_officer/views.py`
(498 LOC).

Authorisation is declarative — `HasRole` and the role groups in
`base/permissions.py`, specified by `docs/PERMISSIONS.md`. URL paths are
unchanged, so the frontend does not notice this move.
"""

import logging
import os
import shutil
import uuid
from pathlib import Path

from celery.result import AsyncResult
from django.conf import settings
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.db.models import Avg, Count, Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from dotenv import load_dotenv
from rest_framework import generics, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from base.error_utils import safe_error_payload
from base.permissions import ROLES, HasRole
from dataimport import sources as historical_sources
from notifications.models import Notification
from notifications.serializers import NotificationSerializer
from placements import services
from placements import notice_views
from placements import duty_chart_views
from placements.bulk_import import views as bulk_views
from placements.models import CategoryRule, CompanyRegistration, JobOffer, Notice
from placements.pagination import StandardResultsSetPagination as ReportPagination
from placements.serializers import (
    BasicStudentSerializer,
    FormDataSerializer,
    InterestedStudentApplicationSerializer,
    NotInterestedStudentApplicationSerializer,
    NoticeSerializer,
    StaffStudentDetailSerializer,
    StudentDetailReportSerializer,
)
from placements.tasks import (
    generate_excel_export_task,
    generate_resume_zip_task,
    run_historical_import_task,
)
from program_coordinator_api.models import AttendanceData, TrainingPerformanceCategory
from student.models import Student, StudentOffer, StudentPlacementAppliedCompany
from student.serializers import StudentSerializer

logger = logging.getLogger(__name__)

DRIVE = HasRole.of(*ROLES.PLACEMENT_DRIVE)
DRIVE_OR_READ = HasRole.of(*ROLES.PLACEMENT_DRIVE, read_any=True)
REPORTS = HasRole.of(*ROLES.PLACEMENT_REPORTS)


# ---------------------------------------------------------------------------
# Placement Notices  (standalone notices not tied to a CompanyRegistration)
# ---------------------------------------------------------------------------

class PlacementNoticeCreateOrUpdateView(APIView):
    """Create or update a standalone placement notice.

    POST body mirrors the Notice model fields.  If a notice with the same
    ``subject`` + ``date`` already exists it is updated in-place (idempotent
    for re-submissions); otherwise a new row is inserted.
    """

    permission_classes = [DRIVE]

    def post(self, request, *args, **kwargs):
        try:
            subject = request.data.get("subject", "").strip()
            date = request.data.get("date")
            if not subject or not date:
                return Response(
                    {"error": "subject and date are required fields."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            table_data = request.data.get("tableData") or request.data.get("table_data")
            notice, created = Notice.objects.get_or_create(
                subject=subject,
                date=date,
                defaults={"notice_type": "Placement"},
            )
            serializer = NoticeSerializer(notice, data=request.data, partial=not created)
            serializer.is_valid(raise_exception=True)
            serializer.save(notice_type="Placement")

            if table_data is not None and isinstance(table_data, list):
                import json
                notice.roles = json.dumps(table_data)
                notice.save(update_fields=["roles"])

            response_data = NoticeSerializer(notice).data
            http_status = status.HTTP_201_CREATED if created else status.HTTP_200_OK
            return Response(
                {"message": "Notice saved.", "data": response_data},
                status=http_status,
            )
        except Exception as e:
            logger.exception("Error saving placement notice")
            return Response(safe_error_payload(e), status=status.HTTP_400_BAD_REQUEST)


class PlacementNoticeDetailView(generics.RetrieveUpdateDestroyAPIView):
    """Retrieve, update or delete a placement notice by primary key."""

    serializer_class = NoticeSerializer
    permission_classes = [DRIVE_OR_READ]

    def get_object(self):
        return get_object_or_404(Notice, pk=self.kwargs["pk"], notice_type="Placement")


# ---------------------------------------------------------------------------
# Companies and drives
# ---------------------------------------------------------------------------

class ApplicantPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 200


class CompanyListCreateView(generics.ListCreateAPIView):
    serializer_class = FormDataSerializer
    permission_classes = [DRIVE_OR_READ]

    def get_queryset(self):
        qs = CompanyRegistration.objects.select_related("notice").prefetch_related("job_offers").order_by("-id")
        batch = self.request.query_params.get("batch")
        if batch and batch.lower() != "all":
            qs = qs.filter(batch=batch)
        return qs

    def create(self, request, *args, **kwargs):
        from django.db import IntegrityError
        try:
            return super().create(request, *args, **kwargs)
        except IntegrityError:
            return Response(
                {"error": "A company with this name already exists for the selected batch."},
                status=status.HTTP_400_BAD_REQUEST,
            )


class CompanyDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = FormDataSerializer
    lookup_field = "id"
    # Students read eligibility criteria before deciding whether to apply; only
    # the T&P office may edit or delete a drive.
    permission_classes = [DRIVE_OR_READ]

    def get_object(self):
        return get_object_or_404(CompanyRegistration, id=self.kwargs.get("id"))

    def update(self, request, *args, **kwargs):
        from django.db import IntegrityError
        try:
            return super().update(request, *args, **kwargs)
        except IntegrityError:
            return Response(
                {"error": "A company with this name already exists for the selected batch."},
                status=status.HTTP_400_BAD_REQUEST,
            )


class CompanyByBatchView(generics.ListAPIView):
    serializer_class = FormDataSerializer
    permission_classes = [DRIVE_OR_READ]

    def get_queryset(self):
        batch = self.kwargs.get("batch")
        qs = CompanyRegistration.objects.select_related("notice").prefetch_related("job_offers").order_by("-id")
        if batch and batch.lower() != "all":
            qs = qs.filter(batch=batch)
        return qs


class CompanyBatchesView(APIView):
    permission_classes = [DRIVE_OR_READ]

    def get(self, request, *args, **kwargs):
        batches = [
            b
            for b in CompanyRegistration.objects.values_list("batch", flat=True).distinct()
            if b
        ]
        batches.sort(reverse=True)
        return Response(batches)


class PlacementReportBatchesView(APIView):
    """Batches that actually have `Student` rows - i.e. batches the report
    dashboards (`placement_dashboard`, branch-wise report, ...) can render
    something for.

    Deliberately not `CompanyBatchesView`: that endpoint lists
    `CompanyRegistration.batch` values, which a staff member can register a
    drive against before a single student of that batch exists in the
    system, or simply mistype. Every report below queries `Student`, so this
    is the batch list that matches what they can actually show - selecting
    the newest one first (as the dashboards do by default) never lands on an
    empty year.
    """

    permission_classes = [REPORTS]

    def get(self, request, *args, **kwargs):
        batches = [
            b for b in Student.objects.values_list("batch", flat=True).distinct() if b
        ]
        batches.sort(reverse=True)
        return Response(batches)


class SendPlacementNotificationApiView(generics.CreateAPIView):
    """Notify a drive's eligible or registered students."""

    serializer_class = NotificationSerializer
    lookup_field = "id"
    permission_classes = [DRIVE]

    def create(self, request, *args, **kwargs):
        try:
            load_dotenv()
            company = get_object_or_404(CompanyRegistration, id=self.kwargs.get("id"))
            send_to = request.data.get("sendTo")
            content = request.data.get("content")

            client_url = (os.getenv("CLIENT_URL") or "").rstrip("/")

            if send_to == "eligible":
                student_ids = services.eligible_student_ids(company)
                if not student_ids:
                    return Response(
                        {"message": "No eligible students found for this company."},
                        status=status.HTTP_404_NOT_FOUND,
                    )
                recipients = [
                    s.user
                    for s in Student.objects.filter(
                        id__in=student_ids, user__isnull=False
                    ).select_related("user")
                ]
                if not recipients:
                    return Response(
                        {"message": "No eligible students with active accounts found for this company."},
                        status=status.HTTP_404_NOT_FOUND,
                    )
                message = (
                    f"{content}\n\n"
                    f"Dear Student,\n\nYou are eligible to apply for placement at {company.name}.\n"
                    f"Apply link: {client_url}/student/placement/registration/{company.id}"
                    f"\n\nBest regards,\nTraining and Placement Team"
                )
            else:
                applications = StudentPlacementAppliedCompany.objects.filter(
                    company=company, interested=True, student__user__isnull=False
                ).select_related("student", "student__user")
                recipients = [a.student.user for a in applications if a.student and a.student.user]
                if not recipients:
                    return Response(
                        {"message": "No registered interested students found for this company."},
                        status=status.HTTP_404_NOT_FOUND,
                    )
                message = (
                    f"{content}\n\n"
                    f"Dear Student,\n\nThis is a notification regarding your application "
                    f"for placement at {company.name}.\n"
                    f"Please check your dashboard for more details."
                    f"\n\nBest regards,\nTraining and Placement Team"
                )

            notification = Notification.objects.create(
                title=request.data.get("title"),
                message=message,
                creator=request.user,
                category="placement",
                target_audience="department_students",
                target_departments=["__eligible__"],
                target_academic_years=[],
            )
            # Materialized recipients determine visibility for drive-targeted messages.
            notification.recipients.set(recipients)

            resp_data = dict(self.get_serializer(notification).data)
            resp_data["recipients_count"] = len(recipients)
            return Response(resp_data, status=status.HTTP_201_CREATED)
        except Exception as e:
            logger.exception("Error sending placement notification")
            return Response(safe_error_payload(e), status=status.HTTP_400_BAD_REQUEST)


# ---------------------------------------------------------------------------
# Applicants
# ---------------------------------------------------------------------------

class _CompanyScopedList(generics.ListAPIView):
    """Shared plumbing for the three applicant lists."""

    pagination_class = ApplicantPagination
    permission_classes = [DRIVE]

    def get_company(self):
        return get_object_or_404(CompanyRegistration, id=self.kwargs["company_id"])


class PaginatedInterestedStudentsView(_CompanyScopedList):
    serializer_class = InterestedStudentApplicationSerializer

    def get_queryset(self):
        return StudentPlacementAppliedCompany.objects.filter(
            company=self.get_company(), interested=True
        ).select_related("application")


class PaginatedNotInterestedStudentsView(_CompanyScopedList):
    serializer_class = NotInterestedStudentApplicationSerializer

    def get_queryset(self):
        return StudentPlacementAppliedCompany.objects.filter(
            company=self.get_company(), interested=False
        )


class EligibleButNotRegisteredView(_CompanyScopedList):
    serializer_class = BasicStudentSerializer

    def get_queryset(self):
        company = self.get_company()
        eligible = set(services.eligible_student_ids(company))
        registered = set(
            StudentPlacementAppliedCompany.objects.filter(
                company=company
            ).values_list("student_id", flat=True)
        )
        return Student.objects.filter(id__in=eligible - registered)


class BulkUpdateProgressView(APIView):
    """Advance a batch of applicants through a selection round."""

    permission_classes = [DRIVE]

    def post(self, request, *args, **kwargs):
        application_ids = request.data.get("application_ids", [])
        stage = request.data.get("stage")
        stage_status = request.data.get("status")
        final_result = request.data.get("final_result")
        joined = request.data.get("joined")

        if not isinstance(application_ids, list) or not application_ids:
            return Response(
                {"error": "application_ids must be a non-empty list."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            with transaction.atomic():
                applications = StudentPlacementAppliedCompany.objects.filter(
                    id__in=application_ids
                ).select_related("student", "company", "job_offer", "application")
                if not applications:
                    return Response(
                        {"error": "No valid applications found."},
                        status=status.HTTP_404_NOT_FOUND,
                    )

                update_data = {}
                if stage and stage_status is not None:
                    from student.models import PlacementCompanyProgress

                    if not hasattr(PlacementCompanyProgress, stage):
                        raise ValueError(f"Invalid progress stage: {stage}")
                    update_data[stage] = stage_status
                if final_result:
                    update_data["final_result"] = final_result
                if not update_data and not joined:
                    return Response(
                        {"error": "No update data provided (stage/status or final_result)."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                from student.models import PlacementCompanyProgress

                progress_records = []
                offers_created = 0
                cache_user_ids = set()

                for app in applications:
                    try:
                        progress = app.application
                    except PlacementCompanyProgress.DoesNotExist:
                        progress = PlacementCompanyProgress.objects.create(application=app)

                    for field, value in update_data.items():
                        setattr(progress, field, value)

                    if joined and progress.final_result == "Pending":
                        progress.final_result = "Selected"

                    progress_records.append(progress)

                    if app.student.user_id:
                        cache_user_ids.add(app.student.user_id)

                    role_name = (
                        app.job_offer.role.strip()
                        if app.job_offer and (app.job_offer.role or "").strip()
                        else "Placement"
                    )
                    salary_lpa = (
                        services._parse_offer_salary_lpa(app.job_offer.salary)
                        if app.job_offer
                        else None
                    )
                    salary_val = float(salary_lpa) if salary_lpa is not None else 0.0
                    offer_type = (
                        "AEDP_PLI"
                        if app.company.is_aedp_or_pli
                        else "AEDP_OJT"
                        if app.company.is_aedp_or_ojt
                        else "PLACEMENT"
                    )

                    if final_result == "Selected":
                        _, created = StudentOffer.objects.get_or_create(
                            student=app.student,
                            company=app.company,
                            role=role_name,
                            defaults={
                                "job_offer": app.job_offer,
                                "salary": salary_val,
                                "offer_type": offer_type,
                                "is_aedp_pli": app.company.is_aedp_or_pli,
                                "is_aedp_ojt": app.company.is_aedp_or_ojt,
                                "status": "offered",
                            },
                        )
                        if created:
                            offers_created += 1

                    if joined:
                        offer_qs = StudentOffer.objects.filter(
                            student=app.student,
                            company=app.company,
                        )
                        if app.job_offer is not None:
                            matched = offer_qs.filter(job_offer=app.job_offer)
                            if matched.exists():
                                offer_qs = matched
                        if offer_qs.exists():
                            offer_qs.update(status="joined")
                        else:
                            StudentOffer.objects.create(
                                student=app.student,
                                company=app.company,
                                job_offer=app.job_offer,
                                role=role_name,
                                salary=salary_val,
                                offer_type=offer_type,
                                is_aedp_pli=app.company.is_aedp_or_pli,
                                is_aedp_ojt=app.company.is_aedp_or_ojt,
                                status="joined",
                            )
                            offers_created += 1
                        app.student.joined_company = True
                        app.student.save(update_fields=["joined_company"])

                update_fields = list(update_data.keys())
                if joined and "final_result" not in update_fields:
                    update_fields.append("final_result")
                if progress_records and update_fields:
                    PlacementCompanyProgress.objects.bulk_update(
                        progress_records, fields=update_fields
                    )

                for uid in cache_user_ids:
                    cache.delete(f"placement_card_{uid}")

            return Response(
                {
                    "status": "success",
                    "updated_count": len(progress_records),
                    "offers_created": offers_created,
                },
                status=status.HTTP_200_OK,
            )
        except ValueError as e:
            logger.exception("Invalid progress update request")
            return Response(safe_error_payload(e), status=status.HTTP_400_BAD_REQUEST)
        except Exception as e:
            return Response(
                safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


# ---------------------------------------------------------------------------
# Exports
# ---------------------------------------------------------------------------

class TriggerExcelExportView(APIView):
    permission_classes = [DRIVE]

    def get(self, request, company_id, *args, **kwargs):
        task = generate_excel_export_task.delay(company_id)
        return Response({"task_id": task.id}, status=status.HTTP_202_ACCEPTED)


class TriggerResumeExportView(APIView):
    permission_classes = [DRIVE]

    def get(self, request, company_id, *args, **kwargs):
        task = generate_resume_zip_task.delay(company_id)
        return Response({"task_id": task.id}, status=status.HTTP_202_ACCEPTED)


class GetTaskStatusView(APIView):
    permission_classes = [DRIVE]

    def get(self, request, task_id, *args, **kwargs):
        result = AsyncResult(task_id)
        payload = {"task_id": task_id, "status": result.state}
        if result.state == "SUCCESS":
            payload["url"] = result.result.get("file_url") if isinstance(result.result, dict) else None
        elif result.state == "FAILURE":
            logger.exception("Background task %s failed", task_id, exc_info=result.info)
            payload.update(safe_error_payload(result.info))
        return Response(payload, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# Historical batch import
#
# Lets a placement officer add a graduated batch's placement records — the
# rosters and "Students Placement Register" workbooks — by uploading them in
# the browser, instead of needing shell access to run
# `manage.py import_historical_data` on the server. Wraps the exact same
# `dataimport` package that command uses.
# ---------------------------------------------------------------------------

#: Comfortably above the largest source workbook seen (~2.2MB); well below
#: anything that would make a synchronous multipart upload itself slow.
MAX_HISTORICAL_UPLOAD_MB = 15
ALLOWED_HISTORICAL_UPLOAD_EXTENSIONS = (".xls", ".xlsx")


class UploadHistoricalImportView(APIView):
    """``POST`` one or more spreadsheets, queue their import, return a task id.

    Files are saved into a per-request directory under ``MEDIA_ROOT`` — the
    same volume the ``celery`` container mounts — then handed to
    ``run_historical_import_task``, which deletes them once it finishes. A
    file whose format neither importer recognises is rejected here, before
    anything is queued, so a stray spreadsheet fails immediately with a clear
    message rather than reporting "0 files processed" a minute later.
    """

    permission_classes = [DRIVE]
    parser_classes = [MultiPartParser]

    def post(self, request, *args, **kwargs):
        files = request.FILES.getlist("files")
        if not files:
            return Response(
                {"error": "Attach at least one .xls or .xlsx file."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        dry_run = str(request.data.get("dry_run", "")).strip().lower() in ("1", "true", "yes")

        upload_dir = Path(settings.MEDIA_ROOT) / "historical_import_uploads" / uuid.uuid4().hex
        upload_dir.mkdir(parents=True, exist_ok=True)

        try:
            saved_names = []
            for uploaded in files:
                # Path(...).name strips any directory component a crafted
                # filename might carry, so the file can only land inside
                # upload_dir - never escape it.
                safe_name = Path(uploaded.name).name
                suffix = Path(safe_name).suffix.lower()

                if suffix not in ALLOWED_HISTORICAL_UPLOAD_EXTENSIONS:
                    return Response(
                        {"error": f"'{safe_name}' is not a .xls or .xlsx file."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if uploaded.size > MAX_HISTORICAL_UPLOAD_MB * 1024 * 1024:
                    return Response(
                        {"error": f"'{safe_name}' is larger than {MAX_HISTORICAL_UPLOAD_MB}MB."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                destination = upload_dir / safe_name
                with open(destination, "wb") as out:
                    for chunk in uploaded.chunks():
                        out.write(chunk)
                saved_names.append(safe_name)

            unrecognised = [
                name for name in saved_names
                if historical_sources.classify(upload_dir / name) is None
            ]
            if unrecognised:
                return Response(
                    {
                        "error": (
                            "Could not recognise the format of: " + ", ".join(unrecognised) +
                            ". Expected a student roster (uid, department, full_name, email, "
                            "batch, ... columns) or a 'Students Placement Register' workbook."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
        except Exception:
            shutil.rmtree(upload_dir, ignore_errors=True)
            raise

        task = run_historical_import_task.delay(str(upload_dir), dry_run)
        return Response({"task_id": task.id}, status=status.HTTP_202_ACCEPTED)


class HistoricalImportStatusView(APIView):
    """Poll target for ``UploadHistoricalImportView`` — mirrors ``GetTaskStatusView``,
    kept separate because a successful import returns a full report, not a file URL.
    """

    permission_classes = [DRIVE]

    def get(self, request, task_id, *args, **kwargs):
        result = AsyncResult(task_id)
        payload = {"task_id": task_id, "status": result.state}
        if result.state == "SUCCESS":
            payload["report"] = result.result
        elif result.state == "FAILURE":
            logger.exception("Historical import task %s failed", task_id, exc_info=result.info)
            payload.update(safe_error_payload(result.info))
        return Response(payload, status=status.HTTP_200_OK)


# ---------------------------------------------------------------------------
# Student records the T&P office maintains
# ---------------------------------------------------------------------------

class StudentDetailUpdateView(generics.RetrieveUpdateAPIView):
    permission_classes = [DRIVE]
    queryset = (
        Student.objects.select_related("user")
        .prefetch_related("student_offers__company", "academic_performance", "academic_attendance")
        .all()
    )
    serializer_class = StaffStudentDetailSerializer
    lookup_field = "uid"

    def perform_update(self, serializer):
        student = serializer.save()
        if student.user_id:
            cache.delete(f"student_profile_{student.user_id}")
        from reports.mastersheet import sync_student_offers_to_reports

        sync_student_offers_to_reports(student)


class StudentPlacementRecordManageView(APIView):
    """Create, update, or remove a student's placement company record in real time."""

    permission_classes = [DRIVE]

    def _get_student(self, uid):
        return get_object_or_404(
            Student.objects.select_related("user").prefetch_related(
                "student_offers__company", "academic_performance", "academic_attendance"
            ),
            uid=uid,
        )

    def _resolve_company(self, company_id, company_name, batch):
        if company_id:
            company = CompanyRegistration.objects.filter(id=company_id).first()
            if company:
                return company

        clean_name = str(company_name or "").strip()
        if not clean_name:
            return None

        clean_batch = str(batch or timezone.localdate().year).strip()
        existing = (
            CompanyRegistration.objects.filter(name__iexact=clean_name, batch=clean_batch).first()
            or CompanyRegistration.objects.filter(name__iexact=clean_name).first()
        )
        if existing:
            return existing

        notice = Notice.objects.create(
            subject=f"Campus Recruitment Drive - {clean_name}",
            date=timezone.localdate(),
            intro="",
            about="",
            company_registration_link="",
            location="",
            notice_type="Placement",
            batch=clean_batch,
        )
        return CompanyRegistration.objects.create(
            name=clean_name,
            batch=clean_batch,
            min_tenth_marks="0",
            min_higher_secondary_marks="0",
            min_cgpa="0",
            accepted_kt=False,
            domain="IT",
            departments="all",
            selected_departments=[],
            notice=notice,
        )

    def _sync_after_change(self, student):
        has_active_offer = student.student_offers.filter(
            status__in=("offered", "accepted", "joined")
        ).exists()
        if student.joined_company != has_active_offer:
            student.joined_company = has_active_offer
            student.save(update_fields=["joined_company"])
        if student.user_id:
            cache.delete(f"student_profile_{student.user_id}")
        from reports.mastersheet import sync_student_offers_to_reports

        sync_student_offers_to_reports(student)
        return self._get_student(student.uid)

    def _parse_salary(self, raw_val):
        if raw_val in (None, ""):
            return 0.0
        try:
            return max(0.0, float(raw_val))
        except (TypeError, ValueError):
            return None

    def _parse_date(self, raw_val):
        if not raw_val:
            return timezone.localdate()
        from datetime import date

        try:
            return date.fromisoformat(str(raw_val)[:10])
        except ValueError:
            return None

    def post(self, request, uid):
        student = self._get_student(uid)
        data = request.data or {}

        company = self._resolve_company(
            data.get("company_id"), data.get("company_name"), student.batch
        )
        if not company:
            return Response(
                {"error": "Company name or selected placement company is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        role = str(data.get("role") or "Placed").strip() or "Placed"
        salary = self._parse_salary(data.get("salary"))
        if salary is None:
            return Response(
                {"error": "Salary (LPA) must be a valid number."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        offer_type = str(data.get("offer_type") or "PLACEMENT").strip()
        if offer_type not in dict(StudentOffer.OFFER_TYPE_CHOICES):
            return Response(
                {"error": "Invalid offer type."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        offer_status = str(data.get("status") or "joined").strip()
        if offer_status not in dict(StudentOffer.OFFER_STATUS_CHOICES):
            return Response(
                {"error": "Invalid placement status."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        offer_date = self._parse_date(data.get("offer_date"))
        if offer_date is None:
            return Response(
                {"error": "Offer date must be YYYY-MM-DD."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        matching_job_offer = company.job_offers.filter(role__iexact=role).first()

        with transaction.atomic():
            StudentOffer.objects.update_or_create(
                student=student,
                company=company,
                role=role,
                defaults={
                    "job_offer": matching_job_offer,
                    "offer_type": offer_type,
                    "status": offer_status,
                    "salary": salary,
                    "offer_date": offer_date,
                    "is_aedp_pli": offer_type == "AEDP_PLI",
                    "is_aedp_ojt": offer_type == "AEDP_OJT",
                },
            )
            refreshed = self._sync_after_change(student)

        return Response(
            StaffStudentDetailSerializer(refreshed).data,
            status=status.HTTP_201_CREATED,
        )

    def patch(self, request, uid, offer_id=None):
        student = self._get_student(uid)
        offer = get_object_or_404(StudentOffer, id=offer_id, student=student)
        data = request.data or {}

        if data.get("company_id") or data.get("company_name"):
            new_company = self._resolve_company(
                data.get("company_id"), data.get("company_name"), student.batch
            )
            if not new_company:
                return Response(
                    {"error": "Valid company name is required."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            offer.company = new_company

        if "role" in data:
            offer.role = str(data.get("role") or "Placed").strip() or "Placed"
        if "salary" in data:
            sal = self._parse_salary(data.get("salary"))
            if sal is None:
                return Response(
                    {"error": "Salary (LPA) must be a valid number."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            offer.salary = sal
        if "offer_type" in data:
            o_type = str(data.get("offer_type") or "PLACEMENT").strip()
            if o_type not in dict(StudentOffer.OFFER_TYPE_CHOICES):
                return Response({"error": "Invalid offer type."}, status=status.HTTP_400_BAD_REQUEST)
            offer.offer_type = o_type
            offer.is_aedp_pli = o_type == "AEDP_PLI"
            offer.is_aedp_ojt = o_type == "AEDP_OJT"
        if "status" in data:
            o_status = str(data.get("status") or "joined").strip()
            if o_status not in dict(StudentOffer.OFFER_STATUS_CHOICES):
                return Response({"error": "Invalid placement status."}, status=status.HTTP_400_BAD_REQUEST)
            offer.status = o_status
        if "offer_date" in data and data.get("offer_date"):
            parsed_date = self._parse_date(data.get("offer_date"))
            if parsed_date is None:
                return Response({"error": "Offer date must be YYYY-MM-DD."}, status=status.HTTP_400_BAD_REQUEST)
            offer.offer_date = parsed_date

        offer.job_offer = offer.company.job_offers.filter(role__iexact=offer.role).first()

        try:
            with transaction.atomic():
                offer.save()
                refreshed = self._sync_after_change(student)
        except IntegrityError:
            return Response(
                {"error": "A placement record with this student, company, and role already exists."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(StaffStudentDetailSerializer(refreshed).data, status=status.HTTP_200_OK)

    def delete(self, request, uid, offer_id=None):
        student = self._get_student(uid)
        offer = get_object_or_404(StudentOffer, id=offer_id, student=student)
        with transaction.atomic():
            offer.delete()
            refreshed = self._sync_after_change(student)
        return Response(StaffStudentDetailSerializer(refreshed).data, status=status.HTTP_200_OK)


class UpdateStudentCategoryView(APIView):
    """Inspect batch category distribution, preview threshold matches, and bulk-assign student categories.

    ⚠️ Rewrites `current_category` for every matching student on POST (unless `dry_run=true`).
    See docs/PERMISSIONS.md.
    """

    permission_classes = [DRIVE]
    VALID_CATEGORIES = ("Category 1", "Category 2", "Category 3", "No category")

    @staticmethod
    def _parse_float(raw, default=0.0, field_name="value", min_val=0.0, max_val=None):
        if raw is None or str(raw).strip() == "":
            val = default
        else:
            val = float(raw)
        if val != val or val in (float("inf"), float("-inf")):
            raise ValueError(f"Invalid {field_name}.")
        if min_val is not None and val < min_val:
            raise ValueError(f"{field_name} cannot be less than {min_val}.")
        if max_val is not None and val > max_val:
            raise ValueError(f"{field_name} cannot exceed {max_val}.")
        return val

    @classmethod
    def _parse_thresholds(cls, data):
        return {
            "cgpa": cls._parse_float(data.get("cgpa"), 0.0, "Min CGPA", 0.0, 10.0),
            "academic_attendance": cls._parse_float(
                data.get("academic_attendance"), 0.0, "Min Academic Attendance (%)", 0.0, 100.0
            ),
            "training_attendance": cls._parse_float(
                data.get("training_attendance"), 0.0, "Min Training Attendance (%)", 0.0, 100.0
            ),
            "training_performance": cls._parse_float(
                data.get("training_performance"), 0.0, "Min Training Performance", 0.0, None
            ),
        }

    @staticmethod
    def _scope_department_qs(qs, department: str):
        dept = (department or "").strip()
        if not dept or dept.upper() == "ALL":
            return qs
        from reports.department_utils import get_db_department_variants

        dept_q = Q()
        for variant in get_db_department_variants(dept):
            dept_q |= Q(department__iexact=variant) | Q(department__istartswith=f"{variant}-")
        return qs.filter(dept_q)

    @classmethod
    def _category_summary(cls, batch: str, department: str = ""):
        qs = Student.objects.filter(batch=batch)
        qs = cls._scope_department_qs(qs, department)
        counts = {c: 0 for c in cls.VALID_CATEGORIES}
        for row in qs.values("current_category").annotate(total=Count("id")):
            cat = row["current_category"] or "No category"
            counts[cat] = counts.get(cat, 0) + row["total"]
        counts["total"] = sum(counts.values())
        return counts

    @classmethod
    def _evaluate_candidates(cls, batch: str, department: str, thresholds: dict[str, float]):
        base_qs = cls._scope_department_qs(Student.objects.filter(batch=batch), department)
        total_evaluated = base_qs.count()

        candidates_qs = base_qs.select_related("user").order_by("uid")
        if thresholds["cgpa"] > 0:
            candidates_qs = candidates_qs.filter(cgpa__gte=thresholds["cgpa"])
        if thresholds["academic_attendance"] > 0:
            candidates_qs = candidates_qs.filter(attendance__gte=thresholds["academic_attendance"])

        candidates = list(candidates_qs)
        if not candidates:
            return total_evaluated, []

        # Pre-aggregate training attendance once across normalized UIDs (avoids N+1 queries)
        att_map: dict[str, list[int]] = {}
        for row in AttendanceData.objects.values("uid").annotate(
            total=Count("id"),
            present=Count("id", filter=Q(present__iexact="Present")),
        ):
            ukey = (row["uid"] or "").strip().upper()
            if not ukey:
                continue
            bucket = att_map.setdefault(ukey, [0, 0])
            bucket[0] += row["total"]
            bucket[1] += row["present"]

        # Pre-aggregate training performance once across candidate Student IDs
        perf_map = {
            row["performance__student_id"]: float(row["avg_marks"] or 0.0)
            for row in TrainingPerformanceCategory.objects.filter(
                performance__student_id__in=[s.id for s in candidates]
            )
            .values("performance__student_id")
            .annotate(avg_marks=Avg("marks"))
        }

        matched = []
        for student in candidates:
            uid_key = (student.uid or "").strip().upper()
            tot_att, pres_att = att_map.get(uid_key, (0, 0))
            train_att_pct = round((pres_att / tot_att) * 100.0, 2) if tot_att > 0 else 0.0
            train_perf = round(perf_map.get(student.id, 0.0), 2)
            cgpa_val = float(student.cgpa) if student.cgpa is not None else 0.0
            acad_att_val = float(student.attendance) if student.attendance is not None else 0.0

            if (
                cgpa_val + 1e-9 >= thresholds["cgpa"]
                and acad_att_val + 1e-9 >= thresholds["academic_attendance"]
                and train_att_pct + 1e-9 >= thresholds["training_attendance"]
                and train_perf + 1e-9 >= thresholds["training_performance"]
            ):
                matched.append(
                    {
                        "id": str(student.id),
                        "uid": student.uid,
                        "full_name": student.user.full_name if student.user else "",
                        "department": student.department,
                        "academic_year": student.academic_year,
                        "cgpa": round(cgpa_val, 2) if student.cgpa is not None else None,
                        "academic_attendance": (
                            round(acad_att_val, 2) if student.attendance is not None else None
                        ),
                        "training_attendance": train_att_pct,
                        "training_performance": train_perf,
                        "current_category": student.current_category,
                    }
                )

        return total_evaluated, matched

    def get(self, request):
        from reports.department_utils import normalize_department_and_division

        batches = sorted(
            [str(b).strip() for b in Student.objects.values_list("batch", flat=True).distinct() if str(b or "").strip()],
            reverse=True,
        )
        batch = str(request.query_params.get("batch") or (batches[0] if batches else "")).strip()
        department = str(request.query_params.get("department") or "ALL").strip()

        dept_qs = Student.objects.filter(batch=batch) if batch else Student.objects.all()
        dept_set = []
        for raw_d in dept_qs.values_list("department", flat=True).distinct():
            canon, _ = normalize_department_and_division(raw_d)
            label = canon or str(raw_d or "").strip()
            if label and label not in dept_set:
                dept_set.append(label)
        dept_set.sort()

        try:
            thresholds = self._parse_thresholds(request.query_params)
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        if batch:
            category_summary = self._category_summary(batch, department)
            total_evaluated, matched = self._evaluate_candidates(batch, department, thresholds)
        else:
            category_summary = {c: 0 for c in self.VALID_CATEGORIES}
            category_summary["total"] = 0
            total_evaluated, matched = 0, []

        return Response(
            {
                "batches": batches,
                "selected_batch": batch,
                "departments": dept_set,
                "category_summary": category_summary,
                "total_evaluated": total_evaluated,
                "matched_count": len(matched),
                "preview": matched[:150],
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        data = request.data
        batch = str(data.get("batch") or "").strip()
        if not batch:
            return Response(
                {"error": "Batch year is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        department = str(data.get("department") or "ALL").strip()
        category = str(data.get("category") or "").strip()
        dry_run = str(data.get("dry_run") or "").lower() in ("true", "1") or data.get("dry_run") is True

        if not dry_run and category not in self.VALID_CATEGORIES:
            return Response(
                {"error": f"Invalid category '{category}'. Choose one of {', '.join(self.VALID_CATEGORIES)}."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            thresholds = self._parse_thresholds(data)
        except ValueError as exc:
            return Response(
                {"error": str(exc) or "Invalid threshold values"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        total_evaluated, matched = self._evaluate_candidates(batch, department, thresholds)
        matching_ids = [row["id"] for row in matched]

        if dry_run:
            return Response(
                {
                    "matched_count": len(matching_ids),
                    "total_evaluated": total_evaluated,
                    "preview": matched[:150],
                },
                status=status.HTTP_200_OK,
            )

        with transaction.atomic():
            updated = (
                Student.objects.filter(id__in=matching_ids).update(current_category=category)
                if matching_ids
                else 0
            )

        return Response(
            {
                "message": "Category updated successfully",
                "students_updated": updated,
                "matched_count": len(matching_ids),
                "total_evaluated": total_evaluated,
                "category": category,
                "category_summary": self._category_summary(batch, department),
            },
            status=status.HTTP_200_OK,
        )


# ---------------------------------------------------------------------------
# Reports
# ---------------------------------------------------------------------------

@api_view(["GET"])
@permission_classes([REPORTS])
def consent_statistics(request, year=None):
    import json

    batch = year or request.query_params.get("batch") or request.query_params.get("year")
    breakdown = services.consent_breakdown(batch)
    return JsonResponse(
        {
            "consent_graph": json.dumps(breakdown["consent_graph"]),
            "consent_counts_by_branch": json.dumps(breakdown["consent_counts_by_branch"]),
        }
    )


@api_view(["GET"])
@permission_classes([REPORTS])
def filter_by_department(request, department, year=None):
    import json

    batch = year or request.query_params.get("batch") or request.query_params.get("year")
    return JsonResponse(
        {"filtered_data": json.dumps(services.consent_by_department(department, batch))}
    )


@api_view(["GET"])
@permission_classes([REPORTS])
def get_unique_departments(request, year=None):
    batch = year or request.query_params.get("batch") or request.query_params.get("year")
    return JsonResponse(
        {"unique_departments": services.unique_departments(batch)}
    )


@api_view(["GET"])
@permission_classes([REPORTS])
def get_category(request, year=None):
    batch = year or request.query_params.get("batch") or request.query_params.get("year")
    return JsonResponse({"category": services.category_breakdown(batch=batch)})


@api_view(["GET"])
@permission_classes([REPORTS])
def get_category_by_department(request, department, year=None):
    batch = year or request.query_params.get("batch") or request.query_params.get("year")
    return JsonResponse({"category": services.category_breakdown(department, batch=batch)})


@api_view(["POST"])
@permission_classes([REPORTS])
def create_category_rule(request):
    try:
        CategoryRule.objects.create(**request.data)
        return JsonResponse({"message": "Category rule created successfully"}, status=201)
    except Exception as e:
        return JsonResponse(safe_error_payload(e), status=400)


@api_view(["GET"])
@permission_classes([REPORTS])
def list_category_rules(request):
    return Response(list(CategoryRule.objects.all().values()))


@api_view(["GET"])
@permission_classes([REPORTS])
def students_by_category(request, category, batch):
    try:
        return Response(services.students_in_category(category, batch))
    except Exception as e:
        return Response(
            safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


class ConsolidationReportAPIView(APIView):
    permission_classes = [REPORTS]

    def get(self, request, batch, *args, **kwargs):
        return Response(services.consolidation_report(batch))


class PlacementDashboardAPIView(APIView):
    permission_classes = [REPORTS]

    def get(self, request, batch, *args, **kwargs):
        return Response(services.placement_dashboard(batch))


class BranchwiseReportAPIView(APIView):
    permission_classes = [REPORTS]

    def get(self, request, batch, *args, **kwargs):
        return Response(services.branchwise_report(batch))


class StudentDetailReportAPIView(APIView):
    permission_classes = [REPORTS]
    pagination_class = ReportPagination

    def get(self, request, batch, *args, **kwargs):
        students = services.student_detail_rows(
            batch, request.query_params.get("department")
        )
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(students, request, view=self)

        # Progress is attached only for the current page - loading it for the
        # whole batch would defeat the pagination.
        paginator.active_companies = services.attach_progress(page, batch)

        serializer = StudentDetailReportSerializer(
            page,
            many=True,
            context={"request": request, "companies": paginator.active_companies},
        )
        return paginator.get_paginated_response(serializer.data)
