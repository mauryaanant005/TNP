/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  TextField,
  Typography,
} from "@mui/material";
import {
  ArrowLeft,
  Plus,
  Printer,
  Save,
  Trash2,
} from "lucide-react";
import { useNavigate } from "react-router";
import { useReactToPrint } from "react-to-print";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import Notice, {
  NoticeData,
  NoticeTableRow,
} from "../../../placement_officer/components/notice";
import LiveInstitutionalPreview, {
  A4_PRINT_PAGE_STYLE,
} from "../LiveInstitutionalPreview";

export const TCET_DEPARTMENTS = [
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
] as const;

const BATCH_OPTIONS = ["2026", "2027", "2028", "2029", "2030"];

export interface JobOffer {
  id?: string | number;
  role: string;
  salary: string;
  skills: string;
}

export interface NoticeType {
  id?: string | number;
  sr_no?: string;
  to?: string;
  subject: string;
  date: string;
  intro: string;
  eligibility_criteria?: string;
  roles?: string;
  about: string;
  skill_required?: string;
  walk_in_interview?: string;
  company_registration_link: string;
  note: string;
  location: string;
  deadline: string;
  from_field?: string;
  from_designation?: string;
  notice_type?: string;
  status?: string;
  batch?: string;
}

export interface FormDataType {
  id?: string | number;
  name: string;
  batch: string;
  min_tenth_marks: string;
  min_higher_secondary_marks: string;
  min_cgpa: string;
  accepted_kt: boolean;
  domain: string;
  departments: string;
  is_aedp_or_pli: boolean;
  is_aedp_or_ojt: boolean;
  selected_departments: string[];
  notice: NoticeType;
  job_offers: JobOffer[];
}

interface PlacementCompanyEditorProps {
  mode: "create" | "edit";
  companyId?: string | null;
}

const todayIso = () => new Date().toISOString().split("T")[0];

const createDefaultFormData = (): FormDataType => {
  const year = new Date().getFullYear();
  return {
    name: "",
    batch: "2027",
    min_tenth_marks: "60",
    min_higher_secondary_marks: "60",
    min_cgpa: "6.5",
    accepted_kt: false,
    domain: "IT",
    departments: "all",
    is_aedp_or_pli: false,
    is_aedp_or_ojt: false,
    selected_departments: [],
    notice: {
      sr_no: `TCET/T&P/OFF/${year}/PL-001`,
      to: "All Concerned Students of 2027 Batch",
      subject: "",
      date: todayIso(),
      intro: "",
      eligibility_criteria: "",
      about: "",
      skill_required: "",
      walk_in_interview: "",
      company_registration_link: "",
      note: "Students must report in formal attire and carry all required academic documents.",
      location: "TCET Campus / Online",
      deadline: "",
      from_field: "Dr. Zahir Aalam",
      from_designation: "Dean (TP&IL)",
      notice_type: "Placement",
      status: "PUBLISHED",
      batch: "2027",
    },
    job_offers: [{ role: "", salary: "", skills: "" }],
  };
};

const formatOfferSalary = (rawSalary?: string): string => {
  const val = (rawSalary || "").trim();
  if (!val) return "As per company norms";
  if (/[a-zA-Z]/.test(val)) return val;
  return `${val} LPA`;
};

const extractApiError = (err: any, fallback: string): string => {
  const data = err?.response?.data;
  if (!data) return fallback;
  if (typeof data === "string") return data;
  if (typeof data.error === "string") return data.error;
  if (typeof data.detail === "string") return data.detail;
  if (typeof data === "object") {
    const parts: string[] = [];
    for (const [key, val] of Object.entries(data)) {
      if (Array.isArray(val)) {
        parts.push(`${key}: ${val.join(", ")}`);
      } else if (val && typeof val === "object") {
        parts.push(`${key}: ${JSON.stringify(val)}`);
      } else if (val !== undefined && val !== null) {
        parts.push(`${key}: ${String(val)}`);
      }
    }
    if (parts.length > 0) return parts.join(" | ");
  }
  return fallback;
};

