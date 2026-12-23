"""Sprint 4 tests for Notice Data Management analytics and Excel/CSV exports."""

from datetime import date
import csv
import io

import openpyxl
import pytest
from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APIClient

from base.models import FacultyResponsibility
from institution.models import Batch, Department
from placements.models import Notice
from placements.notice_service import publish_notice_service, save_notice_draft

User = get_user_model()


def _client_for(user):
    c = APIClient()
    c.force_authenticate(user=user)
    return c


@pytest.fixture
def analytics_data(db):
    Department.objects.get_or_create(code="COMP", defaults={"name": "Computer Engineering"})
    Department.objects.get_or_create(code="IT", defaults={"name": "Information Technology"})
    Batch.objects.get_or_create(code="2027", defaults={"name": "Batch 2027"})
    Batch.objects.get_or_create(code="2028", defaults={"name": "Batch 2028"})

    staff = User.objects.create_user(
        email="staff_s4@tcetmumbai.in", full_name="Staff S4", role="staff", password="TestPassword123!"
    )
    student = User.objects.create_user(
        email="stud_s4@tcetmumbai.in", full_name="Stud S4", role="student", password="TestPassword123!"
    )
    po = User.objects.create_user(
        email="po_s4@tcetmumbai.in", full_name="PO S4", role="placement_officer", password="TestPassword123!"
    )
    it_coord = User.objects.create_user(
        email="it_s4@tcetmumbai.in", full_name="IT Coord S4", role="department_coordinator", password="TestPassword123!"
    )
    FacultyResponsibility.objects.create(user=it_coord, designation="Coordinator", department="IT")

    # Placement 1: 2 profiles with CTC + 1 missing CTC + formula-injection test name
    p1 = save_notice_draft(
        user=staff,
        draft_id=None,
        data={
            "notice_type": "Placement",
            "company_name": "=Cognitus",
            "batch": "2027",
            "subject": "Cognitus Drive",
            "date": date(2026, 5, 1),
            "to": "Students of 2027 Batch (IT, COMP)",
            "intro": "Drive intro",
            "eligibility_criteria": "Min CGPA 7.0",
            "skill_required": "py, sql",
            "table_data": [
                {"type": "Regular", "salary": "6 LPA", "position": "Python Developer"},
                {"type": "Regular", "salary": "10 LPA", "position": "Java Developer"},
                {"type": "Regular", "salary": "As per norms", "position": "Data Analyst"},
            ],
        },
    )
    publish_notice_service(user=staff, notice_id=p1.id, data={})

    # Placement 2: COMP only, 2028
    p2 = save_notice_draft(
        user=staff,
        draft_id=None,
        data={
            "notice_type": "Placement",
            "company_name": "Infosys",
            "batch": "2028",
            "subject": "Infosys Drive",
            "date": date(2026, 5, 2),
            "to": "Students of 2028 Batch (COMP)",
            "intro": "Infosys intro",
            "eligibility_criteria": "Min CGPA 6.5",
            "skill_required": "Python, React",
            "table_data": [{"type": "Regular", "salary": "4 LPA", "position": "Python Developer"}],
        },
    )
    publish_notice_service(user=staff, notice_id=p2.id, data={})

    # Internship: 1 paid, 1 unpaid
    i1 = save_notice_draft(
        user=staff,
        draft_id=None,
        data={
            "notice_type": "Internship",
            "company_name": "Acme Labs",
            "batch": "2027",
            "subject": "Acme Internship",
            "date": date(2026, 5, 3),
            "to": "Students of 2027 Batch (IT)",
            "intro": "Intern intro",
            "eligibility_criteria": "No backlogs",
            "table_data": [
                {"type": "Internship", "salary": "25000", "position": "Backend Intern"},
                {"type": "Internship", "salary": "0", "position": "Research Intern"},
            ],
        },
    )
    publish_notice_service(user=staff, notice_id=i1.id, data={})

    # Training
    t1 = save_notice_draft(
        user=staff,
        draft_id=None,
        data={
            "notice_type": "Training",
            "subject": "System Design Workshop",
            "date": date(2026, 5, 4),
            "to": "All students of 2027 batch",
            "organiser": "TCET Cell",
            "topic": "System Design",
            "session_date": "2026-05-10",
            "mode": "Offline",
        },
    )
    publish_notice_service(user=staff, notice_id=t1.id, data={})

    # Infrastructure
    inf1 = save_notice_draft(
        user=staff,
        draft_id=None,
        data={
            "notice_type": "Infrastructure",
            "subject": "Seminar Hall Setup",
            "date": date(2026, 5, 5),
            "intro": "Need setup",
            "custom_data": {
                "formData": {
                    "subject": "Seminar Hall Setup",
                    "venue": "Seminar Hall A",
                    "category": "Auditorium",
                    "tableRows": [{"particulars": "ICT", "requirements": "2 mics", "remarks": "Test"}],
                }
            },
        },
    )
    publish_notice_service(user=staff, notice_id=inf1.id, data={})

    # Duty Chart
    d1 = Notice.objects.create(
        notice_type="Duty Chart",
        sr_no="TCET/TNP/DC/S4-01",
        subject="Duty Chart S4",
        date=date(2026, 5, 6),
        intro="Duties",
        location="Lab 101",
        status="DRAFT",
        created_by=staff,
        custom_data={
            "eventDates": ["2026-05-12"],
            "tableData": [
                {
                    "name": "Prof. A",
                    "department": "IT",
                    "designation": "AP",
                    "roles": "Invigilation",
                    "reportingTime": "09:00",
                    "dutyDates": {"2026-05-12": True},
                }
            ],
        },
    )
    publish_notice_service(user=staff, notice_id=d1.id, data={})

    return {"staff": staff, "student": student, "po": po, "it_coord": it_coord}


@pytest.mark.django_db
def test_placement_analytics_excludes_null_ctc_and_normalizes_skills(analytics_data):
    staff = _client_for(analytics_data["staff"])
    res = staff.get("/api/notice-data/analytics/placement/")
    assert res.status_code == status.HTTP_200_OK
    d = res.data

    # 3 non-null CTC values: 4, 6, 10 -> avg=6.67, median=6.0; 1 missing CTC excluded!
    assert d["summary"]["total_notices"] == 2
    assert d["summary"]["total_job_profiles"] == 4
    assert d["ctc_stats"]["count_with_ctc"] == 3
    assert d["ctc_stats"]["count_missing_ctc"] == 1
    assert d["ctc_stats"]["min_lpa"] == 4.0
    assert d["ctc_stats"]["max_lpa"] == 10.0
    assert d["ctc_stats"]["median_lpa"] == 6.0
    assert d["ctc_stats"]["avg_lpa"] == 6.67

    # Normalized skill tag ("py" merged with "Python")
    skills_map = {s["skill"]: s["count"] for s in d["skills"]}
    assert skills_map["Python"] == 2

    # Explicit disclaimer
    assert "not actual student placements" in d["scope_note"].lower()

    # Student denied
    assert _client_for(analytics_data["student"]).get("/api/notice-data/analytics/placement/").status_code == status.HTTP_403_FORBIDDEN


@pytest.mark.django_db
def test_other_four_analytics_and_rbac(analytics_data):
    staff = _client_for(analytics_data["staff"])
    po = _client_for(analytics_data["po"])

    # Internship analytics
    int_res = staff.get("/api/notice-data/analytics/internship/")
    assert int_res.status_code == status.HTTP_200_OK
    assert int_res.data["summary"]["paid_offers"] == 1
    assert int_res.data["summary"]["unpaid_offers"] == 1
    assert po.get("/api/notice-data/analytics/internship/").status_code == status.HTTP_403_FORBIDDEN

    # Training
    trg_res = staff.get("/api/notice-data/analytics/training/")
    assert trg_res.status_code == status.HTTP_200_OK
    assert trg_res.data["summary"]["total_programs"] == 1

    # Infrastructure
    inf_res = staff.get("/api/notice-data/analytics/infrastructure/")
    assert inf_res.status_code == status.HTTP_200_OK
    assert inf_res.data["summary"]["total_notices"] == 1
    assert inf_res.data["summary"]["total_items"] == 1

    # Duty Chart
    dc_res = staff.get("/api/notice-data/analytics/duty-chart/")
    assert dc_res.status_code == status.HTTP_200_OK
    assert dc_res.data["summary"]["total_assignments"] == 1
    assert dc_res.data["summary"]["unique_faculty"] == 1


