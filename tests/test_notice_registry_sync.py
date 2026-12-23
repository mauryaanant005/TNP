"""Sprint 1 tests for Notice Data Management models, parsers, sync engine, and lifecycle APIs."""

from datetime import date
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from institution.models import Batch, Department
from placements.models import (
    Company,
    DutyAssignment,
    DutyChartRecord,
    InfrastructureItem,
    InfrastructureNoticeRecord,
    InternshipNoticeRecord,
    InternshipRoleOffer,
    Notice,
    NoticeAuditLog,
    NoticeSyncLog,
    PlacementJobProfile,
    PlacementNoticeRecord,
    SkillTag,
    TrainingNoticeRecord,
)
from placements.notice_service import publish_notice_service, save_notice_draft, transition_notice_status
from placements.registry_parsers import (
    extract_batches,
    extract_departments,
    parse_ctc_range_lpa,
    parse_eligibility,
    parse_skills,
    parse_stipend,
)
from placements.registry_sync import sync_notice_to_register

User = get_user_model()


@pytest.fixture
def staff_user(db):
    return User.objects.create_user(
        email="staff_ndm@tcetmumbai.in",
        full_name="TNP Staff",
        role="staff",
        password="TestPassword123!",
    )


@pytest.fixture
def internship_officer(db):
    return User.objects.create_user(
        email="int_off_ndm@tcetmumbai.in",
        full_name="Internship Officer",
        role="internship_officer",
        password="TestPassword123!",
    )


@pytest.fixture
def training_officer(db):
    return User.objects.create_user(
        email="trg_off_ndm@tcetmumbai.in",
        full_name="Training Officer",
        role="training_officer",
        password="TestPassword123!",
    )


@pytest.fixture
def faculty_member(db):
    return User.objects.create_user(
        email="prof_sharma@tcetmumbai.in",
        full_name="Prof. A. Sharma",
        role="faculty",
        password="TestPassword123!",
    )


@pytest.fixture
def student_user(db):
    return User.objects.create_user(
        email="stud_ndm@tcetmumbai.in",
        full_name="Student NDM",
        role="student",
        password="TestPassword123!",
    )


class TestRegistryParsers:
    def test_parse_ctc_range_and_missing_values(self):
        assert parse_ctc_range_lpa("6 LPA") == (Decimal("6.0"), Decimal("6.0"), Decimal("6.0"))
        assert parse_ctc_range_lpa("₹7.5 - 10 LPA") == (Decimal("7.5"), Decimal("10.0"), Decimal("8.75"))
        assert parse_ctc_range_lpa("600000") == (Decimal("6.0"), Decimal("6.0"), Decimal("6.0"))
        # Missing / non-numeric CTC MUST be None, never 0
        assert parse_ctc_range_lpa("") == (None, None, None)
        assert parse_ctc_range_lpa("As per company norms") == (None, None, None)
        assert parse_ctc_range_lpa("₹25,000/month stipend") == (None, None, None)

    def test_parse_stipend_separate_from_ctc(self):
        assert parse_stipend("20000") == (Decimal("20000.00"), True)
        assert parse_stipend("₹25,000/month") == (Decimal("25000.00"), True)
        assert parse_stipend("0") == (Decimal("0.00"), False)
        assert parse_stipend("Unpaid") == (Decimal("0.00"), False)
        assert parse_stipend("") == (None, None)

    def test_skill_normalization_deduplicates_aliases(self):
        skills = parse_skills("py, Python, js, JavaScript, reactjs, ML, Machine Learning")
        names = [name for _, name in skills]
        assert names == ["Python", "JavaScript", "React", "Machine Learning"]

    def test_extract_batches_and_departments(self):
        assert extract_batches("2027 / 2028 Batch", "BE 2027") == ["2027", "2028"]
        depts = extract_departments("All concerned Students of CMPN, IT, AIDS, EXTC")
        assert depts == ["COMP", "IT", "AI&DS", "E&TC"]

    def test_parse_eligibility(self):
        cgpa, backlogs = parse_eligibility("Minimum CGPA: 6.75 | No active backlogs")
        assert cgpa == Decimal("6.75")
        assert backlogs is False


