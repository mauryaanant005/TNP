import React, { useRef, useState, useEffect, useMemo } from "react";
import {
  Container,
  TextField,
  Button,
  Typography,
  Grid,
  Paper,
  IconButton,
  Box,
  Divider,
} from "@mui/material";
import {
  Plus,
  Trash2,
  RotateCcw,
  Building2,
  Calendar,
  Clock,
  Layers,
  FileText,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import { Chip, CircularProgress } from "@mui/material";
import { api } from "@/lib/api";
import { getCookie } from "@/utils";
import Notice, { TrainingNoticeFormData } from "./components/notice";
import LiveInstitutionalPreview, {
  A4_PRINT_PAGE_STYLE,
  NoticeQualityAlerts,
  QualityChecklistItem,
} from "@/pages/staff/components/LiveInstitutionalPreview";
import OpportunitySearchCard, {
  OpportunityItem,
} from "@/pages/staff/components/placement/OpportunitySearchCard";
import SavedDraftsModal, { DraftItem } from "@/pages/staff/components/placement/SavedDraftsModal";
import NoticeSpacingControls from "@/pages/staff/components/NoticeSpacingControls";
import {
  DEFAULT_NOTICE_SPACING,
  NoticeLayoutSpacing,
  normalizeNoticeSpacing,
} from "@/pages/staff/components/placement/placementNoticeRoles";
import { useReactToPrint } from "react-to-print";
import toast from "react-hot-toast";

const isValidIsoDate = (val?: string): boolean => {
  if (!val || !val.trim()) return true;
  const trimmed = val.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const [y, m, d] = trimmed.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

const isValidTime24 = (val?: string): boolean => {
  if (!val || !val.trim()) return true;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(val.trim());
};

const normalizeSessionDateForInput = (val?: string): string => {
  if (!val || !val.trim()) return "";
  const trimmed = val.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  // Convert legacy human-readable format like "22nd October 2026 (Thursday)" if present
  const cleaned = trimmed
    .replace(/\([^)]*\)/g, "")
    .replace(/(\d+)(st|nd|rd|th)/gi, "$1")
    .trim();
  const parsed = new Date(cleaned);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const d = String(parsed.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return "";
};

const normalizeSessionTimeForInput = (val?: string): string => {
  if (!val || !val.trim()) return "";
  const trimmed = val.trim();
  const m24 = trimmed.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  if (m24) return `${m24[1].padStart(2, "0")}:${m24[2]}`;
  const m12 = trimmed.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (m12) {
    let h = Number(m12[1]);
    const mins = m12[2];
    const ampm = m12[3].toUpperCase();
    if (ampm === "PM" && h < 12) h += 12;
    if (ampm === "AM" && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${mins}`;
  }
  return "";
};

const defaultInitialForm = (): TrainingNoticeFormData => ({
  srNo: `TCET/T&P/ TRG   107     of ${new Date().getFullYear()}`,
  date: new Date().toISOString().split("T")[0],
  to: "",
  subject: "",
  intro: "",
  eligibility_criteria: "",
  details_heading: "",
  organiser: "",
  topic: "",
  session_date: "",
  session_time: "",
  mode: "",
  reasons_to_attend: [],
  registration_callout: "",
  company_registration_link: "",
  college_registration_link: "",
  registration_note: "",
  From: "(Dr. Zahir Aalam)",
  From_designation: "Dean (TP&IL)",
});

const TrainingNotice: React.FC = () => {
  const [formData, setFormData] = useState<TrainingNoticeFormData>(defaultInitialForm());
  const [newReason, setNewReason] = useState<string>("");
  const [selectedOpportunity, setSelectedOpportunity] = useState<OpportunityItem | null>(null);
  const [draftId, setDraftId] = useState<number | null>(null);
  const [savedDrafts, setSavedDrafts] = useState<DraftItem[]>([]);
  const [draftsLoading, setDraftsLoading] = useState<boolean>(false);
  const [fieldErrors, setFieldErrors] = useState<{ session_date?: string; session_time?: string }>({});
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [draftsOpen, setDraftsOpen] = useState<boolean>(false);
  const [layoutSpacing, setLayoutSpacing] = useState<NoticeLayoutSpacing>({
    ...DEFAULT_NOTICE_SPACING,
  });

  // Printing ref
  const contentRef = useRef<HTMLDivElement>(null);
  const reactPrintFn = useReactToPrint({
    contentRef,
    pageStyle: A4_PRINT_PAGE_STYLE,
  });

  const fetchTrainingDrafts = async () => {
    setDraftsLoading(true);
    try {
      const res = await api.get("/api/staff/placement-notices/drafts/", {
        params: { type: "Training" },
      });
      setSavedDrafts(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error("Error fetching training drafts:", err);
      setSavedDrafts([]);
    } finally {
      setDraftsLoading(false);
    }
  };

  // Initial next serial number & saved drafts on mount
  useEffect(() => {
    api
      .get("/api/training_officer/notice/next-serial-number/")
      .then((res) => {
        if (res.data?.sr_no) {
          setFormData((prev) => ({
            ...prev,
            srNo: res.data.sr_no,
          }));
        }
      })
      .catch(() => {
        // Fallback to staff serial endpoint
        api
          .get("/api/staff/placement-notices/next-serial-number/?type=Training")
          .then((res) => {
            if (res.data?.sr_no) {
              setFormData((prev) => ({
                ...prev,
                srNo: res.data.sr_no,
              }));
            }
          })
          .catch(() => {});
      });

    fetchTrainingDrafts();
  }, []);

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    setIsDirty(true);
    setIsSaved(false);
    const { name, value } = e.target;
    if (name === "session_date") {
      setFieldErrors((prev) => ({
        ...prev,
        session_date: isValidIsoDate(value)
          ? undefined
          : "Session Date must be a valid date (YYYY-MM-DD).",
      }));
    }
    if (name === "session_time") {
      setFieldErrors((prev) => ({
        ...prev,
        session_time: isValidTime24(value)
          ? undefined
          : "Session Time must be a valid time (HH:MM).",
      }));
    }
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleAddReason = () => {
    const trimmed = newReason.trim();
    if (!trimmed) return;
    setIsDirty(true);
    setIsSaved(false);
    const current = Array.isArray(formData.reasons_to_attend)
      ? formData.reasons_to_attend
      : [];
    setFormData((prev) => ({
      ...prev,
      reasons_to_attend: [...current, trimmed],
    }));
    setNewReason("");
  };

  const handleRemoveReason = (index: number) => {
    setIsDirty(true);
    setIsSaved(false);
    const current = Array.isArray(formData.reasons_to_attend)
      ? formData.reasons_to_attend
      : [];
    setFormData((prev) => ({
      ...prev,
      reasons_to_attend: current.filter((_, i) => i !== index),
    }));
  };

  const handleReasonChange = (index: number, val: string) => {
    setIsDirty(true);
    setIsSaved(false);
    const current = Array.isArray(formData.reasons_to_attend)
      ? [...formData.reasons_to_attend]
      : [];
    current[index] = val;
    setFormData((prev) => ({
      ...prev,
      reasons_to_attend: current,
    }));
  };

  // Opportunity selection and autofill
  const handleSelectOpportunity = async (opp: OpportunityItem) => {
    setSelectedOpportunity(opp);
    setIsDirty(true);
    setIsSaved(false);
    try {
      const res = await api.get(
        `/api/staff/placement/opportunities/${opp.id}/autofill/?notice_type=Training`
      );
      const auto = res.data;
      const compName = auto.company_name || opp.company_name || "TCS iON";
      const rawTopic = opp.designation || auto.topic || "Can AI Agents Be Created Without Coding?";
      const topic = rawTopic.replace(/^[•\-\s*]+/, "").trim();

      setFormData((prev) => ({
        ...prev,
        srNo: auto.sr_no || prev.srNo,
        date: auto.date || prev.date,
        to: auto.to || prev.to,
        subject: `Registrations for Free ${compName} Jobinar`,
        intro: "",
        eligibility_criteria:
          auto.eligibility_criteria ||
          opp.eligibility_criteria ||
          "B.E / B.Tech (All Branch) / MCA / BCA",
        details_heading: "The details of the Jobinar are as follows:",
        organiser: compName,
        topic: topic,
        session_date: normalizeSessionDateForInput(auto.session_date) || "2026-10-22",
        session_time: normalizeSessionTimeForInput(auto.session_time) || "17:00",
        mode: auto.mode || "Online",
        reasons_to_attend:
          auto.reasons_to_attend && auto.reasons_to_attend.length > 0
            ? auto.reasons_to_attend
            : prev.reasons_to_attend,
        registration_callout:
          auto.registration_callout ||
          "All eligible and interested students are required to register online",
        company_registration_link:
          auto.company_registration_link ||
          opp.company_website ||
          "https://iur.ls/TCSiONJobinars",
        college_registration_link:
          auto.college_registration_link || "https://forms.gle/rA9RSZ4Ju2oUMETbA",
        registration_note:
          auto.registration_note ||
          "(It is mandatory to register on both the links - company link and the college link.)",
        From: auto.from_field || "(Dr. Zahir Aalam)",
        From_designation: auto.from_designation || "Dean (TP&IL)",
      }));
      toast.success(`Autofilled Training Notice from ${compName}`);
    } catch {
      toast.error("Failed to load opportunity autofill data.");
    }
  };

  const handleResetForm = () => {
    if (
      window.confirm(
        "Are you sure you want to reset the training notice form? All unsaved inputs will be cleared."
      )
    ) {
      setFormData(defaultInitialForm());
      setLayoutSpacing({ ...DEFAULT_NOTICE_SPACING });
      setSelectedOpportunity(null);
      setDraftId(null);
      setFieldErrors({});
      setIsDirty(false);
      setIsSaved(false);
      toast.success("Form reset to default.");
    }
  };

  const handleLoadDraft = async (selectedId: number) => {
    try {
      const res = await api.get(`/api/staff/placement-notices/drafts/${selectedId}/`, {
        params: { type: "Training" },
      });
      const d = res.data;
      const custom = d.custom_data || {};
      const loadedReasons = Array.isArray(d.reasons_to_attend)
        ? d.reasons_to_attend
        : Array.isArray(custom.reasons_to_attend)
          ? custom.reasons_to_attend
          : [];
      setDraftId(d.id || selectedId);
      setFieldErrors({});
      setIsSaved(true);
      setIsDirty(false);
      setLayoutSpacing(normalizeNoticeSpacing(custom.layout_spacing));
      setFormData((prev) => ({
        ...prev,
        srNo: d.sr_no || prev.srNo,
        date: d.date || new Date().toISOString().split("T")[0],
        to: d.to || "",
        subject: d.subject || "",
        intro: d.intro || "",
        eligibility_criteria: d.eligibility_criteria || "",
        details_heading: d.details_heading || custom.details_heading || "",
        organiser: d.organiser || custom.organiser || "",
        topic: d.topic || custom.topic || "",
        session_date: normalizeSessionDateForInput(d.session_date || custom.session_date || ""),
        session_time: normalizeSessionTimeForInput(d.session_time || custom.session_time || ""),
        mode: d.mode || custom.mode || "",
        reasons_to_attend: loadedReasons,
        registration_callout: d.registration_callout || custom.registration_callout || "",
        company_registration_link: d.company_registration_link || "",
        college_registration_link: d.college_registration_link || custom.college_registration_link || "",
        registration_note: d.registration_note || custom.registration_note || "",
        From: d.from_field || "(Dr. Zahir Aalam)",
        From_designation: d.from_designation || "Dean (TP&IL)",
      }));
      toast.success(`Loaded saved training draft #${d.id || selectedId}.`);
    } catch (err) {
      console.error("Error loading training draft:", err);
      toast.error("Failed to load saved draft.");
    }
  };

  const handleDeleteDraftItem = async (e: React.MouseEvent, id: number | string) => {
    e.stopPropagation();
    if (!window.confirm("Are you sure you want to delete this training notice draft?")) return;
    try {
      const csrfToken = getCookie("csrftoken");
      await api.delete(`/api/staff/placement-notices/drafts/${id}/?type=Training`, {
        headers: { "X-CSRFToken": csrfToken || "" },
      });
      setSavedDrafts((prev) => prev.filter((item) => item.id !== Number(id)));
      if (draftId === Number(id)) {
        setDraftId(null);
        setIsSaved(false);
      }
      toast.success("Training draft deleted successfully.");
    } catch (err: unknown) {
      const dataErr = (err as { response?: { data?: { error?: string; detail?: string } } })?.response?.data;
      toast.error(
        dataErr?.error ||
          dataErr?.detail ||
          "Failed to delete draft."
      );
    }
  };

  const handleSaveDraft = async () => {
    if (saving) return;

    const errors: { session_date?: string; session_time?: string } = {};
    if (formData.session_date?.trim() && !isValidIsoDate(formData.session_date)) {
      errors.session_date = "Session Date must be a valid date (YYYY-MM-DD, no alphabetic characters).";
    }
    if (formData.session_time?.trim() && !isValidTime24(formData.session_time)) {
      errors.session_time = "Session Time must be a valid 24-hour time (HH:MM, no alphabetic characters).";
    }
    setFieldErrors(errors);
    if (errors.session_date || errors.session_time) {
      toast.error(errors.session_date || errors.session_time || "Invalid Session Date or Time.");
      return;
    }

    setSaving(true);
    try {
      const csrfToken = getCookie("csrftoken");
      const payload = {
        ...(draftId ? { id: draftId } : {}),
        notice_type: "Training",
        sr_no: formData.srNo,
        date: formData.date,
        to: formData.to,
        subject: formData.subject,
        intro: formData.intro,
        eligibility_criteria: formData.eligibility_criteria,
        details_heading: formData.details_heading,
        organiser: formData.organiser,
        topic: formData.topic,
        session_date: formData.session_date,
        session_time: formData.session_time,
        mode: formData.mode,
        reasons_to_attend: formData.reasons_to_attend,
        company_registration_link: formData.company_registration_link,
        college_registration_link: formData.college_registration_link,
        registration_callout: formData.registration_callout,
        registration_note: formData.registration_note,
        from_field: formData.From,
        from_designation: formData.From_designation,
        custom_data: {
          layout_spacing: layoutSpacing,
        },
      };

      const res = await api.post("/api/staff/placement-notices/drafts/", payload, {
        headers: { "X-CSRFToken": csrfToken || "" },
      });
      if (res.data?.notice?.id) {
        setDraftId(res.data.notice.id);
      }
      setIsSaved(true);
      setIsDirty(false);
      toast.success(
        draftId
          ? "Training notice draft updated successfully!"
          : "Training notice draft saved successfully!"
      );
      await fetchTrainingDrafts();
    } catch (err: unknown) {
      console.error("Error saving training draft:", err);
      const dataErr = (err as {
        response?: {
          data?: {
            session_date?: string | string[];
            session_time?: string | string[];
            error?: string;
            detail?: string;
          };
        };
      })?.response?.data;
      const dateErr = Array.isArray(dataErr?.session_date) ? dataErr.session_date[0] : dataErr?.session_date;
      const timeErr = Array.isArray(dataErr?.session_time) ? dataErr.session_time[0] : dataErr?.session_time;
      if (dateErr || timeErr) {
        setFieldErrors({ session_date: dateErr, session_time: timeErr });
      }
      toast.error(
        dateErr ||
          timeErr ||
          dataErr?.error ||
          dataErr?.detail ||
          "Failed to save training notice draft."
      );
    } finally {
      setSaving(false);
    }
  };

  const reasons = Array.isArray(formData.reasons_to_attend)
    ? formData.reasons_to_attend
    : [];

  // Missing Information Quality Indicators (matches Placement)
  const qualityChecklist = useMemo<QualityChecklistItem[]>(() => {
    const items: QualityChecklistItem[] = [];
    if (!formData.subject?.trim()) items.push({ label: "Notice Subject is missing", critical: true });
    if (!formData.to?.trim()) items.push({ label: "Recipient (To) is missing", critical: true });
    if (!formData.date?.trim()) items.push({ label: "Notice Date is missing", critical: true });
    if (!formData.topic?.trim()) items.push({ label: "Topic / Program Title is missing", critical: true });
    if (!formData.eligibility_criteria?.trim()) items.push({ label: "Eligibility criteria is missing", critical: false });
    if (!formData.session_date?.trim() && !formData.session_time?.trim()) {
      items.push({ label: "Session date & time not specified", critical: false });
    }
    if (!formData.company_registration_link?.trim() && !formData.college_registration_link?.trim()) {
      items.push({ label: "Registration link is empty", critical: false });
    }
    return items;
  }, [formData]);

  return (
    <Container maxWidth="xl" sx={{ py: 2, px: { xs: 1, md: 3 } }}>
      {/* ── Opportunity Search & Master Data Autofill Card ── */}
      <Box sx={{ mb: 3 }}>
        <OpportunitySearchCard
          onSelectOpportunity={handleSelectOpportunity}
          selectedOpportunity={selectedOpportunity}
          onClearSelection={() => setSelectedOpportunity(null)}
          noticeType="Training"
          noticeStatus={isSaved ? "DRAFT" : "NEW"}
          isDirty={isDirty}
          onOpenDrafts={() => setDraftsOpen(true)}
          title="Search Training Opportunity / Company Master Data"
          searchPlaceholder="Search company, training partner, topic (e.g. TCS iON, AWS, AI Agents, 2026)..."
        />
      </Box>

      {/* ── Dedicated Saved Drafts Section ── */}
      <Paper
        elevation={0}
        sx={{
          p: 2.5,
          mb: 3,
          borderRadius: 3,
          border: "1px solid #e2e8f0",
          bgcolor: "#ffffff",
          boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
        }}
      >
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1.5, flexWrap: "wrap", gap: 1 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <FileText size={18} color="#2563eb" />
            <Typography variant="subtitle1" sx={{ fontWeight: 700, color: "#0f172a" }}>
              Saved Drafts ({savedDrafts.length})
            </Typography>
          </Box>
          <Button
            size="small"
            variant="outlined"
            startIcon={<RefreshCw size={14} />}
            onClick={fetchTrainingDrafts}
            disabled={draftsLoading}
            sx={{ textTransform: "none", borderRadius: 2 }}
          >
            Refresh Drafts
          </Button>
        </Box>

        {draftsLoading ? (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, py: 2 }}>
            <CircularProgress size={18} />
            <Typography variant="body2" sx={{ color: "#64748b" }}>
              Loading saved training drafts...
            </Typography>
          </Box>
        ) : savedDrafts.length === 0 ? (
          <Typography variant="body2" sx={{ color: "#64748b", py: 1 }}>
            No saved training notice drafts yet. Click Save Draft on the preview panel to save your progress.
          </Typography>
        ) : (
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(auto-fill, minmax(300px, 1fr))" }, gap: 1.5 }}>
            {savedDrafts.map((d) => {
              const isActive = draftId === Number(d.id);
              return (
                <Paper
                  key={d.id}
                  elevation={0}
                  onClick={() => handleLoadDraft(Number(d.id))}
                  sx={{
                    p: 1.75,
                    borderRadius: 2,
                    border: isActive ? "1.5px solid #2563eb" : "1px solid #e2e8f0",
                    bgcolor: isActive ? "#eff6ff" : "#f8fafc",
                    cursor: "pointer",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 1,
                    "&:hover": { borderColor: "#3b82f6", bgcolor: "#f1f5f9" },
                  }}
                >
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mb: 0.5, flexWrap: "wrap" }}>
                      <Chip
                        label={d.sr_no || `Draft #${d.id}`}
                        size="small"
                        sx={{ height: 20, fontSize: "11px", fontWeight: 600, bgcolor: "#dbeafe", color: "#1d4ed8" }}
                      />
                      {isActive && (
                        <Chip
                          label="Editing"
                          size="small"
                          color="primary"
                          sx={{ height: 20, fontSize: "11px", fontWeight: 600 }}
                        />
                      )}
                    </Box>
                    <Typography variant="body2" noWrap sx={{ fontWeight: 700, color: "#0f172a" }}>
                      {d.subject || "Untitled Training Notice"}
                    </Typography>
                    <Typography variant="caption" sx={{ color: "#64748b" }}>
                      Date: {d.date || "N/A"}
                    </Typography>
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                    <IconButton
                      size="small"
                      color="error"
                      onClick={(e) => handleDeleteDraftItem(e, d.id)}
                      title="Delete draft"
                    >
                      <Trash2 size={15} />
                    </IconButton>
                    <ArrowRight size={16} color="#2563eb" />
                  </Box>
                </Paper>
              );
            })}
          </Box>
        )}
      </Paper>

      {/* ── Form Editor (45%) & Live Preview (55%) ── */}
      <Grid container spacing={2}>
        {/* Left Column: Form Editor */}
        <Grid item xs={12} md={5.4}>
          <Paper
            elevation={0}
            sx={{
              p: 3,
              borderRadius: 3,
              border: "1px solid #e2e8f0",
              bgcolor: "#ffffff",
              boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
            }}
          >
            {/* Section 1: Notice Metadata */}
            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: "#1e293b", mb: 2, display: "flex", alignItems: "center", gap: 1 }}>
              <Layers size={18} color="#2563eb" /> 1. Notice Identification &amp; Audience
            </Typography>

            <Grid container spacing={2} sx={{ mb: 3 }}>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Serial Number (Sr. No)"
                  name="srNo"
                  value={formData.srNo || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="TCET/T&P/ TRG   107     of 2026"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Notice Date"
                  name="date"
                  type="date"
                  value={formData.date || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  InputLabelProps={{ shrink: true }}
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="To (Target Students / Batches)"
                  name="to"
                  value={formData.to || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="All Concerned students of the 2027 / 2028 / 2029 batch"
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="Subject Line"
                  name="subject"
                  value={formData.subject || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="Registrations for Free TCS iON Jobinar"
                />
              </Grid>
            </Grid>

            <Divider sx={{ my: 2.5 }} />

            {/* Section 2: Eligibility Criteria */}
            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: "#1e293b", mb: 2, display: "flex", alignItems: "center", gap: 1 }}>
              <Building2 size={18} color="#2563eb" /> 2. Eligibility Criteria
            </Typography>

            <Grid container spacing={2} sx={{ mb: 3 }}>
              <Grid item xs={12}>
                <TextField
                  label="Eligibility Criteria"
                  name="eligibility_criteria"
                  value={formData.eligibility_criteria || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="B.E / B.Tech (All Branch) / MCA / BCA"
                />
              </Grid>
            </Grid>

            <Divider sx={{ my: 2.5 }} />

            {/* Section 3: Jobinar / Training Details */}
            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: "#1e293b", mb: 2, display: "flex", alignItems: "center", gap: 1 }}>
              <Calendar size={18} color="#2563eb" /> 3. Jobinar / Training Session Details
            </Typography>

            <Grid container spacing={2} sx={{ mb: 3 }}>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Organiser"
                  name="organiser"
                  value={formData.organiser || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="TCS iON"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Topic / Program Title"
                  name="topic"
                  value={formData.topic || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="Can AI Agents Be Created Without Coding?"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Session Date"
                  name="session_date"
                  type="date"
                  value={formData.session_date || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  InputLabelProps={{ shrink: true }}
                  error={Boolean(fieldErrors.session_date)}
                  helperText={fieldErrors.session_date || "Select valid date (YYYY-MM-DD)"}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Session Time"
                  name="session_time"
                  type="time"
                  value={formData.session_time || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  InputLabelProps={{ shrink: true }}
                  error={Boolean(fieldErrors.session_time)}
                  helperText={fieldErrors.session_time || "Select valid time (HH:MM)"}
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="Mode (Online / Offline / Venue)"
                  name="mode"
                  value={formData.mode || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="Online"
                />
              </Grid>
            </Grid>

            <Divider sx={{ my: 2.5 }} />

            {/* Section 4: Reasons to Attend / Key Highlights */}
            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: "#1e293b", mb: 1.5, display: "flex", alignItems: "center", gap: 1 }}>
              <Clock size={18} color="#2563eb" /> 4. Reasons to Attend / Key Highlights
            </Typography>

            <Box sx={{ mb: 2 }}>
              {reasons.map((reason, idx) => (
                <Box
                  key={idx}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    mb: 1,
                  }}
                >
                  <TextField
                    size="small"
                    fullWidth
                    value={reason}
                    onChange={(e) => handleReasonChange(idx, e.target.value)}
                  />
                  <IconButton
                    size="small"
                    color="error"
                    onClick={() => handleRemoveReason(idx)}
                    aria-label="Remove reason"
                  >
                    <Trash2 size={16} />
                  </IconButton>
                </Box>
              ))}

              <Box sx={{ display: "flex", gap: 1, mt: 1.5 }}>
                <TextField
                  size="small"
                  fullWidth
                  placeholder="e.g. Discover: Understand how apps, automation, and AI agents bring ideas to life."
                  value={newReason}
                  onChange={(e) => setNewReason(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddReason();
                    }
                  }}
                />
                <Button
                  variant="outlined"
                  startIcon={<Plus size={16} />}
                  onClick={handleAddReason}
                  sx={{ textTransform: "none", whiteSpace: "nowrap" }}
                >
                  Add
                </Button>
              </Box>
            </Box>

            <Divider sx={{ my: 2.5 }} />

            {/* Section 5: Online Registration Links */}
            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: "#1e293b", mb: 2 }}>
              5. Online Registration Links &amp; Callout
            </Typography>

            <Grid container spacing={2} sx={{ mb: 3 }}>
              <Grid item xs={12}>
                <TextField
                  label="Registration Callout Text"
                  name="registration_callout"
                  value={formData.registration_callout || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="All eligible and interested students are required to register online"
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="Company Registration Link"
                  name="company_registration_link"
                  value={formData.company_registration_link || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="https://iur.ls/TCSiONJobinars"
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="Registration Mandatory Note"
                  name="registration_note"
                  value={formData.registration_note || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="(It is mandatory to register on the company link.)"
                />
              </Grid>
            </Grid>

            <Divider sx={{ my: 2.5 }} />

            {/* Section 6: Issuing Authority */}
            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: "#1e293b", mb: 2 }}>
              6. Issuing Authority / Signatory
            </Typography>

            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Signatory Name"
                  name="From"
                  value={formData.From || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="(Dr. Zahir Aalam)"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Designation"
                  name="From_designation"
                  value={formData.From_designation || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="Dean (TP&IL)"
                />
              </Grid>
            </Grid>

            {/* Word-style Page Spacing & Signature Fit */}
            <Box sx={{ mt: 3 }}>
              <NoticeSpacingControls
                value={layoutSpacing}
                onChange={(next) => {
                  setIsDirty(true);
                  setLayoutSpacing(next);
                }}
                note="Use Compact if the notice slightly spills to a second page. Signature (Sd/-) and Copy to always stay together."
              />
            </Box>

            {/* Quality / Missing Info Alerts */}
            <Box sx={{ mt: 2 }}>
              <NoticeQualityAlerts items={qualityChecklist} />
            </Box>

            {/* Form Footer Action Buttons */}
            <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center", pt: 2.5, borderTop: "1px solid #f1f5f9" }}>
              <Button
                variant="text"
                startIcon={<RotateCcw size={16} />}
                onClick={handleResetForm}
                sx={{ textTransform: "none", color: "#64748b", ml: "auto" }}
              >
                Reset Form
              </Button>
            </Box>
          </Paper>
        </Grid>

        {/* Right Column: Live Official Notice Preview */}
        <Grid item xs={12} md={6.6}>
          <LiveInstitutionalPreview
            saving={saving}
            onSaveDraft={handleSaveDraft}
            onPublish={async () => {
              if (!draftId) {
                toast.error("Please click Save Draft first before publishing.");
                return;
              }
              try {
                const csrfToken = getCookie("csrftoken");
                await api.post(
                  `/api/staff/placement-notices/${draftId}/publish/`,
                  { notice_type: "Training" },
                  { headers: { "X-CSRFToken": csrfToken || "" } }
                );
                toast.success("Training notice published & synced to register!");
              } catch (err: unknown) {
                const msg = (err as { response?: { data?: { error?: string; detail?: string } } })?.response?.data;
                toast.error(msg?.error || msg?.detail || "Failed to publish training notice.");
              }
            }}
            onPrint={() => reactPrintFn()}
          >
            {/* Notice Component Render */}
            <Notice formData={{ ...formData, layoutSpacing }} ref={contentRef} />
          </LiveInstitutionalPreview>
        </Grid>
      </Grid>

      <SavedDraftsModal
        open={draftsOpen}
        onClose={() => setDraftsOpen(false)}
        onSelectDraft={handleLoadDraft}
        externalDrafts={savedDrafts}
        externalLoading={draftsLoading}
        onDeleteExternalDraft={handleDeleteDraftItem}
        onNewNotice={() => {
          setFormData(defaultInitialForm());
          setSelectedOpportunity(null);
          setDraftId(null);
          setFieldErrors({});
          setIsDirty(false);
          setIsSaved(false);
        }}
        noticeType="Training"
      />
    </Container>
  );
};

export default TrainingNotice;
