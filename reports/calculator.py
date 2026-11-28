"""Report statistical calculation, register-sync, and live-DB generation engine."""

from __future__ import annotations

import datetime as dt
import re
import statistics
from collections import defaultdict
from typing import Any, Iterable

from django.db import transaction
from django.db.models import Q

from .department_utils import (
    CANONICAL_DEPARTMENTS,
    format_branch_display,
    get_db_department_variants,
    normalize_department_and_division,
)
from .models import CompanyRecord, PhaseWiseReport, PlacementRegisterEntry, PlacementReport

MONTH_NAMES = [
    "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
    "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER",
]

PHASE_MONTHS = {
    "I": ["JUNE", "JULY", "AUG", "SEPT", "OCT", "NOV", "DEC"],
    "II": ["JAN", "FEB", "MAR", "APR", "MAY"],
    "III": ["APR", "MAY"],
}

_MONTH_ABBR = {
    "JANUARY": "JAN",
    "JAN": "JAN",
    "FEBRUARY": "FEB",
    "FEB": "FEB",
    "MARCH": "MAR",
    "MAR": "MAR",
    "APRIL": "APR",
    "APR": "APR",
    "MAY": "MAY",
    "JUNE": "JUNE",
    "JUN": "JUNE",
    "JULY": "JULY",
    "JUL": "JULY",
    "AUGUST": "AUG",
    "AUG": "AUG",
    "SEPTEMBER": "SEPT",
    "SEPT": "SEPT",
    "SEP": "SEPT",
    "OCTOBER": "OCT",
    "OCT": "OCT",
    "NOVEMBER": "NOV",
    "NOV": "NOV",
    "DECEMBER": "DEC",
    "DEC": "DEC",
}

DEFAULT_SIGNATORIES = {
    "clerk": {"name": "Rajesh Singh", "designation": "Sr.Clerk", "date": ""},
    "placement_officer": {"name": "Rupali Mane", "designation": "Dy.(Placement Officer)", "date": ""},
    "dean": {"name": "Dr. Zahir Aalam", "designation": "Dean(TP&IL)", "date": ""},
    "vice_principal": {"name": "Dr. R.R. Sedamkar", "designation": "Vice-Principal", "date": ""},
}


def safe_stats(vals: list[float]) -> dict[str, float | None]:
    """Compute Max, Min, Average, Median, and Mode matching Excel formulas."""
    cleaned = [float(v) for v in vals if v is not None and not isinstance(v, bool)]
    if not cleaned:
        return {"max": None, "min": None, "avg": None, "median": None, "mode": None}
    sorted_vals = sorted(cleaned)
    try:
        mode_val = statistics.mode(sorted_vals)
    except statistics.StatisticsError:
        mode_val = sorted_vals[0]
    return {
        "max": round(max(sorted_vals), 2),
        "min": round(min(sorted_vals), 2),
        "avg": round(sum(sorted_vals) / len(sorted_vals), 4),
        "median": round(float(statistics.median(sorted_vals)), 2),
        "mode": round(float(mode_val), 2),
    }


def classify_salary_category(salary_lpa: float | None, explicit: str = "") -> str:
    """Normalize or derive Employer Category: CAT-1 (>=10 LPA), CAT-2 (>=5 LPA), CAT-3 (<5 LPA)."""
    text = str(explicit or "").strip().upper()
    if "1" in text or "SUPER" in text:
        return "CAT-1"
    if "2" in text or ("DREAM" in text and "SUPER" not in text):
        return "CAT-2"
    if "3" in text or "NORMAL" in text:
        return "CAT-3"
    if salary_lpa is not None:
        if salary_lpa >= 10.0:
            return "CAT-1"
        if salary_lpa >= 5.0:
            return "CAT-2"
    return "CAT-3"


