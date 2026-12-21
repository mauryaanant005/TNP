"""Regression tests for Placement Company Management and Internship Drive Registration (Batch 2027+)."""

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from internship_api.models import InternshipRegistration, Offers
from notifications.targeting import visible_to
from placements.models import CompanyRegistration
from reports.models import MasterSheetRow, PlacementRegisterEntry, PlacementReport
from student.models import Student, StudentOffer
from tests import factories

pytestmark = pytest.mark.django_db


def test_placement_company_create_and_update_with_empty_deadline(api_client, make_user):
    api_client.force_login(make_user("placement_officer"))

    create_payload = {
        "name": "Acme Robotics",
        "batch": "2027",
        "min_tenth_marks": "60",
        "min_higher_secondary_marks": "60",
        "min_cgpa": "7.0",
        "accepted_kt": False,
        "domain": "IT",
        "departments": "select",
        "selected_departments": ["COMP", "IT"],
        "is_aedp_or_pli": False,
        "is_aedp_or_ojt": False,
        "notice": {
            "sr_no": "TCET/T&P/OFF/2027/PL-001",
            "to": "All Concerned Students of 2027 Batch",
            "subject": "Campus Drive - Acme Robotics",
            "date": "",
            "intro": "",
            "eligibility_criteria": "Min 7.0 CGPA",
            "about": "Robotics & AI Systems",
            "location": "",
            "deadline": "",
            "company_registration_link": "",
            "note": "",
        },
        "job_offers": [
            {"role": "Software Engineer", "salary": "8.5 LPA", "skills": "Python, React"}
        ],
    }

    create_resp = api_client.post(
        "/api/staff/placement/company/", create_payload, format="json"
    )
    assert create_resp.status_code == 201, create_resp.content[:300]
    company_id = create_resp.data["id"]

    update_payload = {
        **create_payload,
        "name": "Acme Robotics Pvt Ltd",
        "min_cgpa": "7.5",
        "selected_departments": ["COMP", "IT", "AI&DS"],
        "notice": {
            **create_resp.data["notice"],
            "subject": "Updated Campus Drive - Acme Robotics Pvt Ltd",
            "deadline": "",
            "table_data": [{"type": "Regular", "salary": "9.0 LPA", "position": "SDE"}],
        },
        "job_offers": [
            {"role": "SDE-1", "salary": "9.0 LPA", "skills": "Python, Django"},
            {"role": "ML Engineer", "salary": "10.0 LPA", "skills": "PyTorch"},
        ],
    }

    update_resp = api_client.put(
        f"/api/staff/placement/company/{company_id}/", update_payload, format="json"
    )
    assert update_resp.status_code == 200, update_resp.content[:300]

    company = CompanyRegistration.objects.select_related("notice").get(id=company_id)
    assert company.name == "Acme Robotics Pvt Ltd"
    assert float(company.min_cgpa) == 7.5
    assert company.notice.subject == "Updated Campus Drive - Acme Robotics Pvt Ltd"
    assert company.notice.deadline is None
    assert company.job_offers.count() == 2


