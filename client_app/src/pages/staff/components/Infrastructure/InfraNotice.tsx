import React, { useState, useRef, useEffect, useMemo } from "react";
import { useReactToPrint } from "react-to-print";
import { Plus, Trash2, RotateCcw, FolderOpen, ChevronDown, ChevronUp } from "lucide-react";
import { Button, Grid, TextField } from "@mui/material";
import toast from "react-hot-toast";
import "@/pages/DutyChart.css";
import NoticePreview from "./NoticePreview";
import SavedDraftsModal from "../placement/SavedDraftsModal";
import SavedDraftsPanel from "../placement/SavedDraftsPanel";
import NoticeSpacingControls from "../NoticeSpacingControls";
import { normalizeNoticeSpacing } from "../placement/placementNoticeRoles";
import LiveInstitutionalPreview, {
  A4_PRINT_PAGE_STYLE,
  NoticeQualityAlerts,
  QualityChecklistItem,
} from "../LiveInstitutionalPreview";
import { api } from "@/lib/api";
import { getCookie } from "@/utils";

import {
  InfraFormData,
  InfraTableRow,
  INFRA_DEFAULT_TABLE_ROWS,
  getInfraAdditionalDefaults,
  getInitialInfraFormData,
  normalizeLoadedInfraFormData,
} from "./infraDefaults";

export type { InfraFormData, InfraTableRow };

export interface InfraDraftItem {
  id: string;
  subject: string;
  refNo: string;
  date: string;
  savedAt: string;
  formData: InfraFormData;
}

const emptyRow = (): InfraTableRow => ({
  particulars: "",
  requirements: "",
  remarks: "",
});

