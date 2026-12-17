import React, { useEffect, useMemo, useState } from "react";
import { Edit3, Check } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { TcetFormFooter, TcetFormHeader } from "./TcetReportChrome";
import { TextTabs } from "./TextTabs";
import {
  getReportExtraMeta,
  PHASE_MONTHS_MAP,
  PhaseComparisonBatchBlock,
  PhaseWiseReport,
  PlacementReport,
} from "./types";

export type PhaseSubTab = "ALL" | "I" | "II" | "III" | "SUMMARY";

interface Props {
  report: PlacementReport;
  phaseReports: PhaseWiseReport[];
  onUpdatePhases: (phases: PhaseWiseReport[]) => void;
  subtab?: string;
  onSubTabChange?: (subtab: PhaseSubTab) => void;
}

const normalizeSubTab = (st?: string): PhaseSubTab => {
  if (!st) return "ALL";
  const upper = st.toUpperCase();
  if (upper === "PHASE-I" || upper === "I" || upper === "1") return "I";
  if (upper === "PHASE-II" || upper === "II" || upper === "2") return "II";
  if (upper === "PHASE-III" || upper === "III" || upper === "3") return "III";
  if (upper === "SUMMARY") return "SUMMARY";
  return "ALL";
};

const PHASE_SUBTABS: { key: PhaseSubTab; label: string }[] = [
  { key: "ALL", label: "All Phases" },
  { key: "I", label: "Phase I (A)" },
  { key: "II", label: "Phase II (B)" },
  { key: "III", label: "Phase III (C)" },
  { key: "SUMMARY", label: "Summary Chart" },
];

const ensurePhaseDefaults = (
  existing: PhaseWiseReport[],
  report: PlacementReport
): PhaseWiseReport[] => {
  const map = new Map<string, PhaseWiseReport>();
  existing.forEach((p) => map.set(p.phase, p));

  const phases: Array<"I" | "II" | "III"> = ["I", "II", "III"];
  return phases.map((ph) => {
    const found = map.get(ph);
    const monthsList = PHASE_MONTHS_MAP[ph];
    const mData: Record<string, { companies: number; placed: number }> = {};
    const existingKeys = Object.keys(found?.monthly_data || {});
    const targetMonths =
      ph === "III" &&
      existingKeys.length > 0 &&
      !monthsList.some((m) => existingKeys.includes(m))
        ? existingKeys
        : monthsList;

    targetMonths.forEach((m) => {
      mData[m] = {
        companies: found?.monthly_data?.[m]?.companies ?? 0,
        placed: found?.monthly_data?.[m]?.placed ?? 0,
      };
    });

    if (found) {
      return {
        ...found,
        monthly_data: mData,
      };
    }

    return {
      phase: ph,
      total_admitted: report.admitted_final_year || 0,
      opt_out: ph === "I" ? report.opt_out || 0 : 0,
      opted_higher_studies: 0,
      interested: ph === "I" ? report.interested || 0 : 0,
      eligible: ph === "I" ? report.eligible || 0 : 0,
      companies_visited: 0,
      students_placed: 0,
      monthly_data: mData,
      off_campus_placed: 0,
    };
  });
};

