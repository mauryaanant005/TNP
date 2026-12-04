"""Seed the 2027 MCA batch placement report data matching all 4 official TCET sheets."""

from __future__ import annotations

import datetime
from django.core.management.base import BaseCommand
from django.db import transaction
from reports.models import (
    CompanyRecord,
    MasterSheetRow,
    PhaseWiseReport,
    PlacementRegisterEntry,
    PlacementReport,
)


PHASE1_PROCESSES_2027 = [
    {"sr_no": 1, "notice_month": "April", "date_of_process": "09-04-2026 & 09/09/2029", "name_of_employer": "Infosys-Specialist programmer", "employer_category": "CAT-1", "type_of_placement": "HackwithInfy", "salary_lpa": "10.00", "selected": 0, "appeared": 46, "pct_age": "0.00%"},
    {"sr_no": 1, "notice_month": "", "date_of_process": "—", "name_of_employer": "Infosys-Digital Specialist Engineer", "employer_category": "CAT-2", "type_of_placement": "HackwithInfy", "salary_lpa": "6.25", "selected": 1, "appeared": 46, "pct_age": "2.17%"},
    {"sr_no": 2, "notice_month": "June", "date_of_process": "24/06/2026 & 25/06/2026", "name_of_employer": "Tata Consultancy Service-Prime", "employer_category": "CAT-1", "type_of_placement": "Regular", "salary_lpa": "11.59", "selected": 0, "appeared": 42, "pct_age": "0.00%"},
    {"sr_no": 2, "notice_month": "June", "date_of_process": "24/06/2026 & 25/06/2026", "name_of_employer": "Tata Consultancy Service-Digital", "employer_category": "CAT-2", "type_of_placement": "Regular", "salary_lpa": "7.39", "selected": 1, "appeared": 42, "pct_age": "2.38%"},
    {"sr_no": 2, "notice_month": "June", "date_of_process": "24/06/2026 & 25/06/2026", "name_of_employer": "Tata Consultancy Service-Ninja", "employer_category": "CAT-3", "type_of_placement": "Regular", "salary_lpa": "3.62", "selected": 1, "appeared": 42, "pct_age": "2.38%"},
    {"sr_no": 3, "notice_month": "August", "date_of_process": "—", "name_of_employer": "HyperVerge", "employer_category": "CAT-1", "type_of_placement": "AEDP", "salary_lpa": "14.00", "selected": 0, "appeared": 220, "pct_age": "In Process"},
    {"sr_no": 4, "notice_month": "August", "date_of_process": "26/08/2026", "name_of_employer": "C2L BIZ Solutions Pvt. Ltd.", "employer_category": "CAT-3", "type_of_placement": "Regular", "salary_lpa": "3.50", "selected": 2, "appeared": 71, "pct_age": "In Process"},
    {"sr_no": 5, "notice_month": "August", "date_of_process": "04/09/2026", "name_of_employer": "Interactive Brokers Group, Inc.", "employer_category": "CAT-2", "type_of_placement": "AEDP", "salary_lpa": "6.73", "selected": 0, "appeared": 62, "pct_age": "In Process"},
    {"sr_no": 6, "notice_month": "August", "date_of_process": "05/09/2026", "name_of_employer": "Airdawg Labs Caudal AI Labs Pvt. Ltd.", "employer_category": "CAT-2", "type_of_placement": "AEDP", "salary_lpa": "6.00", "selected": 3, "appeared": 43, "pct_age": "6.98%"},
    {"sr_no": 7, "notice_month": "August", "date_of_process": "08/09/2026", "name_of_employer": "LDS infotech Pvt Ltd.", "employer_category": "CAT-3", "type_of_placement": "AEDP", "salary_lpa": "4.80", "selected": 0, "appeared": 22, "pct_age": "0.00%"},
    {"sr_no": 8, "notice_month": "August", "date_of_process": "09/09/2026", "name_of_employer": "WisdmLabs", "employer_category": "CAT-2", "type_of_placement": "AEDP", "salary_lpa": "5.00", "selected": 0, "appeared": 39, "pct_age": "In Process"},
    {"sr_no": 9, "notice_month": "August", "date_of_process": "10/09/2026", "name_of_employer": "Real Value Infospace", "employer_category": "CAT-2", "type_of_placement": "PLI", "salary_lpa": "3.75", "selected": 0, "appeared": 15, "pct_age": "In Process"},
    {"sr_no": 10, "notice_month": "August", "date_of_process": "11/09/2026", "name_of_employer": "Vital Edge Technologies", "employer_category": "CAT-3", "type_of_placement": "AEDP", "salary_lpa": "4.20", "selected": 0, "appeared": 61, "pct_age": "In Process"},
    {"sr_no": 11, "notice_month": "August", "date_of_process": "—", "name_of_employer": "JISA Softech Pvt. Ltd.", "employer_category": "CAT-2", "type_of_placement": "AEDP", "salary_lpa": "5.00", "selected": 0, "appeared": 27, "pct_age": "In Process"},
    {"sr_no": 12, "notice_month": "August", "date_of_process": "—", "name_of_employer": "Hexaware", "employer_category": "CAT-2", "type_of_placement": "AEDP", "salary_lpa": "6.00", "selected": 0, "appeared": 7, "pct_age": "In Process"},
    {"sr_no": 13, "notice_month": "September", "date_of_process": "16/09/2026", "name_of_employer": "PriceLabs", "employer_category": "CAT-2", "type_of_placement": "AEDP", "salary_lpa": "7.50", "selected": 0, "appeared": 11, "pct_age": "In Process"},
    {"sr_no": 14, "notice_month": "September", "date_of_process": "—", "name_of_employer": "Vistex Asia Pacific Pvt. Ltd.", "employer_category": "CAT-3", "type_of_placement": "PLI", "salary_lpa": "4.50", "selected": 0, "appeared": 39, "pct_age": "In Process"},
    {"sr_no": 15, "notice_month": "September", "date_of_process": "23/09/2026", "name_of_employer": "Newgen Software", "employer_category": "CAT-2", "type_of_placement": "PLI", "salary_lpa": "4.25", "selected": 0, "appeared": 36, "pct_age": "In Process"},
    {"sr_no": 16, "notice_month": "September", "date_of_process": "—", "name_of_employer": "2Factor", "employer_category": "CAT-3", "type_of_placement": "AEDP", "salary_lpa": "3.50", "selected": 0, "appeared": 24, "pct_age": "In Process"},
    {"sr_no": 17, "notice_month": "September", "date_of_process": "05/10/2026 &06/10/2026", "name_of_employer": "Capgemini spark", "employer_category": "CAT-3", "type_of_placement": "AEDP", "salary_lpa": "4.25", "selected": 6, "appeared": 96, "pct_age": "6.25%"},
    {"sr_no": 17, "notice_month": "September", "date_of_process": "05/10/2026 &06/10/2026", "name_of_employer": "Capgemini dev", "employer_category": "CAT-2", "type_of_placement": "AEDP", "salary_lpa": "5.75", "selected": 2, "appeared": 96, "pct_age": "2.08%"},
    {"sr_no": 17, "notice_month": "September", "date_of_process": "05/10/2026 &06/10/2026", "name_of_employer": "Capgemini alpha", "employer_category": "CAT-1", "type_of_placement": "AEDP", "salary_lpa": "11.00", "selected": 0, "appeared": 96, "pct_age": "0.00%"},
    {"sr_no": 17, "notice_month": "September", "date_of_process": "05/10/2026 &06/10/2026", "name_of_employer": "Capgemini alpha-stack / root-mind", "employer_category": "CAT-1", "type_of_placement": "AEDP", "salary_lpa": "16.00", "selected": 0, "appeared": 6, "pct_age": "0.00%"},
    {"sr_no": 1, "notice_month": "September", "date_of_process": "08/10/2026 &09/10/2026", "name_of_employer": "Infosys", "employer_category": "CAT-3", "type_of_placement": "Regular", "salary_lpa": "3.60", "selected": 0, "appeared": 68, "pct_age": "In Process"},
    {"sr_no": 18, "notice_month": "October", "date_of_process": "—", "name_of_employer": "Fact Wise", "employer_category": "CAT-3", "type_of_placement": "AEDP", "salary_lpa": "4.00", "selected": 0, "appeared": 67, "pct_age": "In Process"},
    {"sr_no": 19, "notice_month": "October", "date_of_process": "—", "name_of_employer": "Quantum Phinance Pvt. Ltd.", "employer_category": "CAT-2", "type_of_placement": "AEDP", "salary_lpa": "6.00", "selected": 0, "appeared": 62, "pct_age": "In Process"},
]

