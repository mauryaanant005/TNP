"""Serializers for Placement Notice Automation workflow."""

import json
import re
from datetime import datetime
from rest_framework import serializers

from placements.models import (
    Company,
    Notice,
    NoticeAuditLog,
    NoticeVersion,
    PlacementOpportunity,
)


class NoticeVersionSerializer(serializers.ModelSerializer):
    created_by_email = serializers.EmailField(source="created_by.email", read_only=True)
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True)

    class Meta:
        model = NoticeVersion
        fields = [
            "id",
            "version_number",
            "title_or_subject",
            "snapshot",
            "changes_summary",
            "created_by_email",
            "created_by_name",
            "created_at",
            "is_current",
        ]
        read_only_fields = fields


class NoticeAuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = NoticeAuditLog
        fields = [
            "id",
            "action",
            "version_number",
            "performed_by_name",
            "performed_by_email",
            "timestamp",
            "details",
            "ip_address",
        ]
        read_only_fields = fields


class NoticeDetailSerializer(serializers.ModelSerializer):
    table_data = serializers.SerializerMethodField()
    roles_responsibilities = serializers.SerializerMethodField()
    company_name = serializers.SerializerMethodField()
    organiser = serializers.SerializerMethodField()
    topic = serializers.SerializerMethodField()
    session_date = serializers.SerializerMethodField()
    session_time = serializers.SerializerMethodField()
    mode = serializers.SerializerMethodField()
    reasons_to_attend = serializers.SerializerMethodField()
    college_registration_link = serializers.SerializerMethodField()
    registration_callout = serializers.SerializerMethodField()
    registration_note = serializers.SerializerMethodField()
    details_heading = serializers.SerializerMethodField()
    company_website = serializers.CharField(source="company.website", read_only=True, default="")
    opportunity_designation = serializers.CharField(source="opportunity.designation", read_only=True, default="")
    created_by_email = serializers.EmailField(source="created_by.email", read_only=True, default="")
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default="")
    updated_by_email = serializers.EmailField(source="updated_by.email", read_only=True, default="")
    latest_version = serializers.SerializerMethodField()
    has_pdf = serializers.SerializerMethodField()

    class Meta:
        model = Notice
        fields = [
            "id",
            "sr_no",
            "to",
            "subject",
            "date",
            "intro",
            "about",
            "eligibility_criteria",
            "roles",
            "roles_responsibilities",
            "table_data",
            "skill_required",
            "documents_to_carry",
            "walk_in_interview",
            "company_registration_link",
            "note",
            "from_field",
            "from_designation",
            "location",
            "deadline",
            "notice_type",
            "status",
            "batch",
            "company",
            "company_name",
            "company_website",
            "opportunity",
            "opportunity_designation",
            "version_count",
            "cloned_from",
            "created_by_email",
            "created_by_name",
            "updated_by_email",
            "organiser",
            "topic",
            "session_date",
            "session_time",
            "mode",
            "reasons_to_attend",
            "college_registration_link",
            "registration_callout",
            "registration_note",
            "details_heading",
            "custom_data",
            "latest_version",
            "has_pdf",
            "pdf_generated_at",
            "pdf_version",
            "created_at",
            "updated_at",
        ]

    def get_has_pdf(self, obj) -> bool:
        return bool(obj.pdf_file)

    def _custom_str(self, obj, key: str) -> str:
        if obj.custom_data and isinstance(obj.custom_data, dict):
            val = obj.custom_data.get(key, "")
            return str(val) if val is not None else ""
        return ""

    def get_company_name(self, obj) -> str:
        if obj.company and obj.company.name:
            return obj.company.name
        return self._custom_str(obj, "company_name")

    def get_organiser(self, obj) -> str:
        return self._custom_str(obj, "organiser")

    def get_topic(self, obj) -> str:
        return self._custom_str(obj, "topic")

    def get_session_date(self, obj) -> str:
        return self._custom_str(obj, "session_date")

    def get_session_time(self, obj) -> str:
        return self._custom_str(obj, "session_time")

    def get_mode(self, obj) -> str:
        return self._custom_str(obj, "mode")

    def get_reasons_to_attend(self, obj) -> list[str]:
        if obj.custom_data and isinstance(obj.custom_data, dict):
            val = obj.custom_data.get("reasons_to_attend", [])
            if isinstance(val, list):
                return [str(v) for v in val]
        return []

    def get_college_registration_link(self, obj) -> str:
        return self._custom_str(obj, "college_registration_link")

    def get_registration_callout(self, obj) -> str:
        return self._custom_str(obj, "registration_callout")

    def get_registration_note(self, obj) -> str:
        return self._custom_str(obj, "registration_note")

    def get_details_heading(self, obj) -> str:
        return self._custom_str(obj, "details_heading")

    def get_table_data(self, obj):
        if obj.custom_data and "table_data" in obj.custom_data:
            return obj.custom_data["table_data"]
        if obj.roles:
            try:
                parsed = json.loads(obj.roles)
                if isinstance(parsed, list):
                    return parsed
            except Exception:
                pass
        return []

    def get_roles_responsibilities(self, obj):
        if obj.custom_data and isinstance(obj.custom_data, dict):
            return obj.custom_data.get("roles_responsibilities", "")
        return ""

    def get_latest_version(self, obj):
        version = obj.versions.filter(is_current=True).first()
        if version:
            return {
                "version_number": version.version_number,
                "changes_summary": version.changes_summary,
                "created_at": version.created_at,
            }
        return None


