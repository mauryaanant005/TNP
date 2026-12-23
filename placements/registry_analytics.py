"""Analytics and Excel/CSV Export APIs for Notice Data Management (Sprint 4).

Key invariants:
- Placement CTC statistics exclude NULL values (missing CTC is never treated as 0).
- Internship stipends are strictly separate from full-time Placement CTC.
- Opportunities announced via notices are explicitly distinguished from actual
  student placements (`reports.PlacementRegisterEntry` / `CompanyRegistration`).
- All endpoints enforce `allowed_categories_for_user` and department scoping.
- All CSV/XLSX cells are guarded against spreadsheet formula injection.
"""

from collections import defaultdict
import csv
from decimal import Decimal
import io
from statistics import median
from typing import Any, Dict, Iterable, List, Optional

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from placements.models_registry import (
    DutyChartRecord,
    InfrastructureNoticeRecord,
    InternshipNoticeRecord,
    PlacementNoticeRecord,
    TrainingNoticeRecord,
)
from placements.registry_permissions import (
    SLUG_TO_CATEGORY,
    allowed_categories_for_user,
    is_department_scoped_role,
)
from placements.registry_views import (
    DutyChartRegisterListAPIView,
    InfrastructureRegisterListAPIView,
    InternshipRegisterListAPIView,
    PlacementRegisterListAPIView,
    TrainingRegisterListAPIView,
    _apply_common_filters,
    _scope_register_qs,
)


def _safe_cell(value: Any) -> Any:
    """Prevent spreadsheet formula injection while keeping numbers/dates native."""
    if value is None:
        return ""
    if isinstance(value, (int, float, Decimal)):
        return float(value) if isinstance(value, Decimal) else value
    text = str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{text}"
    return text


def _numeric_stats(values: List[float]) -> Dict[str, Any]:
    if not values:
        return {
            "min": None,
            "max": None,
            "avg": None,
            "median": None,
            "count_with_value": 0,
        }
    return {
        "min": round(min(values), 2),
        "max": round(max(values), 2),
        "avg": round(sum(values) / len(values), 2),
        "median": round(float(median(values)), 2),
        "count_with_value": len(values),
    }


def _clean_labels(raw: Any, *, skip_all: bool = False) -> List[str]:
    if not isinstance(raw, list):
        return []
    out: List[str] = []
    for item in raw:
        label = str(item).strip()
        if not label:
            continue
        if skip_all and label.upper() == "ALL":
            continue
        out.append(label)
    return out


def _effective_status_qs(qs, params):
    """Default analytics to non-draft records (exclude nothing else unless filtered)."""
    status_val = (params.get("status") or "").strip().upper()
    if status_val and status_val != "ALL":
        return qs
    return qs.exclude(status="DRAFT")


# ---------------------------------------------------------------------------
# A. PLACEMENT ANALYTICS
# ---------------------------------------------------------------------------

class PlacementAnalyticsAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if "Placement" not in allowed_categories_for_user(request.user):
            return Response({"error": "Access denied to Placement Analytics."}, status=status.HTTP_403_FORBIDDEN)

        params = request.query_params
        qs = (
            PlacementNoticeRecord.objects.select_related("notice", "company")
            .prefetch_related("job_profiles", "skills")
        )
        qs = _scope_register_qs(qs, request.user, "Placement")
        qs = _apply_common_filters(qs, params, has_batch=True, has_dept=True)
        qs = _effective_status_qs(qs, params)
        qs = PlacementRegisterListAPIView().apply_search_and_category_filters(qs, params)

        records = list(qs)

        all_ctc: List[float] = []
        missing_ctc_count = 0
        total_profiles = 0
        company_set = set()

        profile_map: Dict[str, Dict[str, Any]] = defaultdict(
            lambda: {"opportunities": 0, "companies": set(), "ctcs": []}
        )
        dept_map: Dict[str, Dict[str, Any]] = defaultdict(
            lambda: {"opportunities": 0, "companies": set(), "profiles": defaultdict(int)}
        )
        batch_map: Dict[str, Dict[str, Any]] = defaultdict(
            lambda: {"opportunities": 0, "job_profiles": 0, "companies": set()}
        )
        company_map: Dict[str, Dict[str, Any]] = defaultdict(
            lambda: {
                "visits": 0,
                "job_profiles": set(),
                "departments": set(),
                "batches": set(),
                "ctcs": [],
            }
        )
        skill_counts: Dict[str, int] = defaultdict(int)

        for rec in records:
            cname = (rec.company_name or "").strip() or "Unknown"
            company_set.add(cname.lower())
            depts = _clean_labels(rec.department_labels, skip_all=True) or (
                ["All Departments"] if any(str(x).upper() == "ALL" for x in (rec.department_labels or [])) else ["Unspecified"]
            )
            batches = _clean_labels(rec.batch_labels) or ["Unspecified"]
            active_profiles = [p for p in rec.job_profiles.all() if p.is_active]
            skills = [s.name for s in rec.skills.all()]

            for sk in skills:
                skill_counts[sk] += 1

            c_entry = company_map[cname]
            c_entry["visits"] += 1
            c_entry["departments"].update(depts)
            c_entry["batches"].update(batches)

            for d in depts:
                dept_map[d]["opportunities"] += 1
                dept_map[d]["companies"].add(cname.lower())

            for b in batches:
                batch_map[b]["opportunities"] += 1
                batch_map[b]["job_profiles"] += len(active_profiles)
                batch_map[b]["companies"].add(cname.lower())

            for prof in active_profiles:
                total_profiles += 1
                pname = (prof.job_profile or "").strip() or "Unspecified"
                p_entry = profile_map[pname]
                p_entry["opportunities"] += 1
                p_entry["companies"].add(cname.lower())
                c_entry["job_profiles"].add(pname)
                for d in depts:
                    dept_map[d]["profiles"][pname] += 1

                if prof.ctc_avg_lpa is not None:
                    val = float(prof.ctc_avg_lpa)
                    all_ctc.append(val)
                    p_entry["ctcs"].append(val)
                    c_entry["ctcs"].append(val)
                else:
                    missing_ctc_count += 1

        ctc_stats_raw = _numeric_stats(all_ctc)
        ctc_stats = {
            "min_lpa": ctc_stats_raw["min"],
            "max_lpa": ctc_stats_raw["max"],
            "avg_lpa": ctc_stats_raw["avg"],
            "median_lpa": ctc_stats_raw["median"],
            "count_with_ctc": ctc_stats_raw["count_with_value"],
            "count_missing_ctc": missing_ctc_count,
        }

        job_profiles = sorted(
            [
                {
                    "job_profile": name,
                    "opportunities": info["opportunities"],
                    "companies": len(info["companies"]),
                    "min_ctc_lpa": round(min(info["ctcs"]), 2) if info["ctcs"] else None,
                    "max_ctc_lpa": round(max(info["ctcs"]), 2) if info["ctcs"] else None,
                    "avg_ctc_lpa": round(sum(info["ctcs"]) / len(info["ctcs"]), 2) if info["ctcs"] else None,
                }
                for name, info in profile_map.items()
            ],
            key=lambda x: (-x["opportunities"], x["job_profile"]),
        )

        departments = sorted(
            [
                {
                    "department": name,
                    "opportunities": info["opportunities"],
                    "companies": len(info["companies"]),
                    "top_profile": (
                        max(info["profiles"].items(), key=lambda kv: kv[1])[0]
                        if info["profiles"]
                        else None
                    ),
                }
                for name, info in dept_map.items()
            ],
            key=lambda x: (-x["opportunities"], x["department"]),
        )

        batches = sorted(
            [
                {
                    "batch": name,
                    "opportunities": info["opportunities"],
                    "job_profiles": info["job_profiles"],
                    "companies": len(info["companies"]),
                }
                for name, info in batch_map.items()
            ],
            key=lambda x: x["batch"],
            reverse=True,
        )

        companies = sorted(
            [
                {
                    "company_name": name,
                    "visits": info["visits"],
                    "job_profiles": sorted(info["job_profiles"]),
                    "departments": sorted(info["departments"]),
                    "batches": sorted(info["batches"], reverse=True),
                    "min_ctc_lpa": round(min(info["ctcs"]), 2) if info["ctcs"] else None,
                    "max_ctc_lpa": round(max(info["ctcs"]), 2) if info["ctcs"] else None,
                    "avg_ctc_lpa": round(sum(info["ctcs"]) / len(info["ctcs"]), 2) if info["ctcs"] else None,
                }
                for name, info in company_map.items()
            ],
            key=lambda x: (-x["visits"], x["company_name"]),
        )

        skills = [
            {"skill": k, "count": v}
            for k, v in sorted(skill_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:25]
        ]

        # Actual student application pipeline context (separate from notice announcements)
        pipeline_context = None
        if not is_department_scoped_role(request.user):
            try:
                from placements.models import CompanyRegistration
                reg_qs = CompanyRegistration.objects.all()
                batch_param = (params.get("batch") or "").strip()
                if batch_param:
                    reg_qs = reg_qs.filter(opportunity__batch=batch_param)
                pipeline_context = {
                    "opportunities_announced": len(records),
                    "applications_received": reg_qs.filter(interest="Yes").count(),
                    "students_shortlisted": reg_qs.filter(aptitude="Passed").count(),
                    "students_selected": reg_qs.filter(final_result__in=["Selected", "Offered", "Joined"]).count(),
                    "offers_accepted": reg_qs.filter(final_result="Joined").count(),
                }
            except Exception:
                pipeline_context = None

        return Response(
            {
                "scope_note": (
                    "These metrics reflect placement opportunities announced via notices, "
                    "not actual student placements or selection rates."
                ),
                "summary": {
                    "total_notices": len(records),
                    "total_companies": len(company_set),
                    "total_job_profiles": total_profiles,
                    "profiles_with_ctc": len(all_ctc),
                },
                "ctc_stats": ctc_stats,
                "job_profiles": job_profiles[:20],
                "departments": departments,
                "batches": batches,
                "companies": companies[:30],
                "skills": skills,
                "ctc_by_profile": [p for p in job_profiles if p["avg_ctc_lpa"] is not None][:15],
                "pipeline_context": pipeline_context,
                "generated_at": timezone.now().isoformat(),
            },
            status=status.HTTP_200_OK,
        )


