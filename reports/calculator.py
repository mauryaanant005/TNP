"""Report statistical calculation, register-sync, and live-DB generation engine."""

from __future__ import annotations

import datetime as dt
import difflib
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
    "III": ["JUNE", "JULY", "AUG", "SEPT", "OCT", "NOV", "DEC"],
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

    # Identify unique students vs dual offers accurately
    non_rejected = [
        e
        for e in entries
        if not _entry_is_rejected(e)
    ]

    salaries = [float(e.salary_lpa) for e in non_rejected if e.salary_lpa is not None and e.salary_lpa > 0]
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
    for e in non_rejected:
        if e.stipend_offered:
            s_val = str(e.stipend_offered).replace(",", "").strip()
            m = re.search(r"\d+(?:\.\d+)?", s_val)
            if m and float(m.group()) > 0:
                stipends.append(float(m.group()))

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
    all_phase_procs = list(processes) + list(extra.get("phase2_processes") or []) + list(extra.get("phase3_processes") or [])
    if len(all_phase_procs) > len(processes):
        companies_visited_all = count_unique_companies_phase1(all_phase_procs)
    else:
        companies_visited_all = companies_visited_phase1

    if extra.get("companies_visited_override") and not extra.get("recalculated_from_edits"):
        companies_visited_phase1 = int(extra["companies_visited_override"] or 0)
    elif companies_visited_all:
        companies_visited_phase1 = companies_visited_all
    elif non_rejected:
        companies_visited_phase1 = len({normalize_base_company(e.employer_name) for e in non_rejected if e.employer_name})
    else:
        companies_visited_phase1 = 0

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

    # Preserve exact verified official TCET sheet figures for pre-seeded 2025 reports until manually recalculated
    if extra.get("seed_version") == "2025_v1" and not extra.get("recalculated_from_edits"):
        b_ovr = extra.get("branch_stats_override")
        if extra.get("is_consolidated") and extra.get("summary_sections"):
            row_map = {
                r["key"]: r.get("total")
                for sec in extra["summary_sections"]
                for r in sec.get("rows", [])
            }
            cum_total = int(row_map.get("placed_interested") or cum_total)
            total_offers = int(row_map.get("total_offers") or total_offers)
            single_offers_on_campus = int(row_map.get("on_campus_single") or single_offers_on_campus)
            off_campus_offers = int(row_map.get("off_campus") or off_campus_offers)
            off_campus_unique = off_campus_offers
            dual_offer_students = max(dual_offer_students, total_offers - cum_total)
            cum_eligible = int(row_map.get("placed_eligible") or cum_eligible)
            cum_not_eligible = int(row_map.get("placed_not_eligible") or 0)
            cat1_cat2_count = int(row_map.get("super_dream_dream") or cat1_cat2_count)
            companies_visited_phase1 = int(row_map.get("companies_visited") or companies_visited_phase1)
            pct_interested = float(row_map.get("pct_interested") or pct_interested)
            pct_eligible = float(row_map.get("pct_eligible") or pct_eligible)
            pct_not_eligible = float(row_map.get("pct_not_eligible") or pct_not_eligible)
            super_dream_pct = round((cat1_cat2_count / interested) * 100, 2) if interested > 0 else super_dream_pct
            salary_stats = {
                "max": row_map.get("max_salary"),
                "min": row_map.get("min_salary"),
                "avg": row_map.get("avg_salary"),
                "median": row_map.get("median_salary"),
                "mode": row_map.get("mode_salary"),
            }
            if extra.get("stipend_summary"):
                stipend_stats = extra["stipend_summary"]
        elif isinstance(b_ovr, dict):
            cum_total = int(b_ovr.get("placed_interested") or cum_total)
            total_offers = int(b_ovr.get("total_offers") or total_offers)
            single_offers_on_campus = int(b_ovr.get("on_campus_single") or single_offers_on_campus)
            off_campus_offers = int(b_ovr.get("off_campus") or off_campus_offers)
            off_campus_unique = off_campus_offers
            cum_eligible = int(b_ovr.get("placed_eligible") or cum_eligible)
            cum_not_eligible = int(b_ovr.get("placed_not_eligible") or 0)
            cat1_cat2_count = int(b_ovr.get("super_dream_dream") or cat1_cat2_count)
            companies_visited_phase1 = int(b_ovr.get("companies_visited") or companies_visited_phase1)
            pct_interested = float(b_ovr.get("pct_interested") or pct_interested)
            pct_eligible = float(b_ovr.get("pct_eligible") or pct_eligible)
            pct_not_eligible = float(b_ovr.get("pct_not_eligible") or pct_not_eligible)
            super_dream_pct = round((cat1_cat2_count / interested) * 100, 2) if interested > 0 else super_dream_pct
            salary_stats = {
                "max": b_ovr.get("max_salary"),
                "min": b_ovr.get("min_salary"),
                "avg": b_ovr.get("avg_salary"),
                "median": b_ovr.get("median_salary"),
                "mode": b_ovr.get("mode_salary"),
            }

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


def _entry_is_rejected(entry: PlacementRegisterEntry) -> bool:
    """Only exclude rows explicitly marked as withdrawn/deleted; TCET counts Offer Rejected in total offers."""
    rem = (entry.remark or "").lower()
    return "__deleted__" in rem


def _entry_canonical_branch(entry: PlacementRegisterEntry) -> str:
    dept, _ = normalize_department_and_division(entry.branch, entry.division)
    return dept or (entry.branch or "").strip()


