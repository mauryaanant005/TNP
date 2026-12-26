"""Atomic, idempotent synchronization engine: Notice -> Category-Specific Registers.

Rules enforced:
1. Drafts are NEVER created as published register opportunities.
2. Each parent register record has a OneToOne link to `placements.Notice`,
   guaranteeing zero duplicate parent rows on repeated publishes/resyncs.
3. Child rows (PlacementJobProfile, InternshipRoleOffer, InfrastructureItem,
   DutyAssignment) use stable deterministic `row_key` values and soft-deactivate
   (`is_active=False`) when removed from an edited notice — history is preserved.
4. Cancel / Close / Archive update register status without deleting historical rows.
5. Every sync attempt records an entry in `NoticeSyncLog`.
6. Missing CTC values remain NULL (never 0). Stipends remain separate from CTC.
"""

import json
import logging
from datetime import date, datetime
from typing import Any, Callable, Dict, List, Optional, Tuple

from django.db import transaction
from django.utils import timezone

from base.models import User
from institution.models import AcademicYear, Batch, Department, Semester
from placements.models import Company, Notice, NoticeAuditLog
from placements.models_registry import (
    DutyAssignment,
    DutyChartRecord,
    InfrastructureItem,
    InfrastructureNoticeRecord,
    InternshipNoticeRecord,
    InternshipRoleOffer,
    NoticeSyncLog,
    PlacementJobProfile,
    PlacementNoticeRecord,
    SkillTag,
    TrainingNoticeRecord,
)
from placements.registry_parsers import (
    derive_academic_session,
    extract_batches,
    extract_company_name_from_notice,
    extract_departments,
    make_row_key,
    parse_ctc_range_lpa,
    parse_eligibility,
    parse_skills,
    parse_stipend,
)

logger = logging.getLogger(__name__)

# Optional post-commit listeners (Sprint 2 WebSocket broadcaster plugs in here)
_POST_SYNC_LISTENERS: List[Callable[[Dict[str, Any]], None]] = []


def register_post_sync_listener(callback: Callable[[Dict[str, Any]], None]) -> None:
    if callback not in _POST_SYNC_LISTENERS:
        _POST_SYNC_LISTENERS.append(callback)


def _notify_post_sync(payload: Dict[str, Any]) -> None:
    for listener in list(_POST_SYNC_LISTENERS):
        try:
            listener(payload)
        except Exception:
            logger.exception("Post-sync listener failed for notice %s", payload.get("notice_id"))


def _canonical_category(notice_type: Optional[str]) -> str:
    clean = str(notice_type or "").strip().lower()
    if clean in ("internship", "int"):
        return "Internship"
    if clean in ("training", "trg"):
        return "Training"
    if clean in ("infrastructure", "infra"):
        return "Infrastructure"
    if clean in ("duty chart", "dutychart", "dc"):
        return "Duty Chart"
    return "Placement"


def _parse_iso_date(val: Any) -> Optional[date]:
    if not val:
        return None
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, date):
        return val
    s = str(val).strip()
    if not s:
        return None
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(s[:10], fmt).date()
        except ValueError:
            continue
    return None


def _safe_url(val: Any) -> str:
    s = str(val or "").strip()
    if not s:
        return ""
    return s[:500]


def _resolve_table_data(notice: Notice) -> List[Dict[str, Any]]:
    custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
    rows = custom.get("table_data")
    if not isinstance(rows, list) and notice.roles:
        try:
            parsed = json.loads(notice.roles)
            if isinstance(parsed, list):
                rows = parsed
        except Exception:
            rows = []
    return [r for r in (rows or []) if isinstance(r, dict)]


def _resolve_batches_and_depts(
    batch_texts: List[Optional[str]],
    dept_texts: List[Optional[str]],
) -> Tuple[List[str], List[Batch], List[str], List[Department]]:
    batch_labels = extract_batches(*batch_texts)
    batch_objs = []
    for code in batch_labels:
        obj = Batch.resolve(code)
        if obj:
            batch_objs.append(obj)

    dept_labels = extract_departments(*dept_texts)
    dept_objs = []
    for code in dept_labels:
        if code == "ALL":
            continue
        obj = Department.resolve(code)
        if obj:
            dept_objs.append(obj)

    return batch_labels, batch_objs, dept_labels, dept_objs


