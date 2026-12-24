import React, { forwardRef, useMemo } from "react";
import "./notice.css";
import { useA4PreviewZoom } from "../../placement_officer/components/printConfig";
import noticeHeader from "@/assets/tcet header.png";
import noticeFooter from "@/assets/tcet footer.png";
import {
  NoticeLayoutSpacing,
  normalizeNoticeSpacing,
} from "../../staff/components/placement/placementNoticeRoles";

export interface TableRow {
  BatchNo?: string;
  Date?: string;
  Time?: string;
  Program?: string;
  TopicsToRevise?: string;
}

export interface TrainingNoticeFormData {
  srNo?: string;
  date?: string;
  to?: string;
  subject?: string;
  intro?: string;
  eligibility_criteria?: string;
  details_heading?: string;
  organiser?: string;
  topic?: string;
  session_date?: string;
  session_time?: string;
  mode?: string;
  reasons_to_attend?: string[] | string;
  registration_callout?: string;
  company_registration_link?: string;
  college_registration_link?: string;
  registration_note?: string;
  From?: string;
  From_designation?: string;
  Note?: string;
  tableData?: TableRow[];
  layoutSpacing?: NoticeLayoutSpacing;
}

interface NoticeProps {
  formData: TrainingNoticeFormData;
}

const formatNoticeDate = (dateStr?: string): string => {
  if (!dateStr) {
    const today = new Date();
    return `${today.getDate().toString().padStart(2, "0")}/${(today.getMonth() + 1)
      .toString()
      .padStart(2, "0")}/${today.getFullYear()}`;
  }
  const clean = dateStr.trim();
  if (clean.includes("/") || clean.includes(".")) return clean;
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  const parsed = new Date(clean);
  if (isNaN(parsed.getTime())) return clean;
  return `${parsed.getDate().toString().padStart(2, "0")}/${(parsed.getMonth() + 1)
    .toString()
    .padStart(2, "0")}/${parsed.getFullYear()}`;
};

const formatSessionDate = (dateStr?: string): string => {
  if (!dateStr) return "";
  const clean = dateStr.trim();
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!isoMatch) return clean;
  const parsed = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  if (isNaN(parsed.getTime())) return clean;
  const day = parsed.getDate();
  const month = parsed.toLocaleDateString("en-GB", { month: "long" });
  const weekday = parsed.toLocaleDateString("en-GB", { weekday: "long" });
  return `${day} ${month} ${parsed.getFullYear()} (${weekday})`;
};

