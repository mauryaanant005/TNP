"""Normalized Notice Data Management & Analytics models (Sprint 1).

Reuses existing institutional and domain entities without duplication:
- `placements.Notice` (source notice document, OneToOne per register record)
- `placements.Company` & `placements.PlacementOpportunity` (master catalog)
- `institution.Department`, `institution.Batch`, `institution.AcademicYear`, `institution.Semester`
- `training.TrainingSession`
- `base.User`

All child tables support idempotent synchronization via stable `row_key` values
and preserve history via `is_active` soft deactivation instead of hard deletes.
"""

from django.db import models


class SkillTag(models.Model):
    """Canonical normalized skill vocabulary for Placement & Internship analytics."""

    slug = models.SlugField(max_length=100, unique=True)
    name = models.CharField(max_length=100, unique=True)
    category = models.CharField(max_length=50, blank=True, default="general")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "placements_skill_tag"
        ordering = ["name"]

    def __str__(self):
        return self.name


REGISTER_STATUS_CHOICES = [
    ("DRAFT", "Draft"),
    ("PUBLISHED", "Published"),
    ("CANCELLED", "Cancelled"),
    ("CLOSED", "Closed"),
    ("ARCHIVED", "Archived"),
]


class _BaseNoticeRegister(models.Model):
    """Shared lineage, status, and audit metadata for all 5 notice registers."""

    notice = models.OneToOneField(
        "placements.Notice",
        on_delete=models.CASCADE,
        related_name="%(class)s",
    )
    serial_number = models.CharField(max_length=100, blank=True, default="", db_index=True)
    academic_year = models.ForeignKey(
        "institution.AcademicYear",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="%(class)s_set",
    )
    academic_session = models.CharField(max_length=20, blank=True, default="", db_index=True)
    notice_date = models.DateField(null=True, blank=True, db_index=True)
    published_at = models.DateTimeField(null=True, blank=True, db_index=True)
    status = models.CharField(
        max_length=20,
        choices=REGISTER_STATUS_CHOICES,
        default="PUBLISHED",
        db_index=True,
    )
    created_by = models.ForeignKey(
        "base.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="%(class)s_created",
    )
    updated_by = models.ForeignKey(
        "base.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="%(class)s_updated",
    )
    last_synced_at = models.DateTimeField(auto_now=True)
    source_version = models.PositiveIntegerField(default=1)
    is_active = models.BooleanField(default=True, db_index=True)
    extra_meta = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


# ---------------------------------------------------------------------------
# A. PLACEMENT REGISTER
# ---------------------------------------------------------------------------

class PlacementNoticeRecord(_BaseNoticeRegister):
    """Structured register record synced from a Placement Notice.

    Distinguished from `placements.PlacementOpportunity` (the bulk-import
    master catalog) and `reports.PlacementRegisterEntry` (actual student
    placements). Opportunities announced here are NEVER counted as actual
    student placements.
    """

    company = models.ForeignKey(
        "placements.Company",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="placement_notice_records",
    )
    company_name = models.CharField(max_length=255, db_index=True)
    master_opportunity = models.ForeignKey(
        "placements.PlacementOpportunity",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="notice_records",
    )
    batches = models.ManyToManyField(
        "institution.Batch",
        blank=True,
        related_name="placement_notice_records",
    )
    departments = models.ManyToManyField(
        "institution.Department",
        blank=True,
        related_name="placement_notice_records",
    )
    batch_labels = models.JSONField(default=list, blank=True)
    department_labels = models.JSONField(default=list, blank=True)
    degree_program = models.CharField(max_length=150, blank=True, default="")
    eligibility_criteria = models.TextField(blank=True, default="")
    min_cgpa = models.DecimalField(max_digits=4, decimal_places=2, null=True, blank=True)
    backlogs_allowed = models.BooleanField(null=True, blank=True)
    skills = models.ManyToManyField(
        SkillTag,
        blank=True,
        related_name="placement_notice_records",
    )
    skills_raw = models.TextField(blank=True, default="")
    job_location = models.CharField(max_length=255, blank=True, default="")
    selection_process = models.TextField(blank=True, default="")
    roles_responsibilities = models.TextField(blank=True, default="")
    registration_link = models.URLField(max_length=500, blank=True, default="")
    college_registration_link = models.URLField(max_length=500, blank=True, default="")
    registration_deadline = models.DateField(null=True, blank=True, db_index=True)

    class Meta:
        db_table = "placements_notice_placement_record"
        ordering = ["-notice_date", "-id"]
        indexes = [
            models.Index(fields=["status", "notice_date"]),
            models.Index(fields=["company_name", "status"]),
            models.Index(fields=["academic_session", "status"]),
        ]

    def __str__(self):
        return f"Placement Register #{self.id}: {self.company_name} ({self.status})"


