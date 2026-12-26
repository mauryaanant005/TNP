"""DRF Serializers for Notice Data Management REST APIs (/api/notice-data/)."""

from rest_framework import serializers

from placements.models import NoticeAuditLog


class _NoticePdfFieldsMixin(serializers.ModelSerializer):
    """Shared read-only metadata describing the archived PDF copy of the source notice."""

    has_pdf = serializers.SerializerMethodField()
    pdf_generated_at = serializers.DateTimeField(source="notice.pdf_generated_at", read_only=True, default=None)
    pdf_version = serializers.IntegerField(source="notice.pdf_version", read_only=True, default=None)

    def get_has_pdf(self, obj) -> bool:
        notice = getattr(obj, "notice", None)
        return bool(notice and notice.pdf_file)


_PDF_ARCHIVE_FIELDS = ["has_pdf", "pdf_generated_at", "pdf_version"]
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
    TrainingNoticeRecord,
)


class NoticeAuditSummarySerializer(serializers.ModelSerializer):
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
        ]
        read_only_fields = fields


class NoticeSyncLogSerializer(serializers.ModelSerializer):
    notice_subject = serializers.CharField(source="notice.subject", read_only=True, default="")
    notice_sr_no = serializers.CharField(source="notice.sr_no", read_only=True, default="")
    triggered_by_name = serializers.CharField(source="triggered_by.full_name", read_only=True, default="")
    triggered_by_email = serializers.EmailField(source="triggered_by.email", read_only=True, default="")

    class Meta:
        model = NoticeSyncLog
        fields = [
            "id",
            "notice",
            "notice_subject",
            "notice_sr_no",
            "category",
            "event_type",
            "status",
            "version_number",
            "records_created",
            "records_updated",
            "records_deactivated",
            "error_message",
            "details",
            "triggered_by_name",
            "triggered_by_email",
            "created_at",
        ]
        read_only_fields = fields


class PlacementJobProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlacementJobProfile
        fields = [
            "id",
            "row_key",
            "job_profile",
            "employment_type",
            "ctc_raw",
            "ctc_min_lpa",
            "ctc_max_lpa",
            "ctc_avg_lpa",
            "sort_order",
            "is_active",
        ]
        read_only_fields = fields


class PlacementNoticeRecordSerializer(_NoticePdfFieldsMixin):
    job_profiles = PlacementJobProfileSerializer(many=True, read_only=True)
    skills = serializers.SlugRelatedField(many=True, read_only=True, slug_field="name")
    created_by_email = serializers.EmailField(source="created_by.email", read_only=True, default="")
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default="")
    updated_by_email = serializers.EmailField(source="updated_by.email", read_only=True, default="")
    notice_subject = serializers.CharField(source="notice.subject", read_only=True, default="")

    class Meta:
        model = PlacementNoticeRecord
        fields = [
            "id",
            "notice",
            "notice_subject",
            "serial_number",
            "academic_session",
            "company",
            "company_name",
            "master_opportunity",
            "batch_labels",
            "department_labels",
            "degree_program",
            "eligibility_criteria",
            "min_cgpa",
            "backlogs_allowed",
            "skills",
            "skills_raw",
            "job_location",
            "selection_process",
            "roles_responsibilities",
            "registration_link",
            "college_registration_link",
            "notice_date",
            "registration_deadline",
            "published_at",
            "status",
            "source_version",
            "is_active",
            "created_by_email",
            "created_by_name",
            "updated_by_email",
            "last_synced_at",
            "updated_at",
            "job_profiles",
            "extra_meta",
            *_PDF_ARCHIVE_FIELDS,
        ]
        read_only_fields = fields


class InternshipRoleOfferSerializer(serializers.ModelSerializer):
    class Meta:
        model = InternshipRoleOffer
        fields = [
            "id",
            "row_key",
            "role_title",
            "offer_type",
            "stipend_raw",
            "stipend_amount",
            "is_paid",
            "sort_order",
            "is_active",
        ]
        read_only_fields = fields


