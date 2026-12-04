import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Copy,
  Download,
  MoreVertical,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import toast from "react-hot-toast";
import { apiFetch } from "@/lib/api";
import { SERVER_URL } from "@/constant";
import { getCookie } from "@/utils";
import {
  MasterCountMode,
  MasterSheetCohortCounts,
  MasterSheetRow,
  MasterSheetValidationIssue,
  PlacementReport,
  deriveMonthFromVisitDate,
  inferCategoryFromSalary,
  recomputeMasterSheetRealtime,
} from "./types";

interface Props {
  batch: string;
  program: string;
  companyNames: string[];
  loading: boolean;
  initialRows: MasterSheetRow[];
  initialCountMode: MasterCountMode;
  initialCohortCounts: MasterSheetCohortCounts;
  existsInDb: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSavedAndSynced: (payload: {
    report: PlacementReport;
    rows: MasterSheetRow[];
    countMode: MasterCountMode;
    cohortCounts: MasterSheetCohortCounts;
  }) => void;
}

type ColumnGroupKey = "all" | "student" | "placement" | "company";
type RowFilterKey = "all" | "selected" | "in_process" | "unplaced" | "opt_out" | "issues";

const CONSENT_OPTIONS = [
  "Placement",
  "Placement+AEDP/PLI",
  "Higher Studies",
  "Entrepreneurship",
  "Not Interested",
];

const STATUS_OPTIONS = [
  "Selected",
  "In Process",
  "Unplaced",
  "Not Selected",
  "Rejected",
  "Opt Out",
  "Ineligible",
];

const PLACEMENT_TYPES = [
  "Regular",
  "HackwithInfy",
  "AEDP",
  "PLI",
  "OJT",
  "Off-Campus",
];

const CATEGORY_OPTIONS = ["CAT-1", "CAT-2", "CAT-3"];

