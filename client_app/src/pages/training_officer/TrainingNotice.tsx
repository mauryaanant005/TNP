/* eslint-disable @typescript-eslint/no-explicit-any */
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
} from "lucide-react";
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
import SavedDraftsModal from "@/pages/staff/components/placement/SavedDraftsModal";
import { useReactToPrint } from "react-to-print";
import toast from "react-hot-toast";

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
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [draftsOpen, setDraftsOpen] = useState<boolean>(false);

  // Printing ref
  const contentRef = useRef<HTMLDivElement>(null);
  const reactPrintFn = useReactToPrint({
    contentRef,
    pageStyle: A4_PRINT_PAGE_STYLE,
  });

  // Initial next serial number on mount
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
  }, []);

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    setIsDirty(true);
    setIsSaved(false);
    const { name, value } = e.target;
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
        session_date: auto.session_date || "22nd October 2026 (Thursday)",
        session_time: auto.session_time || "5:00 PM to 6:00 PM IST",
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
      setSelectedOpportunity(null);
      setIsDirty(false);
      setIsSaved(false);
      toast.success("Form reset to default.");
    }
  };

  const handleLoadDraft = async (draftId: number) => {
    try {
      const res = await api.get(`/api/staff/placement-notices/drafts/${draftId}/`, {
        params: { type: "Training" },
      });
      const d = res.data;
      setIsSaved(true);
      setIsDirty(false);
      setFormData((prev) => ({
        ...prev,
        srNo: d.sr_no || prev.srNo,
        date: d.date || new Date().toISOString().split("T")[0],
        to: d.to || "",
        subject: d.subject || "",
        intro: d.intro || "",
        eligibility_criteria: d.eligibility_criteria || "",
        organiser: d.organiser || "",
        topic: d.topic || "",
        session_date: d.session_date || "",
        session_time: d.session_time || "",
        mode: d.mode || "",
        reasons_to_attend: Array.isArray(d.reasons_to_attend) ? d.reasons_to_attend : [],
        registration_callout: d.registration_callout || "",
        company_registration_link: d.company_registration_link || "",
        college_registration_link: d.college_registration_link || "",
        registration_note: d.registration_note || "",
        From: d.from_field || "(Dr. Zahir Aalam)",
        From_designation: d.from_designation || "Dean (TP&IL)",
      }));
      toast.success("Loaded saved training draft.");
    } catch (err) {
      console.error("Error loading training draft:", err);
      toast.error("Failed to load saved draft.");
    }
  };

  const handleSaveDraft = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const csrfToken = getCookie("csrftoken");
      const payload = {
        notice_type: "Training",
        sr_no: formData.srNo,
        date: formData.date,
        to: formData.to,
        subject: formData.subject,
        intro: formData.intro,
        eligibility_criteria: formData.eligibility_criteria,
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
      };

      await api.post("/api/staff/placement-notices/drafts/", payload, {
        headers: { "X-CSRFToken": csrfToken || "" },
      });
      setIsSaved(true);
      setIsDirty(false);
      toast.success("Training notice draft saved successfully!");
    } catch (err: any) {
      console.error("Error saving training draft:", err);
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.detail ||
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
                  value={formData.session_date || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="22nd October 2026 (Thursday)"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Session Time"
                  name="session_time"
                  value={formData.session_time || ""}
                  onChange={handleInputChange}
                  fullWidth
                  size="small"
                  placeholder="5:00 PM to 6:00 PM IST"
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

            {/* Quality / Missing Info Alerts */}
            <Box sx={{ mt: 3 }}>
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
            onPrint={() => reactPrintFn()}
          >
            {/* Notice Component Render */}
            <Notice formData={formData} ref={contentRef} />
          </LiveInstitutionalPreview>
        </Grid>
      </Grid>

      <SavedDraftsModal
        open={draftsOpen}
        onClose={() => setDraftsOpen(false)}
        onSelectDraft={handleLoadDraft}
        onNewNotice={() => {
          setFormData(defaultInitialForm());
          setSelectedOpportunity(null);
          setIsDirty(false);
          setIsSaved(false);
        }}
        noticeType="Training"
      />
    </Container>
  );
};

export default TrainingNotice;
