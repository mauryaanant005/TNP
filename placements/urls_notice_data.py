"""URL configuration for /api/notice-data/ (Sprint 3)."""

from django.urls import path

from placements import registry_analytics, registry_views

urlpatterns = [
    path("overview/", registry_views.NoticeDataOverviewAPIView.as_view(), name="notice-data-overview"),
    # Placement Register
    path("registers/placement/", registry_views.PlacementRegisterListAPIView.as_view(), name="notice-data-placement-list"),
    path("registers/placement/<int:pk>/", registry_views.PlacementRegisterDetailAPIView.as_view(), name="notice-data-placement-detail"),
    # Internship Register
    path("registers/internship/", registry_views.InternshipRegisterListAPIView.as_view(), name="notice-data-internship-list"),
    path("registers/internship/<int:pk>/", registry_views.InternshipRegisterDetailAPIView.as_view(), name="notice-data-internship-detail"),
    # Training Register
    path("registers/training/", registry_views.TrainingRegisterListAPIView.as_view(), name="notice-data-training-list"),
    path("registers/training/<int:pk>/", registry_views.TrainingRegisterDetailAPIView.as_view(), name="notice-data-training-detail"),
    # Infrastructure Register
    path("registers/infrastructure/", registry_views.InfrastructureRegisterListAPIView.as_view(), name="notice-data-infrastructure-list"),
    path("registers/infrastructure/<int:pk>/", registry_views.InfrastructureRegisterDetailAPIView.as_view(), name="notice-data-infrastructure-detail"),
    # Duty Chart Register
    path("registers/duty-chart/", registry_views.DutyChartRegisterListAPIView.as_view(), name="notice-data-duty-chart-list"),
    path("registers/duty-chart/<int:pk>/", registry_views.DutyChartRegisterDetailAPIView.as_view(), name="notice-data-duty-chart-detail"),
    # Stored Digital Notice PDF (view / download / regenerate)
    path("registers/<slug:slug>/<int:pk>/pdf/", registry_views.NoticeRegisterPdfAPIView.as_view(), name="notice-data-register-pdf"),
    # Exports (Excel / CSV)
    path("registers/<slug:slug>/export/", registry_analytics.NoticeRegisterExportAPIView.as_view(), name="notice-data-register-export"),
    # Analytics (all 5 categories + Excel/CSV export with native charts)
    path("analytics/placement/", registry_analytics.PlacementAnalyticsAPIView.as_view(), name="notice-data-analytics-placement"),
    path("analytics/internship/", registry_analytics.InternshipAnalyticsAPIView.as_view(), name="notice-data-analytics-internship"),
    path("analytics/training/", registry_analytics.TrainingAnalyticsAPIView.as_view(), name="notice-data-analytics-training"),
    path("analytics/infrastructure/", registry_analytics.InfrastructureAnalyticsAPIView.as_view(), name="notice-data-analytics-infrastructure"),
    path("analytics/duty-chart/", registry_analytics.DutyChartAnalyticsAPIView.as_view(), name="notice-data-analytics-duty-chart"),
    path("analytics/<slug:slug>/export/", registry_analytics.NoticeAnalyticsExportAPIView.as_view(), name="notice-data-analytics-export"),
    # Sync & Audit History
    path("sync-logs/", registry_views.NoticeSyncLogListAPIView.as_view(), name="notice-data-sync-logs"),
    path("audit-history/", registry_views.NoticeAuditHistoryListAPIView.as_view(), name="notice-data-audit-history"),
    # Admin Resync
    path("resync/", registry_views.NoticeResyncAPIView.as_view(), name="notice-data-resync-all"),
    path("resync/<int:notice_id>/", registry_views.NoticeResyncAPIView.as_view(), name="notice-data-resync-one"),
]
