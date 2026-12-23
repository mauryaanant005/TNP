"""API Views for Duty Chart generation, autofill, and persistence."""

import logging
import re
from datetime import date, datetime
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from base.error_utils import safe_error_payload
from base.models import User, FacultyResponsibility
from base.permissions import HasRole, ROLES
from placements.models import Company, Notice, PlacementOpportunity

logger = logging.getLogger(__name__)

DRIVE_PERMS = [IsAuthenticated, HasRole.of(*ROLES.PLACEMENT_DRIVE)]


def generate_next_dc_serial(year: int = None) -> str:
    """Generate serial number in exact institutional format: TCET/T&P/DC  <seq>   of <year>"""
    curr_year = year or date.today().year
    existing = Notice.objects.filter(
        notice_type="Duty Chart",
        sr_no__icontains="TCET/T&P/DC"
    ).values_list("sr_no", flat=True)

    max_seq = 46  # base sequence starting from 47
    pattern = re.compile(r"TCET/T&P/DC\s+(\d+)\s+of\s+(\d+)", re.IGNORECASE)
    for sr in existing:
        m = pattern.search(sr)
        if m:
            try:
                seq = int(m.group(1))
                if seq > max_seq:
                    max_seq = seq
            except ValueError:
                pass
    next_seq = max_seq + 1
    return f"TCET/T&P/DC  {next_seq}   of {curr_year}"


class DutyChartInitialDataAPIView(APIView):
    """Provides initial data for Duty Chart.
    
    All variable content fields are blank by default.
    Only genuine institutional sequence and current date are provided.
    """
    permission_classes = DRIVE_PERMS

    def get(self, request, *args, **kwargs):
        # Active placement opportunities for optional autofill
        companies = []
        for opp in PlacementOpportunity.objects.select_related("company").all()[:20]:
            c_name = opp.company.name if opp.company else opp.designation
            companies.append({
                "id": opp.id,
                "company_id": opp.company_id,
                "name": c_name,
                "job_title": opp.designation,
                "batch": getattr(opp, "batch", ""),
            })

        # Available faculty and staff from User table for selection in Duty Chart
        faculty_users = []
        user_qs = (
            User.objects.exclude(role="student")
            .prefetch_related("facultyresponsibility_set")
            .order_by("full_name")
        )
        for u in user_qs:
            resp = u.facultyresponsibility_set.first()
            dept = (resp.department or "") if resp else ""
            desig = (resp.designation or "") if resp and resp.designation else u.role.replace("_", " ").title()
            faculty_users.append({
                "id": str(u.id),
                "name": u.full_name,
                "email": u.email,
                "department": dept,
                "designation": desig,
                "role": u.role,
            })

        # Genuine institutional sequence and current date
        next_serial = generate_next_dc_serial()
        today_str = str(date.today())

        # Clean blank template: NO sample faculty names, NO sample dates, NO sample reporting times, NO checkmarks, NO fake responsibilities
        blank_template = {
            "srNo": next_serial,
            "date": today_str,
            "to": "",
            "subject": "",
            "intro": "",
            "eventDates": [],
            "tableData": [
                {
                    "srNo": 1,
                    "name": "",
                    "designation": "",
                    "department": "",
                    "reportingTime": "",
                    "dutyDates": {},
                    "sign": "",
                    "roles": "",
                    "roleGroupId": "",
                }
            ],
            "notes": [],
            "signatoryName": "",
            "signatoryDesignation": "",
            "copyTo": [],
        }

        return Response({
            "success": True,
            "nextSerial": next_serial,
            "currentDate": today_str,
            "companies": companies,
            "facultyList": faculty_users,
            "defaultTemplate": blank_template,
            "tableData": blank_template["tableData"],
        }, status=status.HTTP_200_OK)