export const PhaseWiseTab: React.FC<Props> = ({
  report,
  phaseReports,
  onUpdatePhases,
  subtab,
  onSubTabChange,
}) => {
  const extra = getReportExtraMeta(report);
  const sheetMeta = extra.sheet_refs?.phase_wise;
  const compBatchesMap = extra.phase_comparison_batches;

  const [internalTab, setInternalTab] = useState<PhaseSubTab>(() =>
    normalizeSubTab(subtab)
  );
  const activeTab: PhaseSubTab = subtab ? normalizeSubTab(subtab) : internalTab;
  const [editMode, setEditMode] = useState(false);
  const [batchViewMode, setBatchViewMode] = useState<
    "recent3" | "all" | "current"
  >(() => (compBatchesMap ? "recent3" : "current"));

  const [normalizedPhases, setNormalizedPhases] = useState<PhaseWiseReport[]>(
    () => ensurePhaseDefaults(phaseReports, report)
  );

  useEffect(() => {
    setNormalizedPhases(ensurePhaseDefaults(phaseReports, report));
  }, [phaseReports, report]);

  useEffect(() => {
    setBatchViewMode(compBatchesMap ? "recent3" : "current");
  }, [compBatchesMap, report.batch, report.program]);

  const handleTabSwitch = (nextTab: PhaseSubTab) => {
    setInternalTab(nextTab);
    onSubTabChange?.(nextTab);
  };

  const commitPhases = (next: PhaseWiseReport[]) => {
    setNormalizedPhases(next);
    onUpdatePhases(next);
  };

  const updatePhaseField = (
    phaseKey: "I" | "II" | "III",
    field: keyof PhaseWiseReport,
    value: number
  ) => {
    const next = normalizedPhases.map((p) =>
      p.phase === phaseKey ? { ...p, [field]: Math.max(0, value || 0) } : p
    );
    commitPhases(next);
  };

  const updateMonthField = (
    phaseKey: "I" | "II" | "III",
    month: string,
    field: "companies" | "placed",
    value: number
  ) => {
    const cleanVal = Math.max(0, value || 0);
    const next = normalizedPhases.map((p) => {
      if (p.phase !== phaseKey) return p;
      const updatedMonthly = {
        ...p.monthly_data,
        [month]: {
          companies:
            field === "companies"
              ? cleanVal
              : p.monthly_data[month]?.companies ?? 0,
          placed:
            field === "placed" ? cleanVal : p.monthly_data[month]?.placed ?? 0,
        },
      };
      const sumComp = Object.values(updatedMonthly).reduce(
        (acc, v) => acc + (v.companies || 0),
        0
      );
      const sumPlaced = Object.values(updatedMonthly).reduce(
        (acc, v) => acc + (v.placed || 0),
        0
      );
      return {
        ...p,
        monthly_data: updatedMonthly,
        companies_visited: sumComp,
        students_placed: sumPlaced,
      };
    });
    commitPhases(next);
  };

  // Determine batch columns to display alongside current report batch
  const displayBatches = useMemo(() => {
    if (!compBatchesMap || batchViewMode === "current" || editMode) {
      return [report.batch];
    }
    const allKeys = Object.keys(compBatchesMap).sort();
    if (batchViewMode === "recent3") {
      // Latest 3 batches ending with newest (matching Image 2's 3-column comparison)
      return allKeys.slice(-3);
    }
    return allKeys;
  }, [compBatchesMap, batchViewMode, editMode, report.batch]);

  // Convert normalizedPhases into the PhaseComparisonBatchBlock shape for the active report's batch
  const currentBatchBlocks = useMemo(() => {
    const map: Record<"I" | "II" | "III", PhaseComparisonBatchBlock> = {
      I: {
        total_admitted: 0,
        opted_higher_studies: 0,
        interested: 0,
        eligible: 0,
        companies_visited: 0,
        monthly_data: {},
        students_placed: 0,
        sub_total: 0,
        pct: 0,
      },
      II: {
        total_admitted: 0,
        opted_higher_studies: 0,
        interested: 0,
        eligible: 0,
        companies_visited: 0,
        monthly_data: {},
        students_placed: 0,
        sub_total: 0,
        pct: 0,
      },
      III: {
        total_admitted: 0,
        opted_higher_studies: 0,
        interested: 0,
        eligible: 0,
        companies_visited: 0,
        monthly_data: {},
        students_placed: 0,
        sub_total: 0,
        pct: 0,
        off_campus_placed: 0,
      },
    };

    const p1 = normalizedPhases.find((p) => p.phase === "I");
    const p2 = normalizedPhases.find((p) => p.phase === "II");
    const p3 = normalizedPhases.find((p) => p.phase === "III");

    const sub1 = p1 ? (p1.students_placed || 0) + (p1.off_campus_placed || 0) : 0;
    const sub2 = p2 ? (p2.students_placed || 0) + (p2.off_campus_placed || 0) : 0;
    const sub3 = p3 ? (p3.students_placed || 0) + (p3.off_campus_placed || 0) : 0;

    if (p1) {
      map.I = {
        total_admitted: p1.total_admitted,
        opted_higher_studies: p1.opted_higher_studies || p1.opt_out,
        interested: p1.interested,
        eligible: p1.eligible,
        companies_visited: p1.companies_visited,
        monthly_data: p1.monthly_data,
        students_placed: p1.students_placed,
        sub_total: sub1,
        pct: p1.interested > 0 ? Number(((sub1 / p1.interested) * 100).toFixed(2)) : 0,
      };
    }
    if (p2) {
      map.II = {
        total_admitted: p2.total_admitted,
        opted_higher_studies: p2.opted_higher_studies || p2.opt_out,
        interested: p2.interested,
        eligible: p2.eligible,
        companies_visited: p2.companies_visited,
        monthly_data: p2.monthly_data,
        students_placed: p2.students_placed,
        sub_total: sub2,
        pct: p2.eligible > 0 ? Number(((sub2 / p2.eligible) * 100).toFixed(2)) : p2.interested > 0 ? Number(((sub2 / p2.interested) * 100).toFixed(2)) : 0,
        total_ab: sub1 + sub2,
      };
    }
    if (p3) {
      map.III = {
        total_admitted: p3.total_admitted,
        opted_higher_studies: p3.opted_higher_studies || p3.opt_out,
        interested: p3.interested,
        eligible: p3.eligible,
        companies_visited: p3.companies_visited,
        monthly_data: p3.monthly_data,
        students_placed: p3.students_placed,
        off_campus_placed: p3.off_campus_placed || 0,
        sub_total: sub3,
        pct: p3.interested > 0 ? Number(((sub3 / p3.interested) * 100).toFixed(2)) : 0,
        grand_total: sub1 + sub2 + sub3,
        total_companies_visited:
          (p1?.companies_visited || 0) +
          (p2?.companies_visited || 0) +
          (p3?.companies_visited || 0),
      };
    }
    return map;
  }, [normalizedPhases]);

  const getBatchBlock = (
    yr: string,
    ph: "I" | "II" | "III"
  ): PhaseComparisonBatchBlock => {
    if (yr === report.batch && !compBatchesMap) {
      return currentBatchBlocks[ph];
    }
    if (yr === report.batch && editMode) {
      return currentBatchBlocks[ph];
    }
    return compBatchesMap?.[yr]?.[ph] || currentBatchBlocks[ph];
  };

  const phasesToRender: Array<"I" | "II" | "III"> =
    activeTab === "ALL"
      ? ["I", "II", "III"]
      : activeTab === "SUMMARY"
      ? []
      : [activeTab];

  const chartData = useMemo(
    () =>
      normalizedPhases.map((p) => ({
        name:
          p.phase === "I"
            ? "Phase I (A)"
            : p.phase === "II"
            ? "Phase II (B)"
            : "Phase III (C)",
        "Companies Visited": p.companies_visited,
        "Students Placed": (p.students_placed || 0) + (p.off_campus_placed || 0),
      })),
    [normalizedPhases]
  );

  return (
    <div className="bg-white border border-slate-300 shadow-sm p-4 sm:p-6 print:border-0 print:shadow-none print:p-0">
      {/* Screen Controls */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 no-print">
        <TextTabs
          tabs={PHASE_SUBTABS}
          activeKey={activeTab}
          onChange={handleTabSwitch}
          idPrefix="phasewise-subtab"
        />

        <div className="flex flex-wrap items-center gap-2">
          {compBatchesMap && activeTab !== "SUMMARY" && !editMode && (
            <div className="inline-flex rounded-md border border-slate-300 overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => setBatchViewMode("recent3")}
                className={`px-2.5 py-1 ${
                  batchViewMode === "recent3"
                    ? "bg-slate-800 text-white font-semibold"
                    : "bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                Recent 3 Batches
              </button>
              <button
                type="button"
                onClick={() => setBatchViewMode("all")}
                className={`px-2.5 py-1 border-l border-slate-300 ${
                  batchViewMode === "all"
                    ? "bg-slate-800 text-white font-semibold"
                    : "bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                All Batches ({Object.keys(compBatchesMap).length})
              </button>
              <button
                type="button"
                onClick={() => setBatchViewMode("current")}
                className={`px-2.5 py-1 border-l border-slate-300 ${
                  batchViewMode === "current"
                    ? "bg-slate-800 text-white font-semibold"
                    : "bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {report.batch} Only
              </button>
            </div>
          )}

          {activeTab !== "SUMMARY" && (
            <button
              type="button"
              onClick={() => setEditMode((v) => !v)}
              className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium ${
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
                  <Edit3 className="h-3.5 w-3.5" /> Edit {report.batch} Values
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Institutional Header matching Image 2 */}
      <TcetFormHeader
        formCode={sheetMeta?.code || "TCET/T&P/FRM/IP-06/11"}
        refNo={sheetMeta?.ref || report.report_no || ""}
        title={
          sheetMeta?.title ||
          `Phase wise Comparison${
            report.program !== "ALL" ? ` — ${report.program}` : ""
          }`
        }
        subtitle={
          sheetMeta?.subtitle ||
          `Number of Students Placed from Batch ${report.batch} onward`
        }
        revision={sheetMeta?.revision || report.revision || "B"}
        dateStr={sheetMeta?.date || report.report_date || ""}
      />

      {activeTab === "SUMMARY" ? (
        <div className="space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Phase-wise Companies Visited vs Students Placed ({report.batch}{" "}
            {report.program})
          </h3>
          <div className="h-72 w-full border border-slate-200 rounded p-3 bg-white">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 10, right: 30, left: 30, bottom: 10 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 11, fill: "#334155" }} />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={100}
                  tick={{ fontSize: 11, fill: "#1e293b", fontWeight: 600 }}
                />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar
                  dataKey="Companies Visited"
                  fill="#334155"
                  radius={[0, 4, 4, 0]}
                />
                <Bar
                  dataKey="Students Placed"
                  fill="#0f172a"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : (
        <div className="space-y-4 overflow-x-auto print:overflow-visible">
          {phasesToRender.map((phKey) => {
            const phTitle =
              phKey === "I"
                ? "Phase I (A)"
                : phKey === "II"
                ? "Phase II (B)"
                : "Phase III (C)";
            const subLabel =
              phKey === "I"
                ? "SUB TOTAL (A)"
                : phKey === "II"
                ? "SUB TOTAL (B)"
                : "SUB TOTAL (C)";

            const activePhObj = normalizedPhases.find(
              (p) => p.phase === phKey
            );
            const monthsList = Object.keys(activePhObj?.monthly_data || {});
            const renderMonths =
              monthsList.length > 0 ? monthsList : PHASE_MONTHS_MAP[phKey];

            return (
              <div key={phKey} className="print-break-avoid">
                <table className="tcet-official-table w-full text-[11px] text-slate-900">
                  <thead>
                    <tr className="bg-slate-100">
                      <th
                        colSpan={1 + displayBatches.length * 2}
                        className="px-2 py-1 text-center font-bold text-slate-900"
                      >
                        {phTitle}
                      </th>
                    </tr>
                    <tr className="bg-slate-50 font-bold text-center">
                      <th className="px-2 py-1 text-left w-48" />
                      {displayBatches.map((yr) => (
                        <th
                          key={yr}
                          colSpan={2}
                          className="px-2 py-1 text-center whitespace-nowrap"
                        >
                          {yr} Batch
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {/* 5 Top Intake & Eligibility Metrics matching Photo 9 */}
                    {(
                      [
                        ["Total Admitted", "total_admitted", true],
                        [
                          "Opted for Higher studies",
                          "opted_higher_studies",
                          false,
                        ],
                        ["Interested in Placement", "interested", false],
                        ["Eligible", "eligible", false],
                        ["Company Visited", "companies_visited", false],
                      ] as const
                    ).map(([label, field, showCvHeader]) => (
                      <tr key={field}>
                        <td className="border border-slate-800 px-2 py-1 font-semibold">
                          {label}
                        </td>
                        {displayBatches.map((yr, bIdx) => {
                          const blk = getBatchBlock(yr, phKey);
                          const isEditable =
                            editMode && yr === report.batch;
                          const val = blk[field] ?? 0;

                          return (
                            <React.Fragment key={`${yr}-${field}`}>
                              {showCvHeader && (
                                <td
                                  rowSpan={5}
                                  className="border border-slate-800 px-1.5 py-1 text-center font-semibold align-middle bg-white w-20"
                                >
                                  Company
                                  <br />
                                  Visited
                                </td>
                              )}
                              <td
                                className={`border border-slate-800 px-2 py-1 text-center font-semibold ${
                                  bIdx === displayBatches.length - 1
                                    ? "bg-white"
                                    : ""
                                }`}
                              >
                                {isEditable ? (
                                  <input
                                    type="number"
                                    min={0}
                                    value={val}
                                    onChange={(e) =>
                                      updatePhaseField(
                                        phKey,
                                        field === "opted_higher_studies"
                                          ? "opted_higher_studies"
                                          : field,
                                        Number(e.target.value)
                                      )
                                    }
                                    className="w-16 border border-slate-400 rounded px-1 py-0.5 text-center text-[11px]"
                                  />
                                ) : (
                                  val
                                )}
                              </td>
                            </React.Fragment>
                          );
                        })}
                      </tr>
                    ))}

                    {/* Month-by-Month Rows (Left cell = Company Visited, Right cell = Placed) */}
                    {renderMonths.map((monthKey) => (
                      <tr key={monthKey} className="hover:bg-slate-50">
                        <td className="border border-slate-800 px-2 py-0.5 font-medium">
                          {monthKey}
                        </td>
                        {displayBatches.map((yr) => {
                          const blk = getBatchBlock(yr, phKey);
                          const md = blk.monthly_data?.[monthKey] || {
                            companies: 0,
                            placed: 0,
                          };
                          const isEditable = editMode && yr === report.batch;
                          return (
                            <React.Fragment key={`${yr}-${monthKey}`}>
                              <td className="border border-slate-800 px-1.5 py-0.5 text-center">
                                {isEditable ? (
                                  <input
                                    type="number"
                                    min={0}
                                    value={md.companies ?? 0}
                                    onChange={(e) =>
                                      updateMonthField(
                                        phKey,
                                        monthKey,
                                        "companies",
                                        Number(e.target.value)
                                      )
                                    }
                                    className="w-14 border border-slate-400 rounded px-1 py-0.5 text-center text-[11px]"
                                  />
                                ) : (
                                  md.companies ?? 0
                                )}
                              </td>
                              <td className="border border-slate-800 px-1.5 py-0.5 text-center font-medium">
                                {isEditable ? (
                                  <input
                                    type="number"
                                    min={0}
                                    value={md.placed ?? 0}
                                    onChange={(e) =>
                                      updateMonthField(
                                        phKey,
                                        monthKey,
                                        "placed",
                                        Number(e.target.value)
                                      )
                                    }
                                    className="w-14 border border-slate-400 rounded px-1 py-0.5 text-center text-[11px]"
                                  />
                                ) : (
                                  md.placed ?? 0
                                )}
                              </td>
                            </React.Fragment>
                          );
                        })}
                      </tr>
                    ))}

                    {/* Off-Campus Row for Phase III */}
                    {phKey === "III" && (
                      <tr>
                        <td className="border border-slate-800 px-2 py-1 font-medium">
                          Off-Campus
                        </td>
                        {displayBatches.map((yr) => {
                          const blk = getBatchBlock(yr, "III");
                          const isEditable = editMode && yr === report.batch;
                          const offVal = blk.off_campus_placed ?? 0;
                          return (
                            <React.Fragment key={`${yr}-off`}>
                              <td className="border border-slate-800 px-1.5 py-1 text-center text-slate-400">
                                —
                              </td>
                              <td className="border border-slate-800 px-1.5 py-1 text-center font-medium">
                                {isEditable ? (
                                  <input
                                    type="number"
                                    min={0}
                                    value={offVal}
                                    onChange={(e) =>
                                      updatePhaseField(
                                        "III",
                                        "off_campus_placed",
                                        Number(e.target.value)
                                      )
                                    }
                                    className="w-14 border border-slate-400 rounded px-1 py-0.5 text-center text-[11px]"
                                  />
                                ) : (
                                  offVal
                                )}
                              </td>
                            </React.Fragment>
                          );
                        })}
                      </tr>
                    )}

                    {/* SUB TOTAL Row */}
                    <tr className="bg-slate-100 font-bold">
                      <td className="border border-slate-800 px-2 py-1">
                        {subLabel}
                      </td>
                      {displayBatches.map((yr) => {
                        const blk = getBatchBlock(yr, phKey);
                        return (
                          <React.Fragment key={`${yr}-sub`}>
                            <td className="border border-slate-800 px-1.5 py-1 text-center">
                              {blk.companies_visited}
                            </td>
                            <td className="border border-slate-800 px-1.5 py-1 text-center">
                              {blk.sub_total}
                            </td>
                          </React.Fragment>
                        );
                      })}
                    </tr>

                    {/* % of Placement Row */}
                    <tr className="font-bold">
                      <td className="px-2 py-1">
                        % of Placement
                      </td>
                      {displayBatches.map((yr) => {
                        const blk = getBatchBlock(yr, phKey);
                        return (
                          <React.Fragment key={`${yr}-pct`}>
                            <td className="px-1.5 py-1 text-center" />
                            <td className="px-1.5 py-1 text-center">
                              {Math.round(blk.pct)}%
                            </td>
                          </React.Fragment>
                        );
                      })}
                    </tr>

                    {/* Total (A+B) at end of Phase II */}
                    {phKey === "II" && (
                      <tr className="bg-slate-100 font-bold">
                        <td className="border border-slate-800 px-2 py-1">
                          Total (A+B)
                        </td>
                        {displayBatches.map((yr) => {
                          const blk = getBatchBlock(yr, "II");
                          const b1 = getBatchBlock(yr, "I");
                          const totAb =
                            blk.total_ab ?? b1.sub_total + blk.sub_total;
                          return (
                            <React.Fragment key={`${yr}-ab`}>
                              <td className="border border-slate-800 px-1.5 py-1 text-center" />
                              <td className="border border-slate-800 px-1.5 py-1 text-center">
                                {totAb}
                              </td>
                            </React.Fragment>
                          );
                        })}
                      </tr>
                    )}

                    {/* Grand Total (A+B+C) & Total Company Visited at end of Phase III */}
                    {phKey === "III" && (
                      <>
                        <tr className="bg-slate-100 font-bold">
                          <td className="border border-slate-800 px-2 py-1">
                            Grand Total (A+B+C)
                          </td>
                          {displayBatches.map((yr) => {
                            const b1 = getBatchBlock(yr, "I");
                            const b2 = getBatchBlock(yr, "II");
                            const b3 = getBatchBlock(yr, "III");
                            const gTot =
                              b3.grand_total ??
                              b1.sub_total + b2.sub_total + b3.sub_total;
                            return (
                              <React.Fragment key={`${yr}-grand`}>
                                <td className="border border-slate-800 px-1.5 py-1 text-center" />
                                <td className="border border-slate-800 px-1.5 py-1 text-center">
                                  {gTot}
                                </td>
                              </React.Fragment>
                            );
                          })}
                        </tr>
                        <tr className="font-bold">
                          <td className="border border-slate-800 px-2 py-1">
                            Company Visited
                          </td>
                          {displayBatches.map((yr) => {
                            const b1 = getBatchBlock(yr, "I");
                            const b2 = getBatchBlock(yr, "II");
                            const b3 = getBatchBlock(yr, "III");
                            const totCv =
                              b3.total_companies_visited ??
                              b1.companies_visited +
                                b2.companies_visited +
                                b3.companies_visited;
                            return (
                              <React.Fragment key={`${yr}-totcv`}>
                                <td className="border border-slate-800 px-1.5 py-1 text-center" />
                                <td className="border border-slate-800 px-1.5 py-1 text-center">
                                  {totCv}
                                </td>
                              </React.Fragment>
                            );
                          })}
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      )}

      {/* Official Signatories & Dates Footer matching Image 2 */}
      <TcetFormFooter
        signatories={report.signatories}
        dueDate={sheetMeta?.due_date || report.due_date || ""}
        completionDate={
          sheetMeta?.completion_date || report.completion_date || ""
        }
        reasonIfLate={report.reason_if_late}
        showPrincipal={true}
        showVicePrincipal={true}
      />
    </div>
  );
};
