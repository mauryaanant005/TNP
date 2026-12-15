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
import {
  PlacementReport,
  PhaseWiseReport,
  MonthData,
  PHASE_MONTHS_MAP,
} from "./types";
import { TextTabs } from "./TextTabs";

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
  if (upper === "ALL") return "ALL";
  if (upper === "I" || upper === "PHASE-1" || upper === "PHASE-I" || upper === "PHASE1") return "I";
  if (upper === "II" || upper === "PHASE-2" || upper === "PHASE-II" || upper === "PHASE2") return "II";
  if (upper === "III" || upper === "PHASE-3" || upper === "PHASE-III" || upper === "PHASE3") return "III";
  if (upper === "SUMMARY" || upper === "OVERALL" || upper === "OVERALL-SUMMARY") return "SUMMARY";
  return "ALL";
};

const PHASE_SUBTABS: { key: PhaseSubTab; label: string }[] = [
  { key: "ALL", label: "All Phases (Official Sheet)" },
  { key: "I", label: "Phase I (A)" },
  { key: "II", label: "Phase II (B)" },
  { key: "III", label: "Phase III (C)" },
  { key: "SUMMARY", label: "Summary & Visual" },
];

const DEFAULT_PHASE_LABELS: Record<"I" | "II" | "III", string> = {
  I: "Phase I (A) — June to December",
  II: "Phase II (B) — January to March",
  III: "Phase III (C) — April to May & Off-Campus",
};

function buildNormalizedPhases(
  incoming: PhaseWiseReport[],
  report: PlacementReport
): PhaseWiseReport[] {
  const keys: ("I" | "II" | "III")[] = ["I", "II", "III"];
  return keys.map((phaseKey) => {
    const found = incoming.find((p) => p.phase === phaseKey);
    const defaultMonths = PHASE_MONTHS_MAP[phaseKey];
    const monthly: Record<string, MonthData> = {};
    for (const m of defaultMonths) {
      monthly[m] = found?.monthly_data?.[m] || { companies: 0, placed: 0 };
    }
    if (found?.monthly_data) {
      for (const [k, v] of Object.entries(found.monthly_data)) {
        if (!monthly[k] && v && ((v.companies || 0) > 0 || (v.placed || 0) > 0)) {
          monthly[k] = v;
        }
      }
    }
    return {
      id: found?.id,
      report: found?.report ?? report.id,
      phase: phaseKey,
      total_admitted: found?.total_admitted ?? (report.admitted_final_year || 0),
      opt_out: found?.opt_out ?? (phaseKey === "I" ? report.opt_out || 0 : 0),
      opted_higher_studies: found?.opted_higher_studies ?? 0,
      interested:
        found?.interested ?? (phaseKey === "I" ? report.interested || 0 : 0),
      eligible: found?.eligible ?? (phaseKey === "I" ? report.eligible || 0 : 0),
      companies_visited:
        found?.companies_visited ??
        Object.values(monthly).reduce((s, d) => s + (d.companies || 0), 0),
      students_placed:
        found?.students_placed ??
        Object.values(monthly).reduce((s, d) => s + (d.placed || 0), 0),
      monthly_data: monthly,
      off_campus_placed: found?.off_campus_placed ?? 0,
      due_date: found?.due_date ?? report.due_date ?? null,
      completion_date: found?.completion_date ?? report.completion_date ?? null,
      reason_if_late: found?.reason_if_late ?? report.reason_if_late ?? "",
    };
  });
}

