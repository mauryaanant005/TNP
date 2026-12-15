from django.urls import path
from .views import (
    create_company_with_offers,
    create_or_update_internship_notice,
    delete_registered_company,
    notify_eligible_internship_students,
    get_all_companies,
    get_company_with_offers,
    get_internship_notice,
    get_internship_next_serial_number,
    job_application,
    create_job_acceptance,
    get_unverified_internships,
    verify_selected_internships,
    get_verified_internships,
    download_verified_internships,
)

urlpatterns = [
    path("company/register/", create_company_with_offers),
    path("company/register/<str:pk>/", delete_registered_company),
    path("company/<str:pk>/notify/", notify_eligible_internship_students),
    path("company/", get_all_companies),
    path("company/<str:pk>", get_company_with_offers),
    path("job_application/create/<str:pk>", job_application),
    path("job_acceptance/create/", create_job_acceptance),
    path("job-acceptance/create/", create_job_acceptance),
    path("jobs/verify/", get_unverified_internships),
    path("jobs/verify/selected/", verify_selected_internships),
    path("jobs/reports/", get_verified_internships),
    path("jobs/download-report/", download_verified_internships),
    # Notice endpoints
    path("notice/next-serial-number/", get_internship_next_serial_number),
    path("notice/create/<str:company_pk>", create_or_update_internship_notice),
    path("notice/create/<str:company_pk>/", create_or_update_internship_notice),
    path("notice/<str:company_pk>", get_internship_notice),
    path("notice/<str:company_pk>/", get_internship_notice),
    path("company/<str:pk>/", get_company_with_offers),
]