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
      color: "#334155",
    },
    {
      label: "Placed",
      value: studentsPlaced || 0,
      color: "#1e3a5f",
    },
    {
      label: "Companies",
      value: companiesVisited || 0,
      color: "#475569",
    },
  ];

  const salaryDistributionData = [
    {
      label: "Max",
      value: salaryStats.max != null ? Number(salaryStats.max.toFixed(2)) : 0,
      color: "#1e3a5f",
    },
    {
      label: "Min",
      value: salaryStats.min != null ? Number(salaryStats.min.toFixed(2)) : 0,
      color: "#64748b",
    },
    {
      label: "Avg",
      value: salaryStats.avg != null ? Number(salaryStats.avg.toFixed(2)) : 0,
      color: "#334155",
    },
    {
      label: "Median",
      value:
        salaryStats.median != null ? Number(salaryStats.median.toFixed(2)) : 0,
      color: "#475569",
    },
    {
      label: "Mode",
      value: salaryStats.mode != null ? Number(salaryStats.mode.toFixed(2)) : 0,
      color: "#64748b",
    },
  ];

  const hasSalaryData = salaryStats.max != null && salaryStats.max > 0;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 report-charts-stack">
      {/* Chart 0: No. of Students Placed (Horizontal Row Direction) */}
      <div className="rounded-md border border-slate-300 bg-white p-3.5 print-avoid-break">
        <div className="mb-2 border-b border-slate-200 pb-1.5">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900">
            No. of Students Placed ({program})
          </h4>
          <p className="text-[11px] text-slate-500">
            {batch} Batch — Interested vs Placed vs Companies Visited
          </p>
        </div>

        <div className="h-[190px] w-full min-w-[240px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={240}>
            <BarChart
              layout="vertical"
              data={placementVolumeData}
              margin={{ top: 8, right: 44, left: 8, bottom: 4 }}
              barCategoryGap="24%"
            >
              <CartesianGrid
                strokeDasharray="3 3"
                horizontal={false}
                stroke="#e2e8f0"
              />
              <XAxis
                type="number"
                allowDecimals={false}
                tick={{ fontSize: 10, fill: "#64748b" }}
                axisLine={{ stroke: "#cbd5e1" }}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={80}
                interval={0}
                tick={{ fontSize: 11, fill: "#1e293b", fontWeight: 600 }}
                axisLine={{ stroke: "#cbd5e1" }}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "#f8fafc" }}
                contentStyle={{
                  fontSize: "12px",
                  borderRadius: "4px",
                  borderColor: "#cbd5e1",
                  color: "#0f172a",
                  backgroundColor: "#ffffff",
                }}
                labelStyle={{ color: "#0f172a", fontWeight: 700 }}
                itemStyle={{ color: "#1e3a5f", fontWeight: 600 }}
                formatter={(val: number) => [val, "Count"]}
              />
              <Bar dataKey="value" radius={[0, 3, 3, 0]} maxBarSize={28}>
                {placementVolumeData.map((item) => (
                  <Cell key={item.label} fill={item.color} />
                ))}
                <LabelList
                  dataKey="value"
                  position="right"
                  style={{ fontSize: 11, fontWeight: 700, fill: "#0f172a" }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 1: Salary Statistics INR - LPA (Horizontal Row Direction) */}
      <div className="rounded-md border border-slate-300 bg-white p-3.5 print-avoid-break">
        <div className="mb-2 border-b border-slate-200 pb-1.5">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900">
            Salary Offered (INR - LPA)
          </h4>
          <p className="text-[11px] text-slate-500">
            {program} ({batch} Batch) — Max, Min, Average, Median &amp; Mode
          </p>
        </div>

        {hasSalaryData ? (
          <div className="h-[190px] w-full min-w-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={240}>
              <BarChart
                layout="vertical"
                data={salaryDistributionData}
                margin={{ top: 8, right: 52, left: 8, bottom: 4 }}
                barCategoryGap="20%"
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  horizontal={false}
                  stroke="#e2e8f0"
                />
                <XAxis
                  type="number"
                  tick={{ fontSize: 10, fill: "#64748b" }}
                  axisLine={{ stroke: "#cbd5e1" }}
                  tickLine={false}
                  unit="L"
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={62}
                  interval={0}
                  tick={{ fontSize: 11, fill: "#1e293b", fontWeight: 600 }}
                  axisLine={{ stroke: "#cbd5e1" }}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "#f8fafc" }}
                  contentStyle={{
                    fontSize: "12px",
                    borderRadius: "4px",
                    borderColor: "#cbd5e1",
                    color: "#0f172a",
                    backgroundColor: "#ffffff",
                  }}
                  labelStyle={{ color: "#0f172a", fontWeight: 700 }}
                  itemStyle={{ color: "#1e3a5f", fontWeight: 600 }}
                  formatter={(val: number) => [`₹${val.toFixed(2)} LPA`, "CTC"]}
                />
                <Bar dataKey="value" radius={[0, 3, 3, 0]} maxBarSize={24}>
                  {salaryDistributionData.map((item) => (
                    <Cell key={item.label} fill={item.color} />
                  ))}
                  <LabelList
                    dataKey="value"
                    position="right"
                    formatter={(v: number) => (v > 0 ? v.toFixed(2) : "0")}
                    style={{ fontSize: 10, fontWeight: 700, fill: "#0f172a" }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="flex h-[190px] items-center justify-center rounded border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
            No salary figures recorded yet for {program} ({batch}). Add entries in Placement Register to visualize salary bands.
          </div>
        )}
      </div>
    </div>
  );
};
