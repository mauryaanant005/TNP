"""Official 24-column Notice-based Excel Template Generator for Bulk Placement Import."""

import io
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

from placements.bulk_import.constants import CANONICAL_COLUMNS


def generate_company_import_template() -> io.BytesIO:
    """Generate an official .xlsx workbook containing all 24 notice-based canonical headers,

    sample demonstration rows, and styling aligned with TCET institutional guidelines.
    """
    wb = Workbook()
    ws = wb.active
    ws.title = "Company_Import_Template"

    # Header styling: Navy fill (#153F74), white bold text, centered
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    header_fill = PatternFill(start_color="153F74", end_color="153F74", fill_type="solid")
    header_alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    thin_border = Border(
        left=Side(style="thin", color="CCCCCC"),
        right=Side(style="thin", color="CCCCCC"),
        top=Side(style="thin", color="CCCCCC"),
        bottom=Side(style="thin", color="CCCCCC"),
    )

    # 1. Write Header Row
    for col_idx, col_name in enumerate(CANONICAL_COLUMNS, start=1):
        cell = ws.cell(row=1, column=col_idx, value=col_name)
        cell.font = header_font
        cell.alignment = header_alignment
        cell.border = thin_border
        cell.fill = header_fill

    ws.row_dimensions[1].height = 30

    # 2. Sample Data Rows (Sample demonstration values, not persisted automatically)
    sample_rows = [
        [
            1,
            "Placement",
            "TCET/T&P/PMT 101 of 2027",
            "15/01/2027",
            "2027",
            "All Final Year Students",
            "Campus Recruitment Drive for Tata Consultancy Services",
            "Tata Consultancy Services",
            "BE / B.Tech (COMP, IT, AI&DS, AI&ML, CSE, E&CS, E&TC, IOT) - Min 60% throughout, No Live Backlogs",
            "Assistant System Engineer",
            "Develop, test, and maintain enterprise software applications across agile squads.",
            "• Java\n• Python\n• SQL\n• Data Structures\n• Cloud Fundamentals",
            "",
            "7.5 LPA",
            "",
            "Mumbai / Pan India",
            "Full-Time (On-site)",
            "Online Test -> Technical Interview -> HR Round",
            "20/01/2027 by 5:00 PM",
            "https://forms.gle/example-tcs-2027",
            "https://www.tcs.com",
            "Students must carry updated resume and college ID card.",
            "Dr. Zahir Aalam",
            "Dean (TP&IL)",
        ],
        [
            2,
            "Internship",
            "TCET/T&P/INT 25 of 2027",
            "20/01/2027",
            "2028",
            "Third Year Students",
            "Summer Internship Opportunity at JPMorgan Chase & Co.",
            "JPMorgan Chase & Co.",
            "TE (COMP, IT, AI&DS, AI&ML, CSE) - Min 7.5 CGPA, No active KT",
            "Software Engineer Intern",
            "Collaborate with engineering teams to design, build, and test fintech services.",
            "• Algorithms\n• C++\n• Java\n• Problem Solving\n• System Design",
            "INR 50,000 Per Month",
            "",
            "2 Months",
            "Mumbai",
            "Hybrid",
            "Coding Assessment -> Superday Interview",
            "25/01/2027 by 11:00 AM",
            "https://forms.gle/example-jpm-2028",
            "https://www.jpmorganchase.com",
            "PPO consideration subject to internship performance.",
            "Dr. Zahir Aalam",
            "Dean (TP&IL)",
        ],
        [
            3,
            "Placement",
            "TCET/T&P/PMT 105 of 2026",
            "22/01/2026",
            "2026",
            "All Final Year Students",
            "Campus Drive for Deloitte USI",
            "Deloitte USI",
            "All Branches - Min 6.5 CGPA across all semesters",
            "Business Technology Analyst",
            "Support client advisory engagements, data analysis, and technology implementation.",
            "• Communication\n• Analytics\n• SQL\n• Excel\n• Python",
            "",
            "INR 6.5 LPA",
            "",
            "Mumbai / Hyderabad",
            "Hybrid",
            "Aptitude -> Group Discussion -> Personal Interview",
            "28/01/2026 by 4:00 PM",
            "https://forms.gle/example-deloitte-2026",
            "https://www.deloitte.com",
            "All selected students must complete onboarding formalities.",
            "Dr. Zahir Aalam",
            "Dean (TP&IL)",
        ],
    ]

    sample_font = Font(name="Calibri", size=10)
    sample_alignment = Alignment(vertical="top", wrap_text=True)
    center_alignment = Alignment(horizontal="center", vertical="top", wrap_text=True)

    for row_idx, row_data in enumerate(sample_rows, start=2):
        ws.row_dimensions[row_idx].height = 46
        for col_idx, value in enumerate(row_data, start=1):
            cell = ws.cell(row=row_idx, column=col_idx, value=value)
            cell.font = sample_font
            cell.alignment = center_alignment if col_idx in (1, 2, 4, 5, 17) else sample_alignment
            cell.border = thin_border

    # 3. Column widths
    col_widths = {
        "Sr. No.": 8,
        "Notice Type": 14,
        "Notice Serial No.": 24,
        "Notice Date": 14,
        "Batch": 14,
        "To": 22,
        "Sub": 32,
        "Name of the Company": 26,
        "Eligibility Criteria": 38,
        "Designation": 26,
        "Roles & Responsibility": 40,
        "Skills Required": 30,
        "Stipend": 22,
        "Compensation (CTC)": 22,
        "Internship Duration": 18,
        "Location": 20,
        "Mode": 16,
        "Job Conditions / Service Agreement": 34,
        "Registration Deadline": 22,
        "Link for College Registration": 30,
        "Company Website": 26,
        "Note": 32,
        "Signatory": 18,
        "Signatory Designation": 20,
    }
    for col_idx, col_name in enumerate(CANONICAL_COLUMNS, start=1):
        ws.column_dimensions[get_column_letter(col_idx)].width = col_widths.get(col_name, 18)

    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(CANONICAL_COLUMNS))}{len(sample_rows) + 1}"

    # 4. Instructions worksheet
    instructions_ws = wb.create_sheet(title="Instructions")
    instructions = [
        ("TCET Training & Placement Automation - Notice-Based Bulk Import Guidelines", True),
        ("", False),
        ("1. Required Fields:", True),
        ("   - 'Name of the Company', 'Batch', and 'Designation' must be provided on every row.", False),
        ("2. Notice Type:", True),
        ("   - Allowed values: 'Placement', 'Internship', or 'Both' (matches your Notice Excel export).", False),
        ("3. Multiple Roles per Notice:", True),
        ("   - Put each job profile / designation on its own row repeating the same Notice Serial No. & Company.", False),
        ("4. Eligibility Criteria & Departments:", True),
        ("   - Enter the exact eligibility text from the notice (e.g. 'All Branches', 'BE COMP, IT, AI&DS').", False),
        ("   - Eligible branches are automatically extracted from this text during validation.", False),
        ("5. Stipend & Compensation (CTC):", True),
        ("   - Use 'Stipend' for internship/monthly pay (e.g. 'INR 30,000 Per Month' or 'Unpaid').", False),
        ("   - Use 'Compensation (CTC)' for placement packages (e.g. 'INR 4.5 LPA', '7.5 LPA').", False),
        ("6. Legacy Files:", True),
        ("   - Existing 36-column spreadsheets are still automatically recognized during upload.", False),
        ("7. Important Note:", True),
        ("   - Uploading creates a staging preview only. Records are written only after you click Confirm.", False),
    ]

    for r_idx, (text, is_bold) in enumerate(instructions, start=1):
        cell = instructions_ws.cell(row=r_idx, column=1, value=text)
        cell.font = Font(name="Calibri", size=11, bold=is_bold, color="153F74" if is_bold else "000000")

    instructions_ws.column_dimensions["A"].width = 92

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    return output
