// NoticePreview.tsx — Infrastructure Notice (Official TCET Format)
import React from "react";
import "../../../placement_officer/components/notice.css";
import { useA4PreviewZoom } from "../../../placement_officer/components/printConfig";
import noticeHeader from "@/assets/tcet header.png";
import noticeFooter from "@/assets/tcet footer.png";
import logoWatermark from "@/assets/img/logo.png";
import type { InfraFormData } from "./infraDefaults";
import { normalizeNoticeSpacing } from "../placement/placementNoticeRoles";

const formatCityPin = (city?: string, pin?: string): string => {
  const c = (city ?? "").trim();
  const p = (pin ?? "").trim();
  if (c && p) return `${c} – ${p}`;
  return c || p;
};

const formatDate = (dateStr?: string): string => {
  if (!dateStr) {
    return new Date()
      .toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
      .replace(/\//g, "-");
  }
  const parsed = new Date(dateStr);
  if (isNaN(parsed.getTime())) return dateStr;
  return parsed
    .toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    })
    .replace(/\//g, "-");
};

const NoticePreview = React.forwardRef<
  HTMLDivElement,
  { formData: InfraFormData }
>(({ formData }, ref) => {
  const formattedDate = formatDate(formData.date);
  const currentYear = new Date().getFullYear();
  const { containerRef, previewZoom } = useA4PreviewZoom();
  const spacing = normalizeNoticeSpacing(formData.layoutSpacing);
  const gapPx = spacing.fieldGapPx;
  const lh = spacing.lineHeight;

  return (
    <div className="notice-document-wrapper" ref={containerRef}>
      <div className="notice-zoom-stage" style={{ zoom: previewZoom }}>
        <div
          className="main-notice"
        ref={ref}
        style={{
          position: "relative",
          fontFamily: "Arial, Helvetica, sans-serif",
          color: "#000000",
          backgroundColor: "#ffffff",
        }}
      >
        {/* Subtle Institutional Watermark Overlay */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            opacity: 0.05,
            pointerEvents: "none",
            zIndex: 0,
            width: "420px",
            maxWidth: "70%",
            textAlign: "center",
          }}
        >
          <img
            src={logoWatermark}
            alt=""
            style={{ width: "100%", height: "auto", display: "block" }}
          />
        </div>

        {/* Multi-page table layout: repeating header & footer reservation */}
        <table
          className="notice-page-table"
          style={{ position: "relative", zIndex: 1, width: "100%" }}
        >
          <thead className="notice-page-thead">
            <tr>
              <td>
                {/* Official TCET Letterhead Header */}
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
                <div
                  className="notice-body-content"
                  style={{ padding: "0 12mm" }}
                >
                  {/* Institutional Top Band: Document Code on Left, Centered Cell Title, Revision on Right */}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr auto 1fr",
                      alignItems: "center",
                      columnGap: "8px",
                      marginTop: "4px",
                      marginBottom: "10px",
                      minHeight: "22px",
                      lineHeight: "1.2",
                    }}
                  >
                    <div
                      style={{
                        justifySelf: "start",
                        fontSize: "12px",
                        fontWeight: 700,
                        color: "#000000",
                        whiteSpace: "nowrap",
                      }}
                    >
                      TCET/FRM/MP-04/11
                    </div>
                    <div
                      style={{
                        justifySelf: "center",
                        textAlign: "center",
                        fontSize: "14px",
                        fontWeight: 700,
                        color: "#000000",
                      }}
                    >
                      Training and Placement Cell
                    </div>
                    <div
                      style={{
                        justifySelf: "end",
                        fontSize: "12px",
                        fontWeight: 700,
                        color: "#000000",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Revision: B
                    </div>
                  </div>

                  {/* Reference & Recipient (Left) vs Date & Sender (Right) */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      marginBottom: "10px",
                      fontSize: "12px",
                      lineHeight: "1.4",
                      color: "#000000",
                    }}
                  >
                    {/* Left Column: Ref No + To */}
                    <div>
                      <div style={{ marginBottom: "14px" }}>
                        <span style={{ fontWeight: 700 }}>Ref No.:</span>{" "}
                        {formData.refNo && formData.refNo.trim()
                          ? formData.refNo
                          : `TCET/ T&P/IB/        /${currentYear}.`}
                      </div>
                      <div>
                        <div>To</div>
                        {formData.toName?.trim() && <div>{formData.toName}</div>}
                        {formData.toDesignation?.trim() && (
                          <div>{formData.toDesignation}</div>
                        )}
                        {formData.toInstitution?.trim() && (
                          <div>{formData.toInstitution}</div>
                        )}
                        {formData.toAddressLine1?.trim() && (
                          <div>{formData.toAddressLine1}</div>
                        )}
                        {formData.toAddressLine2?.trim() && (
                          <div>{formData.toAddressLine2}</div>
                        )}
                        {formatCityPin(formData.toCity, formData.toPin) && (
                          <div>{formatCityPin(formData.toCity, formData.toPin)}</div>
                        )}
                      </div>
                    </div>

                    {/* Right Column: Date + Sender Authority */}
                    <div style={{ textAlign: "left", minWidth: "170px" }}>
                      <div>{formattedDate}</div>
                      {formData.senderName?.trim() && (
                        <div style={{ fontWeight: 700 }}>
                          {formData.senderName}
                        </div>
                      )}
                      {formData.senderDesignation?.trim() && (
                        <div>{formData.senderDesignation}</div>
                      )}
                      {formData.senderInstitution?.trim() && (
                        <div>{formData.senderInstitution}</div>
                      )}
                      {formData.senderAddressLine1?.trim() && (
                        <div>{formData.senderAddressLine1}</div>
                      )}
                      {formData.senderAddressLine2?.trim() && (
                        <div>{formData.senderAddressLine2}</div>
                      )}
                      {formatCityPin(formData.senderCity, formData.senderPin) && (
                        <div>{formatCityPin(formData.senderCity, formData.senderPin)}</div>
                      )}
                    </div>
                  </div>

                  {/* Main Body */}
                  <div
                    className="main-body"
                    style={{ fontSize: "12px", color: "#000000", lineHeight: lh }}
                  >
                    {/* Subject */}
                    <p style={{ margin: `${gapPx}px 0 ${gapPx}px 0`, fontWeight: 700 }}>
                      Sub:{" "}
                      {formData.subject && formData.subject.trim()
                        ? formData.subject
                        : ""}
                    </p>

                    {/* Salutation */}
                    {formData.salutation?.trim() && (
                      <p style={{ margin: `${gapPx}px 0 ${gapPx}px 0`, fontWeight: 700 }}>
                        {formData.salutation}
                      </p>
                    )}

                    {/* Intro paragraph */}
                    {formData.introParagraph && formData.introParagraph.trim() && (
                      <p
                        style={{
                          margin: `${gapPx}px 0 ${gapPx + 2}px 0`,
                          textAlign: "justify",
                          lineHeight: lh,
                        }}
                      >
                        {formData.introParagraph}
                      </p>
                    )}

                    {/* Infrastructure Details Table */}
                    <div className="table-wrapper" style={{ margin: "8px 0" }}>
                      <table
                        style={{
                          width: "100%",
                          borderCollapse: "collapse",
                          border: "1px solid #000000",
                          fontSize: "11px",
                          color: "#000000",
                        }}
                      >
                        <thead>
                          <tr style={{ backgroundColor: "#ffffff" }}>
                            <th
                              style={{
                                width: "17%",
                                border: "1px solid #000000",
                                padding: "6px 8px",
                                textAlign: "center",
                                fontWeight: 700,
                              }}
                            >
                              Particulars
                            </th>
                            <th
                              style={{
                                width: "53%",
                                border: "1px solid #000000",
                                padding: "6px 8px",
                                textAlign: "center",
                                fontWeight: 700,
                              }}
                            >
                              Requirements
                            </th>
                            <th
                              style={{
                                width: "30%",
                                border: "1px solid #000000",
                                padding: "6px 8px",
                                textAlign: "center",
                                fontWeight: 700,
                              }}
                            >
                              Remark
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {formData.tableRows.map((row, index) => (
                            <tr key={index} style={{ pageBreakInside: "avoid" }}>
                              <td
                                style={{
                                  border: "1px solid #000000",
                                  padding: "6px 8px",
                                  verticalAlign: "top",
                                  fontWeight: 600,
                                }}
                              >
                                {row.particulars}
                              </td>
                              <td
                                style={{
                                  border: "1px solid #000000",
                                  padding: "6px 8px",
                                  verticalAlign: "top",
                                  whiteSpace: "pre-wrap",
                                  lineHeight: "1.4",
                                }}
                              >
                                {row.requirements || <>&nbsp;</>}
                              </td>
                              <td
                                style={{
                                  border: "1px solid #000000",
                                  padding: "6px 8px",
                                  verticalAlign: "top",
                                  whiteSpace: "pre-wrap",
                                  lineHeight: "1.4",
                                }}
                              >
                                {row.remarks || <>&nbsp;</>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Note: Flows immediately after table */}
                    {formData.note && formData.note.trim() && (
                      <div
                        style={{
                          margin: "8px 0 6px 0",
                          fontSize: "11.5px",
                          lineHeight: "1.4",
                          pageBreakInside: "avoid",
                        }}
                      >
                        <span style={{ fontWeight: 700 }}>Note:</span>{" "}
                        <span style={{ whiteSpace: "pre-wrap" }}>
                          {formData.note}
                        </span>
                      </div>
                    )}

                    {/* Closing + Thanking + Signatory (Right) + Copy to (Left) kept atomic */}
                    <div
                      className="notice-closing-atomic"
                      style={{
                        breakInside: "avoid",
                        pageBreakInside: "avoid",
                      }}
                    >
                      {formData.closingParagraph && formData.closingParagraph.trim() && (
                        <p
                          style={{
                            marginTop: `${gapPx}px`,
                            marginBottom: `${Math.max(2, gapPx - 2)}px`,
                            textAlign: "justify",
                            lineHeight: lh,
                          }}
                        >
                          {formData.closingParagraph}
                        </p>
                      )}

                      {formData.thankingLine && (
                        <p
                          style={{
                            marginTop: `${Math.max(2, gapPx - 1)}px`,
                            marginBottom: "2px",
                          }}
                        >
                          {formData.thankingLine}
                        </p>
                      )}

                      {spacing.signatureGapLines > 0 && (
                        <div
                          aria-hidden="true"
                          style={{ height: `${spacing.signatureGapLines * 14}px` }}
                        />
                      )}

                      {/* Signatory (Right, ABOVE) and Copy to (Left, BELOW) */}
                      <div
                        style={{
                          marginTop: "6px",
                          marginBottom: "8px",
                        }}
                      >
                      {/* Signatory Block — Positioned on Right, ABOVE Copy to */}
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "flex-end",
                          width: "100%",
                          marginBottom: "14px",
                        }}
                      >
                        <div style={{ textAlign: "right" }}>
                          {formData.regardsLine?.trim() && (
                            <div>{formData.regardsLine}</div>
                          )}
                          <div style={{ height: "30px" }} />
                          {formData.signatoryName?.trim() && (
                            <div style={{ fontWeight: 700 }}>
                              ({formData.signatoryName})
                            </div>
                          )}
                          {formData.signatoryDesignation?.trim() && (
                            <div style={{ fontWeight: 700 }}>
                              {formData.signatoryDesignation}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Copy to Section — Positioned on Left, BELOW Signatory */}
                      {formData.copyTo?.trim() && (
                        <div
                          style={{
                            fontSize: "11px",
                            lineHeight: "1.4",
                            color: "#000000",
                            textAlign: "left",
                            width: "100%",
                          }}
                        >
                          <span
                            style={{
                              fontWeight: 700,
                              textDecoration: "underline",
                            }}
                          >
                            Copy to:
                          </span>{" "}
                          <span>{formData.copyTo}</span>
                        </div>
                      )}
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
                {/* TCET Institutional Footer (repeats cleanly at bottom of every page in print) */}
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

NoticePreview.displayName = "NoticePreview";
export default NoticePreview;
