"""Sprint 3 API tests for Centralized Notice Data Management (/api/notice-data/)."""

from datetime import date

import pytest
from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APIClient

from base.models import FacultyResponsibility
from institution.models import Batch, Department
from placements.models import Notice
from placements.models_registry import (
    DutyChartRecord,
    InfrastructureNoticeRecord,
    InternshipNoticeRecord,
    PlacementNoticeRecord,
    TrainingNoticeRecord,
)
from placements.notice_service import publish_notice_service, save_notice_draft

User = get_user_model()


def _make_user(email, role, full_name="Test User", is_superuser=False):
    if is_superuser:
        return User.objects.create_superuser(
            email=email, full_name=full_name, password="TestPassword123!", role=role
        )
    return User.objects.create_user(
        email=email, full_name=full_name, password="TestPassword123!", role=role
    )


@pytest.fixture
def seed_notices(db):
    Department.objects.get_or_create(code="COMP", defaults={"name": "Computer Engineering"})
    Department.objects.get_or_create(code="IT", defaults={"name": "Information Technology"})
    Batch.objects.get_or_create(code="2027", defaults={"name": "Batch 2027"})
    Batch.objects.get_or_create(code="2028", defaults={"name": "Batch 2028"})

    staff = _make_user("staff_api_ndm@tcetmumbai.in", "staff", "Staff Member")
    admin = _make_user("admin_api_ndm@tcetmumbai.in", "system_admin", "Sys Admin", is_superuser=True)
    student = _make_user("student_api_ndm@tcetmumbai.in", "student", "Student User")
    placement_off = _make_user("po_api_ndm@tcetmumbai.in", "placement_officer", "Placement Officer")
    internship_off = _make_user("io_api_ndm@tcetmumbai.in", "internship_officer", "Internship Officer")
    training_off = _make_user("to_api_ndm@tcetmumbai.in", "training_officer", "Training Officer")
    it_coord = _make_user("it_coord_api@tcetmumbai.in", "department_coordinator", "IT Coordinator")
    FacultyResponsibility.objects.create(user=it_coord, designation="Coordinator", department="IT")
    unassigned_coord = _make_user("no_dept_coord@tcetmumbai.in", "department_coordinator", "Unassigned Coord")

    # Placement 1: Cognitus (IT only, 2027)
    p1 = save_notice_draft(
        user=staff,
        draft_id=None,
        data={
            "notice_type": "Placement",
            "company_name": "Cognitus",
            "batch": "2027",
            "subject": "Cognitus Campus Drive 2027",
            "date": date(2026, 3, 10),
            "to": "Students of 2027 Batch (IT)",
            "intro": "Cognitus is hiring graduates.",
            "eligibility_criteria": "Min CGPA 7.0",
            "skill_required": "Python, SQL, Django",
            "location": "Mumbai",
            "deadline": date(2026, 3, 20),
            "table_data": [
                {"type": "Regular", "salary": "6 LPA", "position": "Python Developer"},
                {"type": "Regular", "salary": "5 LPA", "position": "Data Analyst"},
            ],
        },
    )
    publish_notice_service(user=staff, notice_id=p1.id, data={})

    # Placement 2: Infosys (COMP only, 2028)
    p2 = save_notice_draft(
        user=staff,
        draft_id=None,
        data={
            "notice_type": "Placement",
            "company_name": "Infosys",
            "batch": "2028",
            "subject": "Infosys Drive 2028",
            "date": date(2026, 4, 15),
            "to": "Students of 2028 Batch (COMP)",
            "intro": "Infosys campus recruitment.",
            "eligibility_criteria": "Min CGPA 6.5",
            "location": "Pune",
            "table_data": [{"type": "Regular", "salary": "4.5 LPA", "position": "Systems Engineer"}],
        },
    )
    publish_notice_service(user=staff, notice_id=p2.id, data={})

    # Internship
    i1 = save_notice_draft(
        user=staff,
        draft_id=None,
        data={
            "notice_type": "Internship",
            "company_name": "Acme Corp",
            "batch": "2027",
            "subject": "Acme Paid Internship",
            "date": date(2026, 3, 12),
            "to": "Students of 2027 Batch (IT, COMP)",
            "intro": "Internship drive.",
            "eligibility_criteria": "No active backlogs",
            "table_data": [{"type": "Internship", "salary": "20000", "position": "Backend Intern"}],
        },
    )
    publish_notice_service(user=staff, notice_id=i1.id, data={})

    # Training
    t1 = save_notice_draft(
        user=staff,
        draft_id=None,
        data={
            "notice_type": "Training",
            "subject": "Cloud Bootcamp",
            "date": date(2026, 3, 14),
            "to": "All students of 2027 batch",
            "organiser": "AWS Academy",
            "topic": "Cloud & DevOps Bootcamp",
            "session_date": "2026-03-25",
            "session_time": "10:00",
            "mode": "Offline",
            "reasons_to_attend": ["Hands-on labs"],
        },
    )
    publish_notice_service(user=staff, notice_id=t1.id, data={})

    # Infrastructure (COMP only)
    inf1 = save_notice_draft(
        user=staff,
        draft_id=None,
        data={
            "notice_type": "Infrastructure",
            "subject": "Lab Setup for COMP",
            "date": date(2026, 3, 18),
            "intro": "Need COMP lab.",
            "custom_data": {
                "formData": {
                    "subject": "COMP Lab Booking",
                    "department": "COMP",
                    "category": "Lab",
                    "venue": "Lab 301",
                    "tableRows": [{"particulars": "PCs", "requirements": "60 systems", "remarks": "Ubuntu"}],
                }
            },
        },
    )
    publish_notice_service(user=staff, notice_id=inf1.id, data={})

    # Duty Chart
    d1 = Notice.objects.create(
        notice_type="Duty Chart",
        sr_no="TCET/TNP/DC/API-01",
        subject="Duty Chart - Cognitus Drive",
        date=date(2026, 3, 19),
        intro="Faculty duties",
        location="Auditorium",
        status="DRAFT",
        created_by=staff,
        custom_data={
            "eventDates": ["2026-03-22"],
            "tableData": [
                {
                    "name": "Prof. IT Faculty",
                    "department": "IT",
                    "designation": "AP",
                    "roles": "Lab coordination",
                    "reportingTime": "08:30 AM",
                    "dutyDates": {"2026-03-22": True},
                }
            ],
        },
    )
    publish_notice_service(user=staff, notice_id=d1.id, data={})

    return {
        "staff": staff,
        "admin": admin,
        "student": student,
        "placement_off": placement_off,
        "internship_off": internship_off,
        "training_off": training_off,
        "it_coord": it_coord,
        "unassigned_coord": unassigned_coord,
        "p1": p1,
        "p2": p2,
        "i1": i1,
        "t1": t1,
        "inf1": inf1,
        "d1": d1,
    }