def test_internship_drive_filters_2027_onwards_and_deletes(api_client, make_user):
    api_client.force_login(make_user("internship_officer"))

    # Legacy CompanyRegistration / old InternshipRegistration (<2027) must be excluded
    factories.CompanyRegistrationFactory(name="Legacy Corp 2025", batch="2025")
    old_intern = InternshipRegistration.objects.create(
        name="Old Intern Corp",
        min_tenth_marks=60,
        min_higher_secondary_marks=60,
        min_cgpa=6.0,
        min_attendance=75,
        is_kt=False,
        is_backlog=False,
        domain="it",
        departments="all",
        batch="2025",
    )
    Offers.objects.create(
        company=old_intern, type="Internship", stipend=10000, position="Legacy Intern"
    )

    # Reject batch < 2027 on new creation when min_batch=2027 is active
    bad_resp = api_client.post(
        "/api/internship/company/register/?min_batch=2027",
        {
            "min_batch": 2027,
            "company": {
                "name": "Rejected 2025 Corp",
                "min_tenth_marks": 60,
                "min_higher_secondary_marks": 60,
                "min_cgpa": 6.5,
                "min_attendance": 75,
                "is_kt": False,
                "is_backlog": True,
                "domain": "it",
                "departments": "COMP, IT",
                "batch": "2025",
            },
            "offers": [{"type": "Internship", "stipend": 12000, "position": "Intern"}],
        },
        format="json",
    )
    assert bad_resp.status_code == 400

    # Accept 2027+ drive
    good_resp = api_client.post(
        "/api/internship/company/register/?min_batch=2027",
        {
            "min_batch": 2027,
            "company": {
                "name": "FutureTech 2027",
                "min_tenth_marks": 60,
                "min_higher_secondary_marks": 60,
                "min_cgpa": 7.0,
                "min_attendance": 75,
                "is_kt": False,
                "is_backlog": True,
                "domain": "it",
                "departments": "COMP, IT, AI&DS",
                "batch": "2027",
            },
            "offers": [
                {"type": "Internship", "stipend": 20000, "position": "Frontend Intern"}
            ],
        },
        format="json",
    )
    assert good_resp.status_code == 201, good_resp.content[:300]
    created_data = good_resp.json()
    created_id = created_data["company"]["id"]

    # Detail endpoint resolves UUID InternshipRegistration drives cleanly
    detail_resp = api_client.get(f"/api/internship/company/{created_id}")
    assert detail_resp.status_code == 200, detail_resp.content[:300]
    assert detail_resp.json()["company"]["name"] == "FutureTech 2027"
    assert len(detail_resp.json()["offers"]) == 1

    # List endpoint scoped to newly created 2027+ drives only returns FutureTech 2027
    list_resp = api_client.get("/api/internship/company/?source=registered&min_batch=2027")
    assert list_resp.status_code == 200
    list_data = list_resp.json()
    names = [item["company"]["name"] for item in list_data]
    assert names == ["FutureTech 2027"]
    assert list_data[0]["company"]["is_backlog"] is True

    # Delete newly registered drive
    del_resp = api_client.delete(f"/api/internship/company/register/{created_id}/")
    assert del_resp.status_code == 200
    assert not InternshipRegistration.objects.filter(id=created_id).exists()


def test_internship_drive_notifies_only_eligible_students(api_client, make_user):
    # Eligible 2027 CMPN (alias for COMP) student
    elig_user = make_user("student")
    factories.StudentFactory(
        user=elig_user,
        uid="0001-CMPN001-27",
        department="CMPN",
        cgpa=8.2,
        attendance=85.0,
        tenth_grade=80.0,
        higher_secondary_grade=80.0,
        is_kt=False,
    )

    # Ineligible 2027 IT student with low CGPA
    low_cgpa_user = make_user("student")
    factories.StudentFactory(
        user=low_cgpa_user,
        uid="0002-INFT002-27",
        department="INFT",
        cgpa=5.5,
        attendance=85.0,
        tenth_grade=80.0,
        higher_secondary_grade=80.0,
        is_kt=False,
    )

    # Ineligible 2025 student
    old_user = make_user("student")
    factories.StudentFactory(
        user=old_user,
        uid="0003-CMPN003-25",
        department="CMPN",
        cgpa=9.0,
        attendance=90.0,
        tenth_grade=90.0,
        higher_secondary_grade=90.0,
        is_kt=False,
    )

    api_client.force_login(make_user("internship_officer"))
    resp = api_client.post(
        "/api/internship/company/register/?min_batch=2027",
        {
            "min_batch": 2027,
            "company": {
                "name": "TargetMatch 2027",
                "min_tenth_marks": 60,
                "min_higher_secondary_marks": 60,
                "min_cgpa": 7.0,
                "min_attendance": 75,
                "is_kt": False,
                "is_backlog": False,
                "domain": "it",
                "departments": "COMP, IT",
                "batch": "2027",
            },
            "offers": [
                {"type": "Internship", "stipend": 25000, "position": "Backend Intern"}
            ],
        },
        format="json",
    )
    assert resp.status_code == 201, resp.content[:300]
    body = resp.json()
    assert body["notified_count"] == 1
    drive_id = body["company"]["id"]

    assert visible_to(elig_user).filter(title__icontains="TargetMatch 2027").exists()
    assert not visible_to(low_cgpa_user).filter(title__icontains="TargetMatch 2027").exists()
    assert not visible_to(old_user).filter(title__icontains="TargetMatch 2027").exists()

    msg = visible_to(elig_user).get(title__icontains="TargetMatch 2027").message
    assert f"/student/internship/registration/{drive_id}" in msg


