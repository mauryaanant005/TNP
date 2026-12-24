import { forwardRef, useMemo } from "react";
import "./notice.css";
import { useA4PreviewZoom } from "./printConfig";
import noticeHeader from "@/assets/tcet header.png";
import noticeFooter from "@/assets/tcet footer.png";
import tcetLogo from "@/assets/img/logo.png";
import {
  NoticeLayoutSpacing,
  PlacementRoleItem,
  RoleTableLayout,
  chunkRolesForHorizontalTable,
  isPlacementRoleActive,
  normalizeNoticeSpacing,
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
  layoutSpacing?: NoticeLayoutSpacing;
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
    const d = new Date();
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  }
  const clean = dateStr.trim();
  if (/^\d{2}[/.]\d{2}[/.]\d{4}$/.test(clean)) return clean;
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  const parsed = new Date(clean);
  if (isNaN(parsed.getTime())) return clean;
  return `${String(parsed.getDate()).padStart(2, "0")}/${String(parsed.getMonth() + 1).padStart(2, "0")}/${parsed.getFullYear()}`;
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

const EXPLICIT_BULLET_PREFIX = /^(?:[•●◦▪]|\-\s+|\*\s+|\d+[.)]\s+)/;

const stripBulletPrefix = (line: string): string =>
  line
    .replace(/^[•●◦▪\-*\s]+/, "")
    .replace(/^\d+[.)]\s*/, "")
    .trim();

const renderAlwaysBullets = (text?: string, compact = false) => {
  if (!text || !text.trim()) return null;
  const rawLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (rawLines.length === 0) return null;

  const hasExplicitBullets = rawLines.some((line) => EXPLICIT_BULLET_PREFIX.test(line));
  if (!hasExplicitBullets) {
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
  }

  const blocks: Array<{ kind: "heading"; text: string } | { kind: "list"; items: string[] }> = [];
  for (const line of rawLines) {
    if (EXPLICIT_BULLET_PREFIX.test(line)) {
      const cleaned = stripBulletPrefix(line);
      if (!cleaned) continue;
      const last = blocks[blocks.length - 1];
      if (last && last.kind === "list") {
        last.items.push(cleaned);
      } else {
        blocks.push({ kind: "list", items: [cleaned] });
      }
    } else {
      blocks.push({ kind: "heading", text: stripBulletPrefix(line) });
    }
  }

  return (
    <>
      {blocks.map((block, bIdx) =>
        block.kind === "heading" ? (
          <div key={bIdx} className={compact ? "notice-role-subheading" : "notice-subheading"}>
            {block.text}
          </div>
        ) : (
          <ul key={bIdx} className={compact ? "notice-role-cell-list" : "notice-bullet-list"}>
            {block.items.map((item, idx) => (
              <li key={idx} className={compact ? undefined : "notice-bullet-item"}>
                {item}
              </li>
            ))}
          </ul>
        )
      )}
    </>
  );
};

const renderMultilineText = (text?: string, compact = false) => {
  const lines = splitBulletLines(text);
  if (lines.length === 0) return null;
  if (lines.length === 1) return <span>{lines[0]}</span>;
  return renderAlwaysBullets(text, compact);
};

interface RoleFieldSpec {
  key: keyof Omit<PlacementRoleItem, "id" | "designation">;
  label: string;
  verticalHeader: string;
  mode: "inline" | "bullets" | "multiline";
  weight: number;
}

const ROLE_FIELD_SPECS: RoleFieldSpec[] = [
  { key: "batch", label: "Batch", verticalHeader: "Batch", mode: "inline", weight: 10 },
  { key: "eligibility_criteria", label: "Eligibility Criteria", verticalHeader: "Eligibility Criteria", mode: "multiline", weight: 18 },
  { key: "roles_responsibilities", label: "Role & Responsibility", verticalHeader: "Role & Responsibility", mode: "bullets", weight: 26 },
  { key: "skills", label: "Skills Required", verticalHeader: "Skills Required", mode: "bullets", weight: 18 },
  { key: "stipend", label: "Stipend", verticalHeader: "Stipend", mode: "inline", weight: 12 },
  { key: "compensation", label: "Compensation (CTC)", verticalHeader: "Compensation (CTC)", mode: "inline", weight: 13 },
  { key: "internship_duration", label: "Duration", verticalHeader: "Duration", mode: "inline", weight: 11 },
  { key: "mode", label: "Mode", verticalHeader: "Mode", mode: "inline", weight: 12 },
  { key: "job_profile", label: "Job Profile", verticalHeader: "Job Profile", mode: "inline", weight: 14 },
  { key: "job_description", label: "Job Details", verticalHeader: "Job Details", mode: "multiline", weight: 20 },
  { key: "location", label: "Location", verticalHeader: "Location", mode: "inline", weight: 12 },
  { key: "offer_type", label: "Offer Type", verticalHeader: "Offer Type", mode: "inline", weight: 10 },
  { key: "additional_requirements", label: "Additional Details", verticalHeader: "Additional Details", mode: "multiline", weight: 14 },
];

const hasDisplayRoleFieldValue = (role: PlacementRoleItem, spec: RoleFieldSpec): boolean => {
  const raw = (role[spec.key] || "").trim();
  if (!raw) return false;
  if (spec.key === "offer_type" && raw.toLowerCase() === "regular") return false;
  if (spec.key === "additional_requirements" && (role.mode || "").trim()) return false;
  return true;
};

const getRoleFieldContent = (
  role: PlacementRoleItem,
  spec: RoleFieldSpec,
  compact: boolean
) => {
  if (!hasDisplayRoleFieldValue(role, spec)) return null;
  const raw = (role[spec.key] || "").trim();
  if (spec.mode === "bullets") return renderAlwaysBullets(raw, compact);
  if (spec.mode === "multiline") return renderMultilineText(raw, compact);
  return <span style={{ whiteSpace: "pre-line" }}>{raw}</span>;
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
    const spacing = normalizeNoticeSpacing(formData.layoutSpacing);
    const noticeStyleVars = {
      "--notice-field-gap": `${spacing.fieldGapPx}px`,
      "--notice-line-height": `${spacing.lineHeight}`,
    } as React.CSSProperties;

    // Sequential clause numbering matching official TCET DOCX notices (1., 2., 3., ...)
    let clauseNum = 0;
    const nextClause = () => {
      clauseNum += 1;
      return `${clauseNum}.`;
    };

    const anyRoleHasLocation = activePlacementRoles.some((r) => Boolean(r.location.trim()));
    const anyRoleHasEligibility = activePlacementRoles.some((r) => Boolean(r.eligibility_criteria.trim()));
    const showTopEligibility =
      Boolean(formData.eligibility_criteria && formData.eligibility_criteria.trim()) &&
      !(useDynamicRoles && activePlacementRoles.length >= 2 && anyRoleHasEligibility);

    const collegeRegLink = (formData.College_registration_Link || "").trim();
    const companyWebLink = (formData.Company_registration_Link || "").trim();
    const isPlacementDocxMode = isPlacement && useDynamicRoles;

    return (
      <div className="notice-document-wrapper" ref={containerRef}>
        <div className="notice-zoom-stage" style={{ zoom: previewZoom }}>
          <div className="main-notice main-notice--flow-end main-notice--placement" ref={ref} style={noticeStyleVars}>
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
                        <div className="top-doc-grid">
                          <span className="doc-code">TCET/FRM/MP-04/11</span>
                          <div className="top-center-titles">
                            <div className="top-cell-title">Training and Placement Cell</div>
                            <h2 className="content-header">NOTICE</h2>
                          </div>
                          <span className="doc-revision">Revision: B</span>
                        </div>
                      </div>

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
                        <p className="notice-row notice-to-row">
                          <span className="notice-label">To:</span>
                          <span>{formData.to || ""}</span>
                        </p>

                        {/* 5. Subject (Bold, un-underlined matching TCET DOCX format) */}
                        <p className="notice-row subject-row">
                          <span className="notice-label">Sub:</span>
                          <span className="subject-text">{formData.subject}</span>
                        </p>

                        {isPlacementDocxMode ? (
                          <>
                            {/* Clause 1: Introduction (no "Intro:" label — exact TCET DOCX format) */}
                            {formData.intro && formData.intro.trim() && (
                              <div className="notice-clause">
                                <span className="notice-clause-num">{nextClause()}</span>
                                <div className="notice-clause-body">{formData.intro}</div>
                              </div>
                            )}

                            {/* Clause 2: Shared Eligibility Criteria (omitted if shown per role in multi-role table) */}
                            {showTopEligibility && (
                              <div className="notice-clause">
                                <span className="notice-clause-num">{nextClause()}</span>
                                <div className="notice-clause-body">
                                  <span className="notice-label">Eligibility Criteria:</span>
                                  {renderBulletList(formData.eligibility_criteria)}
                                </div>
                              </div>
                            )}

                            {/* Single role (1 active role) -> NON-TABULAR numbered clauses (KIME / LDS / EisnerAmper format) */}
                            {activePlacementRoles.length === 1 && (() => {
                              const role = activePlacementRoles[0];
                              const singleSpecs = ROLE_FIELD_SPECS.filter((s) => s.key !== "eligibility_criteria" || !showTopEligibility);
                              return (
                                <div className="notice-single-role">
                                  {role.designation.trim() && (
                                    <div className="notice-clause notice-single-role-item">
                                      <span className="notice-clause-num">{nextClause()}</span>
                                      <div className="notice-clause-body">
                                        <span className="notice-label">Designation:</span>
                                        <span>{role.designation.trim()}</span>
                                      </div>
                                    </div>
                                  )}
                                  {singleSpecs.map((spec) => {
                                    // Hide default "Regular" offer_type on single-role prose unless user actually customized it
                                    if (
                                      spec.key === "offer_type" &&
                                      (!role.offer_type.trim() || role.offer_type.trim().toLowerCase() === "regular")
                                    ) {
                                      return null;
                                    }
                                    const content = getRoleFieldContent(role, spec, false);
                                    if (!content) return null;
                                    return (
                                      <div key={spec.key} className="notice-clause notice-single-role-item">
                                        <span className="notice-clause-num">{nextClause()}</span>
                                        <div className="notice-clause-body">
                                          <span className="notice-label">{spec.label}:</span>
                                          {spec.mode === "bullets" ||
                                          (spec.mode === "multiline" && splitBulletLines(role[spec.key]).length > 1) ? (
                                            <div>{content}</div>
                                          ) : (
                                            content
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })()}

                            {/* Multiple roles (2+ active roles) -> TABULAR format (PracVerse horizontal OR ARCON/Jerai vertical) */}
                            {activePlacementRoles.length >= 2 && (
                              <div className="notice-role-table-wrapper">
                                <div className="notice-clause" style={{ marginBottom: 4 }}>
                                  <span className="notice-clause-num">{nextClause()}</span>
                                  <div className="notice-clause-body">
                                    <span className="notice-label">Job Details:</span>
                                  </div>
                                </div>

                                {roleTableLayout === "horizontal" &&
                                  chunkRolesForHorizontalTable(activePlacementRoles, 3).map(
                                    (roleGroup, groupIdx, allGroups) => {
                                      const visibleSpecs = ROLE_FIELD_SPECS.filter((spec) =>
                                        roleGroup.some((r) => hasDisplayRoleFieldValue(r, spec))
                                      );
                                      const labelWidth = roleGroup.length === 3 ? 15 : roleGroup.length === 2 ? 18 : 22;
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
                                                <th style={{ width: `${labelWidth}%` }}>Designations</th>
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
                                                  <td className="notice-role-particular-cell">{spec.label}</td>
                                                  {roleGroup.map((role, rIdx) => {
                                                    const rawCellText = (role[spec.key] || "").trim();
                                                    const isCenteredCell =
                                                      spec.mode === "inline" ||
                                                      (spec.key === "eligibility_criteria" &&
                                                        !EXPLICIT_BULLET_PREFIX.test(rawCellText));
                                                    return (
                                                      <td
                                                        key={role.id || rIdx}
                                                        className={
                                                          isCenteredCell
                                                            ? "notice-role-value-cell--center"
                                                            : undefined
                                                        }
                                                      >
                                                        {getRoleFieldContent(role, spec, true) || ""}
                                                      </td>
                                                    );
                                                  })}
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      );
                                    }
                                  )}

                                {roleTableLayout === "vertical" &&
                                  (() => {
                                    const activeSpecs = ROLE_FIELD_SPECS.filter((spec) =>
                                      activePlacementRoles.some((r) => hasDisplayRoleFieldValue(r, spec))
                                    );
                                    const specGroups = chunkColumns(activeSpecs, 5);
                                    const effectiveGroups = specGroups.length > 0 ? specGroups : [[]];
                                    return effectiveGroups.map((specGroup, groupIdx) => {
                                      const desigWeight = 16;
                                      const totalWeight =
                                        desigWeight + specGroup.reduce((acc, s) => acc + s.weight, 0);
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
                                                      {getRoleFieldContent(role, spec, true) || ""}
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

                            {/* Common Skills (only if not entered per role) */}
                            {!anyRoleHasSkills && formData.skill_required && formData.skill_required.trim() && (
                              <div className="notice-clause">
                                <span className="notice-clause-num">{nextClause()}</span>
                                <div className="notice-clause-body">
                                  <span className="notice-label">Skills Required:</span>
                                  <div>{renderBulletList(formData.skill_required)}</div>
                                </div>
                              </div>
                            )}

                            {/* Common Roles & Responsibilities (only if not entered per role) */}
                            {!anyRoleHasResp && rolesBullets.length > 0 && (
                              <div className="notice-clause roles-responsibilities-row">
                                <span className="notice-clause-num">{nextClause()}</span>
                                <div className="notice-clause-body">
                                  <span className="notice-label">Roles &amp; Responsibility:</span>
                                  <ul className="notice-bullet-list">
                                    {rolesBullets.map((bullet, idx) => (
                                      <li key={idx} className="notice-bullet-item">{bullet}</li>
                                    ))}
                                  </ul>
                                </div>
                              </div>
                            )}

                            {/* Shared Location (only if not already listed inside role(s)) */}
                            {!anyRoleHasLocation && formData.location && formData.location.trim() && (
                              <div className="notice-clause">
                                <span className="notice-clause-num">{nextClause()}</span>
                                <div className="notice-clause-body">
                                  <span className="notice-label">Location:</span>
                                  <span>{formData.location}</span>
                                </div>
                              </div>
                            )}

                            {/* Selection Process */}
                            {formData.Walk_in_interview && formData.Walk_in_interview.trim() && (
                              <div className="notice-clause">
                                <span className="notice-clause-num">{nextClause()}</span>
                                <div className="notice-clause-body">
                                  <span className="notice-label">Selection Process:</span>
                                  <div>{renderBulletList(formData.Walk_in_interview)}</div>
                                </div>
                              </div>
                            )}

                            {/* About Company (if provided) */}
                            {formData.about && formData.about.trim() && (
                              <div className="notice-clause">
                                <span className="notice-clause-num">{nextClause()}</span>
                                <div className="notice-clause-body">
                                  <span className="notice-label">About Company:</span>
                                  <span>{formData.about}</span>
                                </div>
                              </div>
                            )}

                            {/* Registration Deadline + Link directly beneath (exact DOCX format) */}
                            {(formData.deadline?.trim() || collegeRegLink) && (
                              <div className="notice-clause">
                                <span className="notice-clause-num">{nextClause()}</span>
                                <div className="notice-clause-body">
                                  <div>
                                    {formData.deadline?.trim()
                                      ? formatDeadlineSentence(formData.deadline)
                                      : "All the eligible and interested students are required to register their names online."}
                                  </div>
                                  {collegeRegLink && (
                                    <div style={{ marginTop: 4, fontWeight: 700 }}>
                                      Link for College Registration:{" "}
                                      <a
                                        href={collegeRegLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="notice-link"
                                        style={{ fontWeight: 600 }}
                                      >
                                        {collegeRegLink}
                                      </a>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            {/* Company website advice clause (exact DOCX format) */}
                            {companyWebLink && (
                              <div className="notice-clause">
                                <span className="notice-clause-num">{nextClause()}</span>
                                <div className="notice-clause-body">
                                  Students are advised to see the website{" "}
                                  <a
                                    href={companyWebLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="notice-link"
                                  >
                                    {companyWebLink}
                                  </a>{" "}
                                  before registering their names for the campus drive.
                                </div>
                              </div>
                            )}

                            {/* Standard closing clause + Note + Signature + Copy To kept TOGETHER so Sd/- never lands alone */}
                            <div className="notice-closing-atomic">
                              <div className="notice-clause">
                                <span className="notice-clause-num">{nextClause()}</span>
                                <div className="notice-clause-body">
                                  All the registered students will receive mails from company or T&amp;P Cell regarding the process.
                                </div>
                              </div>

                              {formData.Note && formData.Note.trim() && (
                                <p className="notice-row note-row">
                                  <span className="notice-label">Note:</span>
                                  <span style={{ whiteSpace: "pre-line" }}>{formData.Note}</span>
                                </p>
                              )}

                              {spacing.signatureGapLines > 0 && (
                                <div
                                  className="notice-word-spacer"
                                  style={{ height: `${spacing.signatureGapLines * 14}px` }}
                                  aria-hidden="true"
                                />
                              )}

                              <div className="notice-bottom-section notice-footer-container">
                                <div className="signature-row-wrapper">
                                  <div className="fromto-signature-block signature-section">
                                    <p className="sig-sd">Sd/-</p>
                                    <p className="sig-name">
                                      {formData.From ? `(${formData.From.replace(/^\(|\)$/g, "")})` : "(Dr. Zahir Aalam)"}
                                    </p>
                                    <p className="sig-designation">
                                      {formData.From_designation || "Dean (TP&IL)"}
                                    </p>
                                  </div>
                                </div>

                                <div className="notice-copyto-block copy-to-section">
                                  <div className="copyto-header">Copy to:</div>
                                  <table className="notice-copyto-table">
                                    <tbody>
                                      <tr>
                                        <td className="copyto-recipient">Principal</td>
                                        <td rowSpan={2} className="copyto-brace">
                                          &#125;
                                        </td>
                                        <td rowSpan={2} className="copyto-note">
                                          ---------------For kind information please
                                        </td>
                                      </tr>
                                      <tr>
                                        <td className="copyto-recipient">Vice-Principal</td>
                                      </tr>
                                      <tr>
                                        <td className="copyto-recipient">All Deans</td>
                                        <td rowSpan={4} className="copyto-brace-tall">
                                          &#125;
                                        </td>
                                        <td rowSpan={4} className="copyto-note">
                                          -------For necessary communication
                                        </td>
                                      </tr>
                                      <tr>
                                        <td className="copyto-recipient">All HODs</td>
                                      </tr>
                                      <tr>
                                        <td className="copyto-recipient">Website</td>
                                      </tr>
                                      <tr>
                                        <td className="copyto-recipient">Notice Board of TCET</td>
                                      </tr>
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </div>
                          </>
                        ) : (
                          <>
                            {/* Legacy / Non-Placement notice rendering preserved unchanged */}
                            {formData.intro && (
                              <p className="notice-row">
                                <span className="notice-label">Intro:</span>
                                <span>{formData.intro}</span>
                              </p>
                            )}
                            {formData.eligibility_criteria && (
                              <p className="notice-row">
                                <span className="notice-label">Eligibility Criteria:</span>
                                <div>{renderBulletList(formData.eligibility_criteria)}</div>
                              </p>
                            )}
                            {formData.about && formData.about.trim() && (
                              <p className="notice-row">
                                <span className="notice-label">About Company:</span>
                                <span>{formData.about}</span>
                              </p>
                            )}
                            {formData.location && (
                              <p className="notice-row">
                                <span className="notice-label">Location:</span>
                                <span>{formData.location}</span>
                              </p>
                            )}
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
                            {formData.skill_required && formData.skill_required.trim() && (
                              <p className="notice-row">
                                <span className="notice-label">Skills Required:</span>
                                <div>{renderBulletList(formData.skill_required)}</div>
                              </p>
                            )}
                            {rolesBullets.length > 0 && (
                              <div className="notice-row roles-responsibilities-row">
                                <span className="notice-label">Roles &amp; Responsibilities:</span>
                                <ul className="notice-bullet-list">
                                  {rolesBullets.map((bullet, idx) => (
                                    <li key={idx} className="notice-bullet-item">{bullet}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {formData.Walk_in_interview && formData.Walk_in_interview.trim() && (
                              <p className="notice-row">
                                <span className="notice-label">Selection Process:</span>
                                <div>{renderBulletList(formData.Walk_in_interview)}</div>
                              </p>
                            )}
                            {formData.deadline && formData.deadline.trim() && (
                              <p className="notice-row">
                                <span className="notice-label">Deadline to Register:</span>
                                <span>{formatDeadlineSentence(formData.deadline)}</span>
                              </p>
                            )}
                            {companyWebLink && (
                              <p className="notice-row">
                                <span className="notice-label">Registration Link:</span>
                                <a href={companyWebLink} target="_blank" rel="noopener noreferrer" className="notice-link">
                                  {companyWebLink}
                                </a>
                              </p>
                            )}
                            <div className="notice-closing-atomic">
                              {formData.Note && formData.Note.trim() && (
                                <p className="notice-row note-row">
                                  <span className="notice-label">Note:</span>
                                  <span>{formData.Note}</span>
                                </p>
                              )}
                              <div className="notice-bottom-section notice-footer-container">
                                <div className="signature-row-wrapper">
                                  <div className="fromto-signature-block signature-section">
                                    <p className="sig-sd">Sd/-</p>
                                    <p className="sig-name">{formData.From || "(Dr. Zahir Aalam)"}</p>
                                    <p className="sig-designation">
                                      {formData.From_designation || "Training and Placement Officer (TPO), TCET"}
                                    </p>
                                  </div>
                                </div>
                                <div className="notice-copyto-block copy-to-section">
                                  <div className="copyto-header">Copy to:</div>
                                  <table className="notice-copyto-table">
                                    <tbody>
                                      <tr>
                                        <td className="copyto-recipient">Principal</td>
                                        <td rowSpan={2} className="copyto-brace">
                                          &#125;
                                        </td>
                                        <td rowSpan={2} className="copyto-note">
                                          ---------------For kind information please
                                        </td>
                                      </tr>
                                      <tr>
                                        <td className="copyto-recipient">Vice-Principal</td>
                                      </tr>
                                      <tr>
                                        <td className="copyto-recipient">All Deans</td>
                                        <td rowSpan={4} className="copyto-brace-tall">
                                          &#125;
                                        </td>
                                        <td rowSpan={4} className="copyto-note">
                                          -------For necessary communication
                                        </td>
                                      </tr>
                                      <tr>
                                        <td className="copyto-recipient">All HODs</td>
                                      </tr>
                                      <tr>
                                        <td className="copyto-recipient">Website</td>
                                      </tr>
                                      <tr>
                                        <td className="copyto-recipient">Notice Board of TCET</td>
                                      </tr>
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </div>
                          </>
                        )}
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