def _client_for(user=None):
    c = APIClient()
    if user is not None:
        c.force_authenticate(user=user)
    return c


@pytest.mark.django_db
def test_unauthenticated_and_student_denied(seed_notices):
    endpoints = [
        "/api/notice-data/overview/",
        "/api/notice-data/registers/placement/",
        "/api/notice-data/registers/internship/",
        "/api/notice-data/registers/training/",
        "/api/notice-data/registers/infrastructure/",
        "/api/notice-data/registers/duty-chart/",
        "/api/notice-data/sync-logs/",
        "/api/notice-data/audit-history/",
    ]
    anon = _client_for()
    stud = _client_for(seed_notices["student"])
    for ep in endpoints:
        assert anon.get(ep).status_code in (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN)
        assert stud.get(ep).status_code == status.HTTP_403_FORBIDDEN
    assert stud.post("/api/notice-data/resync/", {}).status_code == status.HTTP_403_FORBIDDEN


@pytest.mark.django_db
def test_role_isolation_for_officers(seed_notices):
    po = _client_for(seed_notices["placement_off"])
    assert po.get("/api/notice-data/registers/placement/").status_code == status.HTTP_200_OK
    assert po.get("/api/notice-data/registers/duty-chart/").status_code == status.HTTP_200_OK
    assert po.get("/api/notice-data/registers/internship/").status_code == status.HTTP_403_FORBIDDEN
    assert po.get("/api/notice-data/registers/training/").status_code == status.HTTP_403_FORBIDDEN
    assert po.get("/api/notice-data/registers/infrastructure/").status_code == status.HTTP_403_FORBIDDEN
    assert po.post("/api/notice-data/resync/", {}).status_code == status.HTTP_403_FORBIDDEN

    io = _client_for(seed_notices["internship_off"])
    assert io.get("/api/notice-data/registers/internship/").status_code == status.HTTP_200_OK
    assert io.get("/api/notice-data/registers/placement/").status_code == status.HTTP_403_FORBIDDEN

    to = _client_for(seed_notices["training_off"])
    assert to.get("/api/notice-data/registers/training/").status_code == status.HTTP_200_OK
    assert to.get("/api/notice-data/registers/placement/").status_code == status.HTTP_403_FORBIDDEN


