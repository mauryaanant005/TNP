"""Tests for UpdateStudentCategoryView (/api/staff/category_update/) & Student Categorization."""

import pytest
from django.utils import timezone

from program_coordinator_api.models import (
    AttendanceData,
    TrainingPerformance,
    TrainingPerformanceCategory,
)
from student.models import Student
from tests import factories

pytestmark = pytest.mark.django_db


def test_category_update_handles_nulls_at_zero_threshold_and_uid_case(api_client, make_user):
    staff = make_user("staff")
    api_client.force_login(staff)

    # Student 1: matches all metrics; AttendanceData UID has lowercase + leading/trailing spaces
    s1 = factories.StudentFactory(
        uid="23-COMPA01-27",
        department="COMP",
        academic_year="BE",
        cgpa=8.5,
        attendance=82.0,
        current_category="No category",
    )
    AttendanceData.objects.create(
        batch="2027",
        name="S1",
        present="Present",
        program_name="ACT",
        session="S1",
        timestamp=timezone.now(),
        uid=" 23-compa01-27 ",
        year="BE",
    )
    AttendanceData.objects.create(
        batch="2027",
        name="S1",
        present="Absent",
        program_name="ACT",
        session="S2",
        timestamp=timezone.now(),
        uid="23-compa01-27",
        year="BE",
    )
    tp1 = TrainingPerformance.objects.create(student=s1, training_type="Technical")
    TrainingPerformanceCategory.objects.create(performance=tp1, category_name="Coding", marks=75.0)
    TrainingPerformanceCategory.objects.create(performance=tp1, category_name="DBMS", marks=85.0)

    # Student 2: cgpa/attendance are None (should still match when threshold is 0, fail when > 0)
    s2 = factories.StudentFactory(
        uid="23-ITA02-27",
        department="IT",
        academic_year="BE",
        cgpa=None,
        attendance=None,
        current_category="No category",
    )

    # 1. GET preview with zero thresholds includes both students
    get_res = api_client.get(
        "/api/staff/category_update/?batch=2027&cgpa=0&academic_attendance=0&training_attendance=0&training_performance=0"
    )
    assert get_res.status_code == 200
    body = get_res.json()
    assert body["matched_count"] == 2
    assert body["category_summary"]["total"] == 2

    # 2. Preview filtered by COMP department + training thresholds (50% attendance, 80 marks) matches ONLY s1
    get_filtered = api_client.get(
        "/api/staff/category_update/?batch=2027&department=COMP&cgpa=8.0&academic_attendance=80&training_attendance=50&training_performance=80"
    )
    assert get_filtered.status_code == 200
    f_body = get_filtered.json()
    assert f_body["matched_count"] == 1
    assert f_body["preview"][0]["uid"] == s1.uid

    # 3. POST applies Category 1 ONLY to matching student(s)
    post_res = api_client.post(
        "/api/staff/category_update/",
        data={
            "batch": "2027",
            "department": "ALL",
            "cgpa": "8.0",
            "academic_attendance": "80",
            "training_attendance": "50",
            "training_performance": "80",
            "category": "Category 1",
        },
        format="json",
    )
    assert post_res.status_code == 200
    assert post_res.json()["students_updated"] == 1

    s1.refresh_from_db()
    s2.refresh_from_db()
    assert s1.current_category == "Category 1"
    assert s2.current_category == "No category"


def test_category_update_validation_rejects_bad_inputs(api_client, make_user):
    api_client.force_login(make_user("staff"))

    bad_cat = api_client.post(
        "/api/staff/category_update/",
        data={"batch": "2027", "category": "Category_99"},
        format="json",
    )
    assert bad_cat.status_code == 400

    missing_batch = api_client.post(
        "/api/staff/category_update/",
        data={"batch": "", "category": "Category 1"},
        format="json",
    )
    assert missing_batch.status_code == 400

    bad_cgpa = api_client.post(
        "/api/staff/category_update/",
        data={"batch": "2027", "cgpa": "15", "category": "Category 1"},
        format="json",
    )
    assert bad_cgpa.status_code == 400
