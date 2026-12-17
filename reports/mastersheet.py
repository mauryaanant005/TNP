"""Digital Mastersheet hydration, validation, and atomic 4-sheet report synchronization."""

from __future__ import annotations

import datetime as dt
import io
import logging
import re
from collections import defaultdict
from typing import Any

import openpyxl
from django.db import transaction
from django.db.models import Q
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from rest_framework import serializers as drf_serializers

from .calculator import (
    DEFAULT_SIGNATORIES,
    _MONTH_ABBR,
    classify_salary_category,
    compute_report_statistics,
    get_next_report_number,
    normalize_base_company,
    normalize_salary_lpa,
    parse_flexible_date,
    rebuild_report_from_register,
)
from .department_utils import (
    format_branch_display,
    normalize_department_and_division,
)
from .master_parser import (
    _clean_str,
    _parse_bool_flag,
    _parse_campus,
    _parse_placement_type,
    _parse_stipend,
)
from .models import (
    CompanyRecord,
    MasterSheetRow,
    PlacementRegisterEntry,
    PlacementReport,
)


MASTER_EXPORT_COLUMNS = [
    ("sr_no", "Sr. No."),
    ("uid", "T&P (UID)"),
    ("roll_no", "Roll No."),
    ("student_name", "Student Name"),
    ("branch", "Department / Branch"),
    ("division", "Division"),
    ("batch", "Batch"),
    ("academic_year", "Academic Year"),
    ("consent", "Consent"),
    ("opt_out", "Opt Out"),
    ("higher_studies", "Higher Studies"),
    ("is_kt", "Is KT"),
    ("is_blacklisted", "Blacklisted"),
    ("eligible", "Eligible"),
    ("cgpa", "CGPA"),
    ("employer_name", "Employer Name"),
    ("placement_status", "Placement Status"),
    ("placement_type", "Placement Type"),
    ("salary_lpa", "Salary (LPA)"),
    ("employer_category", "Employer Category"),
    ("stipend_offered", "Stipend Offered"),
    ("visit_date", "Visit / Process Date"),
    ("notice_month", "Notice Month"),
    ("appeared", "Appeared"),
    ("num_offers", "No. of Offers"),
    ("dual_offer", "Dual Offer"),
    ("campus_on_off", "Campus (ON/OFF)"),
    ("date_of_joining", "Date of Joining"),
    ("first_visit_year", "First Visit Year"),
    ("mnc_status", "MNC / Indian"),
    ("criteria_yes_no", "Criteria (Yes/No)"),
    ("technical_yes_no", "Technical (Yes/No)"),
    ("remark", "Remark"),
]


def _flat_company_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", str(name or "").lower())


def _company_stem(name: str) -> str:
    """Reduce a company name to a core stem ignoring legal/entity suffixes for deduplication."""
    tokens = re.findall(r"[a-z0-9]+", str(name or "").lower())
    filtered = [
        t
        for t in tokens
        if t not in ("pvt", "ltd", "private", "limited", "llp", "inc", "corp", "services", "solutions", "software")
    ]
    return "".join(filtered) or "".join(tokens)


def _is_company_covered(name: str, covered_flats: set[str], covered_bases: set[str], covered_stems: set[str]) -> bool:
    flat = _flat_company_key(name)
    base = normalize_base_company(name)
    stem = _company_stem(name)
    if flat in covered_flats or (base and base in covered_bases) or (stem and stem in covered_stems):
        return True
    if len(stem) >= 5:
        for cs in covered_stems:
            if len(cs) >= 5 and (cs.startswith(stem) or stem.startswith(cs)):
                return True
    return False


def _canonical_status(raw_status: str, selected_flag: bool | None, employer_name: str, opt_out: bool, eligible: bool, pct_age: str = "") -> tuple[str, bool]:
    s = raw_status.strip().lower()
    if s in ("selected", "placed", "accepted", "joined") or (
        selected_flag is True and s not in ("in process", "not selected", "rejected", "unplaced", "opt out")
    ):
        return "Selected", True
    if employer_name:
        if s in ("not selected", "rejected") or pct_age.strip() == "0.00%":
            return ("Rejected" if s == "rejected" else "Not Selected"), False
        return "In Process", False
    if opt_out:
        return "Opt Out", False
    if not eligible:
        return "Ineligible", False
    return (raw_status.strip() or "Unplaced"), False


def _derive_month_from_date(visit_date: str) -> str:
    parsed = parse_flexible_date(visit_date)
    if parsed:
        return parsed.strftime("%B")
    return ""