class NoticeDraftSaveSerializer(serializers.Serializer):
    """Payload for saving or updating an isolated Placement Notice draft."""
    subject = serializers.CharField(max_length=255, required=False, allow_blank=True)
    date = serializers.DateField(required=False, allow_null=True)
    to = serializers.CharField(max_length=255, required=False, allow_blank=True)
    intro = serializers.CharField(required=False, allow_blank=True)
    about = serializers.CharField(required=False, allow_blank=True)
    eligibility_criteria = serializers.CharField(required=False, allow_blank=True)
    roles_responsibilities = serializers.CharField(required=False, allow_blank=True, default="")
    skill_required = serializers.CharField(required=False, allow_blank=True)
    documents_to_carry = serializers.CharField(required=False, allow_blank=True)
    walk_in_interview = serializers.CharField(required=False, allow_blank=True)
    company_registration_link = serializers.CharField(required=False, allow_blank=True)
    college_registration_link = serializers.CharField(required=False, allow_blank=True)
    note = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    from_field = serializers.CharField(max_length=255, required=False, allow_blank=True)
    from_designation = serializers.CharField(max_length=255, required=False, allow_blank=True)
    location = serializers.CharField(max_length=255, required=False, allow_blank=True)
    deadline = serializers.DateField(required=False, allow_null=True)
    sr_no = serializers.CharField(max_length=100, required=False, allow_blank=True)
    opportunity_id = serializers.IntegerField(required=False, allow_null=True)
    company_id = serializers.IntegerField(required=False, allow_null=True)
    batch = serializers.CharField(max_length=50, required=False, allow_blank=True)
    notice_type = serializers.CharField(max_length=50, required=False, allow_blank=True, default="Placement")
    table_data = serializers.ListField(child=serializers.DictField(), required=False)
    skills_list = serializers.ListField(child=serializers.CharField(), required=False)
    organiser = serializers.CharField(max_length=255, required=False, allow_blank=True)
    topic = serializers.CharField(max_length=255, required=False, allow_blank=True)
    session_date = serializers.CharField(max_length=100, required=False, allow_blank=True)
    session_time = serializers.CharField(max_length=100, required=False, allow_blank=True)
    mode = serializers.CharField(max_length=50, required=False, allow_blank=True)
    reasons_to_attend = serializers.ListField(child=serializers.CharField(), required=False)
    registration_callout = serializers.CharField(required=False, allow_blank=True)
    registration_note = serializers.CharField(required=False, allow_blank=True)
    company_name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    details_heading = serializers.CharField(max_length=255, required=False, allow_blank=True)
    custom_data = serializers.DictField(required=False)

    def validate(self, attrs):
        raw_type = (attrs.get("notice_type") or "").strip().lower()

        if raw_type in ("training", "trg"):
            session_date = (attrs.get("session_date") or "").strip()
            if session_date:
                if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", session_date):
                    raise serializers.ValidationError({
                        "session_date": "Session Date must be a valid date in YYYY-MM-DD format (no alphabetic characters)."
                    })
                try:
                    datetime.strptime(session_date, "%Y-%m-%d")
                except ValueError:
                    raise serializers.ValidationError({
                        "session_date": "Session Date is not a valid calendar date."
                    })
                attrs["session_date"] = session_date

            session_time = (attrs.get("session_time") or "").strip()
            if session_time:
                m = re.fullmatch(r"([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?", session_time)
                if not m:
                    raise serializers.ValidationError({
                        "session_time": "Session Time must be a valid 24-hour time in HH:MM format (no alphabetic characters)."
                    })
                attrs["session_time"] = f"{m.group(1)}:{m.group(2)}"

        if raw_type in ("internship", "int"):
            url_re = re.compile(r"^https?://[^\s/$.?#].[^\s]*$", re.IGNORECASE)
            portal_reg_path_re = re.compile(r"^/student/internship/registration/[A-Za-z0-9_-]+/?$")

            def _is_valid_link(val):
                return bool(url_re.match(val) or portal_reg_path_re.match(val))

            def _validate_stipend_value(raw_val, row_label):
                if raw_val is None:
                    return
                stipend_str = str(raw_val).strip()
                if not stipend_str or stipend_str.lower() in ("not specified", "unpaid"):
                    return
                if not re.fullmatch(r"\d+(?:\.\d{1,2})?", stipend_str):
                    raise serializers.ValidationError({
                        "table_data": (
                            f"{row_label}: Stipend must be a valid non-negative numeric amount "
                            "(alphabetic and negative values are not allowed)."
                        )
                    })

            table_data = attrs.get("table_data")
            if isinstance(table_data, list):
                for idx, row in enumerate(table_data):
                    if not isinstance(row, dict):
                        continue
                    _validate_stipend_value(row.get("salary"), f"Row {idx + 1}")

            custom = attrs.get("custom_data")
            if isinstance(custom, dict):
                roles_data = custom.get("roles_data")
                if isinstance(roles_data, list):
                    for idx, role_row in enumerate(roles_data):
                        if not isinstance(role_row, dict):
                            continue
                        _validate_stipend_value(role_row.get("stipend"), f"Role {idx + 1}")
                        dur_val = str(role_row.get("duration_value") or "").strip()
                        if dur_val:
                            try:
                                if float(dur_val) <= 0:
                                    raise ValueError()
                            except ValueError:
                                raise serializers.ValidationError({
                                    "custom_data": f"Role {idx + 1}: Duration must be a positive number."
                                })

                dl_time = str(custom.get("deadline_time") or "").strip()
                if dl_time and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", dl_time):
                    raise serializers.ValidationError({
                        "custom_data": "Registration deadline time must be a valid time in HH:MM format."
                    })

                comp_site = str(custom.get("company_website") or "").strip()
                if comp_site and not url_re.match(comp_site):
                    raise serializers.ValidationError({
                        "custom_data": "Company website must be a valid HTTP or HTTPS URL."
                    })

            college_link = str(attrs.get("college_registration_link") or "").strip()
            if college_link and not _is_valid_link(college_link):
                raise serializers.ValidationError({
                    "college_registration_link": "College registration link must be a valid HTTP/HTTPS URL or portal registration path."
                })

            reg_link = str(attrs.get("company_registration_link") or "").strip()
            if reg_link and not _is_valid_link(reg_link):
                raise serializers.ValidationError({
                    "company_registration_link": "Registration link must be a valid HTTP/HTTPS URL or portal registration path."
                })

        return attrs


