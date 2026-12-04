"""Django Admin configuration for the TCET TNP Placement Reports module.

All four official report sheets are managed here with full CRUD capability:
  - PlacementReport (main report + Phase-I process table)
  - PlacementRegisterEntry (Placement Register)
  - CompanyRecord (List of Companies)
  - PhaseWiseReport (Phase-wise breakdown)
  - MasterReportUploadJob (chunked upload jobs / audit log)
"""

from __future__ import annotations

import json
import logging

from django.contrib import admin, messages
from django.db.models import Count, QuerySet
from django.http import HttpRequest
from django.utils.html import format_html
from django.utils.safestring import mark_safe

from .models import (
    CompanyRecord,
    MasterReportUploadJob,
    MasterSheetRow,
    PhaseWiseReport,
    PlacementRegisterEntry,
    PlacementReport,
)

logger = logging.getLogger(__name__)


# ─── Inline editors ───────────────────────────────────────────────────────────


class PlacementRegisterEntryInline(admin.TabularInline):
    """Placement Register entries editable directly under a report."""

    model = PlacementRegisterEntry
    extra = 1
    ordering = ("sr_no",)
    fields = (
        "sr_no",
        "branch",
        "division",
        "tnp_uid",
        "student_name",
        "employer_visit_date",
        "employer_category",
        "placement_type",
        "employer_name",
        "stipend_offered",
        "salary_lpa",
        "num_offers",
        "dual_offer",
        "campus_on_off",
        "remark",
    )
    show_change_link = True


class CompanyRecordInline(admin.TabularInline):
    """Company records editable directly under a report."""

    model = CompanyRecord
    extra = 1
    ordering = ("company_name",)
    fields = (
        "company_name",
        "first_visit_year",
        "mnc_status",
        "criteria_yes_no",
        "technical_yes_no",
        "batch_data",
        "is_current_batch",
    )
    show_change_link = True


class PhaseWiseReportInline(admin.StackedInline):
    """Phase-wise report (I / II / III) editable under a report."""

    model = PhaseWiseReport
    extra = 0
    ordering = ("phase",)
    fields = (
        "phase",
        ("total_admitted", "opt_out", "interested", "eligible"),
        ("companies_visited", "students_placed", "off_campus_placed"),
        "monthly_data",
        ("due_date", "completion_date"),
        "reason_if_late",
    )
    show_change_link = True


# ─── PlacementReport (main admin) ─────────────────────────────────────────────