def _group_entries_into_phase1_processes(
    entries: Iterable[PlacementRegisterEntry],
    existing_processes: list[dict[str, Any]] | None = None,
    branch_list: list[str] | None = None,
    clear_missing: bool = True,
) -> list[dict[str, Any]]:
    """Sync PlacementRegisterEntry counts into drive process rows cleanly, updating per-branch counts."""
    sorted_entries = sorted(
        [e for e in entries if not _entry_is_rejected(e)],
        key=lambda x: x.sr_no,
    )
    existing = [dict(p) for p in (existing_processes or []) if isinstance(p, dict)]

    # Bucket register entries by company + category + placement type + salary
    entry_groups: dict[tuple[str, str, str, float], list[PlacementRegisterEntry]] = defaultdict(list)
    for e in sorted_entries:
        sal_val = round(float(e.salary_lpa), 2) if e.salary_lpa else 0.0
        key = (e.employer_name.strip(), e.employer_category or "CAT-3", e.placement_type or "Regular", sal_val)
        entry_groups[key].append(e)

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

        row_flat = _flat_co_key(row_name)
        matched_entries: list[PlacementRegisterEntry] = []
        matched_any = False
        for key, group_entries in entry_groups.items():
            if key in consumed_keys:
                continue
            k_name, k_cat, k_type, k_sal = key
            k_base = normalize_base_company(k_name)
            k_flat = _flat_co_key(k_name)
            exact_name = k_name.lower() == row_name.lower() or (row_flat and k_flat == row_flat)
            fuzzy_name = (
                bool(row_flat and k_flat)
                and len(row_flat) >= 5
                and len(k_flat) >= 5
                and difflib.SequenceMatcher(None, row_flat, k_flat).ratio() >= 0.88
            )
            same_company = bool(row_base and k_base == row_base) or fuzzy_name
            if exact_name or (same_company and k_cat == row_cat and k_type == row_type) or (
                same_company and abs(k_sal - row_sal) < 0.05
            ) or fuzzy_name:
                matched_entries.extend(group_entries)
                consumed_keys.add(key)
                matched_any = True

        was_derived = bool(row.get("_derived_from_register"))
        if not matched_any and was_derived:
            continue

        old_sel = int(row.get("selected") or 0)
        app_val = int(row.get("appeared") or 0)
        if matched_any:
            new_sel = len(matched_entries)
        elif clear_missing:
            new_sel = 0
        else:
            new_sel = old_sel

        app_val = max(app_val, new_sel)
        if app_val > 0:
            pct_str = f"{(new_sel / app_val) * 100:.2f}%" if (new_sel > 0 or row.get("pct_age") != "In Process") else "In Process"
        elif str(row.get("pct_age") or "") in ("On Hold", "Requirement Closed"):
            pct_str = str(row["pct_age"])
        else:
            pct_str = "In Process"

        row_copy = dict(row)
        row_copy["selected"] = new_sel
        row_copy["appeared"] = app_val
        row_copy["pct_age"] = pct_str

        if isinstance(row.get("branches"), dict) or branch_list:
            existing_b = row.get("branches") if isinstance(row.get("branches"), dict) else {}
            target_branches = list(dict.fromkeys(list(branch_list or []) + list(existing_b.keys())))
            b_sel_counts: dict[str, int] = defaultdict(int)
            for me in matched_entries:
                cb = _entry_canonical_branch(me)
                if cb:
                    b_sel_counts[cb] += 1
            new_branches = {}
            for b in target_branches:
                prev_bm = existing_b.get(b) if isinstance(existing_b.get(b), dict) else {}
                prev_sel = prev_bm.get("selected")
                prev_app = prev_bm.get("appeared")
                live_b_sel = b_sel_counts.get(b, 0)
                if live_b_sel > 0:
                    app_b = prev_app if isinstance(prev_app, int) and prev_app >= live_b_sel else live_b_sel
                    new_branches[b] = {"selected": live_b_sel, "appeared": app_b}
                elif prev_sel == "NA":
                    new_branches[b] = {"selected": "NA", "appeared": prev_app if prev_app is not None else "NA"}
                else:
                    new_branches[b] = {"selected": 0, "appeared": prev_app if isinstance(prev_app, int) else 0}
            row_copy["branches"] = new_branches

        merged.append(row_copy)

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
        new_row: dict[str, Any] = {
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
        }
        if branch_list:
            b_sel_counts = defaultdict(int)
            for me in group_entries:
                cb = _entry_canonical_branch(me)
                if cb:
                    b_sel_counts[cb] += 1
            new_row["branches"] = {
                b: {"selected": b_sel_counts.get(b, 0), "appeared": b_sel_counts.get(b, 0)}
                for b in branch_list
            }
        merged.append(new_row)

    return merged


def _flat_co_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", str(name or "").lower())


def _classify_entry_phase(
    entry: PlacementRegisterEntry,
    batch_year: int | None,
    phase1_keys: set[str],
    phase2_keys: set[str],
    phase3_keys: set[str],
) -> tuple[str, str]:
    """Classify a register entry into ('I'|'II'|'III', month_abbr)."""
    is_off = entry.campus_on_off == "OFF" or "off-campus" in (entry.placement_type or "").lower()
    rem = (entry.remark or "").lower()
    dt_obj = parse_flexible_date(entry.employer_visit_date)

    if re.search(r"\bphase[\s\-_]*(?:3|iii)\b", rem):
        m_raw = MONTH_NAMES[dt_obj.month - 1] if dt_obj else "JUNE"
        return "III", _MONTH_ABBR.get(m_raw, "JUNE")
    if re.search(r"\bphase[\s\-_]*(?:2|ii)\b", rem):
        m_raw = MONTH_NAMES[dt_obj.month - 1] if dt_obj else "JAN"
        return "II", _MONTH_ABBR.get(m_raw, "JAN")
    if re.search(r"\bphase[\s\-_]*(?:1|i)\b", rem):
        m_raw = MONTH_NAMES[dt_obj.month - 1] if dt_obj else "OCT"
        return "I", _MONTH_ABBR.get(m_raw, "OCT")

    # If employer exists unambiguously in only one existing phase table, respect that phase placement
    emp_base = normalize_base_company(entry.employer_name)
    emp_flat = _flat_co_key(entry.employer_name)
    in_p1 = (emp_base in phase1_keys) or (emp_flat in phase1_keys)
    in_p2 = (emp_base in phase2_keys) or (emp_flat in phase2_keys)
    in_p3 = (emp_base in phase3_keys) or (emp_flat in phase3_keys)
    if (int(in_p1) + int(in_p2) + int(in_p3)) == 1:
        raw_m = MONTH_NAMES[dt_obj.month - 1] if dt_obj else ""
        abbr_m = _MONTH_ABBR.get(raw_m, "")
        if in_p1:
            return "I", abbr_m if abbr_m in PHASE_MONTHS["I"] else "OCT"
        if in_p2:
            return "II", abbr_m if abbr_m in PHASE_MONTHS["II"] else "JAN"
        if in_p3:
            return "III", abbr_m if abbr_m in PHASE_MONTHS["III"] else "JUNE"

    if is_off:
        return assign_phase_and_month(dt_obj, batch_year, is_off_campus=True)

    if dt_obj is not None:
        return assign_phase_and_month(dt_obj, batch_year, is_off_campus=False)

    if in_p3:
        return "III", "JUNE"
    if in_p2:
        return "II", "JAN"
    return "I", "OCT"