ENTRIES_2027 = [
    {"sr_no": 1, "branch": "MCA-B", "division": "B", "tnp_uid": "25-MCAB50-27", "student_name": "YADAV ANUJ INDRABALAK URMILA", "employer_visit_date": "09/04/2026 & 09/09/2026", "employer_category": "CAT-2", "placement_type": "HackwithInfy", "employer_name": "Infosys Digital Specialist Engineer", "stipend_offered": "", "salary_lpa": 6.25, "num_offers": 1, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 2, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAA25-27", "student_name": "GUPTA SHOMESH SHASHIDHAR SHASHIKALA", "employer_visit_date": "24/06/2026 & 25/06/2026", "employer_category": "CAT-2", "placement_type": "Regular", "employer_name": "Tata Consultancy Service - Digital", "stipend_offered": "", "salary_lpa": 7.39, "num_offers": 2, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 3, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAA29-27", "student_name": "JADHAV SHRUTI SANJAY POOJA", "employer_visit_date": "24/06/2026 & 25/06/2026", "employer_category": "CAT-3", "placement_type": "Regular", "employer_name": "Tata Consultancy Service - Ninja", "stipend_offered": "", "salary_lpa": 3.62, "num_offers": 1, "dual_offer": True, "campus_on_off": "ON"},
    {"sr_no": 4, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAA32-27", "student_name": "KAZI FIROZ RAHMAN MOHD SADIK PARVEEN", "employer_visit_date": "26/08/2026.", "employer_category": "CAT-3", "placement_type": "PLI", "employer_name": "C2L BIZ Solutions Pvt. Ltd.", "stipend_offered": "7500", "salary_lpa": 3.5, "num_offers": 3, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 5, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAA40-27", "student_name": "LOHAR DINESH ROSHANLAL DEU DEVI", "employer_visit_date": "26/08/2026.", "employer_category": "CAT-3", "placement_type": "PLI", "employer_name": "C2L BIZ Solutions Pvt. Ltd.", "stipend_offered": "7500", "salary_lpa": 3.5, "num_offers": 1, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 6, "branch": "MCA-B", "division": "B", "tnp_uid": "25-MCAB59-27", "student_name": "YADAV SONIYA SABHELAL ASHA", "employer_visit_date": "26/08/2026.", "employer_category": "CAT-3", "placement_type": "PLI", "employer_name": "C2L BIZ Solutions Pvt. Ltd.", "stipend_offered": "7500", "salary_lpa": 3.5, "num_offers": 1, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 7, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAA06-27", "student_name": "CHAUDHARI ABHISHEK SUNIL MEERA", "employer_visit_date": "05-09-2026.", "employer_category": "CAT-2", "placement_type": "PLI", "employer_name": "Airdawg Labs Caudal AI Labs Pvt. Ltd.", "stipend_offered": "10000", "salary_lpa": 6.0, "num_offers": 2, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 8, "branch": "MCA-B", "division": "B", "tnp_uid": "25-MCAB62-27", "student_name": "YASH ARYAN RAKESH KUMAR REKHA", "employer_visit_date": "05-09-2026.", "employer_category": "CAT-2", "placement_type": "PLI", "employer_name": "Airdawg Labs Caudal AI Labs Pvt. Ltd.", "stipend_offered": "10000", "salary_lpa": 6.0, "num_offers": 1, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 9, "branch": "MCA-B", "division": "B", "tnp_uid": "25-MCAB40-27", "student_name": "UPADHYAY HARSH SUBHASHCHANDRA SHYAMBALA", "employer_visit_date": "05/10/2026 &06/10/2026", "employer_category": "CAT-3", "placement_type": "Regular", "employer_name": "Capgemini-spark", "stipend_offered": "", "salary_lpa": 4.25, "num_offers": 8, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 10, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAA03-27", "student_name": "BAGARIA ROHAN PARESH KOMAL", "employer_visit_date": "05/10/2026 &06/10/2026", "employer_category": "CAT-3", "placement_type": "Regular", "employer_name": "Capgemini-spark", "stipend_offered": "", "salary_lpa": 4.25, "num_offers": 1, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 11, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAA47-27", "student_name": "NAIK KANIKA LEKHRAJ SAKSHI", "employer_visit_date": "05/10/2026 &06/10/2026", "employer_category": "CAT-3", "placement_type": "Regular", "employer_name": "Capgemini-spark", "stipend_offered": "", "salary_lpa": 4.25, "num_offers": 1, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 12, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAB36-27", "student_name": "TIWARI ABHISHEK GRIJESH SANGEETA", "employer_visit_date": "05/10/2026 &06/10/2026", "employer_category": "CAT-3", "placement_type": "Regular", "employer_name": "Capgemini-spark", "stipend_offered": "", "salary_lpa": 4.25, "num_offers": 1, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 13, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAA12-27", "student_name": "DIVAKAR SHIVAM RAJESH SUCHETA", "employer_visit_date": "05/10/2026 &06/10/2026", "employer_category": "CAT-3", "placement_type": "Regular", "employer_name": "Capgemini-spark", "stipend_offered": "", "salary_lpa": 4.25, "num_offers": 1, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 14, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAA29-27", "student_name": "JADHAV SHRUTI SANJAY POOJA", "employer_visit_date": "05/10/2026 &06/10/2026", "employer_category": "CAT-3", "placement_type": "Regular", "employer_name": "Capgemini-spark", "stipend_offered": "", "salary_lpa": 4.25, "num_offers": 1, "dual_offer": True, "campus_on_off": "ON"},
    {"sr_no": 15, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAA18-27", "student_name": "GOND PALLAVI PRITHVIRAJ SARITADEVI", "employer_visit_date": "05/10/2026 &06/10/2026", "employer_category": "CAT-2", "placement_type": "Regular", "employer_name": "Capgemini-dev", "stipend_offered": "", "salary_lpa": 5.75, "num_offers": 1, "dual_offer": False, "campus_on_off": "ON"},
    {"sr_no": 16, "branch": "MCA-A", "division": "A", "tnp_uid": "25-MCAA48-27", "student_name": "NAVGHARE SHUBHAM SAMEER SHREYA", "employer_visit_date": "05/10/2026 &06/10/2026", "employer_category": "CAT-2", "placement_type": "Regular", "employer_name": "Capgemini-dev", "stipend_offered": "", "salary_lpa": 5.75, "num_offers": 1, "dual_offer": False, "campus_on_off": "ON"},
]

COMPANIES_2027 = [
    {"company_name": "2Factor", "first_visit_year": "2026", "mnc_status": "", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2024": "—", "2027": "In Process"}, "is_current_batch": True},
    {"company_name": "Airdawg Labs Caudal AI Labs Pvt. Ltd.", "first_visit_year": "2027", "mnc_status": "", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2019": "—", "2020": "—", "2021": "—", "2022": "—", "2023": "—", "2024": "—", "2027": "2"}, "is_current_batch": True},
    {"company_name": "C2L BIZ Solutions Pvt. Ltd.", "first_visit_year": "2021", "mnc_status": "", "criteria_yes_no": "Yes", "technical_yes_no": "No", "batch_data": {"2019": "—", "2020": "—", "2021": "0", "2022": "4", "2023": "6", "2024": "NV", "2027": "3"}, "is_current_batch": True},
    {"company_name": "Capgemini", "first_visit_year": "2016", "mnc_status": "MNCs", "criteria_yes_no": "Yes", "technical_yes_no": "Yes", "batch_data": {"2019": "NV", "2020": "71", "2021": "73", "2022": "14", "2023": "89", "2024": "56", "2027": "8"}, "is_current_batch": True},
    {"company_name": "Fact Wise", "first_visit_year": "", "mnc_status": "", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2027": "In Process"}, "is_current_batch": True},
    {"company_name": "Hexaware", "first_visit_year": "2010", "mnc_status": "Indian Company", "criteria_yes_no": "Yes", "technical_yes_no": "No", "batch_data": {"2019": "1", "2020": "0", "2021": "4", "2022": "7", "2023": "2", "2024": "2", "2027": "In Process"}, "is_current_batch": True},
    {"company_name": "Hyperverge", "first_visit_year": "2025", "mnc_status": "Indian Company", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2019": "—", "2020": "—", "2021": "—", "2022": "—", "2023": "NV", "2024": "NV", "2027": "In Process"}, "is_current_batch": True},
    {"company_name": "Infosys", "first_visit_year": "2006", "mnc_status": "Indian Company", "criteria_yes_no": "Yes", "technical_yes_no": "Yes", "batch_data": {"2019": "78(119)", "2020": "38", "2021": "77", "2022": "41", "2023": "16", "2024": "1", "2027": "1"}, "is_current_batch": True},
    {"company_name": "Interactive Brokers Group, Inc.", "first_visit_year": "2027", "mnc_status": "", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2019": "—", "2020": "—", "2021": "—", "2022": "—", "2023": "—", "2024": "—", "2027": "In Process"}, "is_current_batch": True},
    {"company_name": "JISA Softech Pvt. Ltd", "first_visit_year": "2025", "mnc_status": "", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2023": "NV", "2024": "NV", "2027": "In Process"}, "is_current_batch": True},
    {"company_name": "JISA Softech Pvt. Ltd.", "first_visit_year": "2027", "mnc_status": "", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2027": "In Process"}, "is_current_batch": True},
    {"company_name": "LDS infotech Pvt Ltd.", "first_visit_year": "2025", "mnc_status": "", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2019": "—", "2020": "—", "2021": "—", "2022": "—", "2023": "—", "2024": "—", "2027": "In Process"}, "is_current_batch": True},
    {"company_name": "Newgen", "first_visit_year": "2014", "mnc_status": "", "criteria_yes_no": "Yes", "technical_yes_no": "No", "batch_data": {"2019": "—", "2020": "—", "2021": "1", "2022": "NV", "2023": "NV", "2024": "NV", "2027": "In Process"}, "is_current_batch": True},
    {"company_name": "Newgen Software", "first_visit_year": "2027", "mnc_status": "", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2027": "In Process"}, "is_current_batch": True},
    {"company_name": "PriceLabs", "first_visit_year": "2026", "mnc_status": "MNCs", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2019": "—", "2020": "—", "2021": "—", "2022": "—", "2023": "—", "2024": "—", "2027": "In Process"}, "is_current_batch": True},
    {"company_name": "Quantum Phinance Pvt. Ltd.", "first_visit_year": "", "mnc_status": "", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2027": "In Process"}, "is_current_batch": True},
    {"company_name": "Real Value Infospace LLP", "first_visit_year": "2026", "mnc_status": "Indian Company", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2019": "—", "2020": "—", "2021": "—", "2022": "—", "2023": "—", "2024": "—", "2027": "In Process"}, "is_current_batch": True},
    {"company_name": "Tata Consultancy Services", "first_visit_year": "2006", "mnc_status": "", "criteria_yes_no": "Yes", "technical_yes_no": "No", "batch_data": {"2019": "28", "2020": "35", "2021": "85", "2022": "15", "2023": "24", "2024": "40", "2027": "2"}, "is_current_batch": True},
    {"company_name": "Vistex Asia Pacific Pvt. Ltd.", "first_visit_year": "2012", "mnc_status": "MNCs", "criteria_yes_no": "Yes", "technical_yes_no": "No", "batch_data": {"2019": "0", "2020": "4", "2021": "1", "2022": "0", "2023": "0", "2024": "NV", "2027": "In Process"}, "is_current_batch": True},
    {"company_name": "Vital Edge Technologies", "first_visit_year": "2027", "mnc_status": "", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2027": "In Process"}, "is_current_batch": True},
    {"company_name": "VitalEdge Technologies", "first_visit_year": "2025", "mnc_status": "Indian Company", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2019": "—", "2020": "—", "2021": "—", "2022": "—", "2023": "—", "2024": "NV", "2027": "In Process"}, "is_current_batch": True},
    {"company_name": "WisdmLabs", "first_visit_year": "2014", "mnc_status": "Indian Company", "criteria_yes_no": "", "technical_yes_no": "", "batch_data": {"2019": "0", "2020": "0", "2021": "NV", "2022": "0", "2023": "5", "2024": "0", "2027": "In Process"}, "is_current_batch": True},
]

SIGNATORIES_2027 = {
    "clerk": {"name": "Rajesh Singh", "designation": "Sr.Clerk", "date": "/10/26"},
    "placement_officer": {"name": "Rupali Mane", "designation": "Dy.(Placement Officer)", "date": "/10/26"},
    "dean": {"name": "Dr. Zahir Aalam", "designation": "Dean(TP&IL)", "date": "/10/26"},
    "vice_principal": {"name": "Dr. R.R. Sedamkar", "designation": "Vice-Principal", "date": ""},
}


def _report_is_empty(report: PlacementReport) -> bool:
    """Return True if an existing report row is an unpopulated shell (0 admitted and 0 register entries)."""
    return (
        int(report.admitted_final_year or 0) == 0
        and not report.register_entries.exists()
    )


class Command(BaseCommand):
    """Populate the complete 4-sheet 2027 MCA report idempotently (or repair empty shells)."""

    help = "Seed 2027 MCA batch report data (repairs empty 2027 MCA shell without overwriting edits)"

    def add_arguments(self, parser):
        parser.add_argument(
            "--force",
            action="store_true",
            help="Overwrite existing 2027 MCA report data even if already populated.",
        )

    def handle(self, *args, **options):
        force = bool(options.get("force"))
        with transaction.atomic():
            report, created = PlacementReport.objects.get_or_create(
                batch="2027",
                program="MCA",
                defaults={
                    "ref_no": "TCET/TNP/FRM/IP-06/09",
                    "report_no": "TCET/ T&P / REP  94    of 2026",
                    "revision": "B",
                    "report_date": datetime.date(2026, 10, 16),
                    "admitted_final_year": 125,
                    "opt_out": 4,
                    "interested": 121,
                    "eligible": 117,
                    "not_eligible": 4,
                    "phase1_processes": PHASE1_PROCESSES_2027,
                    "due_date": datetime.date(2026, 9, 27),
                    "completion_date": datetime.date(2026, 9, 24),
                    "reason_if_late": "Capgemini result Declared as on 16/10/2026",
                    "signatories": SIGNATORIES_2027,
                    "copy_to": ["Principal", "Vice Principal", "All Deans", "All HODs"],
                    "extra_metadata": {},
                    "is_draft": False,
                },
            )

            needs_populate = created or force or _report_is_empty(report)
            if not needs_populate:
                self.stdout.write(
                    "PlacementReport 2027 MCA already populated — keeping existing data"
                )
                return

            if not created:
                report.ref_no = report.ref_no or "TCET/TNP/FRM/IP-06/09"
                report.report_no = report.report_no or "TCET/ T&P / REP  94    of 2026"
                report.revision = report.revision or "B"
                report.report_date = report.report_date or datetime.date(2026, 10, 16)
                report.admitted_final_year = 125
                report.opt_out = 4
                report.interested = 121
                report.eligible = 117
                report.not_eligible = 4
                report.phase1_processes = PHASE1_PROCESSES_2027
                report.due_date = datetime.date(2026, 9, 27)
                report.completion_date = datetime.date(2026, 9, 24)
                report.reason_if_late = "Capgemini result Declared as on 16/10/2026"
                report.signatories = SIGNATORIES_2027
                report.copy_to = ["Principal", "Vice Principal", "All Deans", "All HODs"]
                report.extra_metadata = {}
                report.is_draft = False
                report.save()
                self.stdout.write("Repaired existing empty PlacementReport 2027 MCA")
            else:
                self.stdout.write("Created PlacementReport 2027 MCA")

            MasterSheetRow.objects.filter(report=report).delete()
            PlacementRegisterEntry.objects.filter(report=report).delete()
            PlacementRegisterEntry.objects.bulk_create(
                [PlacementRegisterEntry(report=report, **e) for e in ENTRIES_2027]
            )
            self.stdout.write(f"Seeded {len(ENTRIES_2027)} placement register entries")

            # Seed Phase I, II, III breakdowns matching the 4-sheet workbook
            PhaseWiseReport.objects.update_or_create(
                report=report,
                phase="I",
                defaults={
                    "total_admitted": 125,
                    "opt_out": 4,
                    "opted_higher_studies": 0,
                    "interested": 121,
                    "eligible": 117,
                    "companies_visited": 19,
                    "students_placed": 15,
                    "off_campus_placed": 0,
                    "monthly_data": {
                        "JUNE": {"companies": 2, "placed": 3},
                        "JULY": {"companies": 0, "placed": 0},
                        "AUG": {"companies": 10, "placed": 3},
                        "SEPT": {"companies": 4, "placed": 2},
                        "OCT": {"companies": 3, "placed": 7},
                        "NOV": {"companies": 0, "placed": 0},
                        "DEC": {"companies": 0, "placed": 0},
                    },
                    "due_date": datetime.date(2026, 10, 19),
                    "completion_date": datetime.date(2026, 10, 16),
                    "reason_if_late": "Capgemini result Declared as on 16/10/2026",
                },
            )
            PhaseWiseReport.objects.update_or_create(
                report=report,
                phase="II",
                defaults={
                    "total_admitted": 0,
                    "opt_out": 0,
                    "opted_higher_studies": 0,
                    "interested": 0,
                    "eligible": 0,
                    "companies_visited": 0,
                    "students_placed": 0,
                    "off_campus_placed": 0,
                    "monthly_data": {
                        "JAN": {"companies": 0, "placed": 0},
                        "FEB": {"companies": 0, "placed": 0},
                        "MAR": {"companies": 0, "placed": 0},
                        "APR": {"companies": 0, "placed": 0},
                        "MAY": {"companies": 0, "placed": 0},
                    },
                },
            )
            PhaseWiseReport.objects.update_or_create(
                report=report,
                phase="III",
                defaults={
                    "total_admitted": 0,
                    "opt_out": 0,
                    "opted_higher_studies": 0,
                    "interested": 0,
                    "eligible": 0,
                    "companies_visited": 0,
                    "students_placed": 0,
                    "off_campus_placed": 0,
                    "monthly_data": {
                        "APR": {"companies": 0, "placed": 0},
                        "MAY": {"companies": 0, "placed": 0},
                    },
                },
            )

            # Seed exact active 22 company records for this report
            CompanyRecord.objects.filter(report=report).delete()
            CompanyRecord.objects.bulk_create(
                [CompanyRecord(report=report, **c) for c in COMPANIES_2027]
            )
            self.stdout.write(f"Seeded {len(COMPANIES_2027)} company records")
            self.stdout.write(self.style.SUCCESS("Seeding complete"))
