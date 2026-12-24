"""Tests for Admin / Staff Bulk Company Import system (T-BulkImport)."""

import io
import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from placements.bulk_import.constants import CANONICAL_COLUMNS
from placements.bulk_import.importer import commit_import_session
from placements.bulk_import.template import generate_company_import_template
from placements.bulk_import.validator import (
    ExistingCompaniesCache,
    check_department_consistency,
    normalize_batch,
    parse_boolean_flag,
    parse_emolument_ctc,
    validate_and_normalize_website,
    validate_row,
)
from placements.models import Company, ImportSession, ImportedRow, PlacementOpportunity

User = get_user_model()


@pytest.fixture
def staff_user(db):
    return User.objects.create_user(
        email="staff_importer@tcetmumbai.in",
        full_name="Staff Importer",
        role="staff",
        password="TestPassword123!",
    )


@pytest.fixture
def student_user(db):
    return User.objects.create_user(
        email="student@tcetmumbai.in",
        full_name="Student User",
        role="student",
        password="TestPassword123!",
    )


@pytest.fixture
def other_staff_user(db):
    return User.objects.create_user(
        email="other_staff@tcetmumbai.in",
        full_name="Other Staff",
        role="staff",
        password="TestPassword123!",
    )


@pytest.mark.django_db
class TestValidatorUnits:
    """Test unit normalization and validation rules."""

    def test_parse_boolean_flags(self):
        assert parse_boolean_flag("Yes") is True
        assert parse_boolean_flag("Y") is True
        assert parse_boolean_flag(1) is True
        assert parse_boolean_flag("True") is True
        assert parse_boolean_flag("checked") is True
        assert parse_boolean_flag("✔") is True
        assert parse_boolean_flag("No") is False
        assert parse_boolean_flag(0) is False
        assert parse_boolean_flag("") is False
        assert parse_boolean_flag(None) is False

    def test_normalize_batch(self):
        norm, raw = normalize_batch("2027")
        assert norm == "2027"
        assert raw == "2027"

        norm, raw = normalize_batch("2026-27")
        assert norm == "2026"
        assert raw == "2026-27"

        norm, raw = normalize_batch("Batch 2028 Passout")
        assert norm == "2028"

    def test_parse_emolument_ctc(self):
        val, unit, raw = parse_emolument_ctc("7.5 LPA")
        assert val == 7.5
        assert unit == "LPA"

        val, unit, raw = parse_emolument_ctc("₹25,000/month")
        assert val == 25000.0
        assert unit == "MONTHLY_STIPEND"

        val, unit, raw = parse_emolument_ctc("600000")
        assert val == 6.0
        assert unit == "LPA"

    def test_validate_and_normalize_website(self):
        url, valid = validate_and_normalize_website("www.tcs.com")
        assert valid is True
        assert url == "https://www.tcs.com"

        url, valid = validate_and_normalize_website("https://google.com")
        assert valid is True
        assert url == "https://google.com"

        url, valid = validate_and_normalize_website("")
        assert valid is True
        assert url == ""

    def test_check_department_consistency(self):
        flags = {"COMP": True, "IT": True, "CIVIL": False}
        assert check_department_consistency(flags, "COMP, IT") is True
        assert check_department_consistency(flags, "All Departments") is True
        # Mismatch: flags are COMP/IT but text says only CIVIL
        assert check_department_consistency(flags, "CIVIL Only") is False