@pytest.mark.django_db
class TestNoticeToRegisterSync:
    def test_draft_notice_is_not_synced_as_published_opportunity(self, staff_user):
        draft = save_notice_draft(
            user=staff_user,
            draft_id=None,
            data={
                "notice_type": "Placement",
                "subject": "Campus Recruitment Drive - DraftCo for 2027 Batch",
                "date": date(2026, 9, 1),
                "to": "Students of 2027 Batch (COMP, IT)",
                "intro": "Draft intro",
                "eligibility_criteria": "CGPA >= 7.0",
                "batch": "2027",
                "table_data": [{"type": "Regular", "salary": "6 LPA", "position": "Python Developer"}],
            },
        )
        log = sync_notice_to_register(draft, event_type="SAVED_DRAFT", user=staff_user)
        assert log.status == "SKIPPED"
        assert PlacementNoticeRecord.objects.filter(notice=draft).count() == 0

    def test_placement_publish_multi_profiles_edit_soft_deactivate_and_idempotency(self, staff_user):
        Batch.objects.get_or_create(code="2027", defaults={"graduation_year": 2027})
        Department.objects.get_or_create(code="COMP")
        Department.objects.get_or_create(code="IT")
        company = Company.objects.create(name="Cognitus", website="https://cognitus.com")

        draft = save_notice_draft(
            user=staff_user,
            draft_id=None,
            data={
                "notice_type": "Placement",
                "company_id": company.id,
                "batch": "2027",
                "subject": "Campus Recruitment Drive - Cognitus for 2027 Batch",
                "date": date(2026, 9, 15),
                "to": "All concerned Students of 2027 Batch (COMP, IT)",
                "intro": "Cognitus is hiring graduates.",
                "eligibility_criteria": "Min CGPA 7.0 | No active backlogs",
                "skill_required": "py, JavaScript, SQL",
                "location": "Mumbai",
                "deadline": date(2026, 9, 30),
                "table_data": [
                    {"type": "Regular", "salary": "6 LPA", "position": "Python Developer"},
                    {"type": "Dream", "salary": "7 LPA", "position": "Java Developer"},
                    {"type": "Regular", "salary": "As per norms", "position": "Data Analyst"},
                ],
            },
        )

        # Publish v1
        notice, v1 = publish_notice_service(user=staff_user, notice_id=draft.id, data={})
        assert v1.version_number == 1
        assert notice.status == "PUBLISHED"
        assert notice.published_at is not None

        rec = PlacementNoticeRecord.objects.get(notice=notice)
        assert rec.company == company
        assert rec.company_name == "Cognitus"
        assert rec.min_cgpa == Decimal("7.00")
        assert rec.backlogs_allowed is False
        assert set(rec.batches.values_list("code", flat=True)) == {"2027"}
        assert set(rec.departments.values_list("code", flat=True)) == {"COMP", "IT"}
        assert set(rec.skills.values_list("name", flat=True)) == {"Python", "JavaScript", "SQL"}

        active_profiles = list(rec.job_profiles.filter(is_active=True))
        assert len(active_profiles) == 3
        analyst = rec.job_profiles.get(job_profile="Data Analyst")
        assert analyst.ctc_avg_lpa is None  # missing CTC must NEVER be 0

        # Idempotency: syncing again creates ZERO duplicate records
        sync_notice_to_register(notice, event_type="MANUAL_RESYNC", user=staff_user)
        assert PlacementNoticeRecord.objects.filter(notice=notice).count() == 1
        assert rec.job_profiles.count() == 3

        # Edit published notice & remove Java Developer -> soft deactivated (history preserved)
        publish_notice_service(
            user=staff_user,
            notice_id=notice.id,
            data={
                "table_data": [
                    {"type": "Regular", "salary": "6.5 LPA", "position": "Python Developer"},
                    {"type": "Regular", "salary": "5 LPA", "position": "Data Analyst"},
                ],
            },
        )
        assert PlacementNoticeRecord.objects.filter(notice=notice).count() == 1
        assert rec.job_profiles.filter(is_active=True).count() == 2
        assert rec.job_profiles.filter(job_profile="Java Developer", is_active=False).exists()

        # Cancel / Close / Archive / Re-publish preserve records without duplication
        for target_status in ("CANCELLED", "CLOSED", "ARCHIVED", "PUBLISHED"):
            transition_notice_status(user=staff_user, notice_id=notice.id, target_status=target_status)
            rec.refresh_from_db()
            assert rec.status == target_status
            assert PlacementNoticeRecord.objects.filter(notice=notice).count() == 1

    def test_internship_training_infra_and_duty_chart_sync(self, staff_user, faculty_member):
        # 1. Internship
        int_notice = save_notice_draft(
            user=staff_user,
            draft_id=None,
            data={
                "notice_type": "Internship",
                "company_name": "Acme Labs",
                "batch": "2027",
                "subject": "Campus Internship Drive - Acme Labs for 2027 Batch",
                "date": date(2026, 10, 1),
                "to": "Students of 2027 Batch (IT)",
                "intro": "Internship drive.",
                "eligibility_criteria": "No active backlogs",
                "table_data": [
                    {"type": "Internship", "salary": "25000", "position": "Backend Intern"},
                    {"type": "Internship", "salary": "0", "position": "Research Intern"},
                ],
            },
        )
        publish_notice_service(user=staff_user, notice_id=int_notice.id, data={})
        int_rec = InternshipNoticeRecord.objects.get(notice=int_notice)
        assert int_rec.role_offers.count() == 2
        assert int_rec.role_offers.get(role_title="Backend Intern").is_paid is True
        assert int_rec.role_offers.get(role_title="Research Intern").is_paid is False

        # 2. Training
        trg_notice = save_notice_draft(
            user=staff_user,
            draft_id=None,
            data={
                "notice_type": "Training",
                "subject": "Registrations for Free TCS iON Jobinar",
                "date": date(2026, 10, 5),
                "to": "All students of 2027 / 2028 batch",
                "organiser": "TCS iON",
                "topic": "AI Agents Workshop",
                "session_date": "2026-10-22",
                "session_time": "17:00",
                "mode": "Online",
                "reasons_to_attend": ["Hands-on labs", "Certification path"],
            },
        )
        publish_notice_service(user=staff_user, notice_id=trg_notice.id, data={})
        trg_rec = TrainingNoticeRecord.objects.get(notice=trg_notice)
        assert trg_rec.program_name == "AI Agents Workshop"
        assert trg_rec.trainer_organization == "TCS iON"
        assert trg_rec.start_date == date(2026, 10, 22)
        assert len(trg_rec.topics_covered) == 2

        # 3. Infrastructure
        infra_notice = save_notice_draft(
            user=staff_user,
            draft_id=None,
            data={
                "notice_type": "Infrastructure",
                "subject": "Auditorium Booking for Pre-Placement Talk",
                "date": date(2026, 10, 10),
                "intro": "Need auditorium setup.",
                "custom_data": {
                    "formData": {
                        "subject": "Auditorium Booking for Pre-Placement Talk",
                        "tableRows": [
                            {"particulars": "ICT", "requirements": "2 cordless mics, projector", "remarks": "Urgent"},
                            {"particulars": "Human Resource", "requirements": "", "remarks": ""},
                        ],
                    }
                },
            },
        )
        publish_notice_service(user=staff_user, notice_id=infra_notice.id, data={})
        infra_rec = InfrastructureNoticeRecord.objects.get(notice=infra_notice)
        assert infra_rec.items.count() == 1
        assert infra_rec.items.first().category_or_particulars == "ICT"

        # 4. Duty Chart (reusing existing base.User!)
        dc_notice = Notice.objects.create(
            notice_type="Duty Chart",
            sr_no="TCET/T&P/DC  99   of 2026",
            subject="Cognitus Drive Duty Chart",
            date=date(2026, 10, 12),
            intro="Faculty duties",
            location="Seminar Hall",
            status="DRAFT",
            created_by=staff_user,
            custom_data={
                "eventDates": ["2026-10-15", "2026-10-16"],
                "tableData": [
                    {
                        "name": faculty_member.full_name,
                        "facultyUserId": str(faculty_member.id),
                        "department": "IT",
                        "designation": "Assistant Professor",
                        "reportingTime": "09:00",
                        "dutyDates": {"2026-10-15": True, "2026-10-16": True},
                        "roles": "Registration Desk",
                    }
                ],
            },
        )
        publish_notice_service(user=staff_user, notice_id=dc_notice.id, data={})
        dc_rec = DutyChartRecord.objects.get(notice=dc_notice)
        assert dc_rec.assignments.count() == 2
        assert all(a.faculty_user_id == faculty_member.id for a in dc_rec.assignments.all())
        assert NoticeSyncLog.objects.filter(status="SUCCESS").count() >= 4
        assert NoticeAuditLog.objects.filter(action="SYNCED").count() >= 4