def _resolve_academic_year(session_str: str) -> Optional[AcademicYear]:
    if not session_str:
        return None
    return AcademicYear.resolve(session_str)


def _sync_skill_tags(m2m_field, raw_skills: Optional[str], extra_list: Optional[list] = None) -> List[SkillTag]:
    pairs = parse_skills(raw_skills, extra_list)
    tags: List[SkillTag] = []
    for slug, name in pairs:
        tag = SkillTag.objects.filter(slug=slug).first()
        if not tag:
            tag = SkillTag.objects.filter(name__iexact=name).first()
        if not tag:
            tag, _ = SkillTag.objects.get_or_create(slug=slug, defaults={"name": name})
        tags.append(tag)
    m2m_field.set(tags)
    return tags


def _resolve_company(notice: Notice, company_name: str) -> Optional[Company]:
    if notice.company_id:
        return notice.company
    if company_name and company_name.lower() != "unspecified company":
        return Company.objects.filter(name__iexact=company_name).first()
    return None


def _base_kwargs(notice: Notice, user: Optional[User], session_str: str, ay: Optional[AcademicYear]) -> Dict[str, Any]:
    return {
        "serial_number": (notice.sr_no or "")[:100],
        "academic_year": ay,
        "academic_session": session_str[:20],
        "notice_date": _parse_iso_date(notice.date),
        "published_at": notice.published_at or (timezone.now() if notice.status == "PUBLISHED" else None),
        "status": notice.status,
        "created_by": notice.created_by,
        "updated_by": user or notice.updated_by or notice.created_by,
        "source_version": notice.version_count or 1,
        "is_active": True,
    }


def _sync_placement(notice: Notice, user: Optional[User]) -> Tuple[PlacementNoticeRecord, int, int, int]:
    custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
    company_name = extract_company_name_from_notice(notice.subject, custom, notice.company)
    company_obj = _resolve_company(notice, company_name)
    batch_labels, batch_objs, dept_labels, dept_objs = _resolve_batches_and_depts(
        [notice.batch, notice.to, notice.subject],
        [notice.to, notice.eligibility_criteria, custom.get("eligible_departments")],
    )
    session_str = derive_academic_session(_parse_iso_date(notice.date), batch_labels)
    ay = _resolve_academic_year(session_str)
    min_cgpa, backlogs_allowed = parse_eligibility(notice.eligibility_criteria)

    defaults = {
        **_base_kwargs(notice, user, session_str, ay),
        "company": company_obj,
        "company_name": company_name[:255],
        "master_opportunity": notice.opportunity,
        "batch_labels": batch_labels,
        "department_labels": dept_labels,
        "degree_program": str(custom.get("degree_program") or "")[:150],
        "eligibility_criteria": notice.eligibility_criteria or "",
        "min_cgpa": min_cgpa,
        "backlogs_allowed": backlogs_allowed,
        "skills_raw": notice.skill_required or "",
        "job_location": (notice.location or "")[:255],
        "selection_process": notice.walk_in_interview or "",
        "roles_responsibilities": str(custom.get("roles_responsibilities") or ""),
        "registration_link": _safe_url(notice.company_registration_link),
        "college_registration_link": _safe_url(custom.get("college_registration_link")),
        "registration_deadline": _parse_iso_date(notice.deadline),
        "extra_meta": {
            "intro": notice.intro or "",
            "about": notice.about or "",
            "note": notice.note or "",
            "from_field": notice.from_field or "",
            "from_designation": notice.from_designation or "",
            "to": notice.to or "",
        },
    }

    record, created = PlacementNoticeRecord.objects.update_or_create(notice=notice, defaults=defaults)
    record.batches.set(batch_objs)
    record.departments.set(dept_objs)
    _sync_skill_tags(record.skills, notice.skill_required, custom.get("skills_list"))

    rec_created = 1 if created else 0
    rec_updated = 0 if created else 1
    rec_deactivated = 0

    # Sync job profile rows (one row per role offered)
    table_rows = _resolve_table_data(notice)
    seen_keys = set()
    for idx, row in enumerate(table_rows):
        role_title = str(row.get("position") or row.get("role") or row.get("job_profile") or "").strip()
        ctc_raw = str(row.get("salary") or row.get("ctc") or "").strip()
        emp_type = str(row.get("type") or row.get("employment_type") or "Full-time").strip()
        if not role_title and not ctc_raw:
            continue
        if not role_title:
            role_title = "Role Not Specified"
        rkey = make_row_key("placement", role_title, emp_type)
        # Disambiguate if exact same role/type appears twice in one notice
        if rkey in seen_keys:
            rkey = make_row_key("placement", role_title, emp_type, idx)
        seen_keys.add(rkey)
        ctc_min, ctc_max, ctc_avg = parse_ctc_range_lpa(ctc_raw)
        _, p_created = PlacementJobProfile.objects.update_or_create(
            record=record,
            row_key=rkey,
            defaults={
                "job_profile": role_title[:255],
                "employment_type": emp_type[:100] or "Full-time",
                "ctc_raw": ctc_raw[:150],
                "ctc_min_lpa": ctc_min,
                "ctc_max_lpa": ctc_max,
                "ctc_avg_lpa": ctc_avg,
                "sort_order": idx,
                "is_active": True,
            },
        )
        if p_created:
            rec_created += 1
        else:
            rec_updated += 1

    # Soft-deactivate any previously active job profile no longer present
    deactivated = (
        record.job_profiles.filter(is_active=True)
        .exclude(row_key__in=seen_keys)
        .update(is_active=False)
    )
    rec_deactivated += deactivated

    return record, rec_created, rec_updated, rec_deactivated