@pytest.mark.django_db
def test_department_coordinator_scoping_and_fail_closed(seed_notices):
    it_client = _client_for(seed_notices["it_coord"])
    res = it_client.get("/api/notice-data/registers/placement/")
    assert res.status_code == status.HTTP_200_OK
    companies = [r["company_name"] for r in res.data["results"]]
    assert companies == ["Cognitus"]

    # COMP-only infrastructure notice is hidden from IT coordinator
    inf_res = it_client.get("/api/notice-data/registers/infrastructure/")
    assert inf_res.status_code == status.HTTP_200_OK
    assert inf_res.data["count"] == 0

    # Overview recent_notices must not leak COMP-only notice subjects
    ov = it_client.get("/api/notice-data/overview/")
    assert ov.status_code == status.HTTP_200_OK
    subjects = [n["subject"] for n in ov.data["recent_notices"]]
    assert "Cognitus Campus Drive 2027" in subjects
    assert "Infosys Drive 2028" not in subjects
    assert "Lab Setup for COMP" not in subjects

    # Sync logs denied for coordinators
    assert it_client.get("/api/notice-data/sync-logs/").status_code == status.HTTP_403_FORBIDDEN

    # Unassigned coordinator fails closed
    empty_client = _client_for(seed_notices["unassigned_coord"])
    assert empty_client.get("/api/notice-data/registers/placement/").data["count"] == 0
    assert empty_client.get("/api/notice-data/overview/").data["counts"]["placement_opportunities"] == 0


@pytest.mark.django_db
def test_search_filters_sorting_pagination_and_detail(seed_notices):
    staff = _client_for(seed_notices["staff"])

    # Overview dynamic counts
    ov = staff.get("/api/notice-data/overview/")
    assert ov.status_code == status.HTTP_200_OK
    assert ov.data["counts"]["placement_opportunities"] == 2
    assert ov.data["counts"]["placement_job_profiles"] == 3
    assert ov.data["counts"]["internship_opportunities"] == 1
    assert ov.data["counts"]["training_programs"] == 1
    assert ov.data["counts"]["infrastructure_notices"] == 1
    assert ov.data["counts"]["duty_assignments"] == 1

    # Search & filter placement
    r = staff.get("/api/notice-data/registers/placement/", {"q": "Python"})
    assert r.status_code == status.HTTP_200_OK
    assert r.data["count"] == 1
    assert r.data["results"][0]["company_name"] == "Cognitus"

    # Sort & invalid sort fallback
    s_asc = staff.get("/api/notice-data/registers/placement/", {"ordering": "company_name"})
    assert [x["company_name"] for x in s_asc.data["results"]] == ["Cognitus", "Infosys"]
    s_bad = staff.get("/api/notice-data/registers/placement/", {"ordering": "DROP_TABLE"})
    assert s_bad.status_code == status.HTTP_200_OK
    assert s_bad.data["count"] == 2

    # Pagination
    paged = staff.get("/api/notice-data/registers/placement/", {"page": 2, "page_size": 1})
    assert paged.data["count"] == 2
    assert paged.data["total_pages"] == 2
    assert paged.data["current_page"] == 2
    assert len(paged.data["results"]) == 1

    # Detail includes child job_profiles & audit_history
    rec_id = PlacementNoticeRecord.objects.get(notice=seed_notices["p1"]).id
    detail = staff.get(f"/api/notice-data/registers/placement/{rec_id}/")
    assert detail.status_code == status.HTTP_200_OK
    assert len(detail.data["job_profiles"]) == 2
    assert len(detail.data["audit_history"]) >= 1

    # Category-specific internship filter
    paid = staff.get("/api/notice-data/registers/internship/", {"is_paid": "true"})
    assert paid.data["count"] == 1
    unpaid = staff.get("/api/notice-data/registers/internship/", {"is_paid": "false"})
    assert unpaid.data["count"] == 0

    # Sync logs & audit history
    assert staff.get("/api/notice-data/sync-logs/").data["count"] >= 6
    assert staff.get("/api/notice-data/audit-history/").data["count"] >= 6


@pytest.mark.django_db
def test_admin_resync_endpoints(seed_notices):
    staff = _client_for(seed_notices["staff"])
    admin = _client_for(seed_notices["admin"])

    assert staff.post("/api/notice-data/resync/", {}).status_code == status.HTTP_403_FORBIDDEN
    assert staff.post(f"/api/notice-data/resync/{seed_notices['p1'].id}/", {}).status_code == status.HTTP_403_FORBIDDEN

    res_one = admin.post(f"/api/notice-data/resync/{seed_notices['p1'].id}/", {})
    assert res_one.status_code == status.HTTP_200_OK
    assert res_one.data["status"] == "SUCCESS"
    # No duplicate records created
    assert PlacementNoticeRecord.objects.filter(notice=seed_notices["p1"]).count() == 1

    res_all = admin.post("/api/notice-data/resync/", {})
    assert res_all.status_code == status.HTTP_200_OK
    assert res_all.data["stats"]["success"] >= 6
    assert res_all.data["stats"]["failed"] == 0
    assert InternshipNoticeRecord.objects.count() == 1
    assert TrainingNoticeRecord.objects.count() == 1
    assert InfrastructureNoticeRecord.objects.count() == 1
    assert DutyChartRecord.objects.count() == 1
    assert Notice.objects.filter(status="PUBLISHED").count() == 6