const PlacementCompanyEditor: React.FC<PlacementCompanyEditorProps> = ({
  mode,
  companyId,
}) => {
  const navigate = useNavigate();
  const isEdit = mode === "edit";

  const [formData, setFormData] = useState<FormDataType>(createDefaultFormData);
  const [loading, setLoading] = useState<boolean>(isEdit);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string>("");
  const [manualNoticeEdits, setManualNoticeEdits] = useState<{
    subject: boolean;
    intro: boolean;
    about: boolean;
    to: boolean;
    eligibility_criteria: boolean;
    skill_required: boolean;
  }>({
    subject: isEdit,
    intro: isEdit,
    about: isEdit,
    to: isEdit,
    eligibility_criteria: false,
    skill_required: false,
  });

  const contentRef = useRef<HTMLDivElement>(null);
  const reactPrintFn = useReactToPrint({
    contentRef,
    documentTitle: formData.name
      ? `${formData.name.replace(/\s+/g, "_")}_Placement_Notice`
      : "TCET_Placement_Company_Notice",
    pageStyle: A4_PRINT_PAGE_STYLE,
  });

  useEffect(() => {
    if (!isEdit) return;
    if (!companyId) {
      setErrorBanner("No company ID was provided for editing.");
      setLoading(false);
      return;
    }

    let cancelled = false;
    const loadCompany = async () => {
      setLoading(true);
      setErrorBanner("");
      try {
        const res = await api.get(`/api/staff/placement/company/${companyId}/`);
        if (cancelled) return;
        const raw = res.data || {};
        const n = raw.notice || {};
        const selectedDepts: string[] = Array.isArray(raw.selected_departments)
          ? raw.selected_departments
          : typeof raw.selected_departments === "string" && raw.selected_departments
          ? raw.selected_departments
              .split(",")
              .map((s: string) => s.trim())
              .filter(Boolean)
          : [];

        const loadedOffers: JobOffer[] =
          Array.isArray(raw.job_offers) && raw.job_offers.length > 0
            ? raw.job_offers.map((o: any) => ({
                role: o.role ?? "",
                salary: o.salary !== null && o.salary !== undefined ? String(o.salary) : "",
                skills: o.skills ?? "",
              }))
            : [{ role: "", salary: "", skills: "" }];

        const rawDeptStr = String(raw.departments || "").trim().toLowerCase();
        const normalizedDepartments =
          selectedDepts.length > 0 || rawDeptStr.includes("select")
            ? "select"
            : "all";

        setFormData({
          name: raw.name ?? "",
          batch: raw.batch ?? "2027",
          min_tenth_marks:
            raw.min_tenth_marks !== null && raw.min_tenth_marks !== undefined
              ? String(raw.min_tenth_marks)
              : "",
          min_higher_secondary_marks:
            raw.min_higher_secondary_marks !== null &&
            raw.min_higher_secondary_marks !== undefined
              ? String(raw.min_higher_secondary_marks)
              : "",
          min_cgpa:
            raw.min_cgpa !== null && raw.min_cgpa !== undefined
              ? String(raw.min_cgpa)
              : "",
          accepted_kt: Boolean(raw.accepted_kt),
          domain: raw.domain ?? "IT",
          departments: normalizedDepartments,
          is_aedp_or_pli: Boolean(raw.is_aedp_or_pli),
          is_aedp_or_ojt: Boolean(raw.is_aedp_or_ojt),
          selected_departments: selectedDepts,
          notice: {
            sr_no: n.sr_no || `TCET/T&P/OFF/${new Date().getFullYear()}/PL-001`,
            to: n.to || `All Concerned Students of ${raw.batch || "2027"} Batch`,
            subject: n.subject ?? "",
            date: n.date ? String(n.date).slice(0, 10) : todayIso(),
            intro: n.intro ?? "",
            eligibility_criteria: n.eligibility_criteria ?? "",
            about: n.about ?? "",
            skill_required: n.skill_required ?? "",
            walk_in_interview: n.walk_in_interview ?? "",
            company_registration_link: n.company_registration_link ?? "",
            note: n.note ?? "",
            location: n.location ?? "",
            deadline: n.deadline ? String(n.deadline).slice(0, 10) : "",
            from_field: n.from_field || "Dr. Zahir Aalam",
            from_designation: n.from_designation || "Dean (TP&IL)",
            notice_type: n.notice_type || "Placement",
            status: n.status || "PUBLISHED",
            batch: n.batch || raw.batch || "2027",
          },
          job_offers: loadedOffers,
        });

        setManualNoticeEdits({
          subject: Boolean(n.subject),
          intro: Boolean(n.intro),
          about: Boolean(n.about),
          to: Boolean(n.to),
          eligibility_criteria: false,
          skill_required: false,
        });
      } catch (err: any) {
        if (!cancelled) {
          const msg = extractApiError(
            err,
            "Failed to load placement company details."
          );
          setErrorBanner(msg);
          toast.error(msg);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadCompany();
    return () => {
      cancelled = true;
    };
  }, [isEdit, companyId]);

  const handleScalarChange = (
    name: keyof Omit<FormDataType, "notice" | "job_offers" | "selected_departments">,
    value: string | boolean
  ) => {
    setFormData((prev) => {
      const next = { ...prev, [name]: value } as FormDataType;

      if (name === "name" && typeof value === "string") {
        const companyLabel = value.trim();
        const batchLabel = next.batch || "2027";
        next.notice = {
          ...next.notice,
          subject: manualNoticeEdits.subject
            ? next.notice.subject
            : companyLabel
            ? `Campus Recruitment Drive - ${companyLabel} for ${batchLabel} Batch`
            : "",
          intro: manualNoticeEdits.intro
            ? next.notice.intro
            : companyLabel
            ? `All eligible and interested students of ${batchLabel} batch are hereby informed that ${companyLabel} is conducting a campus recruitment drive.`
            : "",
          about: manualNoticeEdits.about
            ? next.notice.about
            : companyLabel
            ? `${companyLabel} is a leading organization offering career opportunities for graduating students.`
            : "",
        };
      }

      if (name === "batch" && typeof value === "string") {
        next.notice = {
          ...next.notice,
          batch: value,
          to: manualNoticeEdits.to
            ? next.notice.to
            : `All Concerned Students of ${value} Batch`,
          subject:
            !manualNoticeEdits.subject && next.name.trim()
              ? `Campus Recruitment Drive - ${next.name.trim()} for ${value} Batch`
              : next.notice.subject,
          intro:
            !manualNoticeEdits.intro && next.name.trim()
              ? `All eligible and interested students of ${value} batch are hereby informed that ${next.name.trim()} is conducting a campus recruitment drive.`
              : next.notice.intro,
        };
      }

      return next;
    });
  };

  const handleNoticeChange = (field: keyof NoticeType, value: string) => {
    if (
      field === "subject" ||
      field === "intro" ||
      field === "about" ||
      field === "to" ||
      field === "eligibility_criteria" ||
      field === "skill_required"
    ) {
      setManualNoticeEdits((prev) => ({
        ...prev,
        [field]:
          field === "eligibility_criteria" || field === "skill_required"
            ? Boolean(value.trim())
            : true,
      }));
    }
    setFormData((prev) => ({
      ...prev,
      notice: {
        ...prev.notice,
        [field]: value,
      },
    }));
  };

  const handleToggleDepartment = (dept: string) => {
    setFormData((prev) => {
      const exists = prev.selected_departments.includes(dept);
      const selected_departments = exists
        ? prev.selected_departments.filter((d) => d !== dept)
        : [...prev.selected_departments, dept];
      return { ...prev, selected_departments };
    });
  };

  const handleOfferChange = (
    index: number,
    field: keyof JobOffer,
    value: string
  ) => {
    setFormData((prev) => ({
      ...prev,
      job_offers: prev.job_offers.map((offer, i) =>
        i === index ? { ...offer, [field]: value } : offer
      ),
    }));
  };

  const handleAddOffer = () => {
    setFormData((prev) => ({
      ...prev,
      job_offers: [...prev.job_offers, { role: "", salary: "", skills: "" }],
    }));
  };

  const handleRemoveOffer = (index: number) => {
    setFormData((prev) => {
      if (prev.job_offers.length <= 1) return prev;
      return {
        ...prev,
        job_offers: prev.job_offers.filter((_, i) => i !== index),
      };
    });
  };

  const availableDepartments = useMemo(() => {
    const merged = new Set<string>(TCET_DEPARTMENTS);
    formData.selected_departments.forEach((d) => {
      if (d) merged.add(d);
    });
    return Array.from(merged);
  }, [formData.selected_departments]);

  const availableBatches = useMemo(() => {
    const set = new Set<string>(BATCH_OPTIONS);
    if (formData.batch) set.add(formData.batch);
    return Array.from(set).sort();
  }, [formData.batch]);

  const availableDomains = useMemo(() => {
    const defaults = [
      { value: "IT", label: "IT / Software" },
      { value: "core", label: "Core Engineering" },
      { value: "FinTech", label: "FinTech / Analytics" },
      { value: "Consulting", label: "Consulting / Management" },
    ];
    if (
      formData.domain &&
      !defaults.some((d) => d.value === formData.domain)
    ) {
      defaults.unshift({ value: formData.domain, label: formData.domain });
    }
    return defaults;
  }, [formData.domain]);

  const derivedEligibility = useMemo(() => {
    const parts: string[] = [];
    const depts =
      formData.departments === "all"
        ? `All Eligible Departments (${formData.batch || "2027"} Batch)`
        : formData.selected_departments.length > 0
        ? `Branches: ${formData.selected_departments.join(", ")} (${formData.batch || "2027"} Batch)`
        : `Selected Departments (${formData.batch || "2027"} Batch)`;
    parts.push(depts);
    if (formData.min_tenth_marks) parts.push(`10th: ${formData.min_tenth_marks}%+`);
    if (formData.min_higher_secondary_marks)
      parts.push(`12th / Diploma: ${formData.min_higher_secondary_marks}%+`);
    if (formData.min_cgpa) parts.push(`Min CGPA: ${formData.min_cgpa}`);
    parts.push(
      formData.accepted_kt ? "Active KT Allowed" : "No Live / Active Backlogs"
    );
    return parts.join("\n");
  }, [
    formData.departments,
    formData.selected_departments,
    formData.batch,
    formData.min_tenth_marks,
    formData.min_higher_secondary_marks,
    formData.min_cgpa,
    formData.accepted_kt,
  ]);

  const derivedSkills = useMemo(() => {
    const tokens = formData.job_offers
      .map((o) => o.skills.trim())
      .filter(Boolean);
    return tokens.join(", ");
  }, [formData.job_offers]);

  const noticePreviewData: NoticeData = useMemo(() => {
    const validOffers = formData.job_offers.filter(
      (o) => o.role.trim() || o.salary.trim() || o.skills.trim()
    );
    const offerType = formData.is_aedp_or_pli
      ? "PLI"
      : formData.is_aedp_or_ojt
      ? "OJT"
      : "Regular";

    const tableData: NoticeTableRow[] =
      validOffers.length > 0
        ? validOffers.map((o) => ({
            type: offerType,
            salary: formatOfferSalary(o.salary),
            position: o.role.trim() || "Not specified",
          }))
        : [
            {
              type: offerType,
              salary: "As per company norms",
              position: "Graduate Trainee",
            },
          ];

    return {
      srNo:
        formData.notice.sr_no ||
        `TCET/T&P/OFF/${new Date().getFullYear()}/PL-001`,
      to:
        formData.notice.to ||
        `All Concerned Students of ${formData.batch || "2027"} Batch`,
      subject:
        formData.notice.subject ||
        (formData.name
          ? `Campus Recruitment Drive - ${formData.name}`
          : "Campus Recruitment Drive"),
      date: formData.notice.date || todayIso(),
      intro:
        formData.notice.intro ||
        (formData.name
          ? `All eligible students are informed about the upcoming placement drive by ${formData.name}.`
          : "All eligible students are hereby informed of the upcoming campus placement opportunity."),
      eligibility_criteria:
        (manualNoticeEdits.eligibility_criteria
          ? formData.notice.eligibility_criteria?.trim()
          : "") || derivedEligibility,
      about: formData.notice.about || "",
      skill_required:
        (manualNoticeEdits.skill_required
          ? formData.notice.skill_required?.trim()
          : "") || derivedSkills || "",
      Walk_in_interview: formData.notice.walk_in_interview || "",
      Company_registration_Link:
        formData.notice.company_registration_link || "",
      Note: formData.notice.note || "",
      From: formData.notice.from_field || "Dr. Zahir Aalam",
      From_designation: formData.notice.from_designation || "Dean (TP&IL)",
      location: formData.notice.location || "",
      deadline: formData.notice.deadline || "",
      tableData,
    };
  }, [
    formData,
    derivedEligibility,
    derivedSkills,
  ]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorBanner("");

    if (!formData.name.trim()) {
      const msg = "Company Name is required.";
      setErrorBanner(msg);
      toast.error(msg);
      return;
    }
    if (!formData.batch.trim()) {
      const msg = "Please select a passing Batch.";
      setErrorBanner(msg);
      toast.error(msg);
      return;
    }
    if (
      formData.departments === "select" &&
      formData.selected_departments.length === 0
    ) {
      const msg = "Please select at least one department or switch to All Departments.";
      setErrorBanner(msg);
      toast.error(msg);
      return;
    }

    const cleanedOffers = formData.job_offers
      .filter((o) => o.role.trim() || o.salary.trim() || o.skills.trim())
      .map((o) => ({
        role: o.role.trim(),
        salary: o.salary.trim(),
        skills: o.skills.trim(),
      }));

    const offerType = formData.is_aedp_or_pli
      ? "PLI"
      : formData.is_aedp_or_ojt
      ? "OJT"
      : "Regular";

    const rolesPayload = JSON.stringify(
      cleanedOffers.map((o) => ({
        type: offerType,
        salary: formatOfferSalary(o.salary),
        position: o.role || "Not specified",
      }))
    );

    const payload = {
      name: formData.name.trim(),
      batch: formData.batch.trim(),
      min_tenth_marks: String(formData.min_tenth_marks ?? "0").trim() || "0",
      min_higher_secondary_marks:
        String(formData.min_higher_secondary_marks ?? "0").trim() || "0",
      min_cgpa: String(formData.min_cgpa ?? "0").trim() || "0",
      accepted_kt: Boolean(formData.accepted_kt),
      domain: formData.domain || "IT",
      departments: formData.departments || "all",
      is_aedp_or_pli: Boolean(formData.is_aedp_or_pli),
      is_aedp_or_ojt: Boolean(formData.is_aedp_or_ojt),
      selected_departments:
        formData.departments === "all" ? [] : formData.selected_departments,
      notice: {
        sr_no:
          formData.notice.sr_no?.trim() ||
          `TCET/T&P/OFF/${new Date().getFullYear()}/PL-001`,
        to:
          formData.notice.to?.trim() ||
          `All Concerned Students of ${formData.batch} Batch`,
        subject:
          formData.notice.subject.trim() ||
          `Campus Recruitment Drive - ${formData.name.trim()}`,
        date: formData.notice.date || todayIso(),
        intro: formData.notice.intro.trim(),
        eligibility_criteria:
          (manualNoticeEdits.eligibility_criteria
            ? formData.notice.eligibility_criteria?.trim()
            : "") || derivedEligibility,
        roles: rolesPayload,
        about: formData.notice.about.trim(),
        skill_required:
          (manualNoticeEdits.skill_required
            ? formData.notice.skill_required?.trim()
            : "") || derivedSkills,
        walk_in_interview: formData.notice.walk_in_interview?.trim() || "",
        company_registration_link:
          formData.notice.company_registration_link.trim(),
        note: formData.notice.note.trim(),
        location: formData.notice.location.trim(),
        deadline: formData.notice.deadline ? formData.notice.deadline : null,
        from_field: formData.notice.from_field?.trim() || "Dr. Zahir Aalam",
        from_designation:
          formData.notice.from_designation?.trim() || "Dean (TP&IL)",
        notice_type: "Placement",
        status: formData.notice.status || "PUBLISHED",
        batch: formData.batch.trim(),
      },
      job_offers: cleanedOffers,
    };

    setSubmitting(true);
    try {
      if (isEdit && companyId) {
        await api.put(`/api/staff/placement/company/${companyId}/`, payload);
        toast.success(`Updated ${payload.name} successfully.`);
      } else {
        await api.post("/api/staff/placement/company/", payload);
        toast.success(`Registered ${payload.name} successfully.`);
      }
      navigate("/staff/placement_companies");
    } catch (err: any) {
      const msg = extractApiError(
        err,
        isEdit
          ? "Failed to update placement company."
          : "Failed to register placement company."
      );
      setErrorBanner(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteCompany = async () => {
    if (!companyId) return;
    setDeleting(true);
    try {
      await api.delete(`/api/staff/placement/company/${companyId}/`);
      toast.success(`Deleted ${formData.name || "company"} successfully.`);
      setDeleteDialogOpen(false);
      navigate("/staff/placement_companies");
    } catch (err: any) {
      toast.error(extractApiError(err, "Failed to delete company."));
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <Container maxWidth="xl" sx={{ py: 6, textAlign: "center" }}>
        <CircularProgress size={36} sx={{ color: "#153f74", mb: 2 }} />
        <Typography variant="body2" color="text.secondary">
          Loading placement company details...
        </Typography>
      </Container>
    );
  }

  return (
    <Container
      maxWidth="xl"
      sx={{
        py: 3,
        px: { xs: 1.5, sm: 2.5, md: 3 },
        width: "100%",
        maxWidth: "100%",
        boxSizing: "border-box",
      }}
    >
      {/* Top Institutional Header Card */}
      <Paper
        elevation={0}
        sx={{
          p: { xs: 2, sm: 2.5 },
          mb: 2.5,
          borderRadius: 3,
          border: "1px solid #e2e8f0",
          bgcolor: "#ffffff",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
          <Button
            variant="outlined"
            size="small"
            startIcon={<ArrowLeft size={15} />}
            onClick={() => navigate("/staff/placement_companies")}
            sx={{
              borderColor: "#d4d4d8",
              color: "#18181b",
              bgcolor: "#ffffff",
              "&:hover": { bgcolor: "#f4f4f5", borderColor: "#a1a1aa" },
              textTransform: "none",
              borderRadius: 1.5,
              fontWeight: 500,
            }}
          >
            Back
          </Button>
          <Typography
            variant="h6"
            sx={{ fontWeight: 700, color: "#18181b", lineHeight: 1.25 }}
          >
            {isEdit
              ? `Edit Placement Company${formData.name ? ` — ${formData.name}` : ""}`
              : "Register Placement Company"}
          </Typography>
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <Chip
            label={`Batch ${formData.batch || "2027"}`}
            size="small"
            sx={{
              bgcolor: "#f4f4f5",
              color: "#18181b",
              fontWeight: 600,
              border: "1px solid #e4e4e7",
            }}
          />
          {isEdit && companyId && (
            <Button
              variant="outlined"
              color="error"
              size="small"
              startIcon={<Trash2 size={15} />}
              onClick={() => setDeleteDialogOpen(true)}
              sx={{ textTransform: "none", borderRadius: 1.5, fontWeight: 600 }}
            >
              Delete
            </Button>
          )}
          <Button
            variant="outlined"
            size="small"
            startIcon={<Printer size={15} />}
            onClick={() => reactPrintFn()}
            sx={{
              borderColor: "#d4d4d8",
              color: "#18181b",
              bgcolor: "#ffffff",
              "&:hover": { bgcolor: "#f4f4f5", borderColor: "#a1a1aa" },
              textTransform: "none",
              borderRadius: 1.5,
              fontWeight: 500,
            }}
          >
            Print Notice
          </Button>
          <Button
            variant="outlined"
            size="small"
            startIcon={
              submitting ? (
                <CircularProgress size={14} color="inherit" />
              ) : (
                <Save size={15} />
              )
            }
            onClick={() => handleSubmit()}
            disabled={submitting}
            sx={{
              bgcolor: "#ffffff",
              color: "#0f172a",
              borderColor: "#cbd5e1",
              "&:hover": { bgcolor: "#f8fafc", borderColor: "#94a3b8" },
              textTransform: "none",
              borderRadius: 1.5,
              fontWeight: 600,
              px: 2.2,
              boxShadow: "none",
            }}
          >
            {submitting
              ? "Saving..."
              : isEdit
              ? "Save Changes"
              : "Register Company"}
          </Button>
        </Box>
      </Paper>

      {errorBanner && (
        <Alert
          severity="error"
          onClose={() => setErrorBanner("")}
          sx={{ mb: 2.5, borderRadius: 2 }}
        >
          {errorBanner}
        </Alert>
      )}

      {/* Split-screen Editor (45%) + Official Live Preview (55%) */}
      <Grid container spacing={2}>
        <Grid item xs={12} md={5.4} sx={{ minWidth: 0 }}>
          <Paper
            component="form"
            onSubmit={handleSubmit}
            elevation={0}
            sx={{
              p: { xs: 2, sm: 3 },
              mb: 4,
              borderRadius: 2,
              border: "1px solid #e4e4e7",
              bgcolor: "#ffffff",
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            {/* Section A: Company & Drive Details */}
            <Typography
              variant="subtitle2"
              sx={{
                fontWeight: 700,
                color: "#18181b",
                mb: 2,
              }}
            >
              Company &amp; Drive Profile
            </Typography>

            <Grid container spacing={2} sx={{ mb: 2.5 }}>
              <Grid item xs={12} sm={7}>
                <TextField
                  label="Company Name"
                  value={formData.name}
                  onChange={(e) => handleScalarChange("name", e.target.value)}
                  fullWidth
                  size="small"
                  required
                  placeholder="e.g. Infosys Limited"
                />
              </Grid>
              <Grid item xs={12} sm={5}>
                <FormControl fullWidth size="small" required>
                  <InputLabel>Passing Batch</InputLabel>
                  <Select
                    label="Passing Batch"
                    value={formData.batch}
                    onChange={(e) =>
                      handleScalarChange("batch", String(e.target.value))
                    }
                  >
                    {availableBatches.map((b) => (
                      <MenuItem key={b} value={b}>
                        Batch {b}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Grid>
              <Grid item xs={12} sm={6}>
                <FormControl fullWidth size="small">
                  <InputLabel>Domain</InputLabel>
                  <Select
                    label="Domain"
                    value={formData.domain}
                    onChange={(e) =>
                      handleScalarChange("domain", String(e.target.value))
                    }
                  >
                    {availableDomains.map((d) => (
                      <MenuItem key={d.value} value={d.value}>
                        {d.label}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Grid>
              <Grid item xs={12} sm={6}>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    height: "100%",
                    flexWrap: "wrap",
                  }}
                >
                  <FormControlLabel
                    control={
                      <Checkbox
                        size="small"
                        checked={formData.is_aedp_or_pli}
                        onChange={(e) =>
                          handleScalarChange("is_aedp_or_pli", e.target.checked)
                        }
                      />
                    }
                    label={<Typography variant="body2">PLI / AEDP</Typography>}
                  />
                  <FormControlLabel
                    control={
                      <Checkbox
                        size="small"
                        checked={formData.is_aedp_or_ojt}
                        onChange={(e) =>
                          handleScalarChange("is_aedp_or_ojt", e.target.checked)
                        }
                      />
                    }
                    label={<Typography variant="body2">OJT</Typography>}
                  />
                </Box>
              </Grid>
            </Grid>

            <Divider sx={{ my: 2.5 }} />

            {/* Section B: Eligibility & TCET Departments */}
            <Typography
              variant="subtitle2"
              sx={{
                fontWeight: 700,
                color: "#18181b",
                mb: 2,
              }}
            >
              Academic Eligibility &amp; Target Departments
            </Typography>

            <Grid container spacing={2} sx={{ mb: 2 }}>
              <Grid item xs={12} sm={4}>
                <TextField
                  label="Min 10th (%)"
                  type="number"
                  inputProps={{ step: "0.01", min: 0, max: 100 }}
                  value={formData.min_tenth_marks}
                  onChange={(e) =>
                    handleScalarChange("min_tenth_marks", e.target.value)
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField
                  label="Min 12th / Diploma (%)"
                  type="number"
                  inputProps={{ step: "0.01", min: 0, max: 100 }}
                  value={formData.min_higher_secondary_marks}
                  onChange={(e) =>
                    handleScalarChange(
                      "min_higher_secondary_marks",
                      e.target.value
                    )
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField
                  label="Min CGPA"
                  type="number"
                  inputProps={{ step: "0.01", min: 0, max: 10 }}
                  value={formData.min_cgpa}
                  onChange={(e) =>
                    handleScalarChange("min_cgpa", e.target.value)
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <FormControl fullWidth size="small">
                  <InputLabel>Eligible Branches</InputLabel>
                  <Select
                    label="Eligible Branches"
                    value={formData.departments}
                    onChange={(e) => {
                      const val = String(e.target.value);
                      setFormData((prev) => ({
                        ...prev,
                        departments: val,
                        selected_departments:
                          val === "all" ? [] : prev.selected_departments,
                      }));
                    }}
                  >
                    <MenuItem value="all">All Departments</MenuItem>
                    <MenuItem value="select">Specific Departments</MenuItem>
                  </Select>
                </FormControl>
              </Grid>
              <Grid item xs={12} sm={6} sx={{ display: "flex", alignItems: "center" }}>
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={formData.accepted_kt}
                      onChange={(e) =>
                        handleScalarChange("accepted_kt", e.target.checked)
                      }
                    />
                  }
                  label={<Typography variant="body2">Accept Active KT</Typography>}
                />
              </Grid>

              {formData.departments === "select" && (
                <Grid item xs={12}>
                  <Box
                    sx={{
                      p: 1.5,
                      borderRadius: 2,
                      border: "1px solid #e2e8f0",
                      bgcolor: "#ffffff",
                    }}
                  >
                    <Typography
                      variant="caption"
                      sx={{ fontWeight: 700, color: "#475569", display: "block", mb: 1 }}
                    >
                      Select Eligible TCET Departments
                    </Typography>
                    <Grid container spacing={0.5}>
                      {availableDepartments.map((dept) => (
                        <Grid item xs={6} sm={4} key={dept}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                size="small"
                                checked={formData.selected_departments.includes(
                                  dept
                                )}
                                onChange={() => handleToggleDepartment(dept)}
                              />
                            }
                            label={
                              <Typography variant="caption" sx={{ fontWeight: 600 }}>
                                {dept}
                              </Typography>
                            }
                          />
                        </Grid>
                      ))}
                    </Grid>
                  </Box>
                </Grid>
              )}
            </Grid>

            <Divider sx={{ my: 2.5 }} />

            {/* Section C: Job Offers */}
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                mb: 1.5,
              }}
            >
              <Typography
                variant="subtitle2"
                sx={{
                  fontWeight: 700,
                  color: "#18181b",
                }}
              >
                Roles &amp; Package Details
              </Typography>
              <Button
                size="small"
                variant="outlined"
                startIcon={<Plus size={14} />}
                onClick={handleAddOffer}
                sx={{
                  borderColor: "#d4d4d8",
                  color: "#18181b",
                  bgcolor: "#ffffff",
                  "&:hover": { bgcolor: "#f4f4f5", borderColor: "#a1a1aa" },
                  textTransform: "none",
                  borderRadius: 1.5,
                  fontSize: "12px",
                  fontWeight: 600,
                }}
              >
                Add Role
              </Button>
            </Box>

            <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, mb: 2 }}>
              {formData.job_offers.map((offer, index) => (
                <Box
                  key={index}
                  sx={{
                    p: 1.5,
                    borderRadius: 2,
                    border: "1px solid #e2e8f0",
                    bgcolor: "#ffffff",
                  }}
                >
                  <Grid container spacing={1.5} alignItems="center">
                    <Grid item xs={12} sm={5}>
                      <TextField
                        label="Job Role / Designation"
                        value={offer.role}
                        onChange={(e) =>
                          handleOfferChange(index, "role", e.target.value)
                        }
                        fullWidth
                        size="small"
                        placeholder="e.g. Software Engineer"
                      />
                    </Grid>
                    <Grid item xs={12} sm={3.5}>
                      <TextField
                        label="Package / CTC"
                        value={offer.salary}
                        onChange={(e) =>
                          handleOfferChange(index, "salary", e.target.value)
                        }
                        fullWidth
                        size="small"
                        placeholder="e.g. 6.5 LPA"
                      />
                    </Grid>
                    <Grid item xs={10} sm={2.5}>
                      <TextField
                        label="Skills"
                        value={offer.skills}
                        onChange={(e) =>
                          handleOfferChange(index, "skills", e.target.value)
                        }
                        fullWidth
                        size="small"
                        placeholder="Java, SQL"
                      />
                    </Grid>
                    <Grid item xs={2} sm={1} sx={{ textAlign: "right" }}>
                      <IconButton
                        size="small"
                        color="error"
                        onClick={() => handleRemoveOffer(index)}
                        disabled={formData.job_offers.length <= 1}
                        title="Remove role"
                      >
                        <Trash2 size={15} />
                      </IconButton>
                    </Grid>
                  </Grid>
                </Box>
              ))}
            </Box>

            <Divider sx={{ my: 2.5 }} />

            {/* Section D: Official Notice Details (Synced live to Notice component) */}
            <Typography
              variant="subtitle2"
              sx={{
                fontWeight: 700,
                color: "#18181b",
                mb: 2,
              }}
            >
              Official Placement Notice Fields
            </Typography>

            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Serial Number (Sr. No)"
                  value={formData.notice.sr_no || ""}
                  onChange={(e) => handleNoticeChange("sr_no", e.target.value)}
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Notice Date"
                  type="date"
                  value={formData.notice.date}
                  onChange={(e) => handleNoticeChange("date", e.target.value)}
                  fullWidth
                  size="small"
                  InputLabelProps={{ shrink: true }}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Recipient (To)"
                  value={formData.notice.to || ""}
                  onChange={(e) => handleNoticeChange("to", e.target.value)}
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Registration Deadline"
                  type="date"
                  value={formData.notice.deadline}
                  onChange={(e) =>
                    handleNoticeChange("deadline", e.target.value)
                  }
                  fullWidth
                  size="small"
                  InputLabelProps={{ shrink: true }}
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="Subject"
                  value={formData.notice.subject}
                  onChange={(e) =>
                    handleNoticeChange("subject", e.target.value)
                  }
                  fullWidth
                  size="small"
                  placeholder="Campus Recruitment Drive - ..."
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="Introduction Paragraph"
                  value={formData.notice.intro}
                  onChange={(e) => handleNoticeChange("intro", e.target.value)}
                  fullWidth
                  multiline
                  rows={2}
                  size="small"
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="Eligibility Criteria Override (optional)"
                  value={
                    manualNoticeEdits.eligibility_criteria
                      ? formData.notice.eligibility_criteria || ""
                      : derivedEligibility
                  }
                  onChange={(e) =>
                    handleNoticeChange("eligibility_criteria", e.target.value)
                  }
                  fullWidth
                  multiline
                  rows={2}
                  size="small"
                  placeholder={derivedEligibility.replace(/\n/g, " | ")}
                  helperText={
                    manualNoticeEdits.eligibility_criteria ? (
                      <span>
                        Custom override active.{" "}
                        <button
                          type="button"
                          onClick={() => {
                            setManualNoticeEdits((prev) => ({
                              ...prev,
                              eligibility_criteria: false,
                            }));
                            setFormData((prev) => ({
                              ...prev,
                              notice: { ...prev.notice, eligibility_criteria: "" },
                            }));
                          }}
                          className="text-[#153f74] underline font-medium"
                        >
                          Sync from Academic Eligibility
                        </button>
                      </span>
                    ) : (
                      "Auto-synced from Academic Eligibility & Target Departments above (edit to override)"
                    )
                  }
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="About Company"
                  value={formData.notice.about}
                  onChange={(e) => handleNoticeChange("about", e.target.value)}
                  fullWidth
                  multiline
                  rows={2}
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Drive Location / Mode"
                  value={formData.notice.location}
                  onChange={(e) =>
                    handleNoticeChange("location", e.target.value)
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Skills Summary Override"
                  value={formData.notice.skill_required || ""}
                  onChange={(e) =>
                    handleNoticeChange("skill_required", e.target.value)
                  }
                  fullWidth
                  size="small"
                  placeholder={derivedSkills || "e.g. Python, SQL, React"}
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="Company Registration Link"
                  value={formData.notice.company_registration_link}
                  onChange={(e) =>
                    handleNoticeChange(
                      "company_registration_link",
                      e.target.value
                    )
                  }
                  fullWidth
                  size="small"
                  placeholder="https://..."
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Selection / Walk-in Details"
                  value={formData.notice.walk_in_interview || ""}
                  onChange={(e) =>
                    handleNoticeChange("walk_in_interview", e.target.value)
                  }
                  fullWidth
                  size="small"
                  placeholder="Aptitude Test + Technical Interview"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Special Note"
                  value={formData.notice.note}
                  onChange={(e) => handleNoticeChange("note", e.target.value)}
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Signatory Name (From)"
                  value={formData.notice.from_field || ""}
                  onChange={(e) =>
                    handleNoticeChange("from_field", e.target.value)
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Signatory Designation"
                  value={formData.notice.from_designation || ""}
                  onChange={(e) =>
                    handleNoticeChange("from_designation", e.target.value)
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
            </Grid>

            <Box
              sx={{
                mt: 3,
                pt: 2,
                borderTop: "1px solid #e2e8f0",
                display: "flex",
                justifyContent: "flex-end",
                gap: 1.5,
              }}
            >
              <Button
                variant="outlined"
                onClick={() => navigate("/staff/placement_companies")}
                sx={{
                  textTransform: "none",
                  borderRadius: 1.5,
                  color: "#18181b",
                  borderColor: "#d4d4d8",
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="outlined"
                disabled={submitting}
                startIcon={
                  submitting ? (
                    <CircularProgress size={16} color="inherit" />
                  ) : (
                    <Save size={16} />
                  )
                }
                sx={{
                  bgcolor: "#ffffff",
                  color: "#0f172a",
                  borderColor: "#cbd5e1",
                  "&:hover": { bgcolor: "#f8fafc", borderColor: "#94a3b8" },
                  textTransform: "none",
                  borderRadius: 1.5,
                  fontWeight: 600,
                  px: 3,
                  boxShadow: "none",
                }}
              >
                {submitting
                  ? "Saving..."
                  : isEdit
                  ? "Update Company & Notice"
                  : "Register Company & Notice"}
              </Button>
            </Box>
          </Paper>
        </Grid>

        {/* Right Column: Official Live TCET Notice Preview */}
        <Grid item xs={12} md={6.6} sx={{ minWidth: 0 }}>
          <LiveInstitutionalPreview
            saving={submitting}
            saveLabel={isEdit ? "Update Company" : "Register Company"}
            neutralButtons={true}
            onSaveDraft={() => handleSubmit()}
            onPrint={() => reactPrintFn()}
          >
            <Notice formData={noticePreviewData} ref={contentRef} isPlacement={true} />
          </LiveInstitutionalPreview>
        </Grid>
      </Grid>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteDialogOpen}
        onClose={() => !deleting && setDeleteDialogOpen(false)}
      >
        <DialogTitle sx={{ fontWeight: 700, color: "#0f172a" }}>
          Delete Placement Company?
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to delete{" "}
            <strong>{formData.name || "this company"}</strong> (Batch{" "}
            {formData.batch})? This removes the company record, associated job
            offers, and student application tracking data.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            onClick={() => setDeleteDialogOpen(false)}
            disabled={deleting}
            sx={{ textTransform: "none" }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleDeleteCompany}
            disabled={deleting}
            sx={{ textTransform: "none" }}
          >
            {deleting ? "Deleting..." : "Delete Company"}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
};

export default PlacementCompanyEditor;