def _serialize_row(obj: MasterSheetRow) -> dict[str, Any]:
    return {
        "id": obj.id,
        "sr_no": obj.sr_no,
        "uid": obj.uid,
        "roll_no": obj.roll_no,
        "student_name": obj.student_name,
        "branch": obj.branch,
        "division": obj.division,
        "batch": obj.batch,
        "academic_year": obj.academic_year,
        "consent": obj.consent,
        "opt_out": obj.opt_out,
        "higher_studies": obj.higher_studies,
        "eligible": obj.eligible,
        "is_kt": obj.is_kt,
        "is_blacklisted": obj.is_blacklisted,
        "cgpa": obj.cgpa,
        "employer_name": obj.employer_name,
        "employer_category": obj.employer_category,
        "placement_type": obj.placement_type,
        "placement_status": obj.placement_status,
        "selected": obj.selected,
        "appeared": obj.appeared,
        "salary_lpa": obj.salary_lpa,
        "stipend_offered": obj.stipend_offered,
        "visit_date": obj.visit_date,
        "notice_month": obj.notice_month,
        "num_offers": obj.num_offers,
        "dual_offer": obj.dual_offer,
        "campus_on_off": obj.campus_on_off,
        "date_of_joining": obj.date_of_joining.isoformat() if obj.date_of_joining else None,
        "first_visit_year": obj.first_visit_year,
        "mnc_status": obj.mnc_status,
        "criteria_yes_no": obj.criteria_yes_no,
        "technical_yes_no": obj.technical_yes_no,
        "remark": obj.remark,
    }


def _find_company_meta(employer_name: str, exact_map: dict[str, CompanyRecord], base_map: dict[str, CompanyRecord], flat_map: dict[str, CompanyRecord]) -> CompanyRecord | None:
    if not employer_name:
        return None
    low = employer_name.strip().lower()
    if low in exact_map:
        return exact_map[low]
    flat = _flat_company_key(employer_name)
    if flat in flat_map:
        return flat_map[flat]
    base = normalize_base_company(employer_name)
    if base in base_map:
        return base_map[base]
    return None


