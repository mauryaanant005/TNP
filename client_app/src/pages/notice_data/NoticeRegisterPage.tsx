import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  FileText,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  Checkbox,
  FormControlLabel,
  Popover,
  Skeleton,
} from "@mui/material";
import { api } from "@/lib/api";
import toast from "react-hot-toast";
import NoticePdfViewerDialog, { downloadStoredNoticePdf } from "./NoticePdfViewerDialog";
import RegisterDetailDrawer from "./RegisterDetailDrawer";
import {
  DutyChartRecord,
  InfrastructureRecord,
  InternshipRecord,
  OverviewResponse,
  PaginatedResponse,
  PlacementRecord,
  RegisterSlug,
  TrainingRecord,
} from "./types";

interface ColumnDef<T> {
  key: string;
  label: string;
  sortKey?: string;
  defaultVisible?: boolean;
  minWidth?: number;
  render: (row: T) => React.ReactNode;
}

interface RegisterConfig {
  title: string;
  subtitle: string;
  searchPlaceholder: string;
  hasBatch?: boolean;
  hasDept?: boolean;
  columns: ColumnDef<Record<string, unknown>>[];
}

const STATUS_STYLE: Record<string, { bg: string; color: string }> = {
  PUBLISHED: { bg: "#dcfce7", color: "#166534" },
  CANCELLED: { bg: "#fee2e2", color: "#991b1b" },
  CLOSED: { bg: "#e2e8f0", color: "#334155" },
  ARCHIVED: { bg: "#f1f5f9", color: "#475569" },
};

function statusBadge(value: string) {
  const style = STATUS_STYLE[value] || { bg: "#f1f5f9", color: "#475569" };
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: "4px",
        fontSize: "11px",
        fontWeight: 600,
        backgroundColor: style.bg,
        color: style.color,
        whiteSpace: "nowrap",
      }}
    >
      {value || "—"}
    </span>
  );
}

function joinList(items: unknown, limit = 3): string {
  if (!Array.isArray(items) || items.length === 0) return "—";
  const clean = items.map(String).filter(Boolean);
  if (clean.length <= limit) return clean.join(", ");
  return `${clean.slice(0, limit).join(", ")} +${clean.length - limit}`;
}

function fmtDate(val: unknown): string {
  if (!val || typeof val !== "string") return "—";
  return val;
}