def _sync_internship(notice: Notice, user: Optional[User]) -> Tuple[InternshipNoticeRecord, int, int, int]:
    custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
    company_name = extract_company_name_from_notice(notice.subject, custom, notice.company)
    company_obj = _resolve_company(notice, company_name)
    batch_labels, batch_objs, dept_labels, dept_objs = _resolve_batches_and_depts(
        [notice.batch, notice.to, notice.subject],
        [notice.to, notice.eligibility_criteria, custom.get("eligible_departments")],
    )
    session_str = derive_academic_session(_parse_iso_date(notice.date), batch_labels)
    ay = _resolve_academic_year(session_str)

    ppo_raw = custom.get("ppo_available")
    ppo_val = bool(ppo_raw) if isinstance(ppo_raw, bool) else None

    defaults = {
        **_base_kwargs(notice, user, session_str, ay),
        "company": company_obj,
        "company_name": company_name[:255],
        "batch_labels": batch_labels,
        "department_labels": dept_labels,
        "internship_domain": str(custom.get("internship_domain") or "")[:150],
        "eligibility_criteria": notice.eligibility_criteria or "",
        "skills_raw": notice.skill_required or "",
        "duration": str(custom.get("duration") or "")[:100],
        "work_mode": str(custom.get("work_mode") or "")[:50],
        "job_location": (notice.location or "")[:255],
        "start_date": _parse_iso_date(custom.get("start_date")),
        "registration_deadline": _parse_iso_date(notice.deadline),
        "ppo_available": ppo_val,
        "selection_process": notice.walk_in_interview or "",
        "registration_link": _safe_url(notice.company_registration_link),
        "extra_meta": {
            "intro": notice.intro or "",
            "about": notice.about or "",
            "note": notice.note or "",
            "from_field": notice.from_field or "",
            "from_designation": notice.from_designation or "",
            "to": notice.to or "",
        },
    }

    record, created = InternshipNoticeRecord.objects.update_or_create(notice=notice, defaults=defaults)
    record.batches.set(batch_objs)
    record.departments.set(dept_objs)
    _sync_skill_tags(record.skills, notice.skill_required, custom.get("skills_list"))

    rec_created = 1 if created else 0
    rec_updated = 0 if created else 1
    rec_deactivated = 0

    table_rows = _resolve_table_data(notice)
    seen_keys = set()
    for idx, row in enumerate(table_rows):
        role_title = str(row.get("position") or row.get("role") or "").strip()
        offer_type = str(row.get("type") or "Internship").strip()
        stipend_raw = str(row.get("salary") or row.get("stipend") or "").strip()
        if not role_title and not stipend_raw:
            continue
        if not role_title:
            role_title = "Intern"
        rkey = make_row_key("internship", role_title, offer_type)
        if rkey in seen_keys:
            rkey = make_row_key("internship", role_title, offer_type, idx)
        seen_keys.add(rkey)
        stipend_amount, is_paid = parse_stipend(stipend_raw)
        _, r_created = InternshipRoleOffer.objects.update_or_create(
            record=record,
            row_key=rkey,
            defaults={
                "role_title": role_title[:255],
                "offer_type": offer_type[:100] or "Internship",
                "stipend_raw": stipend_raw[:150],
                "stipend_amount": stipend_amount,
                "is_paid": is_paid,
                "sort_order": idx,
                "is_active": True,
            },
        )
        if r_created:
            rec_created += 1
        else:
            rec_updated += 1

    rec_deactivated += (
        record.role_offers.filter(is_active=True)
        .exclude(row_key__in=seen_keys)
        .update(is_active=False)
    )
    return record, rec_created, rec_updated, rec_deactivated


