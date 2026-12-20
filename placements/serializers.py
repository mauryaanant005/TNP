"""Serializers for placement drives and reports (T-19).

Ported verbatim from `staff/serializers.py` and `placement_officer/
serializers.py`. Field lists are unchanged — they are the API contract, and
`client_app/src/lib/generated/` is built from them, so any change here shows up
as a CI diff (T-22).
"""

from rest_framework import serializers

from placements.models import CategoryRule, CompanyRegistration, JobOffer, Notice
from placements.services import is_student_eligible
from student.models import (
    PlacementCompanyProgress,
    Student,
    StudentOffer,
    StudentPlacementAppliedCompany,
)
from student.serializers import StudentSerializer as BaseStudentSerializer


class NoticeSerializer(serializers.ModelSerializer):
    table_data = serializers.SerializerMethodField()

    class Meta:
        model = Notice
        fields = "__all__"
        extra_kwargs = {
            "subject": {"required": False, "allow_blank": True},
            "date": {"required": False},
            "intro": {"required": False, "allow_blank": True},
            "about": {"required": False, "allow_blank": True},
            "location": {"required": False, "allow_blank": True},
            "company_registration_link": {"required": False, "allow_blank": True},
            "note": {"required": False, "allow_blank": True, "allow_null": True},
            "deadline": {"required": False, "allow_null": True},
        }

    def to_internal_value(self, data):
        if isinstance(data, dict):
            cleaned = dict(data)
            if cleaned.get("deadline") == "":
                cleaned["deadline"] = None
            if cleaned.get("date") == "":
                from django.utils import timezone
                cleaned["date"] = timezone.localdate().isoformat()
            reg_link = str(cleaned.get("company_registration_link") or "").strip()
            if reg_link and not reg_link.startswith(("http://", "https://", "/")):
                cleaned["company_registration_link"] = f"https://{reg_link}"
            else:
                cleaned["company_registration_link"] = reg_link
            # Drop computed / read-only fields sent back by edit forms
            for ro_key in ("id", "table_data", "created_at", "updated_at", "company", "opportunity", "cloned_from", "created_by", "updated_by"):
                cleaned.pop(ro_key, None)
            data = cleaned
        return super().to_internal_value(data)

    def get_table_data(self, obj):
        import json
        if obj.roles:
            try:
                parsed = json.loads(obj.roles)
                if isinstance(parsed, list):
                    return parsed
            except Exception:
                pass
        if hasattr(obj, "companyregistration"):
            offers = obj.companyregistration.job_offers.all()
            if offers.exists():
                return [
                    {
                        "type": "Regular",
                        "salary": offer.salary or "Not specified",
                        "position": offer.role or "Not specified",
                    }
                    for offer in offers
                ]
        if obj.roles:
            return [{"type": "Regular", "salary": "Not specified", "position": obj.roles}]
        return []


class JobOfferSerializer(serializers.ModelSerializer):
    class Meta:
        model = JobOffer
        fields = ["role", "salary", "skills"]
        extra_kwargs = {
            "role": {"required": False, "allow_blank": True},
            "salary": {"required": False, "allow_blank": True},
            "skills": {"required": False, "allow_blank": True},
        }


class FormDataSerializer(serializers.ModelSerializer):
    """A drive: the company, its notice and its roles, written in one request."""

    notice = NoticeSerializer(required=False)
    job_offers = JobOfferSerializer(many=True, required=False)

    class Meta:
        model = CompanyRegistration
        fields = [
            "id",
            "name",
            "batch",
            "min_tenth_marks",
            "min_higher_secondary_marks",
            "min_cgpa",
            "accepted_kt",
            "domain",
            "departments",
            "is_aedp_or_pli",
            "is_aedp_or_ojt",
            "selected_departments",
            "notice",
            "job_offers",
        ]
        extra_kwargs = {
            "id": {"read_only": True},
            "min_tenth_marks": {"required": False, "allow_blank": True},
            "min_higher_secondary_marks": {"required": False, "allow_blank": True},
            "min_cgpa": {"required": False, "allow_blank": True},
            "domain": {"required": False, "allow_blank": True},
            "departments": {"required": False, "allow_blank": True},
            "selected_departments": {"required": False},
        }

    def create(self, validated_data):
        from django.utils import timezone

        notice_data = validated_data.pop("notice", None) or {}
        if not notice_data.get("date"):
            notice_data["date"] = timezone.localdate()
        notice_data.setdefault("subject", f"Campus Recruitment Drive - {validated_data.get('name', '')}")
        notice_data.setdefault("intro", "")
        notice_data.setdefault("location", "")
        notice_data.setdefault("notice_type", "Placement")

        job_offers_data = validated_data.pop("job_offers", [])
        notice = Notice.objects.create(**notice_data)
        form = CompanyRegistration.objects.create(notice=notice, **validated_data)
        for job_data in job_offers_data:
            if any(str(job_data.get(k, "")).strip() for k in ("role", "salary", "skills")):
                JobOffer.objects.create(form=form, **job_data)
        return form

    def update(self, instance, validated_data):
        from django.utils import timezone

        notice_data = validated_data.pop("notice", None)
        if notice_data is not None:
            if instance.notice is None:
                if not notice_data.get("date"):
                    notice_data["date"] = timezone.localdate()
                notice_data.setdefault("subject", f"Campus Recruitment Drive - {instance.name}")
                notice_data.setdefault("intro", "")
                notice_data.setdefault("location", "")
                notice_data.setdefault("notice_type", "Placement")
                instance.notice = Notice.objects.create(**notice_data)
            else:
                for attr, value in notice_data.items():
                    setattr(instance.notice, attr, value)
                instance.notice.save()

        job_offers_data = validated_data.pop("job_offers", None)
        if job_offers_data is not None:
            instance.job_offers.all().delete()
            for job_data in job_offers_data:
                if any(str(job_data.get(k, "")).strip() for k in ("role", "salary", "skills")):
                    JobOffer.objects.create(form=instance, **job_data)

        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()
        return instance


class BasicStudentSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source="user.email", read_only=True)
    full_name = serializers.CharField(source="user.full_name", read_only=True)
    role = serializers.CharField(source="user.role", read_only=True)

    class Meta:
        model = Student
        fields = [
            "email", "full_name", "role",
            "id", "uid", "department", "academic_year", "current_category",
            "is_dse_student", "gender", "dob", "contact", "personal_email",
            "tenth_grade", "higher_secondary_grade", "card", "consent",
            "batch", "cgpa", "attendance", "is_kt", "is_blacklisted",
            "joined_company",
        ]


class PlacementCompanyProgressSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlacementCompanyProgress
        exclude = ["application"]


class InterestedStudentApplicationSerializer(serializers.ModelSerializer):
    student = BasicStudentSerializer(read_only=True)
    progress = PlacementCompanyProgressSerializer(source="application", read_only=True)
    application_id = serializers.UUIDField(source="id")

    class Meta:
        model = StudentPlacementAppliedCompany
        fields = ["application_id", "student", "progress"]


class NotInterestedStudentApplicationSerializer(serializers.ModelSerializer):
    student = BasicStudentSerializer(read_only=True)

    class Meta:
        model = StudentPlacementAppliedCompany
        fields = ["id", "student", "not_interested_reason"]


class CategoryRuleSerializer(serializers.ModelSerializer):
    class Meta:
        model = CategoryRule
        fields = [
            "category",
            "batch",
            "minimum_academic_attendance",
            "minimum_academic_performance",
            "minimum_training_attendance",
            "minimum_training_performance",
        ]


class StudentDetailReportSerializer(serializers.ModelSerializer):
    """One row per student, with a column block per company on the drive.

    Requires `attach_progress()` to have run over the page first — it reads
    `instance.all_progress`.
    """

    student_name = serializers.SerializerMethodField()
    all_offers_list = serializers.SerializerMethodField()

    class Meta:
        model = Student
        fields = [
            "uid", "student_name", "department", "gender",
            "tenth_grade", "higher_secondary_grade", "cgpa",
            "is_kt",
            "all_offers_list",
        ]

    def get_student_name(self, student):
        return student.user.full_name if student.user else ""

    def get_all_offers_list(self, student):
        return [offer.company.name for offer in student.student_offers.all()]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        companies = self.context.get("companies", [])

        progress_by_company = {
            p.application.company_id: p for p in instance.all_progress
        }
        offer_by_company = {o.company_id: o for o in instance.student_offers.all()}

        for company in companies:
            key = f"company_{company.id}"
            progress = progress_by_company.get(company.id)
            offer = offer_by_company.get(company.id)

            # An existing offer implies eligibility even if the rules would say
            # otherwise today - the student demonstrably was eligible when they
            # applied.
            data[f"{key}_eligible"] = is_student_eligible(instance, company) or (
                offer is not None
            )
            for field in [
                "registered", "aptitude_test", "coding_test",
                "technical_interview", "gd", "hr_interview",
            ]:
                data[f"{key}_{field}"] = getattr(progress, field) if progress else False
            data[f"{key}_selected"] = offer is not None

        return data


class StaffStudentDetailSerializer(BaseStudentSerializer):
    """Extends StudentSerializer with user display metadata and live StudentOffer placements."""

    full_name = serializers.SerializerMethodField()
    email = serializers.SerializerMethodField()
    student_offers = serializers.SerializerMethodField()

    def get_full_name(self, obj):
        return obj.user.full_name if obj.user else ""

    def get_email(self, obj):
        return obj.user.email if obj.user else ""

    def get_student_offers(self, obj):
        offers = obj.student_offers.select_related("company", "job_offer").order_by("-offer_date", "company__name")
        return [
            {
                "id": str(o.id),
                "company_id": str(o.company_id),
                "company_name": o.company.name if o.company else "",
                "job_offer_id": str(o.job_offer_id) if o.job_offer_id else None,
                "role": o.role,
                "salary": o.salary,
                "offer_type": o.offer_type,
                "status": o.status,
                "offer_date": o.offer_date.isoformat() if o.offer_date else "",
                "is_aedp_pli": o.is_aedp_pli,
                "is_aedp_ojt": o.is_aedp_ojt,
            }
            for o in offers
        ]
