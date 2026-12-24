import React from "react";
import headerImage from "@/assets/tcet header.png";
import { useA4PreviewZoom } from "../../../placement_officer/components/printConfig";
import footerImage from "@/assets/tcet footer.png";
import logoWatermark from "@/assets/img/logo.png";
import {
  NoticeLayoutSpacing,
  normalizeNoticeSpacing,
} from "../placement/placementNoticeRoles";

export const PRINCIPAL_NAME = "Dr. B.K. Mishra";
export const PRINCIPAL_DESIGNATION = "Principal";

export const PERMANENT_COPY_TO = [
  "Vice Principal",
  "All Deans",
  "All HODs",
  "T & P Coordinator",
  "Office",
] as const;

export interface DutyChartColumnDef {
  key: string;
  label: string;
  width: string;
  className?: string;
}

// Static fixed columns — date columns are inserted dynamically from formData.eventDates
export const STATIC_LEFT_COLUMNS: readonly DutyChartColumnDef[] = [
  { key: "srNo", label: "Sr. No", width: "5%", className: "dc-cell-center" },
  { key: "name", label: "Name of the Faculty / Staff", width: "18%", className: "dc-cell-name" },
  { key: "designation", label: "Designation", width: "14%", className: "dc-cell-desig" },
  { key: "department", label: "Dept.", width: "7%", className: "dc-cell-center" },
  { key: "reportingTime", label: "Reporting Time", width: "10%", className: "dc-cell-center" },
] as const;

export const STATIC_RIGHT_COLUMNS: readonly DutyChartColumnDef[] = [
  { key: "sign", label: "Sign", width: "8%", className: "dc-cell-center" },
  { key: "roles", label: "Roles and Responsibilities", width: "38%", className: "dc-cell-roles" },
] as const;

// Keep old export alias so any other imports don't break
export const DUTY_CHART_COLUMNS = [...STATIC_LEFT_COLUMNS, ...STATIC_RIGHT_COLUMNS];

export interface DutyChartFormData {
  srNo: string;
  date: string;
  to: string;
  subject: string;
  intro: string;
  eventDates: string[];
  notes: string[];
  signatoryName: string;
  signatoryDesignation: string;
  copyTo: string[];
  layoutSpacing?: NoticeLayoutSpacing;
}

export interface DutyChartTableRow {
  srNo: number | string;
  name: string;
  designation: string;
  department: string;
  reportingTime: string;
  dutyDates?: Record<string, boolean>;
  sign?: string;
  roles: string;
  roleGroupId?: string;
  facultyId?: string;
}

export interface FacultyAssignment {
  id: string;
  facultyUserId?: string;
  name: string;
  designation: string;
  department: string;
  reportingTime: string;
  dutyDates: Record<string, boolean>;
  sign: string;
}

export interface ResponsibilityGroup {
  id: string;
  responsibility: string;
  faculty: FacultyAssignment[];
}