def _merge_phase_processes_with_offcampus(
    entries: list[PlacementRegisterEntry],
    existing_processes: list[dict[str, Any]] | None,
    branch_list: list[str] | None,
    is_phase3: bool = False,
) -> list[dict[str, Any]]:
    """Group phase entries into process rows, routing OFF-campus entries to synthetic Off-Campus row when present."""
    existing = [dict(p) for p in (existing_processes or []) if isinstance(p, dict)]
    off_row_idx = next(
        (
            idx
            for idx, r in enumerate(existing)
            if "off campus" in str(r.get("name_of_employer") or "").lower()
        ),
        None,
    )
    if not is_phase3 or off_row_idx is None:
        return _group_entries_into_phase1_processes(
            entries,
            existing_processes=existing,
            branch_list=branch_list,
            clear_missing=True,
        )

    existing_non_off_bases = {
        normalize_base_company(r.get("name_of_employer", ""))
        for idx, r in enumerate(existing)
        if idx != off_row_idx and r.get("name_of_employer")
    }
    on_or_named_entries: list[PlacementRegisterEntry] = []
    synthetic_off_entries: list[PlacementRegisterEntry] = []
    for e in entries:
        is_off = e.campus_on_off == "OFF" or "off-campus" in (e.placement_type or "").lower()
        ebase = normalize_base_company(e.employer_name)
        if is_off and ebase not in existing_non_off_bases and "off campus" not in ebase:
            synthetic_off_entries.append(e)
        else:
            on_or_named_entries.append(e)

    off_row_orig = existing[off_row_idx]
    named_existing = [r for idx, r in enumerate(existing) if idx != off_row_idx]
    rebuilt = _group_entries_into_phase1_processes(
        on_or_named_entries,
        existing_processes=named_existing,
        branch_list=branch_list,
        clear_missing=True,
    )

    off_sel = len(synthetic_off_entries)
    off_copy = dict(off_row_orig)
    off_copy["selected"] = off_sel
    off_copy["appeared"] = max(int(off_row_orig.get("appeared") or 0), off_sel)
    off_copy["pct_age"] = off_row_orig.get("pct_age") or "—"
    if isinstance(off_row_orig.get("branches"), dict) or branch_list:
        prev_b = off_row_orig.get("branches") if isinstance(off_row_orig.get("branches"), dict) else {}
        target_b = list(dict.fromkeys(list(branch_list or []) + list(prev_b.keys())))
        b_cnt: dict[str, int] = defaultdict(int)
        for oe in synthetic_off_entries:
            cb = _entry_canonical_branch(oe)
            if cb:
                b_cnt[cb] += 1
        off_copy["branches"] = {
            b: {
                "selected": b_cnt.get(b, 0),
                "appeared": (
                    prev_b.get(b, {}).get("appeared", "NA")
                    if isinstance(prev_b.get(b), dict) and b_cnt.get(b, 0) == 0
                    else b_cnt.get(b, 0)
                ),
            }
            for b in target_b
        }
    if off_sel > 0 or not off_row_orig.get("_derived_from_register"):
        insert_pos = min(off_row_idx, len(rebuilt))
        rebuilt.insert(insert_pos, off_copy)
    return rebuilt


def _sync_company_records_from_entries(
    report: PlacementReport,
    non_rejected: list[PlacementRegisterEntry],
    all_processes: list[dict[str, Any]],
) -> None:
    """Synchronize Sheet 3 CompanyRecord counts for report.batch from live register & process data."""
    batch_key = str(report.batch or "").strip()[:4] or str(report.batch or "").strip()
    if not batch_key:
        return

    exact_counts: dict[str, int] = defaultdict(int)
    flat_counts: dict[str, int] = defaultdict(int)
    base_counts: dict[str, int] = defaultdict(int)
    exact_display_names: dict[str, str] = {}

    for e in non_rejected:
        name = (e.employer_name or "").strip()
        if not name:
            continue
        low = name.lower()
        exact_counts[low] += 1
        exact_display_names.setdefault(low, name)
        flat_counts[_flat_co_key(name)] += 1
        base = normalize_base_company(name)
        if base:
            base_counts[base] += 1

    visited_exact: set[str] = set(exact_counts.keys())
    visited_flat: set[str] = set(flat_counts.keys())
    visited_base: set[str] = set(base_counts.keys())
    for p in all_processes:
        pname = str(p.get("name_of_employer") or "").strip()
        if not pname or "off campus" in pname.lower():
            continue
        visited_exact.add(pname.lower())
        visited_flat.add(_flat_co_key(pname))
        pb = normalize_base_company(pname)
        if pb:
            visited_base.add(pb)

    existing_records = list(report.company_records.all())
    base_record_freq: dict[str, int] = defaultdict(int)
    for rec in existing_records:
        rb = normalize_base_company(rec.company_name)
        if rb:
            base_record_freq[rb] += 1

    matched_bases_seen: set[str] = set()
    matched_exact_seen: set[str] = set()
    matched_flat_seen: set[str] = set()

    for rec in existing_records:
        cname = (rec.company_name or "").strip()
        low = cname.lower()
        flat = _flat_co_key(cname)
        base = normalize_base_company(cname)

        new_sel: int | None = None
        is_visited = False
        if low in exact_counts or low in visited_exact:
            new_sel = exact_counts.get(low, 0)
            is_visited = True
            matched_exact_seen.add(low)
            if base:
                matched_bases_seen.add(base)
            matched_flat_seen.add(flat)
        elif flat in flat_counts or flat in visited_flat:
            new_sel = flat_counts.get(flat, 0)
            is_visited = True
            matched_flat_seen.add(flat)
            if base:
                matched_bases_seen.add(base)
        elif base and base_record_freq[base] == 1 and (base in base_counts or base in visited_base):
            new_sel = base_counts.get(base, 0)
            is_visited = True
            matched_bases_seen.add(base)

        bdata = dict(rec.batch_data or {})
        prev_raw = str(bdata.get(batch_key) or "").strip()
        try:
            prev_int = int(float(prev_raw)) if prev_raw and prev_raw.lower() not in ("in process", "-", "na") else 0
        except ValueError:
            prev_int = 0

        changed = False
        if new_sel is not None:
            new_val = str(new_sel) if new_sel > 0 else ("In Process" if is_visited else "0")
            if str(bdata.get(batch_key) or "") != new_val:
                bdata[batch_key] = new_val
                rec.batch_data = bdata
                changed = True
        elif prev_int > 0:
            # Previously had placements in this batch, now zero offers left
            bdata[batch_key] = "0"
            rec.batch_data = bdata
            changed = True

        if changed:
            rec.save(update_fields=["batch_data", "updated_at"])

    # Create CompanyRecord for brand new companies present in non_rejected entries
    to_create: list[CompanyRecord] = []
    for low, cnt in exact_counts.items():
        if low in matched_exact_seen:
            continue
        flat = _flat_co_key(low)
        base = normalize_base_company(low)
        if flat in matched_flat_seen or (base and base in matched_bases_seen):
            continue
        to_create.append(
            CompanyRecord(
                report=report,
                company_name=exact_display_names[low][:255],
                first_visit_year=batch_key[:10],
                batch_data={batch_key: str(cnt)},
                is_current_batch=True,
            )
        )
    if to_create:
        CompanyRecord.objects.bulk_create(to_create, batch_size=250)


