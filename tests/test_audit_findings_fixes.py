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

    def test_internship_serial_format_annual_reset_and_role_validation(self, internship_officer):
        from datetime import date
        from placements.notice_service import generate_next_serial_number

        client = APIClient()
        client.force_authenticate(user=internship_officer)

        # Starts at 1 for a fresh year in format: TCET/T&P/INT {n} of {year}
        assert generate_next_serial_number("Internship", target_date=date(2031, 1, 5)) == "TCET/T&P/INT 1 of 2031"

        # Save draft in 2031 without explicit sr_no -> gets TCET/T&P/INT 1 of 2031
        payload_1 = {
            "notice_type": "Internship",
            "company_name": "DP Infra",
            "batch": "2028",
            "subject": "Registrations for Internship Drive by DP Infra",
            "date": "2031-01-10",
            "to": "All concerned student of the 2028 batch",
            "table_data": [{"type": "Internship", "salary": "15000", "position": "Junior Site Engineer"}],
            "college_registration_link": "https://forms.gle/example",
            "custom_data": {
                "eligible_branches": ["CIVIL"],
                "deadline_time": "10:00",
                "company_website": "https://dpinfra.net/",
                "roles_data": [
                    {
                        "designation": "Junior Site Engineer",
                        "eligible_branches": ["CIVIL"],
                        "skills": "Site supervision",
                        "roles_responsibilities": "Assist senior engineers",
                        "stipend": "15000",
                        "duration_value": "1",
                        "duration_unit": "Month",
                    }
                ],
            },
        }
        res1 = client.post(reverse("placement-notice-drafts"), payload_1, format="json")
        assert res1.status_code == status.HTTP_201_CREATED
        draft1_id = res1.json()["notice"]["id"]
        assert res1.json()["notice"]["sr_no"] == "TCET/T&P/INT 1 of 2031"

        # Blank stipend, "Not Specified", and "Unpaid" are accepted
        for idx_s, valid_stipend in enumerate(("", "Not Specified", "Unpaid")):
            ok_stip = {
                **payload_1,
                "table_data": [{"type": "Internship", "salary": "Unpaid" if valid_stipend == "Unpaid" else "", "position": "Junior Site Engineer"}],
                "custom_data": {
                    **payload_1["custom_data"],
                    "roles_data": [{**payload_1["custom_data"]["roles_data"][0], "stipend": valid_stipend}],
                },
            }
            assert client.post(reverse("placement-notice-drafts"), ok_stip, format="json").status_code == status.HTTP_201_CREATED

        # Invalid alphabetic garbage and negative stipends are still rejected
        for invalid_stipend in ("abc", "-500"):
            bad_stip = {
                **payload_1,
                "table_data": [{"type": "Internship", "salary": invalid_stipend, "position": "Junior Site Engineer"}],
            }
            assert client.post(reverse("placement-notice-drafts"), bad_stip, format="json").status_code == status.HTTP_400_BAD_REQUEST

        # Next new notice in 2031 increments to 5 (after res1 and 3 valid stipend drafts); 2032 resets to 1
        assert generate_next_serial_number("Internship", target_date=date(2031, 2, 1)) == "TCET/T&P/INT 5 of 2031"
        assert generate_next_serial_number("Internship", target_date=date(2032, 1, 1)) == "TCET/T&P/INT 1 of 2032"

        # Updating existing draft preserves its serial number
        payload_1["id"] = draft1_id
        payload_1["sr_no"] = ""
        res1_upd = client.post(reverse("placement-notice-drafts"), payload_1, format="json")
        assert res1_upd.status_code == status.HTTP_200_OK
        assert res1_upd.json()["notice"]["sr_no"] == "TCET/T&P/INT 1 of 2031"

        # Legacy serial number is respected when incrementing
        Notice.objects.create(
            sr_no="TCET/T&P/INT/2031/INT-010",
            notice_type="Internship",
            status="DRAFT",
            subject="Legacy Internship",
            date=date(2031, 3, 1),
            created_by=internship_officer,
        )
        assert generate_next_serial_number("Internship", target_date=date(2031, 3, 2)) == "TCET/T&P/INT 11 of 2031"

        # Reject invalid URL
        bad_url = dict(payload_1)
        bad_url.pop("id", None)
        bad_url["college_registration_link"] = "not-a-url"
        assert client.post(reverse("placement-notice-drafts"), bad_url, format="json").status_code == status.HTTP_400_BAD_REQUEST

        # Reject non-positive duration
        bad_dur = {
            **payload_1,
            "custom_data": {
                **payload_1["custom_data"],
                "roles_data": [{**payload_1["custom_data"]["roles_data"][0], "duration_value": "-2"}],
            },
        }
        bad_dur.pop("id", None)
        assert client.post(reverse("placement-notice-drafts"), bad_dur, format="json").status_code == status.HTTP_400_BAD_REQUEST

        # Reject invalid deadline time
        bad_time = {
            **payload_1,
            "custom_data": {**payload_1["custom_data"], "deadline_time": "25:99"},
        }
        bad_time.pop("id", None)
        assert client.post(reverse("placement-notice-drafts"), bad_time, format="json").status_code == status.HTTP_400_BAD_REQUEST

    def test_internship_unique_serial_and_auto_registration_links(self, internship_officer):
        from datetime import date
        from internship_api.models import InternshipRegistration
        from placements.models import Company, PlacementOpportunity
        from placements.notice_service import get_opportunity_autofill_data

        client = APIClient()
        client.force_authenticate(user=internship_officer)

        # Two separate companies with automatic InternshipRegistration records
        comp_a = Company.objects.create(name="Alpha Labs", website="https://alphalabs.example.com")
        opp_a = PlacementOpportunity.objects.create(
            company=comp_a,
            batch="2028",
            placement_internship="Internship",
            designation="Backend Intern",
            emolument_unit="MONTHLY_STIPEND",
            emolument_value=20000,
        )
        reg_a = InternshipRegistration.objects.create(
            name="Alpha Labs",
            batch="2028",
            min_tenth_marks=60,
            min_higher_secondary_marks=60,
            min_cgpa=6.5,
            min_attendance=75,
            is_kt=False,
            is_backlog=False,
            domain="it",
            departments="COMP,IT",
        )

        comp_b = Company.objects.create(name="Beta Systems", website="https://betasystems.example.com")
        opp_b = PlacementOpportunity.objects.create(
            company=comp_b,
            batch="2028",
            placement_internship="Internship",
            designation="Data Intern",
            emolument_unit="MONTHLY_STIPEND",
            emolument_value=25000,
        )
        reg_b = InternshipRegistration.objects.create(
            name="Beta Systems",
            batch="2028",
            min_tenth_marks=60,
            min_higher_secondary_marks=60,
            min_cgpa=7.0,
            min_attendance=75,
            is_kt=False,
            is_backlog=False,
            domain="core",
            departments="AI&DS,AI&ML",
        )

        # Unregistered company should NOT get a hardcoded Google Form URL
        comp_c = Company.objects.create(name="Gamma Unregistered", website="https://gamma.example.com")
        opp_c = PlacementOpportunity.objects.create(
            company=comp_c,
            batch="2028",
            placement_internship="Internship",
            designation="QA Intern",
        )

        auto_a = get_opportunity_autofill_data(opp_a.id, notice_type="Internship")
        auto_b = get_opportunity_autofill_data(opp_b.id, notice_type="Internship")
        auto_c = get_opportunity_autofill_data(opp_c.id, notice_type="Internship")

        assert auto_a["college_registration_link"] == f"/student/internship/registration/{reg_a.id}"
        assert auto_b["college_registration_link"] == f"/student/internship/registration/{reg_b.id}"
        assert auto_a["college_registration_link"] != auto_b["college_registration_link"]
        assert "forms.gle" not in auto_a["college_registration_link"]
        assert "forms.gle" not in auto_b["college_registration_link"]
        assert auto_c["college_registration_link"] == ""

        # Creating two new notices in 2033 even with duplicate/stale sr_no yields sequential unique numbers
        res_a = client.post(
            reverse("placement-notice-drafts"),
            {
                "notice_type": "Internship",
                "opportunity_id": opp_a.id,
                "company_name": comp_a.name,
                "batch": "2028",
                "subject": f"Registrations for Internship Drive by {comp_a.name}",
                "date": "2033-01-10",
                "sr_no": "TCET/T&P/INT 1 of 2033",
                "company_registration_link": comp_a.website,
                "college_registration_link": "",
                "table_data": [{"type": "Internship", "salary": "20000", "position": "Backend Intern"}],
            },
            format="json",
        )
        res_b = client.post(
            reverse("placement-notice-drafts"),
            {
                "notice_type": "Internship",
                "opportunity_id": opp_b.id,
                "company_name": comp_b.name,
                "batch": "2028",
                "subject": f"Registrations for Internship Drive by {comp_b.name}",
                "date": "2033-01-11",
                "sr_no": "TCET/T&P/INT 1 of 2033",
                "company_registration_link": comp_b.website,
                "college_registration_link": "",
                "table_data": [{"type": "Internship", "salary": "25000", "position": "Data Intern"}],
            },
            format="json",
        )

        assert res_a.status_code == status.HTTP_201_CREATED
        assert res_b.status_code == status.HTTP_201_CREATED
        notice_a = res_a.json()["notice"]
        notice_b = res_b.json()["notice"]

        assert notice_a["sr_no"] == "TCET/T&P/INT 1 of 2033"
        assert notice_b["sr_no"] == "TCET/T&P/INT 2 of 2033"
        assert notice_a["college_registration_link"] == f"/student/internship/registration/{reg_a.id}"
        assert notice_b["college_registration_link"] == f"/student/internship/registration/{reg_b.id}"

        # Editing notice A preserves TCET/T&P/INT 1 of 2033 permanently
        res_a_edit = client.post(
            reverse("placement-notice-drafts"),
            {
                "id": notice_a["id"],
                "notice_type": "Internship",
                "company_name": comp_a.name,
                "batch": "2028",
                "subject": f"Registrations for Internship Drive by {comp_a.name} (Updated)",
                "date": "2033-01-10",
                "sr_no": "TCET/T&P/INT 99 of 2033",
                "college_registration_link": notice_a["college_registration_link"],
                "table_data": [{"type": "Internship", "salary": "22000", "position": "Backend Intern"}],
            },
            format="json",
        )
        assert res_a_edit.status_code == status.HTTP_200_OK
        assert res_a_edit.json()["notice"]["sr_no"] == "TCET/T&P/INT 1 of 2033"

        # New calendar year (2034) resets to 1
        res_2034 = client.post(
            reverse("placement-notice-drafts"),
            {
                "notice_type": "Internship",
                "company_name": comp_a.name,
                "batch": "2028",
                "subject": f"Registrations for Internship Drive by {comp_a.name}",
                "date": "2034-01-02",
                "table_data": [{"type": "Internship", "salary": "", "position": "Backend Intern"}],
            },
            format="json",
        )
        assert res_2034.status_code == status.HTTP_201_CREATED
        assert res_2034.json()["notice"]["sr_no"] == "TCET/T&P/INT 1 of 2034"
        assert date(2034, 1, 2).year == 2034

    def test_internship_multi_batch_save_reopen_and_single_batch_compat(self, internship_officer):
        client = APIClient()
        client.force_authenticate(user=internship_officer)

        # Save multi-batch internship notice
        res_multi = client.post(
            reverse("placement-notice-drafts"),
            {
                "notice_type": "Internship",
                "company_name": "MultiBatch Corp",
                "batch": "2026, 2028, 2030",
                "subject": "Registrations for Internship Drive by MultiBatch Corp",
                "date": "2035-01-10",
                "to": "All concerned student of the 2026, 2028, 2030 batch",
                "intro": "It is for the information of 2026, 2028, 2030 batch students that MultiBatch Corp is planning to conducting an Internship Drive for TCET Students.",
                "table_data": [{"type": "Internship", "salary": "18000", "position": "Intern"}],
                "custom_data": {
                    "batches": ["2026", "2028", "2030"],
                    "eligible_branches": ["COMP", "IT"],
                },
            },
            format="json",
        )
        assert res_multi.status_code == status.HTTP_201_CREATED
        multi_id = res_multi.json()["notice"]["id"]

        # Reopen multi-batch draft
        reopened_multi = client.get(
            reverse("placement-notice-draft-detail", kwargs={"pk": multi_id}),
            {"type": "Internship"},
        )
        assert reopened_multi.status_code == status.HTTP_200_OK
        multi_data = reopened_multi.json()
        assert multi_data["batch"] == "2026, 2028, 2030"
        assert multi_data["custom_data"]["batches"] == ["2026", "2028", "2030"]
        assert "2026, 2028, 2030" in multi_data["to"]
        assert "2026, 2028, 2030" in multi_data["intro"]

        # Existing single-batch notice remains compatible on reopen
        res_single = client.post(
            reverse("placement-notice-drafts"),
            {
                "notice_type": "Internship",
                "company_name": "SingleBatch Corp",
                "batch": "2028",
                "subject": "Registrations for Internship Drive by SingleBatch Corp",
                "date": "2035-01-11",
                "to": "All concerned student of the 2028 batch",
                "table_data": [{"type": "Internship", "salary": "", "position": "Intern"}],
            },
            format="json",
        )
        assert res_single.status_code == status.HTTP_201_CREATED
        single_id = res_single.json()["notice"]["id"]
        reopened_single = client.get(
            reverse("placement-notice-draft-detail", kwargs={"pk": single_id}),
            {"type": "Internship"},
        )
        assert reopened_single.status_code == status.HTTP_200_OK
        assert reopened_single.json()["batch"] == "2028"
