/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Container,
  TextField,
  Button,
  Typography,
  Grid,
  Paper,
  IconButton,
  Divider,
  Box,
  Chip,
  CircularProgress,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Checkbox,
  ListItemText,
  FormHelperText,
  OutlinedInput,
  SelectChangeEvent,
} from "@mui/material";
import {
  Save,
  Plus,
  Trash2,
  RotateCcw,
  FileText,
  RefreshCw,
  ArrowRight,
} from "lucide-react";
import { api } from "@/lib/api";
import LiveInstitutionalPreview, { A4_PRINT_PAGE_STYLE } from "@/pages/staff/components/LiveInstitutionalPreview";
import OpportunitySearchCard, { OpportunityItem } from "@/pages/staff/components/placement/OpportunitySearchCard";
import SavedDraftsModal, { DraftItem } from "@/pages/staff/components/placement/SavedDraftsModal";
import NoticeSpacingControls from "@/pages/staff/components/NoticeSpacingControls";
import {
  DEFAULT_NOTICE_SPACING,
  NoticeLayoutSpacing,
  normalizeNoticeSpacing,
} from "@/pages/staff/components/placement/placementNoticeRoles";
import InternshipNoticePreview, {
  InternshipNoticePreviewData,
  InternshipRoleItem,
} from "./components/InternshipNoticePreview";
import { getCookie } from "../../utils";
import toast from "react-hot-toast";
import { useReactToPrint } from "react-to-print";

const BATCH_OPTIONS = ["2026", "2027", "2028", "2029", "2030"];

const BRANCH_OPTIONS = [
  "COMP",
  "IT",
  "AI&DS",
  "AI&ML",
  "CS&E",
  "E&TC",
  "E&CS",
  "MECH",
  "CIVIL",
  "MCA",
  "IoT",
  "MME",
  "BBA",
  "MBA",
  "BCA",
  "BVOC",
];

const DURATION_UNITS = ["Week", "Month", "Year"];

const URL_REGEX = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;
const PORTAL_REG_PATH_REGEX = /^\/student\/internship\/registration\/[A-Za-z0-9_-]+\/?$/;

const isValidUrlStr = (val?: string): boolean => {
  const trimmed = (val || "").trim();
  if (!trimmed) return true;
  return URL_REGEX.test(trimmed) || PORTAL_REG_PATH_REGEX.test(trimmed);
};

const toFullRegistrationUrl = (rawLink?: string): string => {
  const trimmed = (rawLink || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/student/")) {
    return `${window.location.origin}${trimmed}`;
  }
  return trimmed;
};

const isValidStipendValue = (val?: string): boolean => {
  const trimmed = (val || "").trim();
  if (!trimmed) return true;
  if (trimmed.toLowerCase() === "not specified" || trimmed.toLowerCase() === "unpaid") return true;
  return /^\d+(?:\.\d{1,2})?$/.test(trimmed);
};

const isValidDateStr = (val?: string): boolean => {
  const trimmed = (val || "").trim();
  if (!trimmed) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const [y, m, d] = trimmed.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

const isValidTimeStr = (val?: string): boolean => {
  const trimmed = (val || "").trim();
  if (!trimmed) return true;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed);
};

const normalizeBranchSelection = (selected: string[], previous: string[]): string[] => {
  const uniqueSelected = Array.from(new Set(selected));
  const hadAll = previous.includes("ALL BRANCHES");
  const hasAll = uniqueSelected.includes("ALL BRANCHES");
  if (hasAll && !hadAll) return ["ALL BRANCHES"];
  if (hasAll && hadAll && uniqueSelected.length > 1) {
    return BRANCH_OPTIONS.filter((b) => uniqueSelected.includes(b));
  }
  if (!hasAll && uniqueSelected.length === BRANCH_OPTIONS.length) {
    return ["ALL BRANCHES"];
  }
  return BRANCH_OPTIONS.filter((b) => uniqueSelected.includes(b));
};