def _sync_master_rows_from_register(
    report: PlacementReport,
    entries: list[PlacementRegisterEntry],
) -> None:
    """Keep MasterSheetRow placement records aligned with live PlacementRegisterEntry edits."""
    from .models import MasterSheetRow

    existing_rows = list(MasterSheetRow.objects.filter(report=report).order_by("sr_no", "id"))
    if not existing_rows:
        return

    def _row_key(uid: str, name: str, employer: str) -> tuple[str, str]:
        u = (uid or name or "").strip().upper()
        emp = normalize_base_company(employer) or (employer or "").strip().lower()
        return (u, emp)

    active_reg_keys: dict[tuple[str, str], list[PlacementRegisterEntry]] = defaultdict(list)
    for e in entries:
        if _entry_is_rejected(e):
            continue
        active_reg_keys[_row_key(e.tnp_uid, e.student_name, e.employer_name)].append(e)

    # Match existing selected MasterSheetRows to active register entries 1-to-1
    remaining_reg: dict[tuple[str, str], list[PlacementRegisterEntry]] = {
        k: list(v) for k, v in active_reg_keys.items()
    }
    delete_ids: list[int] = []
    for mr in existing_rows:
        is_sel = bool(mr.selected) or (mr.placement_status or "").strip().lower() in ("selected", "placed")
        if not is_sel:
            continue
        rk = _row_key(mr.uid, mr.student_name, mr.employer_name)
        bucket = remaining_reg.get(rk)
        if bucket:
            matched_e = bucket.pop(0)
            mr_changed = False
            if mr.salary_lpa != matched_e.salary_lpa:
                mr.salary_lpa = matched_e.salary_lpa
                mr_changed = True
            if mr.dual_offer != bool(matched_e.dual_offer):
                mr.dual_offer = bool(matched_e.dual_offer)
                mr_changed = True
            if mr.employer_category != matched_e.employer_category:
                mr.employer_category = matched_e.employer_category
                mr_changed = True
            if mr.placement_type != matched_e.placement_type:
                mr.placement_type = matched_e.placement_type
                mr_changed = True
            if mr_changed:
                mr.save(update_fields=["salary_lpa", "dual_offer", "employer_category", "placement_type", "updated_at"])
        else:
            # Offer was removed from PlacementRegisterEntry
            delete_ids.append(mr.id)

    if delete_ids:
        MasterSheetRow.objects.filter(id__in=delete_ids).delete()

    # Add newly created PlacementRegisterEntry rows missing from MasterSheetRow
    max_sr = max((m.sr_no for m in existing_rows if m.id not in delete_ids), default=0)
    to_add: list[MasterSheetRow] = []
    for bucket in remaining_reg.values():
        for e in bucket:
            max_sr += 1
            to_add.append(
                MasterSheetRow(
                    report=report,
                    sr_no=max_sr,
                    uid=e.tnp_uid,
                    student_name=e.student_name,
                    branch=_entry_canonical_branch(e) or e.branch,
                    division=e.division,
                    batch=report.batch,
                    consent="Placement",
                    eligible=True,
                    employer_name=e.employer_name,
                    employer_category=e.employer_category,
                    placement_type=e.placement_type,
                    placement_status="Selected",
                    selected=True,
                    salary_lpa=e.salary_lpa,
                    stipend_offered=e.stipend_offered,
                    visit_date=e.employer_visit_date,
                    num_offers=e.num_offers or 1,
                    dual_offer=bool(e.dual_offer),
                    campus_on_off=e.campus_on_off,
                    date_of_joining=e.date_of_joining,
                    remark=e.remark,
                )
            )
    if to_add:
        MasterSheetRow.objects.bulk_create(to_add, batch_size=250)


