"""REST API Views for Centralized Notice Data Management (/api/notice-data/)."""

from typing import Dict, Set

from django.core.paginator import Paginator
from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from base.models import FacultyResponsibility
from placements.models import Company, Notice, NoticeAuditLog
from placements.models_registry import (
    DutyAssignment,
    DutyChartRecord,
    InfrastructureNoticeRecord,
    InternshipNoticeRecord,
    NoticeSyncLog,
    PlacementJobProfile,
    PlacementNoticeRecord,
    TrainingNoticeRecord,
)
from placements.registry_permissions import (
    SLUG_TO_CATEGORY,
    allowed_categories_for_user,
    allowed_category_slugs_for_user,
    can_trigger_resync,
    can_view_sync_logs,
    category_slug,
    is_department_scoped_role,
)
from placements.registry_realtime import resync_all_published_notices
from placements.registry_serializers import (
    DutyChartRecordSerializer,
    InfrastructureNoticeRecordSerializer,
    InternshipNoticeRecordSerializer,
    NoticeAuditSummarySerializer,
    NoticeSyncLogSerializer,
    PlacementNoticeRecordSerializer,
    TrainingNoticeRecordSerializer,
)
from placements.registry_sync import sync_notice_to_register


def _user_department(user) -> str:
    resp = FacultyResponsibility.objects.filter(user=user).first()
    if resp and resp.department:
        return resp.department.strip()
    return ""


def _apply_common_filters(qs, params, *, has_batch=False, has_dept=False, dept_single=False):
    academic_session = (params.get("academic_session") or "").strip()
    status_val = (params.get("status") or "").strip().upper()
    date_from = (params.get("date_from") or "").strip()
    date_to = (params.get("date_to") or "").strip()
    batch = (params.get("batch") or "").strip()
    department = (params.get("department") or "").strip()

    if academic_session:
        qs = qs.filter(academic_session__iexact=academic_session)
    if status_val and status_val != "ALL":
        qs = qs.filter(status=status_val)
    if date_from:
        qs = qs.filter(notice_date__gte=date_from)
    if date_to:
        qs = qs.filter(notice_date__lte=date_to)
    if has_batch and batch:
        qs = qs.filter(Q(batch_labels__icontains=batch) | Q(batches__code__iexact=batch)).distinct()
    if has_dept and department:
        if dept_single:
            qs = qs.filter(department__code__iexact=department)
        else:
            qs = qs.filter(
                Q(department_labels__icontains=department)
                | Q(departments__code__iexact=department)
                | Q(department_labels__icontains="ALL")
            ).distinct()
    return qs


def _paginate_response(qs, request, serializer_cls, default_size=25):
    try:
        page_num = max(int(request.query_params.get("page", 1)), 1)
    except ValueError:
        page_num = 1
    try:
        page_size = min(max(int(request.query_params.get("page_size", default_size)), 1), 100)
    except ValueError:
        page_size = default_size

    paginator = Paginator(qs, page_size)
    page = paginator.get_page(page_num)
    serializer = serializer_cls(page.object_list, many=True)
    return Response(
        {
            "count": paginator.count,
            "total_pages": paginator.num_pages,
            "current_page": page.number,
            "page_size": page_size,
            "last_synced_at": timezone.now().isoformat(),
            "results": serializer.data,
        },
        status=status.HTTP_200_OK,
    )


def _apply_sort(qs, sort_param: str, allowed_fields: Dict[str, str], default_order: str):
    if not sort_param:
        return qs.order_by(default_order, "-id")
    desc = sort_param.startswith("-")
    key = sort_param[1:] if desc else sort_param
    field = allowed_fields.get(key)
    if not field:
        return qs.order_by(default_order, "-id")
    return qs.order_by(f"-{field}" if desc else field, "-id")


def _scope_register_qs(qs, user, category: str):
    if not is_department_scoped_role(user):
        return qs
    dept = _user_department(user)
    if not dept:
        return qs.none()
    if category in ("Placement", "Internship", "Training"):
        return qs.filter(
            Q(departments__code__iexact=dept)
            | Q(department_labels__icontains=dept)
            | Q(department_labels__icontains="ALL")
        ).distinct()
    if category == "Infrastructure":
        return qs.filter(department__code__iexact=dept)
    if category == "Duty Chart":
        return qs.filter(
            Q(assignments__department_name__iexact=dept) | Q(assignments__faculty_user=user)
        ).distinct()
    return qs.none()