class PlacementJobProfile(models.Model):
    """One job profile / CTC offer under a PlacementNoticeRecord.

    Multiple roles offered in a single notice (e.g., Python Developer 6 LPA,
    Java Developer 7 LPA) are stored as separate rows. Missing CTC values are
    stored as NULL — never 0.
    """

    record = models.ForeignKey(
        PlacementNoticeRecord,
        on_delete=models.CASCADE,
        related_name="job_profiles",
    )
    row_key = models.CharField(max_length=64)
    job_profile = models.CharField(max_length=255, db_index=True)
    employment_type = models.CharField(max_length=100, blank=True, default="Full-time")
    ctc_raw = models.CharField(max_length=150, blank=True, default="")
    ctc_min_lpa = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    ctc_max_lpa = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    ctc_avg_lpa = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    sort_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "placements_notice_job_profile"
        ordering = ["sort_order", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["record", "row_key"],
                name="uniq_placement_profile_row_key",
            )
        ]
        indexes = [
            models.Index(fields=["job_profile", "is_active"]),
            models.Index(fields=["record", "is_active"]),
        ]

    def __str__(self):
        return f"{self.job_profile} ({self.ctc_raw or 'N/A'})"


# ---------------------------------------------------------------------------
# B. INTERNSHIP REGISTER
# ---------------------------------------------------------------------------

class InternshipNoticeRecord(_BaseNoticeRegister):
    """Structured register record synced from an Internship Notice."""

    company = models.ForeignKey(
        "placements.Company",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="internship_notice_records",
    )
    company_name = models.CharField(max_length=255, db_index=True)
    batches = models.ManyToManyField(
        "institution.Batch",
        blank=True,
        related_name="internship_notice_records",
    )
    departments = models.ManyToManyField(
        "institution.Department",
        blank=True,
        related_name="internship_notice_records",
    )
    batch_labels = models.JSONField(default=list, blank=True)
    department_labels = models.JSONField(default=list, blank=True)
    internship_domain = models.CharField(max_length=150, blank=True, default="")
    eligibility_criteria = models.TextField(blank=True, default="")
    skills = models.ManyToManyField(
        SkillTag,
        blank=True,
        related_name="internship_notice_records",
    )
    skills_raw = models.TextField(blank=True, default="")
    duration = models.CharField(max_length=100, blank=True, default="")
    work_mode = models.CharField(max_length=50, blank=True, default="")
    job_location = models.CharField(max_length=255, blank=True, default="")
    start_date = models.DateField(null=True, blank=True)
    registration_deadline = models.DateField(null=True, blank=True, db_index=True)
    ppo_available = models.BooleanField(null=True, blank=True)
    selection_process = models.TextField(blank=True, default="")
    registration_link = models.URLField(max_length=500, blank=True, default="")

    class Meta:
        db_table = "placements_notice_internship_record"
        ordering = ["-notice_date", "-id"]
        indexes = [
            models.Index(fields=["status", "notice_date"]),
            models.Index(fields=["company_name", "status"]),
            models.Index(fields=["academic_session", "status"]),
        ]

    def __str__(self):
        return f"Internship Register #{self.id}: {self.company_name} ({self.status})"


class InternshipRoleOffer(models.Model):
    """One internship role / stipend entry under an InternshipNoticeRecord.

    Stipends are kept strictly separate from full-time Placement CTC.
    """

    record = models.ForeignKey(
        InternshipNoticeRecord,
        on_delete=models.CASCADE,
        related_name="role_offers",
    )
    row_key = models.CharField(max_length=64)
    role_title = models.CharField(max_length=255, db_index=True)
    offer_type = models.CharField(max_length=100, blank=True, default="Internship")
    stipend_raw = models.CharField(max_length=150, blank=True, default="")
    stipend_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    is_paid = models.BooleanField(null=True, blank=True)
    sort_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "placements_notice_internship_role"
        ordering = ["sort_order", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["record", "row_key"],
                name="uniq_internship_role_row_key",
            )
        ]

    def __str__(self):
        return f"{self.role_title} ({self.stipend_raw or 'N/A'})"