# ---------------------------------------------------------------------------
# B. INTERNSHIP ANALYTICS
# ---------------------------------------------------------------------------

class InternshipAnalyticsAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if "Internship" not in allowed_categories_for_user(request.user):
            return Response({"error": "Access denied to Internship Analytics."}, status=status.HTTP_403_FORBIDDEN)

        params = request.query_params
        qs = (
            InternshipNoticeRecord.objects.select_related("notice", "company")
            .prefetch_related("role_offers", "skills")
        )
        qs = _scope_register_qs(qs, request.user, "Internship")
        qs = _apply_common_filters(qs, params, has_batch=True, has_dept=True)
        qs = _effective_status_qs(qs, params)
        qs = InternshipRegisterListAPIView().apply_search_and_category_filters(qs, params)

        records = list(qs)
        paid = 0
        unpaid = 0
        unspecified = 0
        stipends: List[float] = []
        domains: Dict[str, int] = defaultdict(int)
        depts: Dict[str, int] = defaultdict(int)
        batches: Dict[str, int] = defaultdict(int)
        companies: Dict[str, int] = defaultdict(int)
        skills: Dict[str, int] = defaultdict(int)

        for rec in records:
            cname = (rec.company_name or "").strip() or "Unknown"
            companies[cname] += 1
            dom = (rec.internship_domain or "").strip() or "Unspecified"
            domains[dom] += 1
            for d in _clean_labels(rec.department_labels, skip_all=True) or ["All/Unspecified"]:
                depts[d] += 1
            for b in _clean_labels(rec.batch_labels) or ["Unspecified"]:
                batches[b] += 1
            for sk in rec.skills.all():
                skills[sk.name] += 1
            for ro in rec.role_offers.all():
                if not ro.is_active:
                    continue
                if ro.is_paid is True:
                    paid += 1
                elif ro.is_paid is False:
                    unpaid += 1
                else:
                    unspecified += 1
                if ro.stipend_amount is not None:
                    stipends.append(float(ro.stipend_amount))

        st_stats = _numeric_stats(stipends)
        return Response(
            {
                "scope_note": "Internship stipends are tracked strictly separately from full-time placement CTC.",
                "summary": {
                    "total_notices": len(records),
                    "total_companies": len(companies),
                    "total_role_offers": paid + unpaid + unspecified,
                    "paid_offers": paid,
                    "unpaid_offers": unpaid,
                    "unspecified_offers": unspecified,
                },
                "compensation_split": [
                    {"label": "Paid", "count": paid},
                    {"label": "Unpaid", "count": unpaid},
                    {"label": "Unspecified", "count": unspecified},
                ],
                "stipend_stats": {
                    "min_amount": st_stats["min"],
                    "max_amount": st_stats["max"],
                    "avg_amount": st_stats["avg"],
                    "median_amount": st_stats["median"],
                    "count_with_stipend": st_stats["count_with_value"],
                },
                "domains": [{"domain": k, "count": v} for k, v in sorted(domains.items(), key=lambda kv: -kv[1])],
                "departments": [{"department": k, "count": v} for k, v in sorted(depts.items(), key=lambda kv: -kv[1])],
                "batches": [{"batch": k, "count": v} for k, v in sorted(batches.items(), reverse=True)],
                "companies": [{"company_name": k, "count": v} for k, v in sorted(companies.items(), key=lambda kv: (-kv[1], kv[0]))[:20]],
                "skills": [{"skill": k, "count": v} for k, v in sorted(skills.items(), key=lambda kv: (-kv[1], kv[0]))[:20]],
                "generated_at": timezone.now().isoformat(),
            },
            status=status.HTTP_200_OK,
        )