def test_student_personal_resume_upload_and_size_limit(api_client, make_user):
    student_user = make_user("student")
    factories.StudentFactory(user=student_user, uid="0010-INFT010-27", department="INFT")
    api_client.force_login(student_user)

    # Reject oversized resume (> 10 MB)
    huge_pdf = SimpleUploadedFile(
        "huge_resume.pdf",
        b"%PDF-1.4\n" + (b"0" * (10 * 1024 * 1024 + 100)),
        content_type="application/pdf",
    )
    bad_resp = api_client.post(
        "/api/student/personal-resume/", {"resume": huge_pdf}, format="multipart"
    )
    assert bad_resp.status_code == 400

    # Accept valid PDF <= 10 MB and surface in /api/student/info/
    valid_pdf = SimpleUploadedFile(
        "my_resume.pdf",
        b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n",
        content_type="application/pdf",
    )
    ok_resp = api_client.post(
        "/api/student/personal-resume/", {"resume": valid_pdf}, format="multipart"
    )
    assert ok_resp.status_code == 200, ok_resp.content[:300]
    assert "resume_file" in ok_resp.data

    info_resp = api_client.get("/api/student/info/")
    assert info_resp.status_code == 200
    assert info_resp.data["resume_file"]

    del_resp = api_client.delete("/api/student/personal-resume/")
    assert del_resp.status_code == 200


def test_staff_student_management_updates_placement_record_realtime(api_client, make_user):
    stu_user = make_user("student")
    student = factories.StudentFactory(
        user=stu_user,
        uid="0099-INFT099-27",
        department="IT",
        joined_company=False,
    )
    report = PlacementReport.objects.create(
        batch="2027",
        program="IT",
        ref_no="TCET/TNP/FRM/IP-06/09",
        report_no="TCET/T&P/REP 99 of 2027",
        revision="B",
    )
    MasterSheetRow.objects.create(
        report=report,
        sr_no=1,
        uid="0099-INFT099-27",
        student_name=stu_user.full_name,
        branch="IT",
        batch="2027",
        selected=False,
    )

    api_client.force_login(make_user("staff"))

    # Add placed company by typing company name directly
    add_resp = api_client.post(
        f"/api/staff/update/student/{student.uid}/placements/",
        {
            "company_name": "Zepto Systems",
            "role": "Backend Engineer",
            "salary": 12.5,
            "offer_type": "PLACEMENT",
            "status": "joined",
            "offer_date": "2027-01-15",
        },
        format="json",
    )
    assert add_resp.status_code == 201, add_resp.content[:300]
    assert add_resp.data["joined_company"] is True
    assert len(add_resp.data["student_offers"]) == 1
    offer_id = add_resp.data["student_offers"][0]["id"]
    assert add_resp.data["student_offers"][0]["company_name"] == "Zepto Systems"

    student.refresh_from_db()
    assert student.joined_company is True
    assert StudentOffer.objects.filter(id=offer_id, company__name="Zepto Systems").exists()

    # Linked report registers Zepto Systems in real time
    assert PlacementRegisterEntry.objects.filter(
        report=report, tnp_uid="0099-INFT099-27", employer_name="Zepto Systems"
    ).exists()

    # Update placed company & salary in real time
    patch_resp = api_client.patch(
        f"/api/staff/update/student/{student.uid}/placements/{offer_id}/",
        {"company_name": "Flipkart", "salary": 18.0, "status": "joined"},
        format="json",
    )
    assert patch_resp.status_code == 200, patch_resp.content[:300]
    assert patch_resp.data["student_offers"][0]["company_name"] == "Flipkart"
    assert PlacementRegisterEntry.objects.filter(
        report=report, tnp_uid="0099-INFT099-27", employer_name="Flipkart"
    ).exists()

    # Delete placement record resets joined_company and removes from register
    del_resp = api_client.delete(
        f"/api/staff/update/student/{student.uid}/placements/{offer_id}/"
    )
    assert del_resp.status_code == 200
    student.refresh_from_db()
    assert student.joined_company is False
    assert not PlacementRegisterEntry.objects.filter(
        report=report, tnp_uid="0099-INFT099-27"
    ).exists()