class InternshipNoticeRecordSerializer(_NoticePdfFieldsMixin):
    role_offers = InternshipRoleOfferSerializer(many=True, read_only=True)
    skills = serializers.SlugRelatedField(many=True, read_only=True, slug_field="name")
    created_by_email = serializers.EmailField(source="created_by.email", read_only=True, default="")
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default="")
    notice_subject = serializers.CharField(source="notice.subject", read_only=True, default="")

    class Meta:
        model = InternshipNoticeRecord
        fields = [
            "id",
            "notice",
            "notice_subject",
            "serial_number",
            "academic_session",
            "company",
            "company_name",
            "batch_labels",
            "department_labels",
            "internship_domain",
            "eligibility_criteria",
            "skills",
            "skills_raw",
            "duration",
            "work_mode",
            "job_location",
            "start_date",
            "registration_deadline",
            "ppo_available",
            "selection_process",
            "registration_link",
            "notice_date",
            "published_at",
            "status",
            "source_version",
            "created_by_email",
            "created_by_name",
            "last_synced_at",
            "updated_at",
            "role_offers",
            "extra_meta",
            *_PDF_ARCHIVE_FIELDS,
        ]
        read_only_fields = fields


class TrainingNoticeRecordSerializer(_NoticePdfFieldsMixin):
    semester_label = serializers.CharField(source="semester.code", read_only=True, default="")
    created_by_email = serializers.EmailField(source="created_by.email", read_only=True, default="")
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default="")
    notice_subject = serializers.CharField(source="notice.subject", read_only=True, default="")

    class Meta:
        model = TrainingNoticeRecord
        fields = [
            "id",
            "notice",
            "notice_subject",
            "serial_number",
            "academic_session",
            "program_name",
            "training_category",
            "batch_labels",
            "department_labels",
            "semester_label",
            "training_session",
            "training_domain",
            "topics_covered",
            "trainer_organization",
            "training_mode",
            "venue_platform",
            "start_date",
            "end_date",
            "schedule_time",
            "target_participants",
            "registration_deadline",
            "company_registration_link",
            "college_registration_link",
            "notice_date",
            "published_at",
            "status",
            "source_version",
            "created_by_email",
            "created_by_name",
            "last_synced_at",
            "updated_at",
            "extra_meta",
            *_PDF_ARCHIVE_FIELDS,
        ]
        read_only_fields = fields


class InfrastructureItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = InfrastructureItem
        fields = [
            "id",
            "row_key",
            "category_or_particulars",
            "requirements",
            "remarks",
            "sort_order",
            "is_active",
        ]
        read_only_fields = fields


class InfrastructureNoticeRecordSerializer(_NoticePdfFieldsMixin):
    items = InfrastructureItemSerializer(many=True, read_only=True)
    department_code = serializers.CharField(source="department.code", read_only=True, default="")
    created_by_email = serializers.EmailField(source="created_by.email", read_only=True, default="")
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default="")
    notice_subject = serializers.CharField(source="notice.subject", read_only=True, default="")

    class Meta:
        model = InfrastructureNoticeRecord
        fields = [
            "id",
            "notice",
            "notice_subject",
            "serial_number",
            "academic_session",
            "notice_title",
            "infra_category",
            "department_code",
            "location_venue",
            "description",
            "activity_date",
            "start_time",
            "end_time",
            "responsible_person",
            "target_users",
            "instructions",
            "notice_date",
            "published_at",
            "status",
            "source_version",
            "created_by_email",
            "created_by_name",
            "last_synced_at",
            "updated_at",
            "items",
            "extra_meta",
            *_PDF_ARCHIVE_FIELDS,
        ]
        read_only_fields = fields


class DutyAssignmentSerializer(serializers.ModelSerializer):
    faculty_email = serializers.EmailField(source="faculty_user.email", read_only=True, default="")

    class Meta:
        model = DutyAssignment
        fields = [
            "id",
            "row_key",
            "faculty_user",
            "faculty_email",
            "faculty_name",
            "employee_id",
            "designation",
            "department_name",
            "assigned_responsibility",
            "duty_date",
            "start_time",
            "end_time",
            "assigned_date",
            "sort_order",
            "is_active",
        ]
        read_only_fields = fields


class DutyChartRecordSerializer(_NoticePdfFieldsMixin):
    assignments = DutyAssignmentSerializer(many=True, read_only=True)
    created_by_email = serializers.EmailField(source="created_by.email", read_only=True, default="")
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True, default="")
    notice_subject = serializers.CharField(source="notice.subject", read_only=True, default="")

    class Meta:
        model = DutyChartRecord
        fields = [
            "id",
            "notice",
            "notice_subject",
            "serial_number",
            "academic_session",
            "title",
            "event_name",
            "location",
            "event_dates",
            "notes",
            "copy_to",
            "notice_date",
            "published_at",
            "status",
            "source_version",
            "created_by_email",
            "created_by_name",
            "last_synced_at",
            "updated_at",
            "assignments",
            "extra_meta",
            *_PDF_ARCHIVE_FIELDS,
        ]
        read_only_fields = fields
