"""Tests for digital Notice PDF archival in Notice Data Management Register Books."""

import html
from datetime import date

import pytest
from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APIClient

from placements.models import (
    DutyChartRecord,
    InfrastructureNoticeRecord,
    InternshipNoticeRecord,
    Notice,
    PlacementNoticeRecord,
    TrainingNoticeRecord,
)
from placements.notice_pdf import archive_notice_pdf, build_notice_html
from placements.notice_service import publish_notice_service, save_notice_draft
from placements.registry_sync import sync_notice_to_register

User = get_user_model()


@pytest.fixture
def temp_media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


@pytest.fixture
def admin_user(db):
    return User.objects.create_superuser(
        email="admin_pdf@tcetmumbai.in",
        full_name="TNP Admin",
        role="staff",
        password="TestPassword123!",
    )


@pytest.fixture
def staff_user(db):
    return User.objects.create_user(
        email="staff_pdf@tcetmumbai.in",
        full_name="TNP Staff",
        role="staff",
        password="TestPassword123!",
    )


@pytest.fixture
def training_officer(db):
    return User.objects.create_user(
        email="trg_pdf@tcetmumbai.in",
        full_name="Training Officer",
        role="training_officer",
        password="TestPassword123!",
    )


@pytest.fixture
def student_user(db):
    return User.objects.create_user(
        email="student_pdf@tcetmumbai.in",
        full_name="Student User",
        role="student",
        password="TestPassword123!",
    )


