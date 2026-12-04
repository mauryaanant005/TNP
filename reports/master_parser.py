"""Streaming Master Database parser & report calculation generator (supports CSV/TSV/XLS/XLSX up to 500 MB)."""

from __future__ import annotations

import csv
import datetime as dt
import io
import logging
import re
import shutil
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Any, Callable

import openpyxl
import xlrd
from django.db import transaction
from django.utils import timezone

from .calculator import (
    _MONTH_ABBR,
    DEFAULT_SIGNATORIES,
    PHASE_MONTHS,
    classify_salary_category,
    compute_report_statistics,
    count_unique_companies_phase1,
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
from .models import (
    CompanyRecord,
    MasterReportUploadJob,
    MasterSheetRow,
    PhaseWiseReport,
    PlacementRegisterEntry,
    PlacementReport,
)

logger = logging.getLogger(__name__)

MAX_MASTER_UPLOAD_BYTES = 500 * 1024 * 1024  # 500 MB
UID_BATCH_RE = re.compile(r"^\d{2}-[A-Za-z&\-\s]+\d+-(\d{2})$")

# Normalized header synonyms -> canonical internal key
HEADER_SYNONYMS = {
    "uid": "uid",
    "tpuid": "uid",
    "tnpuid": "uid",
    "studentuid": "uid",
    "studentid": "uid",
    "prn": "uid",
    "rollno": "roll_no",
    "rollnumber": "roll_no",
    "studentname": "student_name",
    "nameofstudent": "student_name",
    "nameofcandidate": "student_name",
    "candidatename": "student_name",
    "fullname": "student_name",
    "name": "student_name",
    "branch": "branch",
    "branchdiv": "branch",
    "department": "branch",
    "departmentbranch": "branch",
    "dept": "branch",
    "program": "branch",
    "course": "branch",
    "division": "division",
    "div": "division",
    "batch": "batch",
    "passingyear": "batch",
    "academicyear": "academic_year",
    "consent": "consent",
    "optout": "opt_out",
    "higherstudies": "higher_studies",
    "eligible": "eligible",
    "iseligible": "eligible",
    "eligibilitystatus": "eligible",
    "kt": "is_kt",
    "isk": "is_kt",
    "iskt": "is_kt",
    "activekt": "is_kt",
    "livekt": "is_kt",
    "blacklisted": "is_blacklisted",
    "isblacklisted": "is_blacklisted",
    "cgpa": "cgpa",
    "employername": "employer_name",
    "nameofemployer": "employer_name",
    "companyname": "employer_name",
    "nameofthecompany": "employer_name",
    "company": "employer_name",
    "employercategory": "employer_category",
    "employercategorycat1cat2cat3": "employer_category",
    "category": "employer_category",
    "placementtype": "placement_type",
    "typeofplacement": "placement_type",
    "placementtypes": "placement_type",
    "salary": "salary_lpa",
    "salaryoffered": "salary_lpa",
    "salarylpa": "salary_lpa",
    "salaryofferedforplacementinrlpa": "salary_lpa",
    "ctc": "salary_lpa",
    "package": "salary_lpa",
    "stipend": "stipend_offered",
    "stipendoffered": "stipend_offered",
    "stipendofferedduringpli": "stipend_offered",
    "stipendpm": "stipend_offered",
    "employervisitandresultannouncementdate": "visit_date",
    "dateofprocess": "visit_date",
    "dateofvisit": "visit_date",
    "visitdate": "visit_date",
    "visitprocessdate": "visit_date",
    "offerdate": "visit_date",
    "monthofnoticeprepared": "notice_month",
    "noticemonth": "notice_month",
    "selected": "selected",
    "placementstatus": "placement_status",
    "status": "placement_status",
    "appeared": "appeared",
    "appearedregister": "appeared",
    "noofoffers": "num_offers",
    "numberofoffers": "num_offers",
    "offers": "num_offers",
    "remark": "remark",
    "remarks": "remark",
    "dualoffer": "dual_offer",
    "campus": "campus_on_off",
    "campusonoff": "campus_on_off",
    "onoff": "campus_on_off",
    "onoffcampus": "campus_on_off",
    "dateofjoining": "date_of_joining",
    "companyvisitfirsttime": "first_visit_year",
    "firstvisityear": "first_visit_year",
    "mnc": "mnc_status",
    "mncstatus": "mnc_status",
    "mncindian": "mnc_status",
    "criteriayesno": "criteria_yes_no",
    "criteria": "criteria_yes_no",
    "technicalyesno": "technical_yes_no",
    "technical": "technical_yes_no",
}


def _norm_key(raw: Any) -> str:
    return re.sub(r"[^a-z0-9]", "", str(raw or "").lower())


def _map_row_headers(raw_headers: list[Any]) -> list[str]:
    mapped = []
    for idx, h in enumerate(raw_headers):
        nk = _norm_key(h)
        mapped.append(HEADER_SYNONYMS.get(nk, str(h or f"col_{idx}").strip()))
    return mapped


def _looks_like_data_header(cells: list[Any]) -> bool:
    mapped = set(_map_row_headers(cells))
    has_student = bool({"uid", "student_name", "branch"} & mapped)
    has_company = bool({"employer_name", "salary_lpa"} & mapped)
    non_empty = sum(1 for c in cells if c is not None and str(c).strip() != "")
    return non_empty >= 3 and (
        ("uid" in mapped)
        or ("student_name" in mapped and ("branch" in mapped or "employer_name" in mapped))
        or (has_company and ("employer_name" in mapped or "placement_type" in mapped))
        or (has_student and len(mapped & set(HEADER_SYNONYMS.values())) >= 3)
    )


def _clean_str(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, float) and val.is_integer():
        return str(int(val))
    s = re.sub(r"\s+", " ", str(val)).strip()
    return "" if s.lower() in ("nan", "nat", "none") else s


def _extract_batch(row_dict: dict[str, Any], default_batch: str) -> str:
    raw_batch = _clean_str(row_dict.get("batch"))
    if raw_batch:
        m = re.search(r"(20\d{2})", raw_batch)
        if m:
            return m.group(1)
        if raw_batch.isdigit() and len(raw_batch) == 2:
            return f"20{raw_batch}"
    uid = _clean_str(row_dict.get("uid"))
    m_uid = UID_BATCH_RE.match(uid)
    if m_uid:
        return f"20{m_uid.group(1)}"
    return default_batch


def _parse_bool_flag(val: Any) -> bool | None:
    s = _clean_str(val).lower()
    if not s:
        return None
    if s in ("yes", "y", "true", "1", "selected", "placed", "pass"):
        return True
    if s in ("no", "n", "false", "0", "not selected", "unplaced", "rejected", "absent"):
        return False
    return None


def _parse_placement_type(raw: Any) -> str:
    s = _clean_str(raw).lower()
    if not s:
        return "Regular"
    if "hack" in s:
        return "HackwithInfy"
    if "off" in s:
        return "Off-Campus"
    if "pli" in s:
        return "PLI"
    if "ojt" in s:
        return "OJT"
    if "aedp" in s:
        return "AEDP"
    return "Regular"


def _parse_campus(raw_campus: Any, employer_name: str, placement_type: str) -> str:
    s = _clean_str(raw_campus).upper()
    if s.startswith("OFF"):
        return "OFF"
    if s.startswith("ON"):
        return "ON"
    if placement_type == "Off-Campus" or employer_name.lower().startswith("off"):
        return "OFF"
    return "ON"


def _parse_stipend(raw: Any) -> str:
    s = _clean_str(raw)
    if not s or s in ("—", "-", "NA", "N/A"):
        return ""
    m = re.search(r"\d+(?:\.\d+)?", s.replace(",", ""))
    if m:
        val = float(m.group())
        return str(int(val)) if val.is_integer() else f"{val:.0f}"
    return s[:50]


def validate_master_file_magic(file_path: Path) -> str:
    """Verify file extension & magic header before streaming."""
    ext = file_path.suffix.lower()
    if ext not in (".xlsx", ".xlsm", ".xls", ".csv", ".tsv"):
        raise ValueError(f"Unsupported file format '{ext}'. Upload .xlsx, .xlsm, .xls, .csv, or .tsv.")

    with open(file_path, "rb") as f:
        head = f.read(16)

    if ext in (".xlsx", ".xlsm"):
        if not head.startswith(b"PK\x03\x04"):
            raise ValueError("Invalid XLSX/XLSM archive signature.")
        try:
            with zipfile.ZipFile(file_path, "r") as zf:
                total_uncompressed = sum(info.file_size for info in zf.infolist())
                comp_size = max(file_path.stat().st_size, 1)
                if total_uncompressed > 2 * 1024 * 1024 * 1024 and (total_uncompressed / comp_size) > 100:
                    raise ValueError("Suspicious zip compression ratio detected in workbook.")
        except zipfile.BadZipFile:
            raise ValueError("Corrupted or unreadable XLSX file.")
        return "xlsx"

    if ext == ".xls":
        if not head.startswith(b"\xd0\xcf\x11\xe0"):
            raise ValueError("Invalid XLS workbook signature.")
        return "xls"

    return "csv"


class _CohortAccumulator:
    """In-memory accumulator per (batch, department) keeping memory bounded."""

    def __init__(self, batch: str, department: str):
        self.batch = batch
        self.department = department
        # student_key -> {"opt_out": bool, "eligible": bool, "has_student_info": bool}
        self.students: dict[str, dict[str, bool]] = {}
        self.register_rows: list[dict[str, Any]] = []
        self.master_rows: list[dict[str, Any]] = []
        self.seen_offer_keys: set[tuple[str, str, str]] = set()
        self.company_meta: dict[str, dict[str, Any]] = {}
        self.phase1_explicit_processes: list[dict[str, Any]] = []
        self.explicit_counts: dict[str, int] = {}
        self.explicit_phase_wise: dict[str, dict[str, Any]] = {}

    def record_student(self, key: str, consent_raw: str, opt_out_raw: Any, higher_raw: Any, eligible_raw: Any, kt_raw: Any, blk_raw: Any):
        consent_lower = consent_raw.lower()
        is_opt_out = (
            ("higher" in consent_lower or "opt" in consent_lower or "entrepreneur" in consent_lower or "not interest" in consent_lower)
            or (_parse_bool_flag(opt_out_raw) is True)
            or (_parse_bool_flag(higher_raw) is True)
        )
        elig_flag = _parse_bool_flag(eligible_raw)
        is_kt = _parse_bool_flag(kt_raw) is True
        is_blk = _parse_bool_flag(blk_raw) is True
        elig_str = _clean_str(eligible_raw).lower()
        not_elig_by_text = "not" in elig_str or "inelig" in elig_str

        is_eligible = not is_opt_out and not is_kt and not is_blk and not not_elig_by_text and (elig_flag is not False)

        existing = self.students.get(key)
        if existing:
            if is_opt_out:
                existing["opt_out"] = True
                existing["eligible"] = False
            elif not is_eligible:
                existing["eligible"] = False
        else:
            self.students[key] = {
                "opt_out": is_opt_out,
                "eligible": is_eligible,
            }


def _stream_csv_rows(file_path: Path, process_row: Callable[[dict[str, Any], int], None]):
    delimiter = "\t" if file_path.suffix.lower() == ".tsv" else ","
    encodings = ("utf-8-sig", "utf-8", "latin-1", "cp1252")
    detected_enc = "utf-8-sig"
    with open(file_path, "rb") as fb:
        sample = fb.read(65536)
    for enc in encodings:
        try:
            sample.decode(enc)
            detected_enc = enc
            break
        except UnicodeDecodeError:
            continue

    with open(file_path, "r", encoding=detected_enc, errors="replace", newline="") as f:
        reader = csv.reader(f, delimiter=delimiter)
        headers = None
        for row_num, raw_cells in enumerate(reader, start=1):
            if headers is None:
                if row_num <= 20 and _looks_like_data_header(raw_cells):
                    headers = _map_row_headers(raw_cells)
                elif row_num == 1 and sum(1 for c in raw_cells if str(c).strip()) >= 2:
                    # Fallback if headers have unconventional names on row 1
                    candidate = _map_row_headers(raw_cells)
                    if any(k in HEADER_SYNONYMS.values() for k in candidate):
                        headers = candidate
                continue

            if not any(c.strip() for c in raw_cells if c):
                continue
            row_dict = {headers[i]: raw_cells[i] if i < len(raw_cells) else None for i in range(len(headers))}
            process_row(row_dict, row_num)


def _ingest_tcet_4sheet_workbook(
    wb: openpyxl.Workbook,
    default_batch: str,
    target_program: str,
    accumulators: dict[tuple[str, str], _CohortAccumulator],
) -> tuple[bool, list[str]]:
    """Detect and ingest a workbook structured in official 4-sheet TCET format."""
    sheet_map = {s.lower().strip(): s for s in wb.sheetnames}
    is_4sheet = "report" in sheet_map and ("placement rgister" in sheet_map or "placement register" in sheet_map)
    if not is_4sheet:
        return False, []

    warnings = []
    # Extract batch & department from Report header
    ws_rep = wb[sheet_map["report"]]
    rep_rows = list(ws_rep.iter_rows(min_row=1, max_row=105, max_col=20, values_only=True))

    detected_batch = default_batch
    detected_dept = target_program if target_program and target_program != "ALL" else ""
    for r in rep_rows[:8]:
        for c_val in r:
            if c_val is None:
                continue
            s = str(c_val)
            m_title = re.search(r"Placement Data Analysis\s*\(?\s*(20\d{2})\s*Batch\s*\)?\s*[-—]?\s*([A-Za-z&/]+)?", s, re.I)
            if m_title:
                detected_batch = m_title.group(1) or detected_batch
                if not detected_dept and m_title.group(2):
                    detected_dept, _ = normalize_department_and_division(m_title.group(2))
    if not detected_dept and len(rep_rows) >= 6 and rep_rows[5][8]:
        detected_dept, _ = normalize_department_and_division(rep_rows[5][8])
    detected_dept = detected_dept or "MCA"

    acc = accumulators[(detected_batch, detected_dept)]

    # Read admission/consent figures from Row 9 (L9..P9) or Section 05 (rows 46..50 col I)
    def safe_int(v):
        try:
            return int(float(v))
        except (TypeError, ValueError):
            return None

    for r in rep_rows[8:55]:
        # Row 9 columns L(11)..P(15)
        if len(r) >= 16 and r[11] is not None and isinstance(r[11], (int, float)):
            adm = safe_int(r[11])
            opt = safe_int(r[12])
            intr = safe_int(r[13])
            elig = safe_int(r[14])
            ne = safe_int(r[15])
            if adm:
                acc.explicit_counts = {
                    "admitted_final_year": adm,
                    "opt_out": opt or 0,
                    "interested": intr if intr is not None else max(0, adm - (opt or 0)),
                    "eligible": elig if elig is not None else max(0, adm - (opt or 0)),
                    "not_eligible": ne or 0,
                }
                break

    # Extract Phase-1 process rows from Report sheet (rows 9..34 cols B..K)
    last_sr = 0
    for r in rep_rows[8:40]:
        if len(r) < 11:
            continue
        col_c = _clean_str(r[2])
        if "companies visited" in col_c.lower() or "placement statistics" in _clean_str(r[1]).lower():
            break
        emp = _clean_str(r[4])
        if not emp:
            continue
        sr_raw = _clean_str(r[1])
        if sr_raw.isdigit():
            last_sr = int(sr_raw)
        elif not sr_raw and last_sr > 0:
            pass
        sel_val = safe_int(r[8]) or 0
        app_val = safe_int(r[9]) or 0
        pct_raw = r[10]
        if isinstance(pct_raw, (int, float)):
            pct_str = f"{pct_raw * 100:.2f}%" if pct_raw <= 1.0 else f"{pct_raw:.2f}%"
        else:
            pct_str = _clean_str(pct_raw) or (f"{(sel_val / app_val) * 100:.2f}%" if app_val > 0 else "In Process")

        d_raw = r[3]
        d_str = d_raw.strftime("%d/%m/%Y") if isinstance(d_raw, (dt.datetime, dt.date)) else _clean_str(d_raw) or "—"
        sal_val = normalize_salary_lpa(r[7])
        if sr_raw.isdigit():
            parsed_sr = int(sr_raw)
        else:
            base_emp = normalize_base_company(emp)
            matched = next(
                (p["sr_no"] for p in acc.phase1_explicit_processes if normalize_base_company(p["name_of_employer"]) == base_emp),
                None,
            )
            parsed_sr = matched if matched is not None else (last_sr or len(acc.phase1_explicit_processes) + 1)
        acc.phase1_explicit_processes.append({
            "sr_no": parsed_sr,
            "notice_month": col_c,
            "date_of_process": d_str,
            "name_of_employer": emp,
            "employer_category": classify_salary_category(sal_val, _clean_str(r[5])),
            "type_of_placement": _parse_placement_type(r[6]),
            "salary_lpa": f"{sal_val:.2f}" if sal_val is not None else _clean_str(r[7]),
            "selected": sel_val,
            "appeared": app_val,
            "pct_age": pct_str,
        })

    # Ingest Placement Register sheet
    pr_name = sheet_map.get("placement rgister") or sheet_map.get("placement register")
    if pr_name:
        ws_pr = wb[pr_name]
        headers = None
        for r_idx, row_vals in enumerate(ws_pr.iter_rows(values_only=True), start=1):
            if headers is None:
                if r_idx <= 12 and _looks_like_data_header(list(row_vals)):
                    headers = _map_row_headers(list(row_vals))
                continue
            row_dict = {headers[i]: row_vals[i] if i < len(headers) else None for i in range(len(headers))}
            emp = _clean_str(row_dict.get("employer_name"))
            stu_name = _clean_str(row_dict.get("student_name"))
            if not emp or not stu_name:
                continue
            uid = _clean_str(row_dict.get("uid"))
            dept, div = normalize_department_and_division(row_dict.get("branch"), row_dict.get("division"))
            row_dept = dept or detected_dept
            row_batch = _extract_batch(row_dict, detected_batch)
            target_acc = accumulators[(row_batch, row_dept)]
            stu_key = (uid or stu_name).strip().upper()
            if stu_key:
                target_acc.record_student(
                    key=stu_key,
                    consent_raw="",
                    opt_out_raw=None,
                    higher_raw=None,
                    eligible_raw=None,
                    kt_raw=None,
                    blk_raw=None,
                )
            sal = normalize_salary_lpa(row_dict.get("salary_lpa"))
            p_type = _parse_placement_type(row_dict.get("placement_type"))
            d_join = parse_flexible_date(row_dict.get("date_of_joining"))
            target_acc.register_rows.append({
                "branch": format_branch_display(row_dept, div) or row_dept,
                "division": div,
                "tnp_uid": uid or f"REG-{len(target_acc.register_rows)+1}",
                "student_name": stu_name,
                "employer_visit_date": _clean_str(row_dict.get("visit_date")),
                "employer_category": classify_salary_category(sal, _clean_str(row_dict.get("employer_category"))),
                "placement_type": p_type,
                "employer_name": emp,
                "stipend_offered": _parse_stipend(row_dict.get("stipend_offered")),
                "salary_lpa": sal,
                "num_offers": int(float(row_dict["num_offers"])) if _clean_str(row_dict.get("num_offers")).replace(".", "").isdigit() else 1,
                "remark": _clean_str(row_dict.get("remark")),
                "dual_offer": bool(_clean_str(row_dict.get("dual_offer"))),
                "campus_on_off": _parse_campus(row_dict.get("campus_on_off"), emp, p_type),
                "date_of_joining": d_join,
            })

    # Ingest Phase wise sheet if present
    if "phase wise" in sheet_map:
        ws_pw = wb[sheet_map["phase wise"]]
        current_phase = None
        for row_vals in ws_pw.iter_rows(min_row=1, max_row=90, max_col=4, values_only=True):
            lbl = _clean_str(row_vals[0])
            if not lbl:
                continue
            upper = lbl.upper()
            if "PHASE" in upper and ("I" in upper and "II" not in upper):
                current_phase = "I"
                acc.explicit_phase_wise[current_phase] = {"monthly_data": {}, "off_campus_placed": 0}
            elif "PHASE" in upper and "II" in upper and "III" not in upper:
                current_phase = "II"
                acc.explicit_phase_wise[current_phase] = {"monthly_data": {}, "off_campus_placed": 0}
            elif "PHASE" in upper and "III" in upper:
                current_phase = "III"
                acc.explicit_phase_wise[current_phase] = {"monthly_data": {}, "off_campus_placed": 0}
            elif current_phase:
                norm_m = _MONTH_ABBR.get(upper, upper)
                if norm_m in PHASE_MONTHS[current_phase]:
                    c_cnt = safe_int(row_vals[1]) or 0
                    p_cnt = safe_int(row_vals[2]) or 0
                    acc.explicit_phase_wise[current_phase]["monthly_data"][norm_m] = {"companies": c_cnt, "placed": p_cnt}
                elif "OFF-CAMPUS" in upper or "OFF CAMPUS" in upper:
                    acc.explicit_phase_wise[current_phase]["off_campus_placed"] = safe_int(row_vals[2]) or 0
                elif "TOTAL ADMITTED" in upper:
                    acc.explicit_phase_wise[current_phase]["total_admitted"] = safe_int(row_vals[2]) or 0
                elif "OPT OUT" in upper:
                    acc.explicit_phase_wise[current_phase]["opt_out"] = safe_int(row_vals[2]) or 0
                elif "HIGHER" in upper:
                    acc.explicit_phase_wise[current_phase]["opted_higher_studies"] = safe_int(row_vals[2]) or 0
                elif "INTERESTED" in upper:
                    acc.explicit_phase_wise[current_phase]["interested"] = safe_int(row_vals[2]) or 0
                elif "ELIGIBLE" in upper:
                    acc.explicit_phase_wise[current_phase]["eligible"] = safe_int(row_vals[2]) or 0

    # Ingest List of Company sheet if present
    if "list of company" in sheet_map:
        ws_co = wb[sheet_map["list of company"]]
        batch_col_map: dict[int, str] = {}
        name_col_idx: int | None = None
        first_yr_col_idx: int | None = None
        mnc_col_idx: int | None = None
        criteria_col_idx: int | None = None
        tech_col_idx: int | None = None

        for r_idx, row_vals in enumerate(ws_co.iter_rows(values_only=True), start=1):
            row_list = list(row_vals)
            if r_idx <= 12 and (
                name_col_idx is None
                or not _clean_str(row_list[name_col_idx] if name_col_idx < len(row_list) else "")
            ):
                # Inspect header & subheader rows (R5/R6) for Company Name and Batch Year columns
                for c_idx, cell in enumerate(row_list):
                    txt = _clean_str(cell).lower()
                    if not txt:
                        continue
                    if "name of the company" in txt or txt == "company name":
                        name_col_idx = c_idx
                    elif "first time" in txt or "first visit" in txt:
                        first_yr_col_idx = c_idx
                    elif txt in ("mnc", "mncs / indian company", "yes/no") and mnc_col_idx is None:
                        mnc_col_idx = c_idx
                    elif "criteria" in txt:
                        criteria_col_idx = c_idx
                    elif "technical" in txt:
                        tech_col_idx = c_idx
                    elif re.fullmatch(r"20\d{2}", txt):
                        batch_col_map[c_idx] = txt
                continue

            c_name = _clean_str(row_list[name_col_idx]) if (name_col_idx is not None and name_col_idx < len(row_list)) else ""
            if not c_name:
                continue
            c_low = c_name.lower()
            # Stop immediately once Sheet 3 footer totals or signatory block starts
            if any(
                k in c_low
                for k in (
                    "no of company visited",
                    "no. of companies visited",
                    "visited twice",
                    "sr. clerk",
                    "sr.clerk",
                    "placement officer",
                    "placement co-ordinator",
                    "dean",
                    "vice-principal",
                    "principal",
                    "due date",
                    "completion date",
                    "rajesh singh",
                    "rupali mane",
                    "dr.zahir",
                    "dr. zahir",
                    "dr. r.r",
                    "dr.b.k",
                )
            ) or (c_name.startswith("(") and c_name.endswith(")")):
                break
            if c_low in ("total", "grand total", "name of the company"):
                continue

            bdata: dict[str, str] = {}
            for col_i, yr_str in batch_col_map.items():
                if col_i < len(row_list) and row_list[col_i] is not None:
                    val_s = _clean_str(row_list[col_i])
                    if val_s and not (val_s.startswith("(") and len(val_s) > 10):
                        bdata[yr_str] = val_s

            raw_fy = _clean_str(row_list[first_yr_col_idx]) if (first_yr_col_idx is not None and first_yr_col_idx < len(row_list)) else ""
            m_fy = re.search(r"(?:19|20)\d{2}", raw_fy)
            clean_fy = m_fy.group(0) if m_fy else (raw_fy[:10] if len(raw_fy) <= 10 and not raw_fy.startswith("(") else "")

            mnc_raw = _clean_str(row_list[mnc_col_idx]) if (mnc_col_idx is not None and mnc_col_idx < len(row_list)) else ""
            if mnc_raw not in ("MNCs", "Indian Company"):
                mnc_raw = "MNCs" if "mnc" in mnc_raw.lower() else ("Indian Company" if "indian" in mnc_raw.lower() else "")

            cur_val = bdata.get(detected_batch, "")
            is_cur = bool(cur_val and cur_val.upper() not in ("—", "-", "0", "NV", "NA", "NONE"))

            co_key = c_name.strip().lower()
            acc.company_meta[co_key] = {
                "company_name": c_name,
                "first_visit_year": clean_fy,
                "mnc_status": mnc_raw,
                "criteria_yes_no": (_clean_str(row_list[criteria_col_idx]) if (criteria_col_idx is not None and criteria_col_idx < len(row_list)) else "")[:5],
                "technical_yes_no": (_clean_str(row_list[tech_col_idx]) if (tech_col_idx is not None and tech_col_idx < len(row_list)) else "")[:5],
                "batch_data": bdata,
                "is_current_batch": is_cur,
                "from_sheet3": True,
            }

    # Ensure every Phase-I / Register employer is also represented in company_meta
    for proc in acc.phase1_explicit_processes:
        cname = _clean_str(proc.get("name_of_employer"))
        if not cname:
            continue
        base_co = normalize_base_company(cname)
        # Check if parent or exact company already present from Sheet 3
        if cname.lower() not in acc.company_meta and not any(base_co and base_co in k for k in acc.company_meta):
            acc.company_meta[cname.lower()] = {
                "company_name": cname,
                "first_visit_year": detected_batch,
                "mnc_status": "",
                "criteria_yes_no": "",
                "technical_yes_no": "",
                "batch_data": {detected_batch: str(proc.get("selected") or "In Process")},
                "is_current_batch": True,
            }

    # Check if there are additional student roster sheets (e.g. MCA, COMP, IT) in the same workbook
    for sname in wb.sheetnames:
        low = sname.lower().strip()
        if low in ("report", "phase wise", "list of company", "placement rgister", "placement register", "sheet1"):
            continue
        ws_extra = wb[sname]
        sheet_dept, _ = normalize_department_and_division(sname)
        headers = None
        for r_idx, row_vals in enumerate(ws_extra.iter_rows(values_only=True), start=1):
            if headers is None:
                if r_idx <= 12 and _looks_like_data_header(list(row_vals)):
                    headers = _map_row_headers(list(row_vals))
                continue
            row_dict = {headers[i]: row_vals[i] if i < len(headers) else None for i in range(len(headers))}
            uid = _clean_str(row_dict.get("uid"))
            name = _clean_str(row_dict.get("student_name"))
            if not uid and not name:
                continue
            dept, _ = normalize_department_and_division(row_dict.get("branch"))
            dept = dept or sheet_dept or detected_dept
            batch = _extract_batch(row_dict, detected_batch)
            accumulators[(batch, dept)].record_student(
                key=(uid or name).upper(),
                consent_raw=_clean_str(row_dict.get("consent")),
                opt_out_raw=row_dict.get("opt_out"),
                higher_raw=row_dict.get("higher_studies"),
                eligible_raw=row_dict.get("eligible"),
                kt_raw=row_dict.get("is_kt"),
                blk_raw=row_dict.get("is_blacklisted"),
            )

    return True, warnings


def process_master_database_job(job_id: str, file_path_str: str) -> dict[str, Any]:
    """Stream-parse an uploaded Master Database (CSV/XLS/XLSX <= 500 MB), calculate metrics, and build reports."""
    job = MasterReportUploadJob.objects.get(id=job_id)
    file_path = Path(file_path_str)
    default_batch = job.target_batch.strip() or str(dt.date.today().year + 1)
    raw_target = (job.target_program or "").strip()
    is_auto_or_all = raw_target.upper() in ("", "AUTO", "ALL")
    target_program = "ALL" if is_auto_or_all else raw_target

    def _set_progress(pct: int, msg: str):
        MasterReportUploadJob.objects.filter(id=job.id).update(
            progress_pct=min(99, max(0, pct)),
            progress_message=msg[:255],
            updated_at=timezone.now(),
        )

    accumulators: dict[tuple[str, str], _CohortAccumulator] = {}

    def get_acc(batch: str, dept: str) -> _CohortAccumulator:
        key = (batch, dept)
        if key not in accumulators:
            accumulators[key] = _CohortAccumulator(batch, dept)
        return accumulators[key]

    rows_scanned = 0
    rows_skipped = 0
    warnings: list[str] = []

    def ingest_row(row_dict: dict[str, Any], row_num: int, fallback_dept: str = ""):
        nonlocal rows_scanned, rows_skipped
        rows_scanned += 1
        if rows_scanned % 5000 == 0:
            _set_progress(min(70, 20 + int(rows_scanned / 2000)), f"Scanned {rows_scanned:,} records...")

        uid = _clean_str(row_dict.get("uid"))
        stu_name = _clean_str(row_dict.get("student_name"))
        raw_branch = _clean_str(row_dict.get("branch"))
        raw_div = _clean_str(row_dict.get("division"))
        employer = _clean_str(row_dict.get("employer_name"))
        salary = normalize_salary_lpa(row_dict.get("salary_lpa"))
        stipend = _parse_stipend(row_dict.get("stipend_offered"))

        # Must carry at least a student identifier OR an employer record
        if not uid and not stu_name and not employer:
            rows_skipped += 1
            return

        # Skip spreadsheet footer summary rows accidentally mixed in data tables
        if uid and not re.search(r"\d", uid) and not stu_name:
            rows_skipped += 1
            return
        if stu_name.lower() in ("maximum", "minimum", "average", "median", "mode", "total"):
            rows_skipped += 1
            return

        dept, div = normalize_department_and_division(raw_branch, raw_div)
        if not dept:
            if target_program and target_program != "ALL":
                dept = target_program
            elif fallback_dept:
                dept = fallback_dept
            else:
                dept = "MCA"

        batch = _extract_batch(row_dict, default_batch)

        # Scope filter if user requested only a single department
        if target_program and target_program != "ALL":
            norm_target, _ = normalize_department_and_division(target_program)
            if dept.upper() != (norm_target or target_program).upper():
                return

        acc = get_acc(batch, dept)

        # Track student eligibility/consent population
        student_key = (uid or stu_name).strip().upper()
        if student_key:
            acc.record_student(
                key=student_key,
                consent_raw=_clean_str(row_dict.get("consent")),
                opt_out_raw=row_dict.get("opt_out"),
                higher_raw=row_dict.get("higher_studies"),
                eligible_raw=row_dict.get("eligible"),
                kt_raw=row_dict.get("is_kt"),
                blk_raw=row_dict.get("is_blacklisted"),
            )

        # Record company metadata if employer is present
        if employer:
            base_co = normalize_base_company(employer)
            if base_co not in acc.company_meta:
                acc.company_meta[base_co] = {
                    "company_name": employer,
                    "first_visit_year": _clean_str(row_dict.get("first_visit_year")) or batch,
                    "mnc_status": _clean_str(row_dict.get("mnc_status")),
                    "criteria_yes_no": _clean_str(row_dict.get("criteria_yes_no")),
                    "technical_yes_no": _clean_str(row_dict.get("technical_yes_no")),
                }

        # Determine if this row represents an offer/placement for Placement Register
        p_status = _clean_str(row_dict.get("placement_status")).lower()
        sel_flag = _parse_bool_flag(row_dict.get("selected"))
        is_placed_row = bool(employer) and (
            sel_flag is True
            or (
                sel_flag is None
                and "not placed" not in p_status
                and "unplaced" not in p_status
                and "opt out" not in p_status
                and "higher" not in p_status
                and "ineligible" not in p_status
                and "in process" not in p_status
                and (bool(stu_name or uid))
            )
        )

        if is_placed_row and (stu_name or uid):
            p_type = _parse_placement_type(row_dict.get("placement_type"))
            dedupe_key = (student_key, employer.lower(), p_type.lower())
            if dedupe_key not in acc.seen_offer_keys:
                acc.seen_offer_keys.add(dedupe_key)
                d_raw = row_dict.get("visit_date")
                visit_str = d_raw.strftime("%d/%m/%Y") if isinstance(d_raw, (dt.datetime, dt.date)) else _clean_str(d_raw)
                d_join = parse_flexible_date(row_dict.get("date_of_joining"))
                acc.register_rows.append({
                    "branch": format_branch_display(dept, div) or dept,
                    "division": div,
                    "tnp_uid": uid or f"{batch[-2:]}-{dept}-{len(acc.register_rows) + 1:03d}",
                    "student_name": stu_name or uid,
                    "employer_visit_date": visit_str,
                    "employer_category": classify_salary_category(salary, _clean_str(row_dict.get("employer_category"))),
                    "placement_type": p_type,
                    "employer_name": employer,
                    "stipend_offered": stipend,
                    "salary_lpa": salary,
                    "num_offers": 1,
                    "remark": _clean_str(row_dict.get("remark")) or p_status.title(),
                    "dual_offer": bool(_parse_bool_flag(row_dict.get("dual_offer"))),
                    "campus_on_off": _parse_campus(row_dict.get("campus_on_off"), employer, p_type),
                    "date_of_joining": d_join,
                })

        # Capture full row fields for editable Digital Mastersheet
        consent_clean = _clean_str(row_dict.get("consent")) or "Placement"
        st_flags = acc.students.get(student_key, {}) if student_key else {}
        d_raw_ms = row_dict.get("visit_date")
        visit_str_ms = d_raw_ms.strftime("%d/%m/%Y") if isinstance(d_raw_ms, (dt.datetime, dt.date)) else _clean_str(d_raw_ms)
        d_join_ms = parse_flexible_date(row_dict.get("date_of_joining"))
        p_type_ms = _parse_placement_type(row_dict.get("placement_type")) if (employer or _clean_str(row_dict.get("placement_type"))) else ""
        emp_cat_ms = classify_salary_category(salary, _clean_str(row_dict.get("employer_category"))) if (employer or salary is not None) else ""
        try:
            cgpa_val = float(row_dict.get("cgpa")) if _clean_str(row_dict.get("cgpa")) else None
        except (TypeError, ValueError):
            cgpa_val = None
        try:
            app_val = int(float(row_dict.get("appeared"))) if _clean_str(row_dict.get("appeared")) else None
        except (TypeError, ValueError):
            app_val = None
        try:
            n_off_val = int(float(row_dict.get("num_offers"))) if _clean_str(row_dict.get("num_offers")) else (1 if is_placed_row else 0)
        except (TypeError, ValueError):
            n_off_val = 1 if is_placed_row else 0

        acc.master_rows.append({
            "uid": uid[:100],
            "roll_no": _clean_str(row_dict.get("roll_no"))[:50],
            "student_name": stu_name[:255],
            "branch": (format_branch_display(dept, div) or dept)[:50],
            "division": div[:10],
            "batch": batch[:50],
            "academic_year": _clean_str(row_dict.get("academic_year"))[:30],
            "consent": consent_clean[:50],
            "opt_out": bool(st_flags.get("opt_out", False)),
            "higher_studies": bool(_parse_bool_flag(row_dict.get("higher_studies")) is True or "higher" in consent_clean.lower()),
            "eligible": bool(st_flags.get("eligible", True)),
            "is_kt": bool(_parse_bool_flag(row_dict.get("is_kt")) is True),
            "is_blacklisted": bool(_parse_bool_flag(row_dict.get("is_blacklisted")) is True),
            "cgpa": cgpa_val,
            "employer_name": employer[:255],
            "employer_category": emp_cat_ms[:20],
            "placement_type": p_type_ms[:50],
            "placement_status": ("Selected" if is_placed_row else (_clean_str(row_dict.get("placement_status")) or ("Opt Out" if st_flags.get("opt_out") else ("In Process" if employer else "Unplaced"))))[:50],
            "selected": is_placed_row if employer else None,
            "appeared": app_val,
            "salary_lpa": salary,
            "stipend_offered": stipend[:50],
            "visit_date": visit_str_ms[:100],
            "notice_month": _clean_str(row_dict.get("notice_month"))[:30],
            "num_offers": n_off_val,
            "dual_offer": bool(_parse_bool_flag(row_dict.get("dual_offer"))),
            "campus_on_off": _parse_campus(row_dict.get("campus_on_off"), employer, p_type_ms or "Regular")[:10],
            "date_of_joining": d_join_ms,
            "first_visit_year": _clean_str(row_dict.get("first_visit_year"))[:10],
            "mnc_status": _clean_str(row_dict.get("mnc_status"))[:50],
            "criteria_yes_no": _clean_str(row_dict.get("criteria_yes_no"))[:10],
            "technical_yes_no": _clean_str(row_dict.get("technical_yes_no"))[:10],
            "remark": _clean_str(row_dict.get("remark")),
        })

    try:
        MasterReportUploadJob.objects.filter(id=job.id).update(
            status="PROCESSING",
            progress_pct=10,
            progress_message="Validating uploaded Master Database...",
        )
        file_kind = validate_master_file_magic(file_path)

        _set_progress(20, "Streaming and parsing records...")

        if file_kind == "csv":
            _stream_csv_rows(file_path, lambda rd, rn: ingest_row(rd, rn))

        elif file_kind == "xlsx":
            wb = openpyxl.load_workbook(file_path, read_only=True, data_only=True)
            try:
                class _DefaultDict(dict):
                    def __missing__(self, key):
                        self[key] = _CohortAccumulator(key[0], key[1])
                        return self[key]

                dd = _DefaultDict()
                handled_4sheet, w4 = _ingest_tcet_4sheet_workbook(wb, default_batch, target_program, dd)
                if handled_4sheet:
                    accumulators.update(dd)
                    warnings.extend(w4)
                    rows_scanned = sum(
                        len(a.register_rows) + len(a.phase1_explicit_processes)
                        for a in accumulators.values()
                    )
                else:
                    for sheet_name in wb.sheetnames:
                        ws = wb[sheet_name]
                        sheet_dept, _ = normalize_department_and_division(sheet_name)
                        if sheet_name.lower() in ("sheet1", "master", "database", "data", "students", "all"):
                            sheet_dept = ""
                        headers = None
                        for r_idx, row_vals in enumerate(ws.iter_rows(values_only=True), start=1):
                            if headers is None:
                                if r_idx <= 20 and _looks_like_data_header(list(row_vals)):
                                    headers = _map_row_headers(list(row_vals))
                                continue
                            if not any(v is not None and str(v).strip() != "" for v in row_vals):
                                continue
                            row_dict = {headers[i]: row_vals[i] if i < len(headers) else None for i in range(len(headers))}
                            ingest_row(row_dict, r_idx, fallback_dept=sheet_dept)
            finally:
                wb.close()

        elif file_kind == "xls":
            wb_xls = xlrd.open_workbook(filename=str(file_path))
            for sheet in wb_xls.sheets():
                sheet_dept, _ = normalize_department_and_division(sheet.name)
                if sheet.name.lower() in ("sheet1", "master", "database", "data", "students", "all"):
                    sheet_dept = ""
                headers = None
                for r_idx in range(sheet.nrows):
                    row_vals = [sheet.cell_value(r_idx, c) for c in range(sheet.ncols)]
                    if headers is None:
                        if r_idx < 20 and _looks_like_data_header(row_vals):
                            headers = _map_row_headers(row_vals)
                        continue
                    if not any(v is not None and str(v).strip() != "" for v in row_vals):
                        continue
                    row_dict = {headers[i]: row_vals[i] if i < len(headers) else None for i in range(len(headers))}
                    ingest_row(row_dict, r_idx + 1, fallback_dept=sheet_dept)

        if not accumulators:
            raise ValueError(
                "No recognizable student or placement columns found. Expected columns like "
                "UID / Student Name / Department (Branch) / Batch / Employer Name / Salary."
            )

        _set_progress(75, f"Running statistical calculations for {len(accumulators)} department cohort(s)...")

        # If multiple departments were generated and target_program == 'ALL', also generate an 'ALL' Consolidated report
        dept_keys = list(accumulators.keys())
        batches_present = {b for (b, _) in dept_keys}
        if (not target_program or target_program == "ALL") and len(dept_keys) > 1:
            for b in batches_present:
                depts_in_b = [d for (bb, d) in dept_keys if bb == b and d != "ALL"]
                if len(depts_in_b) > 1:
                    all_acc = _CohortAccumulator(b, "ALL")
                    for d in depts_in_b:
                        sub = accumulators[(b, d)]
                        all_acc.students.update(sub.students)
                        all_acc.register_rows.extend(sub.register_rows)
                        all_acc.master_rows.extend(sub.master_rows)
                        all_acc.company_meta.update(sub.company_meta)
                    accumulators[(b, "ALL")] = all_acc

        generated_reports_summary = []

        with transaction.atomic():
            total_cohorts = len(accumulators)
            for c_idx, ((b, dept), acc) in enumerate(sorted(accumulators.items()), start=1):
                pct = 75 + int((c_idx / max(total_cohorts, 1)) * 22)
                _set_progress(pct, f"Saving 4-sheet report for {dept} ({b} Batch)...")

                if acc.explicit_counts:
                    admitted = acc.explicit_counts["admitted_final_year"]
                    opt_out = acc.explicit_counts["opt_out"]
                    interested = acc.explicit_counts["interested"]
                    eligible = acc.explicit_counts["eligible"]
                    not_eligible = acc.explicit_counts["not_eligible"]
                else:
                    admitted = len(acc.students)
                    opt_out = sum(1 for st in acc.students.values() if st["opt_out"])
                    interested = max(0, admitted - opt_out)
                    eligible = sum(1 for st in acc.students.values() if not st["opt_out"] and st["eligible"])
                    not_eligible = max(0, interested - eligible)

                # If master DB only had placed rows and no roster rows, preserve existing denominator if larger
                existing_rep = PlacementReport.objects.filter(batch=b, program=dept).first()
                if existing_rep and job.import_mode == "merge":
                    admitted = max(existing_rep.admitted_final_year, admitted)
                    opt_out = max(existing_rep.opt_out, opt_out)
                    interested = max(0, admitted - opt_out)
                    eligible = max(existing_rep.eligible, eligible)
                    not_eligible = max(0, interested - eligible)

                report, _ = PlacementReport.objects.update_or_create(
                    batch=b,
                    program=dept,
                    defaults={
                        "ref_no": existing_rep.ref_no if existing_rep and existing_rep.ref_no else "TCET/TNP/FRM/IP-06/09",
                        "report_no": existing_rep.report_no if existing_rep and existing_rep.report_no else get_next_report_number(b, dept),
                        "revision": existing_rep.revision if existing_rep else "B",
                        "report_date": dt.date.today(),
                        "admitted_final_year": admitted,
                        "opt_out": opt_out,
                        "interested": interested,
                        "eligible": eligible,
                        "not_eligible": not_eligible,
                        "signatories": existing_rep.signatories if existing_rep and existing_rep.signatories else DEFAULT_SIGNATORIES,
                        "copy_to": existing_rep.copy_to if existing_rep and existing_rep.copy_to else ["Principal", "Vice Principal", "All Deans", "All HODs"],
                        "phase1_processes": acc.phase1_explicit_processes if acc.phase1_explicit_processes else (existing_rep.phase1_processes if existing_rep and job.import_mode == "merge" else []),
                        "is_draft": False,
                    },
                )

                if job.import_mode != "merge":
                    report.register_entries.all().delete()

                existing_count = report.register_entries.count()
                reg_instances = []
                for idx, rdata in enumerate(acc.register_rows, start=existing_count + 1):
                    reg_instances.append(
                        PlacementRegisterEntry(
                            report=report,
                            sr_no=idx,
                            branch=rdata["branch"],
                            division=rdata["division"],
                            tnp_uid=rdata["tnp_uid"],
                            student_name=rdata["student_name"][:255],
                            employer_visit_date=rdata["employer_visit_date"][:100],
                            employer_category=rdata["employer_category"],
                            placement_type=rdata["placement_type"],
                            employer_name=rdata["employer_name"][:255],
                            stipend_offered=rdata["stipend_offered"][:50],
                            salary_lpa=rdata["salary_lpa"],
                            num_offers=rdata["num_offers"],
                            remark=rdata["remark"],
                            dual_offer=rdata["dual_offer"],
                            campus_on_off=rdata["campus_on_off"],
                            date_of_joining=rdata["date_of_joining"],
                        )
                    )
                if reg_instances:
                    PlacementRegisterEntry.objects.bulk_create(reg_instances, batch_size=500)

                # Rebuild dual offers, phase-1 processes, and phase-wise breakdowns
                rebuild_report_from_register(report, overwrite_phase1=not bool(acc.phase1_explicit_processes))

                # Apply explicit phase-wise monthly counts if parsed from 4-sheet workbook
                if acc.explicit_phase_wise:
                    for ph_key, ph_vals in acc.explicit_phase_wise.items():
                        ph_obj, _ = PhaseWiseReport.objects.get_or_create(report=report, phase=ph_key)
                        if ph_vals.get("monthly_data"):
                            ph_obj.monthly_data = ph_vals["monthly_data"]
                            ph_obj.companies_visited = sum(v.get("companies", 0) for v in ph_vals["monthly_data"].values())
                            ph_obj.students_placed = sum(v.get("placed", 0) for v in ph_vals["monthly_data"].values())
                        for fld in ("total_admitted", "opt_out", "opted_higher_studies", "interested", "eligible", "off_campus_placed"):
                            if fld in ph_vals:
                                setattr(ph_obj, fld, ph_vals[fld])
                        ph_obj.save()

                # Sync CompanyRecord entries for this report
                if job.import_mode != "merge":
                    CompanyRecord.objects.filter(report=report).delete()
                existing_co_names = {
                    c.company_name.strip().lower(): c
                    for c in CompanyRecord.objects.filter(report=report)
                }
                offer_counts_by_co = defaultdict(int)
                for rr in acc.register_rows:
                    offer_counts_by_co[rr["employer_name"].strip()] += 1

                co_to_create = []
                for base_co, meta in acc.company_meta.items():
                    cname = meta["company_name"]
                    cnt = offer_counts_by_co.get(cname, 0)
                    existing_bdata = dict(meta.get("batch_data") or {})
                    from_sheet3 = bool(meta.get("from_sheet3"))
                    if cnt > 0:
                        existing_bdata[b] = str(cnt)
                    elif b not in existing_bdata:
                        existing_bdata[b] = "—" if from_sheet3 else "In Process"
                    val_str = existing_bdata.get(b, "—")
                    is_cur = (
                        bool(meta.get("is_current_batch"))
                        or cnt > 0
                        or (val_str.upper() not in ("", "—", "-", "0", "NV", "NA", "NONE"))
                    )
                    # Only include companies that actually belong to the uploaded file's active batch
                    # (skip historical-only rows from prior years with no activity in batch `b`)
                    if from_sheet3 and not is_cur:
                        continue
                    first_yr = str(meta.get("first_visit_year") or (b if not from_sheet3 else ""))[:10]
                    if cname.lower() in existing_co_names:
                        co_obj = existing_co_names[cname.lower()]
                        bdata = dict(co_obj.batch_data or {})
                        bdata.update(existing_bdata)
                        bdata[b] = val_str
                        co_obj.batch_data = bdata
                        co_obj.is_current_batch = is_cur
                        co_obj.save(update_fields=["batch_data", "is_current_batch"])
                    else:
                        co_to_create.append(
                            CompanyRecord(
                                report=report,
                                company_name=cname[:255],
                                first_visit_year=first_yr,
                                mnc_status=str(meta.get("mnc_status") or "")[:50],
                                criteria_yes_no=str(meta.get("criteria_yes_no") or "")[:5],
                                technical_yes_no=str(meta.get("technical_yes_no") or "")[:5],
                                batch_data=existing_bdata,
                                is_current_batch=is_cur,
                            )
                        )
                if co_to_create:
                    CompanyRecord.objects.bulk_create(co_to_create, batch_size=250)

                # Persist MasterSheetRow rows & count mode for Digital Mastersheet
                from .mastersheet import hydrate_master_rows_from_report

                extra_meta = dict(report.extra_metadata or {})
                extra_meta["master_count_mode"] = "manual" if acc.explicit_counts else "auto"
                report.extra_metadata = extra_meta
                report.save(update_fields=["extra_metadata"])

                if job.import_mode != "merge":
                    MasterSheetRow.objects.filter(report=report).delete()
                ms_start_sr = MasterSheetRow.objects.filter(report=report).count()
                if acc.master_rows:
                    ms_instances = [
                        MasterSheetRow(report=report, sr_no=ms_start_sr + m_idx, **mdata)
                        for m_idx, mdata in enumerate(acc.master_rows, start=1)
                    ]
                    MasterSheetRow.objects.bulk_create(ms_instances, batch_size=1000)
                elif not MasterSheetRow.objects.filter(report=report).exists():
                    hydrated = hydrate_master_rows_from_report(report)
                    if hydrated:
                        ms_instances = [
                            MasterSheetRow(
                                report=report,
                                sr_no=h["sr_no"],
                                uid=h["uid"],
                                roll_no=h["roll_no"],
                                student_name=h["student_name"],
                                branch=h["branch"],
                                division=h["division"],
                                batch=h["batch"],
                                academic_year=h["academic_year"],
                                consent=h["consent"],
                                opt_out=h["opt_out"],
                                higher_studies=h["higher_studies"],
                                eligible=h["eligible"],
                                is_kt=h["is_kt"],
                                is_blacklisted=h["is_blacklisted"],
                                cgpa=h["cgpa"],
                                employer_name=h["employer_name"],
                                employer_category=h["employer_category"],
                                placement_type=h["placement_type"],
                                placement_status=h["placement_status"],
                                selected=h["selected"],
                                appeared=h["appeared"],
                                salary_lpa=h["salary_lpa"],
                                stipend_offered=h["stipend_offered"],
                                visit_date=h["visit_date"],
                                notice_month=h["notice_month"],
                                num_offers=h["num_offers"],
                                dual_offer=h["dual_offer"],
                                campus_on_off=h["campus_on_off"],
                                date_of_joining=parse_flexible_date(h["date_of_joining"]),
                                first_visit_year=h["first_visit_year"],
                                mnc_status=h["mnc_status"],
                                criteria_yes_no=h["criteria_yes_no"],
                                technical_yes_no=h["technical_yes_no"],
                                remark=h["remark"],
                            )
                            for h in hydrated
                        ]
                        MasterSheetRow.objects.bulk_create(ms_instances, batch_size=500)

                calc_stats = compute_report_statistics(report)
                generated_reports_summary.append({
                    "report_id": report.id,
                    "batch": b,
                    "program": dept,
                    "admitted": admitted,
                    "interested": interested,
                    "eligible": eligible,
                    "students_placed": calc_stats["students_placed"],
                    "total_offers": calc_stats["total_offers"],
                    "companies_visited": calc_stats["companies_visited"],
                    "placement_pct": calc_stats["placement_pct_of_interested"],
                    "avg_salary_lpa": calc_stats["salary"]["avg"],
                })

        summary_payload = {
            "rows_scanned": rows_scanned,
            "rows_skipped": rows_skipped,
            "departments_generated": generated_reports_summary,
            "warnings": warnings[:25],
        }
        MasterReportUploadJob.objects.filter(id=job.id).update(
            status="COMPLETED",
            progress_pct=100,
            progress_message=f"Generated reports for {len(generated_reports_summary)} department cohort(s).",
            summary=summary_payload,
            completed_at=timezone.now(),
        )
        return summary_payload

    except Exception as exc:
        logger.exception("Master database processing failed for job %s", job_id)
        MasterReportUploadJob.objects.filter(id=job.id).update(
            status="FAILED",
            progress_message="Processing failed.",
            error_message=str(exc),
            completed_at=timezone.now(),
        )
        raise
    finally:
        # Clean up uploaded file chunks/directory to avoid leaking student PII or disk space
        if job.temp_dir:
            shutil.rmtree(job.temp_dir, ignore_errors=True)
        elif file_path.exists():
            try:
                shutil.rmtree(file_path.parent, ignore_errors=True)
            except Exception:
                pass