class NoticeDataOverviewAPIView(APIView):
    """Dynamic live overview dashboard counts, recent activity, and filter options."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        allowed: Set[str] = allowed_categories_for_user(request.user)
        if not allowed:
            return Response(
                {"error": "Access denied to Notice Data Management."},
                status=status.HTTP_403_FORBIDDEN,
            )

        params = request.query_params
        cat_filter = (params.get("category") or "").strip()
        if cat_filter and cat_filter.lower() != "all":
            resolved = SLUG_TO_CATEGORY.get(cat_filter.lower(), cat_filter)
            active_cats = {resolved} & allowed
        else:
            active_cats = set(allowed)

        counts = {
            "total_published_notices": 0,
            "placement_opportunities": 0,
            "placement_job_profiles": 0,
            "internship_opportunities": 0,
            "training_programs": 0,
            "infrastructure_notices": 0,
            "duty_assignments": 0,
            "total_companies": Company.objects.count() if "Placement" in allowed or "Internship" in allowed else 0,
        }

        scoped_notice_ids = set()
        if "Placement" in active_cats:
            pq = _scope_register_qs(PlacementNoticeRecord.objects.all(), request.user, "Placement")
            pq = _apply_common_filters(pq, params, has_batch=True, has_dept=True)
            counts["placement_opportunities"] = pq.count()
            counts["placement_job_profiles"] = PlacementJobProfile.objects.filter(
                record__in=pq, is_active=True
            ).count()
            counts["total_published_notices"] += pq.filter(status="PUBLISHED").count()
            if is_department_scoped_role(request.user):
                scoped_notice_ids.update(pq.values_list("notice_id", flat=True))

        if "Internship" in active_cats:
            iq = _scope_register_qs(InternshipNoticeRecord.objects.all(), request.user, "Internship")
            iq = _apply_common_filters(iq, params, has_batch=True, has_dept=True)
            counts["internship_opportunities"] = iq.count()
            counts["total_published_notices"] += iq.filter(status="PUBLISHED").count()
            if is_department_scoped_role(request.user):
                scoped_notice_ids.update(iq.values_list("notice_id", flat=True))

        if "Training" in active_cats:
            tq = _scope_register_qs(TrainingNoticeRecord.objects.all(), request.user, "Training")
            tq = _apply_common_filters(tq, params, has_batch=True, has_dept=True)
            counts["training_programs"] = tq.count()
            counts["total_published_notices"] += tq.filter(status="PUBLISHED").count()
            if is_department_scoped_role(request.user):
                scoped_notice_ids.update(tq.values_list("notice_id", flat=True))

        if "Infrastructure" in active_cats:
            infq = _scope_register_qs(InfrastructureNoticeRecord.objects.all(), request.user, "Infrastructure")
            infq = _apply_common_filters(infq, params, has_dept=True, dept_single=True)
            counts["infrastructure_notices"] = infq.count()
            counts["total_published_notices"] += infq.filter(status="PUBLISHED").count()
            if is_department_scoped_role(request.user):
                scoped_notice_ids.update(infq.values_list("notice_id", flat=True))

        if "Duty Chart" in active_cats:
            dq = _scope_register_qs(DutyChartRecord.objects.all(), request.user, "Duty Chart")
            dq = _apply_common_filters(dq, params)
            counts["duty_assignments"] = DutyAssignment.objects.filter(record__in=dq, is_active=True).count()
            counts["total_published_notices"] += dq.filter(status="PUBLISHED").count()
            if is_department_scoped_role(request.user):
                scoped_notice_ids.update(dq.values_list("notice_id", flat=True))

        # Recent published/updated notices within allowed (and department-scoped) categories
        recent_qs = Notice.objects.filter(notice_type__in=active_cats).exclude(status="DRAFT")
        if is_department_scoped_role(request.user):
            recent_qs = recent_qs.filter(id__in=scoped_notice_ids)
        recent_notices = list(
            recent_qs.select_related("created_by")
            .order_by("-updated_at")[:10]
            .values(
                "id",
                "sr_no",
                "subject",
                "notice_type",
                "status",
                "date",
                "published_at",
                "updated_at",
                "created_by__full_name",
                "created_by__email",
            )
        )

        # Recent sync activity
        recent_syncs = []
        if can_view_sync_logs(request.user):
            sync_qs = (
                NoticeSyncLog.objects.filter(category__in=allowed)
                .select_related("notice", "triggered_by")
                .order_by("-created_at")[:10]
            )
            recent_syncs = NoticeSyncLogSerializer(sync_qs, many=True).data

        # Dynamic filter options from actual DB records
        sessions = sorted(
            set(PlacementNoticeRecord.objects.exclude(academic_session="").values_list("academic_session", flat=True))
            | set(InternshipNoticeRecord.objects.exclude(academic_session="").values_list("academic_session", flat=True))
            | set(TrainingNoticeRecord.objects.exclude(academic_session="").values_list("academic_session", flat=True))
            | set(InfrastructureNoticeRecord.objects.exclude(academic_session="").values_list("academic_session", flat=True))
            | set(DutyChartRecord.objects.exclude(academic_session="").values_list("academic_session", flat=True)),
            reverse=True,
        )

        batches = set()
        departments = set()
        for model_cls in (PlacementNoticeRecord, InternshipNoticeRecord, TrainingNoticeRecord):
            for bl in model_cls.objects.values_list("batch_labels", flat=True):
                if isinstance(bl, list):
                    batches.update(str(x) for x in bl if x)
            for dl in model_cls.objects.values_list("department_labels", flat=True):
                if isinstance(dl, list):
                    departments.update(str(x) for x in dl if x and str(x) != "ALL")

        return Response(
            {
                "allowed_categories": allowed_category_slugs_for_user(request.user),
                "can_view_sync_logs": can_view_sync_logs(request.user),
                "can_trigger_resync": can_trigger_resync(request.user),
                "counts": counts,
                "recent_notices": recent_notices,
                "recent_syncs": recent_syncs,
                "filter_options": {
                    "academic_sessions": sessions,
                    "batches": sorted(batches, reverse=True),
                    "departments": sorted(departments),
                    "categories": [category_slug(c) for c in sorted(allowed)],
                    "statuses": ["PUBLISHED", "CANCELLED", "CLOSED", "ARCHIVED"],
                },
                "last_synced_at": timezone.now().isoformat(),
            },
            status=status.HTTP_200_OK,
        )


class _BaseRegisterListAPIView(APIView):
    permission_classes = [IsAuthenticated]
    category: str = ""
    model = None
    serializer_class = None
    has_batch: bool = False
    has_dept: bool = False
    dept_single: bool = False
    sort_fields: Dict[str, str] = {"notice_date": "notice_date", "status": "status", "serial_number": "serial_number", "updated_at": "updated_at"}
    default_order: str = "-notice_date"

    def get_base_queryset(self):
        return self.model.objects.all()

    def apply_search_and_category_filters(self, qs, params):
        return qs

    def get(self, request):
        allowed = allowed_categories_for_user(request.user)
        if self.category not in allowed:
            return Response(
                {"error": f"Access denied to {self.category} Register."},
                status=status.HTTP_403_FORBIDDEN,
            )
        qs = _scope_register_qs(self.get_base_queryset(), request.user, self.category)
        qs = _apply_common_filters(
            qs,
            request.query_params,
            has_batch=self.has_batch,
            has_dept=self.has_dept,
            dept_single=self.dept_single,
        )
        qs = self.apply_search_and_category_filters(qs, request.query_params)
        qs = _apply_sort(qs, request.query_params.get("ordering", ""), self.sort_fields, self.default_order)
        return _paginate_response(qs, request, self.serializer_class)


class _BaseRegisterDetailAPIView(APIView):
    permission_classes = [IsAuthenticated]
    category: str = ""
    model = None
    serializer_class = None

    def get_base_queryset(self):
        return self.model.objects.all()

    def get(self, request, pk):
        allowed = allowed_categories_for_user(request.user)
        if self.category not in allowed:
            return Response(
                {"error": f"Access denied to {self.category} Register."},
                status=status.HTTP_403_FORBIDDEN,
            )
        qs = _scope_register_qs(self.get_base_queryset(), request.user, self.category)
        record = get_object_or_404(qs, pk=pk)
        data = self.serializer_class(record).data
        audit_logs = NoticeAuditLog.objects.filter(notice_id=record.notice_id).order_by("-timestamp")[:30]
        data["audit_history"] = NoticeAuditSummarySerializer(audit_logs, many=True).data
        return Response(data, status=status.HTTP_200_OK)


class PlacementRegisterListAPIView(_BaseRegisterListAPIView):
    category = "Placement"
    model = PlacementNoticeRecord
    serializer_class = PlacementNoticeRecordSerializer
    has_batch = True
    has_dept = True
    sort_fields = {
        "notice_date": "notice_date",
        "company_name": "company_name",
        "status": "status",
        "serial_number": "serial_number",
        "registration_deadline": "registration_deadline",
        "updated_at": "updated_at",
    }

    def get_base_queryset(self):
        return (
            PlacementNoticeRecord.objects.select_related("notice", "company", "created_by", "updated_by")
            .prefetch_related("job_profiles", "skills")
        )

    def apply_search_and_category_filters(self, qs, params):
        q = (params.get("q") or "").strip()
        company = (params.get("company") or "").strip()
        job_profile = (params.get("job_profile") or "").strip()
        if q:
            qs = qs.filter(
                Q(company_name__icontains=q)
                | Q(serial_number__icontains=q)
                | Q(job_location__icontains=q)
                | Q(skills_raw__icontains=q)
                | Q(job_profiles__job_profile__icontains=q)
            ).distinct()
        if company:
            qs = qs.filter(company_name__icontains=company)
        if job_profile:
            qs = qs.filter(job_profiles__job_profile__icontains=job_profile, job_profiles__is_active=True).distinct()
        return qs


class PlacementRegisterDetailAPIView(_BaseRegisterDetailAPIView):
    category = "Placement"
    model = PlacementNoticeRecord
    serializer_class = PlacementNoticeRecordSerializer

    def get_base_queryset(self):
        return PlacementNoticeRecord.objects.select_related("notice", "company", "created_by", "updated_by").prefetch_related("job_profiles", "skills")


class InternshipRegisterListAPIView(_BaseRegisterListAPIView):
    category = "Internship"
    model = InternshipNoticeRecord
    serializer_class = InternshipNoticeRecordSerializer
    has_batch = True
    has_dept = True
    sort_fields = {
        "notice_date": "notice_date",
        "company_name": "company_name",
        "status": "status",
        "serial_number": "serial_number",
        "registration_deadline": "registration_deadline",
        "updated_at": "updated_at",
    }

    def get_base_queryset(self):
        return (
            InternshipNoticeRecord.objects.select_related("notice", "company", "created_by")
            .prefetch_related("role_offers", "skills")
        )

    def apply_search_and_category_filters(self, qs, params):
        q = (params.get("q") or "").strip()
        is_paid = (params.get("is_paid") or "").strip().lower()
        if q:
            qs = qs.filter(
                Q(company_name__icontains=q)
                | Q(serial_number__icontains=q)
                | Q(internship_domain__icontains=q)
                | Q(skills_raw__icontains=q)
                | Q(role_offers__role_title__icontains=q)
            ).distinct()
        if is_paid == "true":
            qs = qs.filter(role_offers__is_paid=True, role_offers__is_active=True).distinct()
        elif is_paid == "false":
            qs = qs.filter(role_offers__is_paid=False, role_offers__is_active=True).distinct()
        return qs


class InternshipRegisterDetailAPIView(_BaseRegisterDetailAPIView):
    category = "Internship"
    model = InternshipNoticeRecord
    serializer_class = InternshipNoticeRecordSerializer

    def get_base_queryset(self):
        return InternshipNoticeRecord.objects.select_related("notice", "company", "created_by").prefetch_related("role_offers", "skills")


class TrainingRegisterListAPIView(_BaseRegisterListAPIView):
    category = "Training"
    model = TrainingNoticeRecord
    serializer_class = TrainingNoticeRecordSerializer
    has_batch = True
    has_dept = True
    sort_fields = {
        "notice_date": "notice_date",
        "program_name": "program_name",
        "start_date": "start_date",
        "status": "status",
        "updated_at": "updated_at",
    }

    def get_base_queryset(self):
        return TrainingNoticeRecord.objects.select_related("notice", "semester", "created_by")

    def apply_search_and_category_filters(self, qs, params):
        q = (params.get("q") or "").strip()
        mode = (params.get("mode") or "").strip()
        if q:
            qs = qs.filter(
                Q(program_name__icontains=q)
                | Q(serial_number__icontains=q)
                | Q(trainer_organization__icontains=q)
                | Q(training_domain__icontains=q)
            )
        if mode:
            qs = qs.filter(training_mode__icontains=mode)
        return qs


class TrainingRegisterDetailAPIView(_BaseRegisterDetailAPIView):
    category = "Training"
    model = TrainingNoticeRecord
    serializer_class = TrainingNoticeRecordSerializer

    def get_base_queryset(self):
        return TrainingNoticeRecord.objects.select_related("notice", "semester", "created_by")


class InfrastructureRegisterListAPIView(_BaseRegisterListAPIView):
    category = "Infrastructure"
    model = InfrastructureNoticeRecord
    serializer_class = InfrastructureNoticeRecordSerializer
    has_dept = True
    dept_single = True
    sort_fields = {
        "notice_date": "notice_date",
        "notice_title": "notice_title",
        "infra_category": "infra_category",
        "status": "status",
        "updated_at": "updated_at",
    }

    def get_base_queryset(self):
        return InfrastructureNoticeRecord.objects.select_related("notice", "department", "created_by").prefetch_related("items")

    def apply_search_and_category_filters(self, qs, params):
        q = (params.get("q") or "").strip()
        infra_cat = (params.get("infra_category") or "").strip()
        if q:
            qs = qs.filter(
                Q(notice_title__icontains=q)
                | Q(serial_number__icontains=q)
                | Q(location_venue__icontains=q)
                | Q(description__icontains=q)
            )
        if infra_cat:
            qs = qs.filter(infra_category__icontains=infra_cat)
        return qs


class InfrastructureRegisterDetailAPIView(_BaseRegisterDetailAPIView):
    category = "Infrastructure"
    model = InfrastructureNoticeRecord
    serializer_class = InfrastructureNoticeRecordSerializer

    def get_base_queryset(self):
        return InfrastructureNoticeRecord.objects.select_related("notice", "department", "created_by").prefetch_related("items")


class DutyChartRegisterListAPIView(_BaseRegisterListAPIView):
    category = "Duty Chart"
    model = DutyChartRecord
    serializer_class = DutyChartRecordSerializer
    sort_fields = {
        "notice_date": "notice_date",
        "title": "title",
        "status": "status",
        "updated_at": "updated_at",
    }

    def get_base_queryset(self):
        return DutyChartRecord.objects.select_related("notice", "created_by").prefetch_related("assignments__faculty_user")

    def apply_search_and_category_filters(self, qs, params):
        q = (params.get("q") or "").strip()
        faculty = (params.get("faculty") or "").strip()
        department = (params.get("department") or "").strip()
        if q:
            qs = qs.filter(
                Q(title__icontains=q)
                | Q(serial_number__icontains=q)
                | Q(location__icontains=q)
                | Q(assignments__faculty_name__icontains=q)
            ).distinct()
        if faculty:
            qs = qs.filter(assignments__faculty_name__icontains=faculty, assignments__is_active=True).distinct()
        if department:
            qs = qs.filter(assignments__department_name__iexact=department, assignments__is_active=True).distinct()
        return qs


class DutyChartRegisterDetailAPIView(_BaseRegisterDetailAPIView):
    category = "Duty Chart"
    model = DutyChartRecord
    serializer_class = DutyChartRecordSerializer

    def get_base_queryset(self):
        return DutyChartRecord.objects.select_related("notice", "created_by").prefetch_related("assignments__faculty_user")


class NoticeSyncLogListAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not can_view_sync_logs(request.user):
            return Response({"error": "Access denied to sync logs."}, status=status.HTTP_403_FORBIDDEN)
        allowed = allowed_categories_for_user(request.user)
        qs = NoticeSyncLog.objects.filter(category__in=allowed).select_related("notice", "triggered_by").order_by("-created_at")
        cat = (request.query_params.get("category") or "").strip()
        st = (request.query_params.get("status") or "").strip().upper()
        if cat and cat.lower() != "all":
            resolved = SLUG_TO_CATEGORY.get(cat.lower(), cat)
            qs = qs.filter(category=resolved)
        if st and st != "ALL":
            qs = qs.filter(status=st)
        return _paginate_response(qs, request, NoticeSyncLogSerializer, default_size=30)


class NoticeAuditHistoryListAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not can_view_sync_logs(request.user):
            return Response({"error": "Access denied to audit history."}, status=status.HTTP_403_FORBIDDEN)
        allowed = allowed_categories_for_user(request.user)
        qs = NoticeAuditLog.objects.filter(notice__notice_type__in=allowed).select_related("notice").order_by("-timestamp")
        action = (request.query_params.get("action") or "").strip().upper()
        if action and action != "ALL":
            qs = qs.filter(action=action)
        notice_id = request.query_params.get("notice_id")
        if notice_id and str(notice_id).isdigit():
            qs = qs.filter(notice_id=int(notice_id))
        return _paginate_response(qs, request, NoticeAuditSummarySerializer, default_size=30)


class NoticeResyncAPIView(APIView):
    """Superuser / system_admin only idempotent resync endpoint."""

    permission_classes = [IsAuthenticated]

    def post(self, request, notice_id=None):
        if not can_trigger_resync(request.user):
            return Response({"error": "Only administrators can trigger manual resync."}, status=status.HTTP_403_FORBIDDEN)
        if notice_id is not None:
            notice = get_object_or_404(Notice, pk=notice_id)
            log = sync_notice_to_register(notice, event_type="MANUAL_RESYNC", user=request.user)
            return Response(NoticeSyncLogSerializer(log).data, status=status.HTTP_200_OK)
        category = (request.data or {}).get("category") or None
        stats = resync_all_published_notices(user=request.user, category=category)
        return Response({"message": "Resync completed.", "stats": stats}, status=status.HTTP_200_OK)


_SLUG_REGISTER_MAP = {
    "placement": ("Placement", PlacementNoticeRecord),
    "internship": ("Internship", InternshipNoticeRecord),
    "training": ("Training", TrainingNoticeRecord),
    "infrastructure": ("Infrastructure", InfrastructureNoticeRecord),
    "duty-chart": ("Duty Chart", DutyChartRecord),
}

_PDF_REGEN_ROLES = {
    "system_admin",
    "staff",
    "placement_officer",
    "internship_officer",
    "training_officer",
    "department_coordinator",
}


class NoticeRegisterPdfAPIView(APIView):
    """View, download, or regenerate the digitally stored PDF copy of a register notice."""

    permission_classes = [IsAuthenticated]

    def _resolve_record(self, request, slug: str, pk: int):
        entry = _SLUG_REGISTER_MAP.get(str(slug or "").lower())
        if not entry:
            return None, None, Response({"error": "Unknown register category."}, status=status.HTTP_404_NOT_FOUND)
        category, model_cls = entry
        allowed = allowed_categories_for_user(request.user)
        if category not in allowed:
            return None, None, Response(
                {"error": f"Access denied to {category} Register PDF."},
                status=status.HTTP_403_FORBIDDEN,
            )
        qs = _scope_register_qs(model_cls.objects.select_related("notice"), request.user, category)
        record = get_object_or_404(qs, pk=pk)
        return category, record, None

    def get(self, request, slug: str, pk: int):
        from placements.notice_pdf import archive_notice_pdf, build_notice_pdf_filename

        _cat, record, err_resp = self._resolve_record(request, slug, pk)
        if err_resp is not None:
            return err_resp

        notice = record.notice
        archive_notice_pdf(notice, force=False)
        if not notice.pdf_file or not notice.pdf_file.storage.exists(notice.pdf_file.name):
            return Response(
                {"error": "Notice PDF copy could not be generated."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        with notice.pdf_file.open("rb") as fh:
            pdf_bytes = fh.read()

        filename = build_notice_pdf_filename(notice)
        inline_mode = str(request.query_params.get("inline") or "").strip().lower() in ("1", "true")
        disposition = "inline" if inline_mode else "attachment"

        resp = HttpResponse(pdf_bytes, content_type="application/pdf")
        resp["Content-Disposition"] = f'{disposition}; filename="{filename}"'
        resp["X-Content-Type-Options"] = "nosniff"
        resp["Cache-Control"] = "private, no-cache, must-revalidate"
        return resp

    def post(self, request, slug: str, pk: int):
        from placements.notice_pdf import archive_notice_pdf

        if not getattr(request.user, "is_superuser", False) and getattr(request.user, "role", "") not in _PDF_REGEN_ROLES:
            return Response(
                {"error": "You do not have permission to regenerate stored notice PDFs."},
                status=status.HTTP_403_FORBIDDEN,
            )

        _cat, record, err_resp = self._resolve_record(request, slug, pk)
        if err_resp is not None:
            return err_resp

        notice = record.notice
        ok = archive_notice_pdf(notice, force=True)
        if not ok or not notice.pdf_file:
            return Response(
                {"error": "Failed to generate and store notice PDF copy."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response(
            {
                "has_pdf": True,
                "pdf_version": notice.pdf_version,
                "pdf_generated_at": notice.pdf_generated_at.isoformat() if notice.pdf_generated_at else None,
            },
            status=status.HTTP_200_OK,
        )
