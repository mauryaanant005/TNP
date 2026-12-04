"""End-to-end tests for Digital Mastersheet hydration, validation, atomic 4-sheet sync, and export."""

from __future__ import annotations

import io
import datetime as dt

import openpyxl
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from reports.models import (
    CompanyRecord,
    MasterSheetRow,
    PhaseWiseReport,
    PlacementRegisterEntry,
    PlacementReport,
)

pytestmark = pytest.mark.django_db


def test_mastersheet_permissions_and_new_cohort_creation(api_client, make_user):
    # Student denied read & write
    api_client.force_login(make_user("student"))
    assert api_client.get("/api/reports/master-sheet/?batch=2028&program=IT").status_code == 403
    assert (
        api_client.post(
            "/api/reports/master-sheet/save/",
            data={"batch": "2028", "program": "IT", "rows": []},
            format="json",
        ).status_code
        == 403
    )

    # Principal can read & export, cannot mutate
    api_client.force_login(make_user("principal"))
    assert api_client.get("/api/reports/master-sheet/?batch=2028&program=IT").status_code == 200
    assert (
        api_client.post(
            "/api/reports/master-sheet/save/",
            data={"batch": "2028", "program": "IT", "rows": []},
            format="json",
        ).status_code
        == 403
    )

    # Staff can create a brand-new cohort from scratch via Digital Mastersheet
    api_client.force_login(make_user("staff"))
    rows = [
        {
            "uid": "25-IT001-28",
            "student_name": "Asha Rao",
            "branch": "IT-A",
            "division": "A",
            "batch": "2028",
            "consent": "Placement",
            "eligible": True,
            "employer_name": "Quant Labs",
            "placement_status": "Selected",
            "placement_type": "Regular",
            "salary_lpa": 12.5,
            "visit_date": "15/08/2027",
            "appeared": 40,
            "first_visit_year": "2025",
            "mnc_status": "MNCs",
            "criteria_yes_no": "Yes",
            "technical_yes_no": "Yes",
        },
        {
            "uid": "25-IT001-28",
            "student_name": "Asha Rao",
            "branch": "IT-A",
            "division": "A",
            "batch": "2028",
            "consent": "Placement",
            "eligible": True,
            "employer_name": "CloudNine",
            "placement_status": "Selected",
            "placement_type": "AEDP",
            "salary_lpa": 7.0,
            "visit_date": "10/09/2027",
            "appeared": 30,
        },
        {
            "uid": "25-IT002-28",
            "student_name": "Rohan Kale",
            "branch": "IT-B",
            "division": "B",
            "batch": "2028",
            "consent": "Higher Studies",
            "opt_out": True,
            "eligible": False,
        },
        {
            "uid": "25-IT003-28",
            "student_name": "Meera Sen",
            "branch": "IT-A",
            "division": "A",
            "batch": "2028",
            "consent": "Placement",
            "is_kt": True,
            "eligible": False,
        },
        {
            "employer_name": "FutureSoft",
            "placement_status": "In Process",
            "placement_type": "PLI",
            "salary_lpa": 5.5,
            "visit_date": "05/10/2027",
            "appeared": 55,
            "mnc_status": "Indian Company",
        },
    ]

    save_res = api_client.post(
        "/api/reports/master-sheet/save/",
        data={
            "batch": "2028",
            "program": "IT",
            "count_mode": "auto",
            "rows": rows,
        },
        format="json",
    )
    assert save_res.status_code == 200, save_res.content
    rep = save_res.data["report"]

    # Verify all 4 report components updated atomically
    assert rep["admitted_final_year"] == 3
    assert rep["opt_out"] == 1
    assert rep["interested"] == 2
    assert rep["eligible"] == 1
    assert rep["not_eligible"] == 1
    assert rep["statistics"]["students_placed"] == 1
    assert rep["statistics"]["total_offers"] == 2
    assert rep["statistics"]["dual_offer_students"] == 1
    assert rep["statistics"]["companies_visited"] == 3  # Quant Labs, CloudNine, FutureSoft

    # Placement Register has 2 offers with dual offer tagged
    reg_entries = rep["register_entries"]
    assert len(reg_entries) == 2
    assert sum(1 for e in reg_entries if e["dual_offer"]) == 1
    assert reg_entries[0]["employer_category"] == "CAT-1"

    # Company Records updated
    co_names = {c["company_name"]: c for c in rep["company_records"]}
    assert set(co_names.keys()) == {"Quant Labs", "CloudNine", "FutureSoft"}
    assert co_names["Quant Labs"]["batch_data"]["2028"] == "1"
    assert co_names["FutureSoft"]["batch_data"]["2028"] == "In Process"

    # Phase-wise updated
    phase1 = next(p for p in rep["phase_reports"] if p["phase"] == "I")
    assert phase1["students_placed"] == 2
    assert phase1["companies_visited"] == 3

    # Export XLSX works cleanly
    exp_res = api_client.get("/api/reports/master-sheet/export/?batch=2028&program=IT")
    assert exp_res.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(exp_res.content), data_only=True)
    ws = wb.active
    headers = [ws.cell(1, c).value for c in range(1, ws.max_column + 1)]
    assert "T&P (UID)" in headers
    assert "Employer Name" in headers
    assert ws.max_row == 6  # 1 header + 5 rows