def normalize_salary_lpa(val: Any) -> float | None:
    """Convert numeric or text salary (including rupees like 625000 -> 6.25 LPA) into LPA float."""
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        num = float(val)
    else:
        s = str(val).replace(",", "").strip()
        if not s or s.lower() in ("nan", "none", "in process", "-", "—", "na", "n/a"):
            return None
        m = re.search(r"-?\d+(?:\.\d+)?", s)
        if not m:
            return None
        num = float(m.group())
        if "cr" in s.lower() or "crore" in s.lower():
            num *= 100.0
    if num <= 0:
        return None
    # Values >= 10,000 in salary column represent annual INR in rupees
    if num >= 10000:
        return round(num / 100_000.0, 2)
    return round(num, 2)


def normalize_base_company(name: str) -> str:
    """Group package tiers under the parent employer for distinct company counts.

    e.g., 'Infosys-Specialist programmer' & 'Infosys-Digital Specialist Engineer' -> 'infosys'
          'Tata Consultancy Service-Prime' & 'TCS Digital' -> 'tata consultancy service'
          'Capgemini spark' & 'Capgemini dev' -> 'capgemini'
    """
    raw = re.sub(r"\s+", " ", str(name or "")).strip()
    if not raw:
        return ""
    lower = raw.lower()
    # Known multi-tier prefixes matching TCET Excel groupings
    for prefix in (
        "infosys",
        "tata consultancy",
        "tcs",
        "capgemini",
        "accenture",
        "cognizant",
        "wipro",
        "ltimindtree",
        "l&t",
    ):
        if lower.startswith(prefix):
            return prefix
    # Otherwise strip trailing "- tier" descriptor when formatted as "Company - Role"
    if "-" in raw and not raw.lower().endswith("-"):
        head = raw.split("-", 1)[0].strip().lower()
        if len(head) >= 3:
            return head
    return lower


def count_unique_companies_phase1(processes: list[dict[str, Any]]) -> int:
    """Count distinct companies visited in Phase I matching parent-employer grouping."""
    if not processes:
        return 0
    seen_companies = set()
    for p in processes:
        base = normalize_base_company(p.get("name_of_employer", ""))
        if base:
            seen_companies.add(base)
    return len(seen_companies)


def parse_flexible_date(val: Any) -> dt.date | None:
    """Parse common date formats including compound drive dates ('05/10/2026 & 06/10/2026')."""
    if isinstance(val, dt.datetime):
        return val.date()
    if isinstance(val, dt.date):
        return val
    text = str(val or "").strip()
    if not text or text in ("—", "-", "N/A", "NA"):
        return None
    # If compound date like "05/10/2026 & 06/10/2026", parse the last or first date token
    parts = [p.strip(" .") for p in re.split(r"[&,;]", text) if p.strip()]
    for part in reversed(parts):
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y", "%Y/%m/%d", "%d %b %Y", "%d %B %Y"):
            try:
                return dt.datetime.strptime(part[:12].strip(), fmt).date()
            except ValueError:
                continue
    return None


def assign_phase_and_month(date_obj: dt.date | None, batch_year: int | None, is_off_campus: bool = False) -> tuple[str, str]:
    """Determine (Phase 'I'/'II'/'III', abbreviated MONTH key) for a drive/offer date and graduating batch."""
    if is_off_campus:
        raw_m = MONTH_NAMES[date_obj.month - 1] if date_obj else "OCTOBER"
        return "III", _MONTH_ABBR.get(raw_m, raw_m)

    if date_obj is None:
        return "I", "OCT"

    raw_m = MONTH_NAMES[date_obj.month - 1]
    month_name = _MONTH_ABBR.get(raw_m, raw_m)
    year = date_obj.year

    if batch_year:
        if year < batch_year:
            # Jun..Dec before graduating year -> Phase I
            if date_obj.month >= 6 or year < batch_year:
                return "I", month_name if month_name in PHASE_MONTHS["I"] else "JUNE"
        if year == batch_year and 1 <= date_obj.month <= 5:
            return "II", month_name
        if year >= batch_year and date_obj.month >= 6:
            return "III", month_name

    # Default academic calendar fallback by month
    if date_obj.month >= 6:
        return "I", month_name
    return "II", month_name


