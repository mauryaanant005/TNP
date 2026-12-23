"""Django Admin configuration and Custom Import/Export Tool for Placements."""

import logging
import uuid
from datetime import timedelta

from django.contrib import admin, messages
from django.core.exceptions import ValidationError
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse, HttpResponseRedirect
from django.shortcuts import render
from django.urls import path, reverse
from django.utils import timezone
from django.utils.html import format_html
from django.utils.safestring import mark_safe
from unfold.admin import ModelAdmin, TabularInline

from placements.bulk_import.constants import SESSION_EXPIRATION_HOURS
from placements.bulk_import.exporter import (
    export_opportunities_to_csv,
    export_opportunities_to_excel,
)
from placements.bulk_import.importer import CommitImportError, commit_import_session
from placements.bulk_import.parser import FileValidationError, parse_uploaded_file
from placements.bulk_import.template import generate_company_import_template
from placements.bulk_import.validator import ExistingCompaniesCache, validate_row
from placements.models import (
    Company,
    ImportedRow,
    ImportSession,
    PlacementOpportunity,
)

logger = logging.getLogger(__name__)

STAGING_PREVIEW_PAGE_SIZE = 50
ADMIN_INLINE_ROW_LIMIT = 50


def _get_session_by_id(session_id):
    """Safely look up an ImportSession by UUID string without raising 500 on malformed IDs."""
    if not session_id:
        return None
    try:
        parsed_id = uuid.UUID(str(session_id).strip())
    except (ValueError, TypeError, AttributeError):
        return None
    try:
        return ImportSession.objects.select_related("uploaded_by").get(id=parsed_id)
    except (ImportSession.DoesNotExist, ValidationError):
        return None


def _is_session_expired(session: ImportSession) -> bool:
    """Return True if a non-finalized session has passed its expiration timestamp.

    Safely normalizes naive datetimes (e.g., legacy MySQL rows or drivers without
    timezone tables loaded) before comparing against timezone.now().
    """
    if not session or getattr(session, "status", None) in ("COMPLETED", "CANCELLED"):
        return False
    expires_at = getattr(session, "expires_at", None)
    if not expires_at:
        return False
    try:
        if timezone.is_naive(expires_at):
            expires_at = timezone.make_aware(expires_at, timezone.get_current_timezone())
        return timezone.now() > expires_at
    except (TypeError, ValueError):
        logger.warning("Could not evaluate expires_at for ImportSession %s", getattr(session, "id", None))
        return False


def _safe_dict(value) -> dict:
    """Return value if it is a dict, otherwise an empty dict."""
    return value if isinstance(value, dict) else {}