def test_mastersheet_validation_rejects_mistakes(api_client, make_user):
    api_client.force_login(make_user("staff"))

    bad_rows = [
        {
            "uid": "25-COMP01-27",
            "student_name": "Student X",
            "branch": "COMP-A",
            "consent": "Higher Studies",
            "opt_out": True,
            "employer_name": "Acme",
            "placement_status": "Selected",
        },
        {
            "uid": "25-COMP02-27",
            "student_name": "Student Y",
            "branch": "COMP-A",
            "employer_name": "Beta Corp",
            "placement_status": "Selected",
            "placement_type": "Regular",
            "salary_lpa": 6.0,
        },
        {
            "uid": "25-COMP02-27",
            "student_name": "Student Y",
            "branch": "COMP-A",
            "employer_name": "Beta Corp",
            "placement_status": "Selected",
            "placement_type": "Regular",
            "salary_lpa": 6.0,
        },
    ]

    res = api_client.post(
        "/api/reports/master-sheet/save/",
        data={"batch": "2027", "program": "COMP", "count_mode": "auto", "rows": bad_rows},
        format="json",
    )
    assert res.status_code == 400
    assert "validation_errors" in res.data
    assert len(res.data["validation_errors"]) >= 2
    # Must NOT have created a partial report
    assert not PlacementReport.objects.filter(batch="2027", program="COMP").exists()