@pytest.mark.django_db
class TestNoticePdfArchive:
    def test_draft_does_not_store_pdf_and_publish_archives_across_all_categories(self, temp_media, staff_user):
        # 1. Placement draft -> no PDF yet
        draft = save_notice_draft(
            user=staff_user,
            draft_id=None,
            data={
                "notice_type": "Placement",
                "sr_no": "TCET/T&P/PMT/2026/PL-901",
                "subject": "Placement Drive by Acme Corp",
                "date": date(2026, 12, 26),
                "to": "All concerned students of 2027 batch",
                "intro": "Acme Corp is visiting TCET.",
                "eligibility_criteria": "CGPA >= 7.0 (COMP, IT)",
                "location": "Mumbai",
                "batch": "2027",
                "company_name": "Acme Corp",
                "table_data": [{"type": "Regular", "position": "SDE", "salary": "8 LPA"}],
                "custom_data": {
                    "roleTableLayout": "horizontal",
                    "placementRoles": [
                        {
                            "id": "r1",
                            "designation": "SDE",
                            "batch": "2027",
                            "eligibility_criteria": "B.E / B.Tech (COMP / IT)",
                            "roles_responsibilities": "Phase 1\n• Build APIs",
                            "skills": "• Python\n• Django",
                            "stipend": "",
                            "compensation": "8 LPA",
                            "internship_duration": "",
                            "mode": "Full Time",
                        }
                    ],
                },
            },
        )
        assert not draft.pdf_file

        # Publish Placement notice -> synced + PDF archived
        published, _ = publish_notice_service(user=staff_user, notice_id=draft.id, data={})
        published.refresh_from_db()
        assert published.pdf_file
        assert published.pdf_version == 1
        assert published.pdf_generated_at is not None
        with published.pdf_file.open("rb") as fh:
            pdf_bytes = fh.read()
        assert pdf_bytes.startswith(b"%PDF-")

        # 2. Internship, Training, Infrastructure, Duty Chart notices
        category_payloads = [
            ("Internship", InternshipNoticeRecord, "TCET/T&P/INT 902 of 2026", "Registrations for Internship Drive by BetaLabs", {"roles_data": [{"designation": "ML Intern", "stipend": "15000"}]}),
            ("Training", TrainingNoticeRecord, "TCET/T&P/TRG/2026/TRG-903", "Python Bootcamp Session", {"organiser": "TCET T&P", "topic": "FastAPI"}),
            ("Infrastructure", InfrastructureNoticeRecord, "TCET/T&P/IB/904/2026", "Auditorium Booking for Drive", {"tableRows": [{"particulars": "Audio", "requirements": "2 Mics", "remarks": "Urgent"}]}),
            ("Duty Chart", DutyChartRecord, "TCET/T&P/DC 905 of 2026", "Duty Chart for Recruitment Drive", {"tableData": [{"name": "Prof. Rao", "designation": "Coordinator", "department": "COMP", "reportingTime": "09:00", "roles": "Lab Monitoring", "dutyDates": {"2026-12-27": True}}], "eventDates": ["2026-12-27"]}),
        ]
        for ntype, model_cls, sr_no, subject, custom_data in category_payloads:
            n = Notice.objects.create(
                notice_type=ntype,
                sr_no=sr_no,
                subject=subject,
                date=date(2026, 12, 26),
                to="All concerned",
                intro=f"{ntype} details",
                location="TCET",
                eligibility_criteria="All Branches",
                status="PUBLISHED",
                created_by=staff_user,
                updated_by=staff_user,
                custom_data=custom_data,
            )
            sync_notice_to_register(n, event_type="PUBLISHED", user=staff_user)
            n.refresh_from_db()
            assert n.pdf_file, f"Expected stored PDF for {ntype}"
            assert model_cls.objects.filter(notice=n).exists()
            html_out = build_notice_html(n)
            assert html.escape(sr_no) in html_out

    def test_internship_horizontal_and_vertical_role_layouts_in_pdf_html(self, staff_user):
        roles = [
            {"designation": "Frontend Intern", "eligible_branches": ["COMP"], "stipend": "15000", "duration_value": "6", "duration_unit": "Month", "roles_responsibilities": "• Build React UI"},
            {"designation": "Backend Intern", "eligible_branches": ["IT"], "stipend": "Unpaid", "duration_value": "3", "duration_unit": "Month", "roles_responsibilities": "• Build APIs"},
        ]
        n_horiz = Notice.objects.create(
            notice_type="Internship",
            sr_no="TCET/T&P/INT 960 of 2026",
            subject="Registrations for Internship Drive by LayoutCorp",
            date=date(2026, 12, 26),
            to="2028 batch",
            intro="LayoutCorp drive.",
            status="PUBLISHED",
            created_by=staff_user,
            updated_by=staff_user,
            custom_data={"roles_data": roles, "role_table_layout": "horizontal"},
        )
        horiz_html = build_notice_html(n_horiz)
        assert ">Designations</th>" in horiz_html
        assert ">Frontend Intern</th>" in horiz_html
        assert '<td class="particular-cell">Stipend</td>' in horiz_html

        n_vert = Notice.objects.create(
            notice_type="Internship",
            sr_no="TCET/T&P/INT 961 of 2026",
            subject="Registrations for Internship Drive by LayoutCorp Vertical",
            date=date(2026, 12, 26),
            to="2028 batch",
            intro="LayoutCorp drive.",
            status="PUBLISHED",
            created_by=staff_user,
            updated_by=staff_user,
            custom_data={"roles_data": roles, "role_table_layout": "vertical"},
        )
        vert_html = build_notice_html(n_vert)
        assert "<th>Designation</th><th>Eligible Branches</th>" in vert_html

    def test_republish_updates_pdf_version_and_cleans_old_file(self, temp_media, staff_user):
        draft = save_notice_draft(
            user=staff_user,
            draft_id=None,
            data={
                "notice_type": "Placement",
                "sr_no": "TCET/T&P/PMT/2026/PL-910",
                "subject": "Drive by VersionCorp",
                "date": date(2026, 12, 26),
                "to": "2027 batch",
                "intro": "Initial version.",
                "eligibility_criteria": "All",
                "location": "Pune",
            },
        )
        n, _ = publish_notice_service(user=staff_user, notice_id=draft.id, data={})
        n.refresh_from_db()
        first_path = n.pdf_file.name
        assert n.pdf_version == 1
        assert n.pdf_file.storage.exists(first_path)

        n2, _ = publish_notice_service(
            user=staff_user,
            notice_id=n.id,
            data={"location": "Mumbai (Updated)"},
        )
        n2.refresh_from_db()
        assert n2.pdf_version == 2
        assert n2.pdf_file.name != first_path
        assert not n2.pdf_file.storage.exists(first_path)
        assert n2.pdf_file.storage.exists(n2.pdf_file.name)

    def test_register_pdf_endpoint_rbac_inline_download_and_not_in_csv_export(
        self, temp_media, admin_user, staff_user, training_officer, student_user
    ):
        notice = Notice.objects.create(
            notice_type="Internship",
            sr_no="TCET/T&P/INT 950 of 2026",
            subject="Registrations for Internship Drive by DigitalCorp",
            date=date(2026, 12, 26),
            to="All concerned students of 2028 batch",
            intro="DigitalCorp internship announcement.",
            eligibility_criteria="COMP, IT",
            location="Mumbai",
            status="PUBLISHED",
            created_by=staff_user,
            updated_by=staff_user,
            custom_data={"company_name": "DigitalCorp"},
        )
        sync_notice_to_register(notice, event_type="PUBLISHED", user=staff_user)
        reg = InternshipNoticeRecord.objects.get(notice=notice)

        client = APIClient()

        # Student denied
        client.force_authenticate(user=student_user)
        r_stud = client.get(f"/api/notice-data/registers/internship/{reg.id}/pdf/")
        assert r_stud.status_code == status.HTTP_403_FORBIDDEN

        # Training officer denied from Internship Register PDF
        client.force_authenticate(user=training_officer)
        r_trg = client.get(f"/api/notice-data/registers/internship/{reg.id}/pdf/")
        assert r_trg.status_code == status.HTTP_403_FORBIDDEN

        # Admin allowed -> list/detail expose metadata & PDF endpoint returns inline/attachment PDF
        client.force_authenticate(user=admin_user)
        r_detail = client.get(f"/api/notice-data/registers/internship/{reg.id}/")
        assert r_detail.status_code == status.HTTP_200_OK
        assert r_detail.data["has_pdf"] is True
        assert r_detail.data["pdf_version"] == 1

        r_inline = client.get(f"/api/notice-data/registers/internship/{reg.id}/pdf/?inline=1")
        assert r_inline.status_code == status.HTTP_200_OK
        assert r_inline["Content-Type"] == "application/pdf"
        assert "inline;" in r_inline["Content-Disposition"]
        assert r_inline.content.startswith(b"%PDF-")

        r_dl = client.get(f"/api/notice-data/registers/internship/{reg.id}/pdf/")
        assert r_dl.status_code == status.HTTP_200_OK
        assert "attachment;" in r_dl["Content-Disposition"]

        # Regenerate endpoint works
        r_regen = client.post(f"/api/notice-data/registers/internship/{reg.id}/pdf/")
        assert r_regen.status_code == status.HTTP_200_OK
        assert r_regen.data["has_pdf"] is True

        # CSV export stays purely tabular (no PDF column/path leaked)
        r_csv = client.get("/api/notice-data/registers/internship/?dummy=1")
        assert r_csv.status_code == status.HTTP_200_OK
        r_export = client.get("/api/notice-data/registers/internship/export/?export_format=csv")
        assert r_export.status_code == status.HTTP_200_OK
        csv_text = r_export.content.decode("utf-8")
        assert "notice_register_pdfs" not in csv_text
        assert "pdf_file" not in csv_text

    def test_auto_generates_missing_pdf_for_legacy_record_on_first_view(self, temp_media, admin_user, staff_user):
        notice = Notice.objects.create(
            notice_type="Placement",
            sr_no="TCET/T&P/PMT/2025/PL-010",
            subject="Registrations for Placement Drive by LegacyCo",
            date=date(2025, 10, 1),
            to="2026 batch",
            intro="LegacyCo drive.",
            eligibility_criteria="All Branches",
            location="Mumbai",
            status="PUBLISHED",
            created_by=staff_user,
            updated_by=staff_user,
            custom_data={"company_name": "LegacyCo"},
        )
        # Create PlacementNoticeRecord directly without PDF archived
        reg = PlacementNoticeRecord.objects.create(
            notice=notice,
            serial_number=notice.sr_no,
            company_name="LegacyCo",
            notice_date=notice.date,
            status="PUBLISHED",
        )
        assert not notice.pdf_file

        client = APIClient()
        client.force_authenticate(user=admin_user)
        resp = client.get(f"/api/notice-data/registers/placement/{reg.id}/pdf/?inline=1")
        assert resp.status_code == status.HTTP_200_OK
        assert resp.content.startswith(b"%PDF-")
        notice.refresh_from_db()
        assert notice.pdf_file
        assert archive_notice_pdf(notice, force=False) is False