let uidCounter = 0;
export const createStableId = (prefix: string): string => {
  uidCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidCounter}`;
};

export const createBlankFaculty = (): FacultyAssignment => ({
  id: createStableId("fac"),
  name: "",
  designation: "",
  department: "",
  reportingTime: "",
  dutyDates: {},
  sign: "",
});

export const createBlankResponsibilityGroup = (): ResponsibilityGroup => ({
  id: createStableId("resp"),
  responsibility: "",
  faculty: [createBlankFaculty()],
});

/**
 * Convert flat DutyChartTableRow[] (from saved drafts or legacy records) into
 * ResponsibilityGroup[]. Only rows sharing a non-empty `roleGroupId` are grouped;
 * unrelated rows without a shared `roleGroupId` stay separate even if their
 * responsibility text matches.
 */
export const groupDutyRows = (rows?: DutyChartTableRow[]): ResponsibilityGroup[] => {
  if (!rows || rows.length === 0) {
    return [createBlankResponsibilityGroup()];
  }

  const groups: ResponsibilityGroup[] = [];
  const byGroupId = new Map<string, ResponsibilityGroup>();

  for (const row of rows) {
    const rawGroupId = (row.roleGroupId || "").trim();
    const facultyEntry: FacultyAssignment = {
      id: (row.facultyId || "").trim() || createStableId("fac"),
      name: row.name || "",
      designation: row.designation || "",
      department: row.department || "",
      reportingTime: row.reportingTime || "",
      dutyDates: row.dutyDates ? { ...row.dutyDates } : {},
      sign: row.sign || "",
    };

    if (rawGroupId && byGroupId.has(rawGroupId)) {
      const existing = byGroupId.get(rawGroupId)!;
      existing.faculty.push(facultyEntry);
      if (!existing.responsibility && row.roles) {
        existing.responsibility = row.roles;
      }
    } else {
      const groupId = rawGroupId || createStableId("resp");
      const group: ResponsibilityGroup = {
        id: groupId,
        responsibility: row.roles || "",
        faculty: [facultyEntry],
      };
      groups.push(group);
      if (rawGroupId) {
        byGroupId.set(rawGroupId, group);
      }
    }
  }

  return groups.length > 0 ? groups : [createBlankResponsibilityGroup()];
};

export const flattenResponsibilityGroups = (
  groups: ResponsibilityGroup[]
): DutyChartTableRow[] => {
  const flat: DutyChartTableRow[] = [];
  groups.forEach((group, groupIdx) => {
    const sr = groupIdx + 1;
    const facList =
      group.faculty.length > 0 ? group.faculty : [createBlankFaculty()];
    facList.forEach((fac) => {
      flat.push({
        srNo: sr,
        name: fac.name,
        designation: fac.designation,
        department: fac.department,
        reportingTime: fac.reportingTime,
        dutyDates: { ...fac.dutyDates },
        sign: fac.sign,
        roles: group.responsibility,
        roleGroupId: group.id,
        facultyId: fac.id,
      });
    });
  });
  return flat;
};

export interface DutyChartPreviewProps {
  formData: DutyChartFormData;
  tableData: DutyChartTableRow[];
  responsibilityGroups?: ResponsibilityGroup[];
}

// Format date into DD.MM.YYYY
export const formatInstitutionalDate = (dateStr?: string): string => {
  if (!dateStr || !dateStr.trim()) return "";
  if (dateStr.includes(".")) return dateStr;
  const parts = dateStr.split("-");
  if (parts.length === 3) {
    return `${parts[2]}.${parts[1]}.${parts[0]}`;
  }
  return dateStr;
};

export const DutyChartPreview = React.forwardRef<HTMLDivElement, DutyChartPreviewProps>(
  ({ formData, tableData, responsibilityGroups }, ref) => {
    const groupsToRender: ResponsibilityGroup[] =
      responsibilityGroups && responsibilityGroups.length > 0
        ? responsibilityGroups
        : groupDutyRows(tableData);

    const renderRoleContent = (roleText?: string) => {
      if (!roleText || !roleText.trim()) return <>&nbsp;</>;
      const lines = roleText.split("\n").filter((l) => l.trim().length > 0);
      return (
        <div className="dc-roles-list">
          {lines.map((line, idx) => (
            <div key={idx} className="dc-role-item">
              {line}
            </div>
          ))}
        </div>
      );
    };

    const { containerRef, previewZoom } = useA4PreviewZoom();
    const spacing = normalizeNoticeSpacing(formData.layoutSpacing);
    const gapPx = spacing.fieldGapPx;
    const lh = spacing.lineHeight;

    return (
      <div className="dc-preview-wrapper" ref={containerRef}>
        <div className="notice-zoom-stage" style={{ zoom: previewZoom }}>
          <div ref={ref} className="dc-document-container" style={{ lineHeight: lh }}>
          {/* Subtle Institutional Watermark */}
          <div className="dc-watermark-overlay" aria-hidden="true">
            <img src={logoWatermark} alt="" className="dc-watermark-img" />
          </div>

          {/* Outer Layout Table for multi-page print header/footer reservation */}
          <table className="dc-print-layout-table">
            <thead>
              <tr>
                <td>
                  {/* Official TCET Header Image (Repeats cleanly at top of every page in print) */}
                  <div className="dc-header-wrapper">
                    <img src={headerImage} alt="TCET Header" className="dc-header-img" />
                  </div>
                </td>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  {/* Inner Content Area with Proper Institutional Margins */}
                  <div className="dc-content-body">
                    {/* Institutional Document Reference bar */}
                    <div className="dc-ref-bar">
                      <span className="dc-ref-left">TCET/FRM/MP-04/11</span>
                      <span className="dc-ref-right">Revision: B</span>
                    </div>

                    {/* Heading Section */}
                    <div className="dc-title-section">
                      <h2 className="dc-cell-heading">Training and Placement Cell</h2>
                      <h1 className="dc-notice-heading">NOTICE</h1>
                    </div>

                    {/* Serial Number and Date Row */}
                    <div className="dc-meta-row">
                      <div className="dc-meta-sr">
                        <span className="font-semibold">Sr. No:</span>{" "}
                        <span className="dc-meta-val">{formData.srNo || ""}</span>
                      </div>
                      <div className="dc-meta-date">
                        <span className="font-semibold">Date:</span>{" "}
                        <span className="dc-meta-val">{formatInstitutionalDate(formData.date)}</span>
                      </div>
                    </div>

                    {/* Recipient & Subject */}
                    <div className="dc-recipient-section" style={{ lineHeight: lh }}>
                      <p className="dc-to-line" style={{ marginBottom: `${gapPx}px` }}>
                        <strong>To:</strong> {formData.to || ""}
                      </p>
                      <p className="dc-sub-line" style={{ marginBottom: `${gapPx}px` }}>
                        <strong>Sub:</strong> {formData.subject || ""}
                      </p>
                      {formData.intro && formData.intro.trim() ? (
                        <p className="dc-intro-paragraph" style={{ marginBottom: `${gapPx}px`, lineHeight: lh }}>{formData.intro}</p>
                      ) : (
                        <div style={{ minHeight: `${Math.max(6, gapPx)}px` }} />
                      )}
                    </div>

                    {/* Main Duty Assignment Table — dynamic date columns inserted between Reporting Time and Sign */}
                    <table className="dc-table">
                      <colgroup>
                        {STATIC_LEFT_COLUMNS.map((col) => (
                          <col key={col.key} style={{ width: col.width }} />
                        ))}
                        {/* One column per event date */}
                        {formData.eventDates && formData.eventDates.map((d) => (
                          <col key={`date-col-${d}`} style={{ width: "6%" }} />
                        ))}
                        {STATIC_RIGHT_COLUMNS.map((col) => (
                          <col key={col.key} style={{ width: col.width }} />
                        ))}
                      </colgroup>
                      <thead>
                        <tr>
                          {STATIC_LEFT_COLUMNS.map((col) => (
                            <th key={col.key} style={{ width: col.width }}>
                              {col.label}
                            </th>
                          ))}
                          {/* Dynamic date column headers */}
                          {formData.eventDates && formData.eventDates.map((d) => (
                            <th
                              key={`date-th-${d}`}
                              style={{ width: "6%", textAlign: "center", fontSize: "10px", wordBreak: "break-word" }}
                            >
                              {formatInstitutionalDate(d)}
                            </th>
                          ))}
                          {STATIC_RIGHT_COLUMNS.map((col) => (
                            <th
                              key={col.key}
                              style={{ width: col.width }}
                              className={col.key === "roles" ? "dc-th-roles" : undefined}
                            >
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      {groupsToRender.map((group, groupIndex) => {
                        const facList =
                          group.faculty.length > 0
                            ? group.faculty
                            : [createBlankFaculty()];
                        const rowSpan = facList.length;
                        return (
                          <tbody
                            key={group.id}
                            className={
                              rowSpan <= 6
                                ? "dc-group-tbody dc-group-keep"
                                : "dc-group-tbody"
                            }
                          >
                            {facList.map((fac, facIdx) => (
                              <tr key={fac.id}>
                                {facIdx === 0 && (
                                  <td
                                    rowSpan={rowSpan}
                                    className="dc-cell-center dc-cell-sr"
                                  >
                                    {groupIndex + 1}.
                                  </td>
                                )}
                                <td className="dc-cell-name">
                                  {fac.name || <>&nbsp;</>}
                                </td>
                                <td className="dc-cell-desig">
                                  {fac.designation || <>&nbsp;</>}
                                </td>
                                <td className="dc-cell-center">
                                  {fac.department || <>&nbsp;</>}
                                </td>
                                <td className="dc-cell-center">
                                  {fac.reportingTime || <>&nbsp;</>}
                                </td>
                                {/* Dynamic date duty cells */}
                                {formData.eventDates &&
                                  formData.eventDates.map((d) => {
                                    const isAssigned = fac.dutyDates
                                      ? !!fac.dutyDates[d]
                                      : false;
                                    return (
                                      <td
                                        key={`date-td-${d}`}
                                        className="dc-cell-center"
                                        style={{
                                          fontWeight: isAssigned
                                            ? "bold"
                                            : "normal",
                                          fontSize: "13px",
                                        }}
                                      >
                                        {isAssigned ? "✓" : <>&nbsp;</>}
                                      </td>
                                    );
                                  })}
                                <td className="dc-cell-center">
                                  {fac.sign || <>&nbsp;</>}
                                </td>
                                {facIdx === 0 && (
                                  <td
                                    rowSpan={rowSpan}
                                    className="dc-cell-roles"
                                  >
                                    {renderRoleContent(group.responsibility)}
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        );
                      })}
                    </table>

                    {/* Notes + Signatory & Copy to kept atomic so signature never strands on a new page */}
                    <div className="dc-bottom-container" style={{ breakInside: "avoid", pageBreakInside: "avoid", marginTop: `${gapPx + 2}px` }}>
                      {formData.notes && formData.notes.length > 0 && (
                        <div className="dc-notes-block" style={{ marginTop: 0, marginBottom: `${gapPx + 2}px` }}>
                          <p className="dc-note-title">Note:</p>
                          <ol className="dc-notes-list" style={{ lineHeight: lh }}>
                            {formData.notes.map((note, nIdx) => (
                              <li key={nIdx} style={{ marginBottom: `${Math.max(1, Math.round(gapPx / 2))}px` }}>{note}</li>
                            ))}
                          </ol>
                        </div>
                      )}

                      {spacing.signatureGapLines > 0 && (
                        <div
                          aria-hidden="true"
                          style={{ height: `${spacing.signatureGapLines * 14}px` }}
                        />
                      )}

                      {/* Principal Signature Block — on right, ABOVE Copy to */}
                      {(formData.signatoryName !== undefined ? formData.signatoryName : PRINCIPAL_NAME).trim() ||
                      (formData.signatoryDesignation !== undefined ? formData.signatoryDesignation : PRINCIPAL_DESIGNATION).trim() ? (
                        <div className="dc-signatory-wrapper" style={{ display: "flex", justifyContent: "flex-end", width: "100%", marginBottom: "12px" }}>
                          <div className="dc-principal-block" style={{ textAlign: "center", minWidth: "180px" }}>
                            {(formData.signatoryName !== undefined ? formData.signatoryName : PRINCIPAL_NAME).trim() && (
                              <p className="dc-principal-name" style={{ fontWeight: 700, margin: 0 }}>
                                {formData.signatoryName !== undefined ? formData.signatoryName : PRINCIPAL_NAME}
                              </p>
                            )}
                            {(formData.signatoryDesignation !== undefined ? formData.signatoryDesignation : PRINCIPAL_DESIGNATION).trim() && (
                              <p className="dc-principal-title" style={{ margin: "2px 0 0 0" }}>
                                {formData.signatoryDesignation !== undefined ? formData.signatoryDesignation : PRINCIPAL_DESIGNATION}
                              </p>
                            )}
                          </div>
                        </div>
                      ) : null}

                      {/* Copy to Block — on left, BELOW Principal */}
                      {(() => {
                        const copyItems =
                          formData.copyTo !== undefined
                            ? formData.copyTo
                            : [...PERMANENT_COPY_TO];
                        if (copyItems.length === 0) return null;
                        return (
                          <div className="dc-copyto-block" style={{ textAlign: "left", width: "100%" }}>
                            <p className="dc-copyto-title" style={{ fontWeight: 700, textDecoration: "underline", margin: "0 0 2px 0" }}>Copy to:</p>
                            <ul className="dc-copyto-list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                              {copyItems.map((item, cIdx) => (
                                <li key={`${item}-${cIdx}`}>{item}</li>
                              ))}
                            </ul>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td>
                  {/* Official TCET Footer Image (Repeats cleanly at bottom of every page in print) */}
                  <div className="dc-footer-wrapper">
                    <img src={footerImage} alt="TCET Footer" className="dc-footer-img" />
                  </div>
                </td>
              </tr>
            </tfoot>
          </table>
          </div>
        </div>
      </div>
    );
  }
);

DutyChartPreview.displayName = "DutyChartPreview";
export default DutyChartPreview;