const REGISTER_CONFIGS: Record<RegisterSlug, RegisterConfig> = {
  placement: {
    title: "Placement Register",
    subtitle: "Structured historical record of placement opportunities announced through notices.",
    searchPlaceholder: "Search company, serial no., role, skill, or location...",
    hasBatch: true,
    hasDept: true,
    columns: [
      {
        key: "serial_number",
        label: "Serial No.",
        sortKey: "serial_number",
        minWidth: 130,
        render: (raw) => {
          const r = raw as unknown as PlacementRecord;
          return <span style={{ fontFamily: "monospace", fontSize: "12px" }}>{r.serial_number || `#${r.notice}`}</span>;
        },
      },
      {
        key: "company_name",
        label: "Company",
        sortKey: "company_name",
        minWidth: 170,
        render: (raw) => {
          const r = raw as unknown as PlacementRecord;
          return <span style={{ fontWeight: 600, color: "#0f172a" }}>{r.company_name || "—"}</span>;
        },
      },
      {
        key: "job_profiles",
        label: "Job Profile(s)",
        minWidth: 200,
        render: (raw) => {
          const r = raw as unknown as PlacementRecord;
          const active = (r.job_profiles || []).filter((p) => p.is_active);
          if (active.length === 0) return "—";
          return (
            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              {active.slice(0, 2).map((p) => (
                <span key={p.id} style={{ fontSize: "12px" }}>{p.job_profile}</span>
              ))}
              {active.length > 2 && (
                <span style={{ fontSize: "11px", color: "#64748b" }}>+{active.length - 2} more</span>
              )}
            </div>
          );
        },
      },
      {
        key: "ctc",
        label: "CTC",
        minWidth: 130,
        render: (raw) => {
          const r = raw as unknown as PlacementRecord;
          const active = (r.job_profiles || []).filter((p) => p.is_active);
          const vals = Array.from(new Set(active.map((p) => p.ctc_raw).filter(Boolean)));
          return vals.length > 0 ? vals.slice(0, 2).join(" / ") : "Not specified";
        },
      },
      {
        key: "batch_labels",
        label: "Batch(es)",
        minWidth: 110,
        render: (raw) => joinList((raw as unknown as PlacementRecord).batch_labels),
      },
      {
        key: "department_labels",
        label: "Departments",
        minWidth: 140,
        render: (raw) => joinList((raw as unknown as PlacementRecord).department_labels),
      },
      {
        key: "job_location",
        label: "Location",
        defaultVisible: false,
        minWidth: 130,
        render: (raw) => (raw as unknown as PlacementRecord).job_location || "—",
      },
      {
        key: "notice_date",
        label: "Notice Date",
        sortKey: "notice_date",
        minWidth: 110,
        render: (raw) => fmtDate((raw as unknown as PlacementRecord).notice_date),
      },
      {
        key: "registration_deadline",
        label: "Deadline",
        sortKey: "registration_deadline",
        minWidth: 110,
        render: (raw) => fmtDate((raw as unknown as PlacementRecord).registration_deadline),
      },
      {
        key: "created_by_name",
        label: "Created By",
        minWidth: 140,
        render: (raw) => {
          const r = raw as unknown as PlacementRecord;
          return r.created_by_name || r.created_by_email || "—";
        },
      },
      {
        key: "status",
        label: "Status",
        sortKey: "status",
        minWidth: 100,
        render: (raw) => statusBadge((raw as unknown as PlacementRecord).status),
      },
    ],
  },
  internship: {
    title: "Internship Register",
    subtitle: "Internship opportunities and stipends (tracked separately from full-time placement CTC).",
    searchPlaceholder: "Search company, role, domain, skill, or serial no...",
    hasBatch: true,
    hasDept: true,
    columns: [
      {
        key: "serial_number",
        label: "Serial No.",
        sortKey: "serial_number",
        minWidth: 130,
        render: (raw) => {
          const r = raw as unknown as InternshipRecord;
          return <span style={{ fontFamily: "monospace", fontSize: "12px" }}>{r.serial_number || `#${r.notice}`}</span>;
        },
      },
      {
        key: "company_name",
        label: "Company",
        sortKey: "company_name",
        minWidth: 170,
        render: (raw) => {
          const r = raw as unknown as InternshipRecord;
          return <span style={{ fontWeight: 600 }}>{r.company_name || "—"}</span>;
        },
      },
      {
        key: "role_offers",
        label: "Role(s)",
        minWidth: 190,
        render: (raw) => {
          const active = ((raw as unknown as InternshipRecord).role_offers || []).filter((o) => o.is_active);
          if (active.length === 0) return "—";
          return (
            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              {active.slice(0, 2).map((o) => (
                <span key={o.id} style={{ fontSize: "12px" }}>{o.role_title}</span>
              ))}
              {active.length > 2 && <span style={{ fontSize: "11px", color: "#64748b" }}>+{active.length - 2} more</span>}
            </div>
          );
        },
      },
      {
        key: "stipend",
        label: "Stipend",
        minWidth: 130,
        render: (raw) => {
          const active = ((raw as unknown as InternshipRecord).role_offers || []).filter((o) => o.is_active);
          const vals = Array.from(new Set(active.map((o) => o.stipend_raw).filter(Boolean)));
          return vals.length > 0 ? vals.slice(0, 2).join(" / ") : "Not specified";
        },
      },
      {
        key: "duration",
        label: "Duration",
        minWidth: 100,
        render: (raw) => (raw as unknown as InternshipRecord).duration || "—",
      },
      {
        key: "work_mode",
        label: "Mode",
        defaultVisible: false,
        minWidth: 100,
        render: (raw) => (raw as unknown as InternshipRecord).work_mode || "—",
      },
      {
        key: "batch_labels",
        label: "Batch(es)",
        minWidth: 110,
        render: (raw) => joinList((raw as unknown as InternshipRecord).batch_labels),
      },
      {
        key: "department_labels",
        label: "Departments",
        minWidth: 130,
        render: (raw) => joinList((raw as unknown as InternshipRecord).department_labels),
      },
      {
        key: "notice_date",
        label: "Notice Date",
        sortKey: "notice_date",
        minWidth: 110,
        render: (raw) => fmtDate((raw as unknown as InternshipRecord).notice_date),
      },
      {
        key: "registration_deadline",
        label: "Deadline",
        sortKey: "registration_deadline",
        minWidth: 110,
        render: (raw) => fmtDate((raw as unknown as InternshipRecord).registration_deadline),
      },
      {
        key: "created_by_name",
        label: "Created By",
        minWidth: 140,
        render: (raw) => {
          const r = raw as unknown as InternshipRecord;
          return r.created_by_name || r.created_by_email || "—";
        },
      },
      {
        key: "status",
        label: "Status",
        sortKey: "status",
        minWidth: 100,
        render: (raw) => statusBadge((raw as unknown as InternshipRecord).status),
      },
    ],
  },
  training: {
    title: "Training Register",
    subtitle: "Institutional training programs, workshops, and pre-placement sessions announced via notices.",
    searchPlaceholder: "Search program name, organiser, domain, or serial no...",
    hasBatch: true,
    hasDept: true,
    columns: [
      {
        key: "serial_number",
        label: "Serial No.",
        minWidth: 130,
        render: (raw) => {
          const r = raw as unknown as TrainingRecord;
          return <span style={{ fontFamily: "monospace", fontSize: "12px" }}>{r.serial_number || `#${r.notice}`}</span>;
        },
      },
      {
        key: "program_name",
        label: "Program Name",
        sortKey: "program_name",
        minWidth: 220,
        render: (raw) => {
          const r = raw as unknown as TrainingRecord;
          return <span style={{ fontWeight: 600 }}>{r.program_name || r.notice_subject || "—"}</span>;
        },
      },
      {
        key: "training_category",
        label: "Category",
        minWidth: 120,
        render: (raw) => (raw as unknown as TrainingRecord).training_category || "—",
      },
      {
        key: "trainer_organization",
        label: "Trainer / Org",
        minWidth: 150,
        render: (raw) => (raw as unknown as TrainingRecord).trainer_organization || "—",
      },
      {
        key: "training_mode",
        label: "Mode / Venue",
        minWidth: 130,
        render: (raw) => {
          const r = raw as unknown as TrainingRecord;
          return r.training_mode || r.venue_platform || "—";
        },
      },
      {
        key: "batch_labels",
        label: "Batch(es)",
        minWidth: 110,
        render: (raw) => joinList((raw as unknown as TrainingRecord).batch_labels),
      },
      {
        key: "department_labels",
        label: "Departments",
        minWidth: 130,
        render: (raw) => joinList((raw as unknown as TrainingRecord).department_labels),
      },
      {
        key: "start_date",
        label: "Start Date",
        sortKey: "start_date",
        minWidth: 110,
        render: (raw) => fmtDate((raw as unknown as TrainingRecord).start_date),
      },
      {
        key: "notice_date",
        label: "Notice Date",
        sortKey: "notice_date",
        defaultVisible: false,
        minWidth: 110,
        render: (raw) => fmtDate((raw as unknown as TrainingRecord).notice_date),
      },
      {
        key: "created_by_name",
        label: "Created By",
        minWidth: 140,
        render: (raw) => {
          const r = raw as unknown as TrainingRecord;
          return r.created_by_name || r.created_by_email || "—";
        },
      },
      {
        key: "status",
        label: "Status",
        sortKey: "status",
        minWidth: 100,
        render: (raw) => statusBadge((raw as unknown as TrainingRecord).status),
      },
    ],
  },
  infrastructure: {
    title: "Infrastructure Register",
    subtitle: "Venue allocations, lab requirements, and institutional facility notices.",
    searchPlaceholder: "Search title, venue, description, or serial no...",
    hasDept: true,
    columns: [
      {
        key: "serial_number",
        label: "Serial No.",
        minWidth: 130,
        render: (raw) => {
          const r = raw as unknown as InfrastructureRecord;
          return <span style={{ fontFamily: "monospace", fontSize: "12px" }}>{r.serial_number || `#${r.notice}`}</span>;
        },
      },
      {
        key: "notice_title",
        label: "Title",
        sortKey: "notice_title",
        minWidth: 230,
        render: (raw) => {
          const r = raw as unknown as InfrastructureRecord;
          return <span style={{ fontWeight: 600 }}>{r.notice_title || r.notice_subject || "—"}</span>;
        },
      },
      {
        key: "infra_category",
        label: "Category",
        sortKey: "infra_category",
        minWidth: 130,
        render: (raw) => (raw as unknown as InfrastructureRecord).infra_category || "—",
      },
      {
        key: "department_code",
        label: "Department",
        minWidth: 100,
        render: (raw) => (raw as unknown as InfrastructureRecord).department_code || "—",
      },
      {
        key: "location_venue",
        label: "Venue",
        minWidth: 150,
        render: (raw) => (raw as unknown as InfrastructureRecord).location_venue || "—",
      },
      {
        key: "items",
        label: "Items",
        minWidth: 90,
        render: (raw) => {
          const active = ((raw as unknown as InfrastructureRecord).items || []).filter((i) => i.is_active);
          return active.length;
        },
      },
      {
        key: "responsible_person",
        label: "Responsible",
        defaultVisible: false,
        minWidth: 140,
        render: (raw) => (raw as unknown as InfrastructureRecord).responsible_person || "—",
      },
      {
        key: "notice_date",
        label: "Notice Date",
        sortKey: "notice_date",
        minWidth: 110,
        render: (raw) => fmtDate((raw as unknown as InfrastructureRecord).notice_date),
      },
      {
        key: "created_by_name",
        label: "Created By",
        minWidth: 140,
        render: (raw) => {
          const r = raw as unknown as InfrastructureRecord;
          return r.created_by_name || r.created_by_email || "—";
        },
      },
      {
        key: "status",
        label: "Status",
        sortKey: "status",
        minWidth: 100,
        render: (raw) => statusBadge((raw as unknown as InfrastructureRecord).status),
      },
    ],
  },
  "duty-chart": {
    title: "Duty Chart Register",
    subtitle: "Faculty and staff duty assignments linked to published duty charts.",
    searchPlaceholder: "Search title, location, faculty name, or serial no...",
    hasDept: true,
    columns: [
      {
        key: "serial_number",
        label: "Serial No.",
        minWidth: 130,
        render: (raw) => {
          const r = raw as unknown as DutyChartRecord;
          return <span style={{ fontFamily: "monospace", fontSize: "12px" }}>{r.serial_number || `#${r.notice}`}</span>;
        },
      },
      {
        key: "title",
        label: "Title",
        sortKey: "title",
        minWidth: 230,
        render: (raw) => {
          const r = raw as unknown as DutyChartRecord;
          return <span style={{ fontWeight: 600 }}>{r.title || r.notice_subject || "—"}</span>;
        },
      },
      {
        key: "location",
        label: "Location",
        minWidth: 140,
        render: (raw) => (raw as unknown as DutyChartRecord).location || "—",
      },
      {
        key: "event_dates",
        label: "Event Date(s)",
        minWidth: 150,
        render: (raw) => joinList((raw as unknown as DutyChartRecord).event_dates, 2),
      },
      {
        key: "assignments",
        label: "Assigned Faculty",
        minWidth: 200,
        render: (raw) => {
          const active = ((raw as unknown as DutyChartRecord).assignments || []).filter((a) => a.is_active);
          if (active.length === 0) return "—";
          const names = Array.from(new Set(active.map((a) => a.faculty_name).filter(Boolean)));
          return `${names.length} faculty · ${names.slice(0, 2).join(", ")}${names.length > 2 ? "…" : ""}`;
        },
      },
      {
        key: "notice_date",
        label: "Notice Date",
        sortKey: "notice_date",
        minWidth: 110,
        render: (raw) => fmtDate((raw as unknown as DutyChartRecord).notice_date),
      },
      {
        key: "created_by_name",
        label: "Created By",
        minWidth: 140,
        render: (raw) => {
          const r = raw as unknown as DutyChartRecord;
          return r.created_by_name || r.created_by_email || "—";
        },
      },
      {
        key: "status",
        label: "Status",
        sortKey: "status",
        minWidth: 100,
        render: (raw) => statusBadge((raw as unknown as DutyChartRecord).status),
      },
    ],
  },
};

