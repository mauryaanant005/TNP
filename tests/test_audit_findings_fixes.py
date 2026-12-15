"""Targeted verification tests for the TnP Portal Audit Findings fixes."""

import pytest
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from base.models import User
from placements.models import Notice
from placements.services import placement_dashboard
from student.models import Student


@pytest.fixture
def training_officer(db):
    return User.objects.create_user(
        email="training_officer_audit@tcetmumbai.in",
        password="TestPassword@123",
        role="training_officer",
        full_name="Training Officer Audit",
    )


@pytest.fixture
def other_training_officer(db):
    return User.objects.create_user(
        email="training_officer_other@tcetmumbai.in",
        password="TestPassword@123",
        role="training_officer",
        full_name="Other Training Officer",
    )


@pytest.fixture
def placement_officer(db):
    return User.objects.create_user(
        email="placement_officer_audit@tcetmumbai.in",
        password="TestPassword@123",
        role="placement_officer",
        full_name="Placement Officer Audit",
    )


@pytest.fixture
def other_placement_officer(db):
    return User.objects.create_user(
        email="placement_officer_other@tcetmumbai.in",
        password="TestPassword@123",
        role="placement_officer",
        full_name="Other Placement Officer",
    )


@pytest.fixture
def internship_officer(db):
    return User.objects.create_user(
        email="internship_officer_audit@tcetmumbai.in",
        password="TestPassword@123",
        role="internship_officer",
        full_name="Internship Officer Audit",
    )


@pytest.fixture
def other_internship_officer(db):
    return User.objects.create_user(
        email="internship_officer_other@tcetmumbai.in",
        password="TestPassword@123",
        role="internship_officer",
        full_name="Other Internship Officer",
    )


@pytest.fixture
def student_user(db):
    return User.objects.create_user(
        email="student_audit@tcetmumbai.in",
        password="TestPassword@123",
        role="student",
        full_name="Student Audit",
    )


@pytest.mark.django_db
class TestTrainingOfficerFixes:
    def test_session_date_and_time_reject_alphabetic_and_invalid_values(self, training_officer):
        client = APIClient()
        client.force_authenticate(user=training_officer)

        bad_date_payload = {
            "notice_type": "Training",
            "subject": "AI Workshop",
            "date": "2026-10-16",
            "session_date": "October Twenty Two",
            "session_time": "17:00",
        }
        res_bad_date = client.post(reverse("placement-notice-drafts"), bad_date_payload, format="json")
        assert res_bad_date.status_code == status.HTTP_400_BAD_REQUEST
        assert "session_date" in res_bad_date.json()

        bad_time_payload = {
            "notice_type": "Training",
            "subject": "AI Workshop",
            "date": "2026-10-16",
            "session_date": "2026-10-22",
            "session_time": "five pm",
        }
        res_bad_time = client.post(reverse("placement-notice-drafts"), bad_time_payload, format="json")
        assert res_bad_time.status_code == status.HTTP_400_BAD_REQUEST
        assert "session_time" in res_bad_time.json()

    def test_training_draft_lifecycle_persistence_and_rbac(
        self, training_officer, other_training_officer
    ):
        client = APIClient()
        client.force_authenticate(user=training_officer)

        payload = {
            "notice_type": "Training",
            "sr_no": "TCET/T&P/TRG/2026/TRG-010",
            "date": "2026-10-16",
            "to": "All Concerned students of 2027 batch",
            "subject": "Registrations for Free TCS iON Jobinar",
            "eligibility_criteria": "B.E / B.Tech",
            "organiser": "TCS iON",
            "topic": "AI Agents",
            "session_date": "2026-10-22",
            "session_time": "17:00",
            "mode": "Online",
            "reasons_to_attend": ["Hands-on demos"],
        }
        create_res = client.post(reverse("placement-notice-drafts"), payload, format="json")
        assert create_res.status_code == status.HTTP_201_CREATED
        draft_id = create_res.json()["notice"]["id"]

        # Update existing draft without duplicating
        payload["id"] = draft_id
        payload["topic"] = "AI Agents Updated"
        update_res = client.post(reverse("placement-notice-drafts"), payload, format="json")
        assert update_res.status_code == status.HTTP_200_OK
        assert Notice.objects.filter(notice_type="Training", created_by=training_officer).count() == 1

        # Simulate re-login with fresh client
        fresh_client = APIClient()
        assert fresh_client.login(email=training_officer.email, password="TestPassword@123")
        list_res = fresh_client.get(reverse("placement-notice-drafts"), {"type": "Training"})
        assert list_res.status_code == status.HTTP_200_OK
        drafts = list_res.json()
        assert len(drafts) == 1
        assert drafts[0]["topic"] == "AI Agents Updated"
        assert drafts[0]["session_date"] == "2026-10-22"
        assert drafts[0]["session_time"] == "17:00"

        # Training officer cannot read Placement drafts
        denied_type = fresh_client.get(reverse("placement-notice-drafts"), {"type": "Placement"})
        assert denied_type.status_code == status.HTTP_403_FORBIDDEN

        # Another training officer cannot read this user's private draft
        other_client = APIClient()
        other_client.force_authenticate(user=other_training_officer)
        idor_res = other_client.get(reverse("placement-notice-draft-detail", kwargs={"pk": draft_id}))
        assert idor_res.status_code == status.HTTP_403_FORBIDDEN