def _sync_training(notice: Notice, user: Optional[User]) -> Tuple[TrainingNoticeRecord, int, int, int]:
    custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
    batch_labels, batch_objs, dept_labels, dept_objs = _resolve_batches_and_depts(
        [notice.batch, notice.to, notice.subject],
        [notice.to, notice.eligibility_criteria, custom.get("departments")],
    )
    session_str = derive_academic_session(_parse_iso_date(notice.date), batch_labels)
    ay = _resolve_academic_year(session_str)

    semester_obj = None
    if custom.get("semester"):
        semester_obj = Semester.resolve(custom.get("semester"))

    training_session_obj = None
    if custom.get("training_session_id"):
        try:
            from training.models import TrainingSession
            training_session_obj = TrainingSession.objects.filter(pk=custom.get("training_session_id")).first()
        except Exception:
            training_session_obj = None

    reasons = custom.get("reasons_to_attend")
    topics = [str(r).strip() for r in reasons if str(r).strip()] if isinstance(reasons, list) else []
    program_name = str(custom.get("topic") or notice.subject or "Training Program").strip()[:255]
    mode_val = str(custom.get("mode") or notice.location or "").strip()

    defaults = {
        **_base_kwargs(notice, user, session_str, ay),
        "program_name": program_name,
        "training_category": str(custom.get("training_category") or "Jobinar / Training")[:100],
        "semester": semester_obj,
        "training_session": training_session_obj,
        "batch_labels": batch_labels,
        "department_labels": dept_labels,
        "training_domain": str(custom.get("training_domain") or "")[:150],
        "topics_covered": topics,
        "trainer_organization": str(custom.get("organiser") or "")[:255],
        "training_mode": mode_val[:100],
        "venue_platform": str(custom.get("venue") or mode_val or "")[:255],
        "start_date": _parse_iso_date(custom.get("session_date")),
        "end_date": _parse_iso_date(custom.get("end_date")),
        "schedule_time": str(custom.get("session_time") or "")[:100],
        "target_participants": notice.eligibility_criteria or notice.to or "",
        "registration_deadline": _parse_iso_date(notice.deadline),
        "company_registration_link": _safe_url(notice.company_registration_link),
        "college_registration_link": _safe_url(custom.get("college_registration_link")),
        "extra_meta": {
            "subject": notice.subject or "",
            "to": notice.to or "",
            "intro": notice.intro or "",
            "registration_callout": str(custom.get("registration_callout") or ""),
            "registration_note": str(custom.get("registration_note") or ""),
            "from_field": notice.from_field or "",
            "from_designation": notice.from_designation or "",
        },
    }

    record, created = TrainingNoticeRecord.objects.update_or_create(notice=notice, defaults=defaults)
    record.batches.set(batch_objs)
    record.departments.set(dept_objs)
    return record, (1 if created else 0), (0 if created else 1), 0