# ---------------------------------------------------------------------------
# C. TRAINING ANALYTICS
# ---------------------------------------------------------------------------

class TrainingAnalyticsAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if "Training" not in allowed_categories_for_user(request.user):
            return Response({"error": "Access denied to Training Analytics."}, status=status.HTTP_403_FORBIDDEN)

        params = request.query_params
        qs = TrainingNoticeRecord.objects.select_related("notice", "semester")
        qs = _scope_register_qs(qs, request.user, "Training")
        qs = _apply_common_filters(qs, params, has_batch=True, has_dept=True)
        qs = _effective_status_qs(qs, params)
        qs = TrainingRegisterListAPIView().apply_search_and_category_filters(qs, params)

        records = list(qs)
        by_dept: Dict[str, int] = defaultdict(int)
        by_batch: Dict[str, int] = defaultdict(int)
        by_sem: Dict[str, int] = defaultdict(int)
        by_mode: Dict[str, int] = defaultdict(int)
        by_category: Dict[str, int] = defaultdict(int)
        by_domain: Dict[str, int] = defaultdict(int)
        durations: List[int] = []

        for rec in records:
            for d in _clean_labels(rec.department_labels, skip_all=True) or ["All/Unspecified"]:
                by_dept[d] += 1
            for b in _clean_labels(rec.batch_labels) or ["Unspecified"]:
                by_batch[b] += 1
            sem_label = rec.semester.code if rec.semester else "Unspecified"
            by_sem[sem_label] += 1
            by_mode[(rec.training_mode or "").strip() or "Unspecified"] += 1
            by_category[(rec.training_category or "").strip() or "Unspecified"] += 1
            by_domain[(rec.training_domain or "").strip() or "Unspecified"] += 1
            if rec.start_date and rec.end_date and rec.end_date >= rec.start_date:
                durations.append((rec.end_date - rec.start_date).days + 1)

        return Response(
            {
                "summary": {
                    "total_programs": len(records),
                    "avg_duration_days": round(sum(durations) / len(durations), 1) if durations else None,
                    "programs_with_duration": len(durations),
                },
                "by_department": [{"department": k, "count": v} for k, v in sorted(by_dept.items(), key=lambda kv: -kv[1])],
                "by_batch": [{"batch": k, "count": v} for k, v in sorted(by_batch.items(), reverse=True)],
                "by_semester": [{"semester": k, "count": v} for k, v in sorted(by_sem.items())],
                "by_mode": [{"mode": k, "count": v} for k, v in sorted(by_mode.items(), key=lambda kv: -kv[1])],
                "by_category": [{"category": k, "count": v} for k, v in sorted(by_category.items(), key=lambda kv: -kv[1])],
                "by_domain": [{"domain": k, "count": v} for k, v in sorted(by_domain.items(), key=lambda kv: -kv[1])],
                "generated_at": timezone.now().isoformat(),
            },
            status=status.HTTP_200_OK,
        )