@admin.register(PlacementReport)
class PlacementReportAdmin(admin.ModelAdmin):
    """Main Placement Data Analysis Report — TCET/TNP/FRM/IP-06/09."""

    # ── List view ──────────────────────────────────────────────────────────
    list_display = (
        "batch",
        "program",
        "report_no",
        "report_date",
        "admitted_final_year",
        "interested",
        "eligible",
        "placed_count",
        "companies_count",
        "is_draft",
        "updated_at",
    )
    list_display_links = ("batch", "program", "report_no")
    list_filter = ("batch", "program", "is_draft", "revision")
    search_fields = ("batch", "program", "report_no", "ref_no")
    ordering = ("-batch", "program")
    date_hierarchy = "report_date"
    list_per_page = 25

    # ── Detail form ────────────────────────────────────────────────────────
    fieldsets = (
        (
            "📋 Document Metadata",
            {
                "fields": (
                    ("batch", "program"),
                    ("ref_no", "report_no", "revision"),
                    "report_date",
                    "is_draft",
                )
            },
        ),
        (
            "🎓 Student Admission & Consent (Section 05)",
            {
                "fields": (
                    ("admitted_final_year", "opt_out"),
                    ("interested", "eligible", "not_eligible"),
                )
            },
        ),
        (
            "📅 Completion Info",
            {
                "classes": ("collapse",),
                "fields": (("due_date", "completion_date"), "reason_if_late"),
            },
        ),
        (
            "✍️ Signatories",
            {
                "classes": ("collapse",),
                "fields": ("signatories",),
                "description": (
                    "JSON: {clerk, placement_officer, dean, vice_principal} "
                    "each with {name, designation, date}."
                ),
            },
        ),
        (
            "📌 Copy To",
            {
                "classes": ("collapse",),
                "fields": ("copy_to",),
                "description": 'JSON list, e.g. ["Principal", "Vice Principal", "All Deans"].',
            },
        ),
        (
            "📊 Phase-I Processes (Section 01)",
            {
                "classes": ("collapse",),
                "fields": ("phase1_processes",),
                "description": (
                    "JSON array of company drive rows. "
                    "Updated automatically when a Master DB is uploaded or "
                    '"Recalculate" is triggered from the portal.'
                ),
            },
        ),
        (
            "🔧 Extra Metadata",
            {
                "classes": ("collapse",),
                "fields": ("extra_metadata",),
            },
        ),
    )
    readonly_fields = ("created_at", "updated_at")
    inlines = [PhaseWiseReportInline, PlacementRegisterEntryInline, CompanyRecordInline]

    # ── Custom list columns ────────────────────────────────────────────────
    @admin.display(description="Placed (Reg. rows)")
    def placed_count(self, obj: PlacementReport) -> int:
        return getattr(obj, "_placed_count", obj.register_entries.count())

    @admin.display(description="Companies")
    def companies_count(self, obj: PlacementReport) -> int:
        return getattr(obj, "_companies_count", obj.company_records.count())

    def get_queryset(self, request: HttpRequest) -> QuerySet:
        qs = super().get_queryset(request)
        qs = qs.annotate(
            _placed_count=Count("register_entries", distinct=True),
            _companies_count=Count("company_records", distinct=True),
        )
        return qs

    # ── Admin actions ──────────────────────────────────────────────────────
    actions = ["recalculate_selected_reports", "mark_as_draft", "mark_as_final"]

    @admin.action(description="🔄 Recalculate phase-wise stats & dual-offer flags for selected reports")
    def recalculate_selected_reports(self, request: HttpRequest, queryset: QuerySet) -> None:
        from .calculator import rebuild_report_from_register

        ok = 0
        errors = 0
        for report in queryset:
            try:
                rebuild_report_from_register(report, overwrite_phase1=False)
                ok += 1
            except Exception as exc:
                errors += 1
                logger.exception("Admin recalculate failed for report %s: %s", report.pk, exc)
        if ok:
            self.message_user(request, f"Recalculated {ok} report(s) successfully.", messages.SUCCESS)
        if errors:
            self.message_user(request, f"{errors} report(s) failed to recalculate — check server logs.", messages.ERROR)

    @admin.action(description="📝 Mark selected reports as Draft")
    def mark_as_draft(self, request: HttpRequest, queryset: QuerySet) -> None:
        updated = queryset.update(is_draft=True)
        self.message_user(request, f"Marked {updated} report(s) as Draft.", messages.SUCCESS)

    @admin.action(description="✅ Mark selected reports as Final (not draft)")
    def mark_as_final(self, request: HttpRequest, queryset: QuerySet) -> None:
        updated = queryset.update(is_draft=False)
        self.message_user(request, f"Marked {updated} report(s) as Final.", messages.SUCCESS)


# ─── PlacementRegisterEntry ────────────────────────────────────────────────────


@admin.register(PlacementRegisterEntry)
class PlacementRegisterEntryAdmin(admin.ModelAdmin):
    """Student Placement Register — TCET/TNP/FRM/IP-06/02."""

    list_display = (
        "sr_no",
        "report_link",
        "branch",
        "division",
        "tnp_uid",
        "student_name",
        "employer_name",
        "employer_category",
        "placement_type",
        "salary_lpa",
        "campus_on_off",
        "dual_offer",
    )
    list_display_links = ("sr_no", "student_name")
    list_filter = (
        "employer_category",
        "placement_type",
        "campus_on_off",
        "dual_offer",
        "report__batch",
        "report__program",
    )
    search_fields = ("student_name", "tnp_uid", "employer_name", "branch")
    ordering = ("report__batch", "report__program", "sr_no")
    autocomplete_fields = ("report",)
    list_select_related = ("report",)
    list_per_page = 50
    fieldsets = (
        (
            "Report",
            {
                "fields": ("report",),
            },
        ),
        (
            "Student Details",
            {
                "fields": (
                    ("sr_no", "branch", "division"),
                    ("tnp_uid", "student_name"),
                    ("dual_offer", "campus_on_off"),
                )
            },
        ),
        (
            "Employer Details",
            {
                "fields": (
                    ("employer_visit_date", "employer_category", "placement_type"),
                    "employer_name",
                    ("stipend_offered", "salary_lpa", "num_offers"),
                    "remark",
                    "date_of_joining",
                )
            },
        ),
    )

    @admin.display(description="Report", ordering="report__batch")
    def report_link(self, obj: PlacementRegisterEntry) -> str:
        return format_html(
            '<a href="../placementreport/{}/change/">{}</a>',
            obj.report_id,
            str(obj.report),
        )

    # Trigger phase recalculation after saving from admin
    def save_model(self, request: HttpRequest, obj: PlacementRegisterEntry, form, change: bool) -> None:
        super().save_model(request, obj, form, change)
        try:
            from .calculator import rebuild_report_from_register

            rebuild_report_from_register(obj.report, overwrite_phase1=False)
        except Exception as exc:
            logger.exception("Auto-recalculate after register entry save failed: %s", exc)

    def delete_model(self, request: HttpRequest, obj: PlacementRegisterEntry) -> None:
        report = obj.report
        super().delete_model(request, obj)
        try:
            from .calculator import rebuild_report_from_register

            rebuild_report_from_register(report, overwrite_phase1=False)
        except Exception as exc:
            logger.exception("Auto-recalculate after register entry delete failed: %s", exc)


