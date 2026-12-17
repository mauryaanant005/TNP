import React, { useMemo, useState } from "react";
import { Edit3, Plus, Trash2, Check } from "lucide-react";
import { ReportStatisticsCharts } from "./ReportStatisticsCharts";
import { TcetFormFooter, TcetFormHeader } from "./TcetReportChrome";
import { TextTabs } from "./TextTabs";
import {
  AccreditingBodyRow,
  getReportExtraMeta,
  MultiBranchPhaseProcess,
  Phase1Process,
  PhaseWiseReport,
  PlacementRegisterEntry,
  PlacementReport,
} from "./types";

interface Props {
  report: PlacementReport;
  entries: PlacementRegisterEntry[];
  phaseReports?: PhaseWiseReport[];
  onUpdateReport?: (updatedReport: PlacementReport) => void;
}

// Keep empty array export to avoid MCA sample data leakage into other departments
export const DEFAULT_PHASE1_PROCESSES: Phase1Process[] = [];

const DEFAULT_ACCREDITING_BODIES: AccreditingBodyRow[] = [
  { sr_no: 1, agency: "Institute", sections: [true, true, true, true, true, true, true, false] },
  { sr_no: 2, agency: "NBA", sections: [false, true, false, false, true, true, true, true] },
  { sr_no: 3, agency: "NAAC", sections: [true, false, true, false, true, true, true, false] },
  { sr_no: 4, agency: "NIRF", sections: [true, false, false, true, false, true, true, false] },
  { sr_no: 5, agency: "AICTE-CII", sections: [true, false, false, true, false, true, true, false] },
  { sr_no: 6, agency: "IMC", sections: [true, false, true, true, false, true, true, false] },
  {
    sr_no: 7,
    agency: "Other Rating and Ranking Agencies viz. Outlook, etc.",
    sections: [false, false, false, true, true, true, true, false],
  },
];

const ACCREDITING_KEY_PAIRS = [
  [1, "Placement Statistics for Phase-I", 5, "Students Admission and Consent"],
  [2, "Students Admission, Consent & Eligibility", 6, "Percentage of Placement"],
  [3, "Phase wise students placed with Single Offer", 7, "Quality of Placement"],
  [4, "Number of Students Placed", 8, "Comparative Placement Data"],
] as const;

const fmtNum = (val: unknown, decimals = 2) => {
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "number") {
    return Number.isInteger(val) ? String(val) : val.toFixed(decimals);
  }
  return String(val);
};

const VerticalColLabel: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div className="mx-auto flex h-24 items-center justify-center">
    <span
      className="inline-block whitespace-nowrap text-[9px] font-bold leading-tight text-slate-900"
      style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
    >
      {children}
    </span>
  </div>
);