# ---------------------------------------------------------------------------
# D. INFRASTRUCTURE ANALYTICS
# ---------------------------------------------------------------------------

class InfrastructureAnalyticsAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if "Infrastructure" not in allowed_categories_for_user(request.user):
            return Response({"error": "Access denied to Infrastructure Analytics."}, status=status.HTTP_403_FORBIDDEN)

        params = request.query_params
        qs = InfrastructureNoticeRecord.objects.select_related("notice", "department").prefetch_related("items")
        qs = _scope_register_qs(qs, request.user, "Infrastructure")
        qs = _apply_common_filters(qs, params, has_dept=True, dept_single=True)
        qs = _effective_status_qs(qs, params)
        qs = InfrastructureRegisterListAPIView().apply_search_and_category_filters(qs, params)

        records = list(qs)
        by_category: Dict[str, int] = defaultdict(int)
        by_venue: Dict[str, int] = defaultdict(int)
        by_dept: Dict[str, int] = defaultdict(int)
        by_item: Dict[str, int] = defaultdict(int)
        total_items = 0

        for rec in records:
            by_category[(rec.infra_category or "").strip() or "Unspecified"] += 1
            by_venue[(rec.location_venue or "").strip() or "Unspecified"] += 1
            dept_code = rec.department.code if rec.department else "Unspecified"
            by_dept[dept_code] += 1
            for item in rec.items.all():
                if not item.is_active:
                    continue
                total_items += 1
                by_item[(item.category_or_particulars or "").strip() or "Other"] += 1

        return Response(
            {
                "summary": {
                    "total_notices": len(records),
                    "total_items": total_items,
                },
                "by_category": [{"category": k, "count": v} for k, v in sorted(by_category.items(), key=lambda kv: -kv[1])],
                "by_venue": [{"venue": k, "count": v} for k, v in sorted(by_venue.items(), key=lambda kv: -kv[1])[:20]],
                "by_department": [{"department": k, "count": v} for k, v in sorted(by_dept.items(), key=lambda kv: -kv[1])],
                "by_item_particulars": [{"item": k, "count": v} for k, v in sorted(by_item.items(), key=lambda kv: -kv[1])[:20]],
                "generated_at": timezone.now().isoformat(),
            },
            status=status.HTTP_200_OK,
        )


# ---------------------------------------------------------------------------
# E. DUTY CHART ANALYTICS
# ---------------------------------------------------------------------------

class DutyChartAnalyticsAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if "Duty Chart" not in allowed_categories_for_user(request.user):
            return Response({"error": "Access denied to Duty Chart Analytics."}, status=status.HTTP_403_FORBIDDEN)

        params = request.query_params
        qs = DutyChartRecord.objects.select_related("notice").prefetch_related("assignments")
        qs = _scope_register_qs(qs, request.user, "Duty Chart")
        qs = _apply_common_filters(qs, params)
        qs = _effective_status_qs(qs, params)
        qs = DutyChartRegisterListAPIView().apply_search_and_category_filters(qs, params)

        records = list(qs)
        by_faculty: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"assignments": 0, "department": ""})
        by_dept: Dict[str, int] = defaultdict(int)
        by_event: List[Dict[str, Any]] = []
        total_assignments = 0

        for rec in records:
            active_rows = [a for a in rec.assignments.all() if a.is_active]
            total_assignments += len(active_rows)
            by_event.append(
                {
                    "title": rec.title or rec.notice.subject,
                    "notice_date": rec.notice_date.isoformat() if rec.notice_date else None,
                    "assignments": len(active_rows),
                }
            )
            for a in active_rows:
                fname = (a.faculty_name or "").strip() or "Unknown"
                by_faculty[fname]["assignments"] += 1
                if a.department_name and not by_faculty[fname]["department"]:
                    by_faculty[fname]["department"] = a.department_name
                by_dept[(a.department_name or "").strip() or "Unspecified"] += 1

        faculty_list = sorted(
            [
                {"faculty_name": k, "department": v["department"], "assignments": v["assignments"]}
                for k, v in by_faculty.items()
            ],
            key=lambda x: (-x["assignments"], x["faculty_name"]),
        )

        return Response(
            {
                "summary": {
                    "total_charts": len(records),
                    "total_assignments": total_assignments,
                    "unique_faculty": len(by_faculty),
                },
                "by_faculty": faculty_list[:25],
                "by_department": [{"department": k, "count": v} for k, v in sorted(by_dept.items(), key=lambda kv: -kv[1])],
                "by_event": by_event[:20],
                "generated_at": timezone.now().isoformat(),
            },
            status=status.HTTP_200_OK,
        )