def test_mastersheet_hydrates_existing_4sheet_report_without_losing_admitted_totals(api_client, make_user):
    api_client.force_login(make_user("staff"))

    # Create a seeded-style 4-sheet report (125 admitted, 1 register entry, 1 In-Process row)
    report = PlacementReport.objects.create(
        batch="2027",
        program="MCA",
        admitted_final_year=125,
        opt_out=4,
        interested=121,
        eligible=117,
        not_eligible=4,
        report_date=dt.date(2026, 10, 16),
        phase1_processes=[
            {
                "sr_no": 1,
                "notice_month": "August",
                "date_of_process": "12/08/2026",
                "name_of_employer": "Infosys-DSE",
                "employer_category": "CAT-2",
                "type_of_placement": "HackwithInfy",
                "salary_lpa": "6.25",
                "selected": 1,
                "appeared": 46,
                "pct_age": "2.17%",
            },
            {
                "sr_no": 2,
                "notice_month": "September",
                "date_of_process": "—",
                "name_of_employer": "HyperVerge",
                "employer_category": "CAT-1",
                "type_of_placement": "AEDP",
                "salary_lpa": "14.00",
                "selected": 0,
                "appeared": 220,
                "pct_age": "In Process",
            },
        ],
        is_draft=False,
    )
    PlacementRegisterEntry.objects.create(
        report=report,
        sr_no=1,
        branch="MCA-B",
        division="B",
        tnp_uid="25-MCAB50-27",
        student_name="Anuj Yadav",
        employer_visit_date="12/08/2026",
        employer_category="CAT-2",
        placement_type="HackwithInfy",
        employer_name="Infosys-DSE",
        salary_lpa=6.25,
        num_offers=1,
        campus_on_off="ON",
    )
    CompanyRecord.objects.create(
        report=report,
        company_name="HyperVerge",
        first_visit_year="2025",
        mnc_status="Indian Company",
        criteria_yes_no="Yes",
        technical_yes_no="Yes",
        batch_data={"2027": "In Process"},
        is_current_batch=True,
    )

    get_res = api_client.get("/api/reports/master-sheet/?batch=2027&program=MCA")
    assert get_res.status_code == 200
    assert get_res.data["count_mode"] == "manual"
    assert get_res.data["cohort_counts"]["admitted_final_year"] == 125
    assert len(get_res.data["rows"]) == 2
    drive_row = next(r for r in get_res.data["rows"] if r["employer_name"] == "HyperVerge")
    assert drive_row["placement_status"] == "In Process"
    assert drive_row["appeared"] == 220
    assert drive_row["first_visit_year"] == "2025"

    # Update HyperVerge appeared count & add a newly selected student -> manual cohort totals stay 125!
    updated_rows = get_res.data["rows"] + [
        {
            "uid": "25-MCAA10-27",
            "student_name": "Neha Joshi",
            "branch": "MCA-A",
            "division": "A",
            "batch": "2027",
            "consent": "Placement",
            "eligible": True,
            "employer_name": "HyperVerge",
            "placement_status": "Selected",
            "placement_type": "AEDP",
            "salary_lpa": 14.0,
            "visit_date": "18/10/2026",
            "appeared": 220,
        }
    ]

    save_res = api_client.post(
        "/api/reports/master-sheet/save/",
        data={
            "batch": "2027",
            "program": "MCA",
            "count_mode": "manual",
            "cohort_counts": get_res.data["cohort_counts"],
            "rows": updated_rows,
        },
        format="json",
    )
    assert save_res.status_code == 200, save_res.content
    assert save_res.data["report"]["admitted_final_year"] == 125
    assert save_res.data["report"]["statistics"]["students_placed"] == 2
    assert MasterSheetRow.objects.filter(report=report).count() == 3


def test_master_upload_populates_digital_mastersheet(api_client, make_user):
    api_client.force_login(make_user("staff"))

    csv_payload = (
        "UID,Student Name,Branch,Consent,Is KT,Employer Name,Placement Type,Salary LPA\n"
        "01-MECH01-27,Student One,MECH-A,Placement,No,Tata Motors,Regular,8.5\n"
        "02-MECH02-27,Student Two,MECH-B,Higher Studies,No,,,\n"
    ).encode("utf-8")

    init_res = api_client.post(
        "/api/reports/master-upload/init/",
        data={"file_name": "mech.csv", "file_size": len(csv_payload), "total_chunks": 1, "target_batch": "2027", "target_program": "MECH"},
        format="json",
    )
    assert init_res.status_code == 201
    job_id = init_res.data["id"]
    api_client.post(
        f"/api/reports/master-upload/{job_id}/chunk/0/",
        data={"chunk": SimpleUploadedFile("part_0.bin", csv_payload)},
        format="multipart",
    )
    comp_res = api_client.post(f"/api/reports/master-upload/{job_id}/complete/")
    assert comp_res.status_code == 200

    ms_res = api_client.get("/api/reports/master-sheet/?batch=2027&program=MECH")
    assert ms_res.status_code == 200
    assert ms_res.data["count_mode"] == "auto"
    assert len(ms_res.data["rows"]) == 2
    assert ms_res.data["rows"][0]["employer_name"] == "Tata Motors"
    assert ms_res.data["rows"][1]["opt_out"] is True