@pytest.mark.django_db
class TestPlacementOfficerFixes:
    def test_department_performance_strips_blank_and_whitespace_labels(self):
        u1 = User.objects.create_user(email="s1@tcetmumbai.in", password="p", role="student", full_name="S1")
        u2 = User.objects.create_user(email="s2@tcetmumbai.in", password="p", role="student", full_name="S2")
        Student.objects.create(uid="U1", user=u1, batch="2027", department="  COMP-A  ")
        Student.objects.create(uid="U2", user=u2, batch="2027", department="   ")

        dashboard = placement_dashboard("2027")
        dept_names = {row["department"] for row in dashboard["departmentPerformance"]}
        assert dept_names == {"COMP-A", "Unknown"}

    def test_duty_chart_date_time_validation_and_persistence_and_rbac(
        self, placement_officer, other_placement_officer, student_user
    ):
        # Student denied
        student_client = APIClient()
        student_client.force_authenticate(user=student_user)
        assert student_client.get(reverse("duty-chart-drafts")).status_code == status.HTTP_403_FORBIDDEN

        client = APIClient()
        client.force_authenticate(user=placement_officer)

        # Invalid alphabetic event date
        bad_event_date = client.post(
            reverse("duty-chart-drafts"),
            {
                "status": "DRAFT",
                "formData": {"srNo": "TCET/T&P/DC 47 of 2026", "date": "2026-10-16", "subject": "DC", "eventDates": ["10th Sep"]},
                "eventDates": ["10th Sep"],
                "tableData": [],
            },
            format="json",
        )
        assert bad_event_date.status_code == status.HTTP_400_BAD_REQUEST

        # Invalid alphabetic reporting time
        bad_time = client.post(
            reverse("duty-chart-drafts"),
            {
                "status": "DRAFT",
                "formData": {"srNo": "TCET/T&P/DC 47 of 2026", "date": "2026-10-16", "subject": "DC", "eventDates": ["2026-10-20"]},
                "eventDates": ["2026-10-20"],
                "tableData": [{"srNo": 1, "name": "Prof A", "reportingTime": "morning"}],
            },
            format="json",
        )
        assert bad_time.status_code == status.HTTP_400_BAD_REQUEST

        # Valid save + update without duplicates
        valid_payload = {
            "status": "DRAFT",
            "formData": {
                "srNo": "TCET/T&P/DC 47 of 2026",
                "date": "2026-10-16",
                "to": "All Faculty",
                "subject": "Campus Drive Duty Chart",
                "intro": "Duty schedule",
                "eventDates": ["2026-10-20"],
                "notes": ["Be on time"],
            },
            "eventDates": ["2026-10-20"],
            "tableData": [{"srNo": 1, "name": "Prof A", "reportingTime": "09:30", "roles": "Discipline"}],
        }
        res_create = client.post(reverse("duty-chart-drafts"), valid_payload, format="json")
        assert res_create.status_code == status.HTTP_201_CREATED
        dc_id = res_create.json()["id"]

        valid_payload["id"] = dc_id
        valid_payload["formData"]["subject"] = "Campus Drive Duty Chart Updated"
        res_update = client.post(reverse("duty-chart-drafts"), valid_payload, format="json")
        assert res_update.status_code == status.HTTP_200_OK
        assert Notice.objects.filter(notice_type="Duty Chart", created_by=placement_officer).count() == 1

        # Re-login retrieval
        fresh_client = APIClient()
        assert fresh_client.login(email=placement_officer.email, password="TestPassword@123")
        res_list = fresh_client.get(reverse("duty-chart-drafts"))
        assert res_list.status_code == status.HTTP_200_OK
        assert len(res_list.json()) == 1
        assert res_list.json()[0]["subject"] == "Campus Drive Duty Chart Updated"

        # Another placement officer cannot access or delete
        other_client = APIClient()
        other_client.force_authenticate(user=other_placement_officer)
        assert other_client.get(reverse("duty-chart-draft-detail", kwargs={"pk": dc_id})).status_code == status.HTTP_403_FORBIDDEN
        assert other_client.delete(reverse("duty-chart-draft-detail", kwargs={"pk": dc_id})).status_code == status.HTTP_403_FORBIDDEN