# ---------------------------------------------------------------------------
# EXCEL / CSV EXPORT FOR ALL 5 REGISTERS
# ---------------------------------------------------------------------------

def _build_export_dataset(slug: str, user, params) -> tuple[str, List[str], List[List[Any]]]:
    if slug == "placement":
        qs = (
            PlacementNoticeRecord.objects.select_related("notice", "company", "created_by")
            .prefetch_related("job_profiles", "skills")
            .order_by("-notice_date", "-id")
        )
        qs = _scope_register_qs(qs, user, "Placement")
        qs = _apply_common_filters(qs, params, has_batch=True, has_dept=True)
        qs = PlacementRegisterListAPIView().apply_search_and_category_filters(qs, params)
        headers = [
            "Serial Number",
            "Notice ID",
            "Company Name",
            "Batch",
            "Departments",
            "Degree / Program",
            "Job Profile",
            "Employment Type",
            "CTC (Raw)",
            "CTC Min (LPA)",
            "CTC Max (LPA)",
            "CTC Avg (LPA)",
            "Eligibility Criteria",
            "Min CGPA",
            "Required Skills",
            "Job Location",
            "Notice Date",
            "Registration Deadline",
            "Status",
            "Created By",
            "Published At",
        ]
        rows: List[List[Any]] = []
        for r in qs:
            common_prefix = [
                r.serial_number,
                r.notice_id,
                r.company_name,
                ", ".join(_clean_labels(r.batch_labels)),
                ", ".join(_clean_labels(r.department_labels)),
                r.degree_program,
            ]
            common_suffix = [
                r.eligibility_criteria,
                r.min_cgpa,
                ", ".join(s.name for s in r.skills.all()) or r.skills_raw,
                r.job_location,
                r.notice_date.isoformat() if r.notice_date else "",
                r.registration_deadline.isoformat() if r.registration_deadline else "",
                r.status,
                r.created_by.email if r.created_by else "",
                r.published_at.isoformat() if r.published_at else "",
            ]
            active_profiles = [p for p in r.job_profiles.all() if p.is_active]
            if not active_profiles:
                rows.append(common_prefix + ["", "", "", None, None, None] + common_suffix)
            else:
                for p in active_profiles:
                    rows.append(
                        common_prefix
                        + [p.job_profile, p.employment_type, p.ctc_raw, p.ctc_min_lpa, p.ctc_max_lpa, p.ctc_avg_lpa]
                        + common_suffix
                    )
        return "Placement Register", headers, rows

    if slug == "internship":
        qs = (
            InternshipNoticeRecord.objects.select_related("notice", "company", "created_by")
            .prefetch_related("role_offers", "skills")
            .order_by("-notice_date", "-id")
        )
        qs = _scope_register_qs(qs, user, "Internship")
        qs = _apply_common_filters(qs, params, has_batch=True, has_dept=True)
        qs = InternshipRegisterListAPIView().apply_search_and_category_filters(qs, params)
        headers = [
            "Serial Number",
            "Notice ID",
            "Company Name",
            "Batch",
            "Departments",
            "Internship Role",
            "Domain",
            "Stipend (Raw)",
            "Stipend Amount",
            "Paid?",
            "Duration",
            "Work Mode",
            "Location",
            "Eligibility",
            "Skills",
            "Notice Date",
            "Deadline",
            "Status",
            "Created By",
        ]
        rows = []
        for r in qs:
            offers = [o for o in r.role_offers.all() if o.is_active]
            base_pre = [
                r.serial_number,
                r.notice_id,
                r.company_name,
                ", ".join(_clean_labels(r.batch_labels)),
                ", ".join(_clean_labels(r.department_labels)),
            ]
            base_post = [
                r.duration,
                r.work_mode,
                r.job_location,
                r.eligibility_criteria,
                ", ".join(s.name for s in r.skills.all()) or r.skills_raw,
                r.notice_date.isoformat() if r.notice_date else "",
                r.registration_deadline.isoformat() if r.registration_deadline else "",
                r.status,
                r.created_by.email if r.created_by else "",
            ]
            if not offers:
                rows.append(base_pre + ["", r.internship_domain, "", None, ""] + base_post)
            else:
                for o in offers:
                    paid_label = "Yes" if o.is_paid is True else ("No" if o.is_paid is False else "Unspecified")
                    rows.append(base_pre + [o.role_title, r.internship_domain, o.stipend_raw, o.stipend_amount, paid_label] + base_post)
        return "Internship Register", headers, rows

    if slug == "training":
        qs = TrainingNoticeRecord.objects.select_related("notice", "semester", "created_by").order_by("-notice_date", "-id")
        qs = _scope_register_qs(qs, user, "Training")
        qs = _apply_common_filters(qs, params, has_batch=True, has_dept=True)
        qs = TrainingRegisterListAPIView().apply_search_and_category_filters(qs, params)
        headers = [
            "Serial Number",
            "Notice ID",
            "Program Name",
            "Category",
            "Batch",
            "Departments",
            "Semester",
            "Domain",
            "Trainer / Organization",
            "Mode",
            "Venue / Platform",
            "Start Date",
            "End Date",
            "Schedule",
            "Notice Date",
            "Status",
            "Created By",
        ]
        rows = [
            [
                r.serial_number,
                r.notice_id,
                r.program_name,
                r.training_category,
                ", ".join(_clean_labels(r.batch_labels)),
                ", ".join(_clean_labels(r.department_labels)),
                r.semester.code if r.semester else "",
                r.training_domain,
                r.trainer_organization,
                r.training_mode,
                r.venue_platform,
                r.start_date.isoformat() if r.start_date else "",
                r.end_date.isoformat() if r.end_date else "",
                r.schedule_time,
                r.notice_date.isoformat() if r.notice_date else "",
                r.status,
                r.created_by.email if r.created_by else "",
            ]
            for r in qs
        ]
        return "Training Register", headers, rows

    if slug == "infrastructure":
        qs = (
            InfrastructureNoticeRecord.objects.select_related("notice", "department", "created_by")
            .prefetch_related("items")
            .order_by("-notice_date", "-id")
        )
        qs = _scope_register_qs(qs, user, "Infrastructure")
        qs = _apply_common_filters(qs, params, has_dept=True, dept_single=True)
        qs = InfrastructureRegisterListAPIView().apply_search_and_category_filters(qs, params)
        headers = [
            "Serial Number",
            "Notice ID",
            "Title",
            "Category",
            "Department",
            "Venue",
            "Item / Particulars",
            "Requirements",
            "Remarks",
            "Responsible Person",
            "Activity Date",
            "Notice Date",
            "Status",
            "Created By",
        ]
        rows = []
        for r in qs:
            items = [i for i in r.items.all() if i.is_active]
            pre = [r.serial_number, r.notice_id, r.notice_title, r.infra_category, r.department.code if r.department else "", r.location_venue]
            post = [
                r.responsible_person,
                r.activity_date.isoformat() if r.activity_date else "",
                r.notice_date.isoformat() if r.notice_date else "",
                r.status,
                r.created_by.email if r.created_by else "",
            ]
            if not items:
                rows.append(pre + ["", "", ""] + post)
            else:
                for it in items:
                    rows.append(pre + [it.category_or_particulars, it.requirements, it.remarks] + post)
        return "Infrastructure Register", headers, rows

    # duty-chart
    qs = (
        DutyChartRecord.objects.select_related("notice", "created_by")
        .prefetch_related("assignments__faculty_user")
        .order_by("-notice_date", "-id")
    )
    qs = _scope_register_qs(qs, user, "Duty Chart")
    qs = _apply_common_filters(qs, params)
    qs = DutyChartRegisterListAPIView().apply_search_and_category_filters(qs, params)
    headers = [
        "Serial Number",
        "Notice ID",
        "Duty Chart Title",
        "Location",
        "Faculty Name",
        "Employee ID",
        "Designation",
        "Department",
        "Assigned Responsibility",
        "Duty Date",
        "Start Time",
        "End Time",
        "Notice Date",
        "Status",
        "Created By",
    ]
    rows = []
    for r in qs:
        assigns = [a for a in r.assignments.all() if a.is_active]
        pre = [r.serial_number, r.notice_id, r.title, r.location]
        post = [r.notice_date.isoformat() if r.notice_date else "", r.status, r.created_by.email if r.created_by else ""]
        if not assigns:
            rows.append(pre + ["", "", "", "", "", "", "", ""] + post)
        else:
            for a in assigns:
                rows.append(
                    pre
                    + [
                        a.faculty_name,
                        a.employee_id,
                        a.designation,
                        a.department_name,
                        a.assigned_responsibility,
                        a.duty_date.isoformat() if a.duty_date else "",
                        a.start_time,
                        a.end_time,
                    ]
                    + post
                )
    return "Duty Chart Register", headers, rows


