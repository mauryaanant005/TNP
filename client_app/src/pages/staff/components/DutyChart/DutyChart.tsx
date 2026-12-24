/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useState, useEffect, useRef, useMemo } from "react";
import { useReactToPrint } from "react-to-print";
import {
  Plus,
  Trash2,
  Save,
  RotateCcw,
  FolderOpen,
  FileText,
  RefreshCw,
  ArrowRight,
} from "lucide-react";
import { Box, Button, Chip, CircularProgress, Grid, IconButton, Paper, TextField, Typography } from "@mui/material";
import toast from "react-hot-toast";
import { apiFetch } from "@/lib/api";
import { getCookie } from "@/utils";
import SavedDraftsModal from "../placement/SavedDraftsModal";
import NoticeSpacingControls from "../NoticeSpacingControls";
import { normalizeNoticeSpacing } from "../placement/placementNoticeRoles";
import LiveInstitutionalPreview, {
  A4_PRINT_PAGE_STYLE,
  NoticeQualityAlerts,
  QualityChecklistItem,
} from "../LiveInstitutionalPreview";
import {
  DutyChartPreview,
  DutyChartFormData,
  DutyChartTableRow,
  FacultyAssignment,
  ResponsibilityGroup,
  PRINCIPAL_NAME,
  PRINCIPAL_DESIGNATION,
  PERMANENT_COPY_TO,
  formatInstitutionalDate,
  createBlankFaculty,
  createBlankResponsibilityGroup,
  groupDutyRows,
  flattenResponsibilityGroups,
} from "./DutyChartPreview";
import "@/pages/DutyChart.css";

interface SavedDraftItem {
  id: number;
  srNo: string;
  subject: string;
  date: string;
  status: string;
  updated_at?: string;
  formData: DutyChartFormData;
  tableData: DutyChartTableRow[];
  eventDates: string[];
}