@pytest.mark.django_db
class TestTemplateGeneration:
    """Test official 24-column Notice-based Excel template generation."""

    def test_template_contains_all_24_headers(self):
        buf = generate_company_import_template()
        assert buf is not None
        buf.seek(0)
        import openpyxl
        wb = openpyxl.load_workbook(buf)
        ws = wb["Company_Import_Template"]
        headers = [cell.value for cell in ws[1]]
        assert len(headers) == 24
        assert headers == CANONICAL_COLUMNS

    def test_generated_exact_notices_xlsx_round_trips_zero_errors(self):
        from pathlib import Path
        xlsx_path = Path("TCET_All_Notices_Exact_Data.xlsx")
        if not xlsx_path.exists():
            pytest.skip("TCET_All_Notices_Exact_Data.xlsx not present")
        from placements.bulk_import.parser import parse_uploaded_file

        f = SimpleUploadedFile(
            xlsx_path.name,
            xlsx_path.read_bytes(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        headers, mapping, raw_rows = parse_uploaded_file(f)
        assert headers == CANONICAL_COLUMNS
        assert len(raw_rows) == 8

        cache = ExistingCompaniesCache()
        seen = set()
        results = [validate_row(i + 1, r, mapping, cache, seen) for i, r in enumerate(raw_rows)]
        errors = [res for res in results if res["status"] == "ERROR"]
        assert errors == []
        internships = [res for res in results if res["normalized_data"]["placement_internship"] == "Internship"]
        placements = [res for res in results if res["normalized_data"]["placement_internship"] == "Placement"]
        assert len(internships) == 2
        assert len(placements) == 6
        by_company = {res["normalized_data"]["company_name"]: res["normalized_data"] for res in results}
        assert len(by_company["Jerai Fitness Limited"]["job_profiles"]) == 6
        assert len(by_company["ARCON Techsolutions Pvt. Ltd."]["job_profiles"]) == 5
        assert len(by_company["PracVerse"]["job_profiles"]) == 3

    def test_legacy_36_column_headers_remain_compatible(self):
        from placements.bulk_import.constants import LEGACY_CANONICAL_COLUMNS
        from placements.bulk_import.parser import auto_map_columns

        mapping = auto_map_columns(LEGACY_CANONICAL_COLUMNS)
        raw_row = {col: "" for col in LEGACY_CANONICAL_COLUMNS}
        raw_row["Batch"] = "2027"
        raw_row["Name of the Company"] = "Legacy Corp"
        raw_row["Designation"] = "Analyst"
        raw_row["COMP"] = "Yes"
        raw_row["IT"] = "Yes"
        raw_row["Skillset Required 1"] = "Python"
        raw_row["Skillset Required 2"] = "SQL"
        raw_row["Emolument (CTC)"] = "8.5 LPA"
        raw_row["Placement / Internship"] = "Internship"

        res = validate_row(1, raw_row, mapping, ExistingCompaniesCache(), set())
        assert res["status"] == "VALID"
        assert res["normalized_data"]["placement_internship"] == "Internship"
        assert res["normalized_data"]["eligible_departments"] == ["COMP", "IT"]
        assert res["normalized_data"]["skills"] == ["Python", "SQL"]
        assert res["normalized_data"]["emolument_value"] == 8.5


@pytest.mark.django_db
class TestUploadAndValidationWorkflow:
    """Test full upload, staging, zero-write preview, and commit."""

    def test_upload_excel_creates_staging_without_permanent_records(self, staff_user):
        client = APIClient()
        client.force_authenticate(user=staff_user)

        # Generate template containing sample rows
        buf = generate_company_import_template()
        uploaded_file = SimpleUploadedFile(
            "test_companies.xlsx",
            buf.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

        initial_companies_count = Company.objects.count()
        initial_opps_count = PlacementOpportunity.objects.count()

        url = reverse("bulk-import-upload")
        response = client.post(url, {"file": uploaded_file}, format="multipart")

        assert response.status_code == status.HTTP_201_CREATED
        data = response.json()
        assert "session" in data
        session_id = data["session"]["id"]

        # ZERO database write to permanent Company / Opportunity tables
        assert Company.objects.count() == initial_companies_count
        assert PlacementOpportunity.objects.count() == initial_opps_count

        # Temporary staging session & rows created
        session = ImportSession.objects.get(id=session_id)
        assert session.total_rows == 3  # The 3 sample rows
        assert session.rows.count() == 3

    def test_unauthorized_student_cannot_upload(self, student_user):
        client = APIClient()
        client.force_authenticate(user=student_user)

        buf = generate_company_import_template()
        uploaded_file = SimpleUploadedFile(
            "test.xlsx",
            buf.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        url = reverse("bulk-import-upload")
        response = client.post(url, {"file": uploaded_file}, format="multipart")
        assert response.status_code == status.HTTP_403_FORBIDDEN

    def test_object_ownership_enforcement(self, staff_user, other_staff_user):
        client = APIClient()
        client.force_authenticate(user=staff_user)

        # Staff 1 creates session
        buf = generate_company_import_template()
        uploaded_file = SimpleUploadedFile("test.xlsx", buf.getvalue(), content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        res = client.post(reverse("bulk-import-upload"), {"file": uploaded_file}, format="multipart")
        session_id = res.json()["session"]["id"]

        # Staff 2 tries to access Staff 1's session
        client.force_authenticate(user=other_staff_user)
        preview_url = reverse("bulk-import-session-preview", kwargs={"session_id": session_id})
        res2 = client.get(preview_url)
        assert res2.status_code == status.HTTP_403_FORBIDDEN

    def test_inline_row_correction(self, staff_user):
        client = APIClient()
        client.force_authenticate(user=staff_user)

        buf = generate_company_import_template()
        uploaded_file = SimpleUploadedFile("test.xlsx", buf.getvalue(), content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        res = client.post(reverse("bulk-import-upload"), {"file": uploaded_file}, format="multipart")
        session_id = res.json()["session"]["id"]

        session = ImportSession.objects.get(id=session_id)
        first_row = session.rows.first()

        # Update designation
        patch_url = reverse("bulk-import-row-correction", kwargs={"session_id": session_id, "row_id": first_row.id})
        patch_res = client.patch(patch_url, {"updates": {"Designation": "Senior Systems Engineer"}}, format="json")
        assert patch_res.status_code == status.HTTP_200_OK

        first_row.refresh_from_db()
        assert first_row.normalized_data["designation"] == "Senior Systems Engineer"

    def test_confirmation_atomic_commit(self, staff_user):
        client = APIClient()
        client.force_authenticate(user=staff_user)

        buf = generate_company_import_template()
        uploaded_file = SimpleUploadedFile("test.xlsx", buf.getvalue(), content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        res = client.post(reverse("bulk-import-upload"), {"file": uploaded_file}, format="multipart")
        session_id = res.json()["session"]["id"]

        confirm_url = reverse("bulk-import-session-confirm", kwargs={"session_id": session_id})
        confirm_res = client.post(confirm_url, {"duplicate_policy": "skip", "async_mode": False}, format="json")

        assert confirm_res.status_code == status.HTTP_200_OK
        data = confirm_res.json()
        assert data["status"] == "COMPLETED"

        # Now permanent records must exist
        assert Company.objects.filter(name__icontains="Tata Consultancy Services").exists()
        assert PlacementOpportunity.objects.filter(company__name__icontains="Tata Consultancy Services").exists()

        # Double-confirmation must be rejected
        second_res = client.post(confirm_url, {"duplicate_policy": "skip", "async_mode": False}, format="json")
        assert second_res.status_code == status.HTTP_400_BAD_REQUEST


@pytest.mark.django_db
class TestAdminPlacementImportExport:
    """Verify Django Admin Import/Export routing, ImportSessionAdmin guards, and full workflow."""

    @pytest.fixture
    def superuser(self, db):
        return User.objects.create_superuser(
            email="admin_importer@tcetmumbai.in",
            full_name="Admin Importer",
            password="AdminPassword123!",
        )

    def test_import_export_url_does_not_collide_with_company_changelist(self):
        import_url = reverse("admin:placements_placement_import_export")
        company_url = reverse("admin:placements_company_changelist")
        assert import_url == "/admin/placements/import-export/"
        assert not import_url.startswith(company_url)

    def test_import_session_admin_permissions_and_views(self, client, superuser):
        from django.contrib import admin as django_admin
        from django.test import RequestFactory

        rf = RequestFactory()
        req = rf.get("/admin/placements/importsession/")
        req.user = superuser

        session_admin = django_admin.site._registry[ImportSession]
        assert session_admin.has_add_permission(req) is False
        assert session_admin.has_change_permission(req) is False

        from datetime import timedelta
        from django.utils import timezone

        s = ImportSession.objects.create(
            uploaded_by=superuser,
            file_name="sample.xlsx",
            file_type="xlsx",
            status="VALIDATED",
            total_rows=1,
            valid_rows=1,
            expires_at=timezone.now() + timedelta(hours=2),
        )
        ImportedRow.objects.create(
            session=s,
            row_number=1,
            raw_data={"Name of the Company": "Acme"},
            normalized_data={"company_name": "Acme", "batch": "2027", "designation": "Engineer"},
            status="VALID",
        )

        client.force_login(superuser)
        changelist_res = client.get(reverse("admin:placements_importsession_changelist"))
        assert changelist_res.status_code == 200
        assert "sample.xlsx" in changelist_res.content.decode()
        assert "Open Preview" in changelist_res.content.decode()

        detail_res = client.get(reverse("admin:placements_importsession_change", args=[s.id]))
        assert detail_res.status_code == 200

        add_res = client.get(reverse("admin:placements_importsession_add"))
        assert add_res.status_code == 403

    def test_admin_upload_preview_confirm_and_cancel_flow(self, client, superuser):
        client.force_login(superuser)
        url = reverse("admin:placements_placement_import_export")

        # Malformed session_id must not raise HTTP 500 ValidationError
        bad_res = client.get(f"{url}?tab=import&session_id=not-a-valid-uuid")
        assert bad_res.status_code == 200
        assert "could not be found" in bad_res.content.decode()

        # Upload template workbook
        buf = generate_company_import_template()
        uploaded = SimpleUploadedFile(
            "admin_test.xlsx",
            buf.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        upload_res = client.post(url, {"action": "upload", "file": uploaded}, follow=True)
        assert upload_res.status_code == 200
        session = ImportSession.objects.get(file_name="admin_test.xlsx")
        assert session.status == "VALIDATED"
        assert session.total_rows == 3
        assert "Review Import: admin_test.xlsx" in upload_res.content.decode()

        # Confirm commit
        confirm_res = client.post(
            url,
            {"action": "confirm", "session_id": str(session.id), "duplicate_policy": "skip"},
            follow=True,
        )
        assert confirm_res.status_code == 200
        session.refresh_from_db()
        assert session.status == "COMPLETED"
        assert "Import Completed" in confirm_res.content.decode()

        # Upload second session and cancel it (must mark CANCELLED and delete rows)
        uploaded2 = SimpleUploadedFile(
            "admin_cancel.xlsx",
            buf.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        client.post(url, {"action": "upload", "file": uploaded2})
        s2 = ImportSession.objects.get(file_name="admin_cancel.xlsx")
        assert s2.rows.count() == 3

        cancel_res = client.post(
            url,
            {"action": "cancel", "session_id": str(s2.id)},
            follow=True,
        )
        assert cancel_res.status_code == 200
        s2.refresh_from_db()
        assert s2.status == "CANCELLED"
        assert s2.rows.count() == 0

        # Committing a cancelled session must fail cleanly
        with pytest.raises(Exception):
            commit_import_session(s2, "skip")

    def test_admin_upload_marks_error_rows_unselected(self, client, superuser):
        import openpyxl

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.append(CANONICAL_COLUMNS)
        # Missing company name & designation -> ERROR row
        batch_idx = CANONICAL_COLUMNS.index("Batch")
        company_idx = CANONICAL_COLUMNS.index("Name of the Company")
        desig_idx = CANONICAL_COLUMNS.index("Designation")

        row_err = [""] * len(CANONICAL_COLUMNS)
        row_err[batch_idx] = "2027"
        ws.append(row_err)
        # Valid row
        row_ok = [""] * len(CANONICAL_COLUMNS)
        row_ok[batch_idx] = "2027"
        row_ok[company_idx] = "Valid Corp"
        row_ok[desig_idx] = "Software Engineer"
        ws.append(row_ok)

        out = io.BytesIO()
        wb.save(out)
        uploaded = SimpleUploadedFile(
            "mixed_errors.xlsx",
            out.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

        client.force_login(superuser)
        url = reverse("admin:placements_placement_import_export")
        res = client.post(url, {"action": "upload", "file": uploaded}, follow=True)
        assert res.status_code == 200

        session = ImportSession.objects.get(file_name="mixed_errors.xlsx")
        assert session.error_rows == 1
        assert session.valid_rows == 1
        err_row = session.rows.get(status="ERROR")
        ok_row = session.rows.get(status="VALID")
        assert err_row.is_selected is False
        assert ok_row.is_selected is True

        # Status filter works on staging preview
        filtered_res = client.get(f"{url}?tab=import&session_id={session.id}&row_status=ERROR")
        assert filtered_res.status_code == 200
        html = filtered_res.content.decode()
        assert "Company Name is required." in html
        assert "Valid Corp" not in html

    def test_admin_export_tab_renders(self, client, superuser):
        client.force_login(superuser)
        url = reverse("admin:placements_placement_import_export")
        res = client.get(f"{url}?tab=export")
        assert res.status_code == 200
        assert "Filter Opportunities" in res.content.decode()

    def test_naive_expires_at_and_non_dict_json_do_not_crash(self, superuser):
        from datetime import datetime
        from django.contrib import admin as django_admin
        from placements.admin import _is_session_expired

        from django.utils import timezone

        naive_past = datetime(2020, 1, 1, 0, 0, 0)
        aware_past = timezone.make_aware(naive_past, timezone.get_current_timezone())
        s = ImportSession.objects.create(
            uploaded_by=superuser,
            file_name="naive_test.xlsx",
            file_type="xlsx",
            status="VALIDATED",
            expires_at=aware_past,
        )
        assert _is_session_expired(s) is True

        s_naive = ImportSession(
            id=s.id,
            uploaded_by=superuser,
            file_name="naive_mem.xlsx",
            file_type="xlsx",
            status="VALIDATED",
            expires_at=naive_past,
        )
        assert _is_session_expired(s_naive) is True

        session_admin = django_admin.site._registry[ImportSession]
        badge = session_admin.status_badge(s_naive)
        assert "Expired" in str(badge)
        btn = session_admin.open_import_ui(s_naive)
        assert "View Expired" in str(btn)

        # Cancelled button uses mark_safe cleanly with no deprecation error
        s_cancelled = ImportSession(
            id=s.id,
            uploaded_by=superuser,
            file_name="cancelled_mem.xlsx",
            file_type="xlsx",
            status="CANCELLED",
            expires_at=naive_past,
        )
        assert "No active preview" in str(session_admin.open_import_ui(s_cancelled))

        # Non-dict JSON in ImportedRowAdmin / Inline must not crash
        row = ImportedRow(row_number=1, normalized_data=["bad"], status="ERROR")
        row_admin = django_admin.site._registry[ImportedRow]
        assert row_admin.company_display(row) == "-"
        assert row_admin.designation_display(row) == "-"

    def test_handle_500_logs_real_exception_and_path(self, caplog):
        import json
        import logging
        from django.test import RequestFactory
        from base.error_utils import handle_500

        rf = RequestFactory()
        req = rf.get("/admin/placements/importsession/")

        with caplog.at_level(logging.ERROR, logger="base.error_utils"):
            try:
                raise RuntimeError("boom-prod-test")
            except RuntimeError:
                resp = handle_500(req)

        assert resp.status_code == 500
        body = json.loads(resp.content.decode())
        assert "correlation_id" in body
        assert "boom-prod-test" not in resp.content.decode()
        assert body["correlation_id"] in caplog.text
        assert "/admin/placements/importsession/" in caplog.text
        assert "boom-prod-test" in caplog.text

    def test_import_export_degrades_gracefully_if_recent_sessions_query_fails(self, client, superuser, monkeypatch):
        client.force_login(superuser)
        url = reverse("admin:placements_placement_import_export")

        orig_select = ImportSession.objects.select_related

        def boom(*args, **kwargs):
            raise RuntimeError("simulated db error")

        monkeypatch.setattr(ImportSession.objects, "select_related", boom)
        try:
            res = client.get(url)
            assert res.status_code == 200
            assert "could not be loaded" in res.content.decode()
        finally:
            monkeypatch.setattr(ImportSession.objects, "select_related", orig_select)
