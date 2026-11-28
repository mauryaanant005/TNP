import React from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LabelList,
  Cell,
} from "recharts";

interface ReportStatisticsChartsProps {
  program: string;
  batch: string;
  interested: number;
  studentsPlaced: number;
  companiesVisited: number;
  salaryStats: {
    max: number | null;
    min: number | null;
    avg: number | null;
    median: number | null;
    mode: number | null;
  };
}

export const ReportStatisticsCharts: React.FC<ReportStatisticsChartsProps> = ({
  program,
  batch,
  interested,
  studentsPlaced,
  companiesVisited,
  salaryStats,
}) => {
  const placementVolumeData = [
    {
      label: "Interested",
      value: interested || 0,
      color: "#153f74",
    },
    {
      label: "Placed",
      value: studentsPlaced || 0,
      color: "#0059b3",
    },
    {
      label: "Companies",
      value: companiesVisited || 0,
      color: "#0d9488",
    },
  ];

  const salaryDistributionData = [
    {
      label: "Max",
      value: salaryStats.max != null ? Number(salaryStats.max.toFixed(2)) : 0,
      color: "#153f74",
    },
    {
      label: "Min",
      value: salaryStats.min != null ? Number(salaryStats.min.toFixed(2)) : 0,
      color: "#64748b",
    },
    {
      label: "Avg",
      value: salaryStats.avg != null ? Number(salaryStats.avg.toFixed(2)) : 0,
      color: "#0059b3",
    },
    {
      label: "Median",
      value:
        salaryStats.median != null ? Number(salaryStats.median.toFixed(2)) : 0,
      color: "#0284c7",
    },
    {
      label: "Mode",
      value: salaryStats.mode != null ? Number(salaryStats.mode.toFixed(2)) : 0,
      color: "#2c80d3",
    },
  ];

  const hasSalaryData = salaryStats.max != null && salaryStats.max > 0;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 report-charts-stack">
      {/* Chart 0: No. of Students Placed (Excel AM40:AN43) */}
      <div className="rounded-lg border border-slate-200 bg-white p-3.5 shadow-sm print-avoid-break">
        <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wide text-[#153f74]">
              No. of Students Placed ({program})
            </h4>
            <p className="text-[11px] text-slate-500">
              {batch} Batch — Interested vs Placed vs Companies Visited
            </p>
          </div>
          <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#0059b3]">
            Phase-I &amp; Cumulative
          </span>
        </div>

        <div className="h-[210px] w-full min-w-[240px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={240}>
            <BarChart
              data={placementVolumeData}
              margin={{ top: 20, right: 16, left: -12, bottom: 4 }}
              barCategoryGap="26%"
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="#e2e8f0"
              />
              <XAxis
                dataKey="label"
                interval={0}
                tick={{ fontSize: 11, fill: "#334155", fontWeight: 600 }}
                axisLine={{ stroke: "#cbd5e1" }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "#64748b" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "#f8fafc" }}
                contentStyle={{
                  fontSize: "12px",
                  borderRadius: "6px",
                  borderColor: "#cbd5e1",
                  color: "#0f172a",
                  backgroundColor: "#ffffff",
                }}
                labelStyle={{ color: "#0f172a", fontWeight: 700 }}
                itemStyle={{ color: "#153f74", fontWeight: 600 }}
                formatter={(val: number) => [val, "Count"]}
              />
              <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={54}>
                {placementVolumeData.map((item) => (
                  <Cell key={item.label} fill={item.color} />
                ))}
                <LabelList
                  dataKey="value"
                  position="top"
                  style={{ fontSize: 11, fontWeight: 700, fill: "#0f172a" }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 1: Salary Statistics INR - LPA (Excel AM53:AN58) */}
      <div className="rounded-lg border border-slate-200 bg-white p-3.5 shadow-sm print-avoid-break">
        <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wide text-[#153f74]">
              Salary Offered (INR - LPA)
            </h4>
            <p className="text-[11px] text-slate-500">
              {program} ({batch} Batch) — Max, Min, Average, Median &amp; Mode
            </p>
          </div>
          <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
            LPA Scale
          </span>
        </div>

        {hasSalaryData ? (
          <div className="h-[215px] w-full min-w-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={240}>
              <BarChart
                data={salaryDistributionData}
                margin={{ top: 20, right: 16, left: -12, bottom: 4 }}
                barCategoryGap="22%"
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#e2e8f0"
                />
                <XAxis
                  dataKey="label"
                  interval={0}
                  tick={{ fontSize: 11, fill: "#334155", fontWeight: 600 }}
                  axisLine={{ stroke: "#cbd5e1" }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                  unit="L"
                />
                <Tooltip
                  cursor={{ fill: "#f8fafc" }}
                  contentStyle={{
                    fontSize: "12px",
                    borderRadius: "6px",
                    borderColor: "#cbd5e1",
                    color: "#0f172a",
                    backgroundColor: "#ffffff",
                  }}
                  labelStyle={{ color: "#0f172a", fontWeight: 700 }}
                  itemStyle={{ color: "#153f74", fontWeight: 600 }}
                  formatter={(val: number) => [`₹${val.toFixed(2)} LPA`, "CTC"]}
                />
                <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={46}>
                  {salaryDistributionData.map((item) => (
                    <Cell key={item.label} fill={item.color} />
                  ))}
                  <LabelList
                    dataKey="value"
                    position="top"
                    formatter={(v: number) => (v > 0 ? v.toFixed(2) : "0")}
                    style={{ fontSize: 10, fontWeight: 700, fill: "#0f172a" }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="flex h-[180px] items-center justify-center rounded border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
            No salary figures recorded yet for {program} ({batch}). Add entries in Placement Register to visualize salary bands.
          </div>
        )}
      </div>
    </div>
  );
};