def _rebuild_consolidated_extra_metadata(
    report: PlacementReport,
    extra_meta: dict[str, Any],
    non_rejected: list[PlacementRegisterEntry],
    phases_proc: dict[str, list[dict[str, Any]]],
    phase_reports_map: dict[str, PhaseWiseReport],
    only_branches: set[str] | None = None,
) -> dict[str, Any]:
    """Recompute phase_subtotals, section02_03, summary_sections, nba_comparative & phase_comparison_batches."""
    batch_key = str(report.batch or "").strip()[:4] or str(report.batch or "").strip()
    branches: list[str] = list(extra_meta.get("branches") or [])
    if not branches and report.program == "ALL":
        seen_b: list[str] = []
        for e in non_rejected:
            cb = _entry_canonical_branch(e)
            if cb and cb not in seen_b:
                seen_b.append(cb)
        branches = seen_b
        if branches:
            extra_meta["branches"] = branches

    # 1. Phase subtotals for Phases I, II, III
    if extra_meta.get("phase_subtotals") or phases_proc.get("II") or phases_proc.get("III") or branches:
        new_subtotals: dict[str, list[dict[str, Any]]] = {}
        for ph_key in ("I", "II", "III"):
            prows = phases_proc.get(ph_key) or []
            comp_by_b: dict[str, set[str]] = {b: set() for b in branches}
            sel_by_b: dict[str, int] = {b: 0 for b in branches}
            all_comp_bases: set[str] = set()
            tot_sel = 0
            for r in prows:
                pname = str(r.get("name_of_employer") or "").strip()
                base = normalize_base_company(pname)
                is_off_synthetic = "off campus" in pname.lower()
                if base and not is_off_synthetic:
                    all_comp_bases.add(base)
                try:
                    tot_sel += int(r.get("selected") or 0)
                except (TypeError, ValueError):
                    pass
                rb = r.get("branches") if isinstance(r.get("branches"), dict) else {}
                for b in branches:
                    bm = rb.get(b)
                    if not isinstance(bm, dict):
                        continue
                    bsel = bm.get("selected")
                    bapp = bm.get("appeared")
                    if isinstance(bsel, int):
                        sel_by_b[b] += bsel
                    if not is_off_synthetic and base and (
                        (isinstance(bsel, int) and bsel > 0) or (isinstance(bapp, int) and bapp > 0)
                    ):
                        comp_by_b[b].add(base)
            new_subtotals[ph_key] = [
                {
                    "label": "Total Number of Companies Visited",
                    "branches": {b: len(comp_by_b[b]) for b in branches},
                    "total": len(all_comp_bases),
                },
                {
                    "label": "Total Number of Students Selected",
                    "branches": sel_by_b,
                    "total": tot_sel,
                },
            ]
        extra_meta["phase_subtotals"] = new_subtotals

    # 2. Update section02_03 current batch counts (keeping historical batches intact)
    if isinstance(extra_meta.get("section02_03"), dict):
        sec0203 = dict(extra_meta["section02_03"])
        for ph_key in ("I", "II", "III"):
            block = dict(sec0203.get(ph_key) or {})
            pr = phase_reports_map.get(ph_key)
            sec02 = dict(block.get("section_02") or {})
            if ph_key == "I":
                sec02["admitted"] = int(report.admitted_final_year or 0)
                sec02["higher_studies"] = int(report.opt_out or 0)
                sec02["interested"] = int(report.interested or 0)
                sec02["eligible"] = int(report.eligible or 0)
                sec02["not_eligible"] = int(report.not_eligible or 0)
            block["section_02"] = sec02
            sec03 = dict(block.get("section_03") or {})
            if pr and batch_key:
                sec03[batch_key] = {
                    "companies": int(pr.companies_visited or 0),
                    "placed": int((pr.students_placed or 0) + (pr.off_campus_placed or 0)),
                }
            block["section_03"] = sec03
            sec0203[ph_key] = block
        extra_meta["section02_03"] = sec0203

    # 3. Update summary_sections (Sections 04-08) live per-branch + total
    if isinstance(extra_meta.get("summary_sections"), list) and branches:
        all_procs = list(phases_proc["I"]) + list(phases_proc["II"]) + list(phases_proc["III"])
        b_entries: dict[str, list[PlacementRegisterEntry]] = defaultdict(list)
        for e in non_rejected:
            cb = _entry_canonical_branch(e)
            if cb:
                b_entries[cb].append(e)

        # Gather per-branch cohort counts from sibling reports if present
        sibling_denoms: dict[str, PlacementReport] = {
            r.program: r
            for r in PlacementReport.objects.filter(batch=report.batch).exclude(program="ALL")
        }

        def _branch_metrics(elist: list[PlacementRegisterEntry], branch_name: str) -> dict[str, Any]:
            st_groups: dict[str, list[PlacementRegisterEntry]] = defaultdict(list)
            for item in elist:
                k = (item.tnp_uid or item.student_name or str(item.sr_no)).strip().upper()
                st_groups[k].append(item)
            on_st = set()
            off_st = set()
            dual_cnt = 0
            off_offers_cnt = 0
            for sk, grp in st_groups.items():
                if len(grp) > 1 or any(o.dual_offer for o in grp):
                    dual_cnt += 1
                if any(o.campus_on_off == "ON" for o in grp):
                    on_st.add(sk)
                elif any(o.campus_on_off == "OFF" for o in grp):
                    off_st.add(sk)
                off_offers_cnt += sum(1 for o in grp if o.campus_on_off == "OFF")
            tot_offers = len(elist)
            uniq_placed = len(st_groups)
            cat12 = sum(1 for o in elist if o.employer_category in ("CAT-1", "CAT-2"))
            sals = [float(o.salary_lpa) for o in elist if o.salary_lpa is not None and o.salary_lpa > 0]
            sal_s = safe_stats(sals)
            co_bases: set[str] = set()
            for p in all_procs:
                pname = str(p.get("name_of_employer") or "")
                if "off campus" in pname.lower():
                    continue
                pb = normalize_base_company(pname)
                bm = (p.get("branches") or {}).get(branch_name) if isinstance(p.get("branches"), dict) else None
                if bm and ((isinstance(bm.get("selected"), int) and bm["selected"] > 0) or (isinstance(bm.get("appeared"), int) and bm["appeared"] > 0)):
                    if pb:
                        co_bases.add(pb)
            for o in elist:
                if o.campus_on_off != "OFF":
                    ob = normalize_base_company(o.employer_name)
                    if ob:
                        co_bases.add(ob)
            sib = sibling_denoms.get(branch_name)
            adm = int(sib.admitted_final_year) if sib else 0
            intr = int(sib.interested) if sib else 0
            elig = int(sib.eligible) if sib else 0
            placed_elig = min(uniq_placed, elig) if elig > 0 else uniq_placed
            return {
                "on_campus_single": len(on_st),
                "dual_offers": dual_cnt,
                "off_campus": off_offers_cnt,
                "total_offers": tot_offers,
                "placed_interested": uniq_placed,
                "placed_eligible": placed_elig,
                "placed_not_eligible": max(0, uniq_placed - placed_elig) if elig > 0 else 0,
                "pct_interested": round((uniq_placed / intr) * 100, 2) if intr > 0 else 0.0,
                "pct_eligible": round((placed_elig / elig) * 100, 2) if elig > 0 else 0.0,
                "super_dream_dream": cat12,
                "companies_visited": len(co_bases),
                "max_salary": sal_s["max"] or 0,
                "min_salary": sal_s["min"] or 0,
                "avg_salary": round(float(sal_s["avg"]), 2) if sal_s["avg"] is not None else 0,
                "median_salary": sal_s["median"] or 0,
                "mode_salary": sal_s["mode"] or 0,
                "avg_placement_index": round(uniq_placed / adm, 4) if adm > 0 else 0.0,
            }

        per_b_calc = {b: _branch_metrics(b_entries.get(b, []), b) for b in branches}
        live_stats = compute_report_statistics(report)
        total_map = {
            "admitted": report.admitted_final_year,
            "opt_out": report.opt_out,
            "interested": report.interested,
            "eligible": report.eligible,
            "not_eligible": report.not_eligible,
            "on_campus_single": live_stats["single_offers_on_campus"],
            "dual_offers": live_stats["dual_offer_students"],
            "off_campus": live_stats["off_campus"],
            "total_offers": live_stats["total_offers"],
            "placed_interested": live_stats["cumulative_total"],
            "placed_eligible": live_stats["cumulative_eligible"],
            "placed_not_eligible": live_stats["cumulative_not_eligible"],
            "pct_interested": live_stats["cumulative_pct_interested"],
            "pct_eligible": live_stats["cumulative_pct_eligible"],
            "pct_not_eligible": live_stats["cumulative_pct_not_eligible"],
            "super_dream_dream": live_stats["super_dream_dream_count"],
            "companies_visited": live_stats["companies_visited"],
            "max_salary": live_stats["salary"]["max"] or 0,
            "min_salary": live_stats["salary"]["min"] or 0,
            "avg_salary": round(float(live_stats["salary"]["avg"]), 2) if live_stats["salary"]["avg"] is not None else 0,
            "median_salary": live_stats["salary"]["median"] or 0,
            "mode_salary": live_stats["salary"]["mode"] or 0,
            "avg_placement_index": live_stats["avg_placement_index"],
        }
        updated_sections = []
        count_sum_keys = {
            "on_campus_single",
            "dual_offers",
            "off_campus",
            "total_offers",
            "placed_interested",
            "placed_eligible",
            "placed_not_eligible",
            "super_dream_dream",
        }
        for sec in extra_meta["summary_sections"]:
            sec_copy = dict(sec)
            new_rows = []
            for r in sec.get("rows", []):
                r_copy = dict(r)
                rkey = r_copy.get("key", "")
                br_dict = dict(r_copy.get("branches") or {})
                target_branches = [b for b in branches if only_branches is None or b in only_branches]
                for b in target_branches:
                    if rkey in per_b_calc[b]:
                        br_dict[b] = per_b_calc[b][rkey]
                r_copy["branches"] = br_dict

                if only_branches and extra_meta.get("seed_version") == "2025_v1":
                    if rkey in count_sum_keys:
                        r_copy["total"] = sum(
                            int(br_dict[b])
                            for b in branches
                            if isinstance(br_dict.get(b), (int, float))
                        )
                    elif rkey == "pct_interested":
                        tot_pi = next((int(x["total"]) for x in new_rows if x.get("key") == "placed_interested"), live_stats["cumulative_total"])
                        r_copy["total"] = round((tot_pi / report.interested) * 100, 2) if report.interested else 0.0
                    elif rkey == "pct_eligible":
                        tot_pe = next((int(x["total"]) for x in new_rows if x.get("key") == "placed_eligible"), live_stats["cumulative_eligible"])
                        r_copy["total"] = round((tot_pe / report.eligible) * 100, 2) if report.eligible else 0.0
                    elif rkey in total_map:
                        r_copy["total"] = total_map[rkey]
                elif rkey in total_map:
                    r_copy["total"] = total_map[rkey]
                new_rows.append(r_copy)
            sec_copy["rows"] = new_rows
            updated_sections.append(sec_copy)
        extra_meta["summary_sections"] = updated_sections

        # 4. Update nba_comparative current batch column if present
        nba = extra_meta.get("nba_comparative")
        if isinstance(nba, dict) and batch_key in (nba.get("years") or []):
            nba_copy = dict(nba)
            nba_rows = []
            for nr in nba.get("rows", []):
                nr_c = dict(nr)
                vals = dict(nr_c.get("values") or {})
                nkey = nr_c.get("key", "")
                if nkey in ("total_students", "admitted", "interested"):
                    vals[batch_key] = report.interested if nkey == "interested" else report.admitted_final_year
                elif nkey in ("placed", "students_placed"):
                    vals[batch_key] = live_stats["students_placed"]
                elif nkey in ("placement_index", "index"):
                    vals[batch_key] = round(live_stats["students_placed"] / report.admitted_final_year, 2) if report.admitted_final_year else 0
                nr_c["values"] = vals
                nba_rows.append(nr_c)
            nba_copy["rows"] = nba_rows
            extra_meta["nba_comparative"] = nba_copy

    # 5. Update phase_comparison_batches[batch_key] from rebuilt PhaseWiseReport records
    if isinstance(extra_meta.get("phase_comparison_batches"), dict) and batch_key:
        pcb = dict(extra_meta["phase_comparison_batches"])
        if phase_reports_map:
            p1 = phase_reports_map.get("I")
            p2 = phase_reports_map.get("II")
            p3 = phase_reports_map.get("III")
            p1_placed = int(p1.students_placed) if p1 else 0
            p2_placed = int(p2.students_placed) if p2 else 0
            p3_on = int(p3.students_placed) if p3 else 0
            p3_off = int(p3.off_campus_placed) if p3 else 0
            p3_sub = p3_on + p3_off
            intr_val = int(report.interested or 0)
            batch_block: dict[str, Any] = {}
            if p1:
                batch_block["I"] = {
                    "total_admitted": p1.total_admitted,
                    "opted_higher_studies": p1.opted_higher_studies or p1.opt_out,
                    "interested": p1.interested,
                    "eligible": p1.eligible,
                    "companies_visited": p1.companies_visited,
                    "monthly_data": p1.monthly_data,
                    "students_placed": p1_placed,
                    "sub_total": p1_placed,
                    "pct": round((p1_placed / p1.interested) * 100) if p1.interested else 0,
                }
            if p2:
                tot_ab = p1_placed + p2_placed
                batch_block["II"] = {
                    "total_admitted": p2.total_admitted,
                    "opted_higher_studies": p2.opted_higher_studies or report.opt_out,
                    "interested": intr_val,
                    "eligible": int(report.eligible or 0),
                    "companies_visited": p2.companies_visited,
                    "monthly_data": p2.monthly_data,
                    "students_placed": p2_placed,
                    "sub_total": p2_placed,
                    "pct": round((p2_placed / intr_val) * 100) if intr_val else 0,
                    "total_ab": tot_ab,
                }
            if p3:
                grand = p1_placed + p2_placed + p3_sub
                tot_co = (p1.companies_visited if p1 else 0) + (p2.companies_visited if p2 else 0) + p3.companies_visited
                batch_block["III"] = {
                    "total_admitted": p3.total_admitted,
                    "opted_higher_studies": p3.opted_higher_studies or report.opt_out,
                    "interested": intr_val,
                    "eligible": int(report.eligible or 0),
                    "companies_visited": p3.companies_visited,
                    "monthly_data": p3.monthly_data,
                    "students_placed": p3_on,
                    "off_campus_placed": p3_off,
                    "sub_total": p3_sub,
                    "pct": round((p3_sub / intr_val) * 100) if intr_val else 0,
                    "grand_total": grand,
                    "total_companies_visited": tot_co,
                }
            pcb[batch_key] = batch_block
            extra_meta["phase_comparison_batches"] = pcb

    return extra_meta