def test_company_repeated_edits_and_send_message_to_eligible_students(api_client, make_user):
    staff = make_user("staff")
    api_client.force_login(staff)

    # Batch 2028 TE student in IT-A with Category 3, plus a student with user=None
    it_student = factories.StudentFactory(
        uid="24-IT-A01-28",
        department="IT-A",
        academic_year="TE",
        current_category="Category 3",
        tenth_grade=80.0,
        higher_secondary_grade=80.0,
        cgpa=8.0,
        consent="placement",
    )
    Student.objects.create(
        uid="24-IT-A02-28",
        department="IT-A",
        academic_year="TE",
        current_category="Category 3",
        tenth_grade=80.0,
        higher_secondary_grade=80.0,
        cgpa=8.0,
        consent="placement",
        user=None,
    )
    comp_student = factories.StudentFactory(
        uid="24-COMPA01-28",
        department="COMP-A",
        academic_year="TE",
        current_category="Category 3",
        tenth_grade=80.0,
        higher_secondary_grade=80.0,
        cgpa=8.0,
        consent="placement",
    )

    create_resp = api_client.post(
        "/api/staff/placement/company/",
        {
            "name": "SG Analytics",
            "batch": "2028",
            "min_tenth_marks": "75",
            "min_higher_secondary_marks": "75",
            "min_cgpa": "7.5",
            "accepted_kt": False,
            "domain": "IT",
            "departments": "select",
            "selected_departments": ["IT"],
            "notice": {
                "sr_no": "TCET/T&P/OFF/2026/PL-010",
                "to": "All Concerned Students of 2028 Batch",
                "subject": "Drive - SG Analytics",
                "date": "",
                "intro": "Initial intro",
                "eligibility_criteria": "10th: 75%+",
                "about": "Analytics firm",
                "location": "Mumbai",
                "deadline": "",
                "company_registration_link": "apply.sganalytics.com",
            },
            "job_offers": [{"role": "Analyst", "salary": "350000", "skills": "SQL"}],
        },
        format="json",
    )
    assert create_resp.status_code == 201, create_resp.content[:300]
    cid = create_resp.data["id"]

    # Repeated edit 1 -> change eligibility, departments, and notice fields
    edit1 = api_client.put(
        f"/api/staff/placement/company/{cid}/",
        {
            **create_resp.data,
            "min_tenth_marks": "70",
            "min_cgpa": "7.0",
            "selected_departments": ["IT", "COMP"],
            "notice": {
                **create_resp.data["notice"],
                "subject": "Updated Drive - SG Analytics",
                "eligibility_criteria": "10th: 70%+ | CGPA: 7.0",
                "location": "Hybrid",
            },
            "job_offers": [{"role": "Analyst", "salary": "350000", "skills": "SQL, Python"}],
        },
        format="json",
    )
    assert edit1.status_code == 200, edit1.content[:300]

    # Repeated edit 2 -> tighten back to IT only & update intro
    edit2 = api_client.put(
        f"/api/staff/placement/company/{cid}/",
        {
            **edit1.data,
            "min_cgpa": "7.8",
            "selected_departments": ["IT"],
            "notice": {
                **edit1.data["notice"],
                "intro": "Second revision intro",
                "eligibility_criteria": "Branches: IT | CGPA: 7.8",
            },
        },
        format="json",
    )
    assert edit2.status_code == 200, edit2.content[:300]
    company = CompanyRegistration.objects.select_related("notice").get(id=cid)
    assert float(company.min_cgpa) == 7.8
    assert company.selected_departments == ["IT"]
    assert company.notice.intro == "Second revision intro"
    assert company.notice.location == "Hybrid"
    assert company.notice.company_registration_link == "https://apply.sganalytics.com"

    # Send message to eligible students -> succeeds for 2028 TE IT-A student with 350000 salary
    send_res = api_client.post(
        f"/api/staff/placement/company/send_notifications/{cid}/",
        {"title": "SG Analytics Reminder", "sendTo": "eligible", "content": "Apply soon."},
        format="json",
    )
    assert send_res.status_code == 201, send_res.content[:300]
    assert send_res.data["recipients_count"] == 1
    notif_id = send_res.data["id"]

    assert visible_to(it_student.user).filter(id=notif_id).exists()
    assert not visible_to(comp_student.user).filter(id=notif_id).exists()
    assert not visible_to(staff).filter(id=notif_id).exists()


