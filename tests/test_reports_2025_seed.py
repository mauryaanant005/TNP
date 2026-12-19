"""Tests verifying 2025 Batch multi-branch seeding, statistics, API endpoints, and .xlsx export."""

import io
from pathlib import Path

import openpyxl
import pytest
from django.core.management import call_command

from reports.models import PlacementReport

pytestmark = pytest.mark.django_db

_HAS_2025_SEED = (
    Path(__file__).resolve().parents[1] / "reports" / "management" / "commands" / "seed_report_2025.py"
).exists() and (
    Path(__file__).resolve().parents[1] / "reports" / "fixtures" / "report_2025_data.json"
).exists()


@pytest.mark.skipif(not _HAS_2025_SEED, reason="Local 2025 seed files not checked into repo")
def test_seed_report_2025_all_and_branches(api_client, make_user):
    call_command("seed_report_2025", "--force")

    reports_2025 = PlacementReport.objects.filter(batch="2025")
    assert reports_2025.count() == 12  # ALL + 11 B.E. branches

    r_all = PlacementReport.objects.get(batch="2025", program="ALL")
    assert r_all.register_entries.count() == 622
    assert r_all.company_records.count() == 491
    assert r_all.phase_reports.count() == 3
    assert r_all.admitted_final_year == 977
    assert r_all.interested == 694
    assert r_all.eligible == 678

    r_comp = PlacementReport.objects.get(batch="2025", program="COMP")
    assert r_comp.register_entries.count() == 157

    api_client.force_login(make_user("staff"))

    opt_res = api_client.get("/api/reports/options/")
    assert opt_res.status_code == 200
    assert "2025" in opt_res.json()["batches"]

    rep_list = api_client.get("/api/reports/reports/?batch=2025&program=ALL")
    assert rep_list.status_code == 200
    assert len(rep_list.json()) >= 1

    rep_res = api_client.get(f"/api/reports/reports/{r_all.id}/")
    assert rep_res.status_code == 200
    data = rep_res.json()
    stats = data["statistics"]
    assert stats["students_placed"] == 548
    assert stats["total_offers"] == 622
    assert stats["dual_offer_students"] == 74
    assert stats["companies_visited"] == 235
    assert stats["salary"]["max"] == 40
    assert stats["salary"]["min"] == 3.5

    xlsx_res = api_client.get(f"/api/reports/reports/{r_all.id}/export-xlsx/")
    assert xlsx_res.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_res.content))
    assert set(wb.sheetnames) == {"Report", "phase wise", "List of Company", "placement Rgister"}


@pytest.mark.skipif(not _HAS_2025_SEED, reason="Local 2025 seed files not checked into repo")
def test_realtime_student_removal_syncs_all_reports_and_siblings(api_client, make_user):
    call_command("seed_report_2025", "--force")
    api_client.force_login(make_user("staff"))

    r_all = PlacementReport.objects.get(batch="2025", program="ALL")
    r_comp = PlacementReport.objects.get(batch="2025", program="COMP")

    # Hydrate & persist MasterSheet rows for 2025 ALL before editing Register
    ms_res = api_client.get("/api/reports/master-sheet/?batch=2025&program=ALL")
    assert ms_res.status_code == 200
    ms_data = ms_res.json()
    assert len(ms_data["rows"]) >= 622
    ms_save = api_client.post(
        "/api/reports/master-sheet/save/",
        data={
            "batch": "2025",
            "program": "ALL",
            "count_mode": ms_data["count_mode"],
            "cohort_counts": ms_data["cohort_counts"],
            "rows": ms_data["rows"],
        },
        format="json",
    )
    assert ms_save.status_code == 200, ms_save.content
    assert r_all.master_rows.count() >= 622

    # Remove 1 COMP student's placement entry from 2025 ALL register via bulk save
    entries = list(r_all.register_entries.all().order_by("sr_no", "id"))
    removed_entry = next(e for e in entries if e.branch.upper().startswith("COMP"))
    kept_payload = [
        {
            "sr_no": idx,
            "branch": e.branch,
            "division": e.division,
            "tnp_uid": e.tnp_uid,
            "student_name": e.student_name,
            "employer_visit_date": e.employer_visit_date,
            "employer_category": e.employer_category,
            "placement_type": e.placement_type,
            "employer_name": e.employer_name,
            "stipend_offered": e.stipend_offered,
            "salary_lpa": e.salary_lpa,
            "num_offers": e.num_offers,
            "remark": e.remark,
            "dual_offer": e.dual_offer,
            "campus_on_off": e.campus_on_off,
        }
        for idx, e in enumerate([x for x in entries if x.id != removed_entry.id], start=1)
    ]

    bulk_res = api_client.post(
        f"/api/reports/reports/{r_all.id}/entries/bulk/?sync=true&sync_phase1=true",
        data={"entries": kept_payload},
        format="json",
    )
    assert bulk_res.status_code in (200, 201), bulk_res.content

    refreshed_all = api_client.get(f"/api/reports/reports/{r_all.id}/").json()
    assert len(refreshed_all["register_entries"]) == 621
    assert refreshed_all["statistics"]["total_offers"] == 621
    assert refreshed_all["extra_metadata"]["recalculated_from_edits"] is True

    # Delete 1 COMP entry from COMP sibling and verify surgical -1 propagation to ALL (zero drift)
    comp_entries = list(r_comp.register_entries.all().order_by("sr_no", "id"))
    assert len(comp_entries) == 156
    del_comp = comp_entries[0]
    comp_kept = [
        {
            "sr_no": idx,
            "branch": e.branch,
            "division": e.division,
            "tnp_uid": e.tnp_uid,
            "student_name": e.student_name,
            "employer_visit_date": e.employer_visit_date,
            "employer_category": e.employer_category,
            "placement_type": e.placement_type,
            "employer_name": e.employer_name,
            "stipend_offered": e.stipend_offered,
            "salary_lpa": e.salary_lpa,
            "num_offers": e.num_offers,
            "remark": e.remark,
            "dual_offer": e.dual_offer,
            "campus_on_off": e.campus_on_off,
        }
        for idx, e in enumerate(comp_entries[1:], start=1)
    ]
    comp_bulk = api_client.post(
        f"/api/reports/reports/{r_comp.id}/entries/bulk/?sync=true&sync_phase1=true",
        data={"entries": comp_kept},
        format="json",
    )
    assert comp_bulk.status_code in (200, 201), comp_bulk.content

    refreshed_all2 = api_client.get(f"/api/reports/reports/{r_all.id}/").json()
    assert len(refreshed_all2["register_entries"]) == 620
    assert refreshed_all2["statistics"]["total_offers"] == 620
    tot_row = next(
        r
        for sec in refreshed_all2["extra_metadata"]["summary_sections"]
        for r in sec["rows"]
        if r["key"] == "total_offers"
    )
    assert tot_row["branches"]["COMP"] == 155
    assert tot_row["branches"]["IT"] == 107
    assert tot_row["total"] == 620

    # MasterSheet selected rows must also reflect the deletion immediately
    assert r_all.master_rows.filter(uid=removed_entry.tnp_uid, employer_name=removed_entry.employer_name).count() == 0
    assert r_all.master_rows.filter(uid=del_comp.tnp_uid, employer_name=del_comp.employer_name).count() == 0

    # Sibling COMP branch report reflects 155 offers
    r_comp.refresh_from_db()
    assert r_comp.register_entries.count() == 155


