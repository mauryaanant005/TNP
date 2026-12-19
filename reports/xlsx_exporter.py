"""Official TCET 4-sheet Excel (.xlsx) workbook generator matching source workbook structure & bar charts."""

from __future__ import annotations

import io
from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from .calculator import PHASE_MONTHS, compute_report_statistics
from .models import CompanyRecord, PlacementReport

THIN_SIDE = Side(style="thin", color="334155")
CELL_BORDER = Border(top=THIN_SIDE, right=THIN_SIDE, bottom=THIN_SIDE, left=THIN_SIDE)
HEADER_FILL = PatternFill(start_color="E8F0FE", end_color="E8F0FE", fill_type="solid")
SUBHEADER_FILL = PatternFill(start_color="F1F5F9", end_color="F1F5F9", fill_type="solid")
HIGHLIGHT_FILL = PatternFill(start_color="DCFCE7", end_color="DCFCE7", fill_type="solid")

FONT_TITLE = Font(name="Calibri", size=14, bold=True, color="0F172A")
FONT_SUBTITLE = Font(name="Calibri", size=11, bold=True, color="153F74")
FONT_TH = Font(name="Calibri", size=10, bold=True, color="0F172A")
FONT_TD = Font(name="Calibri", size=10, bold=False, color="1E293B")
FONT_TD_BOLD = Font(name="Calibri", size=10, bold=True, color="0F172A")


def _apply_border_and_align(ws, min_row, max_row, min_col, max_col, align="left", bold=False, fill=None):
    for r in range(min_row, max_row + 1):
        for c in range(min_col, max_col + 1):
            cell = ws.cell(r, c)
            cell.border = CELL_BORDER
            cell.alignment = Alignment(horizontal=align, vertical="center", wrap_text=True)
            if bold:
                cell.font = FONT_TH
            elif not cell.font or cell.font.name == "Calibri":
                cell.font = FONT_TD
            if fill:
                cell.fill = fill