const formatSessionTime = (timeStr?: string): string => {
  if (!timeStr) return "";
  const clean = timeStr.trim();
  const m = clean.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  if (!m) return clean;
  const h24 = Number(m[1]);
  const mins = m[2];
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mins} ${ampm} IST`;
};

const parseReasonsList = (data?: string[] | string): string[] => {
  if (!data) return [];
  if (Array.isArray(data)) return data.filter((d) => Boolean(d && d.trim()));
  return data
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^[•\-*\s]+/, ""))
    .filter(Boolean);
};

const Notice = forwardRef<HTMLDivElement, NoticeProps>(({ formData }, ref) => {
  const reasonsList = useMemo(
    () => parseReasonsList(formData.reasons_to_attend),
    [formData.reasons_to_attend]
  );

  const formattedDate = formatNoticeDate(formData.date);
  const serialNumber =
    formData.srNo?.trim() || `TCET/T&P/ TRG   107     of ${new Date().getFullYear()}`;

  const hasLegacyTable =
    formData.tableData &&
    formData.tableData.length > 0 &&
    Boolean(formData.tableData[0]?.BatchNo || formData.tableData[0]?.Program);
  const { containerRef, previewZoom } = useA4PreviewZoom();
  const spacing = normalizeNoticeSpacing(formData.layoutSpacing);
  const spacingVars = {
    "--notice-field-gap": `${spacing.fieldGapPx}px`,
    "--notice-line-height": `${spacing.lineHeight}`,
  } as React.CSSProperties;

  return (
    <div className="notice-document-wrapper" ref={containerRef}>
      <div className="notice-zoom-stage" style={{ zoom: previewZoom }}>
        <div className="main-notice main-notice--flow-end" style={spacingVars} ref={ref}>
        {/* Multi-page table layout for printing with repeating header */}
        <table className="notice-page-table">
          <thead className="notice-page-thead">
            <tr>
              <td>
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
                  {/* Institutional Top Document Header */}
                  <div className="constant-top-block">
                    <div className="top-doc-meta">
                      <span className="doc-code">TCET/FRM/MP-04/11</span>
                      <span className="doc-revision">Revision: B</span>
                    </div>
                    <div className="top-cell-title">Training and Placement Cell</div>
                  </div>

                  {/* Notice Title */}
                  <h2 className="content-header">NOTICE</h2>

                  {/* Serial Number and Date Row */}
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
                    {/* To Field */}
                    <p className="notice-row">
                      <span className="notice-label">To:</span>
                      <span>{formData.to || ""}</span>
                    </p>

                    {/* Subject (Underlined, Short, No Topic/Content) */}
                    <p className="notice-row subject-row">
                      <u className="subject-underline">
                        <span className="notice-label">Sub:</span>{" "}
                        <span className="subject-text">{formData.subject || ""}</span>
                      </u>
                    </p>

                    {/* Eligibility Criteria (Introduction removed per requirement) */}
                    {formData.eligibility_criteria && (
                      <p className="notice-row" style={{ marginTop: "8px" }}>
                        <span className="notice-label">Eligibility Criteria:</span>
                        <span>{formData.eligibility_criteria}</span>
                      </p>
                    )}

                    {/* Jobinar / Training Details Block (Borderless, Clean Text Key-Value) */}
                    {(formData.organiser || formData.topic || formData.session_date || formData.session_time || formData.mode || formData.details_heading) && (
                      <div className="training-details-section">
                        {formData.details_heading && (
                          <div className="training-details-heading">
                            {formData.details_heading}
                          </div>
                        )}

                        <table className="training-details-table">
                          <tbody>
                            {formData.organiser && (
                              <tr>
                                <td className="training-table-label">Organiser:</td>
                                <td className="training-table-val">{formData.organiser}</td>
                              </tr>
                            )}
                            {formData.topic && (
                              <tr>
                                <td className="training-table-label">Topic:</td>
                                <td className="training-table-val">{formData.topic}</td>
                              </tr>
                            )}
                            {formData.session_date && (
                              <tr>
                                <td className="training-table-label">Date:</td>
                                <td className="training-table-val">{formatSessionDate(formData.session_date)}</td>
                              </tr>
                            )}
                            {formData.session_time && (
                              <tr>
                                <td className="training-table-label">Time:</td>
                                <td className="training-table-val">{formatSessionTime(formData.session_time)}</td>
                              </tr>
                            )}
                            {formData.mode && (
                              <tr>
                                <td className="training-table-label">Mode:</td>
                                <td className="training-table-val">{formData.mode}</td>
                              </tr>
                            )}
                          </tbody>
                        </table>

                        {/* Reasons to Attend */}
                        {reasonsList.length > 0 && (
                          <div>
                            <div className="training-reasons-title">Reasons to Attend:</div>
                            <ul className="training-reasons-list">
                              {reasonsList.map((reason, idx) => (
                                <li key={idx}>{reason}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Online Registration Links & Instructions */}
                    {(formData.registration_callout || formData.company_registration_link || formData.registration_note) && (
                      <div className="training-registration-block">
                        {formData.registration_callout && (
                          <div className="training-registration-callout">
                            {formData.registration_callout}
                          </div>
                        )}

                        {formData.company_registration_link && (
                          <div className="training-reg-link-row">
                            <span className="training-reg-link-label">
                              Register on the Company Link:
                            </span>
                            <a
                              href={formData.company_registration_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="notice-link"
                            >
                              {formData.company_registration_link}
                            </a>
                          </div>
                        )}

                        {formData.registration_note && (
                          <div className="training-reg-note">{formData.registration_note}</div>
                        )}
                      </div>
                    )}

                    {/* Legacy Batch Table fallback if populated */}
                    {hasLegacyTable && (
                      <div className="table-wrapper">
                        <table className="placement-details-table">
                          <thead>
                            <tr>
                              <th>Batch No</th>
                              <th>Date</th>
                              <th>Time</th>
                              <th>Program</th>
                              <th>Topics to Revise</th>
                            </tr>
                          </thead>
                          <tbody>
                            {formData.tableData?.map((row, index) => (
                              <tr key={index}>
                                <td>{row.BatchNo}</td>
                                <td>{row.Date}</td>
                                <td>{row.Time}</td>
                                <td>{row.Program}</td>
                                <td>{row.TopicsToRevise}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Note if provided */}
                    {formData.Note && formData.Note.trim() && (
                      <p className="notice-row note-row">
                        <span className="notice-label">Note:</span>
                        <span>{formData.Note}</span>
                      </p>
                    )}
                  </div>

                  {/* Atomic Bottom Block: Spacer + Issuing Authority (Right) & Copy To (Left) */}
                  <div className="notice-closing-atomic">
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
                        <p className="sig-name">{formData.From || "(Dr. Zahir Aalam)"}</p>
                        <p className="sig-designation">
                          {formData.From_designation || "Dean (TP&IL)"}
                        </p>
                      </div>
                    </div>

                    {/* Copy To Section */}
                    <div className="notice-copyto-block copy-to-section">
                      <div className="copyto-header">Copy to:</div>
                      <div className="copyto-grid">
                        <div className="copyto-col-items">
                          <ul className="copyto-list">
                            <li>Principal</li>
                            <li>Vice-Principal</li>
                            <li>All Deans</li>
                            <li>T&P Coordinator</li>
                            <li>Website</li>
                            <li>Notice Board of TCET</li>
                          </ul>
                        </div>
                        <div className="copyto-col-annotations">
                          <div className="annotation-tier tier-top">
                            <span className="brace-symbol">&#125;</span>
                            <span className="annotation-label">
                              For kind information please
                            </span>
                          </div>
                          <div className="annotation-tier tier-bottom">
                            <span className="brace-symbol-large">&#125;</span>
                            <span className="annotation-label">
                              For necessary communication
                            </span>
                          </div>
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
});

export default Notice;
