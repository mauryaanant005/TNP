import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router";
import {
  Save,
  Printer,
  RefreshCw,
  CheckCircle2,
  Upload,
  Download,
  Calculator,
} from "lucide-react";
import { ReportTab } from "./components/reports/ReportTab";
import { PhaseWiseTab } from "./components/reports/PhaseWiseTab";
import { ListOfCompanyTab } from "./components/reports/ListOfCompanyTab";
import { PlacementRegisterTab } from "./components/reports/PlacementRegisterTab";
import { MasterSheetTab } from "./components/reports/MasterSheetTab";
import { PrintReportModal } from "./components/reports/PrintReportModal";
import { MasterUploadModal } from "./components/reports/MasterUploadModal";
import { TextTabs } from "./components/reports/TextTabs";
import "./components/reports/report.print.css";

import {
  PlacementReport,
  PlacementRegisterEntry,
  CompanyRecord,
  PhaseWiseReport,
  DepartmentOption,
  MasterCountMode,
  MasterSheetCohortCounts,
  MasterSheetResponse,
  MasterSheetRow,
  DEFAULT_DEPARTMENTS,
  DEFAULT_SIGNATORIES,
  normalizeEntriesWithDualOffers,
  buildPhase1ProcessesFromEntries,
} from "./components/reports/types";
import toast from "react-hot-toast";
import { apiFetch, toList } from "@/lib/api";
import { SERVER_URL } from "@/constant";
import { getCookie } from "@/utils";

type ReportCategory = "mastersheet" | "report" | "phasewise" | "companies" | "register";

const TABS: { key: ReportCategory; label: string }[] = [
  { key: "mastersheet", label: "Digital Mastersheet" },
  { key: "report", label: "Report" },
  { key: "phasewise", label: "Phase-wise Report" },
  { key: "companies", label: "List of Company" },
  { key: "register", label: "Placement Register" },
];

const createBlankReportDraft = (
  batch: string,
  program: string
): PlacementReport => ({
  batch,
  program,
  ref_no: "TCET/TNP/FRM/IP-06/09",
  report_no: `TCET/ T&P / REP (${program} ${batch})`,
  revision: "B",
  report_date: new Date().toISOString().split("T")[0],
  admitted_final_year: 0,
  opt_out: 0,
  interested: 0,
  eligible: 0,
  not_eligible: 0,
  due_date: null,
  completion_date: null,
  reason_if_late: "",
  signatories: DEFAULT_SIGNATORIES,
  copy_to: ["Principal", "Vice Principal", "All Deans", "All HODs"],
  phase1_processes: [],
  extra_metadata: {},
  is_draft: true,
});