const NOTICE_MONTHS = [
  "",
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MNC_OPTIONS = ["", "MNCs", "Indian Company"];
const YES_NO_OPTIONS = ["", "Yes", "No"];

let clientSeq = 1;
const nextClientId = () => `ms_${Date.now()}_${clientSeq++}`;

const withClientIds = (list: MasterSheetRow[]): MasterSheetRow[] =>
  list.map((r, idx) => ({
    ...r,
    _clientId: r._clientId || nextClientId(),
    sr_no: idx + 1,
  }));

const createBlankRow = (
  kind: "student" | "drive",
  batch: string,
  program: string,
  srNo: number
): MasterSheetRow => ({
  id: null,
  _clientId: nextClientId(),
  sr_no: srNo,
  uid: "",
  roll_no: "",
  student_name: "",
  branch: program === "ALL" ? "" : program,
  division: "",
  batch,
  academic_year: "",
  consent: "Placement",
  opt_out: false,
  higher_studies: false,
  eligible: true,
  is_kt: false,
  is_blacklisted: false,
  cgpa: null,
  employer_name: "",
  employer_category: kind === "drive" ? "CAT-3" : "",
  placement_type: kind === "drive" ? "Regular" : "",
  placement_status: kind === "drive" ? "In Process" : "Unplaced",
  selected: kind === "drive" ? false : null,
  appeared: kind === "drive" ? 0 : null,
  salary_lpa: null,
  stipend_offered: "",
  visit_date: "",
  notice_month: "",
  num_offers: kind === "drive" ? 0 : null,
  dual_offer: false,
  campus_on_off: "ON",
  date_of_joining: null,
  first_visit_year: batch,
  mnc_status: "",
  criteria_yes_no: "",
  technical_yes_no: "",
  remark: "",
});

export const MasterSheetTab: React.FC<Props> = ({
  batch,
  program,
  companyNames,
  loading,
  initialRows,
  initialCountMode,
  initialCohortCounts,
  onDirtyChange,
  onSavedAndSynced,
}) => {
  const [rows, setRows] = useState<MasterSheetRow[]>(() => withClientIds(initialRows));
  const [countMode, setCountMode] = useState<MasterCountMode>(initialCountMode);
  const [manualCounts, setManualCounts] =
    useState<MasterSheetCohortCounts>(initialCohortCounts);
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const [colGroup, setColGroup] = useState<ColumnGroupKey>("all");
  const [rowFilter, setRowFilter] = useState<RowFilterKey>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [pageSize, setPageSize] = useState<number>(50);
  const [page, setPage] = useState<number>(1);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setRows(withClientIds(initialRows));
    setCountMode(initialCountMode);
    setManualCounts(initialCohortCounts);
    setIsDirty(false);
    onDirtyChange(false);
    setServerErrors([]);
    setPage(1);
    setRowFilter("all");
  }, [initialRows, initialCountMode, initialCohortCounts, batch, program]);

  useEffect(() => {
    const closeMenus = (e: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", closeMenus);
    return () => document.removeEventListener("mousedown", closeMenus);
  }, []);

  const markDirty = () => {
    if (!isDirty) {
      setIsDirty(true);
      onDirtyChange(true);
    }
    if (serverErrors.length > 0) setServerErrors([]);
  };

  const realtime = useMemo(
    () => recomputeMasterSheetRealtime(rows, program),
    [rows, program]
  );

  const effectiveCounts: MasterSheetCohortCounts = useMemo(() => {
    if (countMode === "auto") {
      return realtime.rowCounts;
    }
    const adm = Math.max(0, Number(manualCounts.admitted_final_year) || 0);
    const opt = Math.min(adm, Math.max(0, Number(manualCounts.opt_out) || 0));
    const intr = Math.max(0, adm - opt);
    const elig = Math.min(intr, Math.max(0, Number(manualCounts.eligible) || 0));
    const ne = Math.max(0, intr - elig);
    return {
      admitted_final_year: adm,
      opt_out: opt,
      interested: intr,
      eligible: elig,
      not_eligible: ne,
    };
  }, [countMode, manualCounts, realtime.rowCounts]);

  const errorIssues = useMemo(
    () => realtime.issues.filter((i) => i.severity === "error"),
    [realtime.issues]
  );

  const issuesByRowIndex = useMemo(() => {
    const map = new Map<number, MasterSheetValidationIssue[]>();
    for (const iss of realtime.issues) {
      const arr = map.get(iss.rowIndex) || [];
      arr.push(iss);
      map.set(iss.rowIndex, arr);
    }
    return map;
  }, [realtime.issues]);

  const employerSuggestions = useMemo(() => {
    const set = new Set<string>(companyNames);
    for (const r of realtime.normalizedRows) {
      if (r.employer_name.trim()) set.add(r.employer_name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [companyNames, realtime.normalizedRows]);

  const branchSuggestions = useMemo(() => {
    const base = program === "ALL" ? "MCA" : program;
    const set = new Set<string>([base, `${base}-A`, `${base}-B`, `${base}-C`]);
    for (const r of realtime.normalizedRows) {
      if (r.branch.trim()) set.add(r.branch.trim());
    }
    return Array.from(set).filter(Boolean);
  }, [program, realtime.normalizedRows]);

  const filteredIndexedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return realtime.normalizedRows
      .map((row, idx) => ({ row, idx }))
      .filter(({ row, idx }) => {
        if (q) {
          const hay = `${row.uid} ${row.roll_no} ${row.student_name} ${row.branch} ${row.employer_name} ${row.placement_status} ${row.remark}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (rowFilter === "selected") return row.placement_status === "Selected";
        if (rowFilter === "in_process") return row.placement_status === "In Process";
        if (rowFilter === "unplaced") {
          return row.placement_status === "Unplaced" || row.placement_status === "Not Selected";
        }
        if (rowFilter === "opt_out") return row.opt_out || row.higher_studies || !row.eligible;
        if (rowFilter === "issues") return issuesByRowIndex.has(idx);
        return true;
      });
  }, [realtime.normalizedRows, searchQuery, rowFilter, issuesByRowIndex]);

  const totalPages = pageSize <= 0 ? 1 : Math.max(1, Math.ceil(filteredIndexedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    if (pageSize <= 0) return filteredIndexedRows;
    const start = (safePage - 1) * pageSize;
    return filteredIndexedRows.slice(start, start + pageSize);
  }, [filteredIndexedRows, pageSize, safePage]);

  const rowCountsBreakdown = useMemo(() => {
    let selected = 0;
    let inProcess = 0;
    let unplaced = 0;
    let optOut = 0;
    for (const r of realtime.normalizedRows) {
      if (r.placement_status === "Selected") selected++;
      else if (r.placement_status === "In Process") inProcess++;
      else if (r.opt_out || r.higher_studies || !r.eligible) optOut++;
      else unplaced++;
    }
    return {
      all: realtime.normalizedRows.length,
      selected,
      inProcess,
      unplaced,
      optOut,
      issues: issuesByRowIndex.size,
    };
  }, [realtime.normalizedRows, issuesByRowIndex.size]);

  const updateRowCell = <K extends keyof MasterSheetRow>(
    rowIdx: number,
    field: K,
    value: MasterSheetRow[K]
  ) => {
    markDirty();
    setRows((prev) =>
      prev.map((row, i) => {
        if (i !== rowIdx) return row;
        const next: MasterSheetRow = { ...row, [field]: value };

        if (field === "consent") {
          const cLow = String(value || "").toLowerCase();
          const isHs = cLow.includes("higher");
          const isOpt =
            isHs ||
            cLow.includes("opt") ||
            cLow.includes("entrepreneur") ||
            cLow.includes("not interest");
          next.higher_studies = isHs;
          next.opt_out = isOpt;
          if (isOpt) {
            next.eligible = false;
            if (!next.employer_name) next.placement_status = "Opt Out";
          } else if (!next.is_kt && !next.is_blacklisted) {
            next.eligible = true;
            if (next.placement_status === "Opt Out") {
              next.placement_status = next.employer_name ? "In Process" : "Unplaced";
            }
          }
        }

        if (field === "opt_out" || field === "higher_studies") {
          if (field === "higher_studies" && value === true) {
            next.opt_out = true;
            if (!next.consent.toLowerCase().includes("higher")) {
              next.consent = "Higher Studies";
            }
          }
          if (next.opt_out || next.higher_studies) {
            next.eligible = false;
            if (!next.employer_name) next.placement_status = "Opt Out";
          } else if (!next.is_kt && !next.is_blacklisted) {
            next.eligible = true;
            if (next.consent === "Higher Studies" || next.consent === "Not Interested") {
              next.consent = "Placement";
            }
            if (next.placement_status === "Opt Out") {
              next.placement_status = next.employer_name ? "In Process" : "Unplaced";
            }
          }
        }

        if (field === "is_kt" || field === "is_blacklisted") {
          if (next.is_kt || next.is_blacklisted || next.opt_out) {
            next.eligible = false;
            if (!next.employer_name && !next.opt_out) {
              next.placement_status = "Ineligible";
            }
          } else {
            next.eligible = true;
            if (next.placement_status === "Ineligible") {
              next.placement_status = next.employer_name ? "In Process" : "Unplaced";
            }
          }
        }

        if (field === "salary_lpa") {
          const salNum = value === null ? null : Number(value);
          if (salNum != null && Number.isFinite(salNum) && salNum > 0 && salNum < 1000) {
            next.employer_category = inferCategoryFromSalary(salNum, next.employer_category);
          }
        }

        if (field === "placement_type") {
          if (value === "Off-Campus") {
            next.campus_on_off = "OFF";
          } else if (!next.campus_on_off) {
            next.campus_on_off = "ON";
          }
        }

        if (field === "placement_status") {
          next.selected = value === "Selected";
          if (value === "Selected" && (!next.num_offers || next.num_offers === 0)) {
            next.num_offers = 1;
          }
        }

        if (field === "employer_name") {
          const empTxt = String(value || "").trim();
          if (empTxt) {
            if (!next.employer_category) {
              next.employer_category = inferCategoryFromSalary(next.salary_lpa);
            }
            if (!next.placement_type) {
              next.placement_type = "Regular";
            }
            if (!next.placement_status || next.placement_status === "Unplaced") {
              next.placement_status = next.student_name || next.uid ? "Selected" : "In Process";
              next.selected = next.placement_status === "Selected";
            }
          } else if (next.placement_status === "Selected" || next.placement_status === "In Process") {
            next.placement_status = next.opt_out ? "Opt Out" : next.eligible ? "Unplaced" : "Ineligible";
            next.selected = null;
          }
        }

        if (field === "visit_date" && !next.notice_month) {
          const derived = deriveMonthFromVisitDate(String(value || ""));
          if (derived) next.notice_month = derived;
        }

        return next;
      })
    );
  };

  const handleApplyIssueFix = (issue: MasterSheetValidationIssue) => {
    markDirty();
    setRows((prev) =>
      prev.map((row, idx) => {
        if (idx !== issue.rowIndex) return row;
        if (issue.fixType === "convert_rupees_to_lpa" && row.salary_lpa != null) {
          const lpa = Number((row.salary_lpa / 100000).toFixed(2));
          return {
            ...row,
            salary_lpa: lpa,
            employer_category: inferCategoryFromSalary(lpa),
          };
        }
        if (issue.fixType === "align_branch" && program !== "ALL") {
          return {
            ...row,
            branch: row.division ? `${program}-${row.division}` : program,
          };
        }
        return row;
      })
    );
    toast.success("Fixed.");
  };

  const handleAddRow = (kind: "student" | "drive") => {
    markDirty();
    setAddMenuOpen(false);
    setRowFilter("all");
    setSearchQuery("");
    const newRow = createBlankRow(kind, batch, program, rows.length + 1);
    setRows((prev) => {
      const next = [...prev, newRow];
      if (pageSize > 0) {
        setPage(Math.max(1, Math.ceil(next.length / pageSize)));
      }
      return next;
    });
  };

  const handleCloneRow = (rowIdx: number) => {
    markDirty();
    setRows((prev) => {
      const src = prev[rowIdx];
      if (!src) return prev;
      const clone: MasterSheetRow = {
        ...src,
        id: null,
        _clientId: nextClientId(),
        employer_name: "",
        salary_lpa: null,
        placement_status: src.uid || src.student_name ? "Selected" : "In Process",
        selected: Boolean(src.uid || src.student_name),
      };
      const copy = [...prev];
      copy.splice(rowIdx + 1, 0, clone);
      return copy.map((r, i) => ({ ...r, sr_no: i + 1 }));
    });
    toast("Row duplicated below.");
  };

  const handleDeleteRow = (rowIdx: number) => {
    markDirty();
    setRows((prev) =>
      prev.filter((_, i) => i !== rowIdx).map((r, i) => ({ ...r, sr_no: i + 1 }))
    );
  };

  const handleDiscard = () => {
    setMoreMenuOpen(false);
    setRows(withClientIds(initialRows));
    setCountMode(initialCountMode);
    setManualCounts(initialCohortCounts);
    setIsDirty(false);
    onDirtyChange(false);
    setServerErrors([]);
    toast("Discarded unsaved changes.");
  };

  const handleSaveAll = async () => {
    if (errorIssues.length > 0) {
      setRowFilter("issues");
      setPage(1);
      toast.error(
        `Please fix ${errorIssues.length} highlighted error(s) before saving.`
      );
      return;
    }

    setSaving(true);
    setServerErrors([]);
    try {
      const payloadRows = realtime.normalizedRows.map(({ _clientId, ...rest }) => rest);
      const res = await apiFetch("/api/reports/master-sheet/save/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": getCookie("csrftoken") || "",
        },
        body: JSON.stringify({
          batch,
          program,
          count_mode: countMode,
          cohort_counts: effectiveCounts,
          rows: payloadRows,
        }),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (Array.isArray(body.validation_errors)) {
          setServerErrors(body.validation_errors);
          throw new Error(body.validation_errors[0] || "Validation failed.");
        }
        throw new Error(body.detail || `Failed to save (HTTP ${res.status})`);
      }

      setRows(withClientIds(body.rows || []));
      setCountMode(body.count_mode || countMode);
      setManualCounts(body.cohort_counts || effectiveCounts);
      setIsDirty(false);
      onDirtyChange(false);
      onSavedAndSynced({
        report: body.report,
        rows: body.rows || [],
        countMode: body.count_mode || countMode,
        cohortCounts: body.cohort_counts || effectiveCounts,
      });
      toast.success(`Saved & updated all ${program} (${batch}) reports.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  const handleExportMasterXlsx = async () => {
    setMoreMenuOpen(false);
    try {
      const url = `${SERVER_URL}/api/reports/master-sheet/export/?batch=${encodeURIComponent(
        batch
      )}&program=${encodeURIComponent(program)}`;
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error(`Export failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = `TCET_MasterSheet_${batch}_${program.replace(/[^\w.-]/g, "-")}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Download failed.");
    }
  };

  const showStudentCols = colGroup === "all" || colGroup === "student";
  const showPlacementCols = colGroup === "all" || colGroup === "placement";
  const showCompanyCols = colGroup === "all" || colGroup === "company";

  if (loading) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading {program} ({batch}) sheet...
      </div>
    );
  }

  return (
    <div className="space-y-3" ref={menuWrapRef}>
      <datalist id="ms-company-suggestions">
        {employerSuggestions.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <datalist id="ms-branch-suggestions">
        {branchSuggestions.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>

      {/* Single Clean Spreadsheet Card */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {/* Compact Action & Cohort Bar */}
        <div className="border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Search + Simple View Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search student, UID, company..."
                className="w-56 rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-800 focus:border-[#0059b3] focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter rows by status"
              value={rowFilter}
              onChange={(e) => {
                setRowFilter(e.target.value as RowFilterKey);
                setPage(1);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0059b3] focus:outline-none"
            >
              <option value="all">All Rows ({rowCountsBreakdown.all})</option>
              <option value="selected">Selected ({rowCountsBreakdown.selected})</option>
              <option value="in_process">In Process ({rowCountsBreakdown.inProcess})</option>
              <option value="unplaced">Unplaced / Not Sel ({rowCountsBreakdown.unplaced})</option>
              <option value="opt_out">Opt Out / Ineligible ({rowCountsBreakdown.optOut})</option>
              {rowCountsBreakdown.issues > 0 && (
                <option value="issues">Needs Attention ({rowCountsBreakdown.issues})</option>
              )}
            </select>

            <select
              aria-label="Column view preset"
              value={colGroup}
              onChange={(e) => setColGroup(e.target.value as ColumnGroupKey)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0059b3] focus:outline-none"
            >
              <option value="all">Columns: All Master Fields</option>
              <option value="student">Columns: Student &amp; Eligibility</option>
              <option value="placement">Columns: Placement &amp; Offers</option>
              <option value="company">Columns: Company Details</option>
            </select>
          </div>

          {/* Primary Actions: + Add Row, More menu, and ONE Save button */}
          <div className="flex flex-wrap items-center gap-2">
            {isDirty && (
              <span className="text-xs font-medium text-amber-700 mr-1">
                Unsaved changes
              </span>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setAddMenuOpen((v) => !v);
                  setMoreMenuOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5 text-[#0059b3]" />
                Add Row
              </button>
              {addMenuOpen && (
                <div className="absolute right-0 mt-1 w-48 rounded-md border border-slate-200 bg-white py-1 shadow-lg z-40">
                  <button
                    type="button"
                    onClick={() => handleAddRow("student")}
                    className="block w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                  >
                    + Student / Offer Row
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddRow("drive")}
                    className="block w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                  >
                    + Company Drive (In Process)
                  </button>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                aria-label="More sheet options"
                onClick={() => {
                  setMoreMenuOpen((v) => !v);
                  setAddMenuOpen(false);
                }}
                className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
              {moreMenuOpen && (
                <div className="absolute right-0 mt-1 w-48 rounded-md border border-slate-200 bg-white py-1 shadow-lg z-40">
                  <button
                    type="button"
                    onClick={handleExportMasterXlsx}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5 text-emerald-700" />
                    Download as .xlsx
                  </button>
                  {isDirty && (
                    <button
                      type="button"
                      onClick={handleDiscard}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-rose-700 hover:bg-rose-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Discard Unsaved Edits
                    </button>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleSaveAll}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#0059b3] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#153f74] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save & Update Reports"}
            </button>
          </div>
        </div>

        {/* Slim Cohort Totals & Live Summary Strip */}
        <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-2 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 text-xs text-slate-700">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-500">Admitted:</span>
              {countMode === "manual" ? (
                <input
                  type="number"
                  min={0}
                  value={manualCounts.admitted_final_year}
                  onChange={(e) => {
                    markDirty();
                    setManualCounts((p) => ({
                      ...p,
                      admitted_final_year: Math.max(0, Number(e.target.value) || 0),
                    }));
                  }}
                  className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center font-semibold text-slate-900"
                />
              ) : (
                <strong className="text-slate-900">{effectiveCounts.admitted_final_year}</strong>
              )}
            </label>

            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-500">Opt Out:</span>
              {countMode === "manual" ? (
                <input
                  type="number"
                  min={0}
                  max={effectiveCounts.admitted_final_year}
                  value={manualCounts.opt_out}
                  onChange={(e) => {
                    markDirty();
                    setManualCounts((p) => ({
                      ...p,
                      opt_out: Math.max(0, Number(e.target.value) || 0),
                    }));
                  }}
                  className="w-12 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center font-semibold text-slate-900"
                />
              ) : (
                <strong className="text-slate-900">{effectiveCounts.opt_out}</strong>
              )}
            </label>

            <span>
              <span className="text-slate-500">Interested:</span>{" "}
              <strong className="text-[#153f74]">{effectiveCounts.interested}</strong>
            </span>

            <label className="inline-flex items-center gap-1.5">
              <span className="text-slate-500">Eligible:</span>
              {countMode === "manual" ? (
                <input
                  type="number"
                  min={0}
                  max={effectiveCounts.interested}
                  value={manualCounts.eligible}
                  onChange={(e) => {
                    markDirty();
                    setManualCounts((p) => ({
                      ...p,
                      eligible: Math.max(0, Number(e.target.value) || 0),
                    }));
                  }}
                  className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center font-semibold text-slate-900"
                />
              ) : (
                <strong className="text-slate-900">{effectiveCounts.eligible}</strong>
              )}
            </label>

            <select
              aria-label="Cohort count calculation mode"
              value={countMode}
              onChange={(e) => {
                markDirty();
                setCountMode(e.target.value as MasterCountMode);
              }}
              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 focus:border-[#0059b3] focus:outline-none"
              title="Choose whether Admitted/Eligible totals come automatically from student rows or are entered as totals above"
            >
              <option value="auto">Totals: Auto from rows</option>
              <option value="manual">Totals: Manual entry</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-slate-600">
            <span>
              Placed: <strong className="text-slate-900">{realtime.uniquePlaced}</strong>{" "}
              ({realtime.totalOffers} offers)
            </span>
            <span>
              Companies: <strong className="text-slate-900">{realtime.companiesVisited}</strong>
            </span>
            {realtime.avgSalary != null && (
              <span>
                Avg: <strong className="text-slate-900">{realtime.avgSalary.toFixed(2)} LPA</strong>
              </span>
            )}
          </div>
        </div>

        {/* Issue / Error Notice — Only rendered when an issue actually exists */}
        {(serverErrors.length > 0 || realtime.issues.length > 0) && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              <span>
                {serverErrors[0] ||
                  `Row #${realtime.issues[0].srNo}: ${realtime.issues[0].message}`}
                {realtime.issues.length > 1 && ` (+${realtime.issues.length - 1} more)`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {realtime.issues[0]?.fixType && (
                <button
                  type="button"
                  onClick={() => handleApplyIssueFix(realtime.issues[0])}
                  className="rounded bg-amber-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-700"
                >
                  Auto-Fix
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setRowFilter(rowFilter === "issues" ? "all" : "issues");
                  setPage(1);
                }}
                className="underline text-[11px] font-semibold text-amber-900"
              >
                {rowFilter === "issues" ? "Show All" : "Show Flagged"}
              </button>
            </div>
          </div>
        )}

        {/* Clean Spreadsheet Table (Core Columns First so Everything Fits Naturally) */}
        <div className="overflow-x-auto max-h-[68vh]">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-semibold text-slate-700 border-b border-slate-300">
              <tr>
                <th className="border-r border-slate-200 px-2 py-2 text-center w-11">#</th>
                <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[125px]">
                  T&amp;P UID
                </th>
                <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[185px]">
                  Student Name
                </th>
                {showStudentCols && (
                  <>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[92px]">
                      Branch
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[130px]">
                      Consent
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[60px]">
                      Eligible
                    </th>
                  </>
                )}
                {(showPlacementCols || showCompanyCols) && (
                  <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[195px]">
                    Company / Employer
                  </th>
                )}
                {showPlacementCols && (
                  <>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[110px]">
                      Status
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[110px]">
                      Type
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-right min-w-[85px]">
                      Salary (LPA)
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[80px]">
                      Cat.
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[130px]">
                      Visit Date
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-right min-w-[74px]">
                      Appeared
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[88px]">
                      Stipend
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[98px]">
                      Month
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[68px]">
                      Campus
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-right min-w-[64px]">
                      Offers
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[54px]">
                      Dual
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[125px]">
                      Date of Joining
                    </th>
                  </>
                )}
                {showStudentCols && (
                  <>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[56px]">
                      Div
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[70px]">
                      Batch
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[82px]">
                      Roll No.
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[88px]">
                      Acad. Yr
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[62px]">
                      Opt Out
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[64px]">
                      H.Stud
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[50px]">
                      KT
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[58px]">
                      Blk
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-right min-w-[68px]">
                      CGPA
                    </th>
                  </>
                )}
                {showCompanyCols && (
                  <>
                    {!showPlacementCols && (
                      <>
                        <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[110px]">
                          Status
                        </th>
                        <th className="border-r border-slate-200 px-2 py-2 text-right min-w-[85px]">
                          Salary (LPA)
                        </th>
                        <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[130px]">
                          Visit Date
                        </th>
                        <th className="border-r border-slate-200 px-2 py-2 text-right min-w-[74px]">
                          Appeared
                        </th>
                      </>
                    )}
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[78px]">
                      1st Visit
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[120px]">
                      MNC / Indian
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[72px]">
                      Criteria
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[74px]">
                      Technical
                    </th>
                  </>
                )}
                <th className="border-r border-slate-200 px-2 py-2 text-left min-w-[140px]">
                  Remark
                </th>
                <th className="px-2 py-2 text-center min-w-[68px]">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200 bg-white">
              {pagedRows.length === 0 ? (
                <tr>
                  <td colSpan={34} className="px-4 py-10 text-center text-xs text-slate-500">
                    {rows.length === 0
                      ? `No rows yet for ${program} (${batch}). Click "Add Row" or "Upload Master DB".`
                      : "No matching rows."}
                  </td>
                </tr>
              ) : (
                pagedRows.map(({ row, idx }) => {
                  const rowIssues = issuesByRowIndex.get(idx) || [];
                  const hasError = rowIssues.some((x) => x.severity === "error");
                  const isDriveOnly = !row.uid.trim() && !row.student_name.trim();
                  const fieldIssue = (fld: string) => rowIssues.find((x) => x.field === fld);

                  return (
                    <tr
                      key={row._clientId || idx}
                      className={
                        hasError
                          ? "bg-rose-50/70"
                          : isDriveOnly
                          ? "bg-slate-50/50 hover:bg-slate-100/60"
                          : "hover:bg-blue-50/30"
                      }
                    >
                      <td
                        className="border-r border-slate-200 px-2 py-1 text-center font-mono text-slate-500"
                        title={rowIssues.map((x) => x.message).join(" | ") || undefined}
                      >
                        {row.sr_no}
                      </td>

                      <td className="border-r border-slate-200 px-1.5 py-1">
                        <input
                          type="text"
                          value={row.uid}
                          placeholder={isDriveOnly ? "Drive" : "UID"}
                          onChange={(e) => updateRowCell(idx, "uid", e.target.value)}
                          className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs font-mono focus:border-[#0059b3] focus:outline-none"
                        />
                      </td>

                      <td className="border-r border-slate-200 px-1.5 py-1">
                        <input
                          type="text"
                          value={row.student_name}
                          placeholder={isDriveOnly ? "(Company Drive)" : "Student Name"}
                          onChange={(e) => updateRowCell(idx, "student_name", e.target.value)}
                          className={`h-7 w-full rounded border px-1.5 text-xs focus:border-[#0059b3] focus:outline-none ${
                            fieldIssue("student_name")
                              ? "border-rose-500 bg-rose-50"
                              : "border-slate-200 bg-white"
                          }`}
                        />
                      </td>

                      {showStudentCols && (
                        <>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              list="ms-branch-suggestions"
                              value={row.branch}
                              onChange={(e) => updateRowCell(idx, "branch", e.target.value)}
                              className={`h-7 w-full rounded border px-1.5 text-xs focus:border-[#0059b3] focus:outline-none ${
                                fieldIssue("branch")
                                  ? "border-amber-500 bg-amber-50"
                                  : "border-slate-200 bg-white"
                              }`}
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.consent}
                              onChange={(e) => updateRowCell(idx, "consent", e.target.value)}
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs focus:border-[#0059b3] focus:outline-none"
                            >
                              {!CONSENT_OPTIONS.includes(row.consent) && row.consent && (
                                <option value={row.consent}>{row.consent}</option>
                              )}
                              {CONSENT_OPTIONS.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1 text-center">
                            <input
                              type="checkbox"
                              checked={row.eligible}
                              disabled={row.opt_out || row.is_kt || row.is_blacklisted}
                              onChange={(e) => updateRowCell(idx, "eligible", e.target.checked)}
                              className="h-4 w-4 accent-emerald-600 cursor-pointer disabled:opacity-50"
                            />
                          </td>
                        </>
                      )}

                      {(showPlacementCols || showCompanyCols) && (
                        <td className="border-r border-slate-200 px-1.5 py-1">
                          <input
                            type="text"
                            list="ms-company-suggestions"
                            value={row.employer_name}
                            placeholder="Company"
                            onChange={(e) => updateRowCell(idx, "employer_name", e.target.value)}
                            className={`h-7 w-full rounded border px-1.5 text-xs font-medium focus:border-[#0059b3] focus:outline-none ${
                              fieldIssue("employer_name")
                                ? "border-rose-500 bg-rose-50"
                                : "border-slate-200 bg-white"
                            }`}
                          />
                        </td>
                      )}

                      {showPlacementCols && (
                        <>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.placement_status}
                              onChange={(e) =>
                                updateRowCell(idx, "placement_status", e.target.value)
                              }
                              className={`h-7 w-full rounded border px-1 text-xs font-medium focus:border-[#0059b3] focus:outline-none ${
                                row.placement_status === "Selected"
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                  : row.placement_status === "In Process"
                                  ? "border-amber-300 bg-amber-50 text-amber-800"
                                  : "border-slate-200 bg-white text-slate-700"
                              }`}
                            >
                              {!STATUS_OPTIONS.includes(row.placement_status) &&
                                row.placement_status && (
                                  <option value={row.placement_status}>
                                    {row.placement_status}
                                  </option>
                                )}
                              {STATUS_OPTIONS.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.placement_type}
                              onChange={(e) =>
                                updateRowCell(idx, "placement_type", e.target.value)
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs focus:border-[#0059b3] focus:outline-none"
                            >
                              <option value="">—</option>
                              {PLACEMENT_TYPES.map((pt) => (
                                <option key={pt} value={pt}>
                                  {pt}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              value={row.salary_lpa ?? ""}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "salary_lpa",
                                  e.target.value === "" ? null : Number(e.target.value)
                                )
                              }
                              className={`h-7 w-full rounded border px-1.5 text-right text-xs font-mono focus:border-[#0059b3] focus:outline-none ${
                                fieldIssue("salary_lpa")
                                  ? "border-amber-500 bg-amber-50"
                                  : "border-slate-200 bg-white"
                              }`}
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.employer_category}
                              onChange={(e) =>
                                updateRowCell(idx, "employer_category", e.target.value)
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs focus:border-[#0059b3] focus:outline-none"
                            >
                              <option value="">—</option>
                              {CATEGORY_OPTIONS.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              value={row.visit_date}
                              placeholder="DD/MM/YYYY"
                              onChange={(e) => updateRowCell(idx, "visit_date", e.target.value)}
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="number"
                              min={0}
                              value={row.appeared ?? ""}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "appeared",
                                  e.target.value === ""
                                    ? null
                                    : Math.max(0, Number(e.target.value))
                                )
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-right text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              value={row.stipend_offered}
                              onChange={(e) =>
                                updateRowCell(idx, "stipend_offered", e.target.value)
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.notice_month}
                              onChange={(e) => updateRowCell(idx, "notice_month", e.target.value)}
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs focus:border-[#0059b3] focus:outline-none"
                            >
                              {!NOTICE_MONTHS.includes(row.notice_month) && row.notice_month && (
                                <option value={row.notice_month}>{row.notice_month}</option>
                              )}
                              {NOTICE_MONTHS.map((m) => (
                                <option key={m} value={m}>
                                  {m || "—"}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.campus_on_off}
                              onChange={(e) => updateRowCell(idx, "campus_on_off", e.target.value)}
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs focus:border-[#0059b3] focus:outline-none"
                            >
                              <option value="ON">ON</option>
                              <option value="OFF">OFF</option>
                            </select>
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="number"
                              min={0}
                              value={row.num_offers ?? ""}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "num_offers",
                                  e.target.value === ""
                                    ? null
                                    : Math.max(0, Number(e.target.value))
                                )
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-right text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1 text-center">
                            {row.dual_offer ? (
                              <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                                Dual
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="date"
                              value={row.date_of_joining || ""}
                              onChange={(e) =>
                                updateRowCell(idx, "date_of_joining", e.target.value || null)
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>
                        </>
                      )}

                      {showStudentCols && (
                        <>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              value={row.division}
                              maxLength={4}
                              onChange={(e) =>
                                updateRowCell(idx, "division", e.target.value.toUpperCase())
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-center text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              value={row.batch}
                              onChange={(e) => updateRowCell(idx, "batch", e.target.value)}
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-center text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              value={row.roll_no}
                              onChange={(e) => updateRowCell(idx, "roll_no", e.target.value)}
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              value={row.academic_year}
                              onChange={(e) => updateRowCell(idx, "academic_year", e.target.value)}
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>
                          <td className="border-r border-slate-200 px-1.5 py-1 text-center">
                            <input
                              type="checkbox"
                              checked={row.opt_out}
                              onChange={(e) => updateRowCell(idx, "opt_out", e.target.checked)}
                              className="h-4 w-4 accent-[#153f74] cursor-pointer"
                            />
                          </td>
                          <td className="border-r border-slate-200 px-1.5 py-1 text-center">
                            <input
                              type="checkbox"
                              checked={row.higher_studies}
                              onChange={(e) =>
                                updateRowCell(idx, "higher_studies", e.target.checked)
                              }
                              className="h-4 w-4 accent-[#153f74] cursor-pointer"
                            />
                          </td>
                          <td className="border-r border-slate-200 px-1.5 py-1 text-center">
                            <input
                              type="checkbox"
                              checked={row.is_kt}
                              onChange={(e) => updateRowCell(idx, "is_kt", e.target.checked)}
                              className="h-4 w-4 accent-rose-600 cursor-pointer"
                            />
                          </td>
                          <td className="border-r border-slate-200 px-1.5 py-1 text-center">
                            <input
                              type="checkbox"
                              checked={row.is_blacklisted}
                              onChange={(e) =>
                                updateRowCell(idx, "is_blacklisted", e.target.checked)
                              }
                              className="h-4 w-4 accent-rose-600 cursor-pointer"
                            />
                          </td>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              max={10}
                              value={row.cgpa ?? ""}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "cgpa",
                                  e.target.value === "" ? null : Number(e.target.value)
                                )
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-right text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>
                        </>
                      )}

                      {showCompanyCols && (
                        <>
                          {!showPlacementCols && (
                            <>
                              <td className="border-r border-slate-200 px-1.5 py-1">
                                <select
                                  value={row.placement_status}
                                  onChange={(e) =>
                                    updateRowCell(idx, "placement_status", e.target.value)
                                  }
                                  className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs"
                                >
                                  {STATUS_OPTIONS.map((st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="border-r border-slate-200 px-1.5 py-1">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={row.salary_lpa ?? ""}
                                  onChange={(e) =>
                                    updateRowCell(
                                      idx,
                                      "salary_lpa",
                                      e.target.value === "" ? null : Number(e.target.value)
                                    )
                                  }
                                  className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-right text-xs font-mono"
                                />
                              </td>
                              <td className="border-r border-slate-200 px-1.5 py-1">
                                <input
                                  type="text"
                                  value={row.visit_date}
                                  onChange={(e) => updateRowCell(idx, "visit_date", e.target.value)}
                                  className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs"
                                />
                              </td>
                              <td className="border-r border-slate-200 px-1.5 py-1">
                                <input
                                  type="number"
                                  min={0}
                                  value={row.appeared ?? ""}
                                  onChange={(e) =>
                                    updateRowCell(
                                      idx,
                                      "appeared",
                                      e.target.value === ""
                                        ? null
                                        : Math.max(0, Number(e.target.value))
                                    )
                                  }
                                  className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-right text-xs"
                                />
                              </td>
                            </>
                          )}
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              value={row.first_visit_year}
                              maxLength={10}
                              onChange={(e) =>
                                updateRowCell(idx, "first_visit_year", e.target.value)
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-center text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.mnc_status}
                              onChange={(e) => updateRowCell(idx, "mnc_status", e.target.value)}
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs focus:border-[#0059b3] focus:outline-none"
                            >
                              {MNC_OPTIONS.map((m) => (
                                <option key={m} value={m}>
                                  {m || "—"}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.criteria_yes_no}
                              onChange={(e) =>
                                updateRowCell(idx, "criteria_yes_no", e.target.value)
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs focus:border-[#0059b3] focus:outline-none"
                            >
                              {YES_NO_OPTIONS.map((y) => (
                                <option key={y} value={y}>
                                  {y || "—"}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.technical_yes_no}
                              onChange={(e) =>
                                updateRowCell(idx, "technical_yes_no", e.target.value)
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs focus:border-[#0059b3] focus:outline-none"
                            >
                              {YES_NO_OPTIONS.map((y) => (
                                <option key={y} value={y}>
                                  {y || "—"}
                                </option>
                              ))}
                            </select>
                          </td>
                        </>
                      )}

                      <td className="border-r border-slate-200 px-1.5 py-1">
                        <input
                          type="text"
                          value={row.remark}
                          onChange={(e) => updateRowCell(idx, "remark", e.target.value)}
                          className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
                        />
                      </td>

                      <td className="px-1.5 py-1 text-center">
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => handleCloneRow(idx)}
                            title="Duplicate row below"
                            className="rounded p-1 text-slate-400 hover:bg-blue-50 hover:text-[#0059b3]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(idx)}
                            title="Delete row"
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Minimal Footer Pagination */}
        <div className="border-t border-slate-200 bg-slate-50 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex items-center gap-3">
            <span>
              {filteredIndexedRows.length === 0
                ? "0 rows"
                : `${pageSize <= 0 ? 1 : (safePage - 1) * pageSize + 1}–${
                    pageSize <= 0
                      ? filteredIndexedRows.length
                      : Math.min(safePage * pageSize, filteredIndexedRows.length)
                  } of ${filteredIndexedRows.length} rows`}
            </span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-700"
            >
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
              <option value={0}>Show All</option>
            </select>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium disabled:opacity-40"
              >
                Prev
              </button>
              <span>
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