@pytest.mark.django_db
class TestInternshipOfficerFixes:
    def test_stipend_numeric_validation_and_draft_persistence_and_rbac(
        self, internship_officer, other_internship_officer
    ):
        client = APIClient()
        client.force_authenticate(user=internship_officer)

        # Alphabetic stipend rejected
        bad_stipend_payload = {
            "notice_type": "Internship",
            "subject": "Internship Drive - Acme",
            "date": "2026-10-16",
            "table_data": [{"type": "Internship", "salary": "Twenty Thousand", "position": "SDE Intern"}],
        }
        res_bad = client.post(reverse("placement-notice-drafts"), bad_stipend_payload, format="json")
        assert res_bad.status_code == status.HTTP_400_BAD_REQUEST
        assert "table_data" in res_bad.json()

        # Valid numeric stipend saved & updated without duplicates
        valid_payload = {
            "notice_type": "Internship",
            "sr_no": "TCET/T&P/INT/2026/INT-015",
            "company_name": "Acme Corp",
            "subject": "Campus Internship Drive - Acme Corp",
            "date": "2026-10-16",
            "to": "All concerned students",
            "table_data": [{"type": "Internship", "salary": "25000", "position": "SDE Intern"}],
        }
        res_create = client.post(reverse("placement-notice-drafts"), valid_payload, format="json")
        assert res_create.status_code == status.HTTP_201_CREATED
        draft_id = res_create.json()["notice"]["id"]

        valid_payload["id"] = draft_id
        valid_payload["table_data"][0]["salary"] = "30000"
        res_update = client.post(reverse("placement-notice-drafts"), valid_payload, format="json")
        assert res_update.status_code == status.HTTP_200_OK
        assert Notice.objects.filter(notice_type="Internship", created_by=internship_officer).count() == 1

        # Re-login retrieval
        fresh_client = APIClient()
        assert fresh_client.login(email=internship_officer.email, password="TestPassword@123")
        res_list = fresh_client.get(reverse("placement-notice-drafts"), {"type": "Internship"})
        assert res_list.status_code == status.HTTP_200_OK
        drafts = res_list.json()
        assert len(drafts) == 1
        assert drafts[0]["company_name"] == "Acme Corp"
        assert drafts[0]["table_data"][0]["salary"] == "30000"

        # Internship officer cannot read Training or Placement drafts
        assert fresh_client.get(reverse("placement-notice-drafts"), {"type": "Training"}).status_code == status.HTTP_403_FORBIDDEN

        # Other internship officer cannot read/delete
        other_client = APIClient()
        other_client.force_authenticate(user=other_internship_officer)
        assert other_client.get(reverse("placement-notice-draft-detail", kwargs={"pk": draft_id})).status_code == status.HTTP_403_FORBIDDEN