class NoticeRegisterExportAPIView(APIView):
    """Export any authorized notice register as XLSX or CSV."""

    permission_classes = [IsAuthenticated]

    def get(self, request, slug: str):
        norm_slug = slug.strip().lower().replace("_", "-")
        category = SLUG_TO_CATEGORY.get(norm_slug)
        if not category:
            return Response({"error": f"Unknown register '{slug}'."}, status=status.HTTP_404_NOT_FOUND)
        if category not in allowed_categories_for_user(request.user):
            return Response({"error": f"Access denied to {category} export."}, status=status.HTTP_403_FORBIDDEN)

        fmt = (request.query_params.get("export_format") or request.query_params.get("format") or "xlsx").strip().lower()
        if fmt not in ("xlsx", "csv"):
            return Response({"error": "Invalid format. Use 'xlsx' or 'csv'."}, status=status.HTTP_400_BAD_REQUEST)

        sheet_title, headers, rows = _build_export_dataset(norm_slug, request.user, request.query_params)
        stamp = timezone.now().strftime("%Y%m%d_%H%M")
        filename_base = f"tcet_{norm_slug.replace('-', '_')}_register_{stamp}"

        if fmt == "csv":
            buf = io.StringIO()
            writer = csv.writer(buf)
            writer.writerow(headers)
            for row in rows:
                writer.writerow([_safe_cell(v) for v in row])
            content = "\ufeff" + buf.getvalue()
            resp = HttpResponse(content, content_type="text/csv; charset=utf-8")
            resp["Content-Disposition"] = f'attachment; filename="{filename_base}.csv"'
            return resp

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = sheet_title[:31]

        header_fill = PatternFill(start_color="153F74", end_color="153F74", fill_type="solid")
        header_font = Font(color="FFFFFF", bold=True, size=10)
        ws.append(headers)
        for col_idx in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(vertical="center", horizontal="left")
        ws.freeze_panes = "A2"

        for row in rows:
            ws.append([_safe_cell(v) for v in row])

        for col_idx, header in enumerate(headers, start=1):
            sample_max = max(
                [len(str(header))] + [len(str(r[col_idx - 1] or "")) for r in rows[:50]]
            )
            ws.column_dimensions[get_column_letter(col_idx)].width = min(max(sample_max + 3, 12), 42)

        stream = io.BytesIO()
        wb.save(stream)
        stream.seek(0)
        resp = HttpResponse(
            stream.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        resp["Content-Disposition"] = f'attachment; filename="{filename_base}.xlsx"'
        return resp