# ─── CompanyRecord ─────────────────────────────────────────────────────────────


@admin.register(CompanyRecord)
class CompanyRecordAdmin(admin.ModelAdmin):
    """Batch-wise Company Record — TCET/T&P/FRM/IP-06/11."""

    list_display = (
        "company_name",
        "report_link",
        "first_visit_year",
        "mnc_status",
        "criteria_yes_no",
        "technical_yes_no",
        "is_current_batch",
        "batch_summary",
        "updated_at",
    )
    list_display_links = ("company_name",)
    list_filter = ("mnc_status", "is_current_batch", "report__batch", "report__program")
    search_fields = ("company_name", "report__batch", "report__program")
    ordering = ("report__batch", "company_name")
    autocomplete_fields = ("report",)
    list_select_related = ("report",)
    list_per_page = 50
    fieldsets = (
        (
            "Report Association",
            {
                "fields": ("report", "is_current_batch"),
            },
        ),
        (
            "Company Details",
            {
                "fields": (
                    "company_name",
                    ("first_visit_year", "mnc_status"),
                    ("criteria_yes_no", "technical_yes_no"),
                    "notes",
                )
            },
        ),
        (
            "Batch-wise Placement Counts",
            {
                "fields": ("batch_data",),
                "description": (
                    'JSON object with batch years as keys, e.g. {"2019": "28", "2027": "In Process"}. '
                    "Updated automatically when a Master DB is uploaded."
                ),
            },
        ),
    )

    @admin.display(description="Report", ordering="report__batch")
    def report_link(self, obj: CompanyRecord) -> str:
        if obj.report_id:
            return format_html(
                '<a href="../placementreport/{}/change/">{}</a>',
                obj.report_id,
                str(obj.report),
            )
        return mark_safe("<em>Global</em>")

    @admin.display(description="Batch History (recent)")
    def batch_summary(self, obj: CompanyRecord) -> str:
        data = obj.batch_data or {}
        # Show up to 4 most recent batches
        pairs = sorted(data.items(), reverse=True)[:4]
        parts = [f"{y}: {v}" for y, v in pairs]
        return " | ".join(parts) if parts else "—"


# ─── PhaseWiseReport ──────────────────────────────────────────────────────────


@admin.register(PhaseWiseReport)
class PhaseWiseReportAdmin(admin.ModelAdmin):
    """Phase-wise Placement Data — Phase I / II / III."""

    list_display = (
        "report",
        "phase",
        "total_admitted",
        "interested",
        "eligible",
        "companies_visited",
        "students_placed",
        "off_campus_placed",
        "sub_total",
        "placement_percentage_display",
        "due_date",
        "completion_date",
    )
    list_display_links = ("report", "phase")
    list_filter = ("phase", "report__batch", "report__program")
    search_fields = ("report__batch", "report__program")
    ordering = ("report__batch", "report__program", "phase")
    autocomplete_fields = ("report",)
    list_select_related = ("report",)
    list_per_page = 50
    fieldsets = (
        (
            "Report",
            {"fields": ("report", "phase")},
        ),
        (
            "Student Numbers",
            {
                "fields": (
                    ("total_admitted", "opt_out", "opted_higher_studies"),
                    ("interested", "eligible"),
                    ("companies_visited", "students_placed", "off_campus_placed"),
                )
            },
        ),
        (
            "Monthly Breakdown",
            {
                "fields": ("monthly_data",),
                "description": (
                    'JSON: {"JUNE": {"companies": 2, "placed": 3}, "JULY": {...}, ...}. '
                    "Keys are abbreviated month names (JUNE, JULY, AUG, SEPT, OCT, NOV, DEC / JAN, FEB, MAR, APR, MAY)."
                ),
            },
        ),
        (
            "Completion Info",
            {
                "classes": ("collapse",),
                "fields": (("due_date", "completion_date"), "reason_if_late"),
            },
        ),
    )

    @admin.display(description="% Placed", ordering="students_placed")
    def placement_percentage_display(self, obj: PhaseWiseReport) -> str:
        pct = obj.placement_percentage
        colour = "#2ecc71" if pct >= 70 else ("#f39c12" if pct >= 40 else "#e74c3c")
        return format_html(
            '<span style="color:{}; font-weight:bold">{:.1f}%</span>', colour, pct
        )