def test_future_batch_partitions_into_multi_phases(api_client, make_user):
    api_client.force_login(make_user("staff"))
    rep_res = api_client.post(
        "/api/reports/reports/",
        data={
            "batch": "2028",
            "program": "COMP",
            "admitted_final_year": 120,
            "opt_out": 10,
            "interested": 110,
            "eligible": 105,
            "not_eligible": 5,
        },
        format="json",
    )
    assert rep_res.status_code == 201
    report_id = rep_res.data["id"]

    # Add Phase I (Oct 2027), Phase II (Feb 2028), and Phase III (Aug 2028) offers
    bulk_res = api_client.post(
        f"/api/reports/reports/{report_id}/entries/bulk/?sync=true&sync_phase1=true",
        data={
            "entries": [
                {
                    "sr_no": 1,
                    "branch": "COMP",
                    "tnp_uid": "24-COMP-01",
                    "student_name": "Student One",
                    "employer_visit_date": "10/10/2027",
                    "employer_category": "CAT-2",
                    "placement_type": "Regular",
                    "employer_name": "Alpha Corp",
                    "salary_lpa": 7.5,
                    "campus_on_off": "ON",
                },
                {
                    "sr_no": 2,
                    "branch": "COMP",
                    "tnp_uid": "24-COMP-02",
                    "student_name": "Student Two",
                    "employer_visit_date": "15/02/2028",
                    "employer_category": "CAT-1",
                    "placement_type": "Regular",
                    "employer_name": "Beta Systems",
                    "salary_lpa": 14.0,
                    "campus_on_off": "ON",
                },
                {
                    "sr_no": 3,
                    "branch": "COMP",
                    "tnp_uid": "24-COMP-03",
                    "student_name": "Student Three",
                    "employer_visit_date": "20/08/2028",
                    "employer_category": "CAT-3",
                    "placement_type": "Off-Campus",
                    "employer_name": "Gamma Tech",
                    "salary_lpa": 5.0,
                    "campus_on_off": "OFF",
                },
            ]
        },
        format="json",
    )
    assert bulk_res.status_code in (200, 201), bulk_res.content

    refreshed = api_client.get(f"/api/reports/reports/{report_id}/").json()
    assert len(refreshed["phase1_processes"]) == 1
    assert refreshed["phase1_processes"][0]["name_of_employer"] == "Alpha Corp"
    assert len(refreshed["extra_metadata"]["phase2_processes"]) == 1
    assert refreshed["extra_metadata"]["phase2_processes"][0]["name_of_employer"] == "Beta Systems"
    assert len(refreshed["extra_metadata"]["phase3_processes"]) == 1
    assert refreshed["extra_metadata"]["phase3_processes"][0]["name_of_employer"] == "Gamma Tech"
    assert refreshed["statistics"]["companies_visited"] == 3
    assert refreshed["statistics"]["students_placed"] == 3