interface NoticeRegisterPageProps {
  slug: RegisterSlug;
}

const DEFAULT_FILTERS = {
  q: "",
  academic_session: "",
  batch: "",
  department: "",
  status: "ALL",
  date_from: "",
  date_to: "",
  is_paid: "",
  mode: "",
  infra_category: "",
  faculty: "",
  job_profile: "",
};

const NoticeRegisterPage: React.FC<NoticeRegisterPageProps> = ({ slug }) => {
  const config = REGISTER_CONFIGS[slug];
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [debouncedQ, setDebouncedQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [ordering, setOrdering] = useState("-notice_date");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [pdfPreview, setPdfPreview] = useState<{ id: number; title: string } | null>(null);
  const [colAnchor, setColAnchor] = useState<HTMLButtonElement | null>(null);
  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>({});
  const [exportingFmt, setExportingFmt] = useState<"xlsx" | "csv" | null>(null);

  const allColumns = useMemo<ColumnDef<Record<string, unknown>>[]>(() => {
    const pdfColumn: ColumnDef<Record<string, unknown>> = {
      key: "pdf_copy",
      label: "Notice PDF",
      minWidth: 135,
      render: (raw) => {
        const id = Number(raw.id);
        const srNo = String(raw.serial_number || "");
        const title = String(
          raw.company_name || raw.program_name || raw.notice_title || raw.title || raw.notice_subject || `Notice #${raw.notice || id}`
        );
        const displayTitle = srNo ? `${srNo} — ${title}` : title;
        return (
          <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPdfPreview({ id, title: displayTitle });
              }}
              title="View stored Notice PDF copy"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: "3px 8px",
                borderRadius: "4px",
                border: "1px solid #153f74",
                backgroundColor: "#eef4fb",
                color: "#153f74",
                fontSize: "11px",
                fontWeight: 600,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              <FileText size={12} /> View PDF
            </button>
            <button
              type="button"
              aria-label="Download stored Notice PDF"
              title="Download stored Notice PDF copy"
              onClick={async (e) => {
                e.stopPropagation();
                try {
                  await downloadStoredNoticePdf(slug, id, `${(srNo || title).replace(/\s+/g, "_")}.pdf`);
                } catch {
                  toast.error("Failed to download Notice PDF.");
                }
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "4px 6px",
                borderRadius: "4px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                color: "#334155",
                cursor: "pointer",
              }}
            >
              <Download size={12} />
            </button>
          </div>
        );
      },
    };
    return [...config.columns, pdfColumn];
  }, [config.columns, slug]);

  const handleExport = async (fmt: "xlsx" | "csv") => {
    try {
      setExportingFmt(fmt);
      const exportParams: Record<string, string | number> = { ...queryParams, export_format: fmt };
      delete exportParams.page;
      delete exportParams.page_size;
      const res = await api.get(`/api/notice-data/registers/${slug}/export/`, {
        params: exportParams,
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `tcet_${slug.replace("-", "_")}_register.${fmt}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error(`Failed to export ${fmt.toUpperCase()} file.`);
    } finally {
      setExportingFmt(null);
    }
  };

  // Reset per-register view state when switching tabs
  useEffect(() => {
    setFilters(DEFAULT_FILTERS);
    setDebouncedQ("");
    setPage(1);
    setOrdering("-notice_date");
    setSelectedId(null);
    const defaults: Record<string, boolean> = {};
    REGISTER_CONFIGS[slug].columns.forEach((c) => {
      defaults[c.key] = c.defaultVisible !== false;
    });
    defaults.pdf_copy = true;
    setVisibleCols(defaults);
  }, [slug]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(filters.q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [filters.q]);

  const { data: overviewData } = useQuery<OverviewResponse>({
    queryKey: ["notice-data", "overview", "filter-opts"],
    queryFn: async () => {
      const res = await api.get("/api/notice-data/overview/");
      return res.data;
    },
    staleTime: 60_000,
  });

  const queryParams = useMemo(() => {
    const p: Record<string, string | number> = {
      page,
      page_size: pageSize,
      ordering,
    };
    if (debouncedQ) p.q = debouncedQ;
    if (filters.academic_session) p.academic_session = filters.academic_session;
    if (filters.batch && config.hasBatch) p.batch = filters.batch;
    if (filters.department && config.hasDept) p.department = filters.department;
    if (filters.status && filters.status !== "ALL") p.status = filters.status;
    if (filters.date_from) p.date_from = filters.date_from;
    if (filters.date_to) p.date_to = filters.date_to;
    if (slug === "internship" && filters.is_paid) p.is_paid = filters.is_paid;
    if (slug === "training" && filters.mode) p.mode = filters.mode;
    if (slug === "infrastructure" && filters.infra_category) p.infra_category = filters.infra_category;
    if (slug === "duty-chart" && filters.faculty) p.faculty = filters.faculty;
    if (slug === "placement" && filters.job_profile) p.job_profile = filters.job_profile;
    return p;
  }, [page, pageSize, ordering, debouncedQ, filters, config.hasBatch, config.hasDept, slug]);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<PaginatedResponse<Record<string, unknown>>>({
    queryKey: ["notice-data", "register", slug, queryParams],
    queryFn: async () => {
      const res = await api.get(`/api/notice-data/registers/${slug}/`, { params: queryParams });
      return res.data;
    },
  });

  const activeColumns = allColumns.filter((c) => visibleCols[c.key] !== false);

  const toggleSort = (sortKey?: string) => {
    if (!sortKey) return;
    setPage(1);
    setOrdering((prev) => {
      if (prev === sortKey) return `-${sortKey}`;
      if (prev === `-${sortKey}`) return sortKey;
      return `-${sortKey}`;
    });
  };

  const activeChips = useMemo(() => {
    const chips: { key: keyof typeof DEFAULT_FILTERS; label: string }[] = [];
    if (filters.q.trim()) chips.push({ key: "q", label: `Search: ${filters.q.trim()}` });
    if (filters.academic_session) chips.push({ key: "academic_session", label: `AY: ${filters.academic_session}` });
    if (filters.batch) chips.push({ key: "batch", label: `Batch: ${filters.batch}` });
    if (filters.department) chips.push({ key: "department", label: `Dept: ${filters.department}` });
    if (filters.status && filters.status !== "ALL") chips.push({ key: "status", label: `Status: ${filters.status}` });
    if (filters.date_from) chips.push({ key: "date_from", label: `From: ${filters.date_from}` });
    if (filters.date_to) chips.push({ key: "date_to", label: `To: ${filters.date_to}` });
    if (filters.is_paid) chips.push({ key: "is_paid", label: filters.is_paid === "true" ? "Paid Only" : "Unpaid Only" });
    if (filters.mode) chips.push({ key: "mode", label: `Mode: ${filters.mode}` });
    if (filters.infra_category) chips.push({ key: "infra_category", label: `Category: ${filters.infra_category}` });
    if (filters.faculty) chips.push({ key: "faculty", label: `Faculty: ${filters.faculty}` });
    if (filters.job_profile) chips.push({ key: "job_profile", label: `Profile: ${filters.job_profile}` });
    return chips;
  }, [filters]);

  const clearFilter = (key: keyof typeof DEFAULT_FILTERS) => {
    setPage(1);
    setFilters((prev) => ({ ...prev, [key]: key === "status" ? "ALL" : "" }));
  };

  const clearAllFilters = () => {
    setPage(1);
    setFilters(DEFAULT_FILTERS);
    setDebouncedQ("");
  };

  const errStatus = (error as { response?: { status?: number } })?.response?.status;
  const errMsg =
    errStatus === 403
      ? "You do not have permission to view this register."
      : "Failed to load register records.";

  const opts = overviewData?.filter_options;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* Header row */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: "12px",
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: "20px", fontWeight: 600, color: "#0f172a" }}>
            {config.title}
          </h2>
          <p style={{ margin: "2px 0 0", fontSize: "13px", color: "#64748b" }}>
            {config.subtitle}
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "12px", color: "#64748b" }}>
          <span>
            <strong style={{ color: "#0f172a" }}>{data?.count ?? 0}</strong> record{(data?.count ?? 0) === 1 ? "" : "s"}
          </span>
          {data?.last_synced_at && (
            <span>
              &middot; Synced {new Date(data.last_synced_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            style={secondaryBtnStyle}
            title="Refresh records"
          >
            <RefreshCw size={13} /> Refresh
          </button>
          <button
            type="button"
            onClick={(e) => setColAnchor(e.currentTarget)}
            style={secondaryBtnStyle}
          >
            <Columns3 size={13} /> Columns
          </button>
          <button
            type="button"
            disabled={exportingFmt !== null}
            onClick={() => handleExport("csv")}
            style={secondaryBtnStyle}
          >
            <Download size={13} /> {exportingFmt === "csv" ? "Exporting..." : "CSV"}
          </button>
          <button
            type="button"
            disabled={exportingFmt !== null}
            onClick={() => handleExport("xlsx")}
            style={{
              ...secondaryBtnStyle,
              backgroundColor: "#153f74",
              borderColor: "#153f74",
              color: "#ffffff",
            }}
          >
            <Download size={13} /> {exportingFmt === "xlsx" ? "Exporting..." : "Excel"}
          </button>
        </div>
      </div>

      {/* Filter toolbar */}
      <section
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "8px",
          padding: "14px",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "10px",
            alignItems: "end",
          }}
        >
          <label style={{ ...labelStyle, gridColumn: "span 2" }}>
            Search
            <div style={{ position: "relative" }}>
              <Search
                size={14}
                style={{ position: "absolute", left: "9px", top: "50%", transform: "translateY(-50%)", color: "#64748b" }}
              />
              <input
                type="text"
                value={filters.q}
                placeholder={config.searchPlaceholder}
                onChange={(e) => setFilters((p) => ({ ...p, q: e.target.value }))}
                style={{ ...inputStyle, paddingLeft: "30px" }}
              />
            </div>
          </label>

          <label style={labelStyle}>
            Academic Year
            <select
              value={filters.academic_session}
              onChange={(e) => {
                setPage(1);
                setFilters((p) => ({ ...p, academic_session: e.target.value }));
              }}
              style={inputStyle}
            >
              <option value="">All Years</option>
              {(opts?.academic_sessions || []).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>

          {config.hasBatch && (
            <label style={labelStyle}>
              Batch
              <select
                value={filters.batch}
                onChange={(e) => {
                  setPage(1);
                  setFilters((p) => ({ ...p, batch: e.target.value }));
                }}
                style={inputStyle}
              >
                <option value="">All Batches</option>
                {(opts?.batches || []).map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </label>
          )}

          {config.hasDept && (
            <label style={labelStyle}>
              Department
              <select
                value={filters.department}
                onChange={(e) => {
                  setPage(1);
                  setFilters((p) => ({ ...p, department: e.target.value }));
                }}
                style={inputStyle}
              >
                <option value="">All Depts</option>
                {(opts?.departments || []).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </label>
          )}

          <label style={labelStyle}>
            Status
            <select
              value={filters.status}
              onChange={(e) => {
                setPage(1);
                setFilters((p) => ({ ...p, status: e.target.value }));
              }}
              style={inputStyle}
            >
              <option value="ALL">All Statuses</option>
              {(opts?.statuses || ["PUBLISHED", "CANCELLED", "CLOSED", "ARCHIVED"]).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>

          {slug === "placement" && (
            <label style={labelStyle}>
              Job Profile
              <input
                type="text"
                value={filters.job_profile}
                placeholder="e.g. Python Developer"
                onChange={(e) => {
                  setPage(1);
                  setFilters((p) => ({ ...p, job_profile: e.target.value }));
                }}
                style={inputStyle}
              />
            </label>
          )}

          {slug === "internship" && (
            <label style={labelStyle}>
              Compensation
              <select
                value={filters.is_paid}
                onChange={(e) => {
                  setPage(1);
                  setFilters((p) => ({ ...p, is_paid: e.target.value }));
                }}
                style={inputStyle}
              >
                <option value="">All</option>
                <option value="true">Paid Only</option>
                <option value="false">Unpaid Only</option>
              </select>
            </label>
          )}

          {slug === "training" && (
            <label style={labelStyle}>
              Mode
              <input
                type="text"
                value={filters.mode}
                placeholder="Online / Offline"
                onChange={(e) => {
                  setPage(1);
                  setFilters((p) => ({ ...p, mode: e.target.value }));
                }}
                style={inputStyle}
              />
            </label>
          )}

          {slug === "infrastructure" && (
            <label style={labelStyle}>
              Category
              <input
                type="text"
                value={filters.infra_category}
                placeholder="Lab / Auditorium..."
                onChange={(e) => {
                  setPage(1);
                  setFilters((p) => ({ ...p, infra_category: e.target.value }));
                }}
                style={inputStyle}
              />
            </label>
          )}

          {slug === "duty-chart" && (
            <label style={labelStyle}>
              Faculty Name
              <input
                type="text"
                value={filters.faculty}
                placeholder="Search faculty..."
                onChange={(e) => {
                  setPage(1);
                  setFilters((p) => ({ ...p, faculty: e.target.value }));
                }}
                style={inputStyle}
              />
            </label>
          )}

          <label style={labelStyle}>
            From Date
            <input
              type="date"
              value={filters.date_from}
              onChange={(e) => {
                setPage(1);
                setFilters((p) => ({ ...p, date_from: e.target.value }));
              }}
              style={inputStyle}
            />
          </label>

          <label style={labelStyle}>
            To Date
            <input
              type="date"
              value={filters.date_to}
              onChange={(e) => {
                setPage(1);
                setFilters((p) => ({ ...p, date_to: e.target.value }));
              }}
              style={inputStyle}
            />
          </label>
        </div>

        {activeChips.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
            {activeChips.map((chip) => (
              <span
                key={chip.key}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: "3px 8px",
                  borderRadius: "4px",
                  backgroundColor: "#eef4fb",
                  color: "#153f74",
                  border: "1px solid #d6e4f5",
                  fontSize: "12px",
                }}
              >
                {chip.label}
                <button
                  type="button"
                  aria-label={`Remove ${chip.label}`}
                  onClick={() => clearFilter(chip.key)}
                  style={{ border: "none", background: "transparent", color: "#153f74", cursor: "pointer", padding: 0, display: "inline-flex" }}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={clearAllFilters}
              style={{
                border: "none",
                background: "transparent",
                color: "#475569",
                fontSize: "12px",
                textDecoration: "underline",
                cursor: "pointer",
                marginLeft: "4px",
              }}
            >
              Clear all
            </button>
          </div>
        )}
      </section>

      {/* Data table */}
      <section
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "8px",
          overflow: "hidden",
        }}
      >
        {isError ? (
          <div style={{ padding: "40px 20px", textAlign: "center", color: "#991b1b" }}>
            <AlertCircle size={22} style={{ marginBottom: "8px" }} />
            <p style={{ margin: "0 0 12px", fontSize: "14px", fontWeight: 500 }}>{errMsg}</p>
            {errStatus !== 403 && (
              <button type="button" onClick={() => refetch()} style={secondaryBtnStyle}>
                Retry
              </button>
            )}
          </div>
        ) : (
          <div style={{ overflowX: "auto", maxHeight: "65vh" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr>
                  {activeColumns.map((col) => {
                    const isAsc = ordering === col.sortKey;
                    const isDesc = ordering === `-${col.sortKey}`;
                    return (
                      <th
                        key={col.key}
                        onClick={col.sortKey ? () => toggleSort(col.sortKey) : undefined}
                        style={{
                          position: "sticky",
                          top: 0,
                          zIndex: 1,
                          backgroundColor: "#f8fafc",
                          borderBottom: "1px solid #cbd5e1",
                          textAlign: "left",
                          padding: "10px 12px",
                          fontSize: "11px",
                          fontWeight: 600,
                          textTransform: "uppercase",
                          letterSpacing: "0.03em",
                          color: "#334155",
                          whiteSpace: "nowrap",
                          minWidth: col.minWidth,
                          cursor: col.sortKey ? "pointer" : "default",
                          userSelect: "none",
                        }}
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                          {col.label}
                          {col.sortKey && (
                            isAsc ? <ArrowUp size={12} color="#153f74" /> :
                            isDesc ? <ArrowDown size={12} color="#153f74" /> :
                            <ArrowUpDown size={11} color="#94a3b8" />
                          )}
                        </span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <tr key={idx}>
                      {activeColumns.map((col) => (
                        <td key={col.key} style={{ padding: "10px 12px", borderBottom: "1px solid #f1f5f9" }}>
                          <Skeleton variant="text" height={18} />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : (data?.results || []).length === 0 ? (
                  <tr>
                    <td
                      colSpan={Math.max(activeColumns.length, 1)}
                      style={{ padding: "48px 20px", textAlign: "center", color: "#64748b" }}
                    >
                      <p style={{ margin: 0, fontSize: "14px", fontWeight: 500, color: "#334155" }}>
                        No records found
                      </p>
                      <p style={{ margin: "4px 0 0", fontSize: "12px" }}>
                        Published notices in this category automatically appear here. Try adjusting your filters.
                      </p>
                    </td>
                  </tr>
                ) : (
                  (data?.results || []).map((row) => {
                    const rowId = Number(row.id);
                    return (
                      <tr
                        key={rowId}
                        onClick={() => setSelectedId(rowId)}
                        style={{
                          cursor: "pointer",
                          borderBottom: "1px solid #f1f5f9",
                          backgroundColor: selectedId === rowId ? "#eef4fb" : "#ffffff",
                        }}
                        onMouseEnter={(e) => {
                          if (selectedId !== rowId) e.currentTarget.style.backgroundColor = "#f8fafc";
                        }}
                        onMouseLeave={(e) => {
                          if (selectedId !== rowId) e.currentTarget.style.backgroundColor = "#ffffff";
                        }}
                      >
                        {activeColumns.map((col) => (
                          <td
                            key={col.key}
                            style={{
                              padding: "10px 12px",
                              color: "#1e293b",
                              verticalAlign: "top",
                            }}
                          >
                            {col.render(row)}
                          </td>
                        ))}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination footer */}
        {!isError && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "12px",
              padding: "10px 14px",
              borderTop: "1px solid #e2e8f0",
              backgroundColor: "#f8fafc",
              fontSize: "12px",
              color: "#475569",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span>Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                style={{ ...inputStyle, width: "auto", padding: "3px 6px", fontSize: "12px" }}
              >
                {[10, 25, 50, 100].map((sz) => (
                  <option key={sz} value={sz}>{sz}</option>
                ))}
              </select>
              <span>
                Page {data?.current_page ?? 1} of {Math.max(data?.total_pages ?? 1, 1)} ({data?.count ?? 0} total)
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(p - 1, 1))}
                style={{ ...secondaryBtnStyle, opacity: page <= 1 ? 0.5 : 1, cursor: page <= 1 ? "not-allowed" : "pointer" }}
              >
                <ChevronLeft size={13} /> Prev
              </button>
              <button
                type="button"
                disabled={page >= (data?.total_pages ?? 1)}
                onClick={() => setPage((p) => p + 1)}
                style={{
                  ...secondaryBtnStyle,
                  opacity: page >= (data?.total_pages ?? 1) ? 0.5 : 1,
                  cursor: page >= (data?.total_pages ?? 1) ? "not-allowed" : "pointer",
                }}
              >
                Next <ChevronRight size={13} />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Column visibility popover */}
      <Popover
        open={Boolean(colAnchor)}
        anchorEl={colAnchor}
        onClose={() => setColAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <div style={{ padding: "12px 14px", display: "flex", flexDirection: "column", minWidth: "200px" }}>
          <span style={{ fontSize: "12px", fontWeight: 600, color: "#0f172a", marginBottom: "6px" }}>
            Visible Columns
          </span>
          {allColumns.map((col) => (
            <FormControlLabel
              key={col.key}
              control={
                <Checkbox
                  size="small"
                  checked={visibleCols[col.key] !== false}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setVisibleCols((prev) => ({ ...prev, [col.key]: checked }));
                  }}
                />
              }
              label={<span style={{ fontSize: "13px" }}>{col.label}</span>}
            />
          ))}
        </div>
      </Popover>

      {/* Detail drawer */}
      <RegisterDetailDrawer
        open={selectedId !== null}
        onClose={() => setSelectedId(null)}
        slug={slug}
        recordId={selectedId}
      />

      {/* Stored Notice PDF Preview Modal */}
      <NoticePdfViewerDialog
        open={pdfPreview !== null}
        onClose={() => setPdfPreview(null)}
        slug={slug}
        recordId={pdfPreview?.id ?? null}
        title={pdfPreview?.title}
      />
    </div>
  );
};

const labelStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  fontSize: "11px",
  fontWeight: 600,
  color: "#475569",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "6px 8px",
  borderRadius: "6px",
  border: "1px solid #cbd5e1",
  fontSize: "13px",
  color: "#0f172a",
  backgroundColor: "#ffffff",
  boxSizing: "border-box",
};

const secondaryBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  padding: "6px 10px",
  borderRadius: "6px",
  border: "1px solid #cbd5e1",
  backgroundColor: "#ffffff",
  color: "#1e293b",
  fontSize: "12px",
  fontWeight: 500,
  cursor: "pointer",
};

export default NoticeRegisterPage;
