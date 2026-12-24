import { forwardRef, useMemo } from "react";
import "./notice.css";
import { useA4PreviewZoom } from "./printConfig";
import noticeHeader from "@/assets/tcet header.png";
import noticeFooter from "@/assets/tcet footer.png";
import tcetLogo from "@/assets/img/logo.png";
import {
  PlacementRoleItem,
  RoleTableLayout,
  chunkRolesForHorizontalTable,
  isPlacementRoleActive,
  splitBulletLines,
} from "../../staff/components/placement/placementNoticeRoles";

export interface NoticeTableRow {
  type: string;
  salary: string;
  position: string;
}

export interface NoticeData {
  srNo?: string;
  to?: string;
  subject?: string;
  date?: string;
  intro?: string;
  eligibility_criteria?: string;
  roles?: string;
  roles_responsibilities?: string | string[];
  about?: string;
  skill_required?: string;
  Walk_in_interview?: string;
  Company_registration_Link?: string;
  Note?: string;
  From?: string;
  From_designation?: string;
  companyId?: string;
  noticeId?: string;
  tableData?: NoticeTableRow[];
  College_registration_Link?: string;
  location?: string;
  deadline?: string;
  placementRoles?: PlacementRoleItem[];
  roleTableLayout?: RoleTableLayout;
}

interface NoticeProps {
  formData: NoticeData;
  isPlacement?: boolean;
}

const MISSING_RESPONSIBILITY_SET = new Set([
  "NA",
  "N/A",
  "NONE",
  "NULL",
  "-",
  "N.A.",
  "NOT APPLICABLE",
  "NOT SPECIFIED",
  "N / A",
]);

const parseResponsibilityBullets = (data?: string | string[]): string[] => {
  if (!data) return [];
  const entries: string[] = Array.isArray(data) ? data : [data];
  const bullets: string[] = [];

  for (const entry of entries) {
    if (!entry || typeof entry !== "string") continue;
    const lines = entry.split(/\r?\n/);
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      // Strip leading bullet symbols (•, -, *, etc.) and numbers like "1. ", "1) "
      const clean = trimmed
        .replace(/^[•\-*\s]+/, "")
        .replace(/^\d+[.)]\s*/, "")
        .trim();
      if (!clean) continue;
      if (MISSING_RESPONSIBILITY_SET.has(clean.toUpperCase())) continue;
      bullets.push(clean);
    }
  }
  return bullets;
};