def _entry_sig(e: PlacementRegisterEntry) -> tuple[str, str, str, float | None, str, str]:
    return (
        (e.tnp_uid or "").strip().upper(),
        (e.student_name or "").strip(),
        (e.employer_name or "").strip(),
        e.salary_lpa,
        e.placement_type,
        e.campus_on_off,
    )


def _clone_register_entries(target_report: PlacementReport, src_entries: list[PlacementRegisterEntry]) -> None:
    target_report.register_entries.all().delete()
    if src_entries:
        PlacementRegisterEntry.objects.bulk_create(
            [
                PlacementRegisterEntry(
                    report=target_report,
                    sr_no=idx,
                    branch=e.branch,
                    division=e.division,
                    tnp_uid=e.tnp_uid,
                    student_name=e.student_name,
                    employer_visit_date=e.employer_visit_date,
                    employer_category=e.employer_category,
                    placement_type=e.placement_type,
                    employer_name=e.employer_name,
                    stipend_offered=e.stipend_offered,
                    salary_lpa=e.salary_lpa,
                    num_offers=e.num_offers,
                    remark=e.remark,
                    dual_offer=e.dual_offer,
                    campus_on_off=e.campus_on_off,
                    date_of_joining=e.date_of_joining,
                )
                for idx, e in enumerate(src_entries, start=1)
            ],
            batch_size=500,
        )