export const PhaseWiseTab: React.FC<Props> = ({
  report,
  phaseReports,
  onUpdatePhases,
  subtab,
  onSubTabChange,
}) => {
  const [internalTab, setInternalTab] = useState<PhaseSubTab>(() =>
    normalizeSubTab(subtab)
  );
  const activeTab: PhaseSubTab = subtab ? normalizeSubTab(subtab) : internalTab;
  const [editMode, setEditMode] = useState(false);

  const [localPhases, setLocalPhases] = useState<PhaseWiseReport[]>(() =>
    buildNormalizedPhases(phaseReports, report)
  );

  // Synchronize when parent reloads data, switches department/batch, or recalculates
  useEffect(() => {
    setLocalPhases(buildNormalizedPhases(phaseReports, report));
  }, [phaseReports, report.id, report.batch, report.program, report.admitted_final_year, report.opt_out, report.interested, report.eligible]);

  const handleTabSwitch = (nextTab: PhaseSubTab) => {
    setInternalTab(nextTab);
    onSubTabChange?.(nextTab);
  };

  const commitPhases = (nextPhases: PhaseWiseReport[]) => {
    setLocalPhases(nextPhases);
    onUpdatePhases(nextPhases);
  };

  const updatePhaseField = (
    phaseKey: "I" | "II" | "III",
    field: keyof PhaseWiseReport,
    value: any
  ) => {
    const next = localPhases.map((p) =>
      p.phase === phaseKey ? { ...p, [field]: value } : p
    );
    commitPhases(next);
  };

  const updateMonthlyCell = (
    phaseKey: "I" | "II" | "III",
    month: string,
    metric: "companies" | "placed",
    rawValue: string
  ) => {
    const num = Math.max(0, Number.parseInt(rawValue || "0", 10) || 0);
    const next = localPhases.map((p) => {
      if (p.phase !== phaseKey) return p;
      const updatedMonthly: Record<string, MonthData> = {
        ...p.monthly_data,
        [month]: {
          companies: p.monthly_data?.[month]?.companies || 0,
          placed: p.monthly_data?.[month]?.placed || 0,
          [metric]: num,
        },
      };
      const totalCompanies = Object.values(updatedMonthly).reduce(
        (sum, d) => sum + (d.companies || 0),
        0
      );
      const totalPlaced = Object.values(updatedMonthly).reduce(
        (sum, d) => sum + (d.placed || 0),
        0
      );
      return {
        ...p,
        monthly_data: updatedMonthly,
        companies_visited: totalCompanies,
        students_placed: totalPlaced,
      };
    });
    commitPhases(next);
  };

  const grandTotals = useMemo(() => {
    const p1 = localPhases.find((p) => p.phase === "I");
    const p2 = localPhases.find((p) => p.phase === "II");
    const p3 = localPhases.find((p) => p.phase === "III");
    const totalCompanies =
      (p1?.companies_visited || 0) +
      (p2?.companies_visited || 0) +
      (p3?.companies_visited || 0);
    const totalOnCampus =
      (p1?.students_placed || 0) +
      (p2?.students_placed || 0) +
      (p3?.students_placed || 0);
    const totalOffCampus = p3?.off_campus_placed || 0;
    const grandPlaced = totalOnCampus + totalOffCampus;
    const interestedBase =
      p1?.interested || report.interested || report.admitted_final_year || 0;
    const pct =
      interestedBase > 0 ? ((grandPlaced / interestedBase) * 100).toFixed(2) : "0.00";
    return {
      totalCompanies,
      totalOnCampus,
      totalOffCampus,
      grandPlaced,
      interestedBase,
      pct,
    };
  }, [localPhases, report]);

  const phaseChartData = useMemo(
    () =>
      localPhases.map((p) => ({
        name: `Phase ${p.phase}`,
        Companies: p.companies_visited || 0,
        Placed: (p.students_placed || 0) + (p.off_campus_placed || 0),
      })),
    [localPhases]
  );

  const renderPhaseTableBlock = (phase: PhaseWiseReport) => {
    const months = Object.keys(phase.monthly_data || {});
    const subTotal = (phase.students_placed || 0) + (phase.off_campus_placed || 0);
    const baseInterested =
      phase.interested || report.interested || grandTotals.interestedBase || 0;
    const pct =
      baseInterested > 0 ? ((subTotal / baseInterested) * 100).toFixed(2) : "0.00";

    const renderNumInput = (
      val: number,
      onChange: (v: number) => void,
      width = "w-14"
    ) =>
      editMode ? (
        <input
          type="number"
          min={0}
          value={val}
          onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
          className={`${width} rounded border border-blue-300 bg-white px-1 py-0.5 text-center text-xs font-semibold`}
        />
      ) : (
        val
      );

    return (
      <div key={phase.phase} className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#153f74] px-3.5 py-2 text-white rounded-t-md">
          <span className="text-xs font-bold tracking-wide">
            {DEFAULT_PHASE_LABELS[phase.phase]} — {report.program} ({report.batch} Batch)
          </span>
          <span className="text-[11px] font-semibold text-blue-100">
            Sub-total Placed: <strong className="text-white">{subTotal}</strong> ({pct}%)
          </span>
        </div>

        <div className="overflow-x-auto rounded-b-md border border-t-0 border-slate-300">
          <table className="w-full text-[11px] official-excel-table">
            <thead>
              <tr className="bg-[#e8f0fe] text-slate-900">
                <th rowSpan={2} className="text-center">
                  Admitted
                </th>
                <th rowSpan={2} className="text-center">
                  Opt Out
                </th>
                <th rowSpan={2} className="text-center">
                  Higher Studies
                </th>
                <th rowSpan={2} className="text-center">
                  Interested
                </th>
                <th rowSpan={2} className="text-center">
                  Eligible
                </th>
                <th rowSpan={2} className="text-center">
                  Companies Visited
                </th>
                <th rowSpan={2} className="text-center">
                  Students Placed
                </th>
                {months.map((m) => (
                  <th key={m} colSpan={2} className="text-center">
                    {m}
                  </th>
                ))}
                {phase.phase === "III" && (
                  <th rowSpan={2} className="text-center">
                    Off-Campus Placed
                  </th>
                )}
                <th rowSpan={2} className="text-center">
                  Sub-Total
                </th>
                <th rowSpan={2} className="text-center">
                  % Placed
                </th>
              </tr>
              <tr className="bg-slate-100 text-slate-700">
                {months.map((m) => (
                  <React.Fragment key={m}>
                    <th className="text-center text-[10px]">Co.</th>
                    <th className="text-center text-[10px]">Pl.</th>
                  </React.Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="text-center font-semibold">
                  {renderNumInput(phase.total_admitted, (v) =>
                    updatePhaseField(phase.phase, "total_admitted", v)
                  )}
                </td>
                <td className="text-center">
                  {renderNumInput(phase.opt_out, (v) =>
                    updatePhaseField(phase.phase, "opt_out", v)
                  )}
                </td>
                <td className="text-center">
                  {renderNumInput(phase.opted_higher_studies, (v) =>
                    updatePhaseField(phase.phase, "opted_higher_studies", v)
                  )}
                </td>
                <td className="text-center font-semibold text-[#153f74]">
                  {renderNumInput(phase.interested, (v) =>
                    updatePhaseField(phase.phase, "interested", v)
                  )}
                </td>
                <td className="text-center font-semibold">
                  {renderNumInput(phase.eligible, (v) =>
                    updatePhaseField(phase.phase, "eligible", v)
                  )}
                </td>
                <td className="text-center font-bold text-[#153f74]">
                  {renderNumInput(phase.companies_visited, (v) =>
                    updatePhaseField(phase.phase, "companies_visited", v)
                  )}
                </td>
                <td className="text-center font-bold text-emerald-700">
                  {renderNumInput(phase.students_placed, (v) =>
                    updatePhaseField(phase.phase, "students_placed", v)
                  )}
                </td>
                {months.map((m) => {
                  const md = phase.monthly_data?.[m] || { companies: 0, placed: 0 };
                  return (
                    <React.Fragment key={m}>
                      <td className="text-center">
                        {editMode ? (
                          <input
                            type="number"
                            min={0}
                            value={md.companies}
                            onChange={(e) =>
                              updateMonthlyCell(phase.phase, m, "companies", e.target.value)
                            }
                            className="w-11 rounded border border-blue-300 px-1 py-0.5 text-center text-[11px]"
                          />
                        ) : (
                          md.companies
                        )}
                      </td>
                      <td className="text-center font-semibold text-[#0059b3]">
                        {editMode ? (
                          <input
                            type="number"
                            min={0}
                            value={md.placed}
                            onChange={(e) =>
                              updateMonthlyCell(phase.phase, m, "placed", e.target.value)
                            }
                            className="w-11 rounded border border-blue-300 px-1 py-0.5 text-center text-[11px]"
                          />
                        ) : (
                          md.placed
                        )}
                      </td>
                    </React.Fragment>
                  );
                })}
                {phase.phase === "III" && (
                  <td className="text-center font-bold text-purple-700">
                    {renderNumInput(phase.off_campus_placed, (v) =>
                      updatePhaseField(phase.phase, "off_campus_placed", v)
                    )}
                  </td>
                )}
                <td className="text-center font-bold bg-slate-50 text-slate-900">
                  {subTotal}
                </td>
                <td className="text-center font-bold bg-blue-50/70 text-[#153f74]">
                  {pct}%
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="official-doc-card rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-5">
      {/* Official Institutional Header */}
      <div className="border border-slate-300 rounded-md overflow-hidden">
        <div className="bg-slate-50 px-4 py-2.5 text-center border-b border-slate-300">
          <h2 className="text-base font-extrabold tracking-wider text-slate-900">
            TCET — Phase-wise Placement Comparison
          </h2>
          <p className="text-xs font-bold text-[#153f74] mt-0.5">
            Phase-wise Comparison — Number of Students Placed ({report.program} — {report.batch} Batch)
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-[11px] font-semibold text-slate-700 bg-white">
          <span>Doc Code: TCET/T&amp;P/FRM/IP-06/11</span>
          <span>Revision: {report.revision || "B"}</span>
          <span>
            Grand Placed: <strong className="text-emerald-700">{grandTotals.grandPlaced}</strong> /{" "}
            {grandTotals.interestedBase} Interested ({grandTotals.pct}%)
          </span>
        </div>
      </div>

      {/* Sub-navigation + Edit Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-2 no-print">
        <TextTabs
          tabs={PHASE_SUBTABS}
          activeKey={activeTab}
          onChange={handleTabSwitch}
          idPrefix="phasewise-subtab"
          gapClassName="gap-4"
          wrap
        />

        <button
          type="button"
          onClick={() => setEditMode((prev) => !prev)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
            editMode
              ? "bg-emerald-600 text-white hover:bg-emerald-700"
              : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          {editMode ? (
            <>
              <Check className="h-3.5 w-3.5" /> Done Editing Phase Data
            </>
          ) : (
            <>
              <Edit3 className="h-3.5 w-3.5" /> Edit Phase Data
            </>
          )}
        </button>
      </div>

      {/* Phase Content */}
      {activeTab === "ALL" && (
        <div className="space-y-5">
          {localPhases.map((phase) => renderPhaseTableBlock(phase))}
        </div>
      )}

      {(activeTab === "I" || activeTab === "II" || activeTab === "III") && (
        <div>
          {localPhases
            .filter((p) => p.phase === activeTab)
            .map((phase) => renderPhaseTableBlock(phase))}
        </div>
      )}

      {/* Grand Summary Table & Phase Bar Chart (shown on ALL & SUMMARY) */}
      {(activeTab === "ALL" || activeTab === "SUMMARY") && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7 overflow-hidden rounded-md border border-slate-300">
            <div className="bg-[#e8f0fe] px-3.5 py-2 text-xs font-bold text-[#153f74] border-b border-slate-300">
              Consolidated Phase Summary — {report.program} ({report.batch} Batch)
            </div>
            <table className="w-full text-xs official-excel-table">
              <thead>
                <tr className="bg-slate-50">
                  <th className="text-left">Phase Category</th>
                  <th className="text-center">Companies</th>
                  <th className="text-center">On-Campus</th>
                  <th className="text-center">Off-Campus</th>
                  <th className="text-center">Total Placed</th>
                  <th className="text-center">% of Interested</th>
                </tr>
              </thead>
              <tbody>
                {localPhases.map((p) => {
                  const sub = (p.students_placed || 0) + (p.off_campus_placed || 0);
                  const pct =
                    grandTotals.interestedBase > 0
                      ? ((sub / grandTotals.interestedBase) * 100).toFixed(2)
                      : "0.00";
                  return (
                    <tr key={p.phase}>
                      <td className="font-semibold text-slate-800">
                        {DEFAULT_PHASE_LABELS[p.phase]}
                      </td>
                      <td className="text-center">{p.companies_visited}</td>
                      <td className="text-center">{p.students_placed}</td>
                      <td className="text-center">{p.off_campus_placed}</td>
                      <td className="text-center font-bold text-[#153f74]">
                        {sub}
                      </td>
                      <td className="text-center">{pct}%</td>
                    </tr>
                  );
                })}
                <tr className="bg-blue-50/70 font-bold text-slate-900">
                  <td>Grand Total (Phase I + II + III)</td>
                  <td className="text-center text-[#153f74]">
                    {grandTotals.totalCompanies}
                  </td>
                  <td className="text-center">{grandTotals.totalOnCampus}</td>
                  <td className="text-center">{grandTotals.totalOffCampus}</td>
                  <td className="text-center text-emerald-700">
                    {grandTotals.grandPlaced}
                  </td>
                  <td className="text-center text-[#0059b3]">
                    {grandTotals.pct}%
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-5 rounded-md border border-slate-300 bg-white p-3.5">
            <h4 className="text-xs font-bold uppercase tracking-wide text-[#153f74] mb-2">
              Phase-wise Placement Visual ({report.program} — {report.batch})
            </h4>
            <div className="h-[200px] w-full min-w-[240px]">
              <ResponsiveContainer width="100%" height="100%" minWidth={240}>
                <BarChart
                  data={phaseChartData}
                  margin={{ top: 10, right: 12, left: -14, bottom: 2 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="name" interval={0} tick={{ fontSize: 11, fill: "#334155" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
                  <Tooltip
                    contentStyle={{ fontSize: "12px", borderRadius: "6px", backgroundColor: "#ffffff", borderColor: "#cbd5e1" }}
                    labelStyle={{ color: "#0f172a", fontWeight: 700 }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="Companies" fill="#153f74" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Placed" fill="#0059b3" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Two-row Official Excel Signatories & Due Date Footer */}
      <div className="border-t border-slate-200 pt-4 space-y-3 text-xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-center">
          <div className="rounded border border-slate-200 bg-slate-50/70 p-2.5 print-avoid-break">
            <p className="text-[10px] font-bold uppercase text-slate-500">Prepared By</p>
            <p className="font-bold text-slate-900 mt-0.5">
              {report.signatories?.clerk?.name || "Rajesh Singh"}
            </p>
            <p className="text-slate-600">
              {report.signatories?.clerk?.designation || "Sr.Clerk"}
            </p>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/70 p-2.5 print-avoid-break">
            <p className="text-[10px] font-bold uppercase text-slate-500">Verified By</p>
            <p className="font-bold text-slate-900 mt-0.5">
              {report.signatories?.placement_officer?.name || "Ms. Rupali Mane"}
            </p>
            <p className="text-slate-600">
              {report.signatories?.placement_officer?.designation || "Dy.(Placement Officer)"}
            </p>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50/70 p-2.5 print-avoid-break">
            <p className="text-[10px] font-bold uppercase text-slate-500">Approved By</p>
            <p className="font-bold text-slate-900 mt-0.5">
              {report.signatories?.dean?.name || "Dr. Zahir Aalam"}
            </p>
            <p className="text-slate-600">
              {report.signatories?.dean?.designation || "Dean(TP&IL)"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] text-slate-600 print-avoid-break">
          <span>Due Date: {report.due_date || "—"}</span>
          <span>Completion Date: {report.completion_date || report.report_date || "—"}</span>
          <span>Reason (if late): {report.reason_if_late || "N/A"}</span>
        </div>
      </div>
    </div>
  );
};