def hydrate_master_rows_from_report(report: PlacementReport) -> list[dict[str, Any]]:
    """Return existing MasterSheetRow records, or reconstruct them faithfully from the 4-sheet report."""
    existing = list(report.master_rows.all().order_by("sr_no", "id"))
    if existing:
        return [_serialize_row(r) for r in existing]

    company_records = list(CompanyRecord.objects.filter(report=report).order_by("company_name"))
    exact_co: dict[str, CompanyRecord] = {}
    base_co: dict[str, CompanyRecord] = {}
    flat_co: dict[str, CompanyRecord] = {}
    for co in company_records:
        exact_co[co.company_name.strip().lower()] = co
        flat_co[_flat_company_key(co.company_name)] = co
        b = normalize_base_company(co.company_name)
        if b and b not in base_co:
            base_co[b] = co

    processes = list(report.phase1_processes or [])
    consumed_proc_indices: set[int] = set()

    def _match_process(entry: PlacementRegisterEntry) -> dict[str, Any] | None:
        e_name = (entry.employer_name or "").strip()
        e_base = normalize_base_company(e_name)
        e_cat = entry.employer_category or "CAT-3"
        e_type = entry.placement_type or "Regular"
        e_sal = float(entry.salary_lpa or 0.0)

        for idx, p in enumerate(processes):
            p_name = str(p.get("name_of_employer") or "").strip()
            p_base = normalize_base_company(p_name)
            p_cat = str(p.get("employer_category") or "CAT-3").strip()
            p_type = str(p.get("type_of_placement") or "Regular").strip()
            p_sal = normalize_salary_lpa(p.get("salary_lpa")) or 0.0
            if (
                p_name.lower() == e_name.lower()
                or (_flat_company_key(p_name) == _flat_company_key(e_name))
                or (e_base and p_base == e_base and p_cat == e_cat and abs(p_sal - e_sal) < 0.1)
                or (e_base and p_base == e_base and p_cat == e_cat and p_type == e_type)
            ):
                consumed_proc_indices.add(idx)
                return p
        return None

    rows: list[dict[str, Any]] = []
    covered_company_keys: set[str] = set()
    covered_base_keys: set[str] = set()
    covered_stem_keys: set[str] = set()

    for entry in report.register_entries.all().order_by("sr_no", "id"):
        proc = _match_process(entry)
        co = _find_company_meta(entry.employer_name, exact_co, base_co, flat_co)
        notice_month = str(proc.get("notice_month") or "") if proc else _derive_month_from_date(entry.employer_visit_date)
        appeared = proc.get("appeared") if proc else None

        cname = entry.employer_name.strip()
        covered_company_keys.add(_flat_company_key(cname))
        if normalize_base_company(cname):
            covered_base_keys.add(normalize_base_company(cname))
        if _company_stem(cname):
            covered_stem_keys.add(_company_stem(cname))

        rows.append({
            "id": None,
            "sr_no": len(rows) + 1,
            "uid": entry.tnp_uid,
            "roll_no": "",
            "student_name": entry.student_name,
            "branch": entry.branch or report.program,
            "division": entry.division or "",
            "batch": report.batch,
            "academic_year": "",
            "consent": "Placement",
            "opt_out": False,
            "higher_studies": False,
            "eligible": True,
            "is_kt": False,
            "is_blacklisted": False,
            "cgpa": None,
            "employer_name": cname,
            "employer_category": entry.employer_category or classify_salary_category(entry.salary_lpa),
            "placement_type": entry.placement_type or "Regular",
            "placement_status": "Selected",
            "selected": True,
            "appeared": appeared,
            "salary_lpa": entry.salary_lpa,
            "stipend_offered": entry.stipend_offered or "",
            "visit_date": entry.employer_visit_date or (str(proc.get("date_of_process") or "") if proc else ""),
            "notice_month": notice_month,
            "num_offers": entry.num_offers or 1,
            "dual_offer": bool(entry.dual_offer),
            "campus_on_off": entry.campus_on_off or "ON",
            "date_of_joining": entry.date_of_joining.isoformat() if entry.date_of_joining else None,
            "first_visit_year": co.first_visit_year if co else "",
            "mnc_status": co.mnc_status if co else "",
            "criteria_yes_no": co.criteria_yes_no if co else "",
            "technical_yes_no": co.technical_yes_no if co else "",
            "remark": entry.remark or "",
        })

    # Emit remaining Phase-I processes (e.g. 0-selection In Process / tier rows)
    for idx, proc in enumerate(processes):
        if idx in consumed_proc_indices:
            continue
        pname = _clean_str(proc.get("name_of_employer"))
        if not pname:
            continue
        co = _find_company_meta(pname, exact_co, base_co, flat_co)
        sal = normalize_salary_lpa(proc.get("salary_lpa"))
        pct_raw = str(proc.get("pct_age") or "")
        status, sel_flag = _canonical_status(
            "Not Selected" if pct_raw.strip() == "0.00%" else "In Process",
            False,
            pname,
            False,
            True,
            pct_age=pct_raw,
        )
        covered_company_keys.add(_flat_company_key(pname))
        if normalize_base_company(pname):
            covered_base_keys.add(normalize_base_company(pname))
        if _company_stem(pname):
            covered_stem_keys.add(_company_stem(pname))

        rows.append({
            "id": None,
            "sr_no": len(rows) + 1,
            "uid": "",
            "roll_no": "",
            "student_name": "",
            "branch": report.program,
            "division": "",
            "batch": report.batch,
            "academic_year": "",
            "consent": "Placement",
            "opt_out": False,
            "higher_studies": False,
            "eligible": True,
            "is_kt": False,
            "is_blacklisted": False,
            "cgpa": None,
            "employer_name": pname,
            "employer_category": classify_salary_category(sal, _clean_str(proc.get("employer_category"))),
            "placement_type": _parse_placement_type(proc.get("type_of_placement")),
            "placement_status": status,
            "selected": sel_flag,
            "appeared": int(proc.get("appeared") or 0),
            "salary_lpa": sal,
            "stipend_offered": "",
            "visit_date": _clean_str(proc.get("date_of_process")),
            "notice_month": _clean_str(proc.get("notice_month")),
            "num_offers": 0,
            "dual_offer": False,
            "campus_on_off": _parse_campus("", pname, _parse_placement_type(proc.get("type_of_placement"))),
            "date_of_joining": None,
            "first_visit_year": co.first_visit_year if co else "",
            "mnc_status": co.mnc_status if co else "",
            "criteria_yes_no": co.criteria_yes_no if co else "",
            "technical_yes_no": co.technical_yes_no if co else "",
            "remark": "",
        })

    # Include any remaining active company records not yet covered
    for co in company_records:
        if not co.is_current_batch:
            continue
        if _is_company_covered(co.company_name, covered_company_keys, covered_base_keys, covered_stem_keys):
            continue
        rows.append({
            "id": None,
            "sr_no": len(rows) + 1,
            "uid": "",
            "roll_no": "",
            "student_name": "",
            "branch": report.program,
            "division": "",
            "batch": report.batch,
            "academic_year": "",
            "consent": "Placement",
            "opt_out": False,
            "higher_studies": False,
            "eligible": True,
            "is_kt": False,
            "is_blacklisted": False,
            "cgpa": None,
            "employer_name": co.company_name,
            "employer_category": "CAT-3",
            "placement_type": "Regular",
            "placement_status": "In Process",
            "selected": False,
            "appeared": 0,
            "salary_lpa": None,
            "stipend_offered": "",
            "visit_date": "",
            "notice_month": "",
            "num_offers": 0,
            "dual_offer": False,
            "campus_on_off": "ON",
            "date_of_joining": None,
            "first_visit_year": co.first_visit_year or report.batch,
            "mnc_status": co.mnc_status or "",
            "criteria_yes_no": co.criteria_yes_no or "",
            "technical_yes_no": co.technical_yes_no or "",
            "remark": co.notes or "",
        })

    return rows


def infer_count_mode(report: PlacementReport, rows: list[dict[str, Any]]) -> str:
    """Choose 'auto' when rows represent the full admitted student roster, else 'manual'."""
    extra = report.extra_metadata or {}
    saved_mode = extra.get("master_count_mode")
    if saved_mode in ("auto", "manual"):
        return saved_mode

    unique_students = {
        (str(r.get("uid") or r.get("student_name") or "").strip().upper())
        for r in rows
        if (str(r.get("uid") or "").strip() or str(r.get("student_name") or "").strip())
    }
    admitted = int(report.admitted_final_year or 0)
    if admitted == 0 or len(unique_students) >= admitted:
        return "auto"
    return "manual"