def placement_import_export_view(request):
    """Custom 2-Tab Placement Import & Export Admin View."""
    base_url = reverse("admin:placements_placement_import_export")
    active_tab = request.GET.get("tab", "import")
    if active_tab not in ("import", "export"):
        active_tab = "import"
    action = request.GET.get("action") or request.POST.get("action")

    # ---------------------------------------------------------
    # TAB 1: DOWNLOAD OFFICIAL TEMPLATE
    # ---------------------------------------------------------
    if action == "download_template":
        buf = generate_company_import_template()
        response = HttpResponse(
            buf.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        response["Content-Disposition"] = (
            'attachment; filename="TCET_Company_Bulk_Import_Template.xlsx"'
        )
        return response

    # ---------------------------------------------------------
    # TAB 2: EXPORT PLACEMENT OPPORTUNITIES
    # ---------------------------------------------------------
    batch_filter = request.GET.get("batch", "").strip()
    type_filter = request.GET.get("type", "").strip()
    search_query = request.GET.get("q", "").strip()

    export_qs = PlacementOpportunity.objects.select_related("company").all()
    if batch_filter:
        export_qs = export_qs.filter(batch__iexact=batch_filter)
    if type_filter:
        export_qs = export_qs.filter(placement_internship__icontains=type_filter)
    if search_query:
        export_qs = export_qs.filter(
            Q(company__name__icontains=search_query)
            | Q(designation__icontains=search_query)
            | Q(batch__icontains=search_query)
        )

    if action == "export_excel":
        excel_buf = export_opportunities_to_excel(export_qs)
        response = HttpResponse(
            excel_buf.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        filename = f"TCET_Placement_Export_{batch_filter or 'All'}.xlsx"
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response

    if action == "export_csv":
        csv_buf = export_opportunities_to_csv(export_qs)
        response = HttpResponse(csv_buf.getvalue(), content_type="text/csv; charset=utf-8")
        filename = f"TCET_Placement_Export_{batch_filter or 'All'}.csv"
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response

    # ---------------------------------------------------------
    # TAB 1: POST ACTIONS (UPLOAD, CONFIRM, CANCEL)
    # ---------------------------------------------------------
    if request.method == "POST":
        if action == "upload":
            uploaded_file = request.FILES.get("file")
            if not uploaded_file:
                messages.error(
                    request,
                    "Please select an Excel (.xlsx, .xls) or CSV file to upload.",
                )
                return HttpResponseRedirect(f"{base_url}?tab=import")

            try:
                detected_headers, mapping, rows_dict = parse_uploaded_file(uploaded_file)
            except FileValidationError as e:
                messages.error(request, f"File validation error: {e}")
                return HttpResponseRedirect(f"{base_url}?tab=import")
            except Exception as e:
                logger.exception("Spreadsheet parsing failed in admin")
                messages.error(request, f"Could not read spreadsheet: {e}")
                return HttpResponseRedirect(f"{base_url}?tab=import")

            if not rows_dict:
                messages.error(
                    request,
                    "The uploaded file contains no data rows. Please check the file and try again.",
                )
                return HttpResponseRedirect(f"{base_url}?tab=import")

            ext = (
                uploaded_file.name.rsplit(".", 1)[-1].lower()
                if "." in uploaded_file.name
                else "xlsx"
            )
            expires_at = timezone.now() + timedelta(hours=SESSION_EXPIRATION_HOURS)

            session = ImportSession.objects.create(
                uploaded_by=request.user,
                file_name=uploaded_file.name,
                file_type=ext,
                file_size=getattr(uploaded_file, "size", 0),
                column_mapping=mapping,
                status="VALIDATING",
                expires_at=expires_at,
            )

            cache = ExistingCompaniesCache()
            seen_in_batch = set()
            valid_cnt = warning_cnt = duplicate_cnt = error_cnt = 0
            imported_rows = []

            for row_idx, raw_data in enumerate(rows_dict, start=1):
                val_res = validate_row(
                    row_num=row_idx,
                    raw_data=raw_data,
                    column_mapping=mapping,
                    cache=cache,
                    seen_in_batch=seen_in_batch,
                )
                st = val_res["status"]
                if st == "VALID":
                    valid_cnt += 1
                elif st == "WARNING":
                    warning_cnt += 1
                elif st == "DUPLICATE":
                    duplicate_cnt += 1
                else:
                    error_cnt += 1

                imported_rows.append(
                    ImportedRow(
                        session=session,
                        row_number=row_idx,
                        source_sr_no=val_res.get("source_sr_no", ""),
                        raw_data=raw_data,
                        normalized_data=val_res["normalized_data"],
                        status=st,
                        validation_messages=val_res["validation_messages"],
                        duplicate_info=val_res["duplicate_info"],
                        is_selected=(st != "ERROR"),
                    )
                )

            with transaction.atomic():
                ImportedRow.objects.bulk_create(imported_rows, batch_size=500)
                session.status = "VALIDATED"
                session.total_rows = len(rows_dict)
                session.valid_rows = valid_cnt
                session.warning_rows = warning_cnt
                session.duplicate_rows = duplicate_cnt
                session.error_rows = error_cnt
                session.save(
                    update_fields=[
                        "status",
                        "total_rows",
                        "valid_rows",
                        "warning_rows",
                        "duplicate_rows",
                        "error_rows",
                    ]
                )

            messages.info(
                request,
                f"Staged '{uploaded_file.name}': {valid_cnt} valid, {warning_cnt} warnings, "
                f"{duplicate_cnt} duplicates, {error_cnt} errors. No permanent records were written.",
            )
            return HttpResponseRedirect(f"{base_url}?tab=import&session_id={session.id}")

        elif action == "confirm":
            session_id = request.POST.get("session_id")
            duplicate_policy = request.POST.get("duplicate_policy", "skip")
            session = _get_session_by_id(session_id)
            if not session:
                messages.error(request, "Import session not found or invalid session ID.")
                return HttpResponseRedirect(f"{base_url}?tab=import")

            if session.status == "CANCELLED":
                messages.error(request, "This import session was cancelled and cannot be committed.")
                return HttpResponseRedirect(f"{base_url}?tab=import&session_id={session.id}")

            if _is_session_expired(session):
                messages.error(
                    request,
                    "This import session has expired. Please upload the spreadsheet again.",
                )
                return HttpResponseRedirect(f"{base_url}?tab=import&session_id={session.id}")

            try:
                result = commit_import_session(session, duplicate_policy)
                created_c = result.get("created_companies_count", result.get("created_companies", 0))
                created_o = result.get("created_opportunities_count", result.get("created_opportunities", 0))
                updated_o = result.get("updated_opportunities", 0)
                skipped = result.get("skipped_count", 0)
                messages.success(
                    request,
                    f"Import committed: {created_c} companies created, {created_o} opportunities created, "
                    f"{updated_o} updated, {skipped} skipped.",
                )
                return HttpResponseRedirect(
                    f"{base_url}?tab=import&committed=1&session_id={session.id}"
                )
            except CommitImportError as e:
                messages.error(request, f"Import commit failed: {e}")
                return HttpResponseRedirect(f"{base_url}?tab=import&session_id={session.id}")

        elif action == "cancel":
            session_id = request.POST.get("session_id")
            session = _get_session_by_id(session_id)
            if not session:
                messages.error(request, "Import session not found or invalid session ID.")
                return HttpResponseRedirect(f"{base_url}?tab=import")

            if session.status in ("COMPLETED", "PROCESSING"):
                messages.error(
                    request,
                    "Cannot cancel an import session that is currently processing or already completed.",
                )
                return HttpResponseRedirect(f"{base_url}?tab=import&session_id={session.id}")

            with transaction.atomic():
                session.rows.all().delete()
                session.status = "CANCELLED"
                session.save(update_fields=["status"])

            messages.info(
                request,
                f"Import session '{session.file_name}' was cancelled and staged rows were cleared.",
            )
            return HttpResponseRedirect(f"{base_url}?tab=import")

    # ---------------------------------------------------------
    # RENDER CONTEXT
    # ---------------------------------------------------------
    session_id = request.GET.get("session_id")
    staging_session = None
    committed_session = None
    cancelled_session = None
    session_expired = False
    committable_rows_count = 0
    preview_page = None
    preview_rows = []
    row_status_filter = request.GET.get("row_status", "ALL").upper()
    if row_status_filter not in ("ALL", "VALID", "WARNING", "DUPLICATE", "ERROR"):
        row_status_filter = "ALL"
    row_search = request.GET.get("row_q", "").strip()

    if session_id:
        s = _get_session_by_id(session_id)
        if not s:
            messages.error(request, "The requested import session could not be found.")
        elif s.status == "COMPLETED" or (request.GET.get("committed") == "1" and s.status == "COMPLETED"):
            committed_session = s
        elif s.status == "CANCELLED":
            cancelled_session = s
        else:
            staging_session = s
            session_expired = _is_session_expired(s)
            rows_qs = s.rows.all().order_by("row_number")
            committable_rows_count = rows_qs.filter(is_selected=True).count()
            if row_status_filter != "ALL":
                rows_qs = rows_qs.filter(status=row_status_filter)
            if row_search:
                rows_qs = rows_qs.filter(
                    Q(normalized_data__company_name__icontains=row_search)
                    | Q(normalized_data__designation__icontains=row_search)
                    | Q(normalized_data__batch__icontains=row_search)
                )
            paginator = Paginator(rows_qs, STAGING_PREVIEW_PAGE_SIZE)
            preview_page = paginator.get_page(request.GET.get("page", 1))
            preview_rows = preview_page.object_list

    available_batches = [
        b
        for b in (
            PlacementOpportunity.objects.exclude(batch__isnull=True)
            .exclude(batch="")
            .values_list("batch", flat=True)
            .distinct()
            .order_by("-batch")
        )
        if str(b).strip().lower() not in ("nan", "none", "null")
    ]

    recent_sessions = []
    try:
        qs = (
            ImportSession.objects.select_related("uploaded_by")
            .defer("column_mapping", "summary")
            .order_by("-created_at")[:10]
        )
        for rs in qs:
            rs.is_expired = _is_session_expired(rs)
            recent_sessions.append(rs)
    except Exception:
        logger.exception("Failed to load recent ImportSession records in placement_import_export_view")
        messages.warning(
            request,
            "Recent import sessions could not be loaded right now. Check server logs or database migrations.",
        )

    context = {
        **admin.site.each_context(request),
        "title": "Placement (Import & Export)",
        "active_tab": active_tab,
        "staging_session": staging_session,
        "committed_session": committed_session,
        "cancelled_session": cancelled_session,
        "session_expired": session_expired,
        "committable_rows_count": committable_rows_count,
        "preview_page": preview_page,
        "preview_rows": preview_rows,
        "row_status_filter": row_status_filter,
        "row_search": row_search,
        "recent_sessions": recent_sessions,
        # Export context
        "available_batches": list(available_batches),
        "selected_batch": batch_filter,
        "selected_type": type_filter,
        "search_query": search_query,
        "total_export_count": export_qs.count(),
        "export_preview_rows": export_qs.order_by("-created_at")[:25],
    }

    return render(request, "admin/placements/placement_import_export.html", context)


# ---------------------------------------------------------
# REGISTER STANDALONE ADMIN URL (outside /placements/company/
# so Unfold does not highlight both sidebar items as active)
# ---------------------------------------------------------
if not getattr(admin.site, "_placements_import_export_patched", False):
    _original_get_urls = admin.site.get_urls

    def _placements_get_urls():
        custom_urls = [
            path(
                "placements/import-export/",
                admin.site.admin_view(placement_import_export_view),
                name="placements_placement_import_export",
            ),
        ]
        return custom_urls + _original_get_urls()

    admin.site.get_urls = _placements_get_urls
    admin.site._placements_import_export_patched = True


# ---------------------------------------------------------
# MODEL ADMIN REGISTRATIONS
# ---------------------------------------------------------

@admin.register(Company)
class CompanyAdmin(ModelAdmin):
    list_display = (
        "name",
        "website",
        "created_at",
    )
    search_fields = ("name", "website")
    list_filter = ("created_at",)
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(PlacementOpportunity)
class PlacementOpportunityAdmin(ModelAdmin):
    list_display = (
        "company",
        "batch",
        "designation",
        "placement_internship",
        "tech_nontech",
        "emolument_raw",
        "number_of_offers",
        "created_at",
    )
    search_fields = ("company__name", "designation", "batch")
    list_filter = ("batch", "placement_internship", "tech_nontech")
    readonly_fields = ("id", "created_at", "updated_at")


class ImportedRowInline(TabularInline):
    model = ImportedRow
    extra = 0
    max_num = 0
    can_delete = False
    fields = ("row_number", "source_sr_no", "status", "company_display", "designation_display", "is_selected")
    readonly_fields = ("row_number", "source_sr_no", "status", "company_display", "designation_display", "is_selected")
    verbose_name = "Staged Row (first 50 shown)"
    verbose_name_plural = "Staged Rows (first 50 shown — open Import Tool for full review)"

    def get_queryset(self, request):
        return super().get_queryset(request).filter(row_number__lte=ADMIN_INLINE_ROW_LIMIT).order_by("row_number")

    def company_display(self, obj):
        return _safe_dict(obj.normalized_data).get("company_name") or "-"
    company_display.short_description = "Company"

    def designation_display(self, obj):
        return _safe_dict(obj.normalized_data).get("designation") or "-"
    designation_display.short_description = "Designation"

    def has_add_permission(self, request, obj=None):
        return False

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(ImportSession)
class ImportSessionAdmin(ModelAdmin):
    list_select_related = ("uploaded_by",)
    list_display = (
        "file_name",
        "uploaded_by",
        "status_badge",
        "total_rows",
        "valid_rows",
        "warning_rows",
        "duplicate_rows",
        "error_rows",
        "created_at",
        "open_import_ui",
    )
    list_filter = ("status", "created_at")
    search_fields = ("file_name", "uploaded_by__email")
    actions = ["cancel_selected_sessions"]
    readonly_fields = (
        "id",
        "uploaded_by",
        "file_name",
        "file_type",
        "file_size",
        "status_badge",
        "total_rows",
        "valid_rows",
        "warning_rows",
        "duplicate_rows",
        "error_rows",
        "processed_rows",
        "column_mapping",
        "duplicate_policy",
        "summary",
        "created_at",
        "expires_at",
        "completed_at",
        "open_import_ui",
    )
    exclude = ("status",)
    inlines = [ImportedRowInline]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def status_badge(self, obj):
        if not obj or not getattr(obj, "pk", None):
            return "-"
        expired = _is_session_expired(obj)
        status_val = getattr(obj, "status", None) or ""
        try:
            display_label = "Expired" if expired else (obj.get_status_display() or status_val or "-")
        except Exception:
            display_label = "Expired" if expired else (status_val or "-")
        palette = {
            "COMPLETED": ("#dcfce7", "#166534"),
            "VALIDATED": ("#dbeafe", "#1e40af"),
            "PARSED": ("#dbeafe", "#1e40af"),
            "VALIDATING": ("#fef3c7", "#92400e"),
            "PROCESSING": ("#fef3c7", "#92400e"),
            "PENDING": ("#f3f4f6", "#374151"),
            "FAILED": ("#fee2e2", "#991b1b"),
            "CANCELLED": ("#f3f4f6", "#6b7280"),
        }
        if expired:
            bg, fg = "#f3f4f6", "#6b7280"
        else:
            bg, fg = palette.get(status_val, ("#f3f4f6", "#374151"))
        return format_html(
            '<span style="background-color:{};color:{};padding:2px 8px;border-radius:9999px;'
            'font-size:11px;font-weight:600;display:inline-block;">{}</span>',
            bg,
            fg,
            display_label,
        )
    status_badge.short_description = "Status"
    status_badge.admin_order_field = "status"

    def open_import_ui(self, obj):
        if not obj or not getattr(obj, "pk", None):
            return "-"
        base_url = reverse("admin:placements_placement_import_export")
        if obj.status == "COMPLETED":
            url = f"{base_url}?tab=import&committed=1&session_id={obj.id}"
            label = "View Report"
            bg, border, fg = "#ffffff", "#d1d5db", "#166534"
        elif obj.status == "CANCELLED":
            return mark_safe(
                '<span style="color:#6b7280;font-size:12px;">No active preview</span>'
            )
        elif _is_session_expired(obj):
            url = f"{base_url}?tab=import&session_id={obj.id}"
            label = "View Expired"
            bg, border, fg = "#f9fafb", "#d1d5db", "#4b5563"
        elif obj.status == "FAILED":
            url = f"{base_url}?tab=import&session_id={obj.id}"
            label = "Inspect / Retry"
            bg, border, fg = "#fef2f2", "#fca5a5", "#991b1b"
        else:
            url = f"{base_url}?tab=import&session_id={obj.id}"
            label = "Open Preview"
            bg, border, fg = "#153f74", "#153f74", "#ffffff"
        return format_html(
            '<a href="{}" style="background-color:{};color:{};border:1px solid {};padding:4px 10px;'
            'border-radius:6px;font-weight:600;font-size:12px;text-decoration:none;display:inline-block;">{}</a>',
            url,
            bg,
            fg,
            border,
            label,
        )
    open_import_ui.short_description = "Import Tool"

    @admin.action(description="Cancel selected staging sessions and clear staged rows")
    def cancel_selected_sessions(self, request, queryset):
        cancellable = queryset.exclude(status__in=("COMPLETED", "PROCESSING", "CANCELLED"))
        count = 0
        with transaction.atomic():
            for session in cancellable:
                session.rows.all().delete()
                session.status = "CANCELLED"
                session.save(update_fields=["status"])
                count += 1
        skipped = queryset.count() - count
        msg = f"Cancelled {count} staging session(s) and cleared their temporary rows."
        if skipped:
            msg += f" Skipped {skipped} completed, processing, or already cancelled session(s)."
        self.message_user(request, msg, level=messages.INFO)


@admin.register(ImportedRow)
class ImportedRowAdmin(ModelAdmin):
    list_display = (
        "row_number",
        "session",
        "source_sr_no",
        "status",
        "is_selected",
        "company_display",
        "designation_display",
    )
    list_filter = ("status", "is_selected", "session__file_name")
    search_fields = ("source_sr_no", "session__file_name")

    def get_queryset(self, request):
        return super().get_queryset(request).select_related("session")

    def company_display(self, obj):
        return _safe_dict(obj.normalized_data).get("company_name") or "-"
    company_display.short_description = "Company"

    def designation_display(self, obj):
        return _safe_dict(obj.normalized_data).get("designation") or "-"
    designation_display.short_description = "Designation"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


# ---------------------------------------------------------
# NOTICE DATA MANAGEMENT REGISTERS (READ-ONLY ADMIN VIEWS)
# ---------------------------------------------------------

from placements.models_registry import (  # noqa: E402
    DutyAssignment,
    DutyChartRecord,
    InfrastructureItem,
    InfrastructureNoticeRecord,
    InternshipNoticeRecord,
    InternshipRoleOffer,
    NoticeSyncLog,
    PlacementJobProfile,
    PlacementNoticeRecord,
    SkillTag,
    TrainingNoticeRecord,
)


class _ReadOnlyInlineMixin:
    extra = 0
    max_num = 0
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False

    def has_change_permission(self, request, obj=None):
        return False


class _ReadOnlyRegisterAdminMixin:
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


class PlacementJobProfileInline(_ReadOnlyInlineMixin, TabularInline):
    model = PlacementJobProfile
    fields = ("job_profile", "employment_type", "ctc_raw", "ctc_min_lpa", "ctc_max_lpa", "is_active")
    readonly_fields = fields


@admin.register(PlacementNoticeRecord)
class PlacementNoticeRecordAdmin(_ReadOnlyRegisterAdminMixin, ModelAdmin):
    list_display = ("serial_number", "company_name", "academic_session", "notice_date", "status", "last_synced_at")
    list_filter = ("status", "academic_session")
    search_fields = ("serial_number", "company_name")
    inlines = [PlacementJobProfileInline]


class InternshipRoleOfferInline(_ReadOnlyInlineMixin, TabularInline):
    model = InternshipRoleOffer
    fields = ("role_title", "offer_type", "stipend_raw", "stipend_amount", "is_paid", "is_active")
    readonly_fields = fields


@admin.register(InternshipNoticeRecord)
class InternshipNoticeRecordAdmin(_ReadOnlyRegisterAdminMixin, ModelAdmin):
    list_display = ("serial_number", "company_name", "academic_session", "notice_date", "status", "last_synced_at")
    list_filter = ("status", "academic_session")
    search_fields = ("serial_number", "company_name")
    inlines = [InternshipRoleOfferInline]


@admin.register(TrainingNoticeRecord)
class TrainingNoticeRecordAdmin(_ReadOnlyRegisterAdminMixin, ModelAdmin):
    list_display = ("serial_number", "program_name", "trainer_organization", "training_mode", "start_date", "status")
    list_filter = ("status", "academic_session", "training_mode")
    search_fields = ("serial_number", "program_name", "trainer_organization")


class InfrastructureItemInline(_ReadOnlyInlineMixin, TabularInline):
    model = InfrastructureItem
    fields = ("category_or_particulars", "requirements", "remarks", "is_active")
    readonly_fields = fields


@admin.register(InfrastructureNoticeRecord)
class InfrastructureNoticeRecordAdmin(_ReadOnlyRegisterAdminMixin, ModelAdmin):
    list_display = ("serial_number", "notice_title", "infra_category", "location_venue", "notice_date", "status")
    list_filter = ("status", "infra_category", "academic_session")
    search_fields = ("serial_number", "notice_title", "location_venue")
    inlines = [InfrastructureItemInline]


class DutyAssignmentInline(_ReadOnlyInlineMixin, TabularInline):
    model = DutyAssignment
    fields = ("faculty_name", "department_name", "duty_date", "start_time", "assigned_responsibility", "is_active")
    readonly_fields = fields


@admin.register(DutyChartRecord)
class DutyChartRecordAdmin(_ReadOnlyRegisterAdminMixin, ModelAdmin):
    list_display = ("serial_number", "title", "location", "notice_date", "status", "last_synced_at")
    list_filter = ("status", "academic_session")
    search_fields = ("serial_number", "title", "location")
    inlines = [DutyAssignmentInline]


@admin.register(SkillTag)
class SkillTagAdmin(ModelAdmin):
    list_display = ("name", "slug", "category", "created_at")
    search_fields = ("name", "slug")


@admin.register(NoticeSyncLog)
class NoticeSyncLogAdmin(_ReadOnlyRegisterAdminMixin, ModelAdmin):
    list_display = ("created_at", "notice", "category", "event_type", "status", "records_created", "records_updated", "records_deactivated")
    list_filter = ("category", "status", "event_type")
    search_fields = ("notice__subject", "notice__sr_no", "error_message")
