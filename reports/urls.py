from django.urls import path
from . import views

urlpatterns = [
    # Options & Auto-generation
    path("options/", views.report_options, name="report-options"),
    path("generate-from-db/", views.report_generate_from_db, name="report-generate-from-db"),

    # Reports
    path("reports/", views.report_list, name="report-list"),
    path("reports/by-batch/", views.report_by_batch, name="report-by-batch"),
    path("reports/<int:pk>/", views.report_detail, name="report-detail"),
    path("reports/<int:report_pk>/recalculate/", views.report_recalculate, name="report-recalculate"),
    path("reports/<int:report_pk>/export-xlsx/", views.report_export_xlsx, name="report-export-xlsx"),

    # Register entries (nested under report)
    path("reports/<int:report_pk>/entries/", views.register_entry_list, name="entry-list"),
    path("reports/<int:report_pk>/entries/bulk/", views.register_entries_bulk, name="entry-bulk"),
    path("reports/<int:report_pk>/entries/<int:pk>/", views.register_entry_detail, name="entry-detail"),

    # Phase-wise reports (nested under report)
    path("reports/<int:report_pk>/phases/", views.phase_report_list, name="phase-list"),
    path("reports/<int:report_pk>/phases/bulk/", views.phase_reports_bulk, name="phase-bulk"),
    path("reports/<int:report_pk>/phases/<int:pk>/", views.phase_report_detail, name="phase-detail"),

    # Company records
    path("companies/", views.company_record_list, name="company-list"),
    path("companies/<int:pk>/", views.company_record_detail, name="company-detail"),
    path("reports/<int:report_pk>/companies/bulk/", views.company_records_bulk, name="company-bulk"),

    # Digital Mastersheet (unified editable table -> updates all 4 report sheets)
    path("master-sheet/", views.master_sheet_get, name="master-sheet-get"),
    path("master-sheet/save/", views.master_sheet_save, name="master-sheet-save"),
    path("master-sheet/export/", views.master_sheet_export, name="master-sheet-export"),

    # Chunked Master Database Upload (< 500 MB)
    path("master-upload/init/", views.master_upload_init, name="master-upload-init"),
    path("master-upload/<uuid:job_id>/chunk/<int:chunk_index>/", views.master_upload_chunk, name="master-upload-chunk"),
    path("master-upload/<uuid:job_id>/complete/", views.master_upload_complete, name="master-upload-complete"),
    path("master-upload/<uuid:job_id>/status/", views.master_upload_status, name="master-upload-status"),
    path("master-upload/<uuid:job_id>/cancel/", views.master_upload_cancel, name="master-upload-cancel"),
]