def _sync_sibling_reports(report: PlacementReport) -> None:
    """Propagate live edits between a branch report and its consolidated ALL sibling."""
    entries = list(report.register_entries.all().order_by("sr_no", "id"))
    if report.program != "ALL":
        all_report = PlacementReport.objects.filter(batch=report.batch, program="ALL").first()
        if not all_report:
            return
        all_existing = list(all_report.register_entries.all().order_by("sr_no", "id"))
        kept = [e for e in all_existing if _entry_canonical_branch(e) != report.program]
        combined = kept + entries
        _clone_register_entries(all_report, combined)
        rebuild_report_from_register(
            all_report,
            overwrite_phase1=True,
            _sync_siblings=False,
            _sync_master=True,
            _only_branches={report.program},
        )
        return

    # Consolidated ALL -> sync any branch sibling whose register slice changed
    branch_reports = list(PlacementReport.objects.filter(batch=report.batch).exclude(program="ALL"))
    if not branch_reports:
        return
    by_branch: dict[str, list[PlacementRegisterEntry]] = defaultdict(list)
    for e in entries:
        cb = _entry_canonical_branch(e)
        if cb:
            by_branch[cb].append(e)

    for b_rep in branch_reports:
        target_slice = by_branch.get(b_rep.program, [])
        curr_slice = list(b_rep.register_entries.all().order_by("sr_no", "id"))
        if [_entry_sig(e) for e in curr_slice] == [_entry_sig(e) for e in target_slice]:
            continue
        _clone_register_entries(b_rep, target_slice)
        rebuild_report_from_register(b_rep, overwrite_phase1=True, _sync_siblings=False, _sync_master=True)