def compute_row_student_counts(rows: list[dict[str, Any]]) -> dict[str, int]:
    """Compute Admission / Consent / Eligibility denominator metrics across student rows."""
    students: dict[str, dict[str, bool]] = {}
    for r in rows:
        uid = _clean_str(r.get("uid"))
        stu_name = _clean_str(r.get("student_name"))
        stu_key = (uid or stu_name).strip().upper()
        if not stu_key:
            continue
        consent = _clean_str(r.get("consent")).lower()
        is_opt_out = (
            bool(r.get("opt_out"))
            or bool(r.get("higher_studies"))
            or any(tok in consent for tok in ("higher", "opt", "entrepreneur", "not interest"))
        )
        is_kt = bool(r.get("is_kt"))
        is_blk = bool(r.get("is_blacklisted"))
        elig_raw = r.get("eligible")
        is_elig = (not is_opt_out) and (not is_kt) and (not is_blk) and (elig_raw is not False)

        existing = students.get(stu_key)
        if existing:
            if is_opt_out:
                existing["opt_out"] = True
                existing["eligible"] = False
            elif not is_elig:
                existing["eligible"] = False
        else:
            students[stu_key] = {"opt_out": is_opt_out, "eligible": is_elig}

    admitted = len(students)
    opt_out = sum(1 for st in students.values() if st["opt_out"])
    interested = max(0, admitted - opt_out)
    eligible = sum(1 for st in students.values() if not st["opt_out"] and st["eligible"])
    not_eligible = max(0, interested - eligible)
    return {
        "admitted_final_year": admitted,
        "opt_out": opt_out,
        "interested": interested,
        "eligible": eligible,
        "not_eligible": not_eligible,
    }


def _safe_int_or_none(val: Any) -> int | None:
    if val is None or val == "" or isinstance(val, bool):
        return None
    try:
        num = int(float(val))
        return max(0, num)
    except (TypeError, ValueError):
        return None


def _safe_float_or_none(val: Any) -> float | None:
    if val is None or val == "" or isinstance(val, bool):
        return None
    try:
        return round(float(val), 2)
    except (TypeError, ValueError):
        return None