@pytest.mark.django_db
def test_excel_and_csv_exports_and_formula_guard(analytics_data):
    staff = _client_for(analytics_data["staff"])
    stud = _client_for(analytics_data["student"])
    it_coord = _client_for(analytics_data["it_coord"])

    # Auth & validation
    assert stud.get("/api/notice-data/registers/placement/export/").status_code == status.HTTP_403_FORBIDDEN
    assert staff.get("/api/notice-data/registers/placement/export/?export_format=pdf").status_code == status.HTTP_400_BAD_REQUEST
    assert staff.get("/api/notice-data/registers/unknown/export/").status_code == status.HTTP_404_NOT_FOUND

    # Placement CSV export: 1 row per job profile (4 total rows + 1 header), formula sanitized
    csv_res = staff.get("/api/notice-data/registers/placement/export/?export_format=csv")
    assert csv_res.status_code == status.HTTP_200_OK
    text = csv_res.content.decode("utf-8-sig")
    rows = list(csv.reader(io.StringIO(text)))
    assert len(rows) == 5  # header + 4 profiles
    companies = [r[2] for r in rows[1:]]
    assert "'=Cognitus" in companies  # formula injection neutralized

    # Placement XLSX export filtered by department via IT coordinator
    xlsx_res = it_coord.get("/api/notice-data/registers/placement/export/?export_format=xlsx")
    assert xlsx_res.status_code == status.HTTP_200_OK
    assert "spreadsheetml" in xlsx_res["Content-Type"]
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_res.content))
    ws = wb.active
    assert ws.max_row == 4  # header + 3 Cognitus profiles (Infosys COMP-only excluded)

    # Confirm missing CTC cell is empty (not 0)
    data_analyst_rows = [
        [ws.cell(r, c).value for c in range(1, ws.max_column + 1)]
        for r in range(2, ws.max_row + 1)
        if ws.cell(r, 7).value == "Data Analyst"
    ]
    assert len(data_analyst_rows) == 1
    assert data_analyst_rows[0][11] in (None, "")  # CTC Avg (LPA) column

    # Confirm Created By uses user's full name (not email)
    headers = [ws.cell(1, c).value for c in range(1, ws.max_column + 1)]
    created_by_col = headers.index("Created By") + 1
    assert ws.cell(2, created_by_col).value == "Staff S4"

    # Smoke check remaining 4 register exports return 200
    for slug in ("internship", "training", "infrastructure", "duty-chart"):
        r = staff.get(f"/api/notice-data/registers/{slug}/export/?export_format=xlsx")
        assert r.status_code == status.HTTP_200_OK


@pytest.mark.django_db
def test_analytics_excel_and_csv_exports_include_native_charts(analytics_data):
    staff = _client_for(analytics_data["staff"])
    stud = _client_for(analytics_data["student"])

    assert stud.get("/api/notice-data/analytics/placement/export/").status_code == status.HTTP_403_FORBIDDEN
    assert staff.get("/api/notice-data/analytics/placement/export/?export_format=pdf").status_code == status.HTTP_400_BAD_REQUEST
    assert staff.get("/api/notice-data/analytics/unknown/export/").status_code == status.HTTP_404_NOT_FOUND

    # Placement Analytics Excel must contain multiple sheets & native Excel charts
    res = staff.get("/api/notice-data/analytics/placement/export/?export_format=xlsx")
    assert res.status_code == status.HTTP_200_OK
    assert "spreadsheetml" in res["Content-Type"]
    wb = openpyxl.load_workbook(io.BytesIO(res.content))
    assert "Summary & KPIs" in wb.sheetnames
    assert "Job Profiles" in wb.sheetnames
    assert "Departments" in wb.sheetnames
    assert "Batches" in wb.sheetnames
    assert "Skills" in wb.sheetnames
    assert "Companies" in wb.sheetnames
    total_charts = sum(len(wb[name]._charts) for name in wb.sheetnames)
    assert total_charts >= 4

    # Internship / Training / Infrastructure / Duty Chart analytics exports
    for slug in ("internship", "training", "infrastructure", "duty-chart"):
        r = staff.get(f"/api/notice-data/analytics/{slug}/export/?export_format=xlsx")
        assert r.status_code == status.HTTP_200_OK
        wb_other = openpyxl.load_workbook(io.BytesIO(r.content))
        assert sum(len(wb_other[name]._charts) for name in wb_other.sheetnames) >= 1

    # CSV export
    csv_r = staff.get("/api/notice-data/analytics/placement/export/?export_format=csv")
    assert csv_r.status_code == status.HTTP_200_OK
    text = csv_r.content.decode("utf-8-sig")
    assert "TCET Placement Analytics Export" in text
    assert "Job Profiles" in text