const isValidIsoDateStr = (val?: string): boolean => {
  if (!val || !val.trim()) return false;
  const trimmed = val.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const [y, m, d] = trimmed.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

const isValidTime24Str = (val?: string): boolean => {
  if (!val || !val.trim()) return true;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(val.trim());
};

export interface FacultyUserItem {
  id: string;
  name: string;
  email: string;
  department: string;
  designation: string;
  role: string;
}

const getBlankFormData = (serial: string = ""): DutyChartFormData => ({
  srNo: serial,
  date: new Date().toISOString().split("T")[0],
  to: "",
  subject: "",
  intro: "",
  eventDates: [],
  notes: [],
  signatoryName: PRINCIPAL_NAME,
  signatoryDesignation: PRINCIPAL_DESIGNATION,
  copyTo: [...PERMANENT_COPY_TO],
});

export const DutyChart: React.FC = () => {
  const contentRef = useRef<HTMLDivElement>(null);
  const reactPrintFn = useReactToPrint({
    contentRef,
    pageStyle: A4_PRINT_PAGE_STYLE,
  });

  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [publishing, setPublishing] = useState<boolean>(false);
  const [savedNoticeId, setSavedNoticeId] = useState<number | null>(null);

  // Notes & Copy To textarea raw strings — kept separate so Enter works naturally
  const [notesRaw, setNotesRaw] = useState<string>("");
  const [copyToRaw, setCopyToRaw] = useState<string>(() => PERMANENT_COPY_TO.join("\n"));

  // Form and Grouped Responsibility state — completely blank by default
  const [formData, setFormData] = useState<DutyChartFormData>(getBlankFormData());
  const [responsibilityGroups, setResponsibilityGroups] = useState<ResponsibilityGroup[]>(() => [
    createBlankResponsibilityGroup(),
  ]);
  const tableData = useMemo(
    () => flattenResponsibilityGroups(responsibilityGroups),
    [responsibilityGroups]
  );

  // Missing Information Quality Indicators (matches Placement)
  const qualityChecklist = useMemo<QualityChecklistItem[]>(() => {
    const items: QualityChecklistItem[] = [];
    if (!formData.srNo?.trim()) items.push({ label: "Reference Number is missing", critical: true });
    if (!formData.date?.trim()) items.push({ label: "Notice Date is missing", critical: true });
    if (!formData.to?.trim()) items.push({ label: "Recipient (To) is missing", critical: true });
    if (!formData.subject?.trim()) items.push({ label: "Notice Subject is missing", critical: true });
    if (responsibilityGroups.every((g) => g.faculty.every((f) => !f.name.trim()))) {
      items.push({ label: "Duty assignment details are missing", critical: true });
    }
    if (!formData.intro?.trim()) items.push({ label: "Introduction is missing", critical: false });
    if (formData.eventDates.length === 0) items.push({ label: "No event date columns added", critical: false });
    return items;
  }, [formData, responsibilityGroups]);

  // Backend metadata for draft management & live faculty list
  const [savedDrafts, setSavedDrafts] = useState<SavedDraftItem[]>([]);
  const [draftsLoading, setDraftsLoading] = useState<boolean>(false);
  const [showDraftsModal, setShowDraftsModal] = useState<boolean>(false);
  const [newDateInput, setNewDateInput] = useState<string>("");
  const [dateError, setDateError] = useState<string>("");
  const [facultyList, setFacultyList] = useState<FacultyUserItem[]>([]);
  const [manualNameRows, setManualNameRows] = useState<Record<string, boolean>>({});

  // Fetch saved drafts from backend
  const fetchDrafts = (openModal: boolean = false) => {
    setDraftsLoading(true);
    apiFetch("/api/staff/duty-chart/drafts/")
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (Array.isArray(data)) {
          setSavedDrafts(data);
          if (openModal) setShowDraftsModal(true);
        } else if (openModal) {
          toast.error("Unexpected response while loading drafts.");
        }
      })
      .catch((err) => {
        console.error("Error loading drafts:", err);
        if (openModal) toast.error("Could not fetch saved drafts");
      })
      .finally(() => {
        setDraftsLoading(false);
      });
  };

  // Load genuine serial & metadata
  const loadInitialData = () => {
    setLoading(true);
    apiFetch("/api/staff/duty-chart/initial-data/")
      .then((res) => res.json())
      .then((data) => {
        if (data.nextSerial) {
          setFormData((prev) => ({
            ...prev,
            srNo: data.nextSerial,
            date: data.currentDate || prev.date,
          }));
        }
        if (Array.isArray(data.facultyList)) {
          setFacultyList(data.facultyList);
        }
      })
      .catch((err) => {
        console.warn("Failed fetching duty chart initial data:", err);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadInitialData();
    fetchDrafts(false);
  }, []);

  // Sync notesRaw & copyToRaw → formData only on blur so newlines work naturally
  const handleNotesBlur = () => {
    const lines = notesRaw.split("\n").filter((l) => l.trim().length > 0);
    setFormData((prev) => ({ ...prev, notes: lines }));
  };

  const handleCopyToBlur = () => {
    const lines = copyToRaw
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    setFormData((prev) => ({ ...prev, copyTo: lines }));
  };

  // When a draft is loaded, restore notesRaw & copyToRaw from the loaded arrays
  const syncNotesFromFormData = (notes: string[]) => {
    setNotesRaw(notes.join("\n"));
  };

  const syncCopyToFromFormData = (copyTo?: string[]) => {
    const list = copyTo !== undefined ? copyTo : [...PERMANENT_COPY_TO];
    setCopyToRaw(list.join("\n"));
  };

  // Delete a Duty Chart draft
  const handleDeleteDraft = async (e: React.MouseEvent, id: number | string) => {
    e.stopPropagation();
    if (!window.confirm("Are you sure you want to delete this Duty Chart draft?")) return;

    try {
      const csrfToken = getCookie("csrftoken");
      const res = await apiFetch(`/api/staff/duty-chart/drafts/${id}/`, {
        method: "DELETE",
        headers: { "X-CSRFToken": csrfToken || "" },
      });
      if (!res.ok) {
        if (res.status === 404) {
          toast.error("Draft no longer exists.");
          setSavedDrafts((prev) => prev.filter((d) => d.id !== Number(id)));
          return;
        }
        const errData = await res.json().catch(() => ({}));
        toast.error(errData?.error || errData?.detail || "Failed to delete Duty Chart draft.");
        return;
      }
      setSavedDrafts((prev) => prev.filter((d) => d.id !== Number(id)));
      if (savedNoticeId === Number(id)) {
        setSavedNoticeId(null);
      }
      toast.success("Duty Chart draft deleted successfully.");
    } catch (err) {
      console.error("Error deleting Duty Chart draft:", err);
      toast.error("Failed to delete Duty Chart draft.");
    }
  };

  // Load a selected saved draft
  const loadSavedDraft = (draft: SavedDraftItem) => {
    if (draft.formData) {
      const loadedCopyTo =
        draft.formData.copyTo !== undefined
          ? draft.formData.copyTo
          : [...PERMANENT_COPY_TO];
      const loadedSignatoryName =
        draft.formData.signatoryName !== undefined
          ? draft.formData.signatoryName
          : PRINCIPAL_NAME;
      const loadedSignatoryDesignation =
        draft.formData.signatoryDesignation !== undefined
          ? draft.formData.signatoryDesignation
          : PRINCIPAL_DESIGNATION;
      setFormData({
        ...draft.formData,
        signatoryName: loadedSignatoryName,
        signatoryDesignation: loadedSignatoryDesignation,
        copyTo: loadedCopyTo,
      });
      syncNotesFromFormData(draft.formData.notes || []);
      syncCopyToFromFormData(loadedCopyTo);
    }
    if (draft.tableData && draft.tableData.length > 0) {
      setResponsibilityGroups(groupDutyRows(draft.tableData));
    } else {
      setResponsibilityGroups([createBlankResponsibilityGroup()]);
    }
    setManualNameRows({});
    setSavedNoticeId(draft.id);
    setShowDraftsModal(false);
    toast.success(`Loaded draft #${draft.id}: ${draft.subject || "Duty Chart"}`);
  };

  // Reset to brand new blank Duty Chart
  const handleNewBlankDutyChart = () => {
    setLoading(true);
    apiFetch("/api/staff/duty-chart/initial-data/")
      .then((res) => res.json())
      .then((data) => {
        setFormData(getBlankFormData(data.nextSerial || ""));
        setResponsibilityGroups([createBlankResponsibilityGroup()]);
        setManualNameRows({});
        setNotesRaw("");
        setCopyToRaw(PERMANENT_COPY_TO.join("\n"));
        setSavedNoticeId(null);
        if (Array.isArray(data.facultyList)) {
          setFacultyList(data.facultyList);
        }
        toast.success("Created new blank Duty Chart");
      })
      .catch(() => {
        setFormData(getBlankFormData(""));
        setResponsibilityGroups([createBlankResponsibilityGroup()]);
        setManualNameRows({});
        setNotesRaw("");
        setCopyToRaw(PERMANENT_COPY_TO.join("\n"));
        setSavedNoticeId(null);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  // Form input changes (single-line inputs & intro textarea only)
  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    if (name === "date") {
      setDateError(
        !value.trim() || isValidIsoDateStr(value)
          ? ""
          : "Notice Date must be a valid date (YYYY-MM-DD)."
      );
    }
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  // Event Date column management
  const addEventDate = () => {
    const trimmed = newDateInput.trim();
    if (!trimmed) {
      toast.error("Please select a valid event date.");
      return;
    }
    if (!isValidIsoDateStr(trimmed)) {
      toast.error("Event Date must be a valid date (YYYY-MM-DD, no alphabetic characters).");
      return;
    }
    if (formData.eventDates.includes(trimmed)) {
      toast.error("Date column already exists");
      return;
    }
    setFormData((prev) => ({
      ...prev,
      eventDates: [...prev.eventDates, trimmed],
    }));
    setNewDateInput("");
    toast.success(`Added date column "${formatInstitutionalDate(trimmed)}"`);
  };

  const removeEventDate = (dateToRemove: string) => {
    setFormData((prev) => ({
      ...prev,
      eventDates: prev.eventDates.filter((d) => d !== dateToRemove),
    }));
    toast.success(`Removed column "${dateToRemove}"`);
  };

  // Grouped Responsibility & Faculty operations
  const handleGroupResponsibilityChange = (groupId: string, value: string) => {
    setResponsibilityGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, responsibility: value } : g))
    );
  };

  const handleFacultyFieldChange = (
    groupId: string,
    facultyId: string,
    field: keyof Omit<FacultyAssignment, "id" | "dutyDates">,
    value: string
  ) => {
    setResponsibilityGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              faculty: g.faculty.map((f) =>
                f.id === facultyId ? { ...f, [field]: value } : f
              ),
            }
          : g
      )
    );
  };

  // Autofill faculty details from admin database selection
  const handleFacultySelect = (
    groupId: string,
    facultyId: string,
    selectedName: string
  ) => {
    if (selectedName === "__custom__") {
      setManualNameRows((prev) => ({ ...prev, [facultyId]: true }));
      return;
    }
    if (!selectedName) {
      handleFacultyFieldChange(groupId, facultyId, "name", "");
      return;
    }
    const faculty = facultyList.find((f) => f.name === selectedName);
    if (faculty) {
      setResponsibilityGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                faculty: g.faculty.map((f) =>
                  f.id === facultyId
                    ? {
                        ...f,
                        facultyUserId: faculty.id,
                        name: faculty.name,
                        designation: faculty.designation || f.designation,
                        department: faculty.department || f.department,
                      }
                    : f
                ),
              }
            : g
        )
      );
      toast.success(`Autofilled details for ${faculty.name}`);
    } else {
      handleFacultyFieldChange(groupId, facultyId, "name", selectedName);
    }
  };

  const toggleDutyDate = (
    groupId: string,
    facultyId: string,
    dateHeader: string
  ) => {
    setResponsibilityGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              faculty: g.faculty.map((f) => {
                if (f.id !== facultyId) return f;
                const currentDates = f.dutyDates || {};
                return {
                  ...f,
                  dutyDates: {
                    ...currentDates,
                    [dateHeader]: !currentDates[dateHeader],
                  },
                };
              }),
            }
          : g
      )
    );
  };

  const addResponsibilityGroup = () => {
    setResponsibilityGroups((prev) => [...prev, createBlankResponsibilityGroup()]);
  };

  const addFacultyToGroup = (groupId: string) => {
    setResponsibilityGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, faculty: [...g.faculty, createBlankFaculty()] }
          : g
      )
    );
  };

  const removeFacultyFromGroup = (groupId: string, facultyId: string) => {
    const group = responsibilityGroups.find((g) => g.id === groupId);
    if (!group || group.faculty.length <= 1) return;
    const fac = group.faculty.find((f) => f.id === facultyId);
    const hasData =
      fac &&
      (fac.name.trim() ||
        fac.designation.trim() ||
        fac.department.trim() ||
        fac.reportingTime.trim() ||
        fac.sign.trim());
    if (
      hasData &&
      !window.confirm(
        `Remove faculty "${fac?.name || "entry"}" from this responsibility?`
      )
    ) {
      return;
    }
    setResponsibilityGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, faculty: g.faculty.filter((f) => f.id !== facultyId) }
          : g
      )
    );
  };

  const removeResponsibilityGroup = (groupId: string) => {
    const group = responsibilityGroups.find((g) => g.id === groupId);
    const hasData =
      group &&
      (group.responsibility.trim() ||
        group.faculty.some(
          (f) =>
            f.name.trim() ||
            f.designation.trim() ||
            f.department.trim() ||
            f.reportingTime.trim()
        ));
    if (
      hasData &&
      !window.confirm(
        "Remove this entire responsibility group and all assigned faculty?"
      )
    ) {
      return;
    }
    if (responsibilityGroups.length <= 1) {
      setResponsibilityGroups([createBlankResponsibilityGroup()]);
      setManualNameRows({});
      return;
    }
    setResponsibilityGroups((prev) => prev.filter((g) => g.id !== groupId));
  };



  // Save draft to backend — flush notesRaw and validate Date/Time inputs first
  const handleSaveDraft = async () => {
    if (formData.date && !isValidIsoDateStr(formData.date)) {
      const msg = "Notice Date must be a valid date (YYYY-MM-DD, no alphabetic characters).";
      setDateError(msg);
      toast.error(msg);
      return;
    }
    for (const d of formData.eventDates) {
      if (!isValidIsoDateStr(d)) {
        toast.error(`Event Date "${d}" is invalid. Only valid YYYY-MM-DD dates are allowed.`);
        return;
      }
    }
    for (let i = 0; i < tableData.length; i++) {
      const t = tableData[i]?.reportingTime?.trim();
      if (t && !isValidTime24Str(t)) {
        toast.error(`Row ${i + 1}: Reporting Time "${t}" must be a valid time (HH:MM, no alphabetic characters).`);
        return;
      }
    }

    setSaving(true);
    // Flush notes and copyTo before saving
    const flushedNotes = notesRaw.split("\n").filter((l) => l.trim().length > 0);
    const flushedCopyTo = copyToRaw
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    const latestFormData = {
      ...formData,
      notes: flushedNotes,
      copyTo: flushedCopyTo,
    };
    setFormData(latestFormData);
    try {
      const payload = {
        ...(savedNoticeId ? { id: savedNoticeId } : {}),
        status: "DRAFT",
        formData: latestFormData,
        tableData,
        eventDates: latestFormData.eventDates,
      };
      const csrfToken = getCookie("csrftoken");
      const res = await apiFetch("/api/staff/duty-chart/drafts/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": csrfToken || "",
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setSavedNoticeId(data.id);
        toast.success(data.message || "Duty Chart saved successfully!");
        fetchDrafts(false);
      } else {
        toast.error(data?.error || data?.detail || "Failed saving Duty Chart");
      }
    } catch (err) {
      console.error(err);
      toast.error("Network error while saving");
    } finally {
      setSaving(false);
    }
  };

  // Compute live formData with current notesRaw & copyToRaw for the preview
  const previewFormData: DutyChartFormData = {
    ...formData,
    notes: notesRaw.split("\n").filter((l) => l.trim().length > 0),
    copyTo: copyToRaw
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0),
  };

  if (loading) {
    return (
      <div className="dc-manager-container">
        <div style={{ textAlign: "center", padding: "60px 0", color: "#64748b" }}>
          Loading Duty Chart…
        </div>
      </div>
    );
  }

  const sectionTitleStyle: React.CSSProperties = {
    fontFamily: '"Roboto", "Helvetica", "Arial", sans-serif',
    fontWeight: 700,
    fontSize: "16px",
    lineHeight: 1.5,
    letterSpacing: "0.00938em",
    color: "var(--foreground, #1e293b)",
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

  return (
    <div className="dc-manager-container" style={{ maxWidth: "100%", padding: "16px" }}>
      {/* ── Toolbar (matches Placement Saved Draft header button) ────────────────────────── */}
      <div className="dc-toolbar dc-toolbar-top" style={{ justifyContent: "space-between" }}>
        <button
          onClick={handleNewBlankDutyChart}
          className="dc-btn dc-btn-secondary dc-btn-sm"
          title="Reset all variable fields to a clean blank state"
        >
          <RotateCcw size={13} /> Reset
        </button>

        <Button
          size="small"
          variant="outlined"
          startIcon={<FolderOpen size={18} strokeWidth={2} />}
          onClick={() => fetchDrafts(true)}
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

      {/* ── Dedicated Saved Drafts Section ── */}
      <Paper
        elevation={0}
        sx={{
          p: 2,
          mb: 2,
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
              Saved Duty Chart Drafts ({savedDrafts.length})
            </Typography>
          </Box>
          <Button
            size="small"
            variant="outlined"
            startIcon={<RefreshCw size={14} />}
            onClick={() => fetchDrafts(false)}
            disabled={draftsLoading}
            sx={{ textTransform: "none", borderRadius: 2 }}
          >
            Refresh Drafts
          </Button>
        </Box>

        {draftsLoading ? (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, py: 1.5 }}>
            <CircularProgress size={18} />
            <Typography variant="body2" sx={{ color: "#64748b" }}>
              Loading saved duty chart drafts...
            </Typography>
          </Box>
        ) : savedDrafts.length === 0 ? (
          <Typography variant="body2" sx={{ color: "#64748b", py: 0.5 }}>
            No saved duty chart drafts yet. Click Save Draft to persist your draft in the database.
          </Typography>
        ) : (
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(auto-fill, minmax(290px, 1fr))" }, gap: 1.5 }}>
            {savedDrafts.map((d) => {
              const isActive = savedNoticeId === Number(d.id);
              return (
                <Paper
                  key={d.id}
                  elevation={0}
                  onClick={() => loadSavedDraft(d)}
                  sx={{
                    p: 1.5,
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
                        label={d.srNo || `Draft #${d.id}`}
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
                      {d.subject || "Untitled Duty Chart"}
                    </Typography>
                    <Typography variant="caption" sx={{ color: "#64748b" }}>
                      Date: {d.date || "N/A"}
                    </Typography>
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                    <IconButton
                      size="small"
                      color="error"
                      onClick={(e) => handleDeleteDraft(e, d.id)}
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

      {/* ── Split Screen: Form Editor (45%) & Live Preview (55%) ───── */}
      <Grid container spacing={2}>
        {/* Left Column: Form Editor */}
        <Grid item xs={12} md={5.4}>
          <div className="dc-card">
            <div className="dc-card-body">
              <form onSubmit={(e) => e.preventDefault()} style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            {/* Section: Document Metadata */}
            <div>
              <h3 style={sectionTitleStyle}>
                <span style={blueDotStyle} />
                Document Metadata
              </h3>
              <div className="dc-grid-3">
                <div className="dc-form-group">
                  <TextField
                    label="Reference Number"
                    name="srNo"
                    value={formData.srNo}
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
                    error={Boolean(dateError)}
                    helperText={dateError || ""}
                    InputLabelProps={{ shrink: true }}
                  />
                </div>
                <div className="dc-form-group">
                  <TextField
                    label="Recipient (To)"
                    name="to"
                    value={formData.to}
                    onChange={handleInputChange}
                    fullWidth
                    size="small"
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
                    name="intro"
                    value={formData.intro}
                    onChange={handleInputChange}
                    fullWidth
                    multiline
                    rows={3}
                    size="small"
                  />
                </div>
              </div>
            </div>

            {/* Section: Event Date Columns */}
            <div>
              <h3 style={sectionTitleStyle}>
                <span style={blueDotStyle} />
                Event Date Columns
              </h3>
              <div className="dc-form-group">
                <div className="dc-dates-editor">
                  {formData.eventDates.map((d) => (
                    <span key={d} className="dc-date-tag">
                      {formatInstitutionalDate(d)}
                      <span
                        onClick={() => removeEventDate(d)}
                        className="dc-tag-close"
                        title="Remove column"
                      >
                        &times;
                      </span>
                    </span>
                  ))}
                  <div style={{ display: "inline-flex", gap: "6px", alignItems: "center" }}>
                    <input
                      type="date"
                      value={newDateInput}
                      onChange={(e) => setNewDateInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addEventDate();
                        }
                      }}
                      aria-label="Event Date"
                      className="dc-input"
                      style={{ padding: "4px 8px", width: "160px", fontSize: "12px" }}
                    />
                    <button
                      type="button"
                      onClick={addEventDate}
                      className="dc-btn dc-btn-secondary dc-btn-sm"
                    >
                      <Plus size={12} /> Add
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Section: Duty Assignment Table Editor */}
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
                  Faculty &amp; Staff Duty Roster
                </h3>
                <button
                  type="button"
                  onClick={addResponsibilityGroup}
                  className="dc-btn dc-btn-primary dc-btn-sm"
                >
                  <Plus size={14} /> Add Responsibility
                </button>
              </div>

              <div className="dc-table-editor-wrapper">
                <table className="dc-editor-table">
                  <colgroup>
                    <col style={{ width: "45px" }} />
                    <col style={{ width: "210px" }} />
                    <col style={{ width: "130px" }} />
                    <col style={{ width: "90px" }} />
                    <col style={{ width: "100px" }} />
                    {formData.eventDates.map((d) => (
                      <col key={d} style={{ width: "70px" }} />
                    ))}
                    <col style={{ width: "70px" }} />{/* Sign */}
                    <col style={{ width: "260px" }} />
                    <col style={{ width: "110px" }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th style={{ width: "45px", textAlign: "center" }}>Sr.</th>
                      <th style={{ width: "210px", textAlign: "center" }}>Faculty / Staff Name</th>
                      <th style={{ width: "130px", textAlign: "center" }}>Designation</th>
                      <th style={{ width: "90px", textAlign: "center" }}>Dept</th>
                      <th style={{ width: "100px", textAlign: "center" }}>Reporting Time</th>
                      {formData.eventDates.map((d) => (
                        <th key={d} style={{ width: "70px", textAlign: "center" }}>
                          {formatInstitutionalDate(d)} (Duty)
                        </th>
                      ))}
                      <th style={{ width: "70px", textAlign: "center" }}>Sign</th>
                      <th style={{ width: "260px", textAlign: "center" }}>Roles and Responsibilities</th>
                      <th style={{ width: "110px", textAlign: "center" }}>Actions</th>
                    </tr>
                  </thead>
                  {responsibilityGroups.map((group, groupIndex) => (
                    <tbody key={group.id}>
                      {group.faculty.map((fac, facIdx) => (
                        <tr key={fac.id}>
                          {facIdx === 0 && (
                            <td
                              rowSpan={group.faculty.length}
                              style={{ textAlign: "center", verticalAlign: "middle", fontWeight: "bold" }}
                            >
                              {groupIndex + 1}
                            </td>
                          )}
                          <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                            {manualNameRows[fac.id] ? (
                              <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
                                <input
                                  type="text"
                                  value={fac.name}
                                  onChange={(e) =>
                                    handleFacultyFieldChange(group.id, fac.id, "name", e.target.value)
                                  }
                                  className="dc-editor-input"
                                  style={{ textAlign: "center" }}
                                  placeholder="Enter Name"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setManualNameRows((prev) => ({ ...prev, [fac.id]: false }))
                                  }
                                  className="dc-btn dc-btn-secondary dc-btn-sm"
                                  style={{ padding: "2px 6px", fontSize: "11px", height: "26px", whiteSpace: "nowrap" }}
                                  title="Switch back to dropdown list"
                                >
                                  List
                                </button>
                              </div>
                            ) : (
                              <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
                                <select
                                  value={fac.name}
                                  onChange={(e) =>
                                    handleFacultySelect(group.id, fac.id, e.target.value)
                                  }
                                  className="dc-editor-input dc-editor-select"
                                  style={{ textAlign: "left", fontSize: "12px", height: "28px", cursor: "pointer", width: "100%" }}
                                >
                                  <option value="">-- Select Faculty / Staff --</option>
                                  {fac.name && !facultyList.some((f) => f.name === fac.name) && (
                                    <option value={fac.name}>{fac.name} (Custom)</option>
                                  )}
                                  {facultyList.map((f) => (
                                    <option key={f.id} value={f.name}>
                                      {f.name} {f.department ? `(${f.department})` : ""}
                                    </option>
                                  ))}
                                  <option value="__custom__">+ Type Custom Name...</option>
                                </select>
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                            <input
                              type="text"
                              value={fac.designation}
                              onChange={(e) =>
                                handleFacultyFieldChange(group.id, fac.id, "designation", e.target.value)
                              }
                              className="dc-editor-input"
                              style={{ textAlign: "center" }}
                              placeholder="Designation"
                            />
                          </td>
                          <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                            <input
                              type="text"
                              value={fac.department}
                              onChange={(e) =>
                                handleFacultyFieldChange(group.id, fac.id, "department", e.target.value)
                              }
                              className="dc-editor-input"
                              style={{ textAlign: "center" }}
                              placeholder="Dept"
                            />
                          </td>
                          <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                            <input
                              type="time"
                              value={fac.reportingTime}
                              onChange={(e) =>
                                handleFacultyFieldChange(group.id, fac.id, "reportingTime", e.target.value)
                              }
                              aria-label={`Reporting Time Group ${groupIndex + 1} Faculty ${facIdx + 1}`}
                              className="dc-editor-input"
                              style={{ textAlign: "center" }}
                            />
                          </td>

                          {/* Event Date Duty Toggles */}
                          {formData.eventDates.map((d) => {
                            const isAssigned = fac.dutyDates ? !!fac.dutyDates[d] : false;
                            return (
                              <td key={d} style={{ textAlign: "center", verticalAlign: "middle" }}>
                                <button
                                  type="button"
                                  onClick={() => toggleDutyDate(group.id, fac.id, d)}
                                  style={{
                                    width: "28px",
                                    height: "26px",
                                    borderRadius: "4px",
                                    border: isAssigned ? "1px solid #16a34a" : "1px solid #cbd5e1",
                                    background: isAssigned ? "#dcfce7" : "#ffffff",
                                    color: isAssigned ? "#15803d" : "#94a3b8",
                                    fontWeight: "bold",
                                    cursor: "pointer",
                                    fontSize: "13px",
                                  }}
                                  title={`Toggle duty mark for ${d}`}
                                >
                                  {isAssigned ? "√" : "-"}
                                </button>
                              </td>
                            );
                          })}

                          {/* Sign column */}
                          <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                            <input
                              type="text"
                              value={fac.sign ?? ""}
                              onChange={(e) =>
                                handleFacultyFieldChange(group.id, fac.id, "sign", e.target.value)
                              }
                              className="dc-editor-input"
                              style={{ textAlign: "center" }}
                              placeholder="Sign"
                            />
                          </td>

                          {facIdx === 0 && (
                            <td
                              rowSpan={group.faculty.length}
                              style={{ textAlign: "center", verticalAlign: "middle" }}
                            >
                              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                                <textarea
                                  value={group.responsibility}
                                  onChange={(e) =>
                                    handleGroupResponsibilityChange(group.id, e.target.value)
                                  }
                                  className="dc-editor-input"
                                  rows={Math.max(2, group.faculty.length * 2)}
                                  style={{ textAlign: "center" }}
                                  placeholder="Roles & Responsibilities"
                                />
                                <div style={{ display: "flex", gap: "6px", justifyContent: "center", flexWrap: "wrap" }}>
                                  <button
                                    type="button"
                                    onClick={() => addFacultyToGroup(group.id)}
                                    className="dc-btn dc-btn-secondary dc-btn-sm"
                                    style={{ padding: "3px 8px", fontSize: "11px" }}
                                    title="Add another faculty member to this responsibility"
                                  >
                                    <Plus size={12} /> Add Faculty
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeResponsibilityGroup(group.id)}
                                    className="dc-btn dc-btn-danger dc-btn-sm"
                                    style={{ padding: "3px 8px", fontSize: "11px" }}
                                    title="Remove this responsibility group"
                                  >
                                    <Trash2 size={12} /> Remove Group
                                  </button>
                                </div>
                              </div>
                            </td>
                          )}

                          <td style={{ textAlign: "center", verticalAlign: "middle" }}>
                            <button
                              type="button"
                              onClick={() => removeFacultyFromGroup(group.id, fac.id)}
                              disabled={group.faculty.length <= 1}
                              className="dc-btn dc-btn-danger dc-btn-sm"
                              style={{
                                padding: "4px 8px",
                                opacity: group.faculty.length <= 1 ? 0.4 : 1,
                                cursor: group.faculty.length <= 1 ? "not-allowed" : "pointer",
                              }}
                              title={
                                group.faculty.length <= 1
                                  ? "At least 1 faculty is required per responsibility (use Remove Group to delete)"
                                  : "Remove Faculty"
                              }
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
            </div>

            {/* Section: Notes, Signatory & Copy To */}
            <div>
              <h3 style={sectionTitleStyle}>
                <span style={blueDotStyle} />
                Notes, Signatory &amp; Copy To
              </h3>
              <div className="dc-notes-sig-grid">
                <div className="dc-notes-sig-field">
                  <label className="dc-notes-sig-label" htmlFor="dc-note-textarea">
                    Note
                  </label>
                  <textarea
                    id="dc-note-textarea"
                    value={notesRaw}
                    onChange={(e) => setNotesRaw(e.target.value)}
                    onBlur={handleNotesBlur}
                    placeholder="Enter notes (one per line)"
                    className="dc-notes-sig-textarea"
                  />
                </div>

                <div className="dc-notes-sig-field">
                  <label className="dc-notes-sig-label" htmlFor="dc-copyto-textarea">
                    Copy To
                  </label>
                  <textarea
                    id="dc-copyto-textarea"
                    value={copyToRaw}
                    onChange={(e) => setCopyToRaw(e.target.value)}
                    onBlur={handleCopyToBlur}
                    placeholder="Enter recipients (one per line)"
                    className="dc-notes-sig-textarea"
                  />
                </div>

                <div className="dc-notes-sig-field">
                  <label className="dc-notes-sig-label" htmlFor="dc-signatory-name">
                    Principal / Signatory Name
                  </label>
                  <input
                    id="dc-signatory-name"
                    type="text"
                    name="signatoryName"
                    value={formData.signatoryName}
                    onChange={handleInputChange}
                    placeholder="Enter Signatory Name"
                    className="dc-notes-sig-input"
                  />
                </div>

                <div className="dc-notes-sig-field">
                  <label className="dc-notes-sig-label" htmlFor="dc-signatory-designation">
                    Signatory Designation
                  </label>
                  <input
                    id="dc-signatory-designation"
                    type="text"
                    name="signatoryDesignation"
                    value={formData.signatoryDesignation}
                    onChange={handleInputChange}
                    placeholder="Enter Signatory Designation"
                    className="dc-notes-sig-input"
                  />
                </div>
              </div>
            </div>

            {/* Word-style Page Spacing & Signature Fit */}
            <div style={{ marginTop: "12px" }}>
              <NoticeSpacingControls
                value={normalizeNoticeSpacing(formData.layoutSpacing)}
                onChange={(next) =>
                  setFormData((prev) => ({ ...prev, layoutSpacing: next }))
                }
                note="Use Compact if the duty chart spills to a second page. Notes, signatory, and Copy to always stay together."
              />
            </div>

            {/* Quality / Missing Info Alerts */}
            <div style={{ marginTop: "8px" }}>
              <NoticeQualityAlerts items={qualityChecklist} />
            </div>

            <div style={{ marginTop: "16px", display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={saving}
                className="dc-btn dc-btn-primary"
              >
                <Save size={15} /> {saving ? "Saving…" : "Save Draft"}
              </button>
            </div>
          </form>
        </div>
      </div>
        </Grid>

        {/* Right Column: Live Duty Chart Preview */}
        <Grid item xs={12} md={6.6}>
          <LiveInstitutionalPreview
            saving={saving}
            publishing={publishing}
            onSaveDraft={handleSaveDraft}
            onPublish={async () => {
              if (!savedNoticeId) {
                toast.error("Please click Save Draft first before publishing.");
                return;
              }
              setPublishing(true);
              try {
                const csrfToken = getCookie("csrftoken");
                const res = await apiFetch(`/api/staff/duty-chart/${savedNoticeId}/publish/`, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "X-CSRFToken": csrfToken || "",
                  },
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                  toast.success("Duty Chart published & synced to register!");
                  fetchDrafts(false);
                } else {
                  toast.error(data?.error || data?.detail || "Failed to publish Duty Chart.");
                }
              } catch {
                toast.error("Network error while publishing Duty Chart.");
              } finally {
                setPublishing(false);
              }
            }}
            onPrint={() => reactPrintFn()}
          >
            {/* The live document — ref attached here for react-to-print */}
            <DutyChartPreview
              formData={previewFormData}
              tableData={tableData}
              responsibilityGroups={responsibilityGroups}
              ref={contentRef}
            />
          </LiveInstitutionalPreview>
        </Grid>
      </Grid>

      <SavedDraftsModal
        open={showDraftsModal}
        onClose={() => setShowDraftsModal(false)}
        noticeType="Duty Chart"
        externalDrafts={savedDrafts.map((d) => ({
          id: d.id,
          sr_no: d.srNo || `Draft #${d.id}`,
          subject: d.subject || "Untitled Duty Chart",
          date: d.date,
          updated_at: d.updated_at || d.date,
        }))}
        externalLoading={draftsLoading}
        onSelectDraft={(draftId) => {
          const found = savedDrafts.find((d) => d.id === Number(draftId));
          if (found) loadSavedDraft(found);
        }}
        onDeleteExternalDraft={handleDeleteDraft}
        onNewNotice={handleNewBlankDutyChart}
      />
    </div>
  );
};

export default DutyChart;
