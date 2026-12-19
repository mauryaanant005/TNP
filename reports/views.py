"""API views for TCET T&P Placement Reports, Calculations, Exports, and 500 MB Chunked Uploads."""

from __future__ import annotations

import logging
import shutil
from pathlib import Path

from django.conf import settings
from django.db import transaction
from django.db.models import Max
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import SAFE_METHODS, BasePermission
from rest_framework.response import Response

from base.permissions import HasRole
from base.upload_validators import sanitize_upload_filename
from .calculator import (
    DEFAULT_SIGNATORIES,
    generate_report_from_portal_db,
    get_next_report_number,
    rebuild_report_from_register,
)
from .department_utils import CANONICAL_DEPARTMENTS, normalize_department_and_division
from .master_parser import MAX_MASTER_UPLOAD_BYTES, validate_master_file_magic
from .mastersheet import (
    compute_row_student_counts,
    export_mastersheet_xlsx,
    hydrate_master_rows_from_report,
    infer_count_mode,
    save_mastersheet_and_sync_report,
)
from .models import (
    CompanyRecord,
    MasterReportUploadJob,
    PhaseWiseReport,
    PlacementRegisterEntry,
    PlacementReport,
)
from .serializers import (
    CompanyRecordSerializer,
    CompanyRecordsBulkRequestSerializer,
    GenerateFromDbRequestSerializer,
    MasterReportUploadJobSerializer,
    MasterSheetSaveRequestSerializer,
    MasterUploadInitSerializer,
    PhaseWiseBulkRequestSerializer,
    PhaseWiseReportSerializer,
    PlacementRegisterEntrySerializer,
    PlacementReportListSerializer,
    PlacementReportSerializer,
    RegisterEntriesBulkRequestSerializer,
)
from .tasks import enqueue_master_database_job
from .xlsx_exporter import generate_official_xlsx

logger = logging.getLogger(__name__)

MAX_CHUNK_BYTES = 25 * 1024 * 1024  # 25 MB safety ceiling per single chunk request
ALLOWED_MASTER_EXTS = {".xlsx", ".xlsm", ".xls", ".csv", ".tsv"}


class HasReportAccess(BasePermission):
    """Allow principal/staff/placement_officer to read; restrict mutations to staff/placement_officer."""

    READ_ROLES = ("staff", "placement_officer", "principal")
    WRITE_ROLES = ("staff", "placement_officer")

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        if user.is_superuser:
            return True
        role = getattr(user, "role", None)
        if request.method in SAFE_METHODS:
            return role in self.READ_ROLES
        return role in self.WRITE_ROLES


class _OctetOrMultipartParser(MultiPartParser):
    """Preserve multipart handling while letting raw application/octet-stream bypass form parsing."""

    media_type = "multipart/form-data"


def _get_job_temp_dir(job: MasterReportUploadJob) -> Path:
    root = Path(settings.MEDIA_ROOT) / "tmp_master_uploads"
    root.mkdir(parents=True, exist_ok=True)
    if job.temp_dir:
        candidate = Path(job.temp_dir).resolve()
        if candidate.is_relative_to(root.resolve()):
            candidate.mkdir(parents=True, exist_ok=True)
            return candidate
    job_dir = (root / str(job.id)).resolve()
    job_dir.mkdir(parents=True, exist_ok=True)
    return job_dir


# ─── Options / Discovery ───────────────────────────────────────────────────────


@extend_schema(
    responses=OpenApiTypes.OBJECT,
    description="Return canonical TCET departments, available batches, and existing report summaries.",
)
@api_view(["GET"])
@permission_classes([HasReportAccess])
def report_options(request):
    from student.models import Student

    existing_reports = PlacementReport.objects.all().order_by("-batch", "program")
    report_batches = set(
        PlacementReport.objects.values_list("batch", flat=True).distinct()
    )
    student_batches = set(
        Student.objects.exclude(batch="").values_list("batch", flat=True).distinct()
    )
    all_batches = sorted(
        {str(b).strip() for b in (report_batches | student_batches | {"2027", "2026", "2025"}) if str(b).strip()},
        reverse=True,
    )

    known_codes = {d["code"]: d for d in CANONICAL_DEPARTMENTS}
    ordered_departments = list(CANONICAL_DEPARTMENTS)

    extra_programs = set(PlacementReport.objects.values_list("program", flat=True).distinct())
    for raw_dept in Student.objects.exclude(department="").values_list("department", flat=True).distinct():
        norm_dept, _ = normalize_department_and_division(raw_dept)
        if norm_dept:
            extra_programs.add(norm_dept)

    for prog in sorted(extra_programs):
        clean_p = (prog or "").strip()
        if clean_p and clean_p not in known_codes:
            known_codes[clean_p] = {"code": clean_p, "name": clean_p}
            ordered_departments.append(known_codes[clean_p])

    return Response(
        {
            "departments": ordered_departments,
            "batches": all_batches,
            "reports": PlacementReportListSerializer(existing_reports, many=True).data,
        }
    )