def test_student_register_without_offers_and_with_rupee_salary(api_client):
    student = factories.StudentFactory(
        uid="24-IT-A10-28",
        department="IT",
        academic_year="TE",
        current_category="No category",
        tenth_grade=80.0,
        higher_secondary_grade=80.0,
        cgpa=8.0,
        consent="placement",
    )
    api_client.force_login(student.user)

    # 1) Warm placement card cache first
    card_before = api_client.get("/api/student/placement-card/")
    assert card_before.status_code == 200
    assert card_before.data["applications"] == []

    # 2) Company with no job offers listed yet -> student can still register
    no_offer_company = factories.CompanyRegistrationFactory(
        name="NoOfferCorp",
        batch="2028",
        min_tenth_marks="60",
        min_higher_secondary_marks="60",
        min_cgpa="6.5",
        selected_departments=["IT"],
    )
    reg1 = api_client.post(
        "/api/student/company/register",
        {"company_id": no_offer_company.id, "interest": "yes", "offer_role": "", "reason": ""},
        format="json",
    )
    assert reg1.status_code == 201, reg1.content[:300]

    # Placement card cache was invalidated and immediately reflects the new application
    card_after = api_client.get("/api/student/placement-card/")
    assert card_after.status_code == 200
    assert len(card_after.data["applications"]) == 1
    assert card_after.data["applications"][0]["company_name"] == "NoOfferCorp"

    # 3) Company with rupee salary string ("350000") -> uncategorized student passes via shared service
    rupee_company = factories.CompanyRegistrationFactory(
        name="RupeeSalaryCorp",
        batch="2028",
        min_tenth_marks="60",
        min_higher_secondary_marks="60",
        min_cgpa="6.5",
        selected_departments=["IT"],
    )
    factories.JobOfferFactory(form=rupee_company, role="Software Trainee", salary="350000")
    reg2 = api_client.post(
        "/api/student/company/register",
        {
            "company_id": rupee_company.id,
            "interest": "yes",
            "offer_role": "Software Trainee",
            "reason": "",
        },
        format="json",
    )
    assert reg2.status_code == 201, reg2.content[:300]

    # Duplicate submission rejected cleanly with 400
    dup = api_client.post(
        "/api/student/company/register",
        {"company_id": rupee_company.id, "interest": "yes", "offer_role": "Software Trainee"},
        format="json",
    )
    assert dup.status_code == 400


def test_bulk_update_progress_selected_and_joined_safe_scoping(api_client, make_user):
    from student.models import PlacementCompanyProgress, StudentOffer, StudentPlacementAppliedCompany

    staff = make_user("staff")
    s1 = factories.StudentFactory(uid="24-IT-A20-28", department="IT", academic_year="TE", current_category="Category 1")
    s2 = factories.StudentFactory(uid="24-IT-A21-28", department="IT", academic_year="TE", current_category="Category 1")
    other_company = factories.CompanyRegistrationFactory(name="OtherCorp", batch="2028")
    demo_company = factories.CompanyRegistrationFactory(name="DemoNoOffer", batch="2028")

    # Pre-existing offer for s2 that MUST NOT be touched when marking s1 joined
    s2_offer = StudentOffer.objects.create(
        student=s2,
        company=other_company,
        role="Analyst",
        salary=6.0,
        offer_type="PLACEMENT",
        status="offered",
    )

    app1 = StudentPlacementAppliedCompany.objects.create(
        student=s1, company=demo_company, job_offer=None, interested=True
    )
    PlacementCompanyProgress.objects.create(application=app1)

    api_client.force_login(staff)

    # 1) Stage update
    r_stage = api_client.post(
        "/api/staff/company/bulk-update-progress/",
        {"application_ids": [str(app1.id)], "stage": "aptitude_test", "status": True},
        format="json",
    )
    assert r_stage.status_code == 200, r_stage.content[:300]

    # 2) Selected on a company with job_offer=None (no crash) + idempotent repeat
    r_sel = api_client.post(
        "/api/staff/company/bulk-update-progress/",
        {"application_ids": [str(app1.id)], "final_result": "Selected"},
        format="json",
    )
    assert r_sel.status_code == 200, r_sel.content[:300]
    assert r_sel.data["offers_created"] == 1

    r_sel2 = api_client.post(
        "/api/staff/company/bulk-update-progress/",
        {"application_ids": [str(app1.id)], "final_result": "Selected"},
        format="json",
    )
    assert r_sel2.status_code == 200
    assert r_sel2.data["offers_created"] == 0

    # 3) Mark as Joined ONLY updates s1's offer and does NOT touch s2_offer
    r_join = api_client.post(
        "/api/staff/company/bulk-update-progress/",
        {"application_ids": [str(app1.id)], "joined": "joined"},
        format="json",
    )
    assert r_join.status_code == 200, r_join.content[:300]

    s1.refresh_from_db()
    s2_offer.refresh_from_db()
    assert s1.joined_company is True
    assert StudentOffer.objects.get(student=s1, company=demo_company).status == "joined"
    assert s2_offer.student_id == s2.id
    assert s2_offer.company_id == other_company.id
    assert s2_offer.status == "offered"