const ReportManagement: React.FC = () => {
  const { tab, subtab } = useParams<{ tab?: string; subtab?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [departments, setDepartments] =
    useState<DepartmentOption[]>(DEFAULT_DEPARTMENTS);
  const [batches, setBatches] = useState<string[]>([
    "2027",
    "2026",
    "2025",
    "2024",
  ]);
  const [savedReports, setSavedReports] = useState<
    Array<{ batch: string; program: string }>
  >([]);

  const [selectedBatch, setSelectedBatch] = useState<string>(
    () => searchParams.get("batch") || "2027"
  );
  const [selectedProgram, setSelectedProgram] = useState<string>(
    () => searchParams.get("program") || "MCA"
  );

  const activeTab: ReportCategory =
    tab === "mastersheet" ||
    tab === "phasewise" ||
    tab === "companies" ||
    tab === "register"
      ? tab
      : "report";

  const searchSuffix = `?batch=${encodeURIComponent(
    selectedBatch
  )}&program=${encodeURIComponent(selectedProgram)}`;

  const handleTabChange = (nextTab: ReportCategory) => {
    if (nextTab === "report") {
      navigate(`/staff/reports${searchSuffix}`);
    } else {
      navigate(`/staff/reports/${nextTab}${searchSuffix}`);
    }
  };

  const [report, setReport] = useState<PlacementReport>(() =>
    createBlankReportDraft(selectedBatch, selectedProgram)
  );
  const [reportExistsInDb, setReportExistsInDb] = useState<boolean>(true);
  const [entries, setEntries] = useState<PlacementRegisterEntry[]>([]);
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [phaseReports, setPhaseReports] = useState<PhaseWiseReport[]>([]);

  const [loading, setLoading] = useState(true);
  const [companiesLoading, setCompaniesLoading] = useState(false);
  const [companiesError, setCompaniesError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  const [isMasterModalOpen, setIsMasterModalOpen] = useState(false);

  // Digital Mastersheet state
  const [masterRows, setMasterRows] = useState<MasterSheetRow[]>([]);
  const [masterCountMode, setMasterCountMode] = useState<MasterCountMode>("auto");
  const [masterCohortCounts, setMasterCohortCounts] = useState<MasterSheetCohortCounts>({
    admitted_final_year: 0,
    opt_out: 0,
    interested: 0,
    eligible: 0,
    not_eligible: 0,
  });
  const [masterLoading, setMasterLoading] = useState(false);
  const [masterDirty, setMasterDirty] = useState(false);
  const [addingBatch, setAddingBatch] = useState(false);
  const [newBatchInput, setNewBatchInput] = useState("");
  const [showAllDepartments, setShowAllDepartments] = useState(false);

  const fetchOptions = useCallback(async () => {
    try {
      const res = await apiFetch("/api/reports/options/");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.departments) && data.departments.length > 0) {
          setDepartments(data.departments);
        }
        if (Array.isArray(data.batches) && data.batches.length > 0) {
          setBatches(data.batches);
        }
        if (Array.isArray(data.reports)) {
          setSavedReports(
            data.reports.map((r: { batch: string; program: string }) => ({
              batch: r.batch,
              program: r.program,
            }))
          );
        }
      }
    } catch {
      // Keep default options gracefully
    }
  }, []);

  const loadMasterSheetData = useCallback(
    async (targetBatch: string, targetProgram: string) => {
      setMasterLoading(true);
      try {
        const res = await apiFetch(
          `/api/reports/master-sheet/?batch=${encodeURIComponent(
            targetBatch
          )}&program=${encodeURIComponent(targetProgram)}`
        );
        if (res.ok) {
          const data: MasterSheetResponse = await res.json();
          setMasterRows(data.rows || []);
          setMasterCountMode(data.count_mode || "auto");
          setMasterCohortCounts(
            data.cohort_counts || {
              admitted_final_year: 0,
              opt_out: 0,
              interested: 0,
              eligible: 0,
              not_eligible: 0,
            }
          );
          setMasterDirty(false);
        }
      } catch {
        // Keep current mastersheet fallback cleanly
      } finally {
        setMasterLoading(false);
      }
    },
    []
  );

  const loadReportData = useCallback(
    async (targetBatch: string, targetProgram: string) => {
      setLoading(true);
      setCompaniesLoading(true);
      setCompaniesError(null);
      try {
        const res = await apiFetch(
          `/api/reports/reports/by-batch/?batch=${encodeURIComponent(
            targetBatch
          )}&program=${encodeURIComponent(targetProgram)}`
        );

        if (res.ok) {
          const data: PlacementReport = await res.json();
          setReport(data);
          setReportExistsInDb(true);
          setEntries(data.register_entries || []);
          setPhaseReports(data.phase_reports || []);
          if (data.updated_at) {
            setLastSaved(new Date(data.updated_at).toLocaleTimeString());
          } else {
            setLastSaved(null);
          }

          if (data.company_records && data.company_records.length > 0) {
            setCompanies(data.company_records);
          } else if (data.id) {
            const compRes = await apiFetch(
              `/api/reports/companies/?report_id=${data.id}`
            );
            if (compRes.ok) {
              const compList = toList<CompanyRecord>(await compRes.json());
              setCompanies(compList);
            } else {
              setCompanies([]);
            }
          } else {
            setCompanies([]);
          }
        } else if (res.status === 404) {
          setReport(createBlankReportDraft(targetBatch, targetProgram));
          setReportExistsInDb(false);
          setEntries([]);
          setPhaseReports([]);
          setCompanies([]);
          setLastSaved(null);
        } else {
          setCompaniesError(`Failed to load report (HTTP ${res.status})`);
          toast.error("Failed to fetch report data.");
        }
      } catch (err) {
        console.error("Failed to load report data:", err);
        setCompaniesError("Network error while loading report.");
        toast.error("Could not connect to server to fetch report.");
      } finally {
        setLoading(false);
        setCompaniesLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void fetchOptions();
  }, [fetchOptions]);

  useEffect(() => {
    void Promise.all([
      loadReportData(selectedBatch, selectedProgram),
      loadMasterSheetData(selectedBatch, selectedProgram),
    ]);
  }, [selectedBatch, selectedProgram, loadReportData, loadMasterSheetData]);

  useEffect(() => {
    if (!masterDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [masterDirty]);

  const handleCohortChange = (nextBatch: string, nextProgram: string) => {
    if (
      masterDirty &&
      (nextBatch !== selectedBatch || nextProgram !== selectedProgram)
    ) {
      const ok = window.confirm(
        "You have unsaved edits in the Digital Mastersheet. Switch cohort and discard unsaved edits?"
      );
      if (!ok) return;
    }
    if (nextBatch !== selectedBatch) {
      setShowAllDepartments(false);
    }
    setSelectedBatch(nextBatch);
    setSelectedProgram(nextProgram);
    setSearchParams({ batch: nextBatch, program: nextProgram });
  };

  const handleBatchChange = (nextBatch: string) => {
    const matchingForBatch = savedReports.filter((r) => r.batch === nextBatch);
    let nextProgram = selectedProgram;
    if (matchingForBatch.length > 0) {
      const hasCurrent = matchingForBatch.some(
        (r) => r.program === selectedProgram
      );
      if (!hasCurrent) {
        const hasAll = matchingForBatch.some((r) => r.program === "ALL");
        nextProgram = hasAll ? "ALL" : matchingForBatch[0].program;
      }
    }
    handleCohortChange(nextBatch, nextProgram);
  };

  const handleSaveDraft = async () => {
    setSaving(true);
    try {
      const csrfToken = getCookie("csrftoken") || "";
      const method = report.id ? "PUT" : "POST";
      const url = report.id
        ? `/api/reports/reports/${report.id}/`
        : "/api/reports/reports/";

      const payload = {
        ...report,
        batch: selectedBatch,
        program: selectedProgram,
        is_draft: true,
      };
      delete payload.register_entries;
      delete payload.phase_reports;
      delete payload.company_records;
      delete payload.statistics;

      const res = await apiFetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-CSRFToken": csrfToken,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || "Failed to save report draft");
      }

      const savedReport: PlacementReport = await res.json();

      if (savedReport.id) {
        // 1. Persist Placement Register Entries
        const entryRes = await apiFetch(
          `/api/reports/reports/${savedReport.id}/entries/bulk/`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-CSRFToken": csrfToken,
            },
            body: JSON.stringify({ entries }),
          }
        );
        if (!entryRes.ok) {
          throw new Error("Failed while saving register entries");
        }

        // 2. Persist Phase-Wise Reports (Phase I, II, III)
        if (phaseReports.length > 0) {
          const phaseRes = await apiFetch(
            `/api/reports/reports/${savedReport.id}/phases/bulk/`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-CSRFToken": csrfToken,
              },
              body: JSON.stringify({ phases: phaseReports }),
            }
          );
          if (!phaseRes.ok) {
            throw new Error("Failed while saving phase-wise reports");
          }
        }

        // 3. Persist Company Records scoped to this report
        const compRes = await apiFetch(
          `/api/reports/reports/${savedReport.id}/companies/bulk/`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-CSRFToken": csrfToken,
            },
            body: JSON.stringify({ companies }),
          }
        );
        if (!compRes.ok) {
          const compErr = await compRes.json().catch(() => ({}));
          const detail =
            typeof compErr === "object"
              ? JSON.stringify(compErr).slice(0, 180)
              : "";
          throw new Error(
            `Failed while saving company records${detail ? `: ${detail}` : ""}`
          );
        }

        // Reload fresh computed statistics & nested children
        await Promise.all([
          loadReportData(selectedBatch, selectedProgram),
          fetchOptions(),
        ]);
      }

      setLastSaved(new Date().toLocaleTimeString());
      toast.success(
        `Draft saved for ${selectedProgram} (${selectedBatch})`
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Error saving report draft"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRecalculate = async () => {
    setRecalculating(true);
    try {
      if (report.id) {
        const csrfToken = getCookie("csrftoken") || "";
        const reportPayload = {
          ...report,
          batch: selectedBatch,
          program: selectedProgram,
        };
        delete reportPayload.register_entries;
        delete reportPayload.phase_reports;
        delete reportPayload.company_records;
        delete reportPayload.statistics;

        // Persist any unsaved in-memory edits before server recalculation so user edits are never reset
        const saveRes = await apiFetch(`/api/reports/reports/${report.id}/`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": csrfToken,
          },
          body: JSON.stringify(reportPayload),
        });
        if (!saveRes.ok) {
          throw new Error("Failed to sync report edits before recalculation");
        }

        await apiFetch(`/api/reports/reports/${report.id}/entries/bulk/`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRFToken": csrfToken,
          },
          body: JSON.stringify({ entries }),
        });

        const res = await apiFetch(
          `/api/reports/reports/${report.id}/recalculate/`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-CSRFToken": csrfToken,
            },
            body: JSON.stringify({ overwrite_phase1: true }),
          }
        );
        if (!res.ok) throw new Error("Recalculation failed");
        const updated: PlacementReport = await res.json();
        setReport(updated);
        setEntries(updated.register_entries || []);
        setPhaseReports(updated.phase_reports || []);
        if (updated.company_records) {
          setCompanies(updated.company_records);
        }
        await Promise.all([
          loadMasterSheetData(selectedBatch, selectedProgram),
          fetchOptions(),
        ]);
        setLastSaved(new Date().toLocaleTimeString());
        toast.success("Edits saved & all report sheets recalculated.");
      } else {
        const { entries: tagged } = normalizeEntriesWithDualOffers(entries);
        setEntries(tagged);
        const rebuiltPhase1 = buildPhase1ProcessesFromEntries(
          tagged,
          report.phase1_processes || []
        );
        setReport((prev) => ({
          ...prev,
          phase1_processes: rebuiltPhase1,
        }));
        toast.success("Recalculated dual offers & Phase-I drive metrics locally.");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to recalculate metrics."
      );
    } finally {
      setRecalculating(false);
    }
  };

  const handleSyncAfterEntryChange = async (
    updatedEntries: PlacementRegisterEntry[]
  ) => {
    const { entries: tagged } = normalizeEntriesWithDualOffers(updatedEntries);
    setEntries(tagged);

    if (report.id) {
      try {
        const csrfToken = getCookie("csrftoken") || "";
        const res = await apiFetch(
          `/api/reports/reports/${report.id}/entries/bulk/?sync=true&sync_phase1=true`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-CSRFToken": csrfToken,
            },
            body: JSON.stringify({ entries: tagged }),
          }
        );
        if (res.ok) {
          await Promise.all([
            loadReportData(selectedBatch, selectedProgram),
            loadMasterSheetData(selectedBatch, selectedProgram),
            fetchOptions(),
          ]);
          return;
        }
      } catch {
        // Fallback to local sync below
      }
    }

    const rebuiltPhase1 = buildPhase1ProcessesFromEntries(
      tagged,
      report.phase1_processes || []
    );
    setReport((prev) => ({
      ...prev,
      phase1_processes: rebuiltPhase1,
    }));
  };

  const handleSyncAfterCompanyChange = async (
    updatedCompanies: CompanyRecord[]
  ) => {
    setCompanies(updatedCompanies);
    if (report.id) {
      try {
        const csrfToken = getCookie("csrftoken") || "";
        const res = await apiFetch(
          `/api/reports/reports/${report.id}/companies/bulk/`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-CSRFToken": csrfToken,
            },
            body: JSON.stringify({ companies: updatedCompanies }),
          }
        );
        if (res.ok) {
          const savedList: CompanyRecord[] = await res.json();
          setCompanies(savedList);
          setLastSaved(new Date().toLocaleTimeString());
        }
      } catch {
        // Keep updated state locally so Save Draft can retry
      }
    }
  };



  const handleExportXlsx = async () => {
    if (!report.id) {
      toast.error("Please Save Draft or Generate the report before exporting.");
      return;
    }
    try {
      const res = await fetch(
        `${SERVER_URL}/api/reports/reports/${report.id}/export-xlsx/`,
        { credentials: "include" }
      );
      if (!res.ok) throw new Error(`Export failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `TCET_Placement_Report_${report.batch}_${report.program.replace(
        /[^\w.-]/g,
        "-"
      )}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Downloaded 4-sheet Excel report with charts.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed.");
    }
  };

  const handleUpdateReport = (updated: PlacementReport) => {
    setReport(updated);
  };

  const visibleDepartments = useMemo(() => {
    const batchPrograms = new Set(
      savedReports
        .filter((r) => r.batch === selectedBatch)
        .map((r) => r.program)
    );
    if (showAllDepartments || batchPrograms.size === 0) {
      return departments;
    }
    const filtered = departments.filter(
      (d) => batchPrograms.has(d.code) || d.code === selectedProgram
    );
    // Keep ALL first if present
    return [...filtered].sort((a, b) => {
      if (a.code === "ALL") return -1;
      if (b.code === "ALL") return 1;
      return 0;
    });
  }, [departments, savedReports, selectedBatch, selectedProgram, showAllDepartments]);

  const companyNames = useMemo(
    () =>
      Array.from(
        new Set([
          ...companies.map((c) => c.company_name),
          ...entries.map((e) => e.employer_name),
        ])
      ).filter(Boolean),
    [companies, entries]
  );

  return (
    <div className="min-h-screen bg-[#f0f4f8] text-slate-900 pb-12">
      {/* Top Action Header matching TCET white card theme */}
      <div className="bg-white border-b border-slate-200 px-5 py-4 shadow-sm no-print">
        <div className="max-w-[1440px] mx-auto flex flex-col gap-3">
          {/* Title Row + Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                Report Management
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {lastSaved && (
                <span className="text-[11px] text-slate-600 flex items-center gap-1 mr-1 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5 text-slate-600" /> Saved {lastSaved}
                </span>
              )}

              <button
                type="button"
                onClick={() => setIsMasterModalOpen(true)}
                className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
              >
                <Upload className="h-3.5 w-3.5 text-slate-600" /> Upload Master DB
              </button>

              {activeTab !== "mastersheet" && (
                <>
                  <button
                    type="button"
                    onClick={handleRecalculate}
                    disabled={recalculating || loading}
                    className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors disabled:opacity-50"
                    title="Recalculate Phase-I, Dual Offers, Phase-Wise breakdown & Stats from Register"
                  >
                    <Calculator className="h-3.5 w-3.5 text-slate-600" />
                    {recalculating ? "Calculating..." : "Recalculate"}
                  </button>

                  <button
                    type="button"
                    onClick={handleExportXlsx}
                    className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                    title="Download official 4-sheet Excel workbook with embedded bar charts"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-600" /> Export .xlsx
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsPrintOpen(true)}
                    className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                  >
                    <Printer className="h-3.5 w-3.5 text-slate-600" /> Preview &amp; Print
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  void loadReportData(selectedBatch, selectedProgram);
                  void loadMasterSheetData(selectedBatch, selectedProgram);
                  void fetchOptions();
                }}
                disabled={loading || masterLoading}
                className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-slate-600 ${loading ? "animate-spin" : ""}`}
                />
                Refresh
              </button>

              {activeTab !== "mastersheet" && (
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded-md bg-[#153f74] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0f2f58] transition-colors disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />{" "}
                  {saving ? "Saving..." : "Save Draft"}
                </button>
              )}
            </div>
          </div>

          {/* Department + Batch Selector Strip */}
          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Department:
              </label>
              <select
                value={selectedProgram}
                onChange={(e) => {
                  if (e.target.value === "__SHOW_ALL_DEPTS__") {
                    setShowAllDepartments(true);
                  } else {
                    handleCohortChange(selectedBatch, e.target.value);
                  }
                }}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#153f74] focus:border-[#0059b3] focus:outline-none"
              >
                {visibleDepartments.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.name}
                  </option>
                ))}
                {!showAllDepartments &&
                  visibleDepartments.length < departments.length && (
                    <option value="__SHOW_ALL_DEPTS__">
                      + Show All Departments...
                    </option>
                  )}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Batch:
              </label>
              {addingBatch ? (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={newBatchInput}
                    onChange={(e) => setNewBatchInput(e.target.value)}
                    placeholder="e.g. 2028"
                    maxLength={10}
                    autoFocus
                    className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 focus:border-[#0059b3] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newBatchInput.trim();
                      if (/^20\d{2}$/.test(clean)) {
                        setBatches((prev) =>
                          Array.from(new Set([clean, ...prev])).sort().reverse()
                        );
                        setAddingBatch(false);
                        setNewBatchInput("");
                        handleCohortChange(clean, selectedProgram);
                      } else {
                        toast.error("Enter a valid 4-digit year such as 2028.");
                      }
                    }}
                    className="rounded-md bg-[#0059b3] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#153f74]"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingBatch(false);
                      setNewBatchInput("");
                    }}
                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-600"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <select
                  value={selectedBatch}
                  onChange={(e) => {
                    if (e.target.value === "__NEW_BATCH__") {
                      setAddingBatch(true);
                    } else {
                      handleBatchChange(e.target.value);
                    }
                  }}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#153f74] focus:border-[#0059b3] focus:outline-none"
                >
                  {Array.from(new Set([selectedBatch, ...batches])).map((b) => (
                    <option key={b} value={b}>
                      {b} Batch
                    </option>
                  ))}
                  <option value="__NEW_BATCH__">+ Add New Batch Year...</option>
                </select>
              )}
            </div>
          </div>

          {/* Empty / New Cohort Notice Bar */}
          {!loading && !reportExistsInDb && activeTab !== "mastersheet" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
              <span>
                No saved report found yet for{" "}
                <strong>
                  {selectedProgram} ({selectedBatch} Batch)
                </strong>
                . Open the Digital Mastersheet to enter rows or upload a Master Database file.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleTabChange("mastersheet")}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 hover:bg-slate-100"
                >
                  Open Digital Mastersheet
                </button>
                <button
                  type="button"
                  onClick={() => setIsMasterModalOpen(true)}
                  className="rounded bg-[#153f74] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0f2f58]"
                >
                  Upload Master DB
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Category Navigation Tabs matching Excel's 4 sheets */}
      <div className="max-w-[1440px] mx-auto px-5 mt-5 no-print">
        <TextTabs
          tabs={TABS}
          activeKey={activeTab}
          onChange={handleTabChange}
          idPrefix="report-main-tab"
        />
      </div>

      {/* Main Container */}
      <div className="max-w-[1440px] mx-auto px-5 mt-5">
        {loading ? (
          <div className="bg-white rounded-xl border border-slate-200 p-12 flex flex-col items-center justify-center text-slate-400">
            <RefreshCw className="h-8 w-8 animate-spin mb-2 text-[#0059b3]" />
            <p className="text-sm font-medium">
              Loading {selectedProgram} ({selectedBatch}) Placement Report...
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {activeTab === "mastersheet" && (
              <MasterSheetTab
                batch={selectedBatch}
                program={selectedProgram}
                companyNames={companyNames}
                loading={masterLoading}
                initialRows={masterRows}
                initialCountMode={masterCountMode}
                initialCohortCounts={masterCohortCounts}
                existsInDb={reportExistsInDb}
                onDirtyChange={setMasterDirty}
                onSavedAndSynced={({
                  report: updatedReport,
                  rows: savedRows,
                  countMode: nextMode,
                  cohortCounts: nextCounts,
                }) => {
                  setReport(updatedReport);
                  setReportExistsInDb(true);
                  setEntries(updatedReport.register_entries || []);
                  setPhaseReports(updatedReport.phase_reports || []);
                  setCompanies(updatedReport.company_records || []);
                  setMasterRows(savedRows);
                  setMasterCountMode(nextMode);
                  setMasterCohortCounts(nextCounts);
                  setLastSaved(new Date().toLocaleTimeString());
                  void fetchOptions();
                }}
              />
            )}

            {activeTab === "report" && (
              <ReportTab
                report={report}
                entries={entries}
                phaseReports={phaseReports}
                onUpdateReport={handleUpdateReport}
              />
            )}

            {activeTab === "phasewise" && (
              <PhaseWiseTab
                report={report}
                phaseReports={phaseReports}
                onUpdatePhases={setPhaseReports}
                subtab={subtab}
                onSubTabChange={(phaseKey) => {
                  navigate(
                    `/staff/reports/phasewise/${phaseKey}${searchSuffix}`
                  );
                }}
              />
            )}

            {activeTab === "companies" && (
              <ListOfCompanyTab
                report={report}
                companies={companies}
                onUpdateCompanies={setCompanies}
                onCompaniesChangedAndSync={handleSyncAfterCompanyChange}
                loading={companiesLoading}
                error={companiesError}
                onRetry={() => loadReportData(selectedBatch, selectedProgram)}
              />
            )}

            {activeTab === "register" && (
              <PlacementRegisterTab
                report={report}
                entries={entries}
                companyNames={companyNames}
                onUpdateEntries={setEntries}
                onSaveReport={handleUpdateReport}
                onEntriesChangedAndSync={handleSyncAfterEntryChange}
              />
            )}
          </div>
        )}
      </div>

      {/* Upload Master Database Modal */}
      <MasterUploadModal
        open={isMasterModalOpen}
        onClose={() => setIsMasterModalOpen(false)}
        departments={departments}
        batches={batches}
        currentBatch={selectedBatch}
        currentProgram={selectedProgram}
        onSuccessSelectReport={(nextBatch, nextProgram) => {
          void fetchOptions();
          if (nextBatch === selectedBatch && nextProgram === selectedProgram) {
            void loadReportData(nextBatch, nextProgram);
            void loadMasterSheetData(nextBatch, nextProgram);
          } else {
            setMasterDirty(false);
            setSelectedBatch(nextBatch);
            setSelectedProgram(nextProgram);
            setSearchParams({ batch: nextBatch, program: nextProgram });
          }
        }}
      />

      {/* Print Preview Modal */}
      <PrintReportModal
        isOpen={isPrintOpen}
        onClose={() => setIsPrintOpen(false)}
        report={report}
        entries={entries}
        companies={companies}
        phaseReports={phaseReports}
        defaultView={activeTab === "mastersheet" ? "report" : activeTab}
      />
    </div>
  );
};

export default ReportManagement;