const extractStipendString = (val?: string): string => {
  if (!val) return "";
  const trimmed = val.trim();
  if (trimmed.toLowerCase() === "unpaid") return "Unpaid";
  if (/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return trimmed;
  if (trimmed.toUpperCase().includes("LPA") || trimmed.toUpperCase().includes("NOT SPECIFIED")) {
    return "";
  }
  const match = trimmed.replace(/,/g, "").match(/\d+(?:\.\d{1,2})?/);
  return match ? match[0] : "";
};

const parseBatches = (raw?: string | string[]): string[] => {
  const tokens = Array.isArray(raw)
    ? raw.flatMap((b) => String(b || "").split(/[,/|]+|\s+/))
    : String(raw || "")
        .split(/[,/|]+|\s+/)
        .map((b) => b.trim());
  const validSet = new Set(tokens.map((t) => t.trim()).filter((b) => BATCH_OPTIONS.includes(b)));
  return BATCH_OPTIONS.filter((b) => validSet.has(b));
};

const formatBatchDisplay = (batches: string[]): string =>
  Array.from(new Set(batches.filter((b) => BATCH_OPTIONS.includes(b)))).join(", ");

const formatBranchDisplay = (branches: string[]): string => {
  if (!branches || branches.length === 0) return "";
  if (branches.includes("ALL BRANCHES") || branches.includes("ALL")) return "ALL BRANCHES";
  return Array.from(new Set(branches)).join(", ");
};

const emptyRoleItem = (defaultBranches: string[] = []): InternshipRoleItem => ({
  designation: "",
  eligible_branches: [...defaultBranches],
  skills: "",
  roles_responsibilities: "",
  stipend: "",
  duration_value: "",
  duration_unit: "Month",
});

const defaultSrNo = () => `TCET/T&P/INT 1 of ${new Date().getFullYear()}`;

const getInitialFormState = () => ({
  srNo: defaultSrNo(),
  date: new Date().toISOString().split("T")[0],
  companyName: "",
  companyId: "",
  location: "",
  deadlineDate: "",
  deadlineTime: "10:00",
  collegeRegistrationLink: "",
  companyWebsite: "",
});

interface FormErrors {
  date?: string;
  batch?: string;
  companyName?: string;
  eligibleBranches?: string;
  deadlineDate?: string;
  deadlineTime?: string;
  collegeRegistrationLink?: string;
  companyWebsite?: string;
  roles?: Record<number, { designation?: string; stipend?: string; duration?: string }>;
}

const InternshipNotice: React.FC = () => {
  const [formData, setFormData] = useState(getInitialFormState());
  const [eligibleBranches, setEligibleBranches] = useState<string[]>([]);
  const [selectedBatches, setSelectedBatches] = useState<string[]>([]);
  const [roles, setRoles] = useState<InternshipRoleItem[]>([emptyRoleItem()]);
  const [errors, setErrors] = useState<FormErrors>({});

  const [selectedOpportunity, setSelectedOpportunity] = useState<OpportunityItem | null>(null);
  const [draftId, setDraftId] = useState<number | null>(null);
  const [publishing, setPublishing] = useState<boolean>(false);
  const [savedDrafts, setSavedDrafts] = useState<DraftItem[]>([]);
  const [draftsLoading, setDraftsLoading] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [draftsOpen, setDraftsOpen] = useState<boolean>(false);
  const [layoutSpacing, setLayoutSpacing] = useState<NoticeLayoutSpacing>({
    ...DEFAULT_NOTICE_SPACING,
  });

  const contentRef = useRef<HTMLDivElement>(null);
  const reactPrintFn = useReactToPrint({
    contentRef,
    pageStyle: A4_PRINT_PAGE_STYLE,
  });
  const csrfToken = getCookie("csrftoken");

  const batchDisplay = formatBatchDisplay(selectedBatches);

  const derivedRecipient = batchDisplay
    ? `All concerned student of the ${batchDisplay} batch`
    : "All concerned student of the";

  const derivedSubject = formData.companyName.trim()
    ? `Registrations for Internship Drive by ${formData.companyName.trim()}`
    : "";

  const derivedIntro =
    batchDisplay && formData.companyName.trim()
      ? `It is for the information of ${batchDisplay} batch students that ${formData.companyName.trim()} is planning to conducting an Internship Drive for TCET Students.`
      : "";

  const fetchNextSerial = async () => {
    try {
      const res = await api.get("/api/internship/notice/next-serial-number/");
      if (res.data?.sr_no) {
        setFormData((prev) => ({ ...prev, srNo: res.data.sr_no }));
      }
    } catch {
      try {
        const res = await api.get("/api/staff/placement-notices/next-serial-number/?type=Internship");
        if (res.data?.sr_no) {
          setFormData((prev) => ({ ...prev, srNo: res.data.sr_no }));
        }
      } catch {
        // Keep current fallback serial number
      }
    }
  };

  const fetchInternshipDrafts = async () => {
    setDraftsLoading(true);
    try {
      const res = await api.get("/api/staff/placement-notices/drafts/", {
        params: { type: "Internship" },
      });
      setSavedDrafts(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error("Error fetching internship drafts:", err);
      setSavedDrafts([]);
    } finally {
      setDraftsLoading(false);
    }
  };

  useEffect(() => {
    fetchNextSerial();
    fetchInternshipDrafts();
  }, []);

  const markDirty = () => {
    setIsDirty(true);
    setIsSaved(false);
  };

  const handleFieldChange = (name: keyof typeof formData, value: string) => {
    markDirty();
    setFormData((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const handleBatchesChange = (event: SelectChangeEvent<string[]>) => {
    markDirty();
    const raw =
      typeof event.target.value === "string"
        ? event.target.value.split(",")
        : event.target.value;
    setSelectedBatches(parseBatches(raw));
    setErrors((prev) => ({ ...prev, batch: undefined }));
  };

  const handleRemoveBatch = (batchToRemove: string) => {
    markDirty();
    setSelectedBatches((prev) => prev.filter((b) => b !== batchToRemove));
    setErrors((prev) => ({ ...prev, batch: undefined }));
  };

  const handleTopBranchesChange = (event: SelectChangeEvent<string[]>) => {
    markDirty();
    const raw = typeof event.target.value === "string"
      ? event.target.value.split(",")
      : event.target.value;
    const next = normalizeBranchSelection(raw, eligibleBranches);
    setEligibleBranches(next);
    setErrors((prev) => ({ ...prev, eligibleBranches: undefined }));
  };

  const handleRoleChange = (
    index: number,
    field: keyof InternshipRoleItem,
    value: string | string[]
  ) => {
    markDirty();
    setRoles((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
    if (field === "designation" || field === "stipend" || field === "duration_value") {
      setErrors((prev) => {
        if (!prev.roles?.[index]) return prev;
        const nextRoles = { ...prev.roles };
        nextRoles[index] = {
          ...nextRoles[index],
          ...(field === "designation" ? { designation: undefined } : {}),
          ...(field === "stipend" ? { stipend: undefined } : {}),
          ...(field === "duration_value" ? { duration: undefined } : {}),
        };
        return { ...prev, roles: nextRoles };
      });
    }
  };

  const handleRoleBranchesChange = (index: number, event: SelectChangeEvent<string[]>) => {
    const raw = typeof event.target.value === "string"
      ? event.target.value.split(",")
      : event.target.value;
    const next = normalizeBranchSelection(raw, roles[index].eligible_branches);
    handleRoleChange(index, "eligible_branches", next);
  };

  const addRole = () => {
    markDirty();
    setRoles((prev) => [...prev, emptyRoleItem(eligibleBranches)]);
  };

  const removeRole = (index: number) => {
    if (roles.length <= 1) return;
    markDirty();
    setRoles((prev) => prev.filter((_, idx) => idx !== index));
    setErrors((prev) => ({ ...prev, roles: {} }));
  };

  const handleSelectOpportunity = async (opp: OpportunityItem) => {
    setSelectedOpportunity(opp);
    setLoading(true);
    try {
      const res = await api.get(`/api/staff/placement/opportunities/${opp.id}/autofill/?type=Internship`);
      const auto = res.data || {};
      const compName = (auto.company_name || opp.company_name || "").trim();
      const matchedBatches = parseBatches(auto.batch || opp.batch);
      if (matchedBatches.length > 0) {
        setSelectedBatches(matchedBatches);
      }

      const skillsStr =
        opp.skills && opp.skills.length > 0
          ? opp.skills.join("\n")
          : auto.skill_required
            ? auto.skill_required.split(",").map((s: string) => s.trim()).filter(Boolean).join("\n")
            : "";

      const autoRoles: InternshipRoleItem[] =
        Array.isArray(auto.table_data) && auto.table_data.length > 0
          ? auto.table_data.map((r: any) => ({
              designation: (r.position || opp.designation || "").trim(),
              eligible_branches: [...eligibleBranches],
              skills: skillsStr,
              roles_responsibilities: auto.roles_responsibilities || "",
              stipend: extractStipendString(r.salary),
              duration_value: "",
              duration_unit: "Month",
            }))
          : [
              {
                designation: (opp.designation || "").trim(),
                eligible_branches: [...eligibleBranches],
                skills: skillsStr,
                roles_responsibilities: auto.roles_responsibilities || "",
                stipend: "",
                duration_value: "",
                duration_unit: "Month",
              },
            ];

      setFormData((prev) => ({
        ...prev,
        srNo: draftId ? prev.srNo : auto.sr_no || prev.srNo,
        date: auto.date || prev.date,
        companyName: compName,
        companyId: String(opp.company_id || opp.id),
        location: auto.location || prev.location,
        companyWebsite: opp.company_website || auto.company_website || "",
        collegeRegistrationLink: toFullRegistrationUrl(auto.college_registration_link),
      }));
      setRoles(autoRoles);
      setErrors({});
      setIsDirty(true);
      setIsSaved(false);
      toast.success(`Auto-filled details for ${compName}`);
    } catch (err) {
      console.error("Autofill failed:", err);
      toast.error("Failed to autofill opportunity details.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearOpportunity = () => {
    setSelectedOpportunity(null);
    setFormData((prev) => ({
      ...prev,
      companyName: "",
      companyId: "",
      location: "",
      collegeRegistrationLink: "",
      companyWebsite: "",
    }));
    setSelectedBatches([]);
    setEligibleBranches([]);
    setRoles([emptyRoleItem()]);
    setErrors({});
  };

  const handleResetForm = () => {
    setSelectedOpportunity(null);
    setFormData(getInitialFormState());
    setLayoutSpacing({ ...DEFAULT_NOTICE_SPACING });
    setSelectedBatches([]);
    setEligibleBranches([]);
    setRoles([emptyRoleItem()]);
    setDraftId(null);
    setErrors({});
    setIsSaved(false);
    setIsDirty(false);
    fetchNextSerial();
    toast.success("Form reset to defaults.");
  };

  const handleLoadDraft = async (selectedId: number) => {
    setLoading(true);
    try {
      const res = await api.get(`/api/staff/placement-notices/drafts/${selectedId}/`, {
        params: { type: "Internship" },
      });
      const d = res.data || {};
      const custom = d.custom_data || {};

      setDraftId(d.id || selectedId);
      setErrors({});
      setIsSaved(true);
      setIsDirty(false);
      setLayoutSpacing(normalizeNoticeSpacing(custom.layout_spacing));

      const loadedBranches: string[] = Array.isArray(custom.eligible_branches)
        ? custom.eligible_branches.map((b: string) => (b === "ALL" ? "ALL BRANCHES" : b))
        : [];
      setEligibleBranches(Array.from(new Set(loadedBranches)));

      const loadedBatches =
        Array.isArray(custom.batches) && custom.batches.length > 0
          ? parseBatches(custom.batches)
          : parseBatches(d.batch);
      setSelectedBatches(loadedBatches);

      setFormData({
        srNo: d.sr_no || defaultSrNo(),
        date: d.date || new Date().toISOString().split("T")[0],
        companyName: d.company_name || custom.company_name || "",
        companyId: d.company ? String(d.company) : "",
        location: d.location || "",
        deadlineDate: d.deadline || "",
        deadlineTime: custom.deadline_time || "10:00",
        collegeRegistrationLink: toFullRegistrationUrl(
          custom.college_registration_link || d.college_registration_link || ""
        ),
        companyWebsite: custom.company_website || "",
      });

      if (Array.isArray(custom.roles_data) && custom.roles_data.length > 0) {
        setRoles(
          custom.roles_data.map((r: any) => ({
            designation: r.designation || "",
            eligible_branches: Array.isArray(r.eligible_branches) ? r.eligible_branches : [],
            skills: r.skills || "",
            roles_responsibilities: r.roles_responsibilities || "",
            stipend: r.stipend || "",
            duration_value: r.duration_value || "",
            duration_unit: r.duration_unit || "Month",
          }))
        );
      } else if (Array.isArray(d.table_data) && d.table_data.length > 0) {
        setRoles(
          d.table_data.map((r: any) => ({
            designation: r.position || "",
            eligible_branches: [...loadedBranches],
            skills: d.skill_required || "",
            roles_responsibilities: d.roles_responsibilities || "",
            stipend: r.salary || "",
            duration_value: "",
            duration_unit: "Month",
          }))
        );
      } else {
        setRoles([emptyRoleItem(loadedBranches)]);
      }

      toast.success(`Loaded saved internship draft #${d.id || selectedId}.`);
    } catch (err) {
      console.error("Error loading internship draft:", err);
      toast.error("Failed to load saved draft.");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteDraftItem = async (e: React.MouseEvent, id: number | string) => {
    e.stopPropagation();
    if (!window.confirm("Are you sure you want to delete this internship notice draft?")) return;
    try {
      const token = getCookie("csrftoken");
      await api.delete(`/api/staff/placement-notices/drafts/${id}/?type=Internship`, {
        headers: { "X-CSRFToken": token || "" },
      });
      setSavedDrafts((prev) => prev.filter((item) => item.id !== Number(id)));
      if (draftId === Number(id)) {
        setDraftId(null);
        setIsSaved(false);
      }
      toast.success("Internship draft deleted successfully.");
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.detail ||
          "Failed to delete draft."
      );
    }
  };

  const validateForm = (): boolean => {
    const next: FormErrors = {};
    const roleErrs: Record<number, { designation?: string; stipend?: string; duration?: string }> = {};

    if (!isValidDateStr(formData.date)) {
      next.date = "Select a valid notice date.";
    }
    if (selectedBatches.length === 0) {
      next.batch = "Please select at least one batch.";
    }
    if (!formData.companyName.trim()) {
      next.companyName = "Company name is required.";
    }
    if (eligibleBranches.length === 0) {
      next.eligibleBranches = "Select All Branches or at least one branch.";
    }
    if (formData.deadlineDate.trim() && !isValidDateStr(formData.deadlineDate)) {
      next.deadlineDate = "Select a valid deadline date.";
    }
    if (formData.deadlineTime.trim() && !isValidTimeStr(formData.deadlineTime)) {
      next.deadlineTime = "Enter a valid time (HH:MM).";
    }
    if (formData.collegeRegistrationLink.trim() && !isValidUrlStr(formData.collegeRegistrationLink)) {
      next.collegeRegistrationLink = "Enter a valid HTTP or HTTPS URL.";
    }
    if (formData.companyWebsite.trim() && !isValidUrlStr(formData.companyWebsite)) {
      next.companyWebsite = "Enter a valid HTTP or HTTPS URL.";
    }

    roles.forEach((role, idx) => {
      const rErr: { designation?: string; stipend?: string; duration?: string } = {};
      if (!role.designation.trim()) {
        rErr.designation = "Designation / Role is required.";
      }
      if (role.stipend.trim() && !isValidStipendValue(role.stipend)) {
        rErr.stipend = "Enter a non-negative numeric amount only (leave blank for Not Specified).";
      }
      if (role.duration_value.trim()) {
        const durNum = Number(role.duration_value);
        if (isNaN(durNum) || durNum <= 0) {
          rErr.duration = "Duration must be a positive number.";
        }
      }
      if (Object.keys(rErr).length > 0) {
        roleErrs[idx] = rErr;
      }
    });

    if (Object.keys(roleErrs).length > 0) {
      next.roles = roleErrs;
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!validateForm()) {
      toast.error("Please fix the highlighted validation errors.");
      return;
    }

    const trimmedCompany = formData.companyName.trim();
    const cleanedRoles: InternshipRoleItem[] = roles.map((r) => ({
      ...r,
      designation: r.designation.trim(),
      skills: r.skills.trim(),
      roles_responsibilities: r.roles_responsibilities.trim(),
      stipend: r.stipend.trim() || "Not Specified",
      duration_value: r.duration_value.trim(),
      duration_unit: r.duration_unit || "Month",
      eligible_branches:
        r.eligible_branches && r.eligible_branches.length > 0
          ? r.eligible_branches
          : [...eligibleBranches],
    }));

    const tableRows = cleanedRoles.map((r) => ({
      type: "Internship",
      position: r.designation,
      salary: r.stipend,
    }));

    const branchText = formatBranchDisplay(eligibleBranches);
    const combinedSkills = cleanedRoles.map((r) => r.skills).filter(Boolean).join("\n");
    const combinedResponsibilities = cleanedRoles
      .map((r) => r.roles_responsibilities)
      .filter(Boolean)
      .join("\n");

    setLoading(true);
    try {
      const res = await api.post(
        "/api/staff/placement-notices/drafts/",
        {
          ...(draftId ? { id: draftId, sr_no: formData.srNo.trim() } : {}),
          opportunity_id: selectedOpportunity?.id,
          company_id: selectedOpportunity?.company_id,
          company_name: trimmedCompany,
          batch: batchDisplay,
          subject: `Registrations for Internship Drive by ${trimmedCompany}`,
          date: formData.date,
          to: `All concerned student of the ${batchDisplay} batch`,
          intro: `It is for the information of ${batchDisplay} batch students that ${trimmedCompany} is planning to conducting an Internship Drive for TCET Students.`,
          eligibility_criteria: branchText,
          skill_required: combinedSkills,
          roles_responsibilities: combinedResponsibilities,
          company_registration_link: formData.companyWebsite.trim(),
          college_registration_link: formData.collegeRegistrationLink.trim(),
          from_field: "(Dr. Zahir Aalam)",
          from_designation: "Dean (TP&IL)",
          location: formData.location.trim(),
          deadline: formData.deadlineDate.trim() || null,
          table_data: tableRows,
          notice_type: "Internship",
          custom_data: {
            company_name: trimmedCompany,
            batches: selectedBatches,
            eligible_branches: eligibleBranches,
            deadline_time: formData.deadlineTime.trim(),
            college_registration_link: formData.collegeRegistrationLink.trim(),
            company_website: formData.companyWebsite.trim(),
            roles_data: cleanedRoles,
            layout_spacing: layoutSpacing,
          },
        },
        { headers: { "X-CSRFToken": csrfToken || "" } }
      );

      if (res.data?.notice?.id) {
        setDraftId(res.data.notice.id);
      }
      if (res.data?.notice?.sr_no) {
        setFormData((prev) => ({ ...prev, srNo: res.data.notice.sr_no }));
      }

      setIsSaved(true);
      setIsDirty(false);
      toast.success(
        draftId
          ? "Internship Notice draft updated successfully!"
          : "Internship Notice draft saved successfully!"
      );
      await fetchInternshipDrafts();
    } catch (error: any) {
      console.error("Error saving internship notice:", error);
      const errData = error?.response?.data;
      const firstErr =
        (Array.isArray(errData?.table_data) ? errData.table_data[0] : errData?.table_data) ||
        errData?.custom_data ||
        errData?.college_registration_link ||
        errData?.company_registration_link ||
        errData?.error ||
        errData?.detail;
      toast.error(firstErr ? String(firstErr) : "Failed to save notice. Please check all fields.");
    } finally {
      setLoading(false);
    }
  };

  const previewData: InternshipNoticePreviewData = useMemo(
    () => ({
      srNo: formData.srNo,
      date: formData.date,
      batch: batchDisplay,
      companyName: formData.companyName,
      eligibleBranches,
      roles,
      location: formData.location,
      deadlineDate: formData.deadlineDate,
      deadlineTime: formData.deadlineTime,
      collegeRegistrationLink: formData.collegeRegistrationLink,
      companyWebsite: formData.companyWebsite,
      layoutSpacing,
    }),
    [formData, batchDisplay, eligibleBranches, roles, layoutSpacing]
  );

  return (
    <Container
      maxWidth="xl"
      sx={{
        py: 3,
        px: { xs: 1, sm: 2, md: 3 },
        width: "100%",
        maxWidth: "100%",
        boxSizing: "border-box",
      }}
    >
      {/* Opportunity Search */}
      <OpportunitySearchCard
        title="Search Company / Internship Opportunity"
        searchPlaceholder="Search uploaded company name, role, skills, or batch..."
        noticeType="Internship"
        onSelectOpportunity={handleSelectOpportunity}
        selectedOpportunity={selectedOpportunity}
        selectedOppId={selectedOpportunity?.id}
        onClearSelection={handleClearOpportunity}
        noticeStatus={isSaved ? "DRAFT" : "NEW"}
        isDirty={isDirty}
        onOpenDrafts={() => setDraftsOpen(true)}
      />

      {/* Saved Drafts Section */}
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
              Saved Internship Drafts ({savedDrafts.length})
            </Typography>
          </Box>
          <Button
            size="small"
            variant="outlined"
            startIcon={<RefreshCw size={14} />}
            onClick={fetchInternshipDrafts}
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
              Loading saved internship drafts...
            </Typography>
          </Box>
        ) : savedDrafts.length === 0 ? (
          <Typography variant="body2" sx={{ color: "#64748b", py: 1 }}>
            No saved internship notice drafts yet. Save a draft to see it listed here.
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
                      {d.subject || d.company_name || "Untitled Internship Notice"}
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

      {/* Split-screen Form + Live Preview */}
      <Grid container spacing={2}>
        <Grid item xs={12} md={5.4}>
          <Paper
            elevation={0}
            sx={{
              p: { xs: 2, sm: 3 },
              mb: 4,
              borderRadius: 3,
              border: "1px solid #e2e8f0",
              bgcolor: "#ffffff",
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            <form onSubmit={handleSubmit} noValidate>
              {/* Section A: Notice Metadata */}
              <Typography variant="subtitle1" sx={{ fontWeight: 700, color: "#1e293b", mb: 2 }}>
                Notice Header &amp; Recipient
              </Typography>

              <Grid container spacing={2} sx={{ mb: 2.5 }}>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Serial Number"
                    value={formData.srNo}
                    fullWidth
                    size="small"
                    InputProps={{ readOnly: true }}
                    helperText="Format: TCET/T&P/INT {number} of {year}"
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Notice Date"
                    type="date"
                    value={formData.date}
                    onChange={(e) => handleFieldChange("date", e.target.value)}
                    fullWidth
                    size="small"
                    required
                    error={Boolean(errors.date)}
                    helperText={errors.date || ""}
                    InputLabelProps={{ shrink: true }}
                  />
                </Grid>

                <Grid item xs={12} sm={5}>
                  <FormControl fullWidth size="small" required error={Boolean(errors.batch)}>
                    <InputLabel>Batch</InputLabel>
                    <Select
                      multiple
                      value={selectedBatches}
                      input={<OutlinedInput label="Batch" />}
                      onChange={handleBatchesChange}
                      renderValue={(selected) => (
                        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                          {Array.from(new Set(selected as string[])).map((b) => (
                            <Chip
                              key={b}
                              label={b}
                              size="small"
                              onDelete={() => handleRemoveBatch(b)}
                              onMouseDown={(e) => e.stopPropagation()}
                              sx={{ height: 22 }}
                            />
                          ))}
                        </Box>
                      )}
                    >
                      {BATCH_OPTIONS.map((b) => (
                        <MenuItem key={b} value={b}>
                          <Checkbox checked={selectedBatches.includes(b)} size="small" />
                          <ListItemText primary={b} />
                        </MenuItem>
                      ))}
                    </Select>
                    <FormHelperText>{errors.batch || "Select one or more batches (2026–2030)"}</FormHelperText>
                  </FormControl>
                </Grid>
                <Grid item xs={12} sm={7}>
                  <TextField
                    label="Company Name"
                    value={formData.companyName}
                    onChange={(e) => handleFieldChange("companyName", e.target.value)}
                    fullWidth
                    size="small"
                    required
                    error={Boolean(errors.companyName)}
                    helperText={errors.companyName || "Auto-fills Subject and Introduction"}
                    placeholder="e.g. DP Infra"
                  />
                </Grid>

                <Grid item xs={12}>
                  <TextField
                    label="Recipient (To) — Auto-generated"
                    value={derivedRecipient}
                    fullWidth
                    size="small"
                    InputProps={{ readOnly: true }}
                  />
                </Grid>
                <Grid item xs={12}>
                  <TextField
                    label="Subject — Auto-generated"
                    value={derivedSubject}
                    fullWidth
                    size="small"
                    InputProps={{ readOnly: true }}
                    placeholder="Registrations for Internship Drive by {Company Name}"
                  />
                </Grid>
                <Grid item xs={12}>
                  <TextField
                    label="Point 1: Introduction — Auto-generated"
                    value={derivedIntro}
                    fullWidth
                    multiline
                    rows={2}
                    size="small"
                    InputProps={{ readOnly: true }}
                    placeholder="Auto-generated from selected batch and company name"
                  />
                </Grid>

                <Grid item xs={12}>
                  <FormControl fullWidth size="small" required error={Boolean(errors.eligibleBranches)}>
                    <InputLabel>Point 2: Eligible Branch(es)</InputLabel>
                    <Select
                      multiple
                      value={eligibleBranches}
                      onChange={handleTopBranchesChange}
                      input={<OutlinedInput label="Point 2: Eligible Branch(es)" />}
                      renderValue={(selected) =>
                        selected.includes("ALL BRANCHES") ? "ALL BRANCHES" : selected.join(", ")
                      }
                    >
                      <MenuItem value="ALL BRANCHES">
                        <Checkbox checked={eligibleBranches.includes("ALL BRANCHES")} />
                        <ListItemText primary="ALL BRANCHES" />
                      </MenuItem>
                      {BRANCH_OPTIONS.map((branch) => (
                        <MenuItem key={branch} value={branch}>
                          <Checkbox
                            checked={
                              eligibleBranches.includes("ALL BRANCHES") || eligibleBranches.includes(branch)
                            }
                          />
                          <ListItemText primary={branch} />
                        </MenuItem>
                      ))}
                    </Select>
                    <FormHelperText>{errors.eligibleBranches || "Select ALL BRANCHES or specific branches"}</FormHelperText>
                  </FormControl>
                </Grid>
              </Grid>

              <Divider sx={{ my: 2.5 }} />

              {/* Section B: Repeatable Role Details */}
              <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 700, color: "#1e293b" }}>
                  Role Details ({roles.length} {roles.length === 1 ? "— Numbered Points" : "— Table Format"})
                </Typography>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<Plus size={15} />}
                  onClick={addRole}
                  sx={{ textTransform: "none", borderRadius: 2 }}
                >
                  Add Role
                </Button>
              </Box>

              {roles.map((role, index) => {
                const rErr = errors.roles?.[index] || {};
                return (
                  <Paper
                    key={index}
                    variant="outlined"
                    sx={{ p: 2, mb: 2, borderRadius: 2, bgcolor: "#f8fafc" }}
                  >
                    <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1.5 }}>
                      <Typography variant="body2" sx={{ fontWeight: 700, color: "#1e3a8a" }}>
                        Role {index + 1}
                      </Typography>
                      <IconButton
                        size="small"
                        color="error"
                        disabled={roles.length === 1}
                        onClick={() => removeRole(index)}
                        title="Remove role"
                      >
                        <Trash2 size={15} />
                      </IconButton>
                    </Box>
                    <Grid container spacing={1.5}>
                      <Grid item xs={12}>
                        <TextField
                          label="Designation / Role"
                          value={role.designation}
                          onChange={(e) => handleRoleChange(index, "designation", e.target.value)}
                          fullWidth
                          size="small"
                          required
                          error={Boolean(rErr.designation)}
                          helperText={rErr.designation || ""}
                          placeholder="e.g. Structural Auditor Intern"
                        />
                      </Grid>
                      <Grid item xs={12}>
                        <FormControl fullWidth size="small">
                          <InputLabel>Eligible Branches (Role)</InputLabel>
                          <Select
                            multiple
                            value={role.eligible_branches}
                            onChange={(e) => handleRoleBranchesChange(index, e)}
                            input={<OutlinedInput label="Eligible Branches (Role)" />}
                            renderValue={(selected) =>
                              selected.length === 0
                                ? eligibleBranches.length > 0
                                  ? `Same as notice (${formatBranchDisplay(eligibleBranches)})`
                                  : ""
                                : selected.includes("ALL BRANCHES")
                                  ? "ALL BRANCHES"
                                  : selected.join(", ")
                            }
                          >
                            <MenuItem value="ALL BRANCHES">
                              <Checkbox checked={role.eligible_branches.includes("ALL BRANCHES")} />
                              <ListItemText primary="ALL BRANCHES" />
                            </MenuItem>
                            {BRANCH_OPTIONS.map((branch) => (
                              <MenuItem key={branch} value={branch}>
                                <Checkbox
                                  checked={
                                    role.eligible_branches.includes("ALL BRANCHES") ||
                                    role.eligible_branches.includes(branch)
                                  }
                                />
                                <ListItemText primary={branch} />
                              </MenuItem>
                            ))}
                          </Select>
                        </FormControl>
                      </Grid>
                      <Grid item xs={12}>
                        <TextField
                          label="Roles & Responsibilities"
                          value={role.roles_responsibilities}
                          onChange={(e) =>
                            handleRoleChange(index, "roles_responsibilities", e.target.value)
                          }
                          fullWidth
                          multiline
                          rows={3}
                          size="small"
                          placeholder="Enter one responsibility per line"
                        />
                      </Grid>
                      <Grid item xs={12}>
                        <TextField
                          label="Skills Required"
                          value={role.skills}
                          onChange={(e) => handleRoleChange(index, "skills", e.target.value)}
                          fullWidth
                          multiline
                          rows={3}
                          size="small"
                          placeholder="Enter one skill per line"
                        />
                      </Grid>
                      <Grid item xs={12} sm={5}>
                        <TextField
                          label="Stipend (Optional)"
                          value={role.stipend}
                          onChange={(e) => {
                            const val = e.target.value;
                            handleRoleChange(index, "stipend", val);
                            setErrors((prev) => {
                              const nextRoles = { ...(prev.roles || {}) };
                              if (val.trim() && !isValidStipendValue(val)) {
                                nextRoles[index] = {
                                  ...(nextRoles[index] || {}),
                                  stipend: "Enter numeric amount, type Unpaid, or leave blank for Not Specified.",
                                };
                              } else if (nextRoles[index]?.stipend) {
                                nextRoles[index] = { ...nextRoles[index], stipend: undefined };
                              }
                              return { ...prev, roles: nextRoles };
                            });
                          }}
                          fullWidth
                          size="small"
                          error={Boolean(rErr.stipend)}
                          helperText={rErr.stipend || "Amount, Unpaid, or blank (Not Specified)"}
                          placeholder="e.g. 20000 or Unpaid"
                          InputProps={{
                            endAdornment: (
                              <Chip
                                label="Unpaid"
                                size="small"
                                clickable
                                onClick={() => {
                                  handleRoleChange(index, "stipend", "Unpaid");
                                }}
                                variant={role.stipend.trim().toLowerCase() === "unpaid" ? "filled" : "outlined"}
                                color={role.stipend.trim().toLowerCase() === "unpaid" ? "primary" : "default"}
                                sx={{ height: 22, fontSize: "11px" }}
                              />
                            ),
                          }}
                        />
                      </Grid>
                      <Grid item xs={7} sm={4}>
                        <TextField
                          label="Duration"
                          type="number"
                          value={role.duration_value}
                          onChange={(e) => handleRoleChange(index, "duration_value", e.target.value)}
                          inputProps={{ min: 1, step: "any" }}
                          onKeyDown={(e) => {
                            if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
                          }}
                          fullWidth
                          size="small"
                          error={Boolean(rErr.duration)}
                          helperText={rErr.duration || ""}
                          placeholder="e.g. 1"
                        />
                      </Grid>
                      <Grid item xs={5} sm={3}>
                        <FormControl fullWidth size="small">
                          <InputLabel>Unit</InputLabel>
                          <Select
                            value={role.duration_unit}
                            label="Unit"
                            onChange={(e) =>
                              handleRoleChange(index, "duration_unit", String(e.target.value))
                            }
                          >
                            {DURATION_UNITS.map((u) => (
                              <MenuItem key={u} value={u}>
                                {u}(s)
                              </MenuItem>
                            ))}
                          </Select>
                        </FormControl>
                      </Grid>
                    </Grid>
                  </Paper>
                );
              })}

              <Divider sx={{ my: 2.5 }} />

              {/* Section C: Location, Registration & Website */}
              <Typography variant="subtitle1" sx={{ fontWeight: 700, color: "#1e293b", mb: 2 }}>
                Location, Deadline &amp; Links
              </Typography>

              <Grid container spacing={2} sx={{ mb: 3 }}>
                <Grid item xs={12}>
                  <TextField
                    label="Location (Optional)"
                    value={formData.location}
                    onChange={(e) => handleFieldChange("location", e.target.value)}
                    fullWidth
                    size="small"
                    placeholder="e.g. Mumbai / Thane"
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Registration Deadline Date"
                    type="date"
                    value={formData.deadlineDate}
                    onChange={(e) => handleFieldChange("deadlineDate", e.target.value)}
                    fullWidth
                    size="small"
                    error={Boolean(errors.deadlineDate)}
                    helperText={errors.deadlineDate || ""}
                    InputLabelProps={{ shrink: true }}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Registration Deadline Time"
                    type="time"
                    value={formData.deadlineTime}
                    onChange={(e) => handleFieldChange("deadlineTime", e.target.value)}
                    fullWidth
                    size="small"
                    error={Boolean(errors.deadlineTime)}
                    helperText={errors.deadlineTime || ""}
                    InputLabelProps={{ shrink: true }}
                  />
                </Grid>
                <Grid item xs={12}>
                  <TextField
                    label="College Registration Link"
                    type="url"
                    value={formData.collegeRegistrationLink}
                    onChange={(e) => handleFieldChange("collegeRegistrationLink", e.target.value)}
                    fullWidth
                    size="small"
                    error={Boolean(errors.collegeRegistrationLink)}
                    helperText={errors.collegeRegistrationLink || ""}
                    placeholder="https://forms.gle/..."
                  />
                </Grid>
                <Grid item xs={12}>
                  <TextField
                    label="Company Website (Optional)"
                    type="url"
                    value={formData.companyWebsite}
                    onChange={(e) => handleFieldChange("companyWebsite", e.target.value)}
                    fullWidth
                    size="small"
                    error={Boolean(errors.companyWebsite)}
                    helperText={errors.companyWebsite || ""}
                    placeholder="https://company.com"
                  />
                </Grid>
              </Grid>

              <Box sx={{ mt: 2.5 }}>
                <NoticeSpacingControls
                  value={layoutSpacing}
                  onChange={(next) => {
                    setIsDirty(true);
                    setLayoutSpacing(next);
                  }}
                  note="Use Compact if the internship notice spills onto a second page. Signature (Sd/-) and Copy to always stay together."
                />
              </Box>

              <Box
                sx={{
                  display: "flex",
                  gap: 1.5,
                  flexWrap: "wrap",
                  alignItems: "center",
                  pt: 2,
                  borderTop: "1px solid #f1f5f9",
                }}
              >
                <Button
                  type="submit"
                  variant="contained"
                  color="primary"
                  startIcon={loading ? <CircularProgress size={16} color="inherit" /> : <Save size={16} />}
                  disabled={loading}
                  sx={{ textTransform: "none", borderRadius: 2, px: 3, fontWeight: 700 }}
                >
                  {draftId ? "Update Draft" : "Save Draft"}
                </Button>

                <Button
                  variant="text"
                  startIcon={<RotateCcw size={16} />}
                  onClick={handleResetForm}
                  sx={{ textTransform: "none", ml: "auto" }}
                >
                  Reset Form
                </Button>
              </Box>
            </form>
          </Paper>
        </Grid>

        {/* Right Column: Live Institutional A4 Preview */}
        <Grid item xs={12} md={6.6}>
          <LiveInstitutionalPreview
            saving={loading}
            publishing={publishing}
            onSaveDraft={() => handleSubmit()}
            onPublish={async () => {
              if (!draftId) {
                toast.error("Please click Save Draft first before publishing.");
                return;
              }
              setPublishing(true);
              try {
                const csrfToken = getCookie("csrftoken");
                await api.post(
                  `/api/staff/placement-notices/${draftId}/publish/`,
                  { notice_type: "Internship" },
                  { headers: { "X-CSRFToken": csrfToken || "" } }
                );
                toast.success("Internship notice published & synced to register!");
              } catch (err: any) {
                toast.error(err?.response?.data?.error || err?.response?.data?.detail || "Failed to publish internship notice.");
              } finally {
                setPublishing(false);
              }
            }}
            onPrint={() => reactPrintFn()}
          >
            <InternshipNoticePreview ref={contentRef} data={previewData} />
          </LiveInstitutionalPreview>
        </Grid>
      </Grid>

      <SavedDraftsModal
        open={draftsOpen}
        onClose={() => setDraftsOpen(false)}
        onSelectDraft={handleLoadDraft}
        onNewNotice={handleResetForm}
        noticeType="Internship"
        externalDrafts={savedDrafts}
        title="Saved Internship Notice Drafts"
        subtitle="Select a saved internship draft to resume editing."
      />
    </Container>
  );
};

export default InternshipNotice;