def _sync_infrastructure(notice: Notice, user: Optional[User]) -> Tuple[InfrastructureNoticeRecord, int, int, int]:
    custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
    form_data = custom.get("formData") if isinstance(custom.get("formData"), dict) else {}
    session_str = derive_academic_session(_parse_iso_date(notice.date), None)
    ay = _resolve_academic_year(session_str)

    dept_obj = None
    dept_hint = form_data.get("department") or custom.get("department")
    if dept_hint:
        dept_obj = Department.resolve(dept_hint)

    table_rows = form_data.get("tableRows") if isinstance(form_data.get("tableRows"), list) else []
    categories = [str(r.get("particulars") or "").strip() for r in table_rows if isinstance(r, dict) and str(r.get("requirements") or "").strip()]
    infra_category = str(form_data.get("infra_category") or (categories[0] if categories else "General")).strip()

    defaults = {
        **_base_kwargs(notice, user, session_str, ay),
        "notice_title": (notice.subject or form_data.get("subject") or "Infrastructure Booking")[:255],
        "infra_category": infra_category[:100],
        "department": dept_obj,
        "location_venue": str(form_data.get("location") or notice.location or "")[:255],
        "description": notice.intro or str(form_data.get("introParagraph") or ""),
        "activity_date": _parse_iso_date(form_data.get("activity_date")),
        "start_time": str(form_data.get("start_time") or "")[:20],
        "end_time": str(form_data.get("end_time") or "")[:20],
        "responsible_person": str(form_data.get("responsible_person") or form_data.get("senderName") or notice.from_field or "")[:255],
        "target_users": str(form_data.get("toName") or notice.to or "")[:255],
        "instructions": notice.note or str(form_data.get("note") or ""),
        "extra_meta": {
            "copy_to": str(form_data.get("copyTo") or ""),
            "from_field": notice.from_field or str(form_data.get("signatoryName") or ""),
            "from_designation": notice.from_designation or str(form_data.get("signatoryDesignation") or ""),
        },
    }

    record, created = InfrastructureNoticeRecord.objects.update_or_create(notice=notice, defaults=defaults)
    rec_created = 1 if created else 0
    rec_updated = 0 if created else 1
    seen_keys = set()
    for idx, row in enumerate(table_rows):
        if not isinstance(row, dict):
            continue
        part = str(row.get("particulars") or "").strip()
        req = str(row.get("requirements") or "").strip()
        rem = str(row.get("remarks") or "").strip()
        # Skip unfilled default Infra template rows (particulars pre-filled with empty req/remarks)
        if not req and not rem:
            continue
        rkey = make_row_key("infra", part, idx)
        seen_keys.add(rkey)
        _, i_created = InfrastructureItem.objects.update_or_create(
            record=record,
            row_key=rkey,
            defaults={
                "category_or_particulars": (part or "General")[:255],
                "requirements": req,
                "remarks": rem,
                "sort_order": idx,
                "is_active": True,
            },
        )
        if i_created:
            rec_created += 1
        else:
            rec_updated += 1

    rec_deactivated = (
        record.items.filter(is_active=True)
        .exclude(row_key__in=seen_keys)
        .update(is_active=False)
    )
    return record, rec_created, rec_updated, rec_deactivated


def _sync_duty_chart(notice: Notice, user: Optional[User]) -> Tuple[DutyChartRecord, int, int, int]:
    custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
    form_data = custom.get("formData") if isinstance(custom.get("formData"), dict) else {}
    event_dates = [str(d).strip() for d in (custom.get("eventDates") or form_data.get("eventDates") or []) if str(d).strip()]
    table_data = custom.get("tableData") if isinstance(custom.get("tableData"), list) else []

    notice_dt = _parse_iso_date(notice.date)
    session_str = derive_academic_session(notice_dt, extract_batches(notice.subject, *event_dates))
    ay = _resolve_academic_year(session_str)

    notes_raw = form_data.get("notes")
    notes_str = "\n".join(str(n) for n in notes_raw) if isinstance(notes_raw, list) else (notice.note or "")
    copy_to = form_data.get("copyTo") if isinstance(form_data.get("copyTo"), list) else []

    defaults = {
        **_base_kwargs(notice, user, session_str, ay),
        "title": (notice.subject or form_data.get("subject") or "Duty Chart")[:255],
        "event_name": (notice.subject or form_data.get("subject") or "")[:255],
        "location": (notice.location or form_data.get("location") or "T&P Cell")[:255],
        "event_dates": event_dates,
        "notes": notes_str,
        "copy_to": [str(x) for x in copy_to],
        "extra_meta": {
            "to": notice.to or "",
            "intro": notice.intro or "",
            "from_field": notice.from_field or "",
            "from_designation": notice.from_designation or "",
        },
    }

    record, created = DutyChartRecord.objects.update_or_create(notice=notice, defaults=defaults)
    rec_created = 1 if created else 0
    rec_updated = 0 if created else 1
    seen_keys = set()

    # Pre-cache users by id and exact name for O(1) resolution (never duplicate faculty)
    users_by_id: Dict[str, User] = {}
    users_by_name: Dict[str, User] = {}
    for u in User.objects.exclude(role="student").only("id", "full_name", "email"):
        users_by_id[str(u.id)] = u
        if u.full_name:
            users_by_name[u.full_name.strip().lower()] = u

    for idx, row in enumerate(table_data):
        if not isinstance(row, dict):
            continue
        fac_name = str(row.get("name") or "").strip()
        if not fac_name:
            continue
        fac_user_id = str(row.get("facultyUserId") or "").strip()
        fac_user = users_by_id.get(fac_user_id) or users_by_name.get(fac_name.lower())
        dept_name = str(row.get("department") or "").strip()
        dept_obj = Department.resolve(dept_name) if dept_name else None
        desig = str(row.get("designation") or "").strip()
        emp_id = str(row.get("employeeId") or "").strip()
        start_time = str(row.get("reportingTime") or "").strip()
        end_time = str(row.get("endTime") or "").strip()
        responsibility = str(row.get("roles") or "").strip()

        duty_dates_map = row.get("dutyDates") if isinstance(row.get("dutyDates"), dict) else {}
        assigned_dates = [d for d, flag in duty_dates_map.items() if flag]
        if not assigned_dates:
            assigned_dates = [None]  # type: ignore[list-item]

        for d_str in assigned_dates:
            parsed_d = _parse_iso_date(d_str) if d_str else None
            rkey = make_row_key("duty", fac_user.id if fac_user else fac_name, d_str or "tbd", responsibility[:80])
            if rkey in seen_keys:
                rkey = make_row_key("duty", fac_user.id if fac_user else fac_name, d_str or "tbd", idx)
            seen_keys.add(rkey)
            _, a_created = DutyAssignment.objects.update_or_create(
                record=record,
                row_key=rkey,
                defaults={
                    "faculty_user": fac_user,
                    "faculty_name": fac_name[:255],
                    "employee_id": emp_id[:100],
                    "designation": desig[:255],
                    "department": dept_obj,
                    "department_name": (dept_obj.code if dept_obj else dept_name)[:150],
                    "assigned_responsibility": responsibility,
                    "duty_date": parsed_d,
                    "start_time": start_time[:20],
                    "end_time": end_time[:20],
                    "assigned_date": notice_dt,
                    "sort_order": idx,
                    "is_active": True,
                },
            )
            if a_created:
                rec_created += 1
            else:
                rec_updated += 1

    rec_deactivated = (
        record.assignments.filter(is_active=True)
        .exclude(row_key__in=seen_keys)
        .update(is_active=False)
    )
    return record, rec_created, rec_updated, rec_deactivated


_SYNC_HANDLERS = {
    "Placement": _sync_placement,
    "Internship": _sync_internship,
    "Training": _sync_training,
    "Infrastructure": _sync_infrastructure,
    "Duty Chart": _sync_duty_chart,
}