# ─── Placement Reports ─────────────────────────────────────────────────────────


@extend_schema(
    parameters=[
        OpenApiParameter("batch", OpenApiTypes.STR, required=False),
        OpenApiParameter("program", OpenApiTypes.STR, required=False),
    ],
    request=PlacementReportSerializer,
    responses=PlacementReportListSerializer(many=True),
)
@api_view(["GET", "POST"])
@permission_classes([HasReportAccess])
def report_list(request):
    if request.method == "GET":
        reports = PlacementReport.objects.all().order_by("-updated_at")
        batch = request.query_params.get("batch", "").strip()
        program = request.query_params.get("program", "").strip()
        if batch:
            reports = reports.filter(batch=batch)
        if program:
            reports = reports.filter(program__iexact=program)
        return Response(PlacementReportListSerializer(reports, many=True).data)

    data = request.data.copy()
    if not data.get("signatories"):
        data["signatories"] = DEFAULT_SIGNATORIES
    if not data.get("copy_to"):
        data["copy_to"] = ["Principal", "Vice Principal", "All Deans", "All HODs"]
    if not data.get("report_no") and data.get("batch") and data.get("program"):
        data["report_no"] = get_next_report_number(str(data["batch"]), str(data["program"]))

    serializer = PlacementReportSerializer(data=data)
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@extend_schema(
    request=PlacementReportSerializer,
    responses=PlacementReportSerializer,
)
@api_view(["GET", "PUT", "PATCH", "DELETE"])
@permission_classes([HasReportAccess])
def report_detail(request, pk):
    report = get_object_or_404(PlacementReport, pk=pk)

    if request.method == "GET":
        return Response(PlacementReportSerializer(report).data)

    if request.method in ("PUT", "PATCH"):
        partial = request.method == "PATCH"
        serializer = PlacementReportSerializer(report, data=request.data, partial=partial)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    report.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


# ─── Placement Register Entries ────────────────────────────────────────────────