def compute_report_statistics(report: PlacementReport) -> dict[str, Any]:
    """Compute complete Excel-accurate placement metrics from a PlacementReport and its entries."""
    entries = list(report.register_entries.all())
    processes = report.phase1_processes or []
    extra = report.extra_metadata or {}

    salaries = [float(e.salary_lpa) for e in entries if e.salary_lpa is not None and e.salary_lpa > 0]
    if not salaries and processes:
        # Fallback only if register is empty
        salaries = []
        for p in processes:
            try:
                sel = int(p.get("selected") or 0)
            except (TypeError, ValueError):
                sel = 0
            if sel > 0:
                sal = normalize_salary_lpa(p.get("salary_lpa"))
                if sal:
                    salaries.extend([sal] * sel)

    stipends = []
    for e in entries:
        if e.stipend_offered:
            s_val = str(e.stipend_offered).replace(",", "").strip()
            m = re.search(r"\d+(?:\.\d+)?", s_val)
            if m and float(m.group()) > 0:
                stipends.append(float(m.group()))

    # Identify unique students vs dual offers accurately
    non_rejected = [e for e in entries if "reject" not in (e.remark or "").lower()]
    total_offers = len(non_rejected) if entries else sum(
        max(0, int(p.get("selected") or 0)) for p in processes
    )

    student_offer_groups: dict[str, list[PlacementRegisterEntry]] = defaultdict(list)
    for e in non_rejected:
        key = (e.tnp_uid or e.student_name or str(e.sr_no)).strip().upper()
        student_offer_groups[key].append(e)

    if entries:
        unique_on_students = set()
        unique_off_students = set()
        off_campus_offers = 0
        dual_offer_students = 0

        for stu_key, stu_offers in student_offer_groups.items():
            if len(stu_offers) > 1 or any(o.dual_offer for o in stu_offers):
                dual_offer_students += 1
            on_offers = [o for o in stu_offers if o.campus_on_off == "ON"]
            off_offers = [o for o in stu_offers if o.campus_on_off == "OFF"]
            off_campus_offers += len(off_offers)
            if on_offers:
                unique_on_students.add(stu_key)
            elif off_offers:
                unique_off_students.add(stu_key)

        single_offers_on_campus = len(unique_on_students)
        off_campus_unique = len(unique_off_students)
        unique_placed_students = len(student_offer_groups)
    else:
        single_offers_on_campus = total_offers
        off_campus_offers = int(extra.get("off_campus_offers", 0) or 0)
        off_campus_unique = off_campus_offers
        unique_placed_students = single_offers_on_campus + off_campus_unique
        dual_offer_students = 0

    cat1_cat2_count = (
        sum(1 for e in non_rejected if e.employer_category in ("CAT-1", "CAT-2"))
        if entries
        else sum(
            max(0, int(p.get("selected") or 0))
            for p in processes
            if str(p.get("employer_category") or "").upper() in ("CAT-1", "CAT-2")
        )
    )

    companies_visited_phase1 = count_unique_companies_phase1(processes)
    if not companies_visited_phase1 and entries:
        companies_visited_phase1 = len({normalize_base_company(e.employer_name) for e in entries if e.employer_name})
    elif not companies_visited_phase1:
        companies_visited_phase1 = int(extra.get("companies_visited_override") or 0)

    admitted = int(report.admitted_final_year or 0)
    opt_out = int(report.opt_out or 0)
    interested = int(report.interested or max(0, admitted - opt_out))
    eligible = int(report.eligible if report.eligible is not None else interested)
    not_eligible = int(report.not_eligible if report.not_eligible is not None else max(0, interested - eligible))

    cum_total = int(extra.get("cumulative_total_override") or unique_placed_students)
    cum_eligible = min(cum_total, eligible) if eligible > 0 else cum_total
    cum_not_eligible = max(0, off_campus_unique - max(0, eligible - single_offers_on_campus)) if not_eligible > 0 and off_campus_unique > eligible else 0

    pct_interested = round((cum_total / interested) * 100, 2) if interested > 0 else 0.0
    pct_eligible = round((cum_eligible / eligible) * 100, 2) if eligible > 0 else 0.0
    pct_not_eligible = round((cum_not_eligible / not_eligible) * 100, 2) if not_eligible > 0 else 0.0
    super_dream_pct = round((cat1_cat2_count / interested) * 100, 2) if interested > 0 else 0.0
    avg_placement_index = round(cum_total / admitted, 4) if admitted > 0 else 0.0

    salary_stats = safe_stats(salaries)
    stipend_stats = safe_stats(stipends)

    return {
        "students_placed": cum_total,
        "total_offers": total_offers,
        "single_offers_on_campus": single_offers_on_campus,
        "dual_offer_students": dual_offer_students,
        "on_campus": single_offers_on_campus,
        "off_campus": off_campus_offers,
        "off_campus_unique": off_campus_unique,
        "cumulative_total": cum_total,
        "cumulative_eligible": cum_eligible,
        "cumulative_not_eligible": cum_not_eligible,
        "cumulative_pct_interested": pct_interested,
        "cumulative_pct_eligible": pct_eligible,
        "cumulative_pct_not_eligible": pct_not_eligible,
        "super_dream_dream_count": cat1_cat2_count,
        "super_dream_pct": super_dream_pct,
        "companies_visited": companies_visited_phase1,
        "salary": salary_stats,
        "stipend": stipend_stats,
        "placement_pct_of_interested": pct_interested,
        "placement_pct_of_eligible": pct_eligible,
        "placement_pct_of_not_eligible": pct_not_eligible,
        "avg_placement_index": avg_placement_index,
        "opt_out_pct_of_admitted": round((opt_out / admitted) * 100, 2) if admitted > 0 else 0.0,
        "interested_pct_of_admitted": round((interested / admitted) * 100, 2) if admitted > 0 else 0.0,
        "eligible_pct_of_interested": round((eligible / interested) * 100, 2) if interested > 0 else 0.0,
        "not_eligible_pct_of_interested": round((not_eligible / interested) * 100, 2) if interested > 0 else 0.0,
    }