# ---------------------------------------------------------------------------
# C. TRAINING REGISTER
# ---------------------------------------------------------------------------

class TrainingNoticeRecord(_BaseNoticeRegister):
    """Structured register record synced from a Training / Jobinar Notice."""

    program_name = models.CharField(max_length=255, db_index=True)
    training_category = models.CharField(max_length=100, blank=True, default="")
    batches = models.ManyToManyField(
        "institution.Batch",
        blank=True,
        related_name="training_notice_records",
    )
    departments = models.ManyToManyField(
        "institution.Department",
        blank=True,
        related_name="training_notice_records",
    )
    semester = models.ForeignKey(
        "institution.Semester",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="training_notice_records",
    )
    training_session = models.ForeignKey(
        "training.TrainingSession",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="notice_records",
    )
    batch_labels = models.JSONField(default=list, blank=True)
    department_labels = models.JSONField(default=list, blank=True)
    training_domain = models.CharField(max_length=150, blank=True, default="")
    topics_covered = models.JSONField(default=list, blank=True)
    trainer_organization = models.CharField(max_length=255, blank=True, default="")
    training_mode = models.CharField(max_length=100, blank=True, default="")
    venue_platform = models.CharField(max_length=255, blank=True, default="")
    start_date = models.DateField(null=True, blank=True, db_index=True)
    end_date = models.DateField(null=True, blank=True)
    schedule_time = models.CharField(max_length=100, blank=True, default="")
    target_participants = models.TextField(blank=True, default="")
    registration_deadline = models.DateField(null=True, blank=True)
    company_registration_link = models.URLField(max_length=500, blank=True, default="")
    college_registration_link = models.URLField(max_length=500, blank=True, default="")

    class Meta:
        db_table = "placements_notice_training_record"
        ordering = ["-notice_date", "-id"]
        indexes = [
            models.Index(fields=["status", "notice_date"]),
            models.Index(fields=["academic_session", "status"]),
            models.Index(fields=["start_date", "status"]),
        ]

    def __str__(self):
        return f"Training Register #{self.id}: {self.program_name} ({self.status})"


# ---------------------------------------------------------------------------
# D. INFRASTRUCTURE REGISTER
# ---------------------------------------------------------------------------

class InfrastructureNoticeRecord(_BaseNoticeRegister):
    """Structured register record synced from an Infrastructure Booking Notice."""

    notice_title = models.CharField(max_length=255, db_index=True)
    infra_category = models.CharField(max_length=100, blank=True, default="")
    department = models.ForeignKey(
        "institution.Department",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="infrastructure_notice_records",
    )
    location_venue = models.CharField(max_length=255, blank=True, default="")
    description = models.TextField(blank=True, default="")
    activity_date = models.DateField(null=True, blank=True, db_index=True)
    start_time = models.CharField(max_length=20, blank=True, default="")
    end_time = models.CharField(max_length=20, blank=True, default="")
    responsible_person = models.CharField(max_length=255, blank=True, default="")
    target_users = models.CharField(max_length=255, blank=True, default="")
    instructions = models.TextField(blank=True, default="")

    class Meta:
        db_table = "placements_notice_infra_record"
        ordering = ["-notice_date", "-id"]
        indexes = [
            models.Index(fields=["status", "notice_date"]),
            models.Index(fields=["infra_category", "status"]),
            models.Index(fields=["academic_session", "status"]),
        ]

    def __str__(self):
        return f"Infra Register #{self.id}: {self.notice_title} ({self.status})"


class InfrastructureItem(models.Model):
    """One requirement line item (Particulars / Requirements / Remarks) on an Infrastructure Notice."""

    record = models.ForeignKey(
        InfrastructureNoticeRecord,
        on_delete=models.CASCADE,
        related_name="items",
    )
    row_key = models.CharField(max_length=64)
    category_or_particulars = models.CharField(max_length=255, db_index=True)
    requirements = models.TextField(blank=True, default="")
    remarks = models.TextField(blank=True, default="")
    sort_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "placements_notice_infra_item"
        ordering = ["sort_order", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["record", "row_key"],
                name="uniq_infra_item_row_key",
            )
        ]

    def __str__(self):
        return f"{self.category_or_particulars}"


