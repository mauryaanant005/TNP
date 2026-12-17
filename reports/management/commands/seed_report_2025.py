"""Seed official 2025 Batch B.E. TNP reports (ALL + 11 branches).

Loads verified data extracted from the official TCET 2025 placement pack:
- TCET/TNP/FRM/IP-06/09 (Placement Data Analysis — Sheet A3)
- TCET/T&P/FRM/IP-06/19 (Phase wise Comparison — Sheet updated)
- TCET/T&P/FRM/IP-06/11 (List of Companies — Sheet Print-2025)
- TCET/REG/IP-06/02 (Students Placement Register — Sheet All)

Usage:
    python manage.py seed_report_2025
    python manage.py seed_report_2025 --force
"""

import datetime
import json
from pathlib import Path

from django.core.management.base import BaseCommand
from django.db import transaction

from reports.models import (
    CompanyRecord,
    PhaseWiseReport,
    PlacementRegisterEntry,
    PlacementReport,
)

FIXTURE_PATH = Path(__file__).resolve().parents[2] / "fixtures" / "report_2025_data.json"

MONTH_NORM = {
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
    "JULY": "JULY",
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

PHASE_MONTH_ORDER = {
    "I": ["JUNE", "JULY", "AUG", "SEPT", "OCT", "NOV", "DEC"],
    "II": ["JAN", "FEB", "MAR", "APR", "MAY"],
    "III": ["JUNE", "JULY", "AUG", "SEPT", "OCT", "NOV", "DEC"],
}


def _build_signatories():
    return {
        "clerk": {"name": "Rajesh Singh", "designation": "Sr.Clerk", "date": "/04/2026"},
        "placement_officer": {
            "name": "Rupali Mane",
            "designation": "Dy.(Placement Officer)",
            "date": "/04/2026",
        },
        "dean": {"name": "Dr. Zahir Aalam", "designation": "Dean(TP&IL)", "date": "/04/2026"},
        "vice_principal": {"name": "Dr. R.R.Sedamkar", "designation": "Vice-Principal", "date": ""},
        "principal": {"name": "Dr. B.K.Mishra", "designation": "Principal", "date": ""},
    }


def _build_sheet_refs(program_label: str):
    return {
        "report": {
            "code": "TCET/TNP/FRM/IP-06/09",
            "ref": "TCET/ T&P / REP of 2026",
            "title": f"Placement Data Analysis (2025 Batch{'' if program_label == 'ALL' else f' — {program_label}'})",
            "revision": "A",
            "date": "15-04-2026",
            "due_date": "18/04/2026",
            "completion_date": "15/04/2026",
        },
        "phase_wise": {
            "code": "TCET/T&P/FRM/IP-06/19",
            "ref": "REF: TCET/ T&P/ REP of 2026",
            "title": "Phase wise Comparison",
            "subtitle": "Number of Students Placed from Batch 2024 onward",
            "revision": "B",
            "date": "15-04-2026",
            "due_date": "18/04/2026",
            "completion_date": "15/04/2026",
        },
        "company_list": {
            "code": "TCET/T&P/FRM/IP-06/11",
            "ref": "REF: TCET/ T&P/ REP of 2026",
            "title": "(Batch-wise & Company-wise Placement Record)",
            "revision": "A",
            "date": "15-04-2026",
            "due_date": "18/04/2026",
            "completion_date": "15/04/2026",
        },
        "register": {
            "code": "TCET/REG/IP-06/02",
            "ref": "REF: TCET/ T&P/ REP of 2026",
            "title": f"Students Placement Register of 2025 Batch{'' if program_label == 'ALL' else f' ({program_label})'}",
            "revision": "B",
            "date": "15-04-2026",
            "due_date": "13/04/2026",
            "completion_date": "15/04/2026",
        },
    }


def _to_int_or_zero(val):
    if isinstance(val, (int, float)):
        return int(round(val))
    return 0


def _filter_processes_for_branch(rows, branch: str):
    out = []
    for row in rows:
        binfo = (row.get("branches") or {}).get(branch) or {}
        sel = binfo.get("selected")
        app = binfo.get("appeared")
        # Include row if this branch actually participated or selected/appeared
        if (sel is None or sel == "NA") and (app is None or app == "NA"):
            continue
        sel_num = _to_int_or_zero(sel)
        app_num = _to_int_or_zero(app)
        pct_str = ""
        if isinstance(row.get("pct_age"), str) and row["pct_age"] in ("On Hold", "Requirement Closed"):
            pct_str = row["pct_age"]
        elif app_num > 0:
            pct_str = f"{round(sel_num / app_num * 100, 2)}%"
        out.append({
            "phase": row.get("phase"),
            "sr_no": len(out) + 1 if isinstance(row.get("sr_no"), int) else row.get("sr_no", "--"),
            "notice_month": row.get("notice_month", ""),
            "date_of_process": row.get("date_of_process", ""),
            "name_of_employer": row.get("name_of_employer", ""),
            "employer_category": row.get("employer_category", "CAT-3"),
            "type_of_placement": row.get("type_of_placement", "Regular"),
            "salary_lpa": row.get("salary_lpa", ""),
            "selected": sel_num,
            "appeared": app_num,
            "pct_age": pct_str,
        })
    return out


def _branch_section_overrides(summary_sections, branch: str):
    out = {}
    for sec in summary_sections:
        for row in sec.get("rows", []):
            out[row["key"]] = (row.get("branches") or {}).get(branch)
    return out


def _compute_branch_phase_reports(a3, branch: str, b_stats: dict, reg_entries: list):
    sub_p1 = a3["phase_subtotals"]["I"]
    sub_p2 = a3["phase_subtotals"]["II"]
    p1_cv = _to_int_or_zero(sub_p1[0]["branches"].get(branch))
    p2_cv = _to_int_or_zero(sub_p2[0]["branches"].get(branch))

    p1_rows = _filter_processes_for_branch(a3["phase1"], branch)
    p2_rows = _filter_processes_for_branch(a3["phase2"], branch)
    p3_rows = _filter_processes_for_branch(a3["phase3"], branch)

    # Off-campus rows in Phase III for branch vs on-campus rows
    p3_on_rows = [r for r in p3_rows if "off campus" not in r["name_of_employer"].lower() and r.get("sr_no") != "--"]
    p3_cv = len({r["name_of_employer"].strip().lower() for r in p3_on_rows})

    # Count distinct UIDs placed per phase for this branch from Register
    seen_uids = set()
    phase_unique_placed = {"I": 0, "II": 0, "III_on": 0, "III_off": 0}
    for e in reg_entries:
        uid = e["tnp_uid"]
        if uid in seen_uids:
            continue
        seen_uids.add(uid)
        ph = e.get("phase", "")
        if ph == "Phase-1":
            phase_unique_placed["I"] += 1
        elif ph == "Phase-2":
            phase_unique_placed["II"] += 1
        else:
            if e.get("campus_on_off") == "OFF":
                phase_unique_placed["III_off"] += 1
            else:
                phase_unique_placed["III_on"] += 1

    def build_monthly(rows, months_order):
        m = {k: {"companies": 0, "placed": 0} for k in months_order}
        for r in rows:
            mk = MONTH_NORM.get((r.get("notice_month") or "").strip().upper())
            if mk in m:
                if "off campus" not in r["name_of_employer"].lower():
                    m[mk]["companies"] += 1
                m[mk]["placed"] += _to_int_or_zero(r.get("selected"))
        return m

    admitted = _to_int_or_zero(b_stats.get("admitted"))
    hs = _to_int_or_zero(b_stats.get("higher_studies"))
    ent = _to_int_or_zero(b_stats.get("entrepreneur"))
    interested = _to_int_or_zero(b_stats.get("interested"))
    eligible = _to_int_or_zero(b_stats.get("eligible"))

    return [
        {
            "phase": "I",
            "total_admitted": admitted,
            "opted_higher_studies": hs,
            "opt_out": hs + ent,
            "interested": interested,
            "eligible": eligible,
            "companies_visited": p1_cv,
            "students_placed": phase_unique_placed["I"],
            "off_campus_placed": 0,
            "monthly_data": build_monthly(p1_rows, PHASE_MONTH_ORDER["I"]),
        },
        {
            "phase": "II",
            "total_admitted": admitted,
            "opted_higher_studies": hs,
            "opt_out": hs + ent,
            "interested": interested,
            "eligible": eligible,
            "companies_visited": p2_cv,
            "students_placed": phase_unique_placed["II"],
            "off_campus_placed": 0,
            "monthly_data": build_monthly(p2_rows, PHASE_MONTH_ORDER["II"]),
        },
        {
            "phase": "III",
            "total_admitted": admitted,
            "opted_higher_studies": hs,
            "opt_out": hs + ent,
            "interested": interested,
            "eligible": eligible,
            "companies_visited": p3_cv,
            "students_placed": phase_unique_placed["III_on"],
            "off_campus_placed": phase_unique_placed["III_off"],
            "monthly_data": build_monthly(p3_rows, PHASE_MONTH_ORDER["III"]),
        },
    ]


class Command(BaseCommand):
    help = "Seed official 2025 Batch B.E. TNP reports (ALL + 11 departments)"

    def add_arguments(self, parser):
        parser.add_argument(
            "--force",
            action="store_true",
            help="Overwrite existing 2025 reports if already seeded",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        force = options["force"]
        if not FIXTURE_PATH.exists():
            self.stderr.write(self.style.ERROR(f"Fixture missing: {FIXTURE_PATH}"))
            return

        with open(FIXTURE_PATH, encoding="utf-8") as f:
            data = json.load(f)

        existing_all = PlacementReport.objects.filter(batch="2025", program="ALL").first()
        if (
            not force
            and existing_all
            and (existing_all.extra_metadata or {}).get("seed_version") == "2025_v1"
            and existing_all.register_entries.exists()
            and PlacementReport.objects.filter(batch="2025").count() >= 12
        ):
            self.stdout.write(
                self.style.WARNING(
                    "2025 Batch reports (ALL + 11 branches) already populated. Pass --force to re-seed."
                )
            )
            return

        a3 = data["a3"]
        pw_2025 = data["phase_comparison_batches"]["2025"]
        due_dt = datetime.date(2026, 4, 18)
        comp_dt = datetime.date(2026, 4, 15)

        # 1. Seed Consolidated ALL report
        extra_all = {
            "seed_version": "2025_v1",
            "is_consolidated": True,
            "branches": data["branches"],
            "sheet_refs": _build_sheet_refs("ALL"),
            "phase2_processes": a3["phase2"],
            "phase3_processes": a3["phase3"],
            "phase_subtotals": a3["phase_subtotals"],
            "section02_03": a3["section02_03"],
            "summary_sections": a3["summary_sections"],
            "nba_comparative": a3["nba_comparative"],
            "accrediting_bodies": a3["accrediting_bodies"],
            "phase_comparison_batches": data["phase_comparison_batches"],
            "company_list_summary": data["company_list_summary"],
            "stipend_summary": data["stipend_summary"],
            "higher_studies_count": 265,
            "entrepreneur_count": 18,
            "master_count_mode": "manual",
            "companies_visited_override": 235,
        }

        report_all, _ = PlacementReport.objects.update_or_create(
            batch="2025",
            program="ALL",
            defaults={
                "ref_no": "TCET/TNP/FRM/IP-06/09",
                "report_no": "TCET/ T&P / REP of 2026",
                "revision": "A",
                "report_date": comp_dt,
                "admitted_final_year": 977,
                "opt_out": 283,
                "interested": 694,
                "eligible": 678,
                "not_eligible": 16,
                "due_date": due_dt,
                "completion_date": comp_dt,
                "signatories": _build_signatories(),
                "copy_to": ["Principal", "Vice Principal", "All Deans", "All HODs"],
                "phase1_processes": a3["phase1"],
                "extra_metadata": extra_all,
                "is_draft": False,
            },
        )

        # Populate Register entries for ALL (622 rows)
        report_all.register_entries.all().delete()
        reg_objs_all = []
        for idx, e in enumerate(data["register_entries"], start=1):
            doj_val = datetime.date.fromisoformat(e["date_of_joining"]) if e.get("date_of_joining") else None
            reg_objs_all.append(
                PlacementRegisterEntry(
                    report=report_all,
                    sr_no=idx,
                    branch=e["branch"],
                    division=e.get("division", ""),
                    tnp_uid=e["tnp_uid"],
                    student_name=e["student_name"],
                    employer_visit_date=e.get("employer_visit_date", ""),
                    employer_category=e.get("employer_category", "CAT-3"),
                    placement_type=e.get("placement_type", "Regular"),
                    employer_name=e["employer_name"],
                    stipend_offered=e.get("stipend_offered", ""),
                    salary_lpa=e.get("salary_lpa"),
                    num_offers=e.get("num_offers"),
                    remark=e.get("remark", ""),
                    dual_offer=bool(e.get("dual_offer")),
                    campus_on_off=e.get("campus_on_off", "ON"),
                    date_of_joining=doj_val,
                )
            )
        PlacementRegisterEntry.objects.bulk_create(reg_objs_all)

        # Populate PhaseWiseReport for ALL (I, II, III matching 'updated')
        report_all.phase_reports.all().delete()
        PhaseWiseReport.objects.bulk_create([
            PhaseWiseReport(
                report=report_all,
                phase=ph,
                total_admitted=pw_2025[ph]["total_admitted"],
                opted_higher_studies=pw_2025[ph]["opted_higher_studies"],
                opt_out=pw_2025[ph]["opted_higher_studies"],
                interested=pw_2025[ph]["interested"],
                eligible=pw_2025[ph]["eligible"],
                companies_visited=pw_2025[ph]["companies_visited"],
                students_placed=pw_2025[ph]["students_placed"],
                off_campus_placed=pw_2025[ph].get("off_campus_placed", 0),
                monthly_data=pw_2025[ph]["monthly_data"],
                due_date=due_dt,
                completion_date=comp_dt,
            )
            for ph in ("I", "II", "III")
        ])

        # Populate CompanyRecord for ALL (491 visible rows from Print-2025)
        report_all.company_records.all().delete()
        CompanyRecord.objects.bulk_create([
            CompanyRecord(
                report=report_all,
                company_name=c["company_name"],
                first_visit_year=c.get("first_visit_year", ""),
                mnc_status=c.get("mnc_status", ""),
                criteria_yes_no=c.get("criteria_yes_no", ""),
                technical_yes_no=c.get("technical_yes_no", ""),
                batch_data=c.get("batch_data", {}),
                is_current_batch=bool(c.get("is_current_batch")),
            )
            for c in data["companies"]
        ])

        # 2. Seed all 11 individual B.E. branches
        for branch in data["branches"]:
            b_stats = _branch_section_overrides(a3["summary_sections"], branch)
            b_entries = [e for e in data["register_entries"] if e["canonical_branch"] == branch]
            p1_b = _filter_processes_for_branch(a3["phase1"], branch)
            p2_b = _filter_processes_for_branch(a3["phase2"], branch)
            p3_b = _filter_processes_for_branch(a3["phase3"], branch)

            admitted = _to_int_or_zero(b_stats.get("admitted"))
            hs = _to_int_or_zero(b_stats.get("higher_studies"))
            ent = _to_int_or_zero(b_stats.get("entrepreneur"))
            interested = _to_int_or_zero(b_stats.get("interested"))
            eligible = _to_int_or_zero(b_stats.get("eligible"))
            not_elig = _to_int_or_zero(b_stats.get("not_eligible"))
            cv_b = _to_int_or_zero(b_stats.get("companies_visited"))

            extra_b = {
                "seed_version": "2025_v1",
                "is_consolidated": False,
                "sheet_refs": _build_sheet_refs(branch),
                "phase2_processes": p2_b,
                "phase3_processes": p3_b,
                "branch_stats_override": b_stats,
                "nba_comparative": a3["nba_comparative"],
                "accrediting_bodies": a3["accrediting_bodies"],
                "higher_studies_count": hs,
                "entrepreneur_count": ent,
                "master_count_mode": "manual",
                "companies_visited_override": cv_b,
            }

            report_b, _ = PlacementReport.objects.update_or_create(
                batch="2025",
                program=branch,
                defaults={
                    "ref_no": "TCET/TNP/FRM/IP-06/09",
                    "report_no": "TCET/ T&P / REP of 2026",
                    "revision": "A",
                    "report_date": comp_dt,
                    "admitted_final_year": admitted,
                    "opt_out": hs + ent,
                    "interested": interested,
                    "eligible": eligible,
                    "not_eligible": not_elig,
                    "due_date": due_dt,
                    "completion_date": comp_dt,
                    "signatories": _build_signatories(),
                    "copy_to": ["Principal", "Vice Principal", "All Deans", "All HODs"],
                    "phase1_processes": p1_b,
                    "extra_metadata": extra_b,
                    "is_draft": False,
                },
            )

            report_b.register_entries.all().delete()
            PlacementRegisterEntry.objects.bulk_create([
                PlacementRegisterEntry(
                    report=report_b,
                    sr_no=idx,
                    branch=e["branch"],
                    division=e.get("division", ""),
                    tnp_uid=e["tnp_uid"],
                    student_name=e["student_name"],
                    employer_visit_date=e.get("employer_visit_date", ""),
                    employer_category=e.get("employer_category", "CAT-3"),
                    placement_type=e.get("placement_type", "Regular"),
                    employer_name=e["employer_name"],
                    stipend_offered=e.get("stipend_offered", ""),
                    salary_lpa=e.get("salary_lpa"),
                    num_offers=e.get("num_offers"),
                    remark=e.get("remark", ""),
                    dual_offer=bool(e.get("dual_offer")),
                    campus_on_off=e.get("campus_on_off", "ON"),
                    date_of_joining=datetime.date.fromisoformat(e["date_of_joining"]) if e.get("date_of_joining") else None,
                )
                for idx, e in enumerate(b_entries, start=1)
            ])

            phase_rows_b = _compute_branch_phase_reports(a3, branch, b_stats, b_entries)
            report_b.phase_reports.all().delete()
            PhaseWiseReport.objects.bulk_create([
                PhaseWiseReport(
                    report=report_b,
                    phase=pr["phase"],
                    total_admitted=pr["total_admitted"],
                    opted_higher_studies=pr["opted_higher_studies"],
                    opt_out=pr["opt_out"],
                    interested=pr["interested"],
                    eligible=pr["eligible"],
                    companies_visited=pr["companies_visited"],
                    students_placed=pr["students_placed"],
                    off_campus_placed=pr["off_campus_placed"],
                    monthly_data=pr["monthly_data"],
                    due_date=due_dt,
                    completion_date=comp_dt,
                )
                for pr in phase_rows_b
            ])

            # Associate matching companies from this branch's processes + register
            branch_emp_names = {
                r["name_of_employer"].strip().lower() for r in (p1_b + p2_b + p3_b)
            } | {e["employer_name"].strip().lower() for e in b_entries}
            report_b.company_records.all().delete()
            CompanyRecord.objects.bulk_create([
                CompanyRecord(
                    report=report_b,
                    company_name=c["company_name"],
                    first_visit_year=c.get("first_visit_year", ""),
                    mnc_status=c.get("mnc_status", ""),
                    criteria_yes_no=c.get("criteria_yes_no", ""),
                    technical_yes_no=c.get("technical_yes_no", ""),
                    batch_data=c.get("batch_data", {}),
                    is_current_batch=bool(c.get("is_current_batch")),
                )
                for c in data["companies"]
                if c.get("is_current_batch")
                or c["company_name"].strip().lower() in branch_emp_names
            ])

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded 2025 Batch: ALL (622 register, 491 companies, 3 phases) + {len(data['branches'])} branches."
            )
        )