def generate_official_xlsx(report: PlacementReport) -> io.BytesIO:
    """Generate the 4-sheet official TCET Placement Report (.xlsx) with formulas and bar charts."""
    wb = Workbook()
    stats = compute_report_statistics(report)
    entries = list(report.register_entries.all().order_by("sr_no"))
    processes = report.phase1_processes or []
    phase_reports = {p.phase: p for p in report.phase_reports.all()}

    report_companies = list(CompanyRecord.objects.filter(report=report).order_by("company_name"))
    if not report_companies:
        report_companies = list(CompanyRecord.objects.filter(report__isnull=True).order_by("company_name"))

    # =========================================================================
    # SHEET 1: Report (TCET/TNP/FRM/IP-06/09)
    # =========================================================================
    ws = wb.active
    ws.title = "Report"
    ws.views.sheetView[0].showGridLines = True

    ws.merge_cells("B1:R1")
    ws["B1"] = "TCET"
    ws["B1"].font = FONT_TITLE
    ws["B1"].alignment = Alignment(horizontal="center", vertical="center")

    ws.merge_cells("B2:H2")
    ws["B2"] = report.ref_no or "TCET/TNP/FRM/IP-06/09"
    ws["B2"].font = FONT_TH
    ws["Q2"] = f"Revision: {report.revision or 'B'}"
    ws["Q2"].font = FONT_TH
    ws.merge_cells("Q2:R2")

    ws.merge_cells("B3:H3")
    ws["B3"] = f"REF: {report.report_no or 'TCET/ T&P / REP 94'}"
    ws["B3"].font = FONT_TH
    ws.merge_cells("Q3:R3")
    ws["Q3"] = str(report.report_date or "")
    ws["Q3"].alignment = Alignment(horizontal="right", vertical="center")

    ws.merge_cells("B4:R4")
    ws["B4"] = f"Placement Data Analysis ({report.batch} Batch) — {report.program}"
    ws["B4"].font = FONT_SUBTITLE
    ws["B4"].alignment = Alignment(horizontal="center", vertical="center")

    ws.merge_cells("B5:R5")
    ws["B5"] = "Employer Category Cat-1 represents Super Dream Companies, Cat-2 represents Dream Companies, and Cat-3 represents Normal Companies."
    ws["B5"].font = Font(name="Calibri", size=9, italic=True, color="475569")

    # Section 01, 02, 03 Headers (Rows 6-8)
    ws.merge_cells("B6:H7")
    ws["B6"] = "Placement Statistics for Phase-I (01)"
    ws.merge_cells("I6:K7")
    ws["I6"] = report.program
    ws.merge_cells("L6:P7")
    ws["L6"] = "Students Admission, Consent & Eligibility (02)"
    ws.merge_cells("Q6:R6")
    ws["Q6"] = "Student Placed with a Single offer in Phase-I (03)"
    ws.merge_cells("Q7:R7")
    ws["Q7"] = f"Batch ({report.batch})"
    _apply_border_and_align(ws, 6, 7, 2, 18, align="center", bold=True, fill=HEADER_FILL)

    headers_r8 = [
        "Sr. No.", "Month of Notice Prepared", "Date of Process", "Name of Employer",
        "Employer Category", "Placement Types", "Salary Offered (LPA)", "Selected",
        "Appeared & Register", "% age", "Admitted in Final Year", "Opt Out of Campus Placement",
        "Interested in Placement", "Eligible for Placement", "Not-Eligible for Placement",
        "Companies Visited", "Students Placed",
    ]
    for col_idx, htext in enumerate(headers_r8, start=2):
        ws.cell(8, col_idx, htext)
    _apply_border_and_align(ws, 8, 8, 2, 18, align="center", bold=True, fill=SUBHEADER_FILL)

    start_proc_row = 9
    row_count = max(len(processes), 1)
    for idx in range(row_count):
        r = start_proc_row + idx
        if processes:
            p = processes[idx]
            ws.cell(r, 2, p.get("sr_no", ""))
            ws.cell(r, 3, p.get("notice_month", ""))
            ws.cell(r, 4, p.get("date_of_process", "—"))
            ws.cell(r, 5, p.get("name_of_employer", ""))
            ws.cell(r, 6, p.get("employer_category", ""))
            ws.cell(r, 7, p.get("type_of_placement", ""))
            try:
                sal_num = float(p.get("salary_lpa") or 0)
                ws.cell(r, 8, sal_num if sal_num > 0 else p.get("salary_lpa", ""))
            except (TypeError, ValueError):
                ws.cell(r, 8, p.get("salary_lpa", ""))
            sel = int(p.get("selected") or 0)
            app = int(p.get("appeared") or 0)
            ws.cell(r, 9, sel)
            ws.cell(r, 10, app)
            if str(p.get("pct_age", "")).lower() == "in process" or app == 0:
                ws.cell(r, 11, p.get("pct_age") or "In Process")
            else:
                ws.cell(r, 11, f"=I{r}/J{r}")
                ws.cell(r, 11).number_format = "0.00%"
        else:
            ws.cell(r, 5, "No Phase-I drive rows recorded yet")

    end_proc_row = start_proc_row + row_count - 1
    _apply_border_and_align(ws, start_proc_row, end_proc_row, 2, 11, align="center")
    for r in range(start_proc_row, end_proc_row + 1):
        ws.cell(r, 5).alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

    # Merged columns L..R for Section (02) and (03) spanning top table height
    summary_vals = [
        report.admitted_final_year,
        report.opt_out,
        report.interested or max(0, report.admitted_final_year - report.opt_out),
        report.eligible,
        report.not_eligible or max(0, (report.interested or 0) - (report.eligible or 0)),
        stats["companies_visited"],
        stats["students_placed"],
    ]
    for offset, val in enumerate(summary_vals):
        col = 12 + offset
        if end_proc_row > start_proc_row:
            ws.merge_cells(start_row=start_proc_row, start_column=col, end_row=end_proc_row, end_column=col)
        ws.cell(start_proc_row, col, val)
    _apply_border_and_align(ws, start_proc_row, end_proc_row, 12, 18, align="center", bold=True)

    # Row: Companies Visited in Phase-I total
    tot_row = end_proc_row + 1
    ws.merge_cells(start_row=tot_row, start_column=3, end_row=tot_row, end_column=8)
    ws.cell(tot_row, 3, "Companies Visited in Phase – I")
    ws.merge_cells(start_row=tot_row, start_column=9, end_row=tot_row, end_column=11)
    ws.cell(tot_row, 9, stats["companies_visited"])
    ws.merge_cells(start_row=tot_row, start_column=12, end_row=tot_row, end_column=18)
    _apply_border_and_align(ws, tot_row, tot_row, 2, 18, align="center", bold=True, fill=SUBHEADER_FILL)

    # Sections 04..07 Table (Rows s0 .. s0+21)
    s0 = tot_row + 2
    ws.merge_cells(start_row=s0, start_column=2, end_row=s0, end_column=8)
    ws.cell(s0, 2, "Placement Statistics")
    ws.merge_cells(start_row=s0, start_column=9, end_row=s0, end_column=10)
    ws.cell(s0, 9, report.program)
    ws.cell(s0, 11, "%")
    ws.merge_cells(start_row=s0, start_column=12, end_row=s0, end_column=16)
    ws.cell(s0, 12, "Statistical Visuals (Charts)")
    ws.merge_cells(start_row=s0, start_column=17, end_row=s0, end_column=18)
    ws.cell(s0, 17, f"Batch ({report.batch})")
    _apply_border_and_align(ws, s0, s0, 2, 18, align="center", bold=True, fill=HEADER_FILL)

    stat_rows_spec = [
        ("Number of Students Placed (04)", "Total Offers", stats["total_offers"], f"=I{s0+1}/I{s0+9}", True),
        ("", "Total Single Offers (On Campus)", stats["single_offers_on_campus"], f"=I{s0+2}/I{s0+9}", True),
        ("", "Off-Campus Offers", stats["off_campus"], f"=I{s0+3}/I{s0+9}", True),
        ("", "Cumulative Figures (On+Off Campus) out of Interested", f"=I{s0+2}+I{s0+3}", f"=I{s0+4}/I{s0+9}", True),
        ("", "Cumulative Figures (On+Off Campus) out of Eligible", stats["cumulative_eligible"], f"=I{s0+5}/I{s0+10}", True),
        ("", "Cumulative Figures (On+Off Campus) out of Not Eligible", stats["cumulative_not_eligible"], f"=IF(I{s0+11}>0,I{s0+6}/I{s0+11},0)", True),
        ("Students Admission and Consent (05)", "Students Admitted in Final Year", report.admitted_final_year, "NA", False),
        ("", "Opt Out of Campus Placement", report.opt_out, f"=I{s0+8}/I{s0+7}", True),
        ("", "Students Interested in Placement", report.interested, f"=I{s0+9}/I{s0+7}", True),
        ("", "Students Eligible for Placement", report.eligible, f"=I{s0+10}/I{s0+9}", True),
        ("", "Students Not-Eligible for Placement", report.not_eligible, f"=I{s0+11}/I{s0+9}", True),
        ("Percentage of Placement (06)", "% of Placement out of Interested Students in Placement", f"=I{s0+4}/I{s0+9}", f"=I{s0+12}", True),
        ("", "% of Placement out of Eligible students for Placement", f"=I{s0+5}/I{s0+10}", f"=I{s0+13}", True),
        ("", "% of Placement out of Not-Eligible students for Placement", f"=IF(I{s0+11}>0,I{s0+6}/I{s0+11},0)", f"=I{s0+14}", True),
        ("Quality of Placement (07)", "No of Super Dream/Dream", stats["super_dream_dream_count"], f"=I{s0+15}/I{s0+9}", True),
        ("", "Maximum Salary (INR-LPA)", stats["salary"]["max"] or 0, "", False),
        ("", "Minimum Salary (INR-LPA)", stats["salary"]["min"] or 0, "", False),
        ("", "Average Salary (INR-LPA)", stats["salary"]["avg"] or 0, "", False),
        ("", "Median Salary (INR-LPA)", stats["salary"]["median"] or 0, "", False),
        ("", "Mode Salary (INR-LPA)", stats["salary"]["mode"] or 0, "", False),
        ("", "No of Companies Visited", stats["companies_visited"], "", False),
    ]

    for idx, (sec_lbl, param_lbl, val, pct_formula, is_pct) in enumerate(stat_rows_spec, start=1):
        r = s0 + idx
        if sec_lbl:
            ws.cell(r, 2, sec_lbl)
        ws.merge_cells(start_row=r, start_column=3, end_row=r, end_column=8)
        ws.cell(r, 3, param_lbl)
        ws.merge_cells(start_row=r, start_column=9, end_row=r, end_column=10)
        ws.cell(r, 9, val)
        if idx in (12, 13, 14):
            ws.cell(r, 9).number_format = "0.00%"
        ws.cell(r, 11, pct_formula)
        if is_pct:
            ws.cell(r, 11).number_format = "0.00%"
        ws.merge_cells(start_row=r, start_column=17, end_row=r, end_column=18)
        ws.cell(r, 17, f"=I{r}")
        if idx in (12, 13, 14):
            ws.cell(r, 17).number_format = "0.00%"

    # Merge left section group labels B
    ws.merge_cells(start_row=s0 + 1, start_column=2, end_row=s0 + 6, end_column=2)
    ws.merge_cells(start_row=s0 + 7, start_column=2, end_row=s0 + 11, end_column=2)
    ws.merge_cells(start_row=s0 + 12, start_column=2, end_row=s0 + 14, end_column=2)
    ws.merge_cells(start_row=s0 + 15, start_column=2, end_row=s0 + 21, end_column=2)
    _apply_border_and_align(ws, s0 + 1, s0 + 21, 2, 11, align="left")
    _apply_border_and_align(ws, s0 + 1, s0 + 21, 9, 11, align="center")
    _apply_border_and_align(ws, s0 + 1, s0 + 21, 17, 18, align="center")
    for r in range(s0 + 1, s0 + 22):
        ws.cell(r, 2).font = FONT_TH
        ws.cell(r, 2).alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)

    # Chart helper data placed cleanly in AM..AN (off main print area cols B..R) matching original workbook
    ws["AM40"] = "Metric"
    ws["AN40"] = report.batch
    ws["AM41"] = "Interested in Placement"
    ws["AN41"] = report.interested
    ws["AM42"] = "Students Placed"
    ws["AN42"] = stats["students_placed"]
    ws["AM43"] = "Companies Visited"
    ws["AN43"] = stats["companies_visited"]

    chart1 = BarChart()
    chart1.type = "col"
    chart1.style = 10
    chart1.title = "No. of Students Placed"
    chart1.y_axis.title = "Count"
    data1 = Reference(ws, min_col=40, min_row=40, max_row=43)
    cats1 = Reference(ws, min_col=39, min_row=41, max_row=43)
    chart1.add_data(data1, titles_from_data=True)
    chart1.set_categories(cats1)
    chart1.legend = None
    chart1.width = 12.5
    chart1.height = 6.5
    ws.add_chart(chart1, f"L{s0 + 1}")

    ws["AM53"] = "Statistic"
    ws["AN53"] = "Package (LPA)"
    ws["AM54"] = "Maximum"
    ws["AN54"] = stats["salary"]["max"] or 0
    ws["AM55"] = "Minimum"
    ws["AN55"] = stats["salary"]["min"] or 0
    ws["AM56"] = "Average"
    ws["AN56"] = stats["salary"]["avg"] or 0
    ws["AM57"] = "Median"
    ws["AN57"] = stats["salary"]["median"] or 0
    ws["AM58"] = "Mode"
    ws["AN58"] = stats["salary"]["mode"] or 0

    chart2 = BarChart()
    chart2.type = "col"
    chart2.style = 11
    chart2.title = "Salary Package (INR LPA)"
    chart2.y_axis.title = "INR LPA"
    data2 = Reference(ws, min_col=40, min_row=53, max_row=58)
    cats2 = Reference(ws, min_col=39, min_row=54, max_row=58)
    chart2.add_data(data2, titles_from_data=True)
    chart2.set_categories(cats2)
    chart2.legend = None
    chart2.width = 12.5
    chart2.height = 6.5
    ws.add_chart(chart2, f"L{s0 + 11}")

    # Section (08) Comparative Placement Data & Accrediting Bodies Matrix
    s8 = s0 + 23
    ws.merge_cells(start_row=s8, start_column=2, end_row=s8 + 5, end_column=2)
    ws.cell(s8, 2, "Comparative Placement Data (08)")
    ws.merge_cells(start_row=s8, start_column=3, end_row=s8 + 1, end_column=7)
    ws.cell(s8, 3, "NBA (Parameter)")
    ws.cell(s8, 8, "Batch")
    ws.cell(s8 + 1, 8, report.batch)

    nba_rows = [
        ("Total No. of Final Year Regular Students (N)", f"=I{s0+7}"),
        ("No of Students Placed (X)", f"=I{s0+4}"),
        ("Total (Placement Index)", f"=H{s8+3}"),
        ("(X)/N (Average Placement)", f"=IF(H{s8+2}>0,H{s8+4}/H{s8+2},0)"),
    ]
    for off, (lbl, fml) in enumerate(nba_rows, start=2):
        r = s8 + off
        ws.merge_cells(start_row=r, start_column=3, end_row=r, end_column=7)
        ws.cell(r, 3, lbl)
        ws.cell(r, 8, fml)
    ws.cell(s8 + 5, 8).number_format = "0.00"
    _apply_border_and_align(ws, s8, s8 + 5, 2, 8, align="center")

    # Right side: Key + Matrix
    ws.merge_cells(start_row=s8, start_column=9, end_row=s8, end_column=18)
    ws.cell(s8, 9, "Mapping of Placement Data with Accrediting Bodies / Rating / Ranking Agencies:")
    key_pairs = [
        (1, "Placement Statistics for Phase-I", 5, "Students Admission and Consent"),
        (2, "Students Admission, Consent & Eligibility", 6, "Percentage of Placement"),
        (3, "Phase wise students placed with Single Offer", 7, "Quality of Placement"),
        (4, "Number of Students Placed", 8, "Comparative Placement Data"),
    ]
    for off, (n1, l1, n2, l2) in enumerate(key_pairs, start=1):
        r = s8 + off
        ws.cell(r, 9, n1)
        ws.merge_cells(start_row=r, start_column=10, end_row=r, end_column=13)
        ws.cell(r, 10, l1)
        ws.cell(r, 15, n2)
        ws.merge_cells(start_row=r, start_column=16, end_row=r, end_column=18)
        ws.cell(r, 16, l2)
    _apply_border_and_align(ws, s8, s8 + 4, 9, 18, align="left")

    mat_start = s8 + 6
    ws.cell(mat_start, 9, "Sr.No.")
    ws.merge_cells(start_row=mat_start, start_column=10, end_row=mat_start, end_column=10)
    ws.cell(mat_start, 10, "Accrediting Body / Agency")
    for idx in range(1, 9):
        ws.cell(mat_start, 10 + idx, idx)
    agencies = [
        (1, "Institute", [1, 1, 1, 1, 1, 1, 1, 0]),
        (2, "NBA", [0, 1, 0, 0, 1, 1, 1, 1]),
        (3, "NAAC", [1, 0, 1, 0, 1, 1, 1, 0]),
        (4, "NIRF", [1, 0, 0, 1, 0, 1, 1, 0]),
        (5, "AICTE-CII", [1, 0, 0, 1, 0, 1, 1, 0]),
        (6, "IMC", [1, 0, 1, 1, 0, 1, 1, 0]),
        (7, "Other Rating and Ranking Agencies viz. Outlook, etc.", [0, 0, 0, 1, 1, 1, 1, 0]),
    ]
    for idx, (sr, ag, checks) in enumerate(agencies, start=1):
        r = mat_start + idx
        ws.cell(r, 9, sr)
        ws.cell(r, 10, ag)
        for ci, chk in enumerate(checks, start=1):
            ws.cell(r, 10 + ci, "√" if chk else "")
    _apply_border_and_align(ws, mat_start, mat_start + 7, 9, 18, align="center")

    # Signatures & Copy To
    sig_r = mat_start + 10
    sigs = report.signatories or {}
    ws.cell(sig_r, 2, f"({sigs.get('clerk', {}).get('name', 'Rajesh Singh')})")
    ws.cell(sig_r + 1, 2, sigs.get("clerk", {}).get("designation", "Sr.Clerk"))
    ws.cell(sig_r, 8, f"({sigs.get('placement_officer', {}).get('name', 'Rupali Mane')})")
    ws.cell(sig_r + 1, 8, sigs.get("placement_officer", {}).get("designation", "Dy.(Placement Officer)"))
    ws.cell(sig_r, 13, f"({sigs.get('vice_principal', {}).get('name', 'Dr. R.R. Sedamkar')})")
    ws.cell(sig_r + 1, 13, sigs.get("vice_principal", {}).get("designation", "Vice-Principal"))
    ws.cell(sig_r, 17, f"({sigs.get('dean', {}).get('name', 'Dr. Zahir Aalam')})")
    ws.cell(sig_r + 1, 17, sigs.get("dean", {}).get("designation", "Dean(TP&IL)"))

    ws.cell(sig_r + 3, 2, f"Due Date: {report.due_date or ''}")
    ws.cell(sig_r + 4, 2, f"Completion Date: {report.completion_date or ''}")
    ws.cell(sig_r + 5, 2, f"If not Completed as per due date (Reason): {report.reason_if_late or ''}")
    ws.cell(sig_r + 7, 2, "Copy To:")
    for ci, recipient in enumerate(report.copy_to or ["Principal", "Vice Principal", "All Deans", "All HODs"], start=1):
        ws.cell(sig_r + 7 + ci, 2, recipient)

    widths_rep = {1: 4, 2: 14, 3: 15, 4: 18, 5: 32, 6: 12, 7: 14, 8: 12, 9: 10, 10: 12, 11: 11, 12: 12, 13: 12, 14: 12, 15: 12, 16: 12, 17: 12, 18: 12}
    for ci, w in widths_rep.items():
        ws.column_dimensions[get_column_letter(ci)].width = w

    # =========================================================================
    # SHEET 2: phase wise
    # =========================================================================
    ws2 = wb.create_sheet("phase wise")
    ws2.merge_cells("A1:C1")
    ws2["A1"] = "TCET"
    ws2["A1"].font = FONT_TITLE
    ws2["A1"].alignment = Alignment(horizontal="center")
    ws2.merge_cells("A2:C2")
    ws2["A2"] = f"Phase wise Comparison — {report.program}"
    ws2["A2"].font = FONT_SUBTITLE
    ws2["A2"].alignment = Alignment(horizontal="center")
    ws2.merge_cells("A3:C3")
    ws2["A3"] = f"Number of Students Placed from Batch {report.batch} onward"
    ws2["A3"].alignment = Alignment(horizontal="center")
    ws2["A4"] = "TCET/T&P/FRM/IP-06/11"
    ws2["B4"] = f"Revision: {report.revision or 'B'}"
    ws2["A5"] = f"REF: {report.report_no or ''}"
    ws2["B5"] = str(report.report_date or "")

    r_pw = 7
    for ph_code, ph_label, subtotal_lbl in [
        ("I", "Phase I (A)", "SUB TOTAL (A)"),
        ("II", "Phase II (B)", "SUB TOTAL (B)"),
        ("III", "Phase III (C)", "SUB TOTAL (C)"),
    ]:
        ph = phase_reports.get(ph_code)
        ws2.merge_cells(start_row=r_pw, start_column=1, end_row=r_pw, end_column=3)
        ws2.cell(r_pw, 1, f"{ph_label} — {report.batch} Batch")
        _apply_border_and_align(ws2, r_pw, r_pw, 1, 3, align="center", bold=True, fill=HEADER_FILL)
        r_pw += 1

        second_lbl = "Opt Out of Campus Placement" if ph_code == "I" else "Opted for Higher studies"
        summary_pw = [
            ("Total Admitted", ph.total_admitted if ph else report.admitted_final_year),
            (second_lbl, (ph.opt_out if ph_code == "I" else ph.opted_higher_studies) if ph else 0),
            ("Interested in Placement", ph.interested if ph else (report.interested if ph_code == "I" else 0)),
            ("Eligible", ph.eligible if ph else (report.eligible if ph_code == "I" else 0)),
            ("Company Visited", ph.companies_visited if ph else 0),
        ]
        for lbl, val in summary_pw:
            ws2.cell(r_pw, 1, lbl)
            ws2.cell(r_pw, 3, val)
            _apply_border_and_align(ws2, r_pw, r_pw, 1, 3, align="left")
            ws2.cell(r_pw, 3).alignment = Alignment(horizontal="center")
            r_pw += 1

        ws2.cell(r_pw, 1, "Month")
        ws2.cell(r_pw, 2, "Company Visited")
        ws2.cell(r_pw, 3, "Students Placed")
        _apply_border_and_align(ws2, r_pw, r_pw, 1, 3, align="center", bold=True, fill=SUBHEADER_FILL)
        r_pw += 1

        m_start = r_pw
        m_data = ph.monthly_data if ph else {}
        months_order = (
            [m for m in m_data.keys() if m]
            if (ph_code == "III" and m_data and not any(m in m_data for m in PHASE_MONTHS["III"]))
            else PHASE_MONTHS[ph_code]
        )
        for m in months_order:
            md = m_data.get(m, {})
            ws2.cell(r_pw, 1, m)
            ws2.cell(r_pw, 2, md.get("companies", 0))
            ws2.cell(r_pw, 3, md.get("placed", 0))
            _apply_border_and_align(ws2, r_pw, r_pw, 1, 3, align="center")
            ws2.cell(r_pw, 1).alignment = Alignment(horizontal="left")
            r_pw += 1

        if ph_code == "III":
            ws2.cell(r_pw, 1, "Off-Campus")
            ws2.cell(r_pw, 2, "—")
            ws2.cell(r_pw, 3, ph.off_campus_placed if ph else 0)
            _apply_border_and_align(ws2, r_pw, r_pw, 1, 3, align="center")
            r_pw += 1

        m_end = r_pw - 1
        ws2.cell(r_pw, 1, subtotal_lbl)
        ws2.cell(r_pw, 2, f"=SUM(B{m_start}:B{m_end})")
        ws2.cell(r_pw, 3, f"=SUM(C{m_start}:C{m_end})")
        _apply_border_and_align(ws2, r_pw, r_pw, 1, 3, align="center", bold=True, fill=SUBHEADER_FILL)
        r_pw += 1

        intr_ref = (ph.interested if ph else 0) or report.interested or 1
        ws2.cell(r_pw, 1, "% of Placement")
        ws2.cell(r_pw, 3, f"=C{r_pw-1}/{intr_ref}")
        ws2.cell(r_pw, 3).number_format = "0.00%"
        _apply_border_and_align(ws2, r_pw, r_pw, 1, 3, align="center", bold=True)
        r_pw += 2

    ws2.cell(r_pw, 1, "Grand Total (A+B+C)")
    ws2.cell(r_pw, 2, sum(p.companies_visited for p in phase_reports.values()))
    ws2.cell(r_pw, 3, sum(p.sub_total for p in phase_reports.values()))
    _apply_border_and_align(ws2, r_pw, r_pw, 1, 3, align="center", bold=True, fill=HIGHLIGHT_FILL)

    ws2.column_dimensions["A"].width = 34
    ws2.column_dimensions["B"].width = 22
    ws2.column_dimensions["C"].width = 22

    # =========================================================================
    # SHEET 3: List of Company
    # =========================================================================
    ws3 = wb.create_sheet("List of Company")
    batch_years = ["2019", "2020", "2021", "2022", "2023", "2024"]
    if report.batch and report.batch not in batch_years:
        batch_years.append(report.batch)
    extra_years = sorted({y for c in report_companies for y in (c.batch_data or {}).keys() if str(y).isdigit() and str(y) not in batch_years})
    all_years = sorted(set(batch_years + extra_years))

    last_col = 4 + len(all_years) + 2
    ws3.merge_cells(start_row=1, start_column=1, end_row=1, end_column=last_col)
    ws3["A1"] = "TCET"
    ws3["A1"].font = FONT_TITLE
    ws3["A1"].alignment = Alignment(horizontal="center")
    ws3.merge_cells(start_row=2, start_column=1, end_row=2, end_column=last_col)
    ws3["A2"] = f"TCET/T&P/FRM/IP-06/11  |  Revision: {report.revision or 'B'}  |  (Batch-wise & Company-wise Placement Record — {report.program})"
    ws3["A2"].font = FONT_SUBTITLE
    ws3["A2"].alignment = Alignment(horizontal="center")

    co_headers = ["Sr. No.", "Name of the Company", "Company Visit First Time", "MNC / Indian"] + all_years + ["Criteria (Yes/No)", "Technical Yes/No"]
    for ci, ch in enumerate(co_headers, start=1):
        ws3.cell(4, ci, ch)
    _apply_border_and_align(ws3, 4, 4, 1, last_col, align="center", bold=True, fill=HEADER_FILL)

    for idx, comp in enumerate(report_companies, start=1):
        r = 4 + idx
        ws3.cell(r, 1, idx)
        ws3.cell(r, 2, comp.company_name)
        ws3.cell(r, 3, comp.first_visit_year)
        ws3.cell(r, 4, comp.mnc_status)
        for yi, y in enumerate(all_years, start=5):
            raw_v = (comp.batch_data or {}).get(y, "—")
            try:
                ws3.cell(r, yi, int(raw_v) if str(raw_v).isdigit() else raw_v)
            except Exception:
                ws3.cell(r, yi, raw_v)
        ws3.cell(r, 5 + len(all_years), comp.criteria_yes_no)
        ws3.cell(r, 6 + len(all_years), comp.technical_yes_no)

    end_co_row = 4 + max(len(report_companies), 1)
    _apply_border_and_align(ws3, 5, end_co_row, 1, last_col, align="center")
    for r in range(5, end_co_row + 1):
        ws3.cell(r, 2).alignment = Alignment(horizontal="left", vertical="center")

    ws3.column_dimensions["A"].width = 8
    ws3.column_dimensions["B"].width = 36
    ws3.column_dimensions["C"].width = 18
    ws3.column_dimensions["D"].width = 18

    # =========================================================================
    # SHEET 4: placement Rgister
    # =========================================================================
    ws4 = wb.create_sheet("placement Rgister")
    ws4.merge_cells("A1:O1")
    ws4["A1"] = "TCET"
    ws4["A1"].font = FONT_TITLE
    ws4["A1"].alignment = Alignment(horizontal="center")
    ws4.merge_cells("A2:O2")
    ws4["A2"] = f"Students Placement Register of {report.batch} Batch — {report.program}"
    ws4["A2"].font = FONT_SUBTITLE
    ws4["A2"].alignment = Alignment(horizontal="center")
    ws4.merge_cells("A3:O3")
    ws4["A3"] = f"TCET/TNP/FRM/IP-06/02  |  Revision: {report.revision or 'B'}  |  REF: {report.report_no or ''}  |  Date: {report.report_date or ''}"
    ws4["A3"].alignment = Alignment(horizontal="center")

    reg_headers = [
        "Sr. No.", "Branch / Div", "T&P(UID)", "Student Name",
        "Employer Visit and Result Announcement Date", "Employer Category Cat-1/Cat-2/Cat-3",
        "Type of Placement", "Employer Name", "Stipend Offered",
        "Salary offered for Placement (INR-LPA.)", "No. of Offers",
        "Remark", "Dual Offer", "Campus On/OFF", "Date of Joining",
    ]
    for ci, rh in enumerate(reg_headers, start=1):
        ws4.cell(5, ci, rh)
    _apply_border_and_align(ws4, 5, 5, 1, 15, align="center", bold=True, fill=HEADER_FILL)

    for idx, entry in enumerate(entries, start=1):
        r = 5 + idx
        ws4.cell(r, 1, entry.sr_no)
        ws4.cell(r, 2, entry.branch)
        ws4.cell(r, 3, entry.tnp_uid)
        ws4.cell(r, 4, entry.student_name)
        ws4.cell(r, 5, entry.employer_visit_date)
        ws4.cell(r, 6, entry.employer_category)
        ws4.cell(r, 7, entry.placement_type)
        ws4.cell(r, 8, entry.employer_name)
        try:
            ws4.cell(r, 9, int(entry.stipend_offered) if entry.stipend_offered.isdigit() else entry.stipend_offered)
        except Exception:
            ws4.cell(r, 9, entry.stipend_offered)
        ws4.cell(r, 10, entry.salary_lpa if entry.salary_lpa is not None else "")
        ws4.cell(r, 11, entry.num_offers or 1)
        ws4.cell(r, 12, entry.remark)
        ws4.cell(r, 13, 1 if entry.dual_offer else "")
        ws4.cell(r, 14, entry.campus_on_off)
        ws4.cell(r, 15, str(entry.date_of_joining or ""))

    end_reg_row = 5 + max(len(entries), 1)
    _apply_border_and_align(ws4, 6, end_reg_row, 1, 15, align="center")
    for r in range(6, end_reg_row + 1):
        ws4.cell(r, 4).alignment = Alignment(horizontal="left")
        ws4.cell(r, 8).alignment = Alignment(horizontal="left")

    dual_r = end_reg_row + 2
    ws4.cell(dual_r, 2, f"{stats['dual_offer_students']} Students are placed with dual Offer")
    ws4.cell(dual_r, 2).font = FONT_TD_BOLD

    stat_hdr = dual_r + 2
    ws4.cell(stat_hdr, 8, "Metric")
    ws4.cell(stat_hdr, 9, "Stipend offered during PLI")
    ws4.cell(stat_hdr, 10, "Salary offered for Placement (INR-LPA.)")
    _apply_border_and_align(ws4, stat_hdr, stat_hdr, 8, 10, align="center", bold=True, fill=HEADER_FILL)

    if entries:
        stipend_rng = f"I6:I{end_reg_row}"
        salary_rng = f"J6:J{end_reg_row}"
        stat_specs = [
            ("Maximum", f"=MAX({stipend_rng})", f"=MAX({salary_rng})"),
            ("Minimum", f"=MIN({stipend_rng})", f"=MIN({salary_rng})"),
            ("Average", f"=AVERAGE({stipend_rng})", f"=AVERAGE({salary_rng})"),
            ("Median", f"=MEDIAN({stipend_rng})", f"=MEDIAN({salary_rng})"),
            ("Mode", f"=MODE({stipend_rng})", f"=MODE({salary_rng})"),
        ]
    else:
        stat_specs = [(m, 0, 0) for m in ("Maximum", "Minimum", "Average", "Median", "Mode")]

    for off, (lbl, f1, f2) in enumerate(stat_specs, start=1):
        r = stat_hdr + off
        ws4.cell(r, 8, lbl)
        ws4.cell(r, 9, f1)
        ws4.cell(r, 10, f2)
        ws4.cell(r, 10).number_format = "0.00"
    _apply_border_and_align(ws4, stat_hdr + 1, stat_hdr + 5, 8, 10, align="center", bold=True)

    for ci, w in enumerate([8, 12, 16, 30, 22, 16, 16, 28, 14, 16, 10, 14, 10, 12, 14], start=1):
        ws4.column_dimensions[get_column_letter(ci)].width = w

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf
