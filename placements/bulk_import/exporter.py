"""Export Placement Opportunities and Company Master data in canonical 24-column Notice format."""

import csv
import io
import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from placements.bulk_import.constants import CANONICAL_COLUMNS
from placements.models import PlacementOpportunity


def build_row_data(index: int, opp: PlacementOpportunity) -> dict:
    """Transform a PlacementOpportunity model instance into a canonical 24-column dictionary."""
    company = opp.company
    departments = opp.eligible_departments or []
    skills = opp.skills or []
    profiles = opp.job_profiles or []

    # Compensation vs Stipend display based on opportunity type / unit
    emolument = opp.emolument_raw
    if not emolument and opp.emolument_value:
        emolument = f"{opp.emolument_value} {opp.emolument_unit}".strip()

    is_internship = (opp.placement_internship or "").strip().lower() == "internship"
    is_monthly = (opp.emolument_unit or "").upper() == "MONTHLY_STIPEND"
    stipend_val = emolument if (is_internship or is_monthly) else ""
    ctc_val = "" if (is_internship or is_monthly) else emolument

    eligibility_text = (opp.eligibility_criteria or "").strip()
    if not eligibility_text and departments:
        eligibility_text = ", ".join(departments)

    skills_text = "\n".join(f"• {s}" for s in skills if str(s).strip())
    roles_text = "\n".join(str(p) for p in profiles if str(p).strip() and str(p).strip().lower() != (opp.designation or "").strip().lower())

    row = {
        "Sr. No.": index,
        "Notice Type": opp.placement_internship or "Placement",
        "Notice Serial No.": opp.source_sr_no or "",
        "Notice Date": "",
        "Batch": opp.batch or "",
        "To": "",
        "Sub": f"{company.name} - {opp.designation}".strip(" -") if (company or opp.designation) else "",
        "Name of the Company": company.name if company else "",
        "Eligibility Criteria": eligibility_text,
        "Designation": opp.designation or "",
        "Roles & Responsibility": roles_text,
        "Skills Required": skills_text,
        "Stipend": stipend_val or "",
        "Compensation (CTC)": ctc_val or "",
        "Internship Duration": "",
        "Location": "",
        "Mode": "",
        "Job Conditions / Service Agreement": opp.selection_process or "",
        "Registration Deadline": "",
        "Link for College Registration": "",
        "Company Website": (company.website if company else ""),
        "Note": "",
        "Signatory": "",
        "Signatory Designation": "",
    }
    return row


def export_opportunities_to_csv(queryset) -> io.StringIO:
    """Generate CSV string buffer containing opportunities in canonical 24-column format."""
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=CANONICAL_COLUMNS)
    writer.writeheader()

    # Apply select_related; only reorder if the queryset has not already been sliced
    qs = queryset.select_related("company")
    if not qs.query.is_sliced:
        qs = qs.order_by("-batch", "company__name")

    for idx, opp in enumerate(qs, start=1):
        writer.writerow(build_row_data(idx, opp))

    output.seek(0)
    return output


def export_opportunities_to_excel(queryset) -> io.BytesIO:
    """Generate professional Excel workbook with TCET header styling and 24 canonical columns."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Placement Records"

    # Styling definitions
    header_fill = PatternFill(start_color="153F74", end_color="153F74", fill_type="solid")
    header_font = Font(name="Arial", size=10, bold=True, color="FFFFFF")
    data_font = Font(name="Arial", size=9)
    thin_border = Border(
        left=Side(style="thin", color="D1D5DB"),
        right=Side(style="thin", color="D1D5DB"),
        top=Side(style="thin", color="D1D5DB"),
        bottom=Side(style="thin", color="D1D5DB"),
    )
    center_align = Alignment(horizontal="center", vertical="center", wrap_text=True)
    left_align = Alignment(horizontal="left", vertical="top", wrap_text=True)

    # Write Header Row
    ws.append(CANONICAL_COLUMNS)
    for col_num in range(1, len(CANONICAL_COLUMNS) + 1):
        cell = ws.cell(row=1, column=col_num)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = center_align
        cell.border = thin_border
    ws.row_dimensions[1].height = 30

    # Write Data Rows
    # Apply select_related; only reorder if the queryset has not already been sliced
    qs = queryset.select_related("company")
    if not qs.query.is_sliced:
        qs = qs.order_by("-batch", "company__name")

    for idx, opp in enumerate(qs, start=1):
        row_dict = build_row_data(idx, opp)
        row_values = [row_dict.get(col, "") for col in CANONICAL_COLUMNS]
        ws.append(row_values)

        row_num = ws.max_row
        ws.row_dimensions[row_num].height = 24

        # Alternate row fill
        row_fill = PatternFill(
            start_color="F9FAFB" if idx % 2 == 0 else "FFFFFF",
            end_color="F9FAFB" if idx % 2 == 0 else "FFFFFF",
            fill_type="solid",
        )

        for col_num in range(1, len(CANONICAL_COLUMNS) + 1):
            cell = ws.cell(row=row_num, column=col_num)
            cell.font = data_font
            cell.fill = row_fill
            cell.border = thin_border

            col_name = CANONICAL_COLUMNS[col_num - 1]
            if col_name in ("Sr. No.", "Notice Type", "Notice Date", "Batch", "Mode"):
                cell.alignment = center_align
            else:
                cell.alignment = left_align

    # Auto-adjust column widths
    for col in ws.columns:
        col_letter = get_column_letter(col[0].column)
        max_len = max(len(str(cell.value or "").splitlines()[0]) if cell.value else 0 for cell in col)
        ws.column_dimensions[col_letter].width = min(max(max_len + 3, 12), 40)

    ws.freeze_panes = "A2"
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf
