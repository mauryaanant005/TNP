import React, { forwardRef, ReactNode } from "react";
import "./InternshipNoticePreview.css";
import { useA4PreviewZoom } from "../../placement_officer/components/printConfig";
import {
  NoticeLayoutSpacing,
  RoleTableLayout,
  chunkRolesForHorizontalTable,
  normalizeNoticeSpacing,
} from "../../staff/components/placement/placementNoticeRoles";
import noticeHeader from "@/assets/tcet header.png";
import noticeFooter from "@/assets/tcet footer.png";
import tcetLogo from "@/assets/img/logo.png";

export interface InternshipRoleItem {
  designation: string;
  eligible_branches: string[];
  skills: string;
  roles_responsibilities: string;
  stipend: string;
  duration_value: string;
  duration_unit: string;
}

export interface InternshipNoticePreviewData {
  srNo: string;
  date: string;
  batch: string;
  companyName: string;
  eligibleBranches: string[];
  roles: InternshipRoleItem[];
  location: string;
  deadlineDate: string;
  deadlineTime: string;
  collegeRegistrationLink: string;
  companyWebsite: string;
  roleTableLayout?: RoleTableLayout;
  layoutSpacing?: NoticeLayoutSpacing;
}

const formatDisplayDate = (dateStr?: string): string => {
  if (!dateStr) return "";
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return dateStr;
};

const formatDeadlineDate = (dateStr?: string): string => {
  if (!dateStr) return "";
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  return dateStr;
};

const formatTime12 = (timeStr?: string): string => {
  if (!timeStr) return "";
  const m = timeStr.trim().match(/^(\d{2}):(\d{2})$/);
  if (!m) return timeStr;
  const h = parseInt(m[1], 10);
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${ampm}`;
};

const formatBranches = (branches?: string[]): string => {
  if (!branches || branches.length === 0) return "";
  if (branches.includes("ALL BRANCHES") || branches.includes("ALL")) return "ALL BRANCHES";
  return Array.from(new Set(branches)).join(", ");
};

const formatStipend = (raw?: string): string => {
  const val = (raw || "").trim();
  if (!val || val.toLowerCase() === "not specified") return "Not Specified";
  if (val.toLowerCase() === "unpaid") return "Unpaid";
  if (/^\d+(?:\.\d{1,2})?$/.test(val)) {
    return `₹${Number(val).toLocaleString("en-IN")} / month`;
  }
  return "Not Specified";
};

const formatDuration = (value?: string, unit?: string): string => {
  const v = (value || "").trim();
  if (!v) return "";
  const num = Number(v);
  const u = (unit || "Month").trim();
  if (!isNaN(num) && num === 1) {
    return `${v} ${u.replace(/s$/i, "")}`;
  }
  const pluralUnit = u.endsWith("s") ? u : `${u}s`;
  return `${v} ${pluralUnit}`;
};

const splitLines = (text?: string): string[] => {
  if (!text || !text.trim()) return [];
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[•\-*\s]+/, "").replace(/^\d+[.)]\s*/, "").trim())
    .filter(Boolean);
};

const renderMultiline = (text?: string, compact = false) => {
  const lines = splitLines(text);
  if (lines.length === 0) return null;
  if (lines.length === 1) return <span>{lines[0]}</span>;
  return (
    <ul className={compact ? "int-cell-list" : "int-bullet-list"}>
      {lines.map((line, idx) => (
        <li key={idx}>{line}</li>
      ))}
    </ul>
  );
};

interface Props {
  data: InternshipNoticePreviewData;
}

const InternshipNoticePreview = forwardRef<HTMLDivElement, Props>(({ data }, ref) => {
  const { containerRef, previewZoom } = useA4PreviewZoom();
  const spacing = normalizeNoticeSpacing(data.layoutSpacing);
  const spacingVars = {
    "--int-field-gap": `${spacing.fieldGapPx}px`,
    "--int-line-height": `${spacing.lineHeight}`,
  } as React.CSSProperties;

  const company = data.companyName.trim();
  const batch = data.batch.trim();
  const recipientText = batch
    ? `All concerned student of the ${batch} batch`
    : "All concerned student of the";
  const subjectText = company
    ? `Registrations for Internship Drive by ${company}`
    : "Registrations for Internship Drive";

  const activeRoles = (data.roles || []).filter(
    (r) =>
      r.designation.trim() ||
      r.skills.trim() ||
      r.roles_responsibilities.trim() ||
      r.stipend.trim() ||
      r.duration_value.trim()
  );

  // Build sequentially numbered notice points — no gaps, no empty labels
  const points: Array<{ content: ReactNode; isTable?: boolean }> = [];

  // Point 1: Introduction (auto-generated when batch & company provided)
  if (batch && company) {
    points.push({
      content: (
        <>
          It is for the information of <strong>{batch}</strong> batch students that{" "}
          <strong>{company}</strong> is planning to conducting an Internship Drive for TCET
          Students.
        </>
      ),
    });
  } else if (company) {
    points.push({
      content: (
        <>
          It is for the information of students that <strong>{company}</strong> is planning to
          conducting an Internship Drive for TCET Students.
        </>
      ),
    });
  }

  // Point 2: Eligible Branch
  const branchText = formatBranches(data.eligibleBranches);
  if (branchText) {
    points.push({
      content: (
        <>
          <strong>Eligible Branch:</strong> {branchText}
        </>
      ),
    });
  }

  // Role Details: numbered points for single role, structured table for multiple roles
  if (activeRoles.length === 1) {
    const role = activeRoles[0];
    if (role.designation.trim()) {
      points.push({
        content: (
          <>
            <strong>Designation:</strong> {role.designation.trim()}
          </>
        ),
      });
    }
    const roleBranches = formatBranches(role.eligible_branches);
    if (roleBranches && roleBranches !== branchText) {
      points.push({
        content: (
          <>
            <strong>Eligible Branches:</strong> {roleBranches}
          </>
        ),
      });
    }
    if (splitLines(role.roles_responsibilities).length > 0) {
      points.push({
        content: (
          <>
            <strong>Roles &amp; Responsibilities:</strong>
            <div>{renderMultiline(role.roles_responsibilities)}</div>
          </>
        ),
      });
    }
    if (splitLines(role.skills).length > 0) {
      points.push({
        content: (
          <>
            <strong>Skills Required:</strong>
            <div>{renderMultiline(role.skills)}</div>
          </>
        ),
      });
    }
    const durStr = formatDuration(role.duration_value, role.duration_unit);
    if (durStr) {
      points.push({
        content: (
          <>
            <strong>Internship Duration:</strong> {durStr}
          </>
        ),
      });
    }
    points.push({
      content: (
        <>
          <strong>Stipend:</strong> {formatStipend(role.stipend)}
        </>
      ),
    });
  } else if (activeRoles.length > 1) {
    const tableLayout: RoleTableLayout =
      data.roleTableLayout === "vertical" ? "vertical" : "horizontal";
    points.push({
      isTable: true,
      content: (
        <>
          <span style={{ fontWeight: 700 }}>Role Details:</span>
          <div className="int-roles-table-wrapper">
            {tableLayout === "horizontal" ? (
              chunkRolesForHorizontalTable(activeRoles, 3).map(
                (roleGroup, groupIdx, allGroups) => {
                  const labelWidth = roleGroup.length === 3 ? 16 : roleGroup.length === 2 ? 19 : 22;
                  const colWidth = (100 - labelWidth) / roleGroup.length;
                  const rowHasBranches = roleGroup.some((r) =>
                    Boolean(
                      formatBranches(
                        r.eligible_branches && r.eligible_branches.length > 0
                          ? r.eligible_branches
                          : data.eligibleBranches
                      )
                    )
                  );
                  const rowHasResp = roleGroup.some(
                    (r) => splitLines(r.roles_responsibilities).length > 0
                  );
                  const rowHasSkills = roleGroup.some(
                    (r) => splitLines(r.skills).length > 0
                  );
                  const rowHasDuration = roleGroup.some((r) =>
                    Boolean(formatDuration(r.duration_value, r.duration_unit))
                  );
                  return (
                    <div key={groupIdx} style={{ marginBottom: groupIdx < allGroups.length - 1 ? 8 : 0 }}>
                      {allGroups.length > 1 && (
                        <div className="int-roles-group-label">
                          Roles Group {groupIdx + 1} of {allGroups.length}
                        </div>
                      )}
                      <table className="int-roles-table int-roles-table--horizontal">
                        <thead>
                          <tr>
                            <th style={{ width: `${labelWidth}%` }}>Designations</th>
                            {roleGroup.map((role, rIdx) => (
                              <th key={rIdx} style={{ width: `${colWidth}%` }}>
                                {role.designation.trim() || `Role ${rIdx + 1}`}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rowHasBranches && (
                            <tr>
                              <td className="int-particular-cell">Eligible Branches</td>
                              {roleGroup.map((role, rIdx) => (
                                <td key={rIdx} className="int-val-center">
                                  {formatBranches(
                                    role.eligible_branches && role.eligible_branches.length > 0
                                      ? role.eligible_branches
                                      : data.eligibleBranches
                                  )}
                                </td>
                              ))}
                            </tr>
                          )}
                          {rowHasResp && (
                            <tr>
                              <td className="int-particular-cell">Roles &amp; Responsibilities</td>
                              {roleGroup.map((role, rIdx) => (
                                <td key={rIdx}>{renderMultiline(role.roles_responsibilities, true) || ""}</td>
                              ))}
                            </tr>
                          )}
                          {rowHasSkills && (
                            <tr>
                              <td className="int-particular-cell">Skills Required</td>
                              {roleGroup.map((role, rIdx) => (
                                <td key={rIdx}>{renderMultiline(role.skills, true) || ""}</td>
                              ))}
                            </tr>
                          )}
                          <tr>
                            <td className="int-particular-cell">Stipend</td>
                            {roleGroup.map((role, rIdx) => (
                              <td key={rIdx} className="int-val-center">
                                {formatStipend(role.stipend)}
                              </td>
                            ))}
                          </tr>
                          {rowHasDuration && (
                            <tr>
                              <td className="int-particular-cell">Duration</td>
                              {roleGroup.map((role, rIdx) => (
                                <td key={rIdx} className="int-val-center">
                                  {formatDuration(role.duration_value, role.duration_unit) || ""}
                                </td>
                              ))}
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  );
                }
              )
            ) : (
              <table className="int-roles-table">
                <thead>
                  <tr>
                    <th style={{ width: "16%" }}>Designation</th>
                    <th style={{ width: "15%" }}>Eligible Branches</th>
                    <th style={{ width: "19%" }}>Skills</th>
                    <th style={{ width: "26%" }}>Roles &amp; Responsibilities</th>
                    <th style={{ width: "13%" }}>Stipend</th>
                    <th style={{ width: "11%" }}>Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {activeRoles.map((role, idx) => {
                    const rb = formatBranches(
                      role.eligible_branches && role.eligible_branches.length > 0
                        ? role.eligible_branches
                        : data.eligibleBranches
                    );
                    const dur = formatDuration(role.duration_value, role.duration_unit);
                    return (
                      <tr key={idx}>
                        <td>{role.designation.trim() || "—"}</td>
                        <td>{rb || "—"}</td>
                        <td>{renderMultiline(role.skills, true) || "—"}</td>
                        <td>{renderMultiline(role.roles_responsibilities, true) || "—"}</td>
                        <td>{formatStipend(role.stipend)}</td>
                        <td>{dur || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      ),
    });
  }

  // Location (after role details)
  if (data.location.trim()) {
    points.push({
      content: (
        <>
          <strong>Location:</strong> {data.location.trim()}
        </>
      ),
    });
  }

  // Registration deadline & College link (exact reference wording)
  const dlDate = formatDeadlineDate(data.deadlineDate);
  const dlTime = formatTime12(data.deadlineTime);
  const collegeLink = data.collegeRegistrationLink.trim();
  if (dlDate || collegeLink) {
    points.push({
      content: (
        <>
          {dlDate && (
            <div>
              All eligible and interested students are required to register online on or before{" "}
              <strong>{dlDate}</strong>
              {dlTime ? (
                <>
                  {" "}
                  by <strong>{dlTime}</strong>
                </>
              ) : null}
              .
            </div>
          )}
          {collegeLink && (
            <div style={{ marginTop: dlDate ? 3 : 0 }}>
              <strong>Register on the College Link:</strong>{" "}
              <a
                href={collegeLink}
                target="_blank"
                rel="noopener noreferrer"
                className="int-link"
              >
                {collegeLink}
              </a>
            </div>
          )}
        </>
      ),
    });
  }

  // Optional Company website advisory
  const website = data.companyWebsite.trim();
  if (website) {
    points.push({
      content: (
        <>
          Students are advised to see the website{" "}
          <a href={website} target="_blank" rel="noopener noreferrer" className="int-link">
            {website}
          </a>{" "}
          before registering their names for campus drive.
        </>
      ),
    });
  }

  // Final standard process mail line
  points.push({
    content: (
      <>All the registered students will receive mails from company or T&amp;P Cell regarding the process.</>
    ),
  });

  return (
    <div className="int-notice-wrapper" ref={containerRef}>
      <div className="int-notice-zoom-stage" style={{ zoom: previewZoom }}>
        <div className="int-main-notice" style={spacingVars} ref={ref}>
          {/* Faint centred TCET logo watermark */}
          <img src={tcetLogo} alt="" aria-hidden="true" className="int-watermark" />

          <table className="int-page-table">
            <thead className="int-page-thead">
              <tr>
                <td>
                  <div className="int-header-container">
                    <img
                      src={noticeHeader}
                      alt="Thakur College of Engineering & Technology"
                      className="int-header-image"
                    />
                  </div>
                </td>
              </tr>
            </thead>

            <tbody className="int-page-tbody">
              <tr className="int-content-row">
                <td>
                  <div className="int-body-content">
                    <div className="int-top-meta">
                      <span>TCET/FRM/MP-04/11</span>
                      <span>Revision: B</span>
                    </div>
                    <div className="int-cell-title">Training and Placement Cell</div>
                    <h2 className="int-notice-heading">NOTICE</h2>

                    <div className="int-meta-row">
                      <span>
                        <strong>Sr. No:</strong> {data.srNo}
                      </span>
                      <span>
                        <strong>Date:</strong> {formatDisplayDate(data.date)}
                      </span>
                    </div>

                    <p className="int-to-row">
                      <strong>To:</strong> {recipientText}
                    </p>

                    <p className="int-subject-row">
                      Sub: {subjectText}
                    </p>

                    <ol className="int-points-list">
                      {points.map((pt, idx) =>
                        pt.isTable ? (
                          <li key={idx} className="int-point-item int-point-table-item">
                            <span className="int-point-num">{idx + 1}. </span>
                            {pt.content}
                          </li>
                        ) : (
                          <li key={idx} className="int-point-item">
                            <span className="int-point-num">{idx + 1}.</span>
                            <div className="int-point-content">{pt.content}</div>
                          </li>
                        )
                      )}
                    </ol>

                    {/* Indivisible Signature (Right, Above) & Copy To (Left, Below) block */}
                    <section className="int-bottom-block" aria-label="Signature and Copy To">
                      {spacing.signatureGapLines > 0 && (
                        <div
                          className="int-word-spacer"
                          style={{ height: `${spacing.signatureGapLines * 14}px` }}
                          aria-hidden="true"
                        />
                      )}
                      <div className="int-signature-row">
                        <div className="int-signature-box">
                          <p className="int-sig-sd">Sd/-</p>
                          <p className="int-sig-name">(Dr. Zahir Aalam)</p>
                          <p className="int-sig-desig">Dean (TP&amp;IL)</p>
                        </div>
                      </div>

                      <div className="int-copyto-block">
                        <div className="int-copyto-heading">Copy to:</div>
                        <table className="int-copyto-table">
                          <tbody>
                            <tr>
                              <td className="int-copyto-recipient">Principal</td>
                              <td rowSpan={2} className="int-copyto-brace">
                                &#125;
                              </td>
                              <td rowSpan={2} className="int-copyto-note">
                                ---------------For kind information please
                              </td>
                            </tr>
                            <tr>
                              <td className="int-copyto-recipient">Vice Principal</td>
                            </tr>
                            <tr>
                              <td className="int-copyto-recipient">All Deans</td>
                              <td rowSpan={4} className="int-copyto-brace-tall">
                                &#125;
                              </td>
                              <td rowSpan={4} className="int-copyto-note">
                                -------For necessary communication
                              </td>
                            </tr>
                            <tr>
                              <td className="int-copyto-recipient">T&amp;P Coordinator</td>
                            </tr>
                            <tr>
                              <td className="int-copyto-recipient">Website</td>
                            </tr>
                            <tr>
                              <td className="int-copyto-recipient">Notice Board of TCET</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </section>
                  </div>
                </td>
              </tr>
            </tbody>

            <tfoot className="int-page-tfoot">
              <tr>
                <td>
                  <div className="int-footer-spacer" aria-hidden="true" />
                </td>
              </tr>
            </tfoot>
          </table>

          {/* Footer image anchored at absolute bottom of preview sheet and every printed A4 page */}
          <div className="int-footer-fixed">
            <img src={noticeFooter} alt="Footer" className="int-footer-image" />
          </div>
        </div>
      </div>
    </div>
  );
});

export default InternshipNoticePreview;