class NoticePublishSerializer(serializers.Serializer):
    """Payload for validating and publishing a Notice across all 5 categories."""
    subject = serializers.CharField(max_length=255, required=True)
    date = serializers.DateField(required=True)
    to = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    intro = serializers.CharField(required=False, allow_blank=True, default="")
    about = serializers.CharField(required=False, allow_blank=True)
    eligibility_criteria = serializers.CharField(required=False, allow_blank=True, default="")
    roles_responsibilities = serializers.CharField(required=False, allow_blank=True, default="")
    skill_required = serializers.CharField(required=False, allow_blank=True)
    skills_list = serializers.ListField(child=serializers.CharField(), required=False)
    documents_to_carry = serializers.CharField(required=False, allow_blank=True)
    walk_in_interview = serializers.CharField(required=False, allow_blank=True)
    company_registration_link = serializers.CharField(required=False, allow_blank=True)
    college_registration_link = serializers.CharField(required=False, allow_blank=True)
    note = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    from_field = serializers.CharField(max_length=255, required=False, allow_blank=True)
    from_designation = serializers.CharField(max_length=255, required=False, allow_blank=True)
    location = serializers.CharField(max_length=255, required=False, allow_blank=True)
    deadline = serializers.DateField(required=False, allow_null=True)
    sr_no = serializers.CharField(max_length=100, required=False, allow_blank=True)
    notice_type = serializers.CharField(max_length=50, required=False, allow_blank=True, default="Placement")
    batch = serializers.CharField(max_length=50, required=False, allow_blank=True)
    company_id = serializers.IntegerField(required=False, allow_null=True)
    opportunity_id = serializers.IntegerField(required=False, allow_null=True)
    company_name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    table_data = serializers.ListField(child=serializers.DictField(), required=False)
    custom_data = serializers.DictField(required=False)