_REGISTER_MODELS = {
    "Placement": PlacementNoticeRecord,
    "Internship": InternshipNoticeRecord,
    "Training": TrainingNoticeRecord,
    "Infrastructure": InfrastructureNoticeRecord,
    "Duty Chart": DutyChartRecord,
}


def sync_notice_to_register(
    notice: Notice,
    event_type: str = "PUBLISHED",
    user: Optional[User] = None,
) -> NoticeSyncLog:
    """Idempotently synchronize a Notice into its category-specific register.

    - DRAFT notices are skipped (never counted as published opportunities).
    - CANCELLED / CLOSED / ARCHIVED notices update status in place without
      deleting historical records (and create the register first if missing
      when transitioning from a previously published state).
    - Emits a post-commit notification event for Sprint 2 WebSockets.
    """
    category = _canonical_category(notice.notice_type)

    if notice.status == "DRAFT":
        return NoticeSyncLog.objects.create(
            notice=notice,
            category=category,
            event_type=event_type,
            status="SKIPPED",
            version_number=notice.version_count,
            details={"reason": "Draft notices are not synced as published register records."},
            triggered_by=user or notice.updated_by,
        )

    handler = _SYNC_HANDLERS[category]
    model_cls = _REGISTER_MODELS[category]

    try:
        with transaction.atomic():
            if notice.status in ("CANCELLED", "CLOSED", "ARCHIVED"):
                existing = model_cls.objects.filter(notice=notice).first()
                if existing:
                    existing.status = notice.status
                    existing.updated_by = user or notice.updated_by or existing.updated_by
                    existing.source_version = notice.version_count or existing.source_version
                    existing.save(update_fields=["status", "updated_by", "source_version", "last_synced_at", "updated_at"])
                    record, created_c, updated_c, deact_c = existing, 0, 1, 0
                else:
                    # Only materialize if notice had been published before; never invent records for never-published drafts
                    return NoticeSyncLog.objects.create(
                        notice=notice,
                        category=category,
                        event_type=event_type,
                        status="SKIPPED",
                        version_number=notice.version_count,
                        details={"reason": f"No published register record exists for {notice.status} notice."},
                        triggered_by=user or notice.updated_by,
                    )
            else:
                record, created_c, updated_c, deact_c = handler(notice, user)

            from placements.notice_pdf import archive_notice_pdf
            archive_notice_pdf(
                notice,
                force=event_type in ("PUBLISHED", "UPDATED_VERSION", "RESTORED", "MANUAL_RESYNC"),
            )

            sync_log = NoticeSyncLog.objects.create(
                notice=notice,
                category=category,
                event_type=event_type,
                status="SUCCESS",
                version_number=notice.version_count,
                records_created=created_c,
                records_updated=updated_c,
                records_deactivated=deact_c,
                details={
                    "register_id": record.id,
                    "notice_status": notice.status,
                    "pdf_archived": bool(notice.pdf_file),
                },
                triggered_by=user or notice.updated_by,
            )

            NoticeAuditLog.objects.create(
                notice=notice,
                action="SYNCED",
                version_number=notice.version_count,
                performed_by=user or notice.updated_by,
                performed_by_name=getattr(user, "full_name", "") or "",
                performed_by_email=getattr(user, "email", "") or "",
                details={
                    "category": category,
                    "register_id": record.id,
                    "event_type": event_type,
                    "created": created_c,
                    "updated": updated_c,
                    "deactivated": deact_c,
                },
            )

            payload = {
                "event": "notice_data_updated",
                "action": event_type,
                "category": category,
                "notice_id": notice.id,
                "record_id": record.id,
                "status": notice.status,
                "version": notice.version_count,
                "timestamp": timezone.now().isoformat(),
            }
            transaction.on_commit(lambda p=payload: _notify_post_sync(p))
            return sync_log

    except Exception as exc:
        logger.exception("Failed to sync Notice #%s (%s) to register", notice.id, category)
        return NoticeSyncLog.objects.create(
            notice=notice,
            category=category,
            event_type=event_type,
            status="FAILED",
            version_number=notice.version_count,
            error_message=str(exc),
            triggered_by=user or notice.updated_by,
        )
