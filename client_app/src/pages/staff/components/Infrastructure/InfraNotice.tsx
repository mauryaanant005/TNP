import React, { useState, useRef, useEffect, useMemo } from "react";
import { useReactToPrint } from "react-to-print";
import { Plus, Trash2, RotateCcw, FolderOpen } from "lucide-react";
import { Button, Grid, TextField } from "@mui/material";
import toast from "react-hot-toast";
import "@/pages/DutyChart.css";
import NoticePreview from "./NoticePreview";
import SavedDraftsModal from "../placement/SavedDraftsModal";
import LiveInstitutionalPreview, {
  A4_PRINT_PAGE_STYLE,
  NoticeQualityAlerts,
  QualityChecklistItem,
} from "../LiveInstitutionalPreview";
import { api } from "@/lib/api";
import { getCookie } from "@/utils";

export interface InfraTableRow {
  particulars: string;
  requirements: string;
  remarks: string;
}

export interface InfraFormData {
  refNo: string;
  date: string;
  toName: string;
  toDesignation: string;
  toInstitution: string;
  toCity: string;
  toPin: string;
  senderName: string;
  senderDesignation: string;
  senderInstitution: string;
  senderCity: string;
  senderPin: string;
  subject: string;
  salutation: string;
  introParagraph: string;
  note: string;
  closingParagraph: string;
  thankingLine: string;
  regardsLine: string;
  signatoryName: string;
  signatoryDesignation: string;
  copyTo: string;
  tableRows: InfraTableRow[];
}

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

const defaultTableRows: InfraTableRow[] = [
  { particulars: "Infrastructure", requirements: "", remarks: "" },
  { particulars: "Human Resource", requirements: "", remarks: "" },
  { particulars: "ICT", requirements: "", remarks: "" },
  { particulars: "Maintenance", requirements: "", remarks: "" },
];

const getInitialFormData = (): InfraFormData => ({
  refNo: `TCET/ T&P/IB/        /${new Date().getFullYear()}.`,
  date: new Date().toISOString().split("T")[0],
  toName: "The Principal",
  toDesignation: "",
  toInstitution: "TCET",
  toCity: "Kandivali East",
  toPin: "Mumbai – 400101",
  senderName: "Dr. Zahir Aalam",
  senderDesignation: "Dean (TP&IL)",
  senderInstitution: "TCET",
  senderCity: "Kandivali East",
  senderPin: "Mumbai – 400101",
  subject: "",
  salutation: "Respected Sir,",
  introParagraph: "",
  note: "",
  closingParagraph:
    "Please advise to the respective department about the necessary arrangements mentioned above for the smooth conduction of the Program.",
  thankingLine: "Thanking you.",
  regardsLine: "Yours Sincerely,",
  signatoryName: "Dr. Zahir Aalam",
  signatoryDesignation: "Dean (TP&IL)",
  copyTo:
    "Principal / Vice-Principal / All Deans / HODs / Section in charges / Librarian / Mr. Binay Vyas",
  tableRows: defaultTableRows.map((r) => ({ ...r })),
});

const InfrastructureBooking = () => {
  const contentRef = useRef<HTMLDivElement>(null);
  const reactPrintFn = useReactToPrint({
    contentRef,
    pageStyle: A4_PRINT_PAGE_STYLE,
  });

  // User-input fields are blank by default; official institutional content is automatically populated
  const [formData, setFormData] = useState<InfraFormData>(getInitialFormData);
  const [saving, setSaving] = useState(false);
  const [showDraftsModal, setShowDraftsModal] = useState(false);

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
    setFormData(getInitialFormData());
    toast.success("Infrastructure form reset to clean state");
  };

  const handleSaveDraft = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const csrfToken = getCookie("csrftoken");
      const payload = {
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

      await api.post("/api/staff/placement-notices/drafts/", payload, {
        headers: { "X-CSRFToken": csrfToken || "" },
      });
      toast.success("Infrastructure draft saved successfully!");
    } catch (err: any) {
      console.error("Error saving draft:", err);
      toast.error(
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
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
        setFormData(storedForm);
      } else {
        setFormData((prev) => ({
          ...prev,
          refNo: d.sr_no || prev.refNo,
          date: d.date || prev.date,
          subject: d.subject || "",
          toName: d.to || prev.toName,
          introParagraph: d.intro || "",
          note: d.note || "",
          signatoryName: d.from_field || prev.signatoryName,
          signatoryDesignation: d.from_designation || prev.signatoryDesignation,
        }));
      }
      setShowDraftsModal(false);
      toast.success(`Loaded draft: ${d.subject || "Infrastructure Notice"}`);
    } catch (err: any) {
      console.error("Error loading draft:", err);
      toast.error(
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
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
      tableRows: defaultTableRows.map((r) => ({ ...r })),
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
          onClick={handleResetForm}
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
                      marginBottom: "12px",
                    }}
                  >
                    <h3 style={sectionTitleStyle}>
                      <span style={blueDotStyle} />
                      Infrastructure Booking Requirements Table
                    </h3>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <button
                        type="button"
                        onClick={resetTable}
                        className="dc-btn dc-btn-secondary dc-btn-sm"
                        title="Reset table to default rows"
                      >
                        <RotateCcw size={13} /> Reset
                      </button>
                      <button
                        type="button"
                        onClick={addRow}
                        className="dc-btn dc-btn-primary dc-btn-sm"
                      >
                        <Plus size={14} /> Add Row
                      </button>
                    </div>
                  </div>

                  <div className="dc-table-editor-wrapper">
                    <table className="dc-editor-table" style={{ width: "100%", tableLayout: "fixed" }}>
                      <colgroup>
                        <col style={{ width: "22%" }} />
                        <col style={{ width: "46%" }} />
                        <col style={{ width: "26%" }} />
                        <col style={{ width: "6%" }} />
                      </colgroup>
                      <thead>
                        <tr>
                          <th style={{ width: "22%", textAlign: "center", color: "#000000" }}>
                            Particulars
                          </th>
                          <th style={{ width: "46%", textAlign: "center", color: "#000000" }}>
                            Requirements
                          </th>
                          <th style={{ width: "26%", textAlign: "center", color: "#000000" }}>
                            Remark
                          </th>
                          <th style={{ width: "6%", textAlign: "center", color: "#000000" }}>
                            Actions
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {formData.tableRows.map((row, index) => (
                          <tr key={index}>
                            <td style={{ verticalAlign: "middle", textAlign: "center", color: "#000000" }}>
                              <input
                                type="text"
                                value={row.particulars}
                                onChange={(e) =>
                                  handleTableRowChange(
                                    index,
                                    "particulars",
                                    e.target.value
                                  )
                                }
                                placeholder="Particulars"
                                className="dc-editor-input"
                                style={{
                                  width: "100%",
                                  boxSizing: "border-box",
                                  fontWeight: 600,
                                  color: "#000000",
                                  textAlign: "center",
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
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => removeRow(index)}
                                disabled={formData.tableRows.length <= 1}
                                className="dc-btn dc-btn-danger dc-btn-sm"
                                style={{ padding: "4px 8px" }}
                                title="Remove Row"
                              >
                                <Trash2 size={13} />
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
            onSaveDraft={handleSaveDraft}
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
