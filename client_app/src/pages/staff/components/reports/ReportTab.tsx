import React, { useMemo, useState } from "react";
import { Eye, Edit3, Plus, Trash2 } from "lucide-react";
import {
  PlacementReport,
  PlacementRegisterEntry,
  PhaseWiseReport,
  Phase1Process,
  DEFAULT_SIGNATORIES,
  calculateStats,
  countUniquePhase1Companies,
  normalizeEntriesWithDualOffers,
} from "./types";
import { TextTabs } from "./TextTabs";
import { ReportStatisticsCharts } from "./ReportStatisticsCharts";

interface Props {
  report: PlacementReport;
  entries: PlacementRegisterEntry[];
  phaseReports?: PhaseWiseReport[];
  onUpdateReport?: (updatedReport: PlacementReport) => void;
}

// Keep empty array export to avoid MCA sample data leakage into other departments
export const DEFAULT_PHASE1_PROCESSES: Phase1Process[] = [];

const DEFAULT_ACCREDITING_BODIES = [
  "NBA",
  "NIRF",
  "AICTE / CII",
  "ARIIA",
  "Times",
  "India Today",
  "Week",
  "NAAC",
  "ISO",
];

type ModeKey = "official" | "edit";

export const ReportTab: React.FC<Props> = ({
  report,
  entries,
  phaseReports = [],
  onUpdateReport,
}) => {
  const [mode, setMode] = useState<ModeKey>("official");
  const [newCopyTo, setNewCopyTo] = useState("");

  const processes = report.phase1_processes || [];

  const computed = useMemo(() => {
    const serverStats = report.statistics;
    const { uniqueStudents, dualStudents } = normalizeEntriesWithDualOffers(entries);

    const onCampusEntries = entries.filter((e) => e.campus_on_off !== "OFF");
    const offCampusEntries = entries.filter((e) => e.campus_on_off === "OFF");

    const singleOffersOnCampus =
      serverStats?.single_offers_on_campus ??
      new Set(
        onCampusEntries.map((e) =>
          (e.tnp_uid || e.student_name).trim().toUpperCase()
        )
      ).size;

    const totalOffers = serverStats?.total_offers ?? entries.length;
    const offCampusUnique =
      serverStats?.off_campus_unique ??
      new Set(
        offCampusEntries.map((e) =>
          (e.tnp_uid || e.student_name).trim().toUpperCase()
        )
      ).size;

    const cumulativePlaced =
      serverStats?.cumulative_total ?? uniqueStudents;

    const companiesVisitedPhase1 =
      serverStats?.companies_visited && processosCountMatches(serverStats.companies_visited, processes)
        ? serverStats.companies_visited
        : countUniquePhase1Companies(processes);

    const processSelectedSum = processes.reduce(
      (sum, p) => sum + (Number(p.selected) || 0),
      0
    );

    const admitted = report.admitted_final_year || 0;
    const optOut = report.opt_out || 0;
    const interested = report.interested || Math.max(0, admitted - optOut);
    const eligible = report.eligible || 0;
    const notEligible =
      report.not_eligible || Math.max(0, interested - eligible);

    const salaryVals = entries
      .map((e) => e.salary_lpa)
      .filter((v): v is number => v !== null && v > 0);
    const stipendVals = entries
      .map((e) => Number(String(e.stipend_offered || "").replace(/[^\d.]/g, "")))
      .filter((v) => Number.isFinite(v) && v > 0);

    const salaryStats =
      entries.length > 0 || !serverStats?.salary
        ? calculateStats(salaryVals)
        : serverStats.salary;
    const stipendStats =
      entries.length > 0 || !serverStats?.stipend
        ? calculateStats(stipendVals)
        : serverStats.stipend;

    const cat1Cat2Count =
      entries.length > 0
        ? entries.filter(
            (e) =>
              e.employer_category === "CAT-1" || e.employer_category === "CAT-2"
          ).length
        : processes
            .filter(
              (p) =>
                p.employer_category === "CAT-1" ||
                p.employer_category === "CAT-2"
            )
            .reduce((s, p) => s + (Number(p.selected) || 0), 0);

    const pctPlacedInterested =
      interested > 0 ? Number(((cumulativePlaced / interested) * 100).toFixed(2)) : 0;
    const pctPlacedEligible =
      eligible > 0 ? Number(((cumulativePlaced / eligible) * 100).toFixed(2)) : 0;
    const pctNotElig =
      notEligible > 0
        ? Number(((offCampusUnique / notEligible) * 100).toFixed(2))
        : 0;
    const superDreamPct =
      interested > 0 ? Number(((cat1Cat2Count / interested) * 100).toFixed(2)) : 0;

    const phase1Summary = phaseReports.find((p) => p.phase === "I");
    const higherStudiesCount =
      (phase1Summary?.opted_higher_studies || 0) + optOut;
    const nbaIndex =
      admitted > 0
        ? Number((((cumulativePlaced + optOut) / admitted) * 100).toFixed(2))
        : 0;
    const avgPlacementIndex =
      admitted > 0 ? Number((cumulativePlaced / admitted).toFixed(4)) : 0;

    const optOutPct =
      admitted > 0 ? Number(((optOut / admitted) * 100).toFixed(2)) : 0;
    const interestedPct =
      admitted > 0 ? Number(((interested / admitted) * 100).toFixed(2)) : 0;
    const eligiblePct =
      interested > 0 ? Number(((eligible / interested) * 100).toFixed(2)) : 0;
    const notEligiblePct =
      interested > 0 ? Number(((notEligible / interested) * 100).toFixed(2)) : 0;

    return {
      admitted,
      optOut,
      interested,
      eligible,
      notEligible,
      companiesVisitedPhase1,
      singleOffersOnCampus,
      dualStudents,
      totalOffers,
      processSelectedSum,
      offCampusUnique,
      cumulativePlaced,
      pctPlacedInterested,
      pctPlacedEligible,
      pctNotElig,
      cat1Cat2Count,
      superDreamPct,
      salaryStats,
      stipendStats,
      higherStudiesCount,
      nbaIndex,
      avgPlacementIndex,
      optOutPct,
      interestedPct,
      eligiblePct,
      notEligiblePct,
    };
  }, [report, entries, processes, phaseReports]);

  const updateReportField = <K extends keyof PlacementReport>(
    field: K,
    val: PlacementReport[K]
  ) => {
    if (!onUpdateReport) return;
    onUpdateReport({ ...report, [field]: val });
  };

  const updateConsentCount = (
    field:
      | "admitted_final_year"
      | "opt_out"
      | "interested"
      | "eligible"
      | "not_eligible",
    raw: number
  ) => {
    if (!onUpdateReport) return;
    const val = Math.max(0, raw || 0);
    const next = { ...report, [field]: val };
    if (field === "admitted_final_year" || field === "opt_out") {
      next.interested = Math.max(0, next.admitted_final_year - next.opt_out);
      next.not_eligible = Math.max(0, next.interested - next.eligible);
    } else if (field === "interested" || field === "eligible") {
      next.not_eligible = Math.max(0, next.interested - next.eligible);
    }
    onUpdateReport(next);
  };

  const updateProcessRow = (
    idx: number,
    field: keyof Phase1Process,
    val: string | number
  ) => {
    if (!onUpdateReport) return;
    const next = processes.map((row, i) => {
      if (i !== idx) return row;
      const updated = { ...row, [field]: val };
      const sel = Number(updated.selected) || 0;
      const app = Number(updated.appeared) || 0;
      updated.pct_age =
        app > 0 && sel >= 0
          ? `${((sel / app) * 100).toFixed(2)}%`
          : "In Process";
      return updated;
    });
    updateReportField("phase1_processes", next);
  };

  const handleAddProcessRow = () => {
    if (!onUpdateReport) return;
    const maxSr = processes.reduce(
      (m, p) => Math.max(m, Number(p.sr_no) || 0),
      0
    );
    const newRow: Phase1Process = {
      sr_no: maxSr + 1,
      notice_month: new Date().toLocaleString("en-US", { month: "long" }),
      date_of_process: "—",
      name_of_employer: "",
      employer_category: "CAT-3",
      type_of_placement: "Regular",
      salary_lpa: "0.00",
      selected: 0,
      appeared: 0,
      pct_age: "In Process",
    };
    updateReportField("phase1_processes", [...processes, newRow]);
  };

  const handleDeleteProcessRow = (idx: number) => {
    if (!onUpdateReport) return;
    updateReportField(
      "phase1_processes",
      processes.filter((_, i) => i !== idx)
    );
  };

  const updateSignatory = (
    role: "clerk" | "placement_officer" | "dean" | "vice_principal",
    field: "name" | "designation" | "date",
    value: string
  ) => {
    if (!onUpdateReport) return;
    const sigs = { ...(report.signatories || DEFAULT_SIGNATORIES) };
    sigs[role] = {
      ...(sigs[role] || { name: "", designation: "", date: "" }),
      [field]: value,
    };
    updateReportField("signatories", sigs);
  };

  const accreditingValues: Record<string, string> =
    report.extra_metadata?.accrediting_bodies || {};

  const updateAccreditingValue = (bodyName: string, value: string) => {
    if (!onUpdateReport) return;
    const nextMeta = {
      ...(report.extra_metadata || {}),
      accrediting_bodies: {
        ...accreditingValues,
        [bodyName]: value,
      },
    };
    updateReportField("extra_metadata", nextMeta);
  };

  const fmtStat = (v: number | null | undefined) =>
    v != null ? Number(v).toFixed(2) : "—";

  const modeTabs: { key: ModeKey; label: string; icon?: React.ReactNode }[] = [
    { key: "official", label: "Official View", icon: <Eye className="w-4 h-4" /> },
    { key: "edit", label: "Edit Workspace", icon: <Edit3 className="w-4 h-4" /> },
  ];

  const rowCount = Math.max(processes.length, 1);

  return (
    <div className="space-y-4">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <TextTabs
          tabs={modeTabs}
          activeKey={mode}
          onChange={setMode}
          idPrefix="report-mode-tab"
        />
        <span className="text-xs text-slate-500">
          {mode === "edit"
            ? "Edit Phase-I processes, student consent counts, accrediting scores, and signatories."
            : "Showing official, printable report preview with active calculated statistics & charts."}
        </span>
      </div>

      {/* Main Sheet 1 Document Container */}
      <div className="official-doc-card rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-5">
        {/* Institutional Banner matching Excel rows 1-5 */}
        <div className="border border-slate-300 rounded-md overflow-hidden">
          <div className="bg-slate-50 px-4 py-2.5 text-center border-b border-slate-300">
            <h2 className="text-lg font-extrabold tracking-widest text-slate-900">
              TCET
            </h2>
            <p className="text-sm font-bold text-[#153f74]">
              Placement Data Analysis ({report.batch} Batch) — {report.program}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 px-4 py-2 text-[11px] font-semibold text-slate-700 bg-white sm:grid-cols-4">
            <div>
              {mode === "edit" ? (
                <input
                  type="text"
                  value={report.ref_no}
                  onChange={(e) => updateReportField("ref_no", e.target.value)}
                  className="w-full rounded border border-slate-300 px-2 py-0.5 text-[11px]"
                />
              ) : (
                report.ref_no || "TCET/TNP/FRM/IP-06/09"
              )}
            </div>
            <div className="sm:text-center">
              Revision:{" "}
              {mode === "edit" ? (
                <select
                  value={report.revision}
                  onChange={(e) => updateReportField("revision", e.target.value)}
                  className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px]"
                >
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="C">C</option>
                </select>
              ) : (
                <span className="text-[#0059b3] font-bold">
                  {report.revision || "B"}
                </span>
              )}
            </div>
            <div>
              REF:{" "}
              {mode === "edit" ? (
                <input
                  type="text"
                  value={report.report_no}
                  onChange={(e) => updateReportField("report_no", e.target.value)}
                  className="w-3/4 rounded border border-slate-300 px-2 py-0.5 text-[11px]"
                />
              ) : (
                report.report_no || `TCET/ T&P / REP`
              )}
            </div>
            <div className="sm:text-right">
              Date:{" "}
              {mode === "edit" ? (
                <input
                  type="date"
                  value={report.report_date || ""}
                  onChange={(e) =>
                    updateReportField("report_date", e.target.value || null)
                  }
                  className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px]"
                />
              ) : (
                report.report_date || "—"
              )}
            </div>
          </div>
          <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-1 text-[10px] italic text-slate-600 text-center">
            Employer Category Cat-1 represents Super Dream Companies, Cat-2 represents Dream Companies, and Cat-3 represents Normal Companies.
          </div>
        </div>

        {/* KPI Strip matching TCET Blue Summary Tiles */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7 no-print">
          {[
            { label: "Admitted (02)", value: computed.admitted, tone: "text-slate-900" },
            { label: "Opt Out (02)", value: computed.optOut, tone: "text-slate-700" },
            { label: "Interested (Auto)", value: computed.interested, tone: "text-[#153f74]" },
            { label: "Eligible (02)", value: computed.eligible, tone: "text-slate-900" },
            { label: "Not Eligible (Auto)", value: computed.notEligible, tone: "text-slate-700" },
            {
              label: "Companies Visited",
              value: computed.companiesVisitedPhase1,
              tone: "text-slate-900",
            },
            {
              label: "Placed (Unique / Offers)",
              value: `${computed.cumulativePlaced} / ${computed.totalOffers}`,
              tone: "text-[#0059b3]",
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-center"
            >
              <div className="text-[10px] font-semibold text-slate-500">
                {kpi.label}
              </div>
              <div className={`text-base font-extrabold mt-0.5 ${kpi.tone}`}>
                {kpi.value}
              </div>
            </div>
          ))}
        </div>

        {/* Editable Admission/Consent Card when in Edit Workspace */}
        {mode === "edit" && (
          <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-3.5 space-y-2 no-print">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-[#153f74]">
                Section 02 — Students Admission, Consent &amp; Eligibility ({report.program})
              </h4>
              <span className="text-[11px] text-slate-500">
                Interested &amp; Not Eligible auto-calculate from Admitted, Opt Out &amp; Eligible
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Admitted
                </label>
                <input
                  type="number"
                  min={0}
                  value={report.admitted_final_year}
                  onChange={(e) =>
                    updateConsentCount(
                      "admitted_final_year",
                      Number(e.target.value)
                    )
                  }
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Opt Out
                </label>
                <input
                  type="number"
                  min={0}
                  value={report.opt_out}
                  onChange={(e) =>
                    updateConsentCount("opt_out", Number(e.target.value))
                  }
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Interested
                </label>
                <input
                  type="number"
                  min={0}
                  value={report.interested}
                  onChange={(e) =>
                    updateConsentCount("interested", Number(e.target.value))
                  }
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Eligible
                </label>
                <input
                  type="number"
                  min={0}
                  value={report.eligible}
                  onChange={(e) =>
                    updateConsentCount("eligible", Number(e.target.value))
                  }
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Not Eligible
                </label>
                <input
                  type="number"
                  min={0}
                  value={report.not_eligible}
                  onChange={(e) =>
                    updateConsentCount("not_eligible", Number(e.target.value))
                  }
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1"
                />
              </div>
            </div>
          </div>
        )}

        {/* SECTION 01, 02, 03 Combined Phase-I Table */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 border-l-4 border-[#0059b3] pl-2.5">
                1. Placement Statistics for Phase-I (01) — {report.program}
              </h3>
              <p className="text-[11px] text-slate-500 pl-3">
                Individual drive processes alongside admission consent &amp; Phase-I unique placements
              </p>
            </div>
            {onUpdateReport && (
              <button
                type="button"
                onClick={() => {
                  if (mode !== "edit") setMode("edit");
                  handleAddProcessRow();
                }}
                className="inline-flex items-center gap-1 rounded bg-[#0059b3] px-3 py-1 text-xs font-semibold text-white hover:bg-[#153f74] no-print"
              >
                <Plus className="h-3.5 w-3.5" /> Add Single Drive Row
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-md border border-slate-300">
            <table className="w-full text-[11px] official-excel-table">
              <thead>
                <tr className="bg-[#e8f0fe] text-slate-900">
                  <th colSpan={7} className="text-center">
                    Placement Statistics for Phase-I (01)
                  </th>
                  <th colSpan={3} className="text-center text-[#153f74]">
                    {report.program}
                  </th>
                  {mode === "official" && (
                    <>
                      <th colSpan={6} className="text-center">
                        Students Admission, Consent &amp; Eligibility (02)
                      </th>
                      <th colSpan={2} className="text-center">
                        Single Offer Phase-I (03)
                      </th>
                    </>
                  )}
                  {mode === "edit" && <th className="w-10 text-center">Del</th>}
                </tr>
                <tr className="bg-slate-100 text-slate-700 text-[10px]">
                  <th className="w-9 text-center">Sr.</th>
                  <th className="text-left">Month</th>
                  <th className="text-center">Date</th>
                  <th className="text-left min-w-[155px]">Name of Employer</th>
                  <th className="text-center">Cat.</th>
                  <th className="text-center">Type</th>
                  <th className="text-right">Salary LPA</th>
                  <th className="text-center">Sel.</th>
                  <th className="text-center">App.</th>
                  <th className="text-center">%</th>
                  {mode === "official" && (
                    <>
                      <th className="text-center">Adm.</th>
                      <th className="text-center">Opt Out</th>
                      <th className="text-center">Int.</th>
                      <th className="text-center">Elig.</th>
                      <th className="text-center">Not Elig.</th>
                      <th className="text-center">Co.</th>
                      <th className="text-center">Placed</th>
                      <th className="text-center">%</th>
                    </>
                  )}
                  {mode === "edit" && <th className="text-center">—</th>}
                </tr>
              </thead>
              <tbody>
                {processes.length === 0 ? (
                  <tr>
                    <td
                      colSpan={mode === "official" ? 18 : 11}
                      className="py-8 text-center text-slate-500"
                    >
                      No Phase-I drive rows recorded yet for{" "}
                      <strong>
                        {report.program} ({report.batch} Batch)
                      </strong>
                      . Upload a Master Database, Sync from Portal DB, or add rows manually in Edit Workspace.
                    </td>
                  </tr>
                ) : (
                  processes.map((proc, idx) => (
                    <tr
                      key={`proc-row-${idx}`}
                      className="hover:bg-blue-50/40"
                    >
                      <td className="text-center font-semibold">
                        {mode === "edit" ? (
                          <input
                            type="number"
                            value={proc.sr_no}
                            onChange={(e) =>
                              updateProcessRow(
                                idx,
                                "sr_no",
                                Number(e.target.value) || 1
                              )
                            }
                            className="w-10 rounded border border-slate-300 bg-white text-slate-900 px-1 py-0.5 text-center"
                          />
                        ) : (
                          proc.sr_no
                        )}
                      </td>
                      <td>
                        {mode === "edit" ? (
                          <input
                            type="text"
                            value={proc.notice_month}
                            onChange={(e) =>
                              updateProcessRow(idx, "notice_month", e.target.value)
                            }
                            className="w-20 rounded border border-slate-300 bg-white text-slate-900 px-1.5 py-0.5"
                          />
                        ) : (
                          proc.notice_month || "—"
                        )}
                      </td>
                      <td className="text-center whitespace-nowrap">
                        {mode === "edit" ? (
                          <input
                            type="text"
                            value={proc.date_of_process}
                            onChange={(e) =>
                              updateProcessRow(
                                idx,
                                "date_of_process",
                                e.target.value
                              )
                            }
                            className="w-24 rounded border border-slate-300 bg-white text-slate-900 px-1.5 py-0.5"
                          />
                        ) : (
                          proc.date_of_process || "—"
                        )}
                      </td>
                      <td className="font-semibold text-slate-900">
                        {mode === "edit" ? (
                          <input
                            type="text"
                            value={proc.name_of_employer}
                            onChange={(e) =>
                              updateProcessRow(
                                idx,
                                "name_of_employer",
                                e.target.value
                              )
                            }
                            placeholder="Company name"
                            className="w-full min-w-[140px] rounded border border-slate-300 bg-white text-slate-900 px-1.5 py-0.5"
                          />
                        ) : (
                          proc.name_of_employer
                        )}
                      </td>
                      <td className="text-center">
                        {mode === "edit" ? (
                          <select
                            value={proc.employer_category}
                            onChange={(e) =>
                              updateProcessRow(
                                idx,
                                "employer_category",
                                e.target.value
                              )
                            }
                            className="rounded border border-slate-300 bg-white px-1 py-0.5"
                          >
                            <option value="CAT-1">CAT-1</option>
                            <option value="CAT-2">CAT-2</option>
                            <option value="CAT-3">CAT-3</option>
                          </select>
                        ) : (
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              proc.employer_category === "CAT-1"
                                ? "bg-indigo-100 text-indigo-800"
                                : proc.employer_category === "CAT-2"
                                ? "bg-blue-100 text-[#153f74]"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {proc.employer_category}
                          </span>
                        )}
                      </td>
                      <td className="text-center whitespace-nowrap">
                        {mode === "edit" ? (
                          <select
                            value={proc.type_of_placement}
                            onChange={(e) =>
                              updateProcessRow(
                                idx,
                                "type_of_placement",
                                e.target.value
                              )
                            }
                            className="rounded border border-slate-300 bg-white px-1 py-0.5"
                          >
                            <option value="Regular">Regular</option>
                            <option value="HackwithInfy">HackwithInfy</option>
                            <option value="AEDP">AEDP</option>
                            <option value="PLI">PLI</option>
                            <option value="OJT">OJT</option>
                            <option value="Off-Campus">Off-Campus</option>
                          </select>
                        ) : (
                          proc.type_of_placement
                        )}
                      </td>
                      <td className="text-right font-semibold">
                        {mode === "edit" ? (
                          <input
                            type="text"
                            value={proc.salary_lpa}
                            onChange={(e) =>
                              updateProcessRow(idx, "salary_lpa", e.target.value)
                            }
                            className="w-16 rounded border border-slate-300 px-1.5 py-0.5 text-right"
                          />
                        ) : (
                          proc.salary_lpa
                        )}
                      </td>
                      <td className="text-center font-bold text-emerald-700">
                        {mode === "edit" ? (
                          <input
                            type="number"
                            min={0}
                            value={proc.selected}
                            onChange={(e) =>
                              updateProcessRow(
                                idx,
                                "selected",
                                Number(e.target.value) || 0
                              )
                            }
                            className="w-12 rounded border border-slate-300 px-1 py-0.5 text-center"
                          />
                        ) : (
                          proc.selected
                        )}
                      </td>
                      <td className="text-center">
                        {mode === "edit" ? (
                          <input
                            type="number"
                            min={0}
                            value={proc.appeared}
                            onChange={(e) =>
                              updateProcessRow(
                                idx,
                                "appeared",
                                Number(e.target.value) || 0
                              )
                            }
                            className="w-12 rounded border border-slate-300 px-1 py-0.5 text-center"
                          />
                        ) : (
                          proc.appeared
                        )}
                      </td>
                      <td className="text-center whitespace-nowrap">
                        {proc.pct_age || "—"}
                      </td>

                      {/* Sections 02 & 03 merged cleanly across all rows on Official View */}
                      {mode === "official" && idx === 0 && (
                        <>
                          <td
                            rowSpan={rowCount}
                            className="text-center font-bold bg-slate-50/70"
                          >
                            {computed.admitted}
                          </td>
                          <td
                            rowSpan={rowCount}
                            className="text-center font-bold bg-slate-50/70"
                          >
                            {computed.optOut}
                          </td>
                          <td
                            rowSpan={rowCount}
                            className="text-center font-bold text-[#153f74] bg-slate-50/70"
                          >
                            {computed.interested}
                          </td>
                          <td
                            rowSpan={rowCount}
                            className="text-center font-bold bg-slate-50/70"
                          >
                            {computed.eligible}
                          </td>
                          <td
                            rowSpan={rowCount}
                            className="text-center font-bold bg-slate-50/70"
                          >
                            {computed.notEligible}
                          </td>
                          <td
                            rowSpan={rowCount}
                            className="text-center font-bold text-[#153f74] bg-slate-50/70"
                          >
                            {computed.companiesVisitedPhase1}
                          </td>
                          <td
                            rowSpan={rowCount}
                            className="text-center font-extrabold text-[#0059b3] bg-blue-50/50"
                          >
                            {computed.singleOffersOnCampus || computed.cumulativePlaced}
                          </td>
                          <td
                            rowSpan={rowCount}
                            className="text-center font-bold text-[#153f74] bg-blue-50/50"
                          >
                            {computed.pctPlacedInterested}%
                          </td>
                        </>
                      )}

                      {mode === "edit" && (
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteProcessRow(idx)}
                            className="rounded bg-transparent p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            title="Delete drive row"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
              {processes.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-100 font-bold text-slate-900">
                    <td colSpan={7} className="text-right pr-3">
                      Total Offers / Phase-I Processes ({computed.dualStudents} Dual Offer Student{computed.dualStudents === 1 ? "" : "s"})
                    </td>
                    <td className="text-center text-emerald-700">
                      {computed.processSelectedSum || computed.totalOffers}
                    </td>
                    <td colSpan={mode === "official" ? 8 : 3} />
                    {mode === "official" && (
                      <>
                        <td className="text-center text-[#0059b3]">
                          {computed.singleOffersOnCampus || computed.cumulativePlaced}
                        </td>
                        <td className="text-center">{computed.pctPlacedInterested}%</td>
                      </>
                    )}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        {/* SECTIONS 04–07 TABLE + SIDE-BY-SIDE BAR CHARTS ROW */}
        <div className="space-y-5">
          {/* 5-column Excel Sections 04-07 */}
          <div className="overflow-x-auto rounded-md border border-slate-300 print-avoid-break">
            <div className="bg-[#e8f0fe] px-3.5 py-2 text-xs font-bold text-[#153f74] border-b border-slate-300">
              2. Placement Summary &amp; Package Statistics (Sections 04 – 07)
            </div>
            <table className="w-full text-[11px] official-excel-table">
              <thead>
                <tr className="bg-slate-100 text-slate-800">
                  <th className="w-12 text-center">Sec.</th>
                  <th className="text-left">Particulars / Parameter</th>
                  <th className="w-24 text-center">{report.program}</th>
                  <th className="w-24 text-center">% / Scale</th>
                  <th className="w-24 text-center">Batch ({report.batch})</th>
                </tr>
              </thead>
              <tbody>
                {/* 04 */}
                <tr>
                  <td rowSpan={2} className="text-center font-bold bg-slate-50">
                    04
                  </td>
                  <td className="font-medium">
                    No of Students Placed (On-Campus — Single Offers / Total Offers)
                  </td>
                  <td className="text-center font-bold text-[#153f74]">
                    {computed.singleOffersOnCampus}
                  </td>
                  <td className="text-center text-slate-600">
                    {computed.totalOffers} offers
                  </td>
                  <td className="text-center font-semibold">
                    {computed.singleOffersOnCampus}
                  </td>
                </tr>
                <tr>
                  <td className="font-medium">
                    No of Students Placed (Off-Campus)
                  </td>
                  <td className="text-center font-bold">
                    {computed.offCampusUnique}
                  </td>
                  <td className="text-center text-slate-500">—</td>
                  <td className="text-center font-semibold">
                    {computed.offCampusUnique}
                  </td>
                </tr>

                {/* 05 */}
                <tr>
                  <td rowSpan={5} className="text-center font-bold bg-slate-50">
                    05
                  </td>
                  <td>Students Admitted in Final Year</td>
                  <td className="text-center font-bold">{computed.admitted}</td>
                  <td className="text-center">100.00%</td>
                  <td className="text-center">{computed.admitted}</td>
                </tr>
                <tr>
                  <td>Opt Out (Higher Studies / Entrepreneurship)</td>
                  <td className="text-center font-bold">{computed.optOut}</td>
                  <td className="text-center">{computed.optOutPct}%</td>
                  <td className="text-center">{computed.optOut}</td>
                </tr>
                <tr>
                  <td>Students Interested for Placement</td>
                  <td className="text-center font-bold text-[#153f74]">
                    {computed.interested}
                  </td>
                  <td className="text-center">{computed.interestedPct}%</td>
                  <td className="text-center">{computed.interested}</td>
                </tr>
                <tr>
                  <td>Students Eligible for Placement</td>
                  <td className="text-center font-bold">{computed.eligible}</td>
                  <td className="text-center">{computed.eligiblePct}%</td>
                  <td className="text-center">{computed.eligible}</td>
                </tr>
                <tr>
                  <td>Students Not Eligible for Placement</td>
                  <td className="text-center font-bold">{computed.notEligible}</td>
                  <td className="text-center">{computed.notEligiblePct}%</td>
                  <td className="text-center">{computed.notEligible}</td>
                </tr>

                {/* 06 */}
                <tr>
                  <td rowSpan={4} className="text-center font-bold bg-slate-50">
                    06
                  </td>
                  <td className="font-bold text-slate-900">
                    Total No. of Students Placed (Cumulative On + Off)
                  </td>
                  <td className="text-center font-extrabold text-emerald-700">
                    {computed.cumulativePlaced}
                  </td>
                  <td className="text-center font-bold text-[#0059b3]">
                    {computed.pctPlacedInterested}% (Int.)
                  </td>
                  <td className="text-center font-bold">
                    {computed.cumulativePlaced}
                  </td>
                </tr>
                <tr>
                  <td>% Placement wrt Eligible Students</td>
                  <td className="text-center font-semibold">
                    {computed.cumulativePlaced} / {computed.eligible}
                  </td>
                  <td className="text-center font-bold text-[#153f74]">
                    {computed.pctPlacedEligible}%
                  </td>
                  <td className="text-center">{computed.pctPlacedEligible}%</td>
                </tr>
                <tr>
                  <td>% Placement wrt Not-Eligible Students</td>
                  <td className="text-center">
                    {computed.offCampusUnique} / {computed.notEligible}
                  </td>
                  <td className="text-center">{computed.pctNotElig}%</td>
                  <td className="text-center">{computed.pctNotElig}%</td>
                </tr>
                <tr>
                  <td>Super Dream &amp; Dream Placements (CAT-1 &amp; CAT-2)</td>
                  <td className="text-center font-bold text-[#153f74]">
                    {computed.cat1Cat2Count}
                  </td>
                  <td className="text-center font-bold text-[#0059b3]">
                    {computed.superDreamPct}%
                  </td>
                  <td className="text-center">{computed.cat1Cat2Count}</td>
                </tr>

                {/* 07: Stipend + Salary */}
                <tr>
                  <td rowSpan={6} className="text-center font-bold bg-slate-50">
                    07
                  </td>
                  <td>Stipend Offered During PLI (Max / Avg — INR)</td>
                  <td className="text-center font-mono">
                    {fmtStat(computed.stipendStats.max)}
                  </td>
                  <td className="text-center font-mono">
                    Avg: {fmtStat(computed.stipendStats.avg)}
                  </td>
                  <td className="text-center font-mono">
                    Med: {fmtStat(computed.stipendStats.median)}
                  </td>
                </tr>
                <tr>
                  <td className="font-semibold">Salary Maximum (INR - LPA)</td>
                  <td className="text-center font-bold text-[#153f74]">
                    {fmtStat(computed.salaryStats.max)}
                  </td>
                  <td className="text-center">LPA</td>
                  <td className="text-center font-semibold">
                    {fmtStat(computed.salaryStats.max)}
                  </td>
                </tr>
                <tr>
                  <td>Salary Minimum (INR - LPA)</td>
                  <td className="text-center font-bold">
                    {fmtStat(computed.salaryStats.min)}
                  </td>
                  <td className="text-center">LPA</td>
                  <td className="text-center">{fmtStat(computed.salaryStats.min)}</td>
                </tr>
                <tr>
                  <td className="font-semibold">Salary Average (INR - LPA)</td>
                  <td className="text-center font-bold text-[#0059b3]">
                    {fmtStat(computed.salaryStats.avg)}
                  </td>
                  <td className="text-center">LPA</td>
                  <td className="text-center font-semibold">
                    {fmtStat(computed.salaryStats.avg)}
                  </td>
                </tr>
                <tr>
                  <td>Salary Median (INR - LPA)</td>
                  <td className="text-center font-bold">
                    {fmtStat(computed.salaryStats.median)}
                  </td>
                  <td className="text-center">LPA</td>
                  <td className="text-center">
                    {fmtStat(computed.salaryStats.median)}
                  </td>
                </tr>
                <tr>
                  <td>Salary Mode (INR - LPA) &bull; Avg Placement Index</td>
                  <td className="text-center font-bold">
                    {fmtStat(computed.salaryStats.mode)}
                  </td>
                  <td className="text-center text-[#153f74] font-semibold">
                    Idx: {computed.avgPlacementIndex.toFixed(4)}
                  </td>
                  <td className="text-center">{fmtStat(computed.salaryStats.mode)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Side-by-side Bar Charts matching Excel AM40:AN43 & AM53:AN58 */}
          <div>
            <ReportStatisticsCharts
              program={report.program}
              batch={report.batch}
              interested={computed.interested}
              studentsPlaced={computed.cumulativePlaced}
              companiesVisited={computed.companiesVisitedPhase1}
              salaryStats={computed.salaryStats}
            />
          </div>
        </div>

        {/* SECTION 08: NBA Placement Index & Accrediting Bodies Matrix */}
        <div className="overflow-x-auto rounded-md border border-slate-300 print-avoid-break">
          <div className="bg-[#e8f0fe] px-3.5 py-2 text-xs font-bold text-[#153f74] border-b border-slate-300 flex flex-wrap items-center justify-between gap-2">
            <span>
              3. Placement Index for NBA &amp; Accrediting Bodies Matrix (Section 08)
            </span>
            <span>
              NBA Index (Placement + Higher Studies / Admitted):{" "}
              <strong className="text-emerald-800">{computed.nbaIndex}%</strong>
            </span>
          </div>
          <table className="w-full text-[11px] official-excel-table text-center">
            <thead>
              <tr className="bg-slate-100">
                <th className="w-12">Sec.</th>
                {DEFAULT_ACCREDITING_BODIES.map((body) => (
                  <th key={body}>{body}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="font-bold bg-slate-50">08</td>
                {DEFAULT_ACCREDITING_BODIES.map((body) => {
                  const defaultVal =
                    body === "NBA"
                      ? `${computed.nbaIndex}%`
                      : accreditingValues[body] || `${computed.pctPlacedInterested}%`;
                  return (
                    <td key={body} className="font-semibold text-slate-800">
                      {mode === "edit" ? (
                        <input
                          type="text"
                          value={accreditingValues[body] ?? defaultVal}
                          onChange={(e) =>
                            updateAccreditingValue(body, e.target.value)
                          }
                          className="w-16 rounded border border-slate-300 px-1 py-0.5 text-center text-[11px]"
                        />
                      ) : (
                        accreditingValues[body] ?? defaultVal
                      )}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>

        {/* Signatories, Due Dates, and Copy To Footer */}
        <div className="border-t border-slate-200 pt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs text-center">
            {(
              [
                {
                  key: "clerk",
                  roleLabel: "Prepared By",
                  defaultName: "Rajesh Singh",
                  defaultDesig: "Sr.Clerk",
                },
                {
                  key: "placement_officer",
                  roleLabel: "Checked By",
                  defaultName: "Ms. Rupali Mane",
                  defaultDesig: "Dy.(Placement Officer)",
                },
                {
                  key: "dean",
                  roleLabel: "Verified By",
                  defaultName: "Dr. Zahir Aalam",
                  defaultDesig: "Dean(TP&IL)",
                },
                {
                  key: "vice_principal",
                  roleLabel: "Approved By",
                  defaultName: "Dr. R.R. Sedamkar",
                  defaultDesig: "Vice-Principal",
                },
              ] as const
            ).map((sigMeta) => {
              const sig = report.signatories?.[sigMeta.key];
              return (
                <div
                  key={sigMeta.key}
                  className="rounded border border-slate-200 bg-slate-50/70 p-3 space-y-1 print-avoid-break"
                >
                  <div className="text-[10px] font-bold uppercase text-slate-500">
                    {sigMeta.roleLabel}
                  </div>
                  {mode === "edit" ? (
                    <div className="space-y-1">
                      <input
                        type="text"
                        value={sig?.name ?? sigMeta.defaultName}
                        onChange={(e) =>
                          updateSignatory(sigMeta.key, "name", e.target.value)
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-0.5 text-center font-semibold"
                      />
                      <input
                        type="text"
                        value={sig?.designation ?? sigMeta.defaultDesig}
                        onChange={(e) =>
                          updateSignatory(
                            sigMeta.key,
                            "designation",
                            e.target.value
                          )
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-0.5 text-center text-[11px]"
                      />
                      <input
                        type="text"
                        placeholder="Date"
                        value={sig?.date ?? ""}
                        onChange={(e) =>
                          updateSignatory(sigMeta.key, "date", e.target.value)
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-0.5 text-center text-[11px]"
                      />
                    </div>
                  ) : (
                    <>
                      <div className="font-bold text-slate-900">
                        {sig?.name || `(${sigMeta.defaultName})`}
                      </div>
                      <div className="text-slate-600">
                        {sig?.designation || sigMeta.defaultDesig}
                      </div>
                      <div className="text-[11px] text-slate-500 pt-1">
                        Date: {sig?.date || report.report_date || "—"}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
            <div className="rounded border border-slate-200 bg-slate-50/70 p-3 space-y-1.5 print-avoid-break">
              <div className="font-bold text-slate-800">Schedule &amp; Compliance</div>
              {mode === "edit" ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500">
                      Due Date
                    </label>
                    <input
                      type="date"
                      value={report.due_date || ""}
                      onChange={(e) =>
                        updateReportField("due_date", e.target.value || null)
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500">
                      Completion Date
                    </label>
                    <input
                      type="date"
                      value={report.completion_date || ""}
                      onChange={(e) =>
                        updateReportField(
                          "completion_date",
                          e.target.value || null
                        )
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10px] font-semibold text-slate-500">
                      Reason (if Late)
                    </label>
                    <input
                      type="text"
                      value={report.reason_if_late || ""}
                      onChange={(e) =>
                        updateReportField("reason_if_late", e.target.value)
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                    />
                  </div>
                </div>
              ) : (
                <div className="text-slate-600 space-y-0.5">
                  <p>Due Date: {report.due_date || "—"}</p>
                  <p>
                    Completion Date: {report.completion_date || report.report_date || "—"}
                  </p>
                  <p>Reason (if late): {report.reason_if_late || "N/A"}</p>
                </div>
              )}
            </div>

            <div className="rounded border border-slate-200 bg-slate-50/70 p-3 space-y-1.5 print-avoid-break">
              <div className="font-bold text-slate-800">Copy To:</div>
              <div className="flex flex-wrap gap-1.5">
                {(report.copy_to || []).map((rec, i) => (
                  <span
                    key={`${rec}-${i}`}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700"
                  >
                    {rec}
                    {mode === "edit" && (
                      <button
                        type="button"
                        onClick={() =>
                          updateReportField(
                            "copy_to",
                            (report.copy_to || []).filter((_, idx) => idx !== i)
                          )
                        }
                        className="bg-transparent text-red-500 hover:text-red-700"
                      >
                        &times;
                      </button>
                    )}
                  </span>
                ))}
              </div>
              {mode === "edit" && (
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={newCopyTo}
                    onChange={(e) => setNewCopyTo(e.target.value)}
                    placeholder="Add recipient (e.g. HOD COMP)"
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newCopyTo.trim()) return;
                      updateReportField("copy_to", [
                        ...(report.copy_to || []),
                        newCopyTo.trim(),
                      ]);
                      setNewCopyTo("");
                    }}
                    className="rounded bg-[#0059b3] px-2.5 py-1 font-semibold text-white"
                  >
                    Add
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

function processosCountMatches(
  serverCount: number,
  processes: Phase1Process[]
): boolean {
  if (processes.length === 0) return serverCount >= 0;
  return serverCount === countUniquePhase1Companies(processes);
}