class DutyChartDraftListCreateAPIView(APIView):
    """Save or list Duty Chart drafts."""
    permission_classes = DRIVE_PERMS

    def get(self, request, *args, **kwargs):
        qs = Notice.objects.filter(notice_type="Duty Chart")
        if not request.user.is_superuser:
            qs = qs.filter(created_by=request.user)
        drafts = qs.order_by("-updated_at")
        results = []
        for d in drafts:
            custom = d.custom_data if isinstance(d.custom_data, dict) else {}
            results.append({
                "id": d.id,
                "srNo": d.sr_no,
                "subject": d.subject,
                "date": str(d.date),
                "status": d.status,
                "updated_at": d.updated_at.isoformat() if d.updated_at else str(d.date),
                "formData": custom.get("formData", {}),
                "tableData": custom.get("tableData", []),
                "eventDates": custom.get("eventDates", []),
            })
        return Response(results, status=status.HTTP_200_OK)

    def post(self, request, *args, **kwargs):
        payload = request.data or {}
        form_data = payload.get("formData") or {}
        table_data = payload.get("tableData") or []
        event_dates = payload.get("eventDates") or []
        notice_id = payload.get("id") or payload.get("draft_id")

        if not isinstance(form_data, dict):
            return Response({"error": "Invalid formData payload."}, status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(table_data, list):
            return Response({"error": "Invalid tableData payload."}, status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(event_dates, list):
            return Response({"error": "Invalid eventDates payload."}, status=status.HTTP_400_BAD_REQUEST)

        # Validate Notice Date (YYYY-MM-DD, no alphabetic characters)
        notice_date_str = str(form_data.get("date") or "").strip()
        if not notice_date_str:
            parsed_date = date.today()
            notice_date_str = parsed_date.isoformat()
        else:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", notice_date_str):
                return Response(
                    {"error": "Notice Date must be a valid date in YYYY-MM-DD format (no alphabetic characters)."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            try:
                parsed_date = datetime.strptime(notice_date_str, "%Y-%m-%d").date()
            except ValueError:
                return Response(
                    {"error": "Notice Date is not a valid calendar date."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Validate Event Date Columns (each entry must be valid YYYY-MM-DD)
        normalized_event_dates = []
        for d_val in event_dates:
            d_str = str(d_val or "").strip()
            if not d_str:
                continue
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", d_str):
                return Response(
                    {"error": f"Event Date '{d_str}' must be a valid date in YYYY-MM-DD format (no alphabetic characters)."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            try:
                datetime.strptime(d_str, "%Y-%m-%d")
            except ValueError:
                return Response(
                    {"error": f"Event Date '{d_str}' is not a valid calendar date."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            normalized_event_dates.append(d_str)

        # Validate Reporting Time in each Duty Roster row (HH:MM 24-hour format)
        for idx, row in enumerate(table_data):
            if not isinstance(row, dict):
                continue
            raw_time = row.get("reportingTime")
            if raw_time is None:
                continue
            time_str = str(raw_time).strip()
            if not time_str:
                continue
            m_time = re.fullmatch(r"([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?", time_str)
            if not m_time:
                return Response(
                    {
                        "error": (
                            f"Row {idx + 1}: Reporting Time '{time_str}' must be a valid 24-hour time "
                            "in HH:MM format (no alphabetic characters)."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            row["reportingTime"] = f"{m_time.group(1)}:{m_time.group(2)}"

        sr_no = str(form_data.get("srNo") or "").strip()[:100] or generate_next_dc_serial()
        subject = str(form_data.get("subject") or "").strip()[:255] or "Duty Chart"
        raw_notes = form_data.get("notes")
        if isinstance(raw_notes, list):
            note_text = "\n".join(str(n) for n in raw_notes if n is not None)
        elif raw_notes is None:
            note_text = ""
        else:
            note_text = str(raw_notes)

        form_data_clean = dict(form_data)
        form_data_clean["date"] = notice_date_str
        form_data_clean["eventDates"] = normalized_event_dates

        with transaction.atomic():
            if notice_id:
                notice = get_object_or_404(Notice, id=notice_id, notice_type="Duty Chart")
                if notice.created_by and notice.created_by != request.user and not request.user.is_superuser:
                    return Response(
                        {"error": "Access denied. You cannot modify another user's Duty Chart draft."},
                        status=status.HTTP_403_FORBIDDEN,
                    )
            else:
                notice = Notice(notice_type="Duty Chart", created_by=request.user)

            notice.sr_no = sr_no
            notice.subject = subject
            notice.date = parsed_date
            notice.intro = str(form_data.get("intro") or "")
            notice.to = str(form_data.get("to") or "")[:255]
            notice.note = note_text
            notice.from_field = str(form_data.get("signatoryName") or "")[:255]
            notice.from_designation = str(form_data.get("signatoryDesignation") or "")[:255]
            notice.status = payload.get("status", "DRAFT")
            notice.location = str(form_data.get("location") or "T&P Cell")[:255]

            if not notice.created_by:
                notice.created_by = request.user
            notice.updated_by = request.user

            notice.custom_data = {
                "formData": form_data_clean,
                "tableData": table_data,
                "eventDates": normalized_event_dates,
            }
            notice.save()

        return Response({
            "success": True,
            "id": notice.id,
            "srNo": notice.sr_no,
            "status": notice.status,
            "updated_at": notice.updated_at.isoformat() if notice.updated_at else str(notice.date),
            "message": "Duty Chart saved successfully.",
        }, status=status.HTTP_201_CREATED if not notice_id else status.HTTP_200_OK)


class DutyChartDetailAPIView(APIView):
    """Retrieve or delete a specific Duty Chart record."""
    permission_classes = DRIVE_PERMS

    def get(self, request, pk, *args, **kwargs):
        notice = get_object_or_404(Notice, pk=pk, notice_type="Duty Chart")
        if notice.created_by and notice.created_by != request.user and not request.user.is_superuser:
            return Response(
                {"error": "Access denied. You cannot view another user's Duty Chart."},
                status=status.HTTP_403_FORBIDDEN,
            )
        custom = notice.custom_data if isinstance(notice.custom_data, dict) else {}
        return Response({
            "id": notice.id,
            "srNo": notice.sr_no,
            "subject": notice.subject,
            "date": str(notice.date),
            "status": notice.status,
            "updated_at": notice.updated_at.isoformat() if notice.updated_at else str(notice.date),
            "formData": custom.get("formData", {}),
            "tableData": custom.get("tableData", []),
            "eventDates": custom.get("eventDates", []),
        }, status=status.HTTP_200_OK)

    def delete(self, request, pk, *args, **kwargs):
        notice = get_object_or_404(Notice, pk=pk, notice_type="Duty Chart")
        if (
            notice.created_by
            and notice.created_by != request.user
            and not request.user.is_superuser
        ):
            return Response(
                {"error": "Access denied. You cannot delete another user's Duty Chart."},
                status=status.HTTP_403_FORBIDDEN,
            )
        notice.delete()
        return Response({"success": True, "message": "Duty Chart draft deleted."}, status=status.HTTP_200_OK)


class DutyChartPublishAPIView(APIView):
    """Publish a Duty Chart notice and synchronize its assignments to DutyChartRecord."""
    permission_classes = DRIVE_PERMS

    def post(self, request, pk, *args, **kwargs):
        from django.core.exceptions import ValidationError
        from placements import notice_service

        notice_obj = get_object_or_404(Notice, pk=pk, notice_type="Duty Chart")
        if notice_obj.created_by and notice_obj.created_by != request.user and not request.user.is_superuser:
            return Response(
                {"error": "Access denied. You cannot publish another user's Duty Chart."},
                status=status.HTTP_403_FORBIDDEN,
            )
        ip_addr = (request.META.get("HTTP_X_FORWARDED_FOR") or "").split(",")[0].strip() or request.META.get("REMOTE_ADDR")
        try:
            notice, version = notice_service.publish_notice_service(
                user=request.user,
                notice_id=pk,
                data={},
                ip_address=ip_addr,
            )
            return Response({
                "success": True,
                "id": notice.id,
                "status": notice.status,
                "version_number": version.version_number,
                "message": f"Duty Chart published (Version {version.version_number}).",
            }, status=status.HTTP_200_OK)
        except ValidationError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