@extend_schema(
    request=PlacementRegisterEntrySerializer,
    responses=PlacementRegisterEntrySerializer(many=True),
)
@api_view(["GET", "POST"])
@permission_classes([HasReportAccess])
def register_entry_list(request, report_pk):
    report = get_object_or_404(PlacementReport, pk=report_pk)

    if request.method == "GET":
        entries = report.register_entries.all()
        return Response(PlacementRegisterEntrySerializer(entries, many=True).data)

    data = request.data.copy()
    data["report"] = report.pk
    if not data.get("sr_no"):
        max_sr = report.register_entries.aggregate(m=Max("sr_no")).get("m") or 0
        data["sr_no"] = max_sr + 1
    if not data.get("branch"):
        data["branch"] = report.program

    serializer = PlacementRegisterEntrySerializer(data=data)
    if serializer.is_valid():
        with transaction.atomic():
            entry = serializer.save()
            if request.query_params.get("sync") == "true":
                sync_phase1 = request.query_params.get("sync_phase1", "true") == "true"
                rebuild_report_from_register(report, overwrite_phase1=sync_phase1)
                entry.refresh_from_db()
        return Response(PlacementRegisterEntrySerializer(entry).data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@extend_schema(
    request=PlacementRegisterEntrySerializer,
    responses=PlacementRegisterEntrySerializer,
)
@api_view(["GET", "PUT", "PATCH", "DELETE"])
@permission_classes([HasReportAccess])
def register_entry_detail(request, report_pk, pk):
    report = get_object_or_404(PlacementReport, pk=report_pk)
    entry = get_object_or_404(PlacementRegisterEntry, pk=pk, report=report)

    if request.method == "GET":
        return Response(PlacementRegisterEntrySerializer(entry).data)

    if request.method in ("PUT", "PATCH"):
        partial = request.method == "PATCH"
        data = request.data.copy()
        data["report"] = report.pk
        serializer = PlacementRegisterEntrySerializer(entry, data=data, partial=partial)
        if serializer.is_valid():
            with transaction.atomic():
                updated = serializer.save()
                if request.query_params.get("sync") == "true":
                    sync_phase1 = request.query_params.get("sync_phase1", "true") == "true"
                    rebuild_report_from_register(report, overwrite_phase1=sync_phase1)
                    updated.refresh_from_db()
            return Response(PlacementRegisterEntrySerializer(updated).data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        entry.delete()
        if request.query_params.get("sync") == "true":
            sync_phase1 = request.query_params.get("sync_phase1", "true") == "true"
            rebuild_report_from_register(report, overwrite_phase1=sync_phase1)
    return Response(status=status.HTTP_204_NO_CONTENT)


# ─── Company Records ───────────────────────────────────────────────────────────


@extend_schema(
    parameters=[
        OpenApiParameter("report_id", OpenApiTypes.INT, required=False),
        OpenApiParameter("program", OpenApiTypes.STR, required=False),
        OpenApiParameter("search", OpenApiTypes.STR, required=False),
        OpenApiParameter("current_batch_only", OpenApiTypes.STR, required=False),
    ],
    request=CompanyRecordSerializer,
    responses=CompanyRecordSerializer(many=True),
)
@api_view(["GET", "POST"])
@permission_classes([HasReportAccess])
def company_record_list(request):
    if request.method == "GET":
        report_id = request.query_params.get("report_id", "").strip()
        program = request.query_params.get("program", "").strip()
        search = request.query_params.get("search", "").strip()
        current = request.query_params.get("current_batch_only", "").strip()

        records = CompanyRecord.objects.all()
        if report_id.isdigit():
            records = records.filter(report_id=int(report_id))
        elif program:
            records = records.filter(report__program__iexact=program)

        if search:
            records = records.filter(company_name__icontains=search)
        if current == "true":
            records = records.filter(is_current_batch=True)
        return Response(CompanyRecordSerializer(records, many=True).data)

    serializer = CompanyRecordSerializer(data=request.data)
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@extend_schema(
    request=CompanyRecordSerializer,
    responses=CompanyRecordSerializer,
)
@api_view(["GET", "PUT", "PATCH", "DELETE"])
@permission_classes([HasReportAccess])
def company_record_detail(request, pk):
    record = get_object_or_404(CompanyRecord, pk=pk)

    if request.method == "GET":
        return Response(CompanyRecordSerializer(record).data)

    if request.method in ("PUT", "PATCH"):
        partial = request.method == "PATCH"
        serializer = CompanyRecordSerializer(record, data=request.data, partial=partial)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    record.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(
    request=CompanyRecordsBulkRequestSerializer,
    responses=CompanyRecordSerializer(many=True),
)
@api_view(["POST"])
@permission_classes([HasReportAccess])
def company_records_bulk(request, report_pk):
    """Replace all CompanyRecord rows scoped to the given report."""
    report = get_object_or_404(PlacementReport, pk=report_pk)
    req_ser = CompanyRecordsBulkRequestSerializer(data=request.data)
    req_ser.is_valid(raise_exception=True)
    companies_data = req_ser.validated_data["companies"]

    created = []
    with transaction.atomic():
        CompanyRecord.objects.filter(report=report).delete()
        for idx, raw_item in enumerate(companies_data, start=1):
            item = dict(raw_item)
            item.pop("id", None)
            item["report"] = report.pk
            ser = CompanyRecordSerializer(data=item)
            if not ser.is_valid():
                raise drf_serializers.ValidationError({f"row_{idx}": ser.errors})
            created.append(ser.save())

    return Response(CompanyRecordSerializer(created, many=True).data, status=status.HTTP_201_CREATED)


# ─── Phase-wise Reports ────────────────────────────────────────────────────────


@extend_schema(
    request=PhaseWiseReportSerializer,
    responses=PhaseWiseReportSerializer(many=True),
)
@api_view(["GET", "POST"])
@permission_classes([HasReportAccess])
def phase_report_list(request, report_pk):
    report = get_object_or_404(PlacementReport, pk=report_pk)

    if request.method == "GET":
        phases = report.phase_reports.all()
        return Response(PhaseWiseReportSerializer(phases, many=True).data)

    data = request.data.copy()
    data["report"] = report.pk
    serializer = PhaseWiseReportSerializer(data=data)
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@extend_schema(
    request=PhaseWiseReportSerializer,
    responses=PhaseWiseReportSerializer,
)
@api_view(["GET", "PUT", "PATCH"])
@permission_classes([HasReportAccess])
def phase_report_detail(request, report_pk, pk):
    report = get_object_or_404(PlacementReport, pk=report_pk)
    phase = get_object_or_404(PhaseWiseReport, pk=pk, report=report)

    if request.method == "GET":
        return Response(PhaseWiseReportSerializer(phase).data)

    partial = request.method == "PATCH"
    data = request.data.copy()
    data["report"] = report.pk
    serializer = PhaseWiseReportSerializer(phase, data=data, partial=partial)
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@extend_schema(
    request=PhaseWiseBulkRequestSerializer,
    responses=PhaseWiseReportSerializer(many=True),
)
@api_view(["POST"])
@permission_classes([HasReportAccess])
def phase_reports_bulk(request, report_pk):
    """Upsert Phase I, II, and III reports for a PlacementReport."""
    report = get_object_or_404(PlacementReport, pk=report_pk)
    req_ser = PhaseWiseBulkRequestSerializer(data=request.data)
    req_ser.is_valid(raise_exception=True)
    phases_data = req_ser.validated_data["phases"]

    saved = []
    with transaction.atomic():
        for idx, raw_phase in enumerate(phases_data, start=1):
            item = dict(raw_phase)
            phase_key = item.get("phase")
            if phase_key not in ("I", "II", "III"):
                raise drf_serializers.ValidationError({f"row_{idx}": f"Invalid phase '{phase_key}'."})
            existing = PhaseWiseReport.objects.filter(report=report, phase=phase_key).first()
            item.pop("id", None)
            item["report"] = report.pk
            ser = PhaseWiseReportSerializer(existing, data=item, partial=bool(existing))
            if not ser.is_valid():
                raise drf_serializers.ValidationError({f"phase_{phase_key}": ser.errors})
            saved.append(ser.save())

    return Response(PhaseWiseReportSerializer(saved, many=True).data, status=status.HTTP_200_OK)


# ─── Bulk save for register entries & recalculation ───────────────────────────


@extend_schema(
    request=RegisterEntriesBulkRequestSerializer,
    responses=PlacementRegisterEntrySerializer(many=True),
)
@api_view(["POST"])
@permission_classes([HasReportAccess])
def register_entries_bulk(request, report_pk):
    """Replace all register entries for a report with the given list."""
    report = get_object_or_404(PlacementReport, pk=report_pk)
    req_ser = RegisterEntriesBulkRequestSerializer(data=request.data)
    req_ser.is_valid(raise_exception=True)
    entries_data = req_ser.validated_data["entries"]

    with transaction.atomic():
        report.register_entries.all().delete()
        created = []
        for i, raw_entry in enumerate(entries_data, start=1):
            entry_data = dict(raw_entry)
            entry_data.pop("id", None)
            entry_data["report"] = report.pk
            if "sr_no" not in entry_data or not entry_data["sr_no"]:
                entry_data["sr_no"] = i
            serializer = PlacementRegisterEntrySerializer(data=entry_data)
            if serializer.is_valid():
                created.append(serializer.save())
            else:
                raise drf_serializers.ValidationError({f"row_{i}": serializer.errors})

        if request.query_params.get("sync") == "true":
            sync_phase1 = request.query_params.get("sync_phase1", "true") == "true"
            rebuild_report_from_register(report, overwrite_phase1=sync_phase1, _sync_master=True)
            created = list(report.register_entries.all().order_by("sr_no"))

    return Response(
        PlacementRegisterEntrySerializer(created, many=True).data,
        status=status.HTTP_201_CREATED,
    )


@extend_schema(
    request=OpenApiTypes.OBJECT,
    responses=PlacementReportSerializer,
)
@api_view(["POST"])
@permission_classes([HasReportAccess])
def report_recalculate(request, report_pk):
    """Recalculate Dual Offers, Phase-I processes, Phase-Wise breakdown, and Company records from Register."""
    report = get_object_or_404(PlacementReport, pk=report_pk)
    overwrite_phase1 = bool(request.data.get("overwrite_phase1", True)) if isinstance(request.data, dict) else True
    rebuild_report_from_register(report, overwrite_phase1=overwrite_phase1, _sync_master=True)
    report.refresh_from_db()
    return Response(PlacementReportSerializer(report).data, status=status.HTTP_200_OK)


@extend_schema(
    request=GenerateFromDbRequestSerializer,
    responses=OpenApiTypes.OBJECT,
)
@api_view(["POST"])
@permission_classes([HasReportAccess])
def report_generate_from_db(request):
    """Generate/refresh a 4-sheet report directly from live portal Student, Offer, and Drive records."""
    req_ser = GenerateFromDbRequestSerializer(data=request.data)
    req_ser.is_valid(raise_exception=True)
    batch = req_ser.validated_data["batch"].strip()
    program = req_ser.validated_data["program"].strip()

    try:
        report, summary = generate_report_from_portal_db(batch=batch, program=program)
    except ValueError as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as exc:
        logger.exception("Failed to generate report from portal DB (batch=%s, program=%s)", batch, program)
        return Response(
            {"detail": f"Failed to sync from portal DB: {exc}"},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    return Response(
        {
            "summary": summary,
            "report": PlacementReportSerializer(report).data,
        },
        status=status.HTTP_200_OK,
    )


@extend_schema(
    responses={(200, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"): OpenApiTypes.BINARY},
    description="Export the official 4-sheet Excel (.xlsx) workbook with embedded statistics bar charts.",
)
@api_view(["GET"])
@permission_classes([HasReportAccess])
def report_export_xlsx(request, report_pk):
    report = get_object_or_404(PlacementReport, pk=report_pk)
    stream = generate_official_xlsx(report)
    safe_prog = sanitize_upload_filename(report.program).replace("_", "-")
    safe_batch = sanitize_upload_filename(report.batch)
    filename = f"TCET_Placement_Report_{safe_batch}_{safe_prog}.xlsx"
    response = HttpResponse(
        stream.getvalue(),
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response


# ─── Draft save/load helpers ───────────────────────────────────────────────────


@extend_schema(
    parameters=[
        OpenApiParameter("batch", OpenApiTypes.STR, required=True),
        OpenApiParameter("program", OpenApiTypes.STR, required=False),
    ],
    responses=PlacementReportSerializer,
)
@api_view(["GET"])
@permission_classes([HasReportAccess])
def report_by_batch(request):
    """Get report by batch + program (case-insensitive fallback), or return 404."""
    batch = request.query_params.get("batch", "").strip()
    program = request.query_params.get("program", "MCA").strip()
    report = PlacementReport.objects.filter(batch=batch, program=program).first()
    if report is None and program:
        report = PlacementReport.objects.filter(batch=batch, program__iexact=program).first()
    if report is None:
        return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
    return Response(PlacementReportSerializer(report).data)


# ─── Digital Mastersheet (unified editable table -> updates all 4 sheets) ────


@extend_schema(
    parameters=[
        OpenApiParameter("batch", OpenApiTypes.STR, required=True),
        OpenApiParameter("program", OpenApiTypes.STR, required=True),
    ],
    responses=OpenApiTypes.OBJECT,
    description="Return the Digital Mastersheet rows, cohort counts, and statistics for a batch + department.",
)
@api_view(["GET"])
@permission_classes([HasReportAccess])
def master_sheet_get(request):
    """Fetch Digital Mastersheet for (batch, program), hydrating from report tables when needed."""
    batch = request.query_params.get("batch", "").strip()
    raw_program = request.query_params.get("program", "MCA").strip()
    if not batch:
        return Response({"detail": "Query parameter 'batch' is required."}, status=status.HTTP_400_BAD_REQUEST)

    norm_prog = "ALL" if raw_program.upper() == "ALL" else (normalize_department_and_division(raw_program)[0] or raw_program)
    report = (
        PlacementReport.objects.filter(batch=batch, program=norm_prog).first()
        or PlacementReport.objects.filter(batch=batch, program__iexact=norm_prog).first()
    )

    if report is None and norm_prog == "ALL":
        dept_reports = list(
            PlacementReport.objects.filter(batch=batch).exclude(program__iexact="ALL").order_by("program")
        )
        if dept_reports:
            combined_rows = []
            tot_adm = tot_opt = tot_elig = 0
            for dr in dept_reports:
                tot_adm += int(dr.admitted_final_year or 0)
                tot_opt += int(dr.opt_out or 0)
                tot_elig += int(dr.eligible or 0)
                for row in hydrate_master_rows_from_report(dr):
                    row["sr_no"] = len(combined_rows) + 1
                    combined_rows.append(row)
            tot_int = max(0, tot_adm - tot_opt)
            tot_ne = max(0, tot_int - tot_elig)
            return Response(
                {
                    "exists_in_db": False,
                    "report_id": None,
                    "batch": batch,
                    "program": "ALL",
                    "count_mode": "manual" if tot_adm > len(combined_rows) else "auto",
                    "cohort_counts": {
                        "admitted_final_year": tot_adm,
                        "opt_out": tot_opt,
                        "interested": tot_int,
                        "eligible": tot_elig,
                        "not_eligible": tot_ne,
                    },
                    "row_student_counts": compute_row_student_counts(combined_rows),
                    "rows": combined_rows,
                    "statistics": None,
                    "updated_at": None,
                },
                status=status.HTTP_200_OK,
            )

    if report is None:
        return Response(
            {
                "exists_in_db": False,
                "report_id": None,
                "batch": batch,
                "program": norm_prog,
                "count_mode": "auto",
                "cohort_counts": {
                    "admitted_final_year": 0,
                    "opt_out": 0,
                    "interested": 0,
                    "eligible": 0,
                    "not_eligible": 0,
                },
                "row_student_counts": {
                    "admitted_final_year": 0,
                    "opt_out": 0,
                    "interested": 0,
                    "eligible": 0,
                    "not_eligible": 0,
                },
                "rows": [],
                "statistics": None,
                "updated_at": None,
            },
            status=status.HTTP_200_OK,
        )

    rows = hydrate_master_rows_from_report(report)
    count_mode = infer_count_mode(report, rows)
    serialized_report = PlacementReportSerializer(report).data
    return Response(
        {
            "exists_in_db": True,
            "report_id": report.id,
            "batch": report.batch,
            "program": report.program,
            "count_mode": count_mode,
            "cohort_counts": {
                "admitted_final_year": int(report.admitted_final_year or 0),
                "opt_out": int(report.opt_out or 0),
                "interested": int(report.interested or 0),
                "eligible": int(report.eligible or 0),
                "not_eligible": int(report.not_eligible or 0),
            },
            "row_student_counts": compute_row_student_counts(rows),
            "rows": rows,
            "statistics": serialized_report.get("statistics"),
            "updated_at": report.updated_at.isoformat() if report.updated_at else None,
        },
        status=status.HTTP_200_OK,
    )


@extend_schema(
    request=MasterSheetSaveRequestSerializer,
    responses=OpenApiTypes.OBJECT,
    description="Save Digital Mastersheet rows atomically and update all 4 placement report sheets.",
)
@api_view(["POST"])
@permission_classes([HasReportAccess])
def master_sheet_save(request):
    """Persist Digital Mastersheet and rebuild Report, Phase-wise, List of Company, and Placement Register."""
    req_ser = MasterSheetSaveRequestSerializer(data=request.data)
    req_ser.is_valid(raise_exception=True)
    data = req_ser.validated_data

    report, saved_rows = save_mastersheet_and_sync_report(
        batch=data["batch"],
        program=data["program"],
        rows_data=data["rows"],
        cohort_counts=data.get("cohort_counts"),
        count_mode=data.get("count_mode") or "auto",
    )
    serialized_report = PlacementReportSerializer(report).data
    return Response(
        {
            "detail": f"Digital Mastersheet saved & all reports updated for {report.program} ({report.batch} Batch).",
            "count_mode": (report.extra_metadata or {}).get("master_count_mode", "auto"),
            "cohort_counts": {
                "admitted_final_year": int(report.admitted_final_year or 0),
                "opt_out": int(report.opt_out or 0),
                "interested": int(report.interested or 0),
                "eligible": int(report.eligible or 0),
                "not_eligible": int(report.not_eligible or 0),
            },
            "row_student_counts": compute_row_student_counts(saved_rows),
            "rows": saved_rows,
            "report": serialized_report,
        },
        status=status.HTTP_200_OK,
    )


@extend_schema(
    parameters=[
        OpenApiParameter("batch", OpenApiTypes.STR, required=True),
        OpenApiParameter("program", OpenApiTypes.STR, required=True),
    ],
    responses={(200, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"): OpenApiTypes.BINARY},
    description="Export the Digital Mastersheet columns to a re-uploadable Excel (.xlsx) file.",
)
@api_view(["GET"])
@permission_classes([HasReportAccess])
def master_sheet_export(request):
    """Download current Digital Mastersheet as a standard Master DB Excel workbook."""
    batch = request.query_params.get("batch", "").strip()
    raw_program = request.query_params.get("program", "MCA").strip()
    if not batch:
        return Response({"detail": "Query parameter 'batch' is required."}, status=status.HTTP_400_BAD_REQUEST)

    norm_prog = "ALL" if raw_program.upper() == "ALL" else (normalize_department_and_division(raw_program)[0] or raw_program)
    report = (
        PlacementReport.objects.filter(batch=batch, program=norm_prog).first()
        or PlacementReport.objects.filter(batch=batch, program__iexact=norm_prog).first()
    )
    rows = hydrate_master_rows_from_report(report) if report else []
    stream = export_mastersheet_xlsx(batch, norm_prog, rows)
    safe_prog = sanitize_upload_filename(norm_prog).replace("_", "-")
    safe_batch = sanitize_upload_filename(batch)
    filename = f"TCET_Digital_Mastersheet_{safe_batch}_{safe_prog}.xlsx"
    response = HttpResponse(
        stream.getvalue(),
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    return response


# ─── Chunked Master Database Upload (up to 500 MB) ────────────────────────────


@extend_schema(
    request=MasterUploadInitSerializer,
    responses=MasterReportUploadJobSerializer,
)
@api_view(["POST"])
@permission_classes([HasRole.of(*HasReportAccess.WRITE_ROLES)])
def master_upload_init(request):
    """Initialize a <=500 MB chunked master database upload job."""
    ser = MasterUploadInitSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    data = ser.validated_data

    clean_name = sanitize_upload_filename(data["file_name"])
    ext = Path(clean_name).suffix.lower()
    if ext not in ALLOWED_MASTER_EXTS:
        return Response(
            {"detail": f"Unsupported file format '{ext}'. Allowed: .xlsx, .xlsm, .xls, .csv, .tsv"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if data["file_size"] > MAX_MASTER_UPLOAD_BYTES:
        return Response(
            {"detail": "Master database file exceeds maximum allowed size of 500 MB."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    target_prog = (data.get("target_program") or "AUTO").strip()
    if target_prog.upper() not in ("", "AUTO", "ALL"):
        norm_p, _ = normalize_department_and_division(target_prog)
        target_prog = norm_p or target_prog

    job = MasterReportUploadJob.objects.create(
        uploaded_by=request.user,
        file_name=clean_name,
        file_size=data["file_size"],
        total_chunks=data["total_chunks"],
        received_chunks=[],
        target_batch=(data.get("target_batch") or "").strip(),
        target_program=target_prog or "AUTO",
        import_mode=data.get("import_mode") or "replace",
        status="UPLOADING",
        progress_pct=0,
        progress_message="Upload session initialized.",
    )
    job_dir = _get_job_temp_dir(job)
    job.temp_dir = str(job_dir)
    job.save(update_fields=["temp_dir"])

    payload = MasterReportUploadJobSerializer(job).data
    payload["chunk_size_recommended"] = 4 * 1024 * 1024
    return Response(payload, status=status.HTTP_201_CREATED)


@extend_schema(
    request=OpenApiTypes.BINARY,
    responses=OpenApiTypes.OBJECT,
)
@api_view(["POST", "PUT"])
@permission_classes([HasRole.of(*HasReportAccess.WRITE_ROLES)])
@parser_classes([MultiPartParser, FormParser])
def master_upload_chunk(request, job_id, chunk_index: int):
    """Receive one binary or multipart chunk without holding DB row locks across parallel workers."""
    job = get_object_or_404(MasterReportUploadJob, pk=job_id)

    if job.status != "UPLOADING":
        return Response(
            {"detail": f"Cannot upload chunks while job is in '{job.status}' state."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if chunk_index < 0 or chunk_index >= job.total_chunks:
        return Response(
            {"detail": f"Chunk index {chunk_index} out of bounds [0, {job.total_chunks - 1}]."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    job_dir = _get_job_temp_dir(job)
    part_path = (job_dir / f"part_{chunk_index:05d}.bin").resolve()
    if not part_path.is_relative_to(job_dir.resolve()):
        return Response({"detail": "Invalid chunk destination."}, status=status.HTTP_400_BAD_REQUEST)

    upload_file = request.FILES.get("chunk")
    if upload_file is not None:
        if upload_file.size > MAX_CHUNK_BYTES:
            return Response(
                {"detail": "Single chunk exceeds 25 MB limit."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        with open(part_path, "wb") as out:
            for piece in upload_file.chunks():
                out.write(piece)
        bytes_written = upload_file.size
    else:
        raw = request.body or b""
        if len(raw) > MAX_CHUNK_BYTES:
            return Response(
                {"detail": "Single chunk exceeds 25 MB limit."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        with open(part_path, "wb") as out:
            out.write(raw)
        bytes_written = len(raw)

    return Response(
        {
            "job_id": str(job.id),
            "chunk_index": chunk_index,
            "bytes_written": bytes_written,
            "status": "RECEIVED",
        },
        status=status.HTTP_200_OK,
    )


@extend_schema(
    request=OpenApiTypes.NONE,
    responses=MasterReportUploadJobSerializer,
)
@api_view(["POST"])
@permission_classes([HasRole.of(*HasReportAccess.WRITE_ROLES)])
def master_upload_complete(request, job_id):
    """Assemble uploaded chunks, validate file signature, and enqueue background parser & calculation."""
    job = get_object_or_404(MasterReportUploadJob, pk=job_id)

    if job.status in ("COMPLETED", "PROCESSING"):
        return Response(MasterReportUploadJobSerializer(job).data, status=status.HTTP_200_OK)
    if job.status == "FAILED":
        return Response(MasterReportUploadJobSerializer(job).data, status=status.HTTP_400_BAD_REQUEST)

    job_dir = _get_job_temp_dir(job)
    missing = []
    part_paths: list[Path] = []
    for idx in range(job.total_chunks):
        p = job_dir / f"part_{idx:05d}.bin"
        if not p.exists():
            missing.append(idx)
        else:
            part_paths.append(p)

    if missing:
        return Response(
            {
                "detail": f"Missing {len(missing)} chunk(s) before assembly.",
                "missing_chunks": missing[:25],
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    assembled_path = (job_dir / f"assembled_{sanitize_upload_filename(job.file_name)}").resolve()
    total_written = 0
    try:
        with open(assembled_path, "wb") as dest:
            for p in part_paths:
                with open(p, "rb") as src:
                    while True:
                        buf = src.read(1024 * 1024)
                        if not buf:
                            break
                        total_written += len(buf)
                        if total_written > MAX_MASTER_UPLOAD_BYTES:
                            raise ValueError("Assembled file exceeds maximum size of 500 MB.")
                        dest.write(buf)
                # Remove each part immediately after appending so disk footprint never doubles!
                p.unlink(missing_ok=True)

        validate_master_file_magic(assembled_path)
    except (ValueError, OSError) as exc:
        shutil.rmtree(job_dir, ignore_errors=True)
        MasterReportUploadJob.objects.filter(id=job.id).update(
            status="FAILED",
            error_message=str(exc),
            progress_message="File validation failed.",
            completed_at=timezone.now(),
        )
        job.refresh_from_db()
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    MasterReportUploadJob.objects.filter(id=job.id).update(
        received_chunks=list(range(job.total_chunks)),
        file_size=total_written,
        status="PROCESSING",
        progress_pct=5,
        progress_message="All chunks assembled. Parsing records & calculating report statistics...",
    )
    try:
        enqueue_master_database_job(str(job.id), str(assembled_path))
    except ValueError as exc:
        MasterReportUploadJob.objects.filter(id=job.id).update(
            status="FAILED",
            error_message=str(exc),
            progress_message="Processing failed.",
            completed_at=timezone.now(),
        )
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    job.refresh_from_db()
    http_code = status.HTTP_200_OK if job.status == "COMPLETED" else status.HTTP_202_ACCEPTED
    return Response(MasterReportUploadJobSerializer(job).data, status=http_code)


@extend_schema(responses=MasterReportUploadJobSerializer)
@api_view(["GET"])
@permission_classes([HasReportAccess])
def master_upload_status(request, job_id):
    """Poll status and calculated department report summaries for an upload job."""
    job = get_object_or_404(MasterReportUploadJob, pk=job_id)
    data = MasterReportUploadJobSerializer(job).data
    if job.status == "UPLOADING" and job.temp_dir:
        job_dir = Path(job.temp_dir)
        if job_dir.exists():
            on_disk = []
            for p in job_dir.glob("part_*.bin"):
                try:
                    on_disk.append(int(p.stem.split("_")[1]))
                except (IndexError, ValueError):
                    pass
            data["received_chunks"] = sorted(on_disk)
    return Response(data, status=status.HTTP_200_OK)


@extend_schema(request=OpenApiTypes.NONE, responses=MasterReportUploadJobSerializer)
@api_view(["POST"])
@permission_classes([HasRole.of(*HasReportAccess.WRITE_ROLES)])
def master_upload_cancel(request, job_id):
    """Cancel an in-progress chunked upload and clean up temporary chunks."""
    job = get_object_or_404(MasterReportUploadJob, pk=job_id)
    if job.temp_dir:
        shutil.rmtree(job.temp_dir, ignore_errors=True)
    if job.status == "UPLOADING":
        job.status = "FAILED"
        job.error_message = "Upload cancelled by user."
        job.progress_message = "Cancelled."
        job.completed_at = timezone.now()
        job.save(update_fields=["status", "error_message", "progress_message", "completed_at"])
    return Response(MasterReportUploadJobSerializer(job).data, status=status.HTTP_200_OK)