@transaction.atomic
def rebuild_report_from_register(
    report: PlacementReport,
    overwrite_phase1: bool = True,
    _sync_siblings: bool = True,
    _sync_master: bool = False,
    _only_branches: set[str] | None = None,
) -> PlacementReport:
    """Recalculate Dual Offers, Phase I/II/III processes, Phase-Wise monthly breakdowns, Company counts & Mastersheet."""
    entries = list(report.register_entries.all().order_by("sr_no", "id"))
    try:
        batch_year = int(str(report.batch).strip()[:4])
    except ValueError:
        batch_year = None

    # 1. Auto-tag dual_offer accurately (active non-rejected offers only; clears dual_offer if duplicate removed)
    active_uid_counts: dict[str, int] = defaultdict(int)
    for entry in entries:
        if not _entry_is_rejected(entry):
            uid_key = (entry.tnp_uid or entry.student_name).strip().upper()
            if uid_key:
                active_uid_counts[uid_key] += 1

    seen_uids: set[str] = set()
    to_update = []
    for idx, entry in enumerate(entries, start=1):
        uid_key = (entry.tnp_uid or entry.student_name).strip().upper()
        is_rej = _entry_is_rejected(entry)
        should_be_dual = False
        if not is_rej and uid_key:
            should_be_dual = uid_key in seen_uids
            seen_uids.add(uid_key)
        changed = False
        if entry.sr_no != idx:
            entry.sr_no = idx
            changed = True
        if entry.dual_offer != should_be_dual:
            entry.dual_offer = should_be_dual
            changed = True
        if changed:
            to_update.append(entry)
    if to_update:
        PlacementRegisterEntry.objects.bulk_update(to_update, ["sr_no", "dual_offer"])

    non_rejected = [e for e in entries if not _entry_is_rejected(e)]
    extra_meta = dict(report.extra_metadata or {})
    phase2_existing = extra_meta.get("phase2_processes") if isinstance(extra_meta.get("phase2_processes"), list) else []
    phase3_existing = extra_meta.get("phase3_processes") if isinstance(extra_meta.get("phase3_processes"), list) else []

    def _collect_proc_keys(plist: list[dict[str, Any]]) -> set[str]:
        keys: set[str] = set()
        for p in plist:
            if not isinstance(p, dict):
                continue
            pname = str(p.get("name_of_employer") or "").strip()
            if not pname:
                continue
            b = normalize_base_company(pname)
            f = _flat_co_key(pname)
            if b:
                keys.add(b)
            if f:
                keys.add(f)
        return keys

    phase1_keys = _collect_proc_keys(report.phase1_processes or [])
    phase2_keys = _collect_proc_keys(phase2_existing)
    phase3_keys = _collect_proc_keys(phase3_existing)

    # Partition entries across Phase I, Phase II, Phase III
    phase_entries: dict[str, list[PlacementRegisterEntry]] = {"I": [], "II": [], "III": []}
    entry_phase_month: dict[int, tuple[str, str]] = {}
    for e in non_rejected:
        ph, mo = _classify_entry_phase(e, batch_year, phase1_keys, phase2_keys, phase3_keys)
        phase_entries[ph].append(e)
        entry_phase_month[id(e)] = (ph, mo)

    branch_list: list[str] | None = None
    if extra_meta.get("is_consolidated") or report.program == "ALL":
        raw_b = list(extra_meta.get("branches") or [])
        for e in non_rejected:
            cb = _entry_canonical_branch(e)
            if cb and cb not in raw_b:
                raw_b.append(cb)
        if raw_b:
            branch_list = raw_b

    # 2. Rebuild Phase-I, Phase-II, Phase-III process tables
    if overwrite_phase1 or not report.phase1_processes:
        rebuilt_p1 = _group_entries_into_phase1_processes(
            phase_entries["I"],
            existing_processes=report.phase1_processes,
            branch_list=branch_list,
            clear_missing=True,
        )
        report.phase1_processes = rebuilt_p1
    else:
        rebuilt_p1 = list(report.phase1_processes or [])

    rebuilt_p2 = (
        _merge_phase_processes_with_offcampus(phase_entries["II"], phase2_existing, branch_list, is_phase3=False)
        if (phase_entries["II"] or phase2_existing)
        else []
    )
    rebuilt_p3 = (
        _merge_phase_processes_with_offcampus(phase_entries["III"], phase3_existing, branch_list, is_phase3=True)
        if (phase_entries["III"] or phase3_existing)
        else []
    )

    if rebuilt_p2:
        extra_meta["phase2_processes"] = rebuilt_p2
    else:
        extra_meta.pop("phase2_processes", None)
    if rebuilt_p3:
        extra_meta["phase3_processes"] = rebuilt_p3
    else:
        extra_meta.pop("phase3_processes", None)

    if extra_meta.get("seed_version"):
        extra_meta["recalculated_from_edits"] = True

    # 3. Rebuild PhaseWiseReport I, II, III monthly figures from active entries & phase processes
    monthly_counts: dict[str, dict[str, dict[str, Any]]] = {
        phase: {m: {"companies": set(), "placed": 0} for m in months}
        for phase, months in PHASE_MONTHS.items()
    }
    off_campus_phase3 = 0
    is_seeded_2025 = extra_meta.get("seed_version") == "2025_v1"
    seen_pw_uids: set[str] = set()

    for e in non_rejected:
        is_off = e.campus_on_off == "OFF" or "off-campus" in (e.placement_type or "").lower()
        phase_key, month_name = entry_phase_month[id(e)]
        uid_key = (e.tnp_uid or e.student_name or str(e.sr_no)).strip().upper()
        count_this_for_placed = True
        if is_seeded_2025 and uid_key:
            if uid_key in seen_pw_uids:
                count_this_for_placed = False
            else:
                seen_pw_uids.add(uid_key)

        if phase_key == "III" and is_off:
            if count_this_for_placed:
                off_campus_phase3 += 1
        elif month_name in monthly_counts[phase_key]:
            if count_this_for_placed:
                monthly_counts[phase_key][month_name]["placed"] += 1
            base_co = normalize_base_company(e.employer_name)
            if base_co:
                monthly_counts[phase_key][month_name]["companies"].add(base_co)

    phases_proc_map = {"I": rebuilt_p1, "II": rebuilt_p2, "III": rebuilt_p3}
    for ph_key, procs_list in phases_proc_map.items():
        default_m = PHASE_MONTHS[ph_key][-1]
        for p in procs_list:
            pname = str(p.get("name_of_employer") or "")
            if not pname or "off campus" in pname.lower():
                continue
            m_raw = str(p.get("notice_month") or "").strip().upper()
            m_abbr = _MONTH_ABBR.get(m_raw, "")
            if m_abbr not in monthly_counts[ph_key]:
                dt_p = parse_flexible_date(p.get("date_of_process"))
                if dt_p:
                    m_abbr = _MONTH_ABBR.get(MONTH_NAMES[dt_p.month - 1], "")
                if m_abbr not in monthly_counts[ph_key]:
                    m_abbr = default_m
            base_co = normalize_base_company(pname)
            if base_co:
                monthly_counts[ph_key][m_abbr]["companies"].add(base_co)

    hs_cnt = int(extra_meta.get("higher_studies_count") or report.opt_out or 0)
    phase_reports_map: dict[str, PhaseWiseReport] = {}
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
            "opt_out": report.opt_out,
            "opted_higher_studies": hs_cnt,
            "interested": report.interested,
            "eligible": report.eligible,
            "companies_visited": total_comp,
            "students_placed": total_placed,
            "monthly_data": serialized_months,
            "off_campus_placed": off_campus_phase3 if phase_key == "III" else 0,
        }
        pr_obj, _ = PhaseWiseReport.objects.update_or_create(report=report, phase=phase_key, defaults=defaults)
        phase_reports_map[phase_key] = pr_obj

    # 4. Sync Sheet 3 CompanyRecord counts + Consolidated sections (02)-(08) + Phase Comparison batches
    all_procs = list(rebuilt_p1) + list(rebuilt_p2) + list(rebuilt_p3)
    _sync_company_records_from_entries(report, non_rejected, all_procs)

    report.extra_metadata = extra_meta
    report.save(update_fields=["phase1_processes", "extra_metadata", "updated_at"])

    extra_meta = _rebuild_consolidated_extra_metadata(
        report,
        extra_meta,
        non_rejected,
        phases_proc_map,
        phase_reports_map,
        only_branches=_only_branches,
    )
    report.extra_metadata = extra_meta
    report.save(update_fields=["extra_metadata", "updated_at"])

    # 5. Keep MasterSheetRow & sibling cohort reports (ALL <-> Branch) synchronized
    if _sync_master:
        _sync_master_rows_from_register(report, entries)
    if _sync_siblings:
        _sync_sibling_reports(report)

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
