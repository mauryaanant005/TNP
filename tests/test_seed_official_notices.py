"""Tests for idempotent official TCET Placement & Internship notice seeding command."""

from pathlib import Path

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command

from placements.models import Company, Notice, NoticeVersion
from placements.models_registry import (
    InternshipNoticeRecord,
    InternshipRoleOffer,
    PlacementJobProfile,
    PlacementNoticeRecord,
)

User = get_user_model()

_HAS_OFFICIAL_NOTICE_SEED = (
    Path(__file__).resolve().parents[1]
    / "placements"
    / "management"
    / "commands"
    / "seed_official_notices.py"
).exists()


@pytest.mark.skipif(not _HAS_OFFICIAL_NOTICE_SEED, reason="Local official notice seed file not checked into repo")
@pytest.mark.django_db
class TestSeedOfficialNoticesCommand:
    """Verify exact verbatim seeding, multi-role formatting, idempotency, and register sync."""

    def test_seed_official_notices_creates_all_8_notices_and_syncs_registers(self):
        staff = User.objects.create_user(
            email="tnp_staff_seed@tcetmumbai.in",
            full_name="TNP Coordinator",
            role="staff",
            password="SeedPassword123!",
        )

        call_command("seed_official_notices", user_email=staff.email)

        # 8 distinct notices: 6 Placement + 2 Internship
        assert Notice.objects.filter(status="PUBLISHED").count() == 8
        assert Notice.objects.filter(notice_type="Placement", status="PUBLISHED").count() == 6
        assert Notice.objects.filter(notice_type="Internship", status="PUBLISHED").count() == 2

        # Notice Data Management registers synced cleanly
        assert PlacementNoticeRecord.objects.count() == 6
        assert InternshipNoticeRecord.objects.count() == 2
        assert Company.objects.count() == 8

        # Single-role vs multi-role formatting fidelity
        kime = Notice.objects.get(sr_no="TCET/T&P/PMT 457 of 2026")
        assert len(kime.custom_data["placement_roles"]) == 1
        assert "Mumbai 49110.00 PM / 679320.00 PA" in kime.custom_data["placement_roles"][0]["compensation"]
        assert kime.custom_data["deadline_text"].endswith("by till 07.12.2026 by 09.00 am")

        jerai = Notice.objects.get(sr_no="TCET/T&P/PMT 70 of 2026")
        assert len(jerai.custom_data["placement_roles"]) == 6
        assert jerai.custom_data["role_table_layout"] == "vertical"
        assert "planning to conducting" in jerai.intro
        assert PlacementJobProfile.objects.filter(record__notice=jerai, is_active=True).count() == 6

        arcon = Notice.objects.get(sr_no="TCET/T&P/PMT 329 of 2025")
        assert len(arcon.custom_data["placement_roles"]) == 5
        assert arcon.custom_data["role_table_layout"] == "vertical"
        assert "SLA”s" in arcon.custom_data["placement_roles"][4]["roles_responsibilities"]
        assert PlacementJobProfile.objects.filter(record__notice=arcon, is_active=True).count() == 5

        prac = Notice.objects.get(sr_no="TCET/T&P/PMT 470 of 2026")
        assert len(prac.custom_data["placement_roles"]) == 3
        assert prac.custom_data["role_table_layout"] == "horizontal"
        assert PlacementJobProfile.objects.filter(record__notice=prac, is_active=True).count() == 3

        # Internship notices (Rushabh + DP INFRA)
        rushabh = Notice.objects.get(sr_no="TCET/T&P/INT 60 of 2026")
        assert rushabh.notice_type == "Internship"
        assert rushabh.custom_data["roles_data"][0]["stipend"] == "Unpaid"
        r_offer = InternshipRoleOffer.objects.get(record__notice=rushabh, is_active=True)
        assert r_offer.is_paid is False

        dp = Notice.objects.get(sr_no="TCET/T&P/PMT 431 of 2026")
        assert dp.notice_type == "Internship"
        assert dp.custom_data["company_website"] == "https://dpinfra.net/"
        assert InternshipRoleOffer.objects.filter(record__notice=dp, is_active=True).count() == 1

        # Second run is idempotent — no duplicates or spurious versions
        call_command("seed_official_notices", user_email=staff.email)
        assert Notice.objects.filter(status="PUBLISHED").count() == 8
        assert PlacementNoticeRecord.objects.count() == 6
        assert InternshipNoticeRecord.objects.count() == 2
        assert NoticeVersion.objects.filter(notice=jerai).count() == 1

        # --update preserves exact 8 notices & resyncs without duplication
        call_command("seed_official_notices", "--update", user_email=staff.email)
        assert Notice.objects.filter(status="PUBLISHED").count() == 8
        assert PlacementJobProfile.objects.filter(record__notice=jerai, is_active=True).count() == 6

    def test_dry_run_makes_zero_database_writes(self):
        call_command("seed_official_notices", "--dry-run")
        assert Notice.objects.count() == 0
        assert Company.objects.count() == 0
        assert PlacementNoticeRecord.objects.count() == 0
        assert InternshipNoticeRecord.objects.count() == 0