const InfrastructureBooking = () => {
  const contentRef = useRef<HTMLDivElement>(null);
  const reactPrintFn = useReactToPrint({
    contentRef,
    pageStyle: A4_PRINT_PAGE_STYLE,
  });

  // User-input fields are blank by default; official institutional content is automatically populated
  const [formData, setFormData] = useState<InfraFormData>(getInitialInfraFormData);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [noticeId, setNoticeId] = useState<number | null>(null);
  const [showDraftsModal, setShowDraftsModal] = useState(false);
  const [draftsRefreshKey, setDraftsRefreshKey] = useState(0);
  const [additionalOpen, setAdditionalOpen] = useState(false);

  // Fetch or generate a default refNo on mount
  useEffect(() => {
    api.get('/api/staff/placement-notices/next-serial-number/?type=Infrastructure')
      .then(res => {
        if (res.data?.sr_no) {
          setFormData(prev => ({ ...prev, refNo: res.data.sr_no }));
        }
      })
      .catch(() => {
        setFormData(prev => ({
          ...prev,
          refNo: prev.refNo || `TCET/T&P/INFRA/${new Date().getFullYear()}/001`
        }));
      });
  }, []);

  const handleResetForm = () => {
    setFormData(getInitialInfraFormData());
    toast.success("Infrastructure form reset to clean state");
  };

  const handleRestoreAdditionalDefaults = () => {
    setFormData((prev) => ({
      ...prev,
      ...getInfraAdditionalDefaults(),
    }));
    toast.success("Additional notice details restored to defaults");
  };

  const handleSaveDraft = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const csrfToken = getCookie("csrftoken");
      const payload = {
        ...(noticeId ? { id: noticeId } : {}),
        notice_type: "Infrastructure",
        sr_no: formData.refNo.trim(),
        date: formData.date || new Date().toISOString().split("T")[0],
        subject: formData.subject.trim() || "Untitled Infrastructure Booking",
        to: formData.toName || "",
        intro: formData.introParagraph || "",
        note: formData.note || "",
        from_field: formData.signatoryName || "",
        from_designation: formData.signatoryDesignation || "",
        custom_data: {
          formData: JSON.parse(JSON.stringify(formData)),
        },
      };

      const res = await api.post("/api/staff/placement-notices/drafts/", payload, {
        headers: { "X-CSRFToken": csrfToken || "" },
      });
      if (res.data?.notice?.id) {
        setNoticeId(res.data.notice.id);
      }
      setDraftsRefreshKey((k) => k + 1);
      toast.success("Infrastructure draft saved successfully!");
    } catch (err: unknown) {
      const apiErr = err as { response?: { data?: { error?: string; detail?: string } } };
      console.error("Error saving draft:", err);
      toast.error(
        apiErr?.response?.data?.error ||
        apiErr?.response?.data?.detail ||
        "Failed to save infrastructure draft."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDrafts = () => {
    setShowDraftsModal(true);
  };

  const handleLoadDraft = async (draftId: number) => {
    try {
      const res = await api.get(`/api/staff/placement-notices/drafts/${draftId}/`, {
        params: { type: "Infrastructure" },
      });
      const d = res.data;
      const storedForm = d?.custom_data?.formData;
      if (storedForm) {
        setFormData(normalizeLoadedInfraFormData(storedForm));
      } else {
        setFormData((prev) =>
          normalizeLoadedInfraFormData({
            ...prev,
            refNo: d.sr_no || prev.refNo,
            date: d.date || prev.date,
            subject: d.subject || "",
            toName: d.to ?? prev.toName,
            introParagraph: d.intro || "",
            note: d.note || "",
            signatoryName: d.from_field ?? prev.signatoryName,
            signatoryDesignation: d.from_designation ?? prev.signatoryDesignation,
          })
        );
      }
      setNoticeId(d.id || draftId);
      setShowDraftsModal(false);
      toast.success(`Loaded draft: ${d.subject || "Infrastructure Notice"}`);
    } catch (err: unknown) {
      const apiErr = err as { response?: { data?: { error?: string; detail?: string } } };
      console.error("Error loading draft:", err);
      toast.error(
        apiErr?.response?.data?.error ||
        apiErr?.response?.data?.detail ||
        "Failed to load saved draft."
      );
    }
  };

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleTableRowChange = (
    index: number,
    field: keyof InfraTableRow,
    value: string
  ) => {
    setFormData((prev) => {
      const updated = [...prev.tableRows];
      updated[index] = { ...updated[index], [field]: value };
      return { ...prev, tableRows: updated };
    });
  };

  const addRow = () => {
    setFormData((prev) => ({
      ...prev,
      tableRows: [...prev.tableRows, emptyRow()],
    }));
  };

  const removeRow = (index: number) => {
    if (formData.tableRows.length <= 1) return;
    setFormData((prev) => ({
      ...prev,
      tableRows: prev.tableRows.filter((_, i) => i !== index),
    }));
  };

  const resetTable = () => {
    setFormData((prev) => ({
      ...prev,
      tableRows: INFRA_DEFAULT_TABLE_ROWS.map((r) => ({ ...r })),
    }));
  };

  const sectionTitleStyle: React.CSSProperties = {
    fontFamily: '"Roboto", "Helvetica", "Arial", sans-serif',
    fontWeight: 700,
    fontSize: "16px",
    lineHeight: 1.5,
    letterSpacing: "0.00938em",
    color: "#000000",
    margin: "0 0 12px 0",
    display: "flex",
    alignItems: "center",
    gap: "8px",
  };

  const blueDotStyle: React.CSSProperties = {
    display: "inline-block",
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: "#3b82f6",
    flexShrink: 0,
  };

  // Missing Information Quality Indicators (matches Placement)
  const qualityChecklist = useMemo<QualityChecklistItem[]>(() => {
    const items: QualityChecklistItem[] = [];
    if (!formData.refNo?.trim()) items.push({ label: "Reference Number is missing", critical: true });
    if (!formData.date?.trim()) items.push({ label: "Notice Date is missing", critical: true });
    if (!formData.subject?.trim()) items.push({ label: "Notice Subject is missing", critical: true });
    if (!formData.introParagraph?.trim()) items.push({ label: "Introduction is missing", critical: true });
    if (formData.tableRows.every((r) => !r.requirements.trim())) {
      items.push({ label: "Infrastructure requirements not specified", critical: false });
    }
    return items;
  }, [formData]);

  return (
    <div style={{ maxWidth: "100%", margin: "0 auto", padding: "16px", fontFamily: '"Roboto", "Helvetica", "Arial", sans-serif', WebkitFontSmoothing: "antialiased", MozOsxFontSmoothing: "grayscale" }}>
      {/* ── Top Draft-Control Bar (matches Placement Saved Draft header button) ────────────────── */}
      <div className="dc-toolbar dc-toolbar-top" style={{ justifyContent: "space-between" }}>
        <button
          type="button"
          onClick={() => {
            setNoticeId(null);
            handleResetForm();
          }}
          className="dc-btn dc-btn-secondary dc-btn-sm"
          title="Reset all variable fields to a clean blank state"
        >
          <RotateCcw size={13} /> Reset
        </button>

        <Button
          size="small"
          variant="outlined"
          startIcon={<FolderOpen size={18} strokeWidth={2} />}
          onClick={handleOpenDrafts}
          title="Open Saved Draft"
          sx={{
            textTransform: "none",
            fontSize: "13px",
            fontWeight: 600,
            color: "#1d4ed8",
            borderColor: "#bfdbfe",
            bgcolor: "#eff6ff",
            "&:hover": { bgcolor: "#dbeafe", borderColor: "#3b82f6" },
            borderRadius: "8px",
            px: 1.5,
            py: 0.5,
            whiteSpace: "nowrap",
          }}
        >
          Saved Draft
        </Button>
      </div>

      {/* Inline Saved Infrastructure Drafts Card (mirrors Placement & Internship Notice UI) */}
      <SavedDraftsPanel
        noticeType="Infrastructure"
        activeDraftId={noticeId}
        refreshTrigger={draftsRefreshKey}
        onSelectDraft={(id) => handleLoadDraft(id)}
        onDeletedDraft={(deletedId) => {
          if (noticeId === deletedId) {
            setNoticeId(null);
            handleResetForm();
          }
        }}
      />

      {/* ── Split Screen: Form Editor (45%) & Live Preview (55%) ───── */}
      <Grid container spacing={2}>
        {/* Left Column: Form Editor */}
        <Grid item xs={12} md={5.4}>
          <div className="dc-card infra-form-editor">
            <style>{`
          .infra-form-editor {
            font-family: "Roboto", "Helvetica", "Arial", sans-serif;
            -webkit-font-smoothing: antialiased;
            -moz-osx-font-smoothing: grayscale;
          }
          .infra-form-editor .dc-form-label {
            color: #000000;
            font-family: "Roboto", "Helvetica", "Arial", sans-serif;
            font-size: 12px;
            font-weight: 600;
            line-height: 1.4375;
            letter-spacing: 0.02857em;
          }
          .infra-form-editor .dc-input,
          .infra-form-editor .dc-textarea,
          .infra-form-editor .dc-editor-input {
            color: #000000;
            font-family: "Roboto", "Helvetica", "Arial", sans-serif;
            font-size: 14px;
            font-weight: 400;
            line-height: 1.4375;
            letter-spacing: 0.00938em;
          }
          .infra-form-editor .dc-input::placeholder,
          .infra-form-editor .dc-textarea::placeholder,
          .infra-form-editor .dc-editor-input::placeholder {
            color: #94a3b8;
            opacity: 1;
            font-family: "Roboto", "Helvetica", "Arial", sans-serif;
            font-size: 14px;
            font-weight: 400;
          }
          .infra-form-editor .dc-editor-table {
            width: 100%;
            table-layout: fixed;
          }
          .infra-form-editor .dc-editor-table th {
            color: #000000;
            font-family: "Roboto", "Helvetica", "Arial", sans-serif;
            font-size: 14px;
            font-weight: 700;
            line-height: 1.43;
            letter-spacing: 0.01071em;
            text-align: center;
          }
          .infra-form-editor .dc-editor-table td {
            color: #000000;
            font-family: "Roboto", "Helvetica", "Arial", sans-serif;
            font-size: 13px;
            font-weight: 400;
            line-height: 1.43;
            text-align: center;
            vertical-align: middle;
          }
          .infra-form-editor .dc-editor-table td textarea {
            width: 100% !important;
            box-sizing: border-box !important;
            display: block;
            text-align: center;
          }
          .infra-form-editor .dc-editor-table td input {
            width: 100% !important;
            box-sizing: border-box !important;
            text-align: center;
          }
          .infra-form-editor .dc-editor-table td textarea::placeholder,
          .infra-form-editor .dc-editor-table td input::placeholder {
            text-align: center;
          }
          .infra-form-editor .dc-btn {
            font-family: "Roboto", "Helvetica", "Arial", sans-serif;
            font-size: 13px;
            font-weight: 500;
            line-height: 1.75;
            letter-spacing: 0.02857em;
          }
        `}</style>
            <div className="dc-card-body">
              <form style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                {/* Section: Reference & Date */}
                <div>
                  <h3 style={sectionTitleStyle}>
                    <span style={blueDotStyle} />
                    Reference &amp; Date
                  </h3>
                  <div className="dc-grid-2">
                    <div className="dc-form-group">
                      <TextField
                        label="Reference Number"
                        name="refNo"
                        value={formData.refNo}
                        onChange={handleInputChange}
                        fullWidth
                        size="small"
                      />
                    </div>
                    <div className="dc-form-group">
                      <TextField
                        label="Notice Date"
                        type="date"
                        name="date"
                        value={formData.date}
                        onChange={handleInputChange}
                        fullWidth
                        size="small"
                        InputLabelProps={{ shrink: true }}
                      />
                    </div>
                  </div>
                </div>

                {/* Section: Subject & Introduction */}
                <div>
                  <h3 style={sectionTitleStyle}>
                    <span style={blueDotStyle} />
                    Subject &amp; Introduction
                  </h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                    <div className="dc-form-group">
                      <TextField
                        label="Subject"
                        name="subject"
                        value={formData.subject}
                        onChange={handleInputChange}
                        fullWidth
                        size="small"
                      />
                    </div>
                    <div className="dc-form-group">
                      <TextField
                        label="Introduction"
                        name="introParagraph"
                        value={formData.introParagraph}
                        onChange={handleInputChange}
                        fullWidth
                        multiline
                        rows={3}
                        size="small"
                      />
                    </div>
                  </div>
                </div>

                {/* Section: Infrastructure Details Table */}
                <div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "10px",
                      marginBottom: "12px",
                    }}
                  >
                    <h3 style={{ ...sectionTitleStyle, margin: 0 }}>
                      <span style={blueDotStyle} />
                      Infrastructure Booking Requirements Table
                    </h3>
                    <div
                      style={{
                        display: "flex",
                        gap: "10px",
                        alignItems: "center",
                        flexShrink: 0,
                        marginLeft: "auto",
                      }}
                    >
                      <button
                        type="button"
                        onClick={resetTable}
                        className="dc-btn dc-btn-secondary"
                        title="Reset table to default rows"
                        style={{
                          height: "40px",
                          padding: "0 14px",
                          whiteSpace: "nowrap",
                          flexShrink: 0,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "6px",
                        }}
                      >
                        <RotateCcw size={18} /> Reset
                      </button>
                      <button
                        type="button"
                        onClick={addRow}
                        className="dc-btn dc-btn-primary"
                        style={{
                          height: "40px",
                          padding: "0 14px",
                          whiteSpace: "nowrap",
                          flexShrink: 0,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "6px",
                        }}
                      >
                        <Plus size={18} /> Add Row
                      </button>
                    </div>
                  </div>

                  <div className="dc-table-editor-wrapper" style={{ overflowX: "auto" }}>
                    <table
                      className="dc-editor-table infra-req-table"
                      style={{ width: "100%", tableLayout: "fixed", boxSizing: "border-box" }}
                    >
                      <colgroup>
                        <col style={{ width: "calc((100% - 46px) * 0.25)" }} />
                        <col style={{ width: "calc((100% - 46px) * 0.45)" }} />
                        <col style={{ width: "calc((100% - 46px) * 0.30)" }} />
                        <col style={{ width: "46px" }} />
                      </colgroup>
                      <thead>
                        <tr>
                          <th style={{ textAlign: "center", color: "#000000" }}>
                            Particulars
                          </th>
                          <th style={{ textAlign: "center", color: "#000000" }}>
                            Requirements
                          </th>
                          <th style={{ textAlign: "center", color: "#000000" }}>
                            Remark
                          </th>
                          <th aria-label="Delete row" style={{ textAlign: "center" }}>
                            <span
                              style={{
                                position: "absolute",
                                width: "1px",
                                height: "1px",
                                padding: 0,
                                margin: "-1px",
                                overflow: "hidden",
                                clip: "rect(0, 0, 0, 0)",
                                whiteSpace: "nowrap",
                                border: 0,
                              }}
                            >
                              Delete Row
                            </span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {formData.tableRows.map((row, index) => (
                          <tr key={index}>
                            <td style={{ verticalAlign: "middle", textAlign: "center", color: "#000000" }}>
                              <textarea
                                value={row.particulars}
                                onChange={(e) =>
                                  handleTableRowChange(
                                    index,
                                    "particulars",
                                    e.target.value
                                  )
                                }
                                rows={2}
                                placeholder="Particulars"
                                className="dc-textarea"
                                style={{
                                  width: "100%",
                                  minWidth: 0,
                                  boxSizing: "border-box",
                                  display: "block",
                                  minHeight: "56px",
                                  fontSize: "13px",
                                  fontWeight: 600,
                                  color: "#000000",
                                  textAlign: "center",
                                  lineHeight: 1.35,
                                }}
                              />
                            </td>
                            <td style={{ verticalAlign: "middle", textAlign: "center", color: "#000000" }}>
                              <textarea
                                value={row.requirements}
                                onChange={(e) =>
                                  handleTableRowChange(
                                    index,
                                    "requirements",
                                    e.target.value
                                  )
                                }
                                rows={2}
                                placeholder="Requirements"
                                className="dc-textarea"
                                style={{
                                  width: "100%",
                                  minWidth: 0,
                                  boxSizing: "border-box",
                                  display: "block",
                                  minHeight: "56px",
                                  fontSize: "13px",
                                  color: "#000000",
                                  textAlign: "center",
                                }}
                              />
                            </td>
                            <td style={{ verticalAlign: "middle", textAlign: "center", color: "#000000" }}>
                              <textarea
                                value={row.remarks}
                                onChange={(e) =>
                                  handleTableRowChange(
                                    index,
                                    "remarks",
                                    e.target.value
                                  )
                                }
                                rows={2}
                                placeholder="Remark"
                                className="dc-textarea"
                                style={{
                                  width: "100%",
                                  minWidth: 0,
                                  boxSizing: "border-box",
                                  display: "block",
                                  minHeight: "56px",
                                  fontSize: "13px",
                                  color: "#000000",
                                  textAlign: "center",
                                }}
                              />
                            </td>
                            <td
                              style={{
                                textAlign: "center",
                                verticalAlign: "middle",
                                padding: "4px",
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => removeRow(index)}
                                disabled={formData.tableRows.length <= 1}
                                className="infra-delete-row-btn"
                                title="Delete Row"
                                aria-label="Delete Row"
                              >
                                <Trash2 size={18} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Section: Note */}
                <div>
                  <h3 style={sectionTitleStyle}>
                    <span style={blueDotStyle} />
                    Note:
                  </h3>
                  <div className="dc-form-group">
                    <TextField
                      label="Note"
                      name="note"
                      value={formData.note}
                      onChange={handleInputChange}
                      fullWidth
                      multiline
                      rows={2}
                      size="small"
                    />
                  </div>
                </div>

                {/* Section: Additional Notice Details (Collapsible, collapsed by default) */}
                <div
                  style={{
                    border: "1px solid #e2e8f0",
                    borderRadius: "8px",
                    backgroundColor: "#ffffff",
                    overflow: "hidden",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setAdditionalOpen((prev) => !prev)}
                    aria-expanded={additionalOpen}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "12px 14px",
                      background: "#f8fafc",
                      border: "none",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <span
                      style={{
                        ...sectionTitleStyle,
                        margin: 0,
                      }}
                    >
                      <span style={blueDotStyle} />
                      Additional Notice Details
                    </span>
                    {additionalOpen ? (
                      <ChevronUp size={18} color="#475569" />
                    ) : (
                      <ChevronDown size={18} color="#475569" />
                    )}
                  </button>

                  {additionalOpen && (
                    <div
                      style={{
                        padding: "16px",
                        borderTop: "1px solid #e2e8f0",
                        display: "flex",
                        flexDirection: "column",
                        gap: "20px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "12px",
                          flexWrap: "wrap",
                        }}
                      >
                        <span style={{ fontSize: "12px", color: "#64748b" }}>
                          Pre-filled institutional correspondence details. Edit any field to update this notice.
                        </span>
                        <Button
                          type="button"
                          variant="outlined"
                          size="small"
                          startIcon={<RotateCcw size={13} />}
                          onClick={handleRestoreAdditionalDefaults}
                          sx={{
                            textTransform: "none",
                            borderRadius: 1.5,
                            fontSize: "12px",
                          }}
                        >
                          Restore Defaults
                        </Button>
                      </div>

                      {/* Subsection 1: Recipient Details */}
                      <div>
                        <h4
                          style={{
                            margin: "0 0 12px 0",
                            fontSize: "13px",
                            fontWeight: 700,
                            color: "#1e3a8a",
                          }}
                        >
                          Recipient Details
                        </h4>
                        <Grid container spacing={2}>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="Recipient Name / Title"
                              name="toName"
                              value={formData.toName}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="Institution Name"
                              name="toInstitution"
                              value={formData.toInstitution}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="Address Line 1"
                              name="toAddressLine1"
                              value={formData.toAddressLine1}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="Address Line 2"
                              name="toAddressLine2"
                              value={formData.toAddressLine2}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="City"
                              name="toCity"
                              value={formData.toCity}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="PIN Code"
                              name="toPin"
                              value={formData.toPin}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                        </Grid>
                      </div>

                      {/* Subsection 2: Sender Details */}
                      <div>
                        <h4
                          style={{
                            margin: "0 0 12px 0",
                            fontSize: "13px",
                            fontWeight: 700,
                            color: "#1e3a8a",
                          }}
                        >
                          Sender Details
                        </h4>
                        <Grid container spacing={2}>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="Sender Name"
                              name="senderName"
                              value={formData.senderName}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="Designation"
                              name="senderDesignation"
                              value={formData.senderDesignation}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="Institution Name"
                              name="senderInstitution"
                              value={formData.senderInstitution}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="Address Line 1"
                              name="senderAddressLine1"
                              value={formData.senderAddressLine1}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="Address Line 2"
                              name="senderAddressLine2"
                              value={formData.senderAddressLine2}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="City"
                              name="senderCity"
                              value={formData.senderCity}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="PIN Code"
                              name="senderPin"
                              value={formData.senderPin}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                        </Grid>
                      </div>

                      {/* Subsection 3: Salutation & Closing */}
                      <div>
                        <h4
                          style={{
                            margin: "0 0 12px 0",
                            fontSize: "13px",
                            fontWeight: 700,
                            color: "#1e3a8a",
                          }}
                        >
                          Salutation &amp; Closing
                        </h4>
                        <Grid container spacing={2}>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="Salutation"
                              name="salutation"
                              value={formData.salutation}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <TextField
                              label="Thank You Text"
                              name="thankingLine"
                              value={formData.thankingLine}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12}>
                            <TextField
                              label="Closing Paragraph"
                              name="closingParagraph"
                              value={formData.closingParagraph}
                              onChange={handleInputChange}
                              fullWidth
                              multiline
                              rows={3}
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={4}>
                            <TextField
                              label="Complimentary Closing"
                              name="regardsLine"
                              value={formData.regardsLine}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={4}>
                            <TextField
                              label="Signatory Name"
                              name="signatoryName"
                              value={formData.signatoryName}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12} sm={4}>
                            <TextField
                              label="Signatory Designation"
                              name="signatoryDesignation"
                              value={formData.signatoryDesignation}
                              onChange={handleInputChange}
                              fullWidth
                              size="small"
                            />
                          </Grid>
                          <Grid item xs={12}>
                            <TextField
                              label="Copy To"
                              name="copyTo"
                              value={formData.copyTo}
                              onChange={handleInputChange}
                              fullWidth
                              multiline
                              rows={2}
                              size="small"
                            />
                          </Grid>
                        </Grid>
                      </div>
                    </div>
                  )}
                </div>

                {/* Word-style Page Spacing & Signature Fit */}
                <NoticeSpacingControls
                  value={normalizeNoticeSpacing(formData.layoutSpacing)}
                  onChange={(next) =>
                    setFormData((prev) => ({ ...prev, layoutSpacing: next }))
                  }
                  note="Use Compact if the booking note spills to a second page. Closing paragraph, signatory, and Copy to always stay together."
                />

                {/* Quality / Missing Info Alerts */}
                <NoticeQualityAlerts items={qualityChecklist} />
              </form>
            </div>
          </div>
        </Grid>

        {/* Right Column: Live Official Notice Preview */}
        <Grid item xs={12} md={6.6}>
          <LiveInstitutionalPreview
            saving={saving}
            publishing={publishing}
            onSaveDraft={handleSaveDraft}
            onPublish={async () => {
              if (!noticeId) {
                toast.error("Please click Save Draft first before publishing.");
                return;
              }
              setPublishing(true);
              try {
                const csrfToken = getCookie("csrftoken");
                await api.post(
                  `/api/staff/placement-notices/${noticeId}/publish/`,
                  {
                    notice_type: "Infrastructure",
                    custom_data: { formData: JSON.parse(JSON.stringify(formData)) },
                  },
                  { headers: { "X-CSRFToken": csrfToken || "" } }
                );
                toast.success("Infrastructure notice published & synced to register!");
                setDraftsRefreshKey((k) => k + 1);
              } catch (err: unknown) {
                const apiErr = err as { response?: { data?: { error?: string; detail?: string } } };
                toast.error(apiErr?.response?.data?.error || apiErr?.response?.data?.detail || "Failed to publish infrastructure notice.");
              } finally {
                setPublishing(false);
              }
            }}
            onPrint={() => reactPrintFn()}
          >
            <NoticePreview formData={formData} ref={contentRef} />
          </LiveInstitutionalPreview>
        </Grid>
      </Grid>

      <SavedDraftsModal
        open={showDraftsModal}
        onClose={() => setShowDraftsModal(false)}
        noticeType="Infrastructure"
        onSelectDraft={(draftId) => handleLoadDraft(Number(draftId))}
        onNewNotice={handleResetForm}
      />
    </div>
  );
};

export default InfrastructureBooking;