@transaction.atomic
def save_mastersheet_and_sync_report(
    *,
    batch: str,
    program: str,
    rows_data: list[dict[str, Any]],
    cohort_counts: dict[str, Any] | None = None,
    count_mode: str = "auto",
) -> tuple[PlacementReport, list[dict[str, Any]]]:
    """Validate & persist Digital Mastersheet rows and rebuild all 4 official placement report sheets."""
    clean_batch = _clean_str(batch)[:50]
    raw_prog = _clean_str(program)
    if not clean_batch or not raw_prog:
        raise drf_serializers.ValidationError({"detail": "Both batch and department/program are required."})

    if raw_prog.upper() == "ALL":
        norm_program = "ALL"
    else:
        norm_program = normalize_department_and_division(raw_prog)[0] or raw_prog
    norm_program = norm_program[:50]

    normalized_rows: list[dict[str, Any]] = []
    validation_errors: list[str] = []
    seen_offer_keys: set[tuple[str, str, str]] = set()
    offer_counts_per_student: dict[str, int] = defaultdict(int)

    for idx, raw in enumerate(rows_data, start=1):
        uid = _clean_str(raw.get("uid"))[:100]
        roll_no = _clean_str(raw.get("roll_no"))[:50]
        student_name = _clean_str(raw.get("student_name"))[:255]
        raw_branch = _clean_str(raw.get("branch"))
        raw_div = _clean_str(raw.get("division"))

        row_dept, row_div = normalize_department_and_division(raw_branch, raw_div)
        if not row_dept and norm_program != "ALL":
            row_dept = norm_program
        display_branch = (format_branch_display(row_dept, row_div) or raw_branch or norm_program)[:50]
        row_div = (row_div or raw_div)[:10]
        row_batch = _clean_str(raw.get("batch"))[:50] or clean_batch
        academic_year = _clean_str(raw.get("academic_year"))[:30]

        consent = _clean_str(raw.get("consent"))[:50] or "Placement"
        c_low = consent.lower()
        higher_studies = bool(raw.get("higher_studies")) or ("higher" in c_low)
        opt_out = (
            bool(raw.get("opt_out"))
            or (_parse_bool_flag(raw.get("opt_out")) is True)
            or higher_studies
            or any(tok in c_low for tok in ("higher", "opt", "entrepreneur", "not interest"))
        )
        is_kt = bool(raw.get("is_kt")) or (_parse_bool_flag(raw.get("is_kt")) is True)
        is_blacklisted = bool(raw.get("is_blacklisted")) or (_parse_bool_flag(raw.get("is_blacklisted")) is True)
        elig_flag = _parse_bool_flag(raw.get("eligible")) if isinstance(raw.get("eligible"), str) else raw.get("eligible")
        eligible = False if (opt_out or is_kt or is_blacklisted) else (elig_flag is not False)
        cgpa = _safe_float_or_none(raw.get("cgpa"))

        employer_name = _clean_str(raw.get("employer_name"))[:255]
        salary_lpa = normalize_salary_lpa(raw.get("salary_lpa"))
        stipend_offered = _parse_stipend(raw.get("stipend_offered"))[:50]
        raw_type = _clean_str(raw.get("placement_type"))
        placement_type = _parse_placement_type(raw_type) if (employer_name or raw_type) else ""
        raw_cat = _clean_str(raw.get("employer_category"))
        employer_category = (
            classify_salary_category(salary_lpa, raw_cat)
            if (employer_name or salary_lpa is not None or raw_cat)
            else ""
        )

        visit_date = _clean_str(raw.get("visit_date"))[:100]
        notice_month = _clean_str(raw.get("notice_month"))[:30]
        if not notice_month and visit_date and visit_date not in ("—", "-"):
            notice_month = _derive_month_from_date(visit_date)[:30]

        appeared = _safe_int_or_none(raw.get("appeared"))
        num_offers = _safe_int_or_none(raw.get("num_offers"))
        campus_on_off = _parse_campus(raw.get("campus_on_off"), employer_name, placement_type or "Regular")[:10]
        date_of_joining = parse_flexible_date(raw.get("date_of_joining"))

        first_visit_year = _clean_str(raw.get("first_visit_year"))[:10]
        mnc_status = _clean_str(raw.get("mnc_status"))[:50]
        if mnc_status not in ("MNCs", "Indian Company", ""):
            mnc_status = "MNCs" if "mnc" in mnc_status.lower() else ("Indian Company" if "indian" in mnc_status.lower() else "")
        criteria_yes_no = _clean_str(raw.get("criteria_yes_no"))[:10]
        technical_yes_no = _clean_str(raw.get("technical_yes_no"))[:10]
        remark = _clean_str(raw.get("remark"))

        placement_status, is_selected = _canonical_status(
            _clean_str(raw.get("placement_status")),
            raw.get("selected") if isinstance(raw.get("selected"), bool) else _parse_bool_flag(raw.get("selected")),
            employer_name,
            opt_out,
            eligible,
        )

        # Skip completely blank placeholder rows
        if not (uid or roll_no or student_name or employer_name):
            continue

        # Mistake-prevention validations
        if is_selected:
            if not employer_name:
                validation_errors.append(f"Row #{idx}: Selected student row must specify an Employer Name.")
            if not (student_name or uid):
                validation_errors.append(f"Row #{idx}: Selected row for '{employer_name}' must specify Student Name or UID.")
            if opt_out:
                validation_errors.append(f"Row #{idx} ({student_name or uid}): Marked both Opt Out and Selected.")
            stu_key = (uid or student_name).strip().upper()
            offer_key = (stu_key, employer_name.lower(), (placement_type or "Regular").lower())
            if uid and offer_key in seen_offer_keys:
                validation_errors.append(
                    f"Row #{idx} ({uid}): Duplicate Selected offer at '{employer_name}' ({placement_type or 'Regular'})."
                )
            seen_offer_keys.add(offer_key)
            offer_counts_per_student[stu_key] += 1

        if cgpa is not None and (cgpa < 0 or cgpa > 10):
            validation_errors.append(f"Row #{idx}: CGPA ({cgpa}) must be between 0 and 10.")

        normalized_rows.append({
            "sr_no": len(normalized_rows) + 1,
            "uid": uid,
            "roll_no": roll_no,
            "student_name": student_name,
            "branch": display_branch,
            "division": row_div,
            "batch": row_batch,
            "academic_year": academic_year,
            "consent": consent,
            "opt_out": opt_out,
            "higher_studies": higher_studies,
            "eligible": eligible,
            "is_kt": is_kt,
            "is_blacklisted": is_blacklisted,
            "cgpa": cgpa,
            "employer_name": employer_name,
            "employer_category": employer_category,
            "placement_type": placement_type,
            "placement_status": placement_status,
            "selected": is_selected if employer_name else None,
            "appeared": appeared,
            "salary_lpa": salary_lpa,
            "stipend_offered": stipend_offered,
            "visit_date": visit_date,
            "notice_month": notice_month,
            "num_offers": num_offers if num_offers is not None else (1 if is_selected else 0),
            "dual_offer": False,
            "campus_on_off": campus_on_off,
            "date_of_joining": date_of_joining,
            "first_visit_year": first_visit_year,
            "mnc_status": mnc_status,
            "criteria_yes_no": criteria_yes_no,
            "technical_yes_no": technical_yes_no,
            "remark": remark,
            "_is_selected": is_selected,
        })

    if validation_errors:
        raise drf_serializers.ValidationError({"validation_errors": validation_errors[:20]})

    # Auto-tag dual_offer on repeat Selected offers for the same UID/student
    seen_placed_students: set[str] = set()
    for row in normalized_rows:
        if row["_is_selected"]:
            stu_key = (row["uid"] or row["student_name"]).strip().upper()
            is_dup = stu_key in seen_placed_students if stu_key else False
            seen_placed_students.add(stu_key)
            row["dual_offer"] = is_dup

    # Compute cohort denominator counts
    row_counts = compute_row_student_counts(normalized_rows)
    resolved_mode = "manual" if count_mode == "manual" else "auto"

    if resolved_mode == "manual" and isinstance(cohort_counts, dict):
        admitted = max(0, _safe_int_or_none(cohort_counts.get("admitted_final_year")) or 0)
        opt_out_cnt = min(admitted, max(0, _safe_int_or_none(cohort_counts.get("opt_out")) or 0))
        interested = max(0, admitted - opt_out_cnt)
        raw_elig = _safe_int_or_none(cohort_counts.get("eligible"))
        eligible = min(interested, max(0, raw_elig if raw_elig is not None else interested))
        not_eligible = max(0, interested - eligible)
    else:
        admitted = row_counts["admitted_final_year"]
        opt_out_cnt = row_counts["opt_out"]
        interested = row_counts["interested"]
        eligible = row_counts["eligible"]
        not_eligible = row_counts["not_eligible"]

    existing_report = PlacementReport.objects.filter(batch=clean_batch, program=norm_program).first()
    if existing_report is None:
        existing_report = PlacementReport.objects.filter(batch=clean_batch, program__iexact=norm_program).first()

    if existing_report:
        extra = dict(existing_report.extra_metadata or {})
        extra["master_count_mode"] = resolved_mode
        existing_report.admitted_final_year = admitted
        existing_report.opt_out = opt_out_cnt
        existing_report.interested = interested
        existing_report.eligible = eligible
        existing_report.not_eligible = not_eligible
        existing_report.extra_metadata = extra
        existing_report.is_draft = False
        if not existing_report.report_date:
            existing_report.report_date = dt.date.today()
        report = existing_report
    else:
        report = PlacementReport.objects.create(
            batch=clean_batch,
            program=norm_program,
            ref_no="TCET/TNP/FRM/IP-06/09",
            report_no=get_next_report_number(clean_batch, norm_program),
            revision="B",
            report_date=dt.date.today(),
            admitted_final_year=admitted,
            opt_out=opt_out_cnt,
            interested=interested,
            eligible=eligible,
            not_eligible=not_eligible,
            signatories=DEFAULT_SIGNATORIES,
            copy_to=["Principal", "Vice Principal", "All Deans", "All HODs"],
            extra_metadata={"master_count_mode": resolved_mode},
            is_draft=False,
        )

    # 1. Persist MasterSheetRow rows
    MasterSheetRow.objects.filter(report=report).delete()
    master_instances = [
        MasterSheetRow(
            report=report,
            **{k: v for k, v in r.items() if k != "_is_selected"},
        )
        for r in normalized_rows
    ]
    if master_instances:
        MasterSheetRow.objects.bulk_create(master_instances, batch_size=500)

    # 2. Rebuild PlacementRegisterEntry from Selected rows
    PlacementRegisterEntry.objects.filter(report=report).delete()
    placed_rows = [r for r in normalized_rows if r["_is_selected"]]
    reg_instances = []
    for r_idx, r in enumerate(placed_rows, start=1):
        reg_instances.append(
            PlacementRegisterEntry(
                report=report,
                sr_no=r_idx,
                branch=r["branch"] or norm_program,
                division=r["division"],
                tnp_uid=r["uid"] or f"{clean_batch[-2:]}-{norm_program}-{r_idx:03d}",
                student_name=r["student_name"] or r["uid"],
                employer_visit_date=r["visit_date"],
                employer_category=r["employer_category"] or "CAT-3",
                placement_type=r["placement_type"] or "Regular",
                employer_name=r["employer_name"],
                stipend_offered=r["stipend_offered"],
                salary_lpa=r["salary_lpa"],
                num_offers=r["num_offers"] or 1,
                remark=r["remark"],
                dual_offer=r["dual_offer"],
                campus_on_off="OFF" if r["campus_on_off"] == "OFF" else "ON",
                date_of_joining=r["date_of_joining"],
            )
        )
    if reg_instances:
        PlacementRegisterEntry.objects.bulk_create(reg_instances, batch_size=500)

    # 3. Rebuild Phase-I Processes from all employer rows (preserving tier grouping & appeared counts)
    drive_buckets: dict[tuple[str, str, str, float], dict[str, Any]] = {}
    drive_order: list[tuple[str, str, str, float]] = []
    base_sr_map: dict[str, int] = {}
    next_sr = 1

    for r in normalized_rows:
        emp = r["employer_name"]
        if not emp:
            continue
        p_type = r["placement_type"] or "Regular"
        e_cat = r["employer_category"] or "CAT-3"
        sal = round(float(r["salary_lpa"]), 2) if r["salary_lpa"] else 0.0
        key = (emp.lower(), e_cat, p_type, sal)

        if key not in drive_buckets:
            base = normalize_base_company(emp)
            if base and base in base_sr_map:
                sr_no = base_sr_map[base]
            else:
                sr_no = next_sr
                next_sr += 1
                if base:
                    base_sr_map[base] = sr_no
            drive_order.append(key)
            drive_buckets[key] = {
                "sr_no": sr_no,
                "notice_month": r["notice_month"],
                "date_of_process": r["visit_date"] or "—",
                "name_of_employer": emp,
                "employer_category": e_cat,
                "type_of_placement": p_type,
                "salary_lpa": f"{sal:.2f}" if sal > 0 else "0.00",
                "selected": 0,
                "appeared": int(r["appeared"] or 0),
                "has_not_selected_status": False,
            }

        bucket = drive_buckets[key]
        if r["_is_selected"]:
            bucket["selected"] += 1
        if r["appeared"] and int(r["appeared"]) > bucket["appeared"]:
            bucket["appeared"] = int(r["appeared"])
        if not bucket["notice_month"] and r["notice_month"]:
            bucket["notice_month"] = r["notice_month"]
        if bucket["date_of_process"] in ("", "—") and r["visit_date"]:
            bucket["date_of_process"] = r["visit_date"]
        if r["placement_status"] in ("Not Selected", "Rejected"):
            bucket["has_not_selected_status"] = True

    phase1_processes: list[dict[str, Any]] = []
    for key in drive_order:
        bkt = drive_buckets[key]
        sel = bkt["selected"]
        app = max(bkt["appeared"], sel)
        if sel > 0 and app > 0:
            pct_age = f"{(sel / app) * 100:.2f}%"
        elif bkt["has_not_selected_status"] and app > 0:
            pct_age = "0.00%"
        else:
            pct_age = "In Process"

        phase1_processes.append({
            "sr_no": bkt["sr_no"],
            "notice_month": bkt["notice_month"],
            "date_of_process": bkt["date_of_process"],
            "name_of_employer": bkt["name_of_employer"],
            "employer_category": bkt["employer_category"],
            "type_of_placement": bkt["type_of_placement"],
            "salary_lpa": bkt["salary_lpa"],
            "selected": sel,
            "appeared": app,
            "pct_age": pct_age,
        })

    report.phase1_processes = phase1_processes
    report.save()

    # 4. Rebuild PhaseWiseReport I/II/III monthly & denominator figures, Phase II/III drives, & sibling reports
    rebuild_report_from_register(report, overwrite_phase1=True, _sync_siblings=True, _sync_master=False)

    # 5. Sync CompanyRecord entries scoped to this report (preserving historical batch_data)
    existing_companies = list(CompanyRecord.objects.filter(report=report))
    existing_exact: dict[str, CompanyRecord] = {c.company_name.strip().lower(): c for c in existing_companies}
    existing_flat: dict[str, CompanyRecord] = {_flat_company_key(c.company_name): c for c in existing_companies}
    existing_base: dict[str, CompanyRecord] = {}
    for c in existing_companies:
        bc = normalize_base_company(c.company_name)
        if bc and bc not in existing_base:
            existing_base[bc] = c

    co_groups: dict[str, dict[str, Any]] = {}
    for r in normalized_rows:
        emp = r["employer_name"]
        if not emp:
            continue
        matched = _find_company_meta(emp, existing_exact, existing_base, existing_flat)
        canonical_name = matched.company_name if matched else emp
        grp_key = canonical_name.strip().lower()
        if grp_key not in co_groups:
            co_groups[grp_key] = {
                "company_name": canonical_name,
                "matched": matched,
                "placed_count": 0,
                "first_visit_year": "",
                "mnc_status": "",
                "criteria_yes_no": "",
                "technical_yes_no": "",
            }
        grp = co_groups[grp_key]
        if r["_is_selected"]:
            grp["placed_count"] += 1
        if not grp["first_visit_year"] and r["first_visit_year"]:
            grp["first_visit_year"] = r["first_visit_year"]
        if not grp["mnc_status"] and r["mnc_status"]:
            grp["mnc_status"] = r["mnc_status"]
        if not grp["criteria_yes_no"] and r["criteria_yes_no"]:
            grp["criteria_yes_no"] = r["criteria_yes_no"]
        if not grp["technical_yes_no"] and r["technical_yes_no"]:
            grp["technical_yes_no"] = r["technical_yes_no"]

    keep_ids: set[int] = set()
    to_create: list[CompanyRecord] = []
    for grp in co_groups.values():
        matched: CompanyRecord | None = grp["matched"]
        placed_cnt = grp["placed_count"]
        batch_val = str(placed_cnt) if placed_cnt > 0 else "In Process"

        if matched:
            bdata = dict(matched.batch_data or {})
            bdata[clean_batch] = batch_val
            matched.batch_data = bdata
            if grp["first_visit_year"]:
                matched.first_visit_year = grp["first_visit_year"]
            if grp["mnc_status"]:
                matched.mnc_status = grp["mnc_status"]
            if grp["criteria_yes_no"]:
                matched.criteria_yes_no = grp["criteria_yes_no"]
            if grp["technical_yes_no"]:
                matched.technical_yes_no = grp["technical_yes_no"]
            matched.is_current_batch = True
            matched.save()
            keep_ids.add(matched.id)
        else:
            to_create.append(
                CompanyRecord(
                    report=report,
                    company_name=grp["company_name"][:255],
                    first_visit_year=(grp["first_visit_year"] or clean_batch)[:10],
                    mnc_status=grp["mnc_status"][:50],
                    criteria_yes_no=grp["criteria_yes_no"][:5],
                    technical_yes_no=grp["technical_yes_no"][:5],
                    batch_data={clean_batch: batch_val},
                    is_current_batch=True,
                )
            )

    if keep_ids:
        CompanyRecord.objects.filter(report=report).exclude(id__in=keep_ids).delete()
    else:
        CompanyRecord.objects.filter(report=report).delete()
    if to_create:
        CompanyRecord.objects.bulk_create(to_create, batch_size=250)

    report.refresh_from_db()
    saved_rows = [_serialize_row(m) for m in report.master_rows.all().order_by("sr_no", "id")]
    return report, saved_rows


