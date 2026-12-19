"""End-to-end tests for multi-department Reports, Calculations, Chart Export, and <=500 MB Chunked Upload."""

from __future__ import annotations

import io
import json
from pathlib import Path

import openpyxl
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from reports.models import (
    CompanyRecord,
    MasterReportUploadJob,
    PhaseWiseReport,
    PlacementRegisterEntry,
    PlacementReport,
)
from tests import factories

pytestmark = pytest.mark.django_db


def _upload_bytes_chunked(
    api_client,
    file_name: str,
    payload: bytes,
    chunk_size: int,
    target_batch: str = "2027",
    target_program: str = "AUTO",
    import_mode: str = "replace",
):
    total_chunks = max(1, (len(payload) + chunk_size - 1) // chunk_size)
    init_res = api_client.post(
        "/api/reports/master-upload/init/",
        data={
            "file_name": file_name,
            "file_size": len(payload),
            "total_chunks": total_chunks,
            "target_batch": target_batch,
            "target_program": target_program,
            "import_mode": import_mode,
        },
        format="json",
    )
    assert init_res.status_code == 201, init_res.content
    job_id = init_res.data["id"]

    for idx in range(total_chunks):
        slice_bytes = payload[idx * chunk_size : (idx + 1) * chunk_size]
        chunk_file = SimpleUploadedFile(f"part_{idx}.bin", slice_bytes)
        res = api_client.post(
            f"/api/reports/master-upload/{job_id}/chunk/{idx}/",
            data={"chunk": chunk_file},
            format="multipart",
        )
        assert res.status_code == 200, res.content

    complete_res = api_client.post(f"/api/reports/master-upload/{job_id}/complete/")
    return complete_res, job_id


def test_report_permissions_enforce_rbac(api_client, make_user):
    # Anonymous cannot view options
    res = api_client.get("/api/reports/options/")
    assert res.status_code in (401, 403)

    # Student denied both read and write
    api_client.force_login(make_user("student"))
    assert api_client.get("/api/reports/options/").status_code == 403
    assert (
        api_client.post(
            "/api/reports/master-upload/init/",
            data={"file_name": "test.csv", "file_size": 100, "total_chunks": 1},
            format="json",
        ).status_code
        == 403
    )

    # Principal can read options, cannot upload/mutate
    api_client.force_login(make_user("principal"))
    assert api_client.get("/api/reports/options/").status_code == 200
    assert (
        api_client.post(
            "/api/reports/master-upload/init/",
            data={"file_name": "test.csv", "file_size": 100, "total_chunks": 1},
            format="json",
        ).status_code
        == 403
    )

    # Staff can read options & initialize uploads
    api_client.force_login(make_user("staff"))
    opt_res = api_client.get("/api/reports/options/")
    assert opt_res.status_code == 200
    codes = [d["code"] for d in opt_res.data["departments"]]
    assert {"MCA", "COMP", "IT", "AI&DS", "MECH", "ALL"}.issubset(codes)


def test_multi_department_chunked_csv_upload_and_calculations(api_client, make_user):
    api_client.force_login(make_user("staff"))

    # Synthetic multi-department master sheet with Consent, KTs, Offers, Dual Offer, Off-Campus, Multi-tier company
    csv_lines = [
        "UID,Student Name,Branch,Consent,Is KT,Employer Name,Placement Type,Salary LPA,Stipend,Employer Visit Date,Campus",
        # COMP cohort (5 students, 1 opt out, 1 KT not eligible, 2 placed incl. 1 dual offer, 1 unplaced)
        "0001-CMPN001-27,Student One,CMPN-A,Placement,No,Acme Tech - Prime,Regular,12.00,30000,15/08/2026,ON",
        "0001-CMPN001-27,Student One,CMPN-A,Placement,No,Beta Soft,Regular,6.00,,20/09/2026,ON",
        "0002-CMPN002-27,Student Two,COMP-B,Placement,No,Acme Tech - Ninja,Regular,4.00,,15/08/2026,ON",
        "0003-CMPN003-27,Student Three,CMPN-A,Higher Studies,No,,,,,",
        "0004-CMPN004-27,Student Four,COMP-A,Placement,Yes,Gamma Corp,Off-Campus,5.50,,10/01/2027,OFF",
        "0005-CMPN005-27,Student Five,CMPN-B,Placement,No,,,,,",
        # IT cohort (2 students, 1 placed)
        "0001-IT001-27,Student IT One,IT-A,Placement,No,Delta Labs,AEDP,8.00,25000,05/09/2026,ON",
        "0002-IT002-27,Student IT Two,IT-B,Placement,No,,,,,",
        # AI&DS cohort (1 placed)
        "0001-AIDS001-27,Student AI One,AI&DS,Placement,No,Omega AI,Regular,10.50,,18/10/2026,ON",
    ]
    payload = "\n".join(csv_lines).encode("utf-8")

    # Split into small chunks to verify multi-chunk reassembly
    complete_res, _job_id = _upload_bytes_chunked(
        api_client,
        file_name="master_placement_2027.csv",
        payload=payload,
        chunk_size=300,
        target_batch="2027",
        target_program="AUTO",
    )
    assert complete_res.status_code == 200, complete_res.content
    assert complete_res.data["status"] == "COMPLETED"

    generated = {d["program"]: d for d in complete_res.data["summary"]["departments_generated"]}
    assert {"COMP", "IT", "AI&DS"}.issubset(generated.keys())

    # Inspect COMP calculated report in detail
    comp_res = api_client.get("/api/reports/reports/by-batch/?batch=2027&program=COMP")
    assert comp_res.status_code == 200
    comp_data = comp_res.data
    assert comp_data["admitted_final_year"] == 5
    assert comp_data["opt_out"] == 1
    assert comp_data["interested"] == 4
    assert comp_data["eligible"] == 3
    assert comp_data["not_eligible"] == 1

    stats = comp_data["statistics"]
    # Student One (2 on-campus offers), Student Two (1 on-campus offer), Student Four (1 off-campus offer)
    assert stats["total_offers"] == 4
    assert stats["students_placed"] == 3  # Unique students placed (On+Off)
    assert stats["single_offers_on_campus"] == 2
    assert stats["dual_offer_students"] == 1
    assert stats["off_campus_unique"] == 1
    # Salaries: [12.0, 6.0, 4.0, 5.5]
    assert stats["salary"]["max"] == 12.0
    assert stats["salary"]["min"] == 4.0
    assert stats["salary"]["avg"] == 6.875
    assert stats["salary"]["median"] == 5.75
    # Acme Tech Prime + Ninja group into 1 company + Beta Soft = 2 on-campus companies
    assert stats["companies_visited"] >= 2

    # Register entries have dual_offer properly flagged on repeat offer
    reg_entries = comp_data["register_entries"]
    assert len(reg_entries) == 4
    dual_rows = [e for e in reg_entries if e["dual_offer"]]
    assert len(dual_rows) == 1

    # IT cohort remained isolated
    it_res = api_client.get("/api/reports/reports/by-batch/?batch=2027&program=IT")
    assert it_res.status_code == 200
    assert it_res.data["admitted_final_year"] == 2
    assert it_res.data["statistics"]["students_placed"] == 1


def test_chunked_4sheet_xlsx_upload_and_export_with_charts(api_client, make_user):
    api_client.force_login(make_user("staff"))

    # Construct synthetic 4-sheet official TCET Excel workbook in memory
    wb = openpyxl.Workbook()
    ws_rep = wb.active
    ws_rep.title = "Report"
    ws_rep["A1"] = "TCET Placement Data Analysis (2027 Batch) MECH"

    ws_pw = wb.create_sheet("phase wise")
    ws_pw["A1"] = "Phase wise comparison"

    ws_co = wb.create_sheet("List of Company")
    ws_co.append(["Sr No", "Name of the Company", "First Visit Year", "MNCs / Indian Company", "Criteria", "Technical", "2027"])
    ws_co.append([1, "Core Mech Industries", "2022", "Indian Company", "Yes", "Yes", "2"])

    ws_reg = wb.create_sheet("placement Rgister")
    ws_reg.append([
        "Sr. No", "Branch/Div", "UID", "Name of Student", "Employer Visit Date",
        "Employer Category", "Type of Placement", "Name of Employer",
        "Stipend offered", "Salary LPA", "Remark", "ON/OFF"
    ])
    ws_reg.append([1, "MECH-A", "0001-MECH001-27", "Mech Candidate A", "10/09/2026", "CAT-2", "Regular", "Core Mech Industries", "20000", 6.5, "Selected", "ON"])
    ws_reg.append([2, "MECH-B", "0002-MECH002-27", "Mech Candidate B", "11/09/2026", "CAT-2", "Regular", "Core Mech Industries", "", 6.5, "Selected", "ON"])

    buf = io.BytesIO()
    wb.save(buf)
    xlsx_bytes = buf.getvalue()

    complete_res, _ = _upload_bytes_chunked(
        api_client,
        file_name="MECH_Report_2027.xlsx",
        payload=xlsx_bytes,
        chunk_size=4096,
        target_batch="2027",
        target_program="MECH",
    )
    assert complete_res.status_code == 200, complete_res.content
    assert complete_res.data["status"] == "COMPLETED"

    mech_res = api_client.get("/api/reports/reports/by-batch/?batch=2027&program=MECH")
    assert mech_res.status_code == 200
    report_id = mech_res.data["id"]
    assert mech_res.data["statistics"]["students_placed"] == 2
    assert mech_res.data["statistics"]["salary"]["avg"] == 6.5
    assert len(mech_res.data["company_records"]) >= 1
    assert any(c["company_name"] == "Core Mech Industries" for c in mech_res.data["company_records"])

    # Verify recalculation preserves existing In-Process (0 selection) Phase-I drives while adding/deleting manual rows
    rep_obj = PlacementReport.objects.get(id=report_id)
    rep_obj.phase1_processes = [
        {
            "sr_no": 1,
            "notice_month": "August",
            "date_of_process": "10/09/2026",
            "name_of_employer": "Core Mech Industries",
            "employer_category": "CAT-2",
            "type_of_placement": "Regular",
            "salary_lpa": "6.50",
            "selected": 2,
            "appeared": 30,
            "pct_age": "6.67%",
        },
        {
            "sr_no": 2,
            "notice_month": "September",
            "date_of_process": "—",
            "name_of_employer": "InProcess Mech Corp",
            "employer_category": "CAT-1",
            "type_of_placement": "AEDP",
            "salary_lpa": "12.00",
            "selected": 0,
            "appeared": 55,
            "pct_age": "In Process",
        },
    ]
    rep_obj.save(update_fields=["phase1_processes"])

    recalc_res = api_client.post(f"/api/reports/reports/{report_id}/recalculate/", {"overwrite_phase1": True}, format="json")
    assert recalc_res.status_code == 200
    assert recalc_res.data["statistics"]["companies_visited"] == 2
    assert any(p["name_of_employer"] == "InProcess Mech Corp" and p["appeared"] == 55 for p in recalc_res.data["phase1_processes"])

    # Export .xlsx and verify 4 official sheets + 2 native BarCharts
    exp_res = api_client.get(f"/api/reports/reports/{report_id}/export-xlsx/")
    assert exp_res.status_code == 200
    assert "spreadsheetml" in exp_res["Content-Type"]

    exported_wb = openpyxl.load_workbook(io.BytesIO(exp_res.content))
    assert exported_wb.sheetnames == [
        "Report",
        "phase wise",
        "List of Company",
        "placement Rgister",
    ]
    assert len(exported_wb["Report"]._charts) == 2


def test_manual_single_entry_triggers_dual_offer_and_recalculation(api_client, make_user):
    api_client.force_login(make_user("staff"))

    rep_res = api_client.post(
        "/api/reports/reports/",
        data={
            "batch": "2027",
            "program": "AI&ML",
            "admitted_final_year": 60,
            "opt_out": 5,
            "interested": 55,
            "eligible": 50,
            "not_eligible": 5,
        },
        format="json",
    )
    assert rep_res.status_code == 201, rep_res.content
    report_id = rep_res.data["id"]

    # Add first single manual entry with sync=true
    e1 = api_client.post(
        f"/api/reports/reports/{report_id}/entries/?sync=true",
        data={
            "branch": "AI&ML-A",
            "tnp_uid": "0010-AIML010-27",
            "student_name": "Candidate Zero",
            "employer_visit_date": "12/08/2026",
            "employer_category": "CAT-2",
            "placement_type": "Regular",
            "employer_name": "VisionSoft",
            "salary_lpa": 7.5,
            "campus_on_off": "ON",
        },
        format="json",
    )
    assert e1.status_code == 201, e1.content
    assert e1.data["dual_offer"] is False

    # Add second single manual entry for same UID -> dual_offer auto-tagged & metrics rebuilt
    e2 = api_client.post(
        f"/api/reports/reports/{report_id}/entries/?sync=true",
        data={
            "branch": "AI&ML-A",
            "tnp_uid": "0010-AIML010-27",
            "student_name": "Candidate Zero",
            "employer_visit_date": "22/09/2026",
            "employer_category": "CAT-1",
            "placement_type": "Regular",
            "employer_name": "CloudNine",
            "salary_lpa": 14.5,
            "campus_on_off": "ON",
        },
        format="json",
    )
    assert e2.status_code == 201, e2.content
    assert e2.data["dual_offer"] is True

    refreshed = api_client.get(f"/api/reports/reports/{report_id}/")
    assert refreshed.status_code == 200
    assert refreshed.data["statistics"]["students_placed"] == 1
    assert refreshed.data["statistics"]["total_offers"] == 2
    assert refreshed.data["statistics"]["dual_offer_students"] == 1
    assert refreshed.data["statistics"]["salary"]["max"] == 14.5
    assert refreshed.data["statistics"]["salary"]["min"] == 7.5
    assert len(refreshed.data["phase1_processes"]) == 2
    assert PhaseWiseReport.objects.filter(report_id=report_id).count() == 3

    # Bulk phases & scoped companies persistence
    bulk_comp = api_client.post(
        f"/api/reports/reports/{report_id}/companies/bulk/",
        data={
            "companies": [
                {
                    "company_name": "VisionSoft",
                    "first_visit_year": "2024",
                    "mnc_status": "MNCs",
                    "criteria_yes_no": "Yes",
                    "technical_yes_no": "Yes",
                    "batch_data": {"2027": "1"},
                    "is_current_batch": True,
                }
            ]
        },
        format="json",
    )
    assert bulk_comp.status_code == 201
    scoped = api_client.get(f"/api/reports/companies/?report_id={report_id}")
    assert scoped.status_code == 200
    assert len(scoped.data) == 1
    assert scoped.data[0]["company_name"] == "VisionSoft"


def test_generate_report_from_portal_db(api_client, make_user):
    api_client.force_login(make_user("staff"))

    s_it = factories.StudentFactory(uid="0101-IT001-26", department="IT", batch="2026", consent="placement")
    s_comp = factories.StudentFactory(uid="0101-CMPN001-26", department="CMPN", batch="2026", consent="placement")
    comp = factories.CompanyRegistrationFactory(name="Portal Corp", batch="2026", departments="all", selected_departments=["IT", "CMPN"])
    job = factories.JobOfferFactory(form=comp, salary="9.5")
    factories.StudentOfferFactory(student=s_it, company=comp, job_offer=job, salary=9.5, status="offered")
    factories.StudentOfferFactory(student=s_comp, company=comp, job_offer=job, salary=9.5, status="offered")

    res_it = api_client.post(
        "/api/reports/generate-from-db/",
        data={"batch": "2026", "program": "IT"},
        format="json",
    )
    assert res_it.status_code == 200, res_it.content
    assert res_it.data["report"]["program"] == "IT"
    assert res_it.data["report"]["statistics"]["students_placed"] == 1

    res_all = api_client.post(
        "/api/reports/generate-from-db/",
        data={"batch": "2026", "program": "ALL"},
        format="json",
    )
    assert res_all.status_code == 200
    assert res_all.data["report"]["program"] == "ALL"
    assert res_all.data["report"]["statistics"]["students_placed"] == 2


def test_upload_rejects_bad_magic_and_oversize(api_client, make_user, settings, tmp_path):
    api_client.force_login(make_user("staff"))
    settings.MEDIA_ROOT = tmp_path

    # Reject > 500 MB
    oversize_res = api_client.post(
        "/api/reports/master-upload/init/",
        data={
            "file_name": "huge.xlsx",
            "file_size": 501 * 1024 * 1024,
            "total_chunks": 128,
        },
        format="json",
    )
    assert oversize_res.status_code == 400

    # Reject invalid magic signature disguised as .xlsx
    bad_payload = b"MZ\x90\x00not_a_real_xlsx_file"
    complete_res, job_id = _upload_bytes_chunked(
        api_client,
        file_name="malware.xlsx",
        payload=bad_payload,
        chunk_size=1024,
    )
    assert complete_res.status_code == 400
    job = MasterReportUploadJob.objects.get(pk=job_id)
    assert job.status == "FAILED"
    assert not (tmp_path / "tmp_master_uploads" / str(job_id)).exists()


def test_generate_report_from_portal_db_with_unoffered_drive_string_notice_date_and_nulls(api_client, make_user):
    """Regression: un-offered drives, string Notice.date, and nullable fields must not 500."""
    from student.models import StudentPlacementAppliedCompany

    api_client.force_login(make_user("staff"))

    s_it = factories.StudentFactory(uid="0101-IT009-27", department="IT", batch="2027", consent="placement")
    # Drive with 0 offers & string notice.date (as created by NoticeFactory / legacy rows)
    notice = factories.NoticeFactory(date="2026-09-15")
    unoffered_drive = factories.CompanyRegistrationFactory(
        name="InProcess Tech",
        batch="2027",
        departments="",
        selected_departments=["IT"],
        notice=notice,
    )
    job_open = factories.JobOfferFactory(form=unoffered_drive, salary="7.2")
    StudentPlacementAppliedCompany.objects.create(
        student=s_it,
        company=unoffered_drive,
        job_offer=job_open,
        interested=True,
    )

    # Offer with empty status and string offer_date
    comp_offer = factories.CompanyRegistrationFactory(
        name="Offered Corp",
        batch="2027",
        departments="all",
        selected_departments=[],
    )
    job_offer = factories.JobOfferFactory(form=comp_offer, salary="8.0")
    factories.StudentOfferFactory(
        student=s_it,
        company=comp_offer,
        job_offer=job_offer,
        salary=8.0,
        status="",
    )

    res = api_client.post(
        "/api/reports/generate-from-db/",
        data={"batch": "2027", "program": "IT"},
        format="json",
    )
    assert res.status_code == 200, res.content
    report_data = res.data["report"]
    assert report_data["program"] == "IT"
    assert len(report_data["phase1_processes"]) == 2
    in_proc = [p for p in report_data["phase1_processes"] if p["name_of_employer"] == "InProcess Tech"][0]
    assert in_proc["notice_month"] == "September"
    assert in_proc["date_of_process"] == "15/09/2026"
    assert in_proc["appeared"] == 1
    assert in_proc["pct_age"] == "In Process"


_HAS_2027_SEED = (
    Path(__file__).resolve().parents[1] / "reports" / "management" / "commands" / "seed_report_2027.py"
).exists()


@pytest.mark.skipif(not _HAS_2027_SEED, reason="Local 2027 seed script not checked into repo")
def test_seed_report_2027_populates_all_sheets():
    from django.core.management import call_command
    from reports.models import PlacementReport

    # Simulate production's empty 2027 MCA shell before seeding
    shell = PlacementReport.objects.create(batch="2027", program="MCA", admitted_final_year=0, phase1_processes=[])
    call_command("seed_report_2027")
    report = PlacementReport.objects.get(pk=shell.pk)
    assert report.admitted_final_year == 125
    assert report.opt_out == 4
    assert report.interested == 121
    assert report.eligible == 117
    assert report.register_entries.count() == 16
    assert report.company_records.count() == 22
    assert len(report.phase1_processes) == 26
    assert report.phase_reports.count() == 3

    # Re-running without --force preserves manual edits
    report.admitted_final_year = 130
    report.save(update_fields=["admitted_final_year"])
    call_command("seed_report_2027")
    report.refresh_from_db()
    assert report.admitted_final_year == 130


@pytest.mark.skipif(not _HAS_2027_SEED, reason="Local 2027 seed script not checked into repo")
def test_generate_report_from_portal_db_preserves_populated_report_when_portal_empty(api_client, make_user):
    from django.core.management import call_command

    api_client.force_login(make_user("staff"))
    call_command("seed_report_2027")

    res = api_client.post(
        "/api/reports/generate-from-db/",
        data={"batch": "2027", "program": "MCA"},
        format="json",
    )
    assert res.status_code == 400
    assert "preserved" in res.data["detail"].lower()
    from reports.models import PlacementReport
    assert PlacementReport.objects.get(batch="2027", program="MCA").admitted_final_year == 125