def _group_entries_into_phase1_processes(
    entries: Iterable[PlacementRegisterEntry],
    existing_processes: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Sync PlacementRegisterEntry counts into Phase-I drives while preserving In-Process drives & appeared counts."""
    sorted_entries = sorted(entries, key=lambda x: x.sr_no)
    existing = [dict(p) for p in (existing_processes or []) if isinstance(p, dict)]

    # Bucket register entries by normalized parent company, and keep track of matched entry ids/indices
    entry_groups: dict[tuple[str, str, str, float], list[PlacementRegisterEntry]] = defaultdict(list)
    for e in sorted_entries:
        sal_val = round(float(e.salary_lpa), 2) if e.salary_lpa else 0.0
        key = (e.employer_name.strip(), e.employer_category or "CAT-3", e.placement_type or "Regular", sal_val)
        entry_groups[key].append(e)

    # First pass: match register groups onto existing Phase-I rows without erasing 0-selection / In-Process rows
    consumed_keys: set[tuple[str, str, str, float]] = set()
    merged: list[dict[str, Any]] = []
    max_sr = 0
    company_sr_map: dict[str, int] = {}

    for row in existing:
        try:
            sr_int = int(row.get("sr_no") or 0)
        except (TypeError, ValueError):
            sr_int = 0
        if sr_int > max_sr:
            max_sr = sr_int
        row_base = normalize_base_company(row.get("name_of_employer", ""))
        if row_base and sr_int > 0 and row_base not in company_sr_map:
            company_sr_map[row_base] = sr_int

        row_name = str(row.get("name_of_employer") or "").strip()
        row_cat = str(row.get("employer_category") or "CAT-3").strip()
        row_type = str(row.get("type_of_placement") or "Regular").strip()
        row_sal = normalize_salary_lpa(row.get("salary_lpa")) or 0.0

        # Find best matching unconsumed register group(s)
        matched_count = 0
        matched_any = False
        for key, group_entries in entry_groups.items():
            if key in consumed_keys:
                continue
            k_name, k_cat, k_type, k_sal = key
            k_base = normalize_base_company(k_name)
            exact_name = k_name.lower() == row_name.lower()
            same_company = row_base and k_base == row_base
            if exact_name or (same_company and k_cat == row_cat and k_type == row_type) or (
                same_company and abs(k_sal - row_sal) < 0.05
            ):
                matched_count += len(group_entries)
                consumed_keys.add(key)
                matched_any = True

        was_derived = bool(row.get("_derived_from_register"))
        if not matched_any and was_derived:
            # This row was auto-created purely from a manual Register entry that has now been deleted
            continue

        old_sel = int(row.get("selected") or 0)
        app_val = int(row.get("appeared") or 0)
        new_sel = matched_count if matched_any else (0 if was_derived else old_sel)
        if not matched_any and not was_derived:
            # Keep original In-Process (0 selected) rows; only clear selected count if entries existed elsewhere
            # Wait: if register entries are empty altogether, preserve existing counts or set 0 safely
            new_sel = 0 if row_base in {normalize_base_company(k[0]) for k in entry_groups} else old_sel
            if row_base and old_sel > 0 and app_val <= old_sel and row.get("notice_month") == "":
                continue

        app_val = max(app_val, new_sel)
        if app_val > 0:
            pct_str = f"{(new_sel / app_val) * 100:.2f}%" if (new_sel > 0 or row.get("pct_age") != "In Process") else "In Process"
        else:
            pct_str = "In Process"

        row_copy = dict(row)
        row_copy["selected"] = new_sel
        row_copy["appeared"] = app_val
        row_copy["pct_age"] = pct_str
        merged.append(row_copy)

    # Append any new employers/offers from Placement Register not yet in Phase-I processes
    for key, group_entries in entry_groups.items():
        if key in consumed_keys:
            continue
        k_name, k_cat, k_type, k_sal = key
        base = normalize_base_company(k_name)
        if base in company_sr_map:
            sr_no = company_sr_map[base]
        else:
            max_sr += 1
            sr_no = max_sr
            if base:
                company_sr_map[base] = sr_no

        first_e = group_entries[0]
        dt_obj = parse_flexible_date(first_e.employer_visit_date)
        month_str = dt_obj.strftime("%B") if dt_obj else ""
        sel = len(group_entries)
        merged.append({
            "sr_no": sr_no,
            "notice_month": month_str,
            "date_of_process": first_e.employer_visit_date or "—",
            "name_of_employer": k_name,
            "employer_category": k_cat,
            "type_of_placement": k_type,
            "salary_lpa": f"{k_sal:.2f}" if k_sal > 0 else "0.00",
            "selected": sel,
            "appeared": sel,
            "pct_age": "100.00%" if sel > 0 else "In Process",
            "_derived_from_register": True,
        })

    return merged


@transaction.atomic
def rebuild_report_from_register(report: PlacementReport, overwrite_phase1: bool = True) -> PlacementReport:
    """Recalculate Dual Offers, Phase-I processes, Phase-Wise monthly breakdowns, and Company batch counts."""
    entries = list(report.register_entries.all().order_by("sr_no"))
    try:
        batch_year = int(str(report.batch).strip()[:4])
    except ValueError:
        batch_year = None

    # 1. Auto-tag dual_offer when a student UID appears multiple times in register
    seen_uids: set[str] = set()
    to_update = []
    for idx, entry in enumerate(entries, start=1):
        uid_key = (entry.tnp_uid or entry.student_name).strip().upper()
        is_dup = uid_key in seen_uids if uid_key else False
        seen_uids.add(uid_key)
        changed = False
        if entry.sr_no != idx:
            entry.sr_no = idx
            changed = True
        if is_dup and not entry.dual_offer:
            entry.dual_offer = True
            changed = True
        if changed:
            to_update.append(entry)
    if to_update:
        PlacementRegisterEntry.objects.bulk_update(to_update, ["sr_no", "dual_offer"])

    # 2. Merge Register counts into Phase-I process table while preserving In-Process drives & appeared counts
    if overwrite_phase1 or not report.phase1_processes:
        report.phase1_processes = _group_entries_into_phase1_processes(
            entries, existing_processes=report.phase1_processes
        )
        report.save(update_fields=["phase1_processes", "updated_at"])

    # 3. Rebuild PhaseWiseReport I, II, III monthly figures
    monthly_counts: dict[str, dict[str, dict[str, Any]]] = {
        phase: {m: {"companies": set(), "placed": 0} for m in months}
        for phase, months in PHASE_MONTHS.items()
    }
    off_campus_phase3 = 0

    for e in entries:
        is_off = e.campus_on_off == "OFF" or (e.placement_type or "").lower() == "off-campus"
        dt_obj = parse_flexible_date(e.employer_visit_date)
        phase_key, month_name = assign_phase_and_month(dt_obj, batch_year, is_off_campus=is_off)
        if phase_key == "III" and is_off:
            off_campus_phase3 += 1
        elif month_name in monthly_counts[phase_key]:
            monthly_counts[phase_key][month_name]["placed"] += 1
            monthly_counts[phase_key][month_name]["companies"].add(normalize_base_company(e.employer_name))

    # Also include all Phase-I companies (including 0-selection "In Process" drives) in Phase I months
    for p in report.phase1_processes or []:
        m_raw = str(p.get("notice_month") or "").strip().upper()
        m_abbr = _MONTH_ABBR.get(m_raw, "OCT")
        if m_abbr not in monthly_counts["I"]:
            m_abbr = "OCT"
        base_co = normalize_base_company(p.get("name_of_employer", ""))
        if base_co:
            monthly_counts["I"][m_abbr]["companies"].add(base_co)

    for phase_key, months in PHASE_MONTHS.items():
        serialized_months = {}
        total_comp = 0
        total_placed = 0
        for m in months:
            c_cnt = len(monthly_counts[phase_key][m]["companies"])
            p_cnt = monthly_counts[phase_key][m]["placed"]
            serialized_months[m] = {"companies": c_cnt, "placed": p_cnt}
            total_comp += c_cnt
            total_placed += p_cnt

        defaults = {
            "total_admitted": report.admitted_final_year,
            "opt_out": report.opt_out if phase_key == "I" else 0,
            "opted_higher_studies": 0,
            "interested": report.interested if phase_key == "I" else 0,
            "eligible": report.eligible if phase_key == "I" else 0,
            "companies_visited": total_comp,
            "students_placed": total_placed,
            "monthly_data": serialized_months,
            "off_campus_placed": off_campus_phase3 if phase_key == "III" else 0,
        }
        PhaseWiseReport.objects.update_or_create(report=report, phase=phase_key, defaults=defaults)

    return report


def get_next_report_number(batch: str, program: str) -> str:
    year = dt.date.today().year
    count = PlacementReport.objects.count() + 94
    return f"TCET/ T&P / REP {count} of {year}"


@transaction.atomic
def generate_report_from_portal_db(batch: str, program: str) -> tuple[PlacementReport, dict[str, Any]]:
    """Build or refresh all 4 Placement Report sheets from live Portal DB records for a batch + department."""
    from student.models import Student, StudentOffer
    from placements.models import CompanyRegistration

    batch = str(batch or "").strip()
    raw_prog = str(program or "").strip()
    norm_prog = "ALL" if raw_prog.upper() == "ALL" else normalize_department_and_division(raw_prog)[0] or raw_prog

    students_qs = Student.objects.filter(batch=batch).select_related("user")
    if norm_prog != "ALL":
        variants = get_db_department_variants(norm_prog)
        q_dept = Q()
        for v in variants:
            q_dept |= Q(department__iexact=v) | Q(department__istartswith=f"{v}-")
        students_qs = students_qs.filter(q_dept)

    students = list(students_qs)
    student_ids = [s.id for s in students]

    offers = list(
        StudentOffer.objects.filter(student_id__in=student_ids)
        .select_related("student", "student__user", "company", "company__notice", "job_offer")
        .order_by("offer_date", "student__uid")
    )

    admitted = len(students)
    opt_out = sum(
        1 for s in students
        if (s.consent or "").strip().lower() in ("higher studies", "entrepreneurship")
    )
    interested = max(0, admitted - opt_out)
    eligible = sum(
        1 for s in students
        if (s.consent or "").strip().lower() not in ("higher studies", "entrepreneurship")
        and not s.is_kt
        and not s.is_blacklisted
    )
    not_eligible = max(0, interested - eligible)

    # Also inspect drives registered for this batch targeting this department
    drives = list(CompanyRegistration.objects.filter(batch=batch).select_related("notice").prefetch_related("job_offers"))
    relevant_drives = []
    for drv in drives:
        drv_depts = (drv.departments or "").strip().lower()
        raw_sel = drv.selected_departments
        if isinstance(raw_sel, str):
            sel_items = [x.strip() for x in raw_sel.split(",") if x.strip()]
        elif isinstance(raw_sel, (list, tuple, set)):
            sel_items = [str(x).strip() for x in raw_sel if x is not None and str(x).strip()]
        else:
            sel_items = []

        if norm_prog == "ALL" or drv_depts == "all" or not sel_items:
            relevant_drives.append(drv)
        else:
            sel_norms = {normalize_department_and_division(d)[0] for d in sel_items}
            if norm_prog in sel_norms:
                relevant_drives.append(drv)

    existing_report = PlacementReport.objects.filter(batch=batch, program=norm_prog).first()
    if (
        existing_report is not None
        and admitted == 0
        and len(offers) == 0
        and (
            int(existing_report.admitted_final_year or 0) > 0
            or bool(existing_report.phase1_processes)
            or existing_report.register_entries.exists()
        )
    ):
        raise ValueError(
            f"No live portal students or offers found for {norm_prog} ({batch}). "
            "Existing uploaded/seeded report data was preserved."
        )

    report, created = PlacementReport.objects.get_or_create(
        batch=batch,
        program=norm_prog,
        defaults={
            "ref_no": "TCET/TNP/FRM/IP-06/09",
            "report_no": get_next_report_number(batch, norm_prog),
            "revision": "B",
            "report_date": dt.date.today(),
            "signatories": DEFAULT_SIGNATORIES,
            "copy_to": ["Principal", "Vice Principal", "All Deans", "All HODs"],
            "is_draft": True,
        },
    )

    report.admitted_final_year = admitted
    report.opt_out = opt_out
    report.interested = interested
    report.eligible = eligible
    report.not_eligible = not_eligible

    # Populate Placement Register entries from StudentOffer rows
    PlacementRegisterEntry.objects.filter(report=report).delete()
    seen_students: set[str] = set()
    reg_entries: list[PlacementRegisterEntry] = []

    offer_counts_by_company: dict[tuple[str, str], list[StudentOffer]] = defaultdict(list)

    def _fmt_date(val: Any, fmt: str, default: str = "") -> str:
        if val is None or val == "":
            return default
        if isinstance(val, (dt.date, dt.datetime)):
            return val.strftime(fmt)
        parsed = parse_flexible_date(str(val))
        return parsed.strftime(fmt) if parsed else default

    for idx, off in enumerate(offers, start=1):
        stu = off.student
        stu_dept, stu_div = normalize_department_and_division(stu.department, stu.division)
        branch_disp = format_branch_display(stu_dept, stu_div)
        sal_lpa = normalize_salary_lpa(off.salary) or 0.0
        cat = classify_salary_category(sal_lpa)
        if off.offer_type == "AEDP_PLI":
            p_type = "PLI"
        elif off.offer_type == "AEDP_OJT":
            p_type = "OJT"
        elif "off" in (off.role or "").lower():
            p_type = "Off-Campus"
        else:
            p_type = "Regular"

        stu_uid = str(stu.uid or "").strip()
        is_dual = bool(stu_uid and stu_uid in seen_students)
        if stu_uid:
            seen_students.add(stu_uid)
        co_name = str(off.company.name if getattr(off, "company", None) else "Unknown").strip() or "Unknown"
        campus = "OFF" if "off" in co_name.lower() or p_type == "Off-Campus" else "ON"
        visit_dt = _fmt_date(off.offer_date, "%d/%m/%Y", "")
        stu_name = (
            (stu.user.full_name if getattr(stu, "user", None) else None)
            or stu_uid
            or "Student"
        )
        remark_val = str(off.status or "offered").strip().title()

        entry = PlacementRegisterEntry.objects.create(
            report=report,
            sr_no=idx,
            branch=(branch_disp or norm_prog)[:50],
            division=(stu_div or "")[:10],
            tnp_uid=stu_uid[:100],
            student_name=str(stu_name).strip()[:255],
            employer_visit_date=visit_dt[:100],
            employer_category=cat[:20],
            placement_type=p_type[:50],
            employer_name=co_name[:255],
            stipend_offered="",
            salary_lpa=sal_lpa,
            num_offers=1,
            remark=remark_val[:100],
            dual_offer=is_dual,
            campus_on_off=campus[:10],
        )
        reg_entries.append(entry)
        offer_counts_by_company[(co_name, p_type)].append(off)

    # Build Phase-I Processes from offers + registered drives with zero offers ("In Process")
    processes = _group_entries_into_phase1_processes(reg_entries)
    covered_bases = {normalize_base_company(p["name_of_employer"]) for p in processes}
    next_sr = len(processes) + 1
    for drv in relevant_drives:
        drv_name = str(drv.name or "").strip() or "Unknown"
        base = normalize_base_company(drv_name)
        if base in covered_bases:
            continue
        covered_bases.add(base)
        n_date = drv.notice.date if getattr(drv, "notice", None) else None
        first_job = drv.job_offers.first()
        sal_lpa = normalize_salary_lpa(first_job.salary) if first_job else None
        p_type = "PLI" if drv.is_aedp_or_pli else ("AEDP" if drv.is_aedp_or_ojt else "Regular")
        # Safely check related name from StudentPlacementAppliedCompany (has no `batch` column)
        try:
            appeared_cnt = drv.company.filter(interested=True).count() if hasattr(drv, "company") else 0
        except Exception:
            appeared_cnt = 0
        processes.append({
            "sr_no": next_sr,
            "notice_month": _fmt_date(n_date, "%B", ""),
            "date_of_process": _fmt_date(n_date, "%d/%m/%Y", "—"),
            "name_of_employer": drv_name,
            "employer_category": classify_salary_category(sal_lpa),
            "type_of_placement": p_type,
            "salary_lpa": f"{sal_lpa:.2f}" if sal_lpa else "0.00",
            "selected": 0,
            "appeared": appeared_cnt,
            "pct_age": "In Process",
        })
        next_sr += 1

    report.phase1_processes = processes
    report.save()

    # Sync Phase-wise tables & company records
    rebuild_report_from_register(report, overwrite_phase1=False)

    # Also ensure visited companies for this batch exist in CompanyRecord for this report
    CompanyRecord.objects.filter(report=report).delete()
    company_offer_map: dict[str, int] = defaultdict(int)
    for e in reg_entries:
        company_offer_map[e.employer_name.strip()] += 1
    for p in processes:
        c_name = p["name_of_employer"].strip()
        if c_name not in company_offer_map:
            company_offer_map[c_name] = 0

    for c_name, sel_cnt in sorted(company_offer_map.items()):
        existing_global = CompanyRecord.objects.filter(company_name__iexact=c_name, report__isnull=True).first()
        b_data = dict(existing_global.batch_data) if existing_global and existing_global.batch_data else {}
        b_data[batch] = str(sel_cnt) if sel_cnt > 0 else "In Process"
        first_yr = (existing_global.first_visit_year if existing_global else batch) or batch
        CompanyRecord.objects.create(
            report=report,
            company_name=c_name[:255],
            first_visit_year=str(first_yr)[:10],
            mnc_status=str(existing_global.mnc_status if existing_global else "")[:50],
            criteria_yes_no=str(existing_global.criteria_yes_no if existing_global else "Yes")[:20],
            technical_yes_no=str(existing_global.technical_yes_no if existing_global else "")[:20],
            batch_data=b_data,
            is_current_batch=True,
        )

    return report, {
        "batch": batch,
        "program": norm_prog,
        "admitted": admitted,
        "interested": interested,
        "eligible": eligible,
        "placed_offers": len(reg_entries),
        "companies_visited": count_unique_companies_phase1(processes),
    }