def export_mastersheet_xlsx(batch: str, program: str, rows: list[dict[str, Any]]) -> io.BytesIO:
    """Export Digital Mastersheet rows into a re-uploadable Master DB Excel (.xlsx) workbook."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = f"{program or 'Master'}_{batch or ''}"[:31] or "MasterSheet"
    ws.freeze_panes = "E2"

    header_fill = PatternFill(start_color="153F74", end_color="153F74", fill_type="solid")
    header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")

    for col_idx, (_key, label) in enumerate(MASTER_EXPORT_COLUMNS, start=1):
        cell = ws.cell(1, col_idx, label)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)

    for r_idx, row in enumerate(rows, start=2):
        for c_idx, (key, _label) in enumerate(MASTER_EXPORT_COLUMNS, start=1):
            val = row.get(key)
            if isinstance(val, bool):
                val = "Yes" if val else "No"
            elif val is None:
                val = ""
            ws.cell(r_idx, c_idx, val)

    for c_idx, (key, label) in enumerate(MASTER_EXPORT_COLUMNS, start=1):
        width = max(len(label) + 4, 14)
        if key in ("student_name", "employer_name", "remark"):
            width = 28
        elif key in ("uid", "visit_date"):
            width = 20
        ws.column_dimensions[get_column_letter(c_idx)].width = width

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


logger = logging.getLogger(__name__)


def sync_student_offers_to_reports(student) -> None:
    """Sync a student's live StudentOffer placements into any existing cohort PlacementReports."""
    from student.models import StudentOffer

    if not student or not student.batch:
        return

    stu_dept, stu_div = normalize_department_and_division(student.department, student.division)
    program_q = Q(program__iexact="ALL")
    if stu_dept:
        program_q |= Q(program__iexact=stu_dept)

    reports = list(
        PlacementReport.objects.filter(batch=str(student.batch).strip()).filter(program_q)
    )
    if not reports:
        return

    active_offers = list(
        StudentOffer.objects.filter(
            student=student,
            status__in=("offered", "accepted", "joined"),
        )
        .select_related("company")
        .order_by("offer_date", "id")
    )

    uid_norm = (student.uid or "").strip().lower()
    display_branch = format_branch_display(stu_dept, stu_div) or student.department or ""
    full_name = student.user.full_name if student.user else ""

    for report in reports:
        try:
            existing_rows = hydrate_master_rows_from_report(report)
            other_rows = [
                r
                for r in existing_rows
                if (str(r.get("uid") or "").strip().lower() != uid_norm)
            ]
            student_prev_rows = [
                r
                for r in existing_rows
                if (str(r.get("uid") or "").strip().lower() == uid_norm)
            ]
            template = dict(student_prev_rows[0]) if student_prev_rows else {}

            if not student_prev_rows and not active_offers:
                continue

            replacement_rows: list[dict[str, Any]] = []
            if active_offers:
                seen_keys: set[tuple[str, str]] = set()
                for off in active_offers:
                    emp_name = (off.company.name if off.company else "").strip()
                    if not emp_name:
                        continue
                    if off.is_aedp_pli or off.offer_type == "AEDP_PLI":
                        p_type = "PLI"
                    elif off.is_aedp_ojt or off.offer_type == "AEDP_OJT":
                        p_type = "OJT"
                    else:
                        p_type = "Regular"
                    key = (emp_name.lower(), p_type)
                    if key in seen_keys:
                        continue
                    seen_keys.add(key)

                    sal_val = float(off.salary or 0) if off.salary is not None else None
                    row_dict = {
                        **template,
                        "uid": student.uid,
                        "roll_no": template.get("roll_no") or "",
                        "student_name": full_name or template.get("student_name") or student.uid,
                        "branch": display_branch or template.get("branch") or "",
                        "division": stu_div or template.get("division") or "",
                        "batch": str(student.batch),
                        "academic_year": student.academic_year or template.get("academic_year") or "",
                        "consent": student.consent or template.get("consent") or "Placement",
                        "is_kt": bool(student.is_kt),
                        "is_blacklisted": bool(student.is_blacklisted),
                        "cgpa": student.cgpa,
                        "employer_name": emp_name,
                        "employer_category": classify_salary_category(sal_val),
                        "placement_type": p_type,
                        "placement_status": "Selected",
                        "selected": True,
                        "salary_lpa": sal_val,
                        "date_of_joining": (
                            off.offer_date.isoformat()
                            if (off.status == "joined" and off.offer_date)
                            else None
                        ),
                    }
                    replacement_rows.append(row_dict)
            else:
                replacement_rows.append(
                    {
                        **template,
                        "uid": student.uid,
                        "student_name": full_name or template.get("student_name") or student.uid,
                        "branch": display_branch or template.get("branch") or "",
                        "division": stu_div or template.get("division") or "",
                        "batch": str(student.batch),
                        "employer_name": "",
                        "employer_category": "",
                        "placement_type": "",
                        "placement_status": "",
                        "selected": False,
                        "salary_lpa": None,
                        "date_of_joining": None,
                    }
                )

            extra = report.extra_metadata or {}
            count_mode = "manual" if extra.get("master_count_mode") == "manual" else "auto"
            cohort_counts = {
                "admitted_final_year": report.admitted_final_year,
                "opt_out": report.opt_out,
                "eligible": report.eligible,
            }
            save_mastersheet_and_sync_report(
                batch=report.batch,
                program=report.program,
                rows_data=other_rows + replacement_rows,
                cohort_counts=cohort_counts,
                count_mode=count_mode,
            )
        except Exception:
            logger.exception(
                "Failed to sync StudentOffer updates for %s into report %s",
                student.uid,
                report.id,
            )