# ─── MasterReportUploadJob ────────────────────────────────────────────────────


@admin.register(MasterReportUploadJob)
class MasterReportUploadJobAdmin(admin.ModelAdmin):
    """Chunked upload jobs — audit log and status tracker."""

    list_display = (
        "id_short",
        "file_name",
        "target_batch",
        "target_program",
        "import_mode",
        "status_badge",
        "progress_pct",
        "progress_message",
        "uploaded_by",
        "created_at",
        "completed_at",
    )
    list_display_links = ("id_short", "file_name")
    list_filter = ("status", "target_batch", "target_program", "import_mode")
    search_fields = ("file_name", "target_batch", "target_program")
    ordering = ("-created_at",)
    readonly_fields = (
        "id",
        "uploaded_by",
        "file_name",
        "file_size",
        "total_chunks",
        "received_chunks",
        "status",
        "progress_pct",
        "progress_message",
        "temp_dir",
        "summary_pretty",
        "error_message",
        "created_at",
        "updated_at",
        "completed_at",
    )
    fieldsets = (
        (
            "Job Identity",
            {"fields": ("id", "uploaded_by", "created_at", "updated_at", "completed_at")},
        ),
        (
            "File",
            {"fields": ("file_name", "file_size", "total_chunks", "received_chunks", "temp_dir")},
        ),
        (
            "Target",
            {"fields": (("target_batch", "target_program", "import_mode"),)},
        ),
        (
            "Progress",
            {"fields": ("status", "progress_pct", "progress_message", "error_message")},
        ),
        (
            "Result Summary",
            {"fields": ("summary_pretty",), "classes": ("collapse",)},
        ),
    )
    list_per_page = 30

    @admin.display(description="Job ID")
    def id_short(self, obj: MasterReportUploadJob) -> str:
        return str(obj.id)[:8] + "…"

    @admin.display(description="Status")
    def status_badge(self, obj: MasterReportUploadJob) -> str:
        colours = {
            "UPLOADING": "#3498db",
            "PROCESSING": "#f39c12",
            "COMPLETED": "#2ecc71",
            "FAILED": "#e74c3c",
        }
        c = colours.get(obj.status, "#95a5a6")
        return format_html(
            '<span style="background:{};color:#fff;padding:2px 8px;border-radius:4px;">{}</span>',
            c,
            obj.status,
        )

    @admin.display(description="Summary (JSON)")
    def summary_pretty(self, obj: MasterReportUploadJob) -> str:
        try:
            pretty = json.dumps(obj.summary, indent=2)
        except Exception:
            pretty = str(obj.summary)
        return format_html("<pre style='font-size:12px;'>{}</pre>", pretty)

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False  # Jobs are created by the upload endpoint, not manually

    def has_change_permission(self, request: HttpRequest, obj=None) -> bool:
        return False  # Upload jobs are read-only in admin — view only


@admin.register(MasterSheetRow)
class MasterSheetRowAdmin(admin.ModelAdmin):
    """Editable Digital Mastersheet rows backed into report calculations."""

    list_display = (
        "report",
        "sr_no",
        "uid",
        "student_name",
        "branch",
        "consent",
        "eligible",
        "employer_name",
        "placement_status",
        "salary_lpa",
        "dual_offer",
    )
    list_display_links = ("sr_no", "uid", "student_name")
    list_filter = ("report__batch", "report__program", "placement_status", "eligible", "opt_out", "is_kt")
    search_fields = ("uid", "student_name", "employer_name", "branch")
    ordering = ("report", "sr_no")
    autocomplete_fields = ("report",)
    list_per_page = 50