@pytest.mark.django_db
class TestNoticeLifecycleRBAC:
    def test_role_scoped_publish_and_cancel_permissions(self, staff_user, internship_officer, training_officer, student_user):
        int_notice = save_notice_draft(
            user=internship_officer,
            draft_id=None,
            data={
                "notice_type": "Internship",
                "company_name": "BetaCorp",
                "subject": "Campus Internship Drive - BetaCorp",
                "date": date(2026, 10, 1),
                "to": "Students of 2027 Batch",
                "intro": "Internship drive.",
                "eligibility_criteria": "CGPA >= 6.5",
                "table_data": [{"type": "Internship", "salary": "15000", "position": "QA Intern"}],
            },
        )

        # Student denied
        client = APIClient()
        client.force_authenticate(user=student_user)
        assert client.post(reverse("placement-notice-publish", args=[int_notice.id])).status_code == status.HTTP_403_FORBIDDEN

        # Training officer cannot publish Internship notice
        client.force_authenticate(user=training_officer)
        assert client.post(reverse("placement-notice-publish", args=[int_notice.id])).status_code == status.HTTP_403_FORBIDDEN

        # Internship officer CAN publish & cancel Internship notice
        client.force_authenticate(user=internship_officer)
        pub_res = client.post(reverse("placement-notice-publish", args=[int_notice.id]), {})
        assert pub_res.status_code == status.HTTP_200_OK
        assert InternshipNoticeRecord.objects.filter(notice=int_notice, status="PUBLISHED").exists()

        cancel_res = client.post(reverse("placement-notice-cancel", args=[int_notice.id]), {"reason": "Postponed"})
        assert cancel_res.status_code == status.HTTP_200_OK
        assert InternshipNoticeRecord.objects.filter(notice=int_notice, status="CANCELLED").exists()

        # Staff can close/archive too
        client.force_authenticate(user=staff_user)
        arch_res = client.post(reverse("placement-notice-archive", args=[int_notice.id]), {})
        assert arch_res.status_code == status.HTTP_200_OK
        assert InternshipNoticeRecord.objects.filter(notice=int_notice, status="ARCHIVED").exists()
