import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Building2,
  UserPlus,
  Wrench,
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
  existsInDb,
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

  // Reset local buffer whenever selected cohort reloads from server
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

  const livePlacementPct = useMemo(() => {
    if (effectiveCounts.interested <= 0) return 0;
    return Number(
      ((realtime.uniquePlaced / effectiveCounts.interested) * 100).toFixed(2)
    );
  }, [realtime.uniquePlaced, effectiveCounts.interested]);

  const errorIssues = useMemo(
    () => realtime.issues.filter((i) => i.severity === "error"),
    [realtime.issues]
  );
  const warningIssues = useMemo(
    () => realtime.issues.filter((i) => i.severity === "warning"),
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
        if (rowFilter === "unplaced") return row.placement_status === "Unplaced" || row.placement_status === "Not Selected";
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

        // Mistake-prevention smart derivations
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
    toast.success("Auto-corrected field.");
  };

  const handleAddRow = (kind: "student" | "drive") => {
    markDirty();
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
    toast("Cloned row right below — update Company & Package.");
  };

  const handleDeleteRow = (rowIdx: number) => {
    markDirty();
    setRows((prev) =>
      prev.filter((_, i) => i !== rowIdx).map((r, i) => ({ ...r, sr_no: i + 1 }))
    );
  };

  const handleDiscard = () => {
    setRows(withClientIds(initialRows));
    setCountMode(initialCountMode);
    setManualCounts(initialCohortCounts);
    setIsDirty(false);
    onDirtyChange(false);
    setServerErrors([]);
    toast("Reverted unsaved Digital Mastersheet changes.");
  };

  const handleSaveAll = async () => {
    if (errorIssues.length > 0) {
      setRowFilter("issues");
      setPage(1);
      toast.error(
        `Fix ${errorIssues.length} validation error(s) before saving so report calculations stay accurate.`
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
        throw new Error(body.detail || `Failed to save Digital Mastersheet (HTTP ${res.status})`);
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
      toast.success(
        body.detail ||
          `Saved Digital Mastersheet & updated all 4 report sheets for ${program} (${batch}).`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save Digital Mastersheet.");
    } finally {
      setSaving(false);
    }
  };

  const handleExportMasterXlsx = async () => {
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
      a.download = `TCET_Digital_Mastersheet_${batch}_${program.replace(/[^\w.-]/g, "-")}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
      toast.success("Downloaded Digital Mastersheet (.xlsx).");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Download failed.");
    }
  };

  const showCol = {
    student: colGroup === "all" || colGroup === "student",
    placement: colGroup === "all" || colGroup === "placement",
    company: colGroup === "all" || colGroup === "company",
  };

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

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
        Loading Digital Mastersheet for {program} ({batch} Batch)...
      </div>
    );
  }

  return (
    <div className="space-y-4">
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

      {/* Main Action & Save Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-[#153f74] p-2 text-white">
              <Table2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Digital Mastersheet — {program} ({batch} Batch)
                </h2>
                {isDirty ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                    Unsaved Edits — Click Save to Update Reports
                  </span>
                ) : existsInDb ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" /> Synced with All Report Tabs
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#153f74]">
                    New Cohort — Add Rows &amp; Save
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Single source of truth matching all Master DB upload fields. Updating and saving here recalculates{" "}
                <strong>Report</strong>, <strong>Phase-wise Report</strong>, <strong>List of Company</strong>, and{" "}
                <strong>Placement Register</strong> automatically.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleAddRow("student")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <UserPlus className="h-3.5 w-3.5 text-[#0059b3]" />
              + Add Student Row
            </button>
            <button
              type="button"
              onClick={() => handleAddRow("drive")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Building2 className="h-3.5 w-3.5 text-indigo-600" />
              + Add Drive / Company Row
            </button>
            <button
              type="button"
              onClick={handleExportMasterXlsx}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              title="Download this Digital Mastersheet as a Master DB .xlsx workbook"
            >
              <Download className="h-3.5 w-3.5 text-emerald-700" />
              Export Sheet .xlsx
            </button>
            {isDirty && (
              <button
                type="button"
                onClick={handleDiscard}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Discard
              </button>
            )}
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={saving}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold text-white shadow-sm transition-colors disabled:opacity-50 ${
                errorIssues.length > 0
                  ? "bg-rose-600 hover:bg-rose-700"
                  : isDirty
                  ? "bg-emerald-600 hover:bg-emerald-700"
                  : "bg-[#0059b3] hover:bg-[#153f74]"
              }`}
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving & Syncing All Reports..." : "Save & Update All Reports"}
            </button>
          </div>
        </div>

        {/* Cohort Strength & Count Mode Bar */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/90 p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Admission &amp; Eligibility Totals:
            </span>
            <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => {
                  markDirty();
                  setCountMode("auto");
                }}
                className={`rounded px-2.5 py-1 transition-colors ${
                  countMode === "auto"
                    ? "bg-[#153f74] text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                title="Compute Admitted, Opt Out, Interested, Eligible automatically from student rows below"
              >
                Auto from Student Rows
              </button>
              <button
                type="button"
                onClick={() => {
                  markDirty();
                  setCountMode("manual");
                }}
                className={`rounded px-2.5 py-1 transition-colors ${
                  countMode === "manual"
                    ? "bg-[#153f74] text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
                title="Use when sheet holds only offer/drive rows and full unplaced student roster is tracked as cohort totals"
              >
                Manual Cohort Totals
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Admitted:</span>
              {countMode === "manual" ? (
                <input
                  type="number"
                  min={0}
                  value={manualCounts.admitted_final_year}
                  onChange={(e) => {
                    markDirty();
                    const v = Math.max(0, Number(e.target.value) || 0);
                    setManualCounts((p) => ({ ...p, admitted_final_year: v }));
                  }}
                  className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-center font-bold text-slate-900 focus:border-[#0059b3] focus:outline-none"
                />
              ) : (
                <span className="rounded bg-white border border-slate-200 px-2 py-0.5 font-bold text-[#153f74]">
                  {effectiveCounts.admitted_final_year}
                </span>
              )}
            </label>

            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Opt Out:</span>
              {countMode === "manual" ? (
                <input
                  type="number"
                  min={0}
                  max={effectiveCounts.admitted_final_year}
                  value={manualCounts.opt_out}
                  onChange={(e) => {
                    markDirty();
                    const v = Math.max(0, Number(e.target.value) || 0);
                    setManualCounts((p) => ({ ...p, opt_out: v }));
                  }}
                  className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-center font-bold text-slate-900 focus:border-[#0059b3] focus:outline-none"
                />
              ) : (
                <span className="rounded bg-white border border-slate-200 px-2 py-0.5 font-bold text-slate-700">
                  {effectiveCounts.opt_out}
                </span>
              )}
            </label>

            <div className="flex items-center gap-1">
              <span className="font-semibold text-slate-500">Interested:</span>
              <span className="rounded bg-blue-50 border border-blue-200 px-2 py-0.5 font-bold text-[#153f74]">
                {effectiveCounts.interested}
              </span>
            </div>

            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Eligible:</span>
              {countMode === "manual" ? (
                <input
                  type="number"
                  min={0}
                  max={effectiveCounts.interested}
                  value={manualCounts.eligible}
                  onChange={(e) => {
                    markDirty();
                    const v = Math.max(0, Number(e.target.value) || 0);
                    setManualCounts((p) => ({ ...p, eligible: v }));
                  }}
                  className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-center font-bold text-slate-900 focus:border-[#0059b3] focus:outline-none"
                />
              ) : (
                <span className="rounded bg-white border border-slate-200 px-2 py-0.5 font-bold text-emerald-700">
                  {effectiveCounts.eligible}
                </span>
              )}
            </label>

            <div className="flex items-center gap-1">
              <span className="font-semibold text-slate-500">Not Eligible:</span>
              <span className="rounded bg-slate-100 border border-slate-200 px-2 py-0.5 font-bold text-slate-700">
                {effectiveCounts.not_eligible}
              </span>
            </div>
          </div>
        </div>

        {/* Realtime KPI Strip */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Unique Placed (Live)
            </div>
            <div className="text-lg font-extrabold text-[#153f74]">
              {realtime.uniquePlaced}{" "}
              <span className="text-xs font-medium text-slate-500">
                ({livePlacementPct}%)
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Total Offers / Dual
            </div>
            <div className="text-lg font-extrabold text-slate-900">
              {realtime.totalOffers}{" "}
              <span className="text-xs font-semibold text-indigo-600">
                · {realtime.dualOfferStudents} Dual
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Companies Visited
            </div>
            <div className="text-lg font-extrabold text-slate-900">
              {realtime.companiesVisited}{" "}
              <span className="text-xs font-medium text-amber-700">
                ({realtime.inProcessDrives} In Process)
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Avg / Max LPA
            </div>
            <div className="text-lg font-extrabold text-emerald-700">
              {realtime.avgSalary != null ? `${realtime.avgSalary.toFixed(2)}` : "—"}{" "}
              <span className="text-xs font-medium text-slate-500">
                / {realtime.maxSalary != null ? `${realtime.maxSalary.toFixed(2)}` : "—"}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              Student Rows in Sheet
            </div>
            <div className="text-lg font-extrabold text-slate-900">
              {realtime.rowCounts.admitted_final_year}{" "}
              <span className="text-xs font-medium text-slate-500">
                / {realtime.normalizedRows.length} total rows
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (realtime.issues.length > 0) {
                setRowFilter("issues");
                setPage(1);
              }
            }}
            className={`rounded-lg border px-3 py-2 text-left transition-colors ${
              errorIssues.length > 0
                ? "border-rose-300 bg-rose-50 text-rose-900"
                : warningIssues.length > 0
                ? "border-amber-300 bg-amber-50 text-amber-900"
                : "border-emerald-200 bg-emerald-50/70 text-emerald-900"
            }`}
          >
            <div className="text-[10px] font-bold uppercase tracking-wide">
              Mistake Guard
            </div>
            <div className="text-sm font-bold mt-0.5 flex items-center gap-1.5">
              {errorIssues.length > 0 ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-rose-600" />
                  {errorIssues.length} Error(s)
                </>
              ) : warningIssues.length > 0 ? (
                <>
                  <Sparkles className="h-4 w-4 text-amber-600" />
                  {warningIssues.length} Warning(s)
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  All Rows Valid
                </>
              )}
            </div>
          </button>
        </div>

        {/* Server Validation Banner */}
        {serverErrors.length > 0 && (
          <div className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 space-y-1">
            <p className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              Please resolve the following before saving:
            </p>
            <ul className="list-disc pl-5 space-y-0.5">
              {serverErrors.map((msg, idx) => (
                <li key={idx}>{msg}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Validation Quick-Fix Bar when Warnings/Errors present */}
        {realtime.issues.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              <span className="font-semibold">
                {realtime.issues[0].severity === "error" ? "Error" : "Check"} on Row #
                {realtime.issues[0].srNo}: {realtime.issues[0].message}
              </span>
              {realtime.issues.length > 1 && (
                <span className="text-amber-700">
                  (+{realtime.issues.length - 1} more)
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {realtime.issues[0].fixType && (
                <button
                  type="button"
                  onClick={() => handleApplyIssueFix(realtime.issues[0])}
                  className="inline-flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                >
                  <Wrench className="h-3 w-3" /> Auto-Fix First Issue
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setRowFilter(rowFilter === "issues" ? "all" : "issues");
                  setPage(1);
                }}
                className="rounded border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
              >
                {rowFilter === "issues" ? "Show All Rows" : "Filter Flagged Rows"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Column Presets + Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Column Group Switcher */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mr-1">
              Columns:
            </span>
            {(
              [
                ["all", "All Master DB Fields"],
                ["student", "Student & Eligibility"],
                ["placement", "Offers & Placement"],
                ["company", "Company Metadata"],
              ] as [ColumnGroupKey, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setColGroup(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  colGroup === key
                    ? "bg-[#153f74] text-white"
                    : "border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Search & Page Size */}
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
                placeholder="Search UID, student, company, branch..."
                className="w-64 rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-[#0059b3] focus:outline-none"
              />
            </div>

            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
              <option value={0}>Show All ({filteredIndexedRows.length})</option>
            </select>
          </div>
        </div>

        {/* Status Filter Strip */}
        <div className="border-b border-slate-200 bg-white px-4 py-2 flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", `All (${rowCountsBreakdown.all})`],
              ["selected", `Selected (${rowCountsBreakdown.selected})`],
              ["in_process", `In Process (${rowCountsBreakdown.inProcess})`],
              ["unplaced", `Unplaced / Not Sel (${rowCountsBreakdown.unplaced})`],
              ["opt_out", `Opt Out / Ineligible (${rowCountsBreakdown.optOut})`],
              ["issues", `Flagged (${rowCountsBreakdown.issues})`],
            ] as [RowFilterKey, string][]
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setRowFilter(k);
                setPage(1);
              }}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                rowFilter === k
                  ? k === "issues"
                    ? "bg-rose-600 text-white"
                    : "bg-[#0059b3] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {/* Spreadsheet Grid */}
        <div className="overflow-x-auto max-h-[68vh]">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-20 bg-[#f1f5f9] text-[11px] font-bold uppercase tracking-wide text-slate-700 border-b border-slate-300">
              <tr>
                <th className="sticky left-0 z-30 bg-[#f1f5f9] border-r border-slate-200 px-2.5 py-2 text-center w-12">
                  Sr.
                </th>
                <th className="sticky left-12 z-30 bg-[#f1f5f9] border-r border-slate-200 px-2.5 py-2 text-left min-w-[130px]">
                  T&amp;P (UID)
                </th>
                {showCol.student && (
                  <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[85px]">
                    Roll No.
                  </th>
                )}
                <th className="sticky left-[178px] z-30 bg-[#f1f5f9] border-r border-slate-300 px-2.5 py-2 text-left min-w-[190px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                  Student Name
                </th>

                {showCol.student && (
                  <>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[100px]">
                      Branch
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-center min-w-[58px]">
                      Div
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-center min-w-[74px]">
                      Batch
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[92px]">
                      Acad. Yr
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[135px]">
                      Consent
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[66px]">
                      Opt Out
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[68px]">
                      H. Stud.
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[54px]">
                      KT
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[64px]">
                      Blk.
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[64px]">
                      Eligible
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-right min-w-[72px]">
                      CGPA
                    </th>
                  </>
                )}

                {(showCol.placement || showCol.company) && (
                  <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[200px]">
                    Employer / Company Name
                  </th>
                )}

                {showCol.placement && (
                  <>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[115px]">
                      Status
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[115px]">
                      Placement Type
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-right min-w-[92px]">
                      Salary (LPA)
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[85px]">
                      Category
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[92px]">
                      Stipend PM
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[140px]">
                      Visit Date
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[105px]">
                      Notice Month
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-right min-w-[76px]">
                      Appeared
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-right min-w-[68px]">
                      Offers
                    </th>
                    <th className="border-r border-slate-200 px-2 py-2 text-center min-w-[64px]">
                      Dual
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[74px]">
                      Campus
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[130px]">
                      Date of Joining
                    </th>
                  </>
                )}

                {showCol.company && (
                  <>
                    {!showCol.placement && (
                      <>
                        <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[115px]">
                          Status
                        </th>
                        <th className="border-r border-slate-200 px-2.5 py-2 text-right min-w-[92px]">
                          Salary (LPA)
                        </th>
                        <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[85px]">
                          Category
                        </th>
                        <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[140px]">
                          Visit Date
                        </th>
                        <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[105px]">
                          Notice Month
                        </th>
                        <th className="border-r border-slate-200 px-2.5 py-2 text-right min-w-[76px]">
                          Appeared
                        </th>
                      </>
                    )}
                    <th className="border-r border-slate-200 px-2.5 py-2 text-center min-w-[82px]">
                      1st Visit Yr
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[125px]">
                      MNC / Indian
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[74px]">
                      Criteria
                    </th>
                    <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[78px]">
                      Technical
                    </th>
                  </>
                )}

                <th className="border-r border-slate-200 px-2.5 py-2 text-left min-w-[155px]">
                  Remark / Notes
                </th>
                <th className="sticky right-0 z-30 bg-[#f1f5f9] border-l border-slate-300 px-2.5 py-2 text-center min-w-[78px]">
                  Actions
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200 bg-white">
              {pagedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={34}
                    className="px-4 py-12 text-center text-xs text-slate-500"
                  >
                    {rows.length === 0 ? (
                      <div className="space-y-2">
                        <p className="font-semibold text-slate-700">
                          No rows yet in {program} ({batch} Batch) Digital Mastersheet.
                        </p>
                        <p>
                          Click <strong>+ Add Student Row</strong>,{" "}
                          <strong>+ Add Drive / Company Row</strong>, or use{" "}
                          <strong>Upload Master DB</strong> above.
                        </p>
                      </div>
                    ) : (
                      "No rows match the current search or filter."
                    )}
                  </td>
                </tr>
              ) : (
                pagedRows.map(({ row, idx }) => {
                  const rowIssues = issuesByRowIndex.get(idx) || [];
                  const hasError = rowIssues.some((x) => x.severity === "error");
                  const hasWarn = rowIssues.some((x) => x.severity === "warning");
                  const isDriveOnly = !row.uid.trim() && !row.student_name.trim();
                  const rowBg = hasError
                    ? "bg-rose-50/70"
                    : hasWarn
                    ? "bg-amber-50/60"
                    : isDriveOnly
                    ? "bg-slate-50/50"
                    : "bg-white hover:bg-blue-50/30";

                  const stickyBg = hasError
                    ? "bg-rose-50"
                    : hasWarn
                    ? "bg-amber-50"
                    : isDriveOnly
                    ? "bg-slate-50"
                    : "bg-white";

                  const fieldIssue = (fld: string) =>
                    rowIssues.find((x) => x.field === fld);

                  return (
                    <tr key={row._clientId || idx} className={rowBg}>
                      <td
                        className={`sticky left-0 z-10 ${stickyBg} border-r border-slate-200 px-2 py-1 text-center font-mono font-semibold text-slate-600`}
                        title={
                          rowIssues.length > 0
                            ? rowIssues.map((x) => x.message).join(" | ")
                            : undefined
                        }
                      >
                        <div className="flex items-center justify-center gap-1">
                          <span>{row.sr_no}</span>
                          {hasError && (
                            <AlertTriangle className="h-3 w-3 text-rose-600 shrink-0" />
                          )}
                        </div>
                      </td>

                      <td
                        className={`sticky left-12 z-10 ${stickyBg} border-r border-slate-200 px-1.5 py-1`}
                      >
                        <input
                          type="text"
                          value={row.uid}
                          placeholder={isDriveOnly ? "Drive row" : "25-MCAA01-27"}
                          onChange={(e) => updateRowCell(idx, "uid", e.target.value)}
                          className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs font-mono text-slate-800 focus:border-[#0059b3] focus:outline-none"
                        />
                      </td>

                      {showCol.student && (
                        <td className="border-r border-slate-200 px-1.5 py-1">
                          <input
                            type="text"
                            value={row.roll_no}
                            onChange={(e) =>
                              updateRowCell(idx, "roll_no", e.target.value)
                            }
                            className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs text-slate-800 focus:border-[#0059b3] focus:outline-none"
                          />
                        </td>
                      )}

                      <td
                        className={`sticky left-[178px] z-10 ${stickyBg} border-r border-slate-300 px-1.5 py-1 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]`}
                      >
                        <input
                          type="text"
                          value={row.student_name}
                          placeholder={
                            isDriveOnly ? "(Company Drive / In-Process)" : "Full Name"
                          }
                          onChange={(e) =>
                            updateRowCell(idx, "student_name", e.target.value)
                          }
                          className={`h-7 w-full rounded border px-1.5 text-xs text-slate-900 focus:border-[#0059b3] focus:outline-none ${
                            fieldIssue("student_name")
                              ? "border-rose-500 bg-rose-50"
                              : "border-slate-200 bg-white"
                          }`}
                        />
                      </td>

                      {showCol.student && (
                        <>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              list="ms-branch-suggestions"
                              value={row.branch}
                              onChange={(e) =>
                                updateRowCell(idx, "branch", e.target.value)
                              }
                              title={fieldIssue("branch")?.message}
                              className={`h-7 w-full rounded border px-1.5 text-xs focus:border-[#0059b3] focus:outline-none ${
                                fieldIssue("branch")
                                  ? "border-amber-500 bg-amber-50"
                                  : "border-slate-200 bg-white"
                              }`}
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              value={row.division}
                              maxLength={4}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "division",
                                  e.target.value.toUpperCase()
                                )
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-center text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              value={row.batch}
                              onChange={(e) =>
                                updateRowCell(idx, "batch", e.target.value)
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-center text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              value={row.academic_year}
                              placeholder="2026-27"
                              onChange={(e) =>
                                updateRowCell(idx, "academic_year", e.target.value)
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.consent}
                              onChange={(e) =>
                                updateRowCell(idx, "consent", e.target.value)
                              }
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
                              checked={row.opt_out}
                              onChange={(e) =>
                                updateRowCell(idx, "opt_out", e.target.checked)
                              }
                              className="h-4 w-4 accent-[#153f74] cursor-pointer"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1 text-center">
                            <input
                              type="checkbox"
                              checked={row.higher_studies}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "higher_studies",
                                  e.target.checked
                                )
                              }
                              className="h-4 w-4 accent-[#153f74] cursor-pointer"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1 text-center">
                            <input
                              type="checkbox"
                              checked={row.is_kt}
                              onChange={(e) =>
                                updateRowCell(idx, "is_kt", e.target.checked)
                              }
                              className="h-4 w-4 accent-rose-600 cursor-pointer"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1 text-center">
                            <input
                              type="checkbox"
                              checked={row.is_blacklisted}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "is_blacklisted",
                                  e.target.checked
                                )
                              }
                              className="h-4 w-4 accent-rose-600 cursor-pointer"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1 text-center">
                            <input
                              type="checkbox"
                              checked={row.eligible}
                              disabled={row.opt_out || row.is_kt || row.is_blacklisted}
                              title={
                                row.opt_out || row.is_kt || row.is_blacklisted
                                  ? "Auto-locked No because Opt Out / KT / Blacklisted is checked"
                                  : "Eligible for placement"
                              }
                              onChange={(e) =>
                                updateRowCell(idx, "eligible", e.target.checked)
                              }
                              className="h-4 w-4 accent-emerald-600 cursor-pointer disabled:opacity-50"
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
                                  e.target.value === ""
                                    ? null
                                    : Number(e.target.value)
                                )
                              }
                              className={`h-7 w-full rounded border px-1.5 text-right text-xs focus:border-[#0059b3] focus:outline-none ${
                                fieldIssue("cgpa")
                                  ? "border-rose-500 bg-rose-50"
                                  : "border-slate-200 bg-white"
                              }`}
                            />
                          </td>
                        </>
                      )}

                      {(showCol.placement || showCol.company) && (
                        <td className="border-r border-slate-200 px-1.5 py-1">
                          <input
                            type="text"
                            list="ms-company-suggestions"
                            value={row.employer_name}
                            placeholder="Company / Employer"
                            onChange={(e) =>
                              updateRowCell(idx, "employer_name", e.target.value)
                            }
                            title={fieldIssue("employer_name")?.message}
                            className={`h-7 w-full rounded border px-1.5 text-xs font-medium focus:border-[#0059b3] focus:outline-none ${
                              fieldIssue("employer_name")
                                ? "border-rose-500 bg-rose-50"
                                : "border-slate-200 bg-white"
                            }`}
                          />
                        </td>
                      )}

                      {showCol.placement && (
                        <>
                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.placement_status}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "placement_status",
                                  e.target.value
                                )
                              }
                              className={`h-7 w-full rounded border px-1 text-xs font-semibold focus:border-[#0059b3] focus:outline-none ${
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
                                updateRowCell(
                                  idx,
                                  "placement_type",
                                  e.target.value
                                )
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
                                  e.target.value === ""
                                    ? null
                                    : Number(e.target.value)
                                )
                              }
                              title={fieldIssue("salary_lpa")?.message}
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
                                updateRowCell(
                                  idx,
                                  "employer_category",
                                  e.target.value
                                )
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs font-semibold focus:border-[#0059b3] focus:outline-none"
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
                              value={row.stipend_offered}
                              placeholder="10000"
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "stipend_offered",
                                  e.target.value
                                )
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="text"
                              value={row.visit_date}
                              placeholder="DD/MM/YYYY"
                              onChange={(e) =>
                                updateRowCell(idx, "visit_date", e.target.value)
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.notice_month}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "notice_month",
                                  e.target.value
                                )
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs focus:border-[#0059b3] focus:outline-none"
                            >
                              {!NOTICE_MONTHS.includes(row.notice_month) &&
                                row.notice_month && (
                                  <option value={row.notice_month}>
                                    {row.notice_month}
                                  </option>
                                )}
                              {NOTICE_MONTHS.map((m) => (
                                <option key={m} value={m}>
                                  {m || "—"}
                                </option>
                              ))}
                            </select>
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
                              <span className="inline-block rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                                Dual
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.campus_on_off}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "campus_on_off",
                                  e.target.value
                                )
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs focus:border-[#0059b3] focus:outline-none"
                            >
                              <option value="ON">ON</option>
                              <option value="OFF">OFF</option>
                            </select>
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <input
                              type="date"
                              value={row.date_of_joining || ""}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "date_of_joining",
                                  e.target.value || null
                                )
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>
                        </>
                      )}

                      {showCol.company && (
                        <>
                          {!showCol.placement && (
                            <>
                              <td className="border-r border-slate-200 px-1.5 py-1">
                                <select
                                  value={row.placement_status}
                                  onChange={(e) =>
                                    updateRowCell(
                                      idx,
                                      "placement_status",
                                      e.target.value
                                    )
                                  }
                                  className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs font-semibold"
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
                                      e.target.value === ""
                                        ? null
                                        : Number(e.target.value)
                                    )
                                  }
                                  className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-right text-xs font-mono"
                                />
                              </td>
                              <td className="border-r border-slate-200 px-1.5 py-1">
                                <select
                                  value={row.employer_category}
                                  onChange={(e) =>
                                    updateRowCell(
                                      idx,
                                      "employer_category",
                                      e.target.value
                                    )
                                  }
                                  className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs"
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
                                  onChange={(e) =>
                                    updateRowCell(idx, "visit_date", e.target.value)
                                  }
                                  className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs"
                                />
                              </td>
                              <td className="border-r border-slate-200 px-1.5 py-1">
                                <select
                                  value={row.notice_month}
                                  onChange={(e) =>
                                    updateRowCell(
                                      idx,
                                      "notice_month",
                                      e.target.value
                                    )
                                  }
                                  className="h-7 w-full rounded border border-slate-200 bg-white px-1 text-xs"
                                >
                                  {NOTICE_MONTHS.map((m) => (
                                    <option key={m} value={m}>
                                      {m || "—"}
                                    </option>
                                  ))}
                                </select>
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
                              placeholder="2027"
                              maxLength={10}
                              onChange={(e) =>
                                updateRowCell(
                                  idx,
                                  "first_visit_year",
                                  e.target.value
                                )
                              }
                              className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-center text-xs focus:border-[#0059b3] focus:outline-none"
                            />
                          </td>

                          <td className="border-r border-slate-200 px-1.5 py-1">
                            <select
                              value={row.mnc_status}
                              onChange={(e) =>
                                updateRowCell(idx, "mnc_status", e.target.value)
                              }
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
                                updateRowCell(
                                  idx,
                                  "criteria_yes_no",
                                  e.target.value
                                )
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
                                updateRowCell(
                                  idx,
                                  "technical_yes_no",
                                  e.target.value
                                )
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
                          onChange={(e) =>
                            updateRowCell(idx, "remark", e.target.value)
                          }
                          className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-xs focus:border-[#0059b3] focus:outline-none"
                        />
                      </td>

                      <td
                        className={`sticky right-0 z-10 ${stickyBg} border-l border-slate-300 px-1.5 py-1 text-center`}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleCloneRow(idx)}
                            title="Clone student/drive row right below (e.g. for Dual Offer)"
                            className="rounded p-1 text-slate-500 hover:bg-blue-50 hover:text-[#0059b3]"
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

        {/* Footer Pagination & Bottom Quick-Add */}
        <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>
              Showing{" "}
              <strong>
                {filteredIndexedRows.length === 0
                  ? 0
                  : pageSize <= 0
                  ? 1
                  : (safePage - 1) * pageSize + 1}
              </strong>
              –
              <strong>
                {pageSize <= 0
                  ? filteredIndexedRows.length
                  : Math.min(safePage * pageSize, filteredIndexedRows.length)}
              </strong>{" "}
              of <strong>{filteredIndexedRows.length}</strong> row(s)
            </span>
            <button
              type="button"
              onClick={() => handleAddRow("student")}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#153f74] hover:bg-blue-50"
            >
              <Plus className="h-3 w-3" /> Quick Add Row
            </button>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold disabled:opacity-40"
              >
                Prev
              </button>
              <span className="px-2 font-medium">
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold disabled:opacity-40"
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
