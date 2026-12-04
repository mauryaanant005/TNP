from rest_framework import serializers
from .calculator import compute_report_statistics
from .models import (
    PlacementReport,
    PlacementRegisterEntry,
    CompanyRecord,
    PhaseWiseReport,
    MasterReportUploadJob,
    MasterSheetRow,
)


class PlacementRegisterEntrySerializer(serializers.ModelSerializer):
    class Meta:
        model = PlacementRegisterEntry
        fields = "__all__"


class PhaseWiseReportSerializer(serializers.ModelSerializer):
    sub_total = serializers.ReadOnlyField()
    placement_percentage = serializers.ReadOnlyField()

    class Meta:
        model = PhaseWiseReport
        fields = "__all__"


class CompanyRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = CompanyRecord
        fields = "__all__"


class PlacementReportSerializer(serializers.ModelSerializer):
    register_entries = PlacementRegisterEntrySerializer(many=True, read_only=True)
    phase_reports = PhaseWiseReportSerializer(many=True, read_only=True)
    company_records = CompanyRecordSerializer(many=True, read_only=True)
    statistics = serializers.SerializerMethodField()

    class Meta:
        model = PlacementReport
        fields = "__all__"

    def get_statistics(self, obj):
        return compute_report_statistics(obj)


class PlacementReportListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for list views."""

    class Meta:
        model = PlacementReport
        fields = [
            "id",
            "batch",
            "program",
            "ref_no",
            "report_no",
            "report_date",
            "is_draft",
            "updated_at",
        ]


class MasterReportUploadJobSerializer(serializers.ModelSerializer):
    """Serializer for chunked master database upload job state."""

    class Meta:
        model = MasterReportUploadJob
        fields = [
            "id",
            "file_name",
            "file_size",
            "total_chunks",
            "received_chunks",
            "target_batch",
            "target_program",
            "import_mode",
            "status",
            "progress_pct",
            "progress_message",
            "summary",
            "error_message",
            "created_at",
            "updated_at",
            "completed_at",
        ]
        read_only_fields = fields


class MasterUploadInitSerializer(serializers.Serializer):
    file_name = serializers.CharField(max_length=255)
    file_size = serializers.IntegerField(min_value=1, max_value=500 * 1024 * 1024)
    total_chunks = serializers.IntegerField(min_value=1, max_value=2000)
    target_batch = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    target_program = serializers.CharField(max_length=50, required=False, allow_blank=True, default="AUTO")
    import_mode = serializers.ChoiceField(
        choices=[("replace", "replace"), ("merge", "merge")],
        required=False,
        default="replace",
    )


class GenerateFromDbRequestSerializer(serializers.Serializer):
    batch = serializers.CharField(max_length=50)
    program = serializers.CharField(max_length=50, default="ALL")


class RegisterEntriesBulkRequestSerializer(serializers.Serializer):
    entries = serializers.ListField(child=serializers.DictField(), default=list)


class PhaseWiseBulkRequestSerializer(serializers.Serializer):
    phases = serializers.ListField(child=serializers.DictField(), default=list)


class CompanyRecordsBulkRequestSerializer(serializers.Serializer):
    companies = serializers.ListField(child=serializers.DictField(), default=list)


class MasterSheetRowSerializer(serializers.ModelSerializer):
    class Meta:
        model = MasterSheetRow
        fields = "__all__"


class MasterSheetSaveRequestSerializer(serializers.Serializer):
    batch = serializers.CharField(max_length=50)
    program = serializers.CharField(max_length=50)
    count_mode = serializers.ChoiceField(
        choices=[("auto", "auto"), ("manual", "manual")],
        required=False,
        default="auto",
    )
    cohort_counts = serializers.DictField(required=False, default=dict)
    rows = serializers.ListField(child=serializers.DictField(), default=list)