export const ReportTab: React.FC<Props> = ({
  report,
  entries,
  onUpdateReport,
}) => {
  const extra = getReportExtraMeta(report);
  const sheetMeta = extra.sheet_refs?.report;

  const hasMultiPhase =
    Boolean(extra.phase2_processes?.length) ||
    Boolean(extra.phase3_processes?.length);

  const [selectedPhaseView, setSelectedPhaseView] = useState<
    "I" | "II" | "III" | "ALL"
  >("I");
  const [showAllHistBatches, setShowAllHistBatches] = useState(false);
  const [editMode, setEditMode] = useState(false);

  const processesByPhase = useMemo(
    () => ({
      I: (report.phase1_processes || []) as MultiBranchPhaseProcess[],
      II: (extra.phase2_processes || []) as MultiBranchPhaseProcess[],
      III: (extra.phase3_processes || []) as MultiBranchPhaseProcess[],
    }),
    [report.phase1_processes, extra.phase2_processes, extra.phase3_processes]
  );

  // Only include branches in ALL consolidated view that actually have data
  const activeBranchCols = useMemo(() => {
    const rawBranches = extra.branches || [];
    if (!rawBranches.length) return [];
    const allProcs = [
      ...processesByPhase.I,
      ...processesByPhase.II,
      ...processesByPhase.III,
    ];
    return rawBranches.filter((b) => {
      const hasProcData = allProcs.some((p) => {
        const bm = p.branches?.[b];
        if (!bm) return false;
        const s = typeof bm.selected === "number" ? bm.selected : 0;
        const a = typeof bm.appeared === "number" ? bm.appeared : 0;
        return s > 0 || a > 0;
      });
      const hasSummaryData = (extra.summary_sections || []).some((sec) =>
        sec.rows.some((r) => {
          const v = r.branches?.[b];
          return typeof v === "number" && v > 0;
        })
      );
      return hasProcData || hasSummaryData;
    });
  }, [extra.branches, extra.summary_sections, processesByPhase]);

  const isMultiBranch =
    Boolean(extra.is_consolidated) &&
    activeBranchCols.length > 0 &&
    Boolean(extra.summary_sections?.length);

  const stats = useMemo(() => {
    if (report.statistics) return report.statistics;
    const salaries = entries
      .map((e) => Number(e.salary_lpa))
      .filter((n) => Number.isFinite(n) && n > 0)
      .sort((a, b) => a - b);
    const maxSal = salaries.length ? salaries[salaries.length - 1] : null;
    const minSal = salaries.length ? salaries[0] : null;
    const avgSal = salaries.length
      ? Number(
          (salaries.reduce((a, b) => a + b, 0) / salaries.length).toFixed(2)
        )
      : null;
    return {
      students_placed: entries.length,
      total_offers: entries.length,
      single_offers_on_campus: entries.length,
      dual_offer_students: 0,
      on_campus: entries.length,
      off_campus: 0,
      off_campus_unique: 0,
      cumulative_total: entries.length,
      cumulative_eligible: entries.length,
      cumulative_not_eligible: 0,
      cumulative_pct_interested: 0,
      cumulative_pct_eligible: 0,
      cumulative_pct_not_eligible: 0,
      super_dream_dream_count: 0,
      super_dream_pct: 0,
      companies_visited: (report.phase1_processes || []).length,
      salary: { max: maxSal, min: minSal, avg: avgSal, median: null, mode: null },
      stipend: { max: null, min: null, avg: null, median: null, mode: null },
      placement_pct_of_interested: 0,
      placement_pct_of_eligible: 0,
      placement_pct_of_not_eligible: 0,
      avg_placement_index: 0,
      opt_out_pct_of_admitted: 0,
      interested_pct_of_admitted: 0,
      eligible_pct_of_interested: 0,
      not_eligible_pct_of_interested: 0,
    };
  }, [report.statistics, report.phase1_processes, entries]);

  const handleUpdatePhase1 = (nextList: Phase1Process[]) => {
    if (!onUpdateReport) return;
    onUpdateReport({
      ...report,
      phase1_processes: nextList,
    });
  };

  const handleAddProcessRow = () => {
    const cur = report.phase1_processes || [];
    const nextSr =
      cur.reduce(
        (m, r) => (typeof r.sr_no === "number" && r.sr_no > m ? r.sr_no : m),
        0
      ) + 1;
    handleUpdatePhase1([
      ...cur,
      {
        sr_no: nextSr,
        notice_month: "October",
        date_of_process: "",
        name_of_employer: "",
        employer_category: "CAT-3",
        type_of_placement: "Regular",
        salary_lpa: "",
        selected: 0,
        appeared: 0,
        pct_age: "0.00%",
      },
    ]);
  };

  const handleProcessFieldChange = (
    idx: number,
    field: keyof Phase1Process,
    val: string | number
  ) => {
    const cur = [...(report.phase1_processes || [])];
    const row = { ...cur[idx], [field]: val };
    const sel = Number(row.selected || 0);
    const app = Number(row.appeared || 0);
    row.pct_age = app > 0 ? `${((sel / app) * 100).toFixed(2)}%` : "In Process";
    cur[idx] = row;
    handleUpdatePhase1(cur);
  };

  const handleDeleteProcessRow = (idx: number) => {
    const cur = (report.phase1_processes || []).filter((_, i) => i !== idx);
    handleUpdatePhase1(cur);
  };

  const handleReportCountChange = (
    field:
      | "admitted_final_year"
      | "opt_out"
      | "interested"
      | "eligible"
      | "not_eligible",
    value: number
  ) => {
    if (!onUpdateReport) return;
    onUpdateReport({
      ...report,
      [field]: Math.max(0, value || 0),
    });
  };

  const visiblePhases: Array<"I" | "II" | "III"> = useMemo(() => {
    if (!hasMultiPhase) return ["I"];
    if (selectedPhaseView === "ALL") return ["I", "II", "III"];
    return [selectedPhaseView];
  }, [hasMultiPhase, selectedPhaseView]);

  const accreditingRows =
    extra.accrediting_bodies || DEFAULT_ACCREDITING_BODIES;

  const historyYearsAll = useMemo(
    () => ["2025", "2024", "2023", "2022", "2021", "2020", "2019"],
    []
  );
  const visibleHistoryYears = showAllHistBatches
    ? historyYearsAll
    : historyYearsAll.slice(0, 3);

  return (
    <div className="official-doc-card bg-white border border-slate-300 shadow-sm p-4 sm:p-5 print:border-0 print:shadow-none print:p-0">
      {/* Screen Toolbar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 no-print">
        <div className="flex flex-wrap items-center gap-3">
          {hasMultiPhase && (
            <TextTabs
              tabs={[
                { key: "I", label: "Phase-I" },
                { key: "II", label: "Phase-II" },
                { key: "III", label: "Phase-III" },
                { key: "ALL", label: "All Phases" },
              ]}
              activeKey={selectedPhaseView}
              onChange={(k) =>
                setSelectedPhaseView(k as "I" | "II" | "III" | "ALL")
              }
              idPrefix="report-phase-subtab"
            />
          )}
          <span className="text-xs text-slate-600">
            {isMultiBranch
              ? `${activeBranchCols.length} Departments with Data • ${
                  processesByPhase.I.length +
                  processesByPhase.II.length +
                  processesByPhase.III.length
                } processes`
              : `${report.program} Cohort (${
                  (report.phase1_processes || []).length
                } Phase-I processes)`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isMultiBranch && (
            <button
              type="button"
              onClick={() => setShowAllHistBatches((v) => !v)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {showAllHistBatches
                ? "Recent 3 Batches (2025–2023)"
                : "All Historical Batches (2025–2019)"}
            </button>
          )}

          {!isMultiBranch && (
            <>
              <button
                type="button"
                onClick={handleAddProcessRow}
                className="flex items-center gap-1 rounded-md border border-slate-800 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" /> Add Process
              </button>
              <button
                type="button"
                onClick={() => setEditMode((v) => !v)}
                className={`flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium ${
                  editMode
                    ? "border-slate-800 bg-slate-800 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {editMode ? (
                  <>
                    <Check className="h-3.5 w-3.5" /> Done Editing
                  </>
                ) : (
                  <>
                    <Edit3 className="h-3.5 w-3.5" /> Edit Counts &amp; Rows
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Institutional Header matching Image 3 */}
      <TcetFormHeader
        formCode={sheetMeta?.code || report.ref_no || "TCET/TNP/FRM/IP-06/09"}
        refNo={sheetMeta?.ref || report.report_no || ""}
        title={
          sheetMeta?.title ||
          `Placement Data Analysis (${report.batch} Batch${
            report.program !== "ALL" ? ` — ${report.program}` : ""
          })`
        }
        revision={sheetMeta?.revision || report.revision || "A"}
        dateStr={sheetMeta?.date || report.report_date || ""}
        legend="Employer Category Cat-1 represents Super Dream Companies, Cat-2 represents Dream Companies, and Cat-3 represents Normal Companies."
      />

      {/* Section (01) + Inline Section (02) + Inline Section (03) matching Photo 3 */}
      <div className="space-y-6">
        {visiblePhases.map((phKey) => {
          const rows = processesByPhase[phKey] || [];
          const subtotals = isMultiBranch
            ? extra.phase_subtotals?.[phKey] || []
            : [];
          const sec02_03 = extra.section02_03?.[phKey];
          const sec03AllBatches = sec02_03
            ? Object.keys(sec02_03.section_03).sort().reverse()
            : [];
          const sec03Batches = showAllHistBatches
            ? sec03AllBatches
            : sec03AllBatches.slice(0, 3);

          const showInlineSec02 = Boolean(sec02_03) || !isMultiBranch;
          const sec02Values = sec02_03
            ? sec02_03.section_02
            : {
                admitted: report.admitted_final_year,
                higher_studies: report.opt_out,
                interested: report.interested,
                eligible: report.eligible,
                not_eligible: report.not_eligible,
              };

          const effectiveBodyRows = Math.max(1, rows.length) + subtotals.length;
          const renderInlineSectionCells = (rowIdx: number, totalRows: number) => {
            const isFirst = rowIdx === 0;
            const isLast = rowIdx === totalRows - 1;
            const spanCls =
              totalRows <= 1
                ? ""
                : isFirst
                ? "tcet-vspan-top"
                : isLast
                ? "tcet-vspan-end"
                : "tcet-vspan-cont";
            return (
              <>
                {showInlineSec02 && (
                  <>
                    <td className={`px-1 py-1 text-center font-bold align-top ${spanCls}`}>
                      {isFirst ? sec02Values.admitted : ""}
                    </td>
                    <td className={`px-1 py-1 text-center font-bold align-top ${spanCls}`}>
                      {isFirst ? sec02Values.higher_studies : ""}
                    </td>
                    <td className={`px-1 py-1 text-center font-bold align-top ${spanCls}`}>
                      {isFirst ? sec02Values.interested : ""}
                    </td>
                    <td className={`px-1 py-1 text-center font-bold align-top ${spanCls}`}>
                      {isFirst ? sec02Values.eligible : ""}
                    </td>
                    <td className={`px-1 py-1 text-center font-bold align-top ${spanCls}`}>
                      {isFirst ? sec02Values.not_eligible : ""}
                    </td>
                  </>
                )}
                {sec03Batches.map((byr) => {
                  const b = sec02_03?.section_03[byr];
                  return (
                    <React.Fragment key={`${byr}-body-${rowIdx}`}>
                      <td className={`px-1 py-1 text-center font-bold align-top ${spanCls}`}>
                        {isFirst ? (b?.companies ?? "—") : ""}
                      </td>
                      <td className={`px-1 py-1 text-center font-bold align-top ${spanCls}`}>
                        {isFirst ? (b?.placed ?? "—") : ""}
                      </td>
                    </React.Fragment>
                  );
                })}
              </>
            );
          };

          return (
            <div key={phKey} className="space-y-2">
              <div className="overflow-x-auto print:overflow-visible">
                <table className="tcet-official-table w-full text-[9.5px] text-slate-900">
                  <thead>
                    {/* Header Row 1: Group titles */}
                    <tr className="bg-slate-100 font-bold text-center">
                      <th colSpan={7} className="px-2 py-1 text-left">
                        Placement Statistics for Phase-{phKey} (01)
                      </th>
                      {isMultiBranch &&
                        activeBranchCols.map((b) => (
                          <th key={b} colSpan={2} className="px-1 py-1 text-center">
                            {b}
                          </th>
                        ))}
                      <th colSpan={3} className="px-1 py-1 text-center">
                        Total
                      </th>
                      {showInlineSec02 && (
                        <th colSpan={5} className="px-1.5 py-1 text-center">
                          Students Admission, Consent &amp; Eligibility (02)
                        </th>
                      )}
                      {sec03Batches.length > 0 && (
                        <th
                          colSpan={sec03Batches.length * 2}
                          className="px-1.5 py-1 text-center"
                        >
                          Student Placed with a Single offer in Phase-{phKey} (03)
                        </th>
                      )}
                      {editMode && !isMultiBranch && (
                        <th rowSpan={3} className="px-1 py-1 no-print">
                          Del
                        </th>
                      )}
                    </tr>

                    {/* Header Row 2: Batch sub-groups for Section 03 + rowSpan=2 for main columns */}
                    <tr className="bg-slate-50 font-semibold text-center text-[8.5px]">
                      <th rowSpan={2} className="px-1 py-1 w-7">
                        Sr. No.
                      </th>
                      <th rowSpan={2} className="px-1 py-1 w-14">
                        Month of Notice Prepared
                      </th>
                      <th rowSpan={2} className="px-1 py-1 w-20">
                        Date of Process / Result Date
                      </th>
                      <th rowSpan={2} className="px-1.5 py-1 min-w-[130px] print:min-w-0 text-left">
                        Name of Employer
                      </th>
                      <th rowSpan={2} className="px-1 py-1 w-12">
                        Employer Category
                      </th>
                      <th rowSpan={2} className="px-1 py-1 w-12">
                        Placement Types
                      </th>
                      <th rowSpan={2} className="px-1 py-1 w-11">
                        Salary Offered
                      </th>

                      {isMultiBranch &&
                        activeBranchCols.map((b) => (
                          <React.Fragment key={`${b}-subhdr`}>
                            <th rowSpan={2} className="px-0.5 py-1 w-7">
                              Sel
                            </th>
                            <th rowSpan={2} className="px-0.5 py-1 w-7">
                              App
                            </th>
                          </React.Fragment>
                        ))}

                      <th rowSpan={2} className="px-1 py-1 w-9">
                        Selected
                      </th>
                      <th rowSpan={2} className="px-1 py-1 w-10">
                        Appeared &amp; Reg.
                      </th>
                      <th rowSpan={2} className="px-1 py-1 w-11">
                        % age
                      </th>

                      {showInlineSec02 && (
                        <>
                          <th className="px-0.5 py-0.5 w-8" />
                          <th className="px-0.5 py-0.5 w-8" />
                          <th className="px-0.5 py-0.5 w-8" />
                          <th className="px-0.5 py-0.5 w-8" />
                          <th className="px-0.5 py-0.5 w-8" />
                        </>
                      )}

                      {sec03Batches.map((byr) => (
                        <th key={`${byr}-grp`} colSpan={2} className="px-1 py-0.5">
                          Batch ({byr})
                        </th>
                      ))}
                    </tr>

                    {/* Header Row 3: Rotated vertical headers for Section (02) and Section (03) matching Photo 3 */}
                    <tr className="bg-slate-50 text-center">
                      {showInlineSec02 && (
                        <>
                          <th className="px-0.5 py-1 align-bottom">
                            <VerticalColLabel>Admitted in Final Year</VerticalColLabel>
                          </th>
                          <th className="px-0.5 py-1 align-bottom">
                            <VerticalColLabel>Opted for Higher Studies</VerticalColLabel>
                          </th>
                          <th className="px-0.5 py-1 align-bottom">
                            <VerticalColLabel>Interested in Placement</VerticalColLabel>
                          </th>
                          <th className="px-0.5 py-1 align-bottom">
                            <VerticalColLabel>Eligible for Placement</VerticalColLabel>
                          </th>
                          <th className="px-0.5 py-1 align-bottom">
                            <VerticalColLabel>Not-Eligible for Placement</VerticalColLabel>
                          </th>
                        </>
                      )}
                      {sec03Batches.map((byr) => (
                        <React.Fragment key={`${byr}-vert`}>
                          <th className="px-0.5 py-1 align-bottom">
                            <VerticalColLabel>Companies Visited</VerticalColLabel>
                          </th>
                          <th className="px-0.5 py-1 align-bottom">
                            <VerticalColLabel>Students Placed</VerticalColLabel>
                          </th>
                        </React.Fragment>
                      ))}
                    </tr>
                  </thead>

                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={
                            10 +
                            (isMultiBranch ? activeBranchCols.length * 2 : 0)
                          }
                          className="px-4 py-4 text-center text-slate-500"
                        >
                          No process rows recorded for Phase-{phKey}.
                        </td>
                        {renderInlineSectionCells(0, effectiveBodyRows)}
                        {editMode && !isMultiBranch && (
                          <td className="px-1 py-0.5 text-center no-print" />
                        )}
                      </tr>
                    ) : (
                      rows.map((p, idx) => {
                        const isEditable =
                          editMode && !isMultiBranch && phKey === "I";
                        return (
                          <tr
                            key={`${phKey}-${idx}-${p.name_of_employer}`}
                            className="hover:bg-slate-50"
                          >
                            <td className="px-1 py-0.5 text-center">{p.sr_no}</td>
                            <td className="px-1 py-0.5 text-center">
                              {isEditable ? (
                                <input
                                  type="text"
                                  value={p.notice_month}
                                  onChange={(e) =>
                                    handleProcessFieldChange(
                                      idx,
                                      "notice_month",
                                      e.target.value
                                    )
                                  }
                                  className="w-16 border border-slate-400 px-1 py-0.5 text-[9.5px]"
                                />
                              ) : (
                                p.notice_month
                              )}
                            </td>
                            <td className="px-1 py-0.5 text-center whitespace-nowrap">
                              {isEditable ? (
                                <input
                                  type="text"
                                  value={p.date_of_process}
                                  onChange={(e) =>
                                    handleProcessFieldChange(
                                      idx,
                                      "date_of_process",
                                      e.target.value
                                    )
                                  }
                                  className="w-20 border border-slate-400 px-1 py-0.5 text-[9.5px]"
                                />
                              ) : (
                                p.date_of_process || "—"
                              )}
                            </td>
                            <td className="px-1.5 py-0.5 text-left font-medium">
                              {isEditable ? (
                                <input
                                  type="text"
                                  value={p.name_of_employer}
                                  onChange={(e) =>
                                    handleProcessFieldChange(
                                      idx,
                                      "name_of_employer",
                                      e.target.value
                                    )
                                  }
                                  className="w-full border border-slate-400 px-1 py-0.5 text-[9.5px]"
                                />
                              ) : (
                                p.name_of_employer
                              )}
                            </td>
                            <td className="px-1 py-0.5 text-center whitespace-nowrap">
                              {isEditable ? (
                                <select
                                  value={p.employer_category}
                                  onChange={(e) =>
                                    handleProcessFieldChange(
                                      idx,
                                      "employer_category",
                                      e.target.value
                                    )
                                  }
                                  className="border border-slate-400 px-1 py-0.5 text-[9.5px]"
                                >
                                  <option value="CAT-1">CAT-1</option>
                                  <option value="CAT-2">CAT-2</option>
                                  <option value="CAT-3">CAT-3</option>
                                </select>
                              ) : (
                                p.employer_category
                              )}
                            </td>
                            <td className="px-1 py-0.5 text-center whitespace-nowrap">
                              {isEditable ? (
                                <input
                                  type="text"
                                  value={p.type_of_placement}
                                  onChange={(e) =>
                                    handleProcessFieldChange(
                                      idx,
                                      "type_of_placement",
                                      e.target.value
                                    )
                                  }
                                  className="w-16 border border-slate-400 px-1 py-0.5 text-[9.5px]"
                                />
                              ) : (
                                p.type_of_placement
                              )}
                            </td>
                            <td className="px-1 py-0.5 text-center whitespace-nowrap">
                              {isEditable ? (
                                <input
                                  type="text"
                                  value={p.salary_lpa}
                                  onChange={(e) =>
                                    handleProcessFieldChange(
                                      idx,
                                      "salary_lpa",
                                      e.target.value
                                    )
                                  }
                                  className="w-12 border border-slate-400 px-1 py-0.5 text-[9.5px]"
                                />
                              ) : (
                                p.salary_lpa || "—"
                              )}
                            </td>

                            {isMultiBranch &&
                              activeBranchCols.map((b) => {
                                const bm = p.branches?.[b];
                                const sel = bm?.selected ?? "";
                                const app = bm?.appeared ?? "";
                                return (
                                  <React.Fragment key={`${b}-cell`}>
                                    <td className="px-0.5 py-0.5 text-center font-medium">
                                      {sel === "NA" ? (
                                        <span className="text-slate-400">
                                          NA
                                        </span>
                                      ) : sel === null ? (
                                        ""
                                      ) : (
                                        sel
                                      )}
                                    </td>
                                    <td className="px-0.5 py-0.5 text-center text-slate-600">
                                      {app === "NA" || app === null ? "" : app}
                                    </td>
                                  </React.Fragment>
                                );
                              })}

                            <td className="px-1 py-0.5 text-center font-bold">
                              {isEditable ? (
                                <input
                                  type="number"
                                  min={0}
                                  value={p.selected}
                                  onChange={(e) =>
                                    handleProcessFieldChange(
                                      idx,
                                      "selected",
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-10 border border-slate-400 px-1 py-0.5 text-center text-[9.5px]"
                                />
                              ) : (
                                p.selected
                              )}
                            </td>
                            <td className="px-1 py-0.5 text-center">
                              {isEditable ? (
                                <input
                                  type="number"
                                  min={0}
                                  value={p.appeared}
                                  onChange={(e) =>
                                    handleProcessFieldChange(
                                      idx,
                                      "appeared",
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-10 border border-slate-400 px-1 py-0.5 text-center text-[9.5px]"
                                />
                              ) : (
                                p.appeared || ""
                              )}
                            </td>
                            <td className="px-1 py-0.5 text-center whitespace-nowrap">
                              {p.pct_age || ""}
                            </td>

                            {/* Non-rowSpan continuation cells so Page 1 breaks smoothly right below header */}
                            {renderInlineSectionCells(idx, effectiveBodyRows)}

                            {editMode && !isMultiBranch && (
                              <td className="px-1 py-0.5 text-center no-print">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteProcessRow(idx)}
                                  className="text-red-700 hover:text-red-900"
                                >
                                  <Trash2 className="h-3.5 w-3.5 inline" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}

                    {/* Phase Subtotal Footer Rows when available (Multi-branch A3) */}
                    {isMultiBranch &&
                      subtotals.map((st, sIdx) => (
                        <tr
                          key={`${phKey}-sub-${sIdx}`}
                          className="bg-slate-100 font-bold"
                        >
                          <td colSpan={7} className="px-2 py-1 text-left">
                            {st.label}
                          </td>
                          {activeBranchCols.map((b) => (
                            <td
                              key={`${b}-st`}
                              colSpan={2}
                              className="px-1 py-1 text-center"
                            >
                              {st.branches[b] ?? 0}
                            </td>
                          ))}
                          <td colSpan={3} className="px-1 py-1 text-center">
                            {st.total}
                          </td>
                          {renderInlineSectionCells(
                            Math.max(1, rows.length) + sIdx,
                            effectiveBodyRows
                          )}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}

        {/* Sections (04), (05), (06), (07) Bottom Summary Table matching A3 */}
        {isMultiBranch && extra.summary_sections ? (
          <div className="space-y-4 print-break-avoid">
            <div className="overflow-x-auto print:overflow-visible">
              <table className="tcet-official-table w-full text-[9.5px] text-slate-900">
                <thead>
                  <tr className="bg-slate-100 font-bold text-center">
                    <th rowSpan={2} className="px-2 py-1 text-left w-32">
                      Section
                    </th>
                    <th rowSpan={2} className="px-2 py-1 text-left min-w-[190px]">
                      Placement Statistics
                    </th>
                    {activeBranchCols.map((b) => (
                      <th key={`sum-${b}`} rowSpan={2} className="px-1 py-1">
                        {b}
                      </th>
                    ))}
                    <th rowSpan={2} className="px-1.5 py-1 bg-slate-200">
                      Total
                    </th>
                    <th rowSpan={2} className="px-1.5 py-1">
                      % age
                    </th>
                    <th
                      colSpan={visibleHistoryYears.length}
                      className="px-1.5 py-1 text-center"
                    >
                      Placement Comparison (03)
                    </th>
                  </tr>
                  <tr className="bg-slate-50 font-bold text-center text-[9px]">
                    {visibleHistoryYears.map((hy) => (
                      <th key={`hist-${hy}`} className="px-1 py-0.5">
                        Batch ({hy})
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {extra.summary_sections.map((sec) =>
                    sec.rows.map((row, rIdx) => (
                      <tr key={row.key} className="hover:bg-slate-50">
                        {rIdx === 0 && (
                          <td
                            rowSpan={sec.rows.length}
                            className="px-2 py-1 font-bold text-center align-middle bg-slate-50"
                          >
                            {sec.title}
                          </td>
                        )}
                        <td className="px-2 py-1 font-medium">{row.label}</td>
                        {activeBranchCols.map((b) => {
                          const v = row.branches[b];
                          return (
                            <td
                              key={`${row.key}-${b}`}
                              className="px-1 py-1 text-center"
                            >
                              {sec.id === "06" && typeof v === "number"
                                ? `${v}%`
                                : fmtNum(v)}
                            </td>
                          );
                        })}
                        <td className="px-1.5 py-1 text-center font-bold bg-slate-50">
                          {sec.id === "06" && typeof row.total === "number"
                            ? `${row.total}%`
                            : fmtNum(row.total)}
                        </td>
                        <td className="px-1.5 py-1 text-center">
                          {row.pct || "—"}
                        </td>
                        {visibleHistoryYears.map((hy) => {
                          const hv = row.history?.[hy];
                          return (
                            <td
                              key={`${row.key}-h-${hy}`}
                              className="px-1 py-1 text-center text-slate-700"
                            >
                              {sec.id === "06" && typeof hv === "number"
                                ? `${hv}%`
                                : fmtNum(hv)}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <ReportStatisticsCharts
              program={report.program}
              batch={report.batch}
              interested={report.interested}
              studentsPlaced={stats.students_placed}
              companiesVisited={stats.companies_visited}
              salaryStats={stats.salary}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 print-break-avoid">
            <div className="lg:col-span-7 overflow-x-auto">
              <table className="tcet-official-table w-full text-[11px] text-slate-900">
                <thead>
                  <tr className="bg-slate-100 font-bold">
                    <th className="px-2 py-1.5 w-36 text-center">Section</th>
                    <th className="px-2 py-1.5 text-left">
                      Placement Statistics
                    </th>
                    <th className="px-2 py-1.5 w-24 text-center">
                      {report.batch}
                    </th>
                    <th className="px-2 py-1.5 w-20 text-center">% age</th>
                  </tr>
                </thead>
                <tbody>
                  {/* (04) Number of Students Placed */}
                  <tr>
                    <td
                      rowSpan={6}
                      className="px-2 py-1 font-bold text-center bg-slate-50"
                    >
                      Number of Students Placed (04)
                    </td>
                    <td className="px-2 py-1">Total Offers</td>
                    <td className="px-2 py-1 text-center font-bold">
                      {stats.total_offers}
                    </td>
                    <td className="px-2 py-1 text-center">
                      {report.interested > 0
                        ? `${((stats.total_offers / report.interested) * 100).toFixed(2)}%`
                        : "0.00%"}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">
                      Total Single Offers (On Campus)
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.single_offers_on_campus ?? stats.on_campus ?? 0}
                    </td>
                    <td className="px-2 py-1 text-center">
                      {report.interested > 0
                        ? `${((((stats.single_offers_on_campus ?? stats.on_campus ?? 0)) / report.interested) * 100).toFixed(2)}%`
                        : "0.00%"}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">Off-Campus Offers</td>
                    <td className="px-2 py-1 text-center">
                      {stats.off_campus}
                    </td>
                    <td className="px-2 py-1 text-center">
                      {report.interested > 0
                        ? `${((stats.off_campus / report.interested) * 100).toFixed(2)}%`
                        : "0.00%"}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">
                      Cumulative Figures (On+Off Campus) out of Interested
                    </td>
                    <td className="px-2 py-1 text-center font-bold">
                      {stats.cumulative_total}
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.cumulative_pct_interested}%
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">
                      Cumulative Figures (On+Off Campus) out of Eligible
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.cumulative_eligible}
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.cumulative_pct_eligible}%
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">
                      Cumulative Figures (On+Off Campus) out of Not Eligible
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.cumulative_not_eligible}
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.cumulative_pct_not_eligible}%
                    </td>
                  </tr>

                  {/* (05) Students Admission and Consent */}
                  <tr>
                    <td
                      rowSpan={5}
                      className="px-2 py-1 font-bold text-center bg-slate-50"
                    >
                      Students Admission and Consent (05)
                    </td>
                    <td className="px-2 py-1">
                      Students Admitted in Final Year
                    </td>
                    <td className="px-2 py-1 text-center font-bold">
                      {editMode ? (
                        <input
                          type="number"
                          value={report.admitted_final_year}
                          onChange={(e) =>
                            handleReportCountChange(
                              "admitted_final_year",
                              Number(e.target.value)
                            )
                          }
                          className="w-16 border border-slate-400 px-1 py-0.5 text-center"
                        />
                      ) : (
                        report.admitted_final_year
                      )}
                    </td>
                    <td className="px-2 py-1 text-center">NA</td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">
                      Opted Out / Higher Studies &amp; Entrepreneur
                    </td>
                    <td className="px-2 py-1 text-center">
                      {editMode ? (
                        <input
                          type="number"
                          value={report.opt_out}
                          onChange={(e) =>
                            handleReportCountChange(
                              "opt_out",
                              Number(e.target.value)
                            )
                          }
                          className="w-16 border border-slate-400 px-1 py-0.5 text-center"
                        />
                      ) : (
                        report.opt_out
                      )}
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.opt_out_pct_of_admitted}%
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">
                      Students Interested in Placement
                    </td>
                    <td className="px-2 py-1 text-center font-bold">
                      {editMode ? (
                        <input
                          type="number"
                          value={report.interested}
                          onChange={(e) =>
                            handleReportCountChange(
                              "interested",
                              Number(e.target.value)
                            )
                          }
                          className="w-16 border border-slate-400 px-1 py-0.5 text-center"
                        />
                      ) : (
                        report.interested
                      )}
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.interested_pct_of_admitted}%
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">
                      Students Eligible for Placement
                    </td>
                    <td className="px-2 py-1 text-center">
                      {editMode ? (
                        <input
                          type="number"
                          value={report.eligible}
                          onChange={(e) =>
                            handleReportCountChange(
                              "eligible",
                              Number(e.target.value)
                            )
                          }
                          className="w-16 border border-slate-400 px-1 py-0.5 text-center"
                        />
                      ) : (
                        report.eligible
                      )}
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.eligible_pct_of_interested}%
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">
                      Students Not-Eligible for Placement
                    </td>
                    <td className="px-2 py-1 text-center">
                      {editMode ? (
                        <input
                          type="number"
                          value={report.not_eligible}
                          onChange={(e) =>
                            handleReportCountChange(
                              "not_eligible",
                              Number(e.target.value)
                            )
                          }
                          className="w-16 border border-slate-400 px-1 py-0.5 text-center"
                        />
                      ) : (
                        report.not_eligible
                      )}
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.not_eligible_pct_of_interested}%
                    </td>
                  </tr>

                  {/* (06) Percentage of Placement */}
                  <tr>
                    <td
                      rowSpan={3}
                      className="px-2 py-1 font-bold text-center bg-slate-50"
                    >
                      Percentage of Placement (06)
                    </td>
                    <td className="px-2 py-1">
                      % out of Interested Students
                    </td>
                    <td className="px-2 py-1 text-center font-bold">
                      {stats.placement_pct_of_interested}%
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.placement_pct_of_interested}%
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">% out of Eligible Students</td>
                    <td className="px-2 py-1 text-center">
                      {stats.placement_pct_of_eligible}%
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.placement_pct_of_eligible}%
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">
                      % out of Not-Eligible Students
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.placement_pct_of_not_eligible}%
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.placement_pct_of_not_eligible}%
                    </td>
                  </tr>

                  {/* (07) Quality of Placement */}
                  <tr>
                    <td
                      rowSpan={7}
                      className="px-2 py-1 font-bold text-center bg-slate-50"
                    >
                      Quality of Placement (07)
                    </td>
                    <td className="px-2 py-1">No of Super Dream / Dream</td>
                    <td className="px-2 py-1 text-center font-bold">
                      {stats.super_dream_dream_count}
                    </td>
                    <td className="px-2 py-1 text-center">
                      {stats.super_dream_pct}%
                    </td>
                  </tr>
                  {(
                    [
                      ["Maximum Salary (INR-LPA)", stats.salary.max],
                      ["Minimum Salary (INR-LPA)", stats.salary.min],
                      ["Average Salary (INR-LPA)", stats.salary.avg],
                      ["Median Salary (INR-LPA)", stats.salary.median],
                      ["Mode Salary (INR-LPA)", stats.salary.mode],
                      ["No of Companies Visited", stats.companies_visited],
                    ] as const
                  ).map(([lbl, val]) => (
                    <tr key={lbl}>
                      <td className="px-2 py-1">{lbl}</td>
                      <td className="px-2 py-1 text-center font-semibold">
                        {val !== null && val !== undefined ? val : "—"}
                      </td>
                      <td className="px-2 py-1 text-center" />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="lg:col-span-5">
              <ReportStatisticsCharts
                program={report.program}
                batch={report.batch}
                interested={report.interested}
                studentsPlaced={stats.students_placed}
                companiesVisited={stats.companies_visited}
                salaryStats={stats.salary}
              />
            </div>
          </div>
        )}

        {/* Section (08) Comparative Placement Data (NBA) & Accrediting Bodies Matrix */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 print-break-avoid">
          <div className="lg:col-span-5 overflow-x-auto">
            {extra.nba_comparative ? (
              <table className="tcet-official-table w-full text-[9.5px]">
                <thead>
                  <tr className="bg-slate-100 font-bold text-center">
                    <th className="px-2 py-1 text-left">
                      Comparative Placement Data (08) — NBA Parameter
                    </th>
                    {extra.nba_comparative.years.map((yr) => (
                      <th key={yr} className="px-1.5 py-1">
                        {yr}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {extra.nba_comparative.rows.map((nr) => (
                    <tr key={nr.key}>
                      <td className="px-2 py-1 font-medium">{nr.label}</td>
                      {extra.nba_comparative!.years.map((yr) => (
                        <td
                          key={`${nr.key}-${yr}`}
                          className="px-1.5 py-1 text-center font-semibold"
                        >
                          {fmtNum(nr.values[yr], 4)}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {extra.nba_comparative.a3y.map((ar) => (
                    <tr key={ar.label} className="bg-slate-50">
                      <td className="px-2 py-1 font-semibold">
                        Average 3 Year {ar.label} ({ar.year}) — Point:{" "}
                        {ar.assessment_point}
                      </td>
                      <td
                        colSpan={extra.nba_comparative!.years.length}
                        className="px-1.5 py-1 text-center font-bold"
                      >
                        {ar.value} (40× = {ar.assessment_point})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="tcet-official-table w-full text-[11px]">
                <thead>
                  <tr className="bg-slate-100 font-bold">
                    <th className="px-2 py-1 text-left">
                      Comparative Placement Data (08) — NBA
                    </th>
                    <th className="px-2 py-1 w-24 text-center">
                      {report.batch}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="px-2 py-1">
                      Total Final Year Regular Students (N)
                    </td>
                    <td className="px-2 py-1 text-center font-semibold">
                      {report.admitted_final_year}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">No. of Students Placed (X)</td>
                    <td className="px-2 py-1 text-center font-semibold">
                      {stats.students_placed}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">
                      Higher Studies / Opt-out (Y+Z)
                    </td>
                    <td className="px-2 py-1 text-center">{report.opt_out}</td>
                  </tr>
                  <tr>
                    <td className="px-2 py-1">Placement Index (X+Y+Z) / N</td>
                    <td className="px-2 py-1 text-center font-bold">
                      {report.admitted_final_year > 0
                        ? (
                            (stats.students_placed + report.opt_out) /
                            report.admitted_final_year
                          ).toFixed(2)
                        : "0.00"}
                    </td>
                  </tr>
                </tbody>
              </table>
            )}
          </div>

          <div className="lg:col-span-7 overflow-x-auto">
            <table className="tcet-official-table w-full text-[9.5px]">
              <thead>
                <tr className="bg-slate-100 font-bold">
                  <th colSpan={10} className="px-2 py-1 text-left">
                    Mapping of Placement Data with Accrediting Bodies / Rating / Ranking Agencies:
                  </th>
                </tr>
              </thead>
              <tbody>
                {ACCREDITING_KEY_PAIRS.map(([n1, l1, n2, l2]) => (
                  <tr key={n1} className="bg-slate-50">
                    <td className="px-1.5 py-0.5 text-center font-bold">{n1}</td>
                    <td colSpan={4} className="px-1.5 py-0.5">
                      {l1}
                    </td>
                    <td className="px-1.5 py-0.5 text-center font-bold">{n2}</td>
                    <td colSpan={4} className="px-1.5 py-0.5">
                      {l2}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-100 font-bold text-center">
                  <th className="px-1.5 py-1 w-10">Sr.No.</th>
                  <th className="px-2 py-1 text-left">
                    Mapping with Accrediting Bodies / Agencies
                  </th>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                    <th key={n} className="px-1.5 py-1 w-7">
                      {n}
                    </th>
                  ))}
                </tr>
                {accreditingRows.map((ag) => (
                  <tr key={ag.sr_no}>
                    <td className="px-1.5 py-0.5 text-center">{ag.sr_no}</td>
                    <td className="px-2 py-0.5 font-medium">{ag.agency}</td>
                    {ag.sections.map((chk, cIdx) => (
                      <td
                        key={cIdx}
                        className="px-1 py-0.5 text-center font-bold"
                      >
                        {chk ? "√" : ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Institutional Signatories, Dates & Copy To Footer */}
      <TcetFormFooter
        signatories={report.signatories}
        dueDate={sheetMeta?.due_date || report.due_date || ""}
        completionDate={
          sheetMeta?.completion_date || report.completion_date || ""
        }
        reasonIfLate={report.reason_if_late}
        copyTo={report.copy_to}
        showVicePrincipal={true}
        showPrincipal={false}
      />
    </div>
  );
};