# ---------------------------------------------------------------------------
# E. DUTY CHART REGISTER
# ---------------------------------------------------------------------------

class DutyChartRecord(_BaseNoticeRegister):
    """Structured register record synced from a Duty Chart Notice."""

    title = models.CharField(max_length=255, db_index=True)
    event_name = models.CharField(max_length=255, blank=True, default="")
    location = models.CharField(max_length=255, blank=True, default="T&P Cell")
    event_dates = models.JSONField(default=list, blank=True)
    notes = models.TextField(blank=True, default="")
    copy_to = models.JSONField(default=list, blank=True)

    class Meta:
        db_table = "placements_notice_duty_record"
        ordering = ["-notice_date", "-id"]
        indexes = [
            models.Index(fields=["status", "notice_date"]),
            models.Index(fields=["academic_session", "status"]),
        ]

    def __str__(self):
        return f"Duty Chart Register #{self.id}: {self.title} ({self.status})"


class DutyAssignment(models.Model):
    """One faculty/staff duty assignment on a specific date for a DutyChartRecord.

    Reuses `base.User` via nullable FK (never creates duplicate faculty rows).
    Custom manual names typed in DutyChart.tsx still persist with `faculty_user=None`.
    """

    record = models.ForeignKey(
        DutyChartRecord,
        on_delete=models.CASCADE,
        related_name="assignments",
    )
    row_key = models.CharField(max_length=64)
    faculty_user = models.ForeignKey(
        "base.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="duty_chart_assignments",
    )
    faculty_name = models.CharField(max_length=255, db_index=True)
    employee_id = models.CharField(max_length=100, blank=True, default="")
    designation = models.CharField(max_length=255, blank=True, default="")
    department = models.ForeignKey(
        "institution.Department",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="duty_chart_assignments",
    )
    department_name = models.CharField(max_length=150, blank=True, default="")
    assigned_responsibility = models.TextField(blank=True, default="")
    duty_date = models.DateField(null=True, blank=True, db_index=True)
    start_time = models.CharField(max_length=20, blank=True, default="")
    end_time = models.CharField(max_length=20, blank=True, default="")
    assigned_date = models.DateField(null=True, blank=True)
    sort_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "placements_notice_duty_assignment"
        ordering = ["duty_date", "sort_order", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["record", "row_key"],
                name="uniq_duty_assignment_row_key",
            )
        ]
        indexes = [
            models.Index(fields=["faculty_name", "is_active"]),
            models.Index(fields=["duty_date", "is_active"]),
            models.Index(fields=["department_name", "is_active"]),
        ]

    def __str__(self):
        return f"{self.faculty_name} — {self.duty_date or 'TBD'}"


# ---------------------------------------------------------------------------
# SYNCHRONIZATION LOG (idempotency & observability)
# ---------------------------------------------------------------------------

class NoticeSyncLog(models.Model):
    """Append-only log of Notice → Register synchronization runs."""

    STATUS_CHOICES = [
        ("SUCCESS", "Success"),
        ("FAILED", "Failed"),
        ("SKIPPED", "Skipped"),
    ]

    notice = models.ForeignKey(
        "placements.Notice",
        on_delete=models.CASCADE,
        related_name="sync_logs",
    )
    category = models.CharField(max_length=50, db_index=True)
    event_type = models.CharField(max_length=50, db_index=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, db_index=True)
    version_number = models.PositiveIntegerField(null=True, blank=True)
    records_created = models.PositiveIntegerField(default=0)
    records_updated = models.PositiveIntegerField(default=0)
    records_deactivated = models.PositiveIntegerField(default=0)
    error_message = models.TextField(blank=True, default="")
    details = models.JSONField(default=dict, blank=True)
    triggered_by = models.ForeignKey(
        "base.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="triggered_notice_syncs",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = "placements_notice_sync_log"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["category", "status", "created_at"]),
            models.Index(fields=["notice", "created_at"]),
        ]

    def __str__(self):
        return f"Sync #{self.id} Notice #{self.notice_id} [{self.category}] {self.status}"