const formatNoticeDate = (dateStr?: string): string => {
  if (!dateStr) {
    return new Date().toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }
  const parsed = new Date(dateStr);
  if (isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

const formatDeadlineSentence = (deadlineStr?: string): string => {
  if (!deadlineStr || !deadlineStr.trim()) {
    return "";
  }
  const trimmed = deadlineStr.trim();
  if (trimmed.toLowerCase().startsWith("all the eligible")) {
    return trimmed;
  }
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?/);
  if (isoMatch) {
    const [, year, month, day, hours, minutes] = isoMatch;
    const dateFormatted = `${day}.${month}.${year}`;
    let timeFormatted = "10.00 am";
    if (hours !== undefined && minutes !== undefined) {
      const h = parseInt(hours, 10);
      const ampm = h >= 12 ? "pm" : "am";
      const h12 = h % 12 === 0 ? 12 : h % 12;
      const mStr = minutes.padStart(2, "0");
      timeFormatted = `${h12}.${mStr} ${ampm}`;
    }
    return `All the eligible and interested students are required to register their names online latest by ${dateFormatted} by ${timeFormatted}.`;
  }
  return `All the eligible and interested students are required to register their names online latest by ${trimmed}.`;
};

const renderBulletList = (text?: string) => {
  if (!text || !text.trim()) return null;

  const rawLines = text
    .split(/\r?\n|•|\*/)
    .map((item) => item.replace(/^[-\s]+/, "").trim())
    .filter(Boolean);

  if (rawLines.length === 0) return <span>{text}</span>;

  if (rawLines.length === 1 && !text.includes("•") && !text.includes("\n") && !text.includes("*")) {
    return <span>{text}</span>;
  }

  return (
    <ul className="notice-bullet-list">
      {rawLines.map((line, idx) => (
        <li key={idx} className="notice-bullet-item">
          {line}
        </li>
      ))}
    </ul>
  );
};

const renderAlwaysBullets = (text?: string, compact = false) => {
  const lines = splitBulletLines(text);
  if (lines.length === 0) return null;
  return (
    <ul className={compact ? "notice-role-cell-list" : "notice-bullet-list"}>
      {lines.map((line, idx) => (
        <li key={idx} className={compact ? undefined : "notice-bullet-item"}>
          {line}
        </li>
      ))}
    </ul>
  );
};

const renderMultilineText = (text?: string, compact = false) => {
  const lines = splitBulletLines(text);
  if (lines.length === 0) return null;
  if (lines.length === 1) return <span>{lines[0]}</span>;
  return (
    <ul className={compact ? "notice-role-cell-list" : "notice-bullet-list"}>
      {lines.map((line, idx) => (
        <li key={idx} className={compact ? undefined : "notice-bullet-item"}>
          {line}
        </li>
      ))}
    </ul>
  );
};

interface RoleFieldSpec {
  key: keyof Omit<PlacementRoleItem, "id" | "designation">;
  label: string;
  verticalHeader: string;
  mode: "inline" | "bullets" | "multiline";
  weight: number;
}

const ROLE_FIELD_SPECS: RoleFieldSpec[] = [
  { key: "offer_type", label: "Offer Type", verticalHeader: "Offer Type", mode: "inline", weight: 10 },
  { key: "job_profile", label: "Job Profile", verticalHeader: "Job Profile", mode: "inline", weight: 14 },
  { key: "job_description", label: "Job Description", verticalHeader: "Job Description", mode: "multiline", weight: 20 },
  { key: "roles_responsibilities", label: "Roles & Responsibilities", verticalHeader: "Roles & Responsibilities", mode: "bullets", weight: 26 },
  { key: "skills", label: "Skills Required", verticalHeader: "Skills", mode: "bullets", weight: 18 },
  { key: "eligibility_criteria", label: "Eligibility Criteria", verticalHeader: "Eligibility Criteria", mode: "multiline", weight: 18 },
  { key: "location", label: "Job Location", verticalHeader: "Location", mode: "inline", weight: 12 },
  { key: "internship_duration", label: "Internship Duration", verticalHeader: "Duration", mode: "inline", weight: 11 },
  { key: "stipend", label: "Stipend", verticalHeader: "Stipend", mode: "inline", weight: 12 },
  { key: "compensation", label: "Compensation", verticalHeader: "Compensation", mode: "inline", weight: 13 },
  { key: "additional_requirements", label: "Additional Requirements", verticalHeader: "Additional Requirements", mode: "multiline", weight: 18 },
];

const getRoleFieldContent = (
  role: PlacementRoleItem,
  spec: RoleFieldSpec,
  compact: boolean
) => {
  const raw = (role[spec.key] || "").trim();
  if (!raw) return null;
  if (spec.mode === "bullets") return renderAlwaysBullets(raw, compact);
  if (spec.mode === "multiline") return renderMultilineText(raw, compact);
  return <span>{raw}</span>;
};

const chunkColumns = <T,>(items: T[], maxItems = 5): T[][] => {
  if (items.length <= maxItems) return items.length > 0 ? [items] : [];
  const groups: T[][] = [];
  for (let i = 0; i < items.length; i += maxItems) {
    groups.push(items.slice(i, i + maxItems));
  }
  return groups;
};

const Notice = forwardRef<HTMLDivElement, NoticeProps>(
  ({ formData, isPlacement = true }, ref) => {
    const useDynamicRoles = Array.isArray(formData.placementRoles);
    const activePlacementRoles = useMemo(
      () =>
        useDynamicRoles
          ? (formData.placementRoles || []).filter(isPlacementRoleActive)
          : [],
      [useDynamicRoles, formData.placementRoles]
    );
    const roleTableLayout: RoleTableLayout = formData.roleTableLayout === "vertical" ? "vertical" : "horizontal";
    const anyRoleHasSkills = activePlacementRoles.some((r) => splitBulletLines(r.skills).length > 0);
    const anyRoleHasResp = activePlacementRoles.some(
      (r) => splitBulletLines(r.roles_responsibilities).length > 0
    );

    const rolesBullets = useMemo(
      () => parseResponsibilityBullets(formData.roles_responsibilities),
      [formData.roles_responsibilities]
    );
    // Determine rows for Placement Details Table with guaranteed fallback values
    const rows: NoticeTableRow[] =
      formData.tableData && formData.tableData.length > 0
        ? formData.tableData.map((row) => ({
          type: row.type?.trim() || (isPlacement ? "Regular" : "Internship"),
          salary: row.salary?.trim() || "Not specified",
          position: row.position?.trim() || "Not specified",
        }))
        : formData.roles?.trim()
          ? [
            {
              type: isPlacement ? "Regular" : "Internship",
              salary: "As per company norms",
              position: formData.roles.trim(),
            },
          ]
          : [
            {
              type: isPlacement ? "Regular" : "Internship",
              salary: "Not specified",
              position: isPlacement ? "Graduate Engineer Trainee / Analyst" : "Intern",
            },
          ];

    const serialNumber =
      formData.srNo?.trim() ||
      `TCET/T&P/${isPlacement ? "OFF" : "INT"}/${new Date().getFullYear()}/${isPlacement ? "PL" : "INT"}-001`;

    const formattedDate = formatNoticeDate(formData.date);
    const { containerRef, previewZoom } = useA4PreviewZoom();

    return (
      <div className="notice-document-wrapper" ref={containerRef}>
        <div className="notice-zoom-stage" style={{ zoom: previewZoom }}>
          <div className="main-notice" ref={ref}>
            {/* Faint centred TCET logo watermark */}
            <img src={tcetLogo} alt="" aria-hidden="true" className="notice-watermark" />

            {/* Multi-page table layout for printing with repeating header & page safety reservation */}
            <table className="notice-page-table">
              <thead className="notice-page-thead">
                <tr>
                  <td>
                    {/* 1. Official TCET Letterhead Header (repeats on every page in print) */}
                    <div className="notice-header-container">
                      <img
                        src={noticeHeader}
                        alt="Thakur College of Engineering & Technology"
                        className="header-image"
                      />
                    </div>
                  </td>
                </tr>
              </thead>

              <tbody className="notice-page-tbody">
                <tr>
                  <td>
                    <div className="notice-body-content">
                      {/* Constant Institutional Metadata Top Block */}
                      <div className="constant-top-block">
                        <div className="top-doc-meta">
                          <span className="doc-code">TCET/FRM/MP-04/11</span>
                          <span className="doc-revision">Revision: B</span>
                        </div>
                        <div className="top-cell-title">Training and Placement Cell</div>
                      </div>

                      {/* 2. Notice Title */}
                      <h2 className="content-header">NOTICE</h2>

                      {/* 3. Notice Metadata (Serial No. & Date) */}
                      <div className="flex-container metadata-row">
                        <p className="metadata-item">
                          <span className="notice-label">Sr. No:</span>
                          <span className="metadata-val">{serialNumber}</span>
                        </p>
                        <p className="metadata-item">
                          <span className="notice-label">Date:</span>
                          <span className="metadata-val">{formattedDate}</span>
                        </p>
                      </div>

                      {/* Main Notice Body */}
                      <div className="main-body text-black">
                        {/* 4. To Section */}
                        <p className="notice-row">
                          <span className="notice-label">To:</span>
                          <span>{formData.to || ""}</span>
                        </p>

                        {/* 5. Subject (Both label and content underlined) */}
                        <p className="notice-row subject-row">
                          <u className="subject-underline">
                            <span className="notice-label">Subject:</span>{" "}
                            <span className="subject-text">{formData.subject}</span>
                          </u>
                        </p>

                        {/* 6. Introduction */}
                        {formData.intro && (
                          <p className="notice-row">
                            <span className="notice-label">Intro:</span>
                            <span>{formData.intro}</span>
                          </p>
                        )}

                        {/* 7. Eligibility Criteria */}
                        {formData.eligibility_criteria && (
                          <p className="notice-row">
                            <span className="notice-label">Eligibility Criteria:</span>
                            <div>{renderBulletList(formData.eligibility_criteria)}</div>
                          </p>
                        )}

                        {/* 8. About Company */}
                        {formData.about && formData.about.trim() && (
                          <p className="notice-row">
                            <span className="notice-label">About Company:</span>
                            <span>{formData.about}</span>
                          </p>
                        )}

                        {/* 9. Location */}
                        {formData.location && (
                          <p className="notice-row">
                            <span className="notice-label">Location:</span>
                            <span>{formData.location}</span>
                          </p>
                        )}

                        {/* 10. Placement Details — Dynamic Role-Based Layout or Legacy Table */}
                        {useDynamicRoles ? (
                          <>
                            {activePlacementRoles.length === 1 && (
                              <div className="notice-single-role">
                                {activePlacementRoles[0].designation.trim() && (
                                  <p className="notice-row notice-single-role-item">
                                    <span className="notice-label">Designation:</span>
                                    <span>{activePlacementRoles[0].designation.trim()}</span>
                                  </p>
                                )}
                                {ROLE_FIELD_SPECS.map((spec) => {
                                  const content = getRoleFieldContent(
                                    activePlacementRoles[0],
                                    spec,
                                    false
                                  );
                                  if (!content) return null;
                                  const isBlock =
                                    spec.mode === "bullets" ||
                                    (spec.mode === "multiline" &&
                                      splitBulletLines(activePlacementRoles[0][spec.key]).length > 1);
                                  if (isBlock) {
                                    return (
                                      <div key={spec.key} className="notice-row notice-single-role-item">
                                        <span className="notice-label">{spec.label}:</span>
                                        <div>{content}</div>
                                      </div>
                                    );
                                  }
                                  return (
                                    <p key={spec.key} className="notice-row notice-single-role-item">
                                      <span className="notice-label">{spec.label}:</span>
                                      {content}
                                    </p>
                                  );
                                })}
                              </div>
                            )}

                            {activePlacementRoles.length >= 2 && roleTableLayout === "horizontal" && (
                              <div className="notice-role-table-wrapper">
                                <div className="notice-row" style={{ marginBottom: 6 }}>
                                  <span className="notice-label">Role Details:</span>
                                </div>
                                {chunkRolesForHorizontalTable(activePlacementRoles, 3).map(
                                  (roleGroup, groupIdx, allGroups) => {
                                    const visibleSpecs = ROLE_FIELD_SPECS.filter((spec) =>
                                      roleGroup.some((r) => Boolean((r[spec.key] || "").trim()))
                                    );
                                    const labelWidth = roleGroup.length === 3 ? 22 : roleGroup.length === 2 ? 24 : 26;
                                    const colWidth = (100 - labelWidth) / roleGroup.length;
                                    return (
                                      <div key={groupIdx} className="notice-role-table-group">
                                        {allGroups.length > 1 && (
                                          <div className="notice-role-group-label">
                                            Roles Group {groupIdx + 1} of {allGroups.length}
                                          </div>
                                        )}
                                        <table className="notice-role-table notice-role-table--horizontal">
                                          <thead>
                                            <tr>
                                              <th style={{ width: `${labelWidth}%` }}>Particulars</th>
                                              {roleGroup.map((role, rIdx) => (
                                                <th key={role.id || rIdx} style={{ width: `${colWidth}%` }}>
                                                  {role.designation.trim() || `Role ${rIdx + 1}`}
                                                </th>
                                              ))}
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {visibleSpecs.map((spec) => (
                                              <tr key={spec.key}>
                                                <td className="notice-role-particular-cell">
                                                  {spec.label}
                                                </td>
                                                {roleGroup.map((role, rIdx) => (
                                                  <td key={role.id || rIdx}>
                                                    {getRoleFieldContent(role, spec, true) || "—"}
                                                  </td>
                                                ))}
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    );
                                  }
                                )}
                              </div>
                            )}

                            {activePlacementRoles.length >= 2 && roleTableLayout === "vertical" && (
                              <div className="notice-role-table-wrapper">
                                <div className="notice-row" style={{ marginBottom: 6 }}>
                                  <span className="notice-label">Role Details:</span>
                                </div>
                                {(() => {
                                  const activeSpecs = ROLE_FIELD_SPECS.filter((spec) =>
                                    activePlacementRoles.some((r) => Boolean((r[spec.key] || "").trim()))
                                  );
                                  const specGroups = chunkColumns(activeSpecs, 5);
                                  const effectiveGroups = specGroups.length > 0 ? specGroups : [[]];
                                  return effectiveGroups.map((specGroup, groupIdx) => {
                                    const desigWeight = 16;
                                    const totalWeight =
                                      desigWeight +
                                      specGroup.reduce((acc, s) => acc + s.weight, 0);
                                    const isDense = specGroup.length >= 5;
                                    return (
                                      <div key={groupIdx} className="notice-role-table-group">
                                        {effectiveGroups.length > 1 && (
                                          <div className="notice-role-group-label">
                                            Role Details — Part {groupIdx + 1} of {effectiveGroups.length}
                                          </div>
                                        )}
                                        <table
                                          className={`notice-role-table notice-role-table--vertical${
                                            isDense ? " notice-role-table--dense" : ""
                                          }`}
                                        >
                                          <thead>
                                            <tr>
                                              <th style={{ width: `${(desigWeight / totalWeight) * 100}%` }}>
                                                Designation
                                              </th>
                                              {specGroup.map((spec) => (
                                                <th
                                                  key={spec.key}
                                                  style={{ width: `${(spec.weight / totalWeight) * 100}%` }}
                                                >
                                                  {spec.verticalHeader}
                                                </th>
                                              ))}
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {activePlacementRoles.map((role, rIdx) => (
                                              <tr key={role.id || rIdx}>
                                                <td className="notice-role-designation-cell">
                                                  {role.designation.trim() || `Role ${rIdx + 1}`}
                                                </td>
                                                {specGroup.map((spec) => (
                                                  <td key={spec.key}>
                                                    {getRoleFieldContent(role, spec, true) || "—"}
                                                  </td>
                                                ))}
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    );
                                  });
                                })()}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="table-wrapper">
                            <table className="placement-details-table">
                              <thead>
                                <tr>
                                  <th style={{ width: "25%" }}>Type</th>
                                  <th style={{ width: "30%" }}>{isPlacement ? "CTC" : "Stipend"}</th>
                                  <th style={{ width: "45%" }}>Position</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rows.map((row, index) => {
                                  const rawSalary = (row.salary || "").trim();
                                  const displaySalary =
                                    !isPlacement && /^\d+(?:\.\d{1,2})?$/.test(rawSalary)
                                      ? `₹${Number(rawSalary).toLocaleString("en-IN")} / month`
                                      : row.salary;
                                  return (
                                    <tr key={index}>
                                      <td>{row.type}</td>
                                      <td>{displaySalary}</td>
                                      <td>{row.position}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* Skills Required if present (skip when already shown inside dynamic role(s)) */}
                        {(!useDynamicRoles || !anyRoleHasSkills) &&
                          formData.skill_required &&
                          formData.skill_required.trim() && (
                            <p className="notice-row">
                              <span className="notice-label">Skills Required:</span>
                              <div>{renderBulletList(formData.skill_required)}</div>
                            </p>
                          )}

                        {/* 11. Roles & Responsibilities (skip when already shown inside dynamic role(s)) */}
                        {(!useDynamicRoles || !anyRoleHasResp) && rolesBullets.length > 0 && (
                          <div className="notice-row roles-responsibilities-row">
                            <span className="notice-label">Roles &amp; Responsibilities:</span>
                            <ul className="notice-bullet-list">
                              {rolesBullets.map((bullet, idx) => (
                                <li key={idx} className="notice-bullet-item">
                                  {bullet}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* 12. Selection Process (Replaces Walk-in Interview) */}
                        {formData.Walk_in_interview && formData.Walk_in_interview.trim() && (
                          <p className="notice-row">
                            <span className="notice-label">Selection Process:</span>
                            <div>
                              {renderBulletList(formData.Walk_in_interview)}
                            </div>
                          </p>
                        )}

                        {/* 13. Deadline to Register */}
                        {formData.deadline && formData.deadline.trim() && (
                          <p className="notice-row">
                            <span className="notice-label">Deadline to Register:</span>
                            <span>{formatDeadlineSentence(formData.deadline)}</span>
                          </p>
                        )}

                        {/* 14. Company Registration Link (College Registration Link removed) */}
                        {formData.Company_registration_Link &&
                          formData.Company_registration_Link.trim() && (
                            <p className="notice-row">
                              <span className="notice-label">Registration Link:</span>
                              <a
                                href={formData.Company_registration_Link}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="notice-link"
                              >
                                {formData.Company_registration_Link}
                              </a>
                            </p>
                          )}

                        {/* 15. Important Note */}
                        {formData.Note && formData.Note.trim() && (
                          <p className="notice-row note-row">
                            <span className="notice-label">Note:</span>
                            <span>{formData.Note}</span>
                          </p>
                        )}
                      </div>

                      {/* Flexible Vertical Spacer (consumes available vertical space dynamically) */}
                      <div className="notice-flexible-spacer" />

                      {/* 16 & 17. Atomic Institutional Bottom Block: Signature (Right, ABOVE) & Copy To (Left, BELOW) */}
                      <div className="notice-bottom-section notice-footer-container">
                        {/* Signature / Issuing Authority Block — Right Aligned, ABOVE Copy to */}
                        <div className="signature-row-wrapper">
                          <div className="fromto-signature-block signature-section">
                            <p className="sig-sd">Sd/-</p>
                            <p className="sig-name">{formData.From || "(Dr. Zahir Aalam)"}</p>
                            <p className="sig-designation">
                              {formData.From_designation ||
                                "Training and Placement Officer (TPO), TCET"}
                            </p>
                          </div>
                        </div>

                        {/* Copy To Section (Structured Institutional Layout) — Left Aligned, BELOW Signature */}
                        <div className="notice-copyto-block copy-to-section">
                          <div className="copyto-header">Copy to:</div>
                          <div className="copyto-grid">
                            <div className="copyto-col-items">
                              <ul className="copyto-list">
                                <li>Principal</li>
                                <li>Vice Principal</li>
                                <li>All Deans</li>
                                <li>All HODs</li>
                                <li>Website</li>
                                <li>Notice Board of TCET</li>
                              </ul>
                            </div>
                            <div className="copyto-col-annotations">
                              <div className="annotation-tier tier-top">
                                <span className="brace-symbol">&#125;</span>
                                <span className="annotation-label">For kind information please</span>
                              </div>
                              <div className="annotation-tier tier-bottom">
                                <span className="brace-symbol-large">&#125;</span>
                                <span className="annotation-label">For necessary communication</span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </td>
                </tr>
              </tbody>

              <tfoot className="notice-page-tfoot">
                <tr>
                  <td>
                    {/* 18. TCET Institutional Footer Image (Repeats cleanly at bottom of every page) */}
                    <div className="notice-footer-fixed">
                      <img src={noticeFooter} alt="Footer" className="footer-image" />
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

export default Notice;
