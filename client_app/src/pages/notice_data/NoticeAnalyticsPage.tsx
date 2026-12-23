import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertCircle, Download, RefreshCw } from "lucide-react";
import { Skeleton } from "@mui/material";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { OverviewResponse, RegisterSlug } from "./types";

const NAVY = "#153f74";
const BLUE_MID = "#2c80d3";
const SLATE = "#64748b";
const PIE_COLORS = ["#153f74", "#94a3b8", "#cbd5e1"];

const CATEGORY_TABS: { slug: RegisterSlug; label: string }[] = [
  { slug: "placement", label: "Placement" },
  { slug: "internship", label: "Internship" },
  { slug: "training", label: "Training" },
  { slug: "infrastructure", label: "Infrastructure" },
  { slug: "duty-chart", label: "Duty Chart" },
];

const NoticeAnalyticsPage: React.FC = () => {
  const [selectedSlug, setSelectedSlug] = useState<RegisterSlug | null>(null);
  const [exportingFmt, setExportingFmt] = useState<"xlsx" | "csv" | null>(null);
  const [filters, setFilters] = useState({
    academic_session: "",
    batch: "",
    department: "",
    date_from: "",
    date_to: "",
  });

  const { data: overviewData } = useQuery<OverviewResponse>({
    queryKey: ["notice-data", "overview", "caps"],
    queryFn: async () => {
      const res = await api.get("/api/notice-data/overview/");
      return res.data;
    },
    staleTime: 60_000,
  });

  const allowedTabs = useMemo(() => {
    const allowed = overviewData?.allowed_categories;
    if (!allowed) return CATEGORY_TABS;
    const set = new Set(allowed.map((c) => c.replace(/_/g, "-")));
    return CATEGORY_TABS.filter((t) => set.has(t.slug));
  }, [overviewData]);

  const activeSlug: RegisterSlug =
    selectedSlug && allowedTabs.some((t) => t.slug === selectedSlug)
      ? selectedSlug
      : allowedTabs[0]?.slug ?? "placement";

  const queryParams = useMemo(() => {
    const p: Record<string, string> = {};
    if (filters.academic_session) p.academic_session = filters.academic_session;
    if (filters.batch) p.batch = filters.batch;
    if (filters.department) p.department = filters.department;
    if (filters.date_from) p.date_from = filters.date_from;
    if (filters.date_to) p.date_to = filters.date_to;
    return p;
  }, [filters]);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["notice-data", "analytics", activeSlug, queryParams],
    queryFn: async () => {
      const res = await api.get(`/api/notice-data/analytics/${activeSlug}/`, {
        params: queryParams,
      });
      return res.data;
    },
  });

  const handleExport = async (fmt: "xlsx" | "csv") => {
    try {
      setExportingFmt(fmt);
      const res = await api.get(`/api/notice-data/analytics/${activeSlug}/export/`, {
        params: { ...queryParams, export_format: fmt },
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `tcet_${activeSlug.replace("-", "_")}_analytics.${fmt}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success(`Analytics ${fmt.toUpperCase()} downloaded!`);
    } catch {
      toast.error(`Failed to export analytics ${fmt.toUpperCase()}.`);
    } finally {
      setExportingFmt(null);
    }
  };

  const opts = overviewData?.filter_options;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {/* Header */}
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
            Notice Analytics
          </h2>
          <p style={{ margin: "2px 0 0", fontSize: "13px", color: "#64748b" }}>
            Aggregated trends computed directly from synchronized notice registers.
          </p>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" onClick={() => refetch()} disabled={isFetching} style={btnStyle}>
            <RefreshCw size={13} /> Refresh
          </button>
          <button type="button" onClick={() => handleExport("csv")} disabled={exportingFmt !== null} style={btnStyle}>
            <Download size={13} /> {exportingFmt === "csv" ? "Exporting..." : "Export CSV"}
          </button>
          <button
            type="button"
            onClick={() => handleExport("xlsx")}
            disabled={exportingFmt !== null}
            style={{ ...btnStyle, backgroundColor: NAVY, borderColor: NAVY, color: "#ffffff" }}
          >
            <Download size={13} /> {exportingFmt === "xlsx" ? "Exporting..." : "Export Excel (with Charts)"}
          </button>
        </div>
      </div>

      {/* Category switcher & filters */}
      <section style={cardStyle}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "6px",
            paddingBottom: "12px",
            marginBottom: "12px",
            borderBottom: "1px solid #e2e8f0",
          }}
        >
          {allowedTabs.map((t) => (
            <button
              key={t.slug}
              type="button"
              onClick={() => setSelectedSlug(t.slug)}
              style={{
                padding: "6px 12px",
                borderRadius: "6px",
                border: activeSlug === t.slug ? `1px solid ${NAVY}` : "1px solid #cbd5e1",
                backgroundColor: activeSlug === t.slug ? NAVY : "#ffffff",
                color: activeSlug === t.slug ? "#ffffff" : "#334155",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "10px",
            alignItems: "end",
          }}
        >
          <label style={labelStyle}>
            Academic Year
            <select
              value={filters.academic_session}
              onChange={(e) => setFilters((p) => ({ ...p, academic_session: e.target.value }))}
              style={inputStyle}
            >
              <option value="">All Years</option>
              {(opts?.academic_sessions || []).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label style={labelStyle}>
            Batch
            <select
              value={filters.batch}
              onChange={(e) => setFilters((p) => ({ ...p, batch: e.target.value }))}
              style={inputStyle}
            >
              <option value="">All Batches</option>
              {(opts?.batches || []).map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </label>
          <label style={labelStyle}>
            Department
            <select
              value={filters.department}
              onChange={(e) => setFilters((p) => ({ ...p, department: e.target.value }))}
              style={inputStyle}
            >
              <option value="">All Depts</option>
              {(opts?.departments || []).map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </label>
          <label style={labelStyle}>
            From Date
            <input
              type="date"
              value={filters.date_from}
              onChange={(e) => setFilters((p) => ({ ...p, date_from: e.target.value }))}
              style={inputStyle}
            />
          </label>
          <label style={labelStyle}>
            To Date
            <input
              type="date"
              value={filters.date_to}
              onChange={(e) => setFilters((p) => ({ ...p, date_to: e.target.value }))}
              style={inputStyle}
            />
          </label>
          <button
            type="button"
            onClick={() =>
              setFilters({ academic_session: "", batch: "", department: "", date_from: "", date_to: "" })
            }
            style={{ ...btnStyle, height: "33px", justifyContent: "center" }}
          >
            Reset Filters
          </button>
        </div>
      </section>

      {isError ? (
        <section style={{ ...cardStyle, textAlign: "center", padding: "36px", color: "#991b1b" }}>
          <AlertCircle size={22} style={{ marginBottom: "8px" }} />
          <p style={{ margin: 0, fontSize: "14px" }}>Could not load analytics for this category.</p>
        </section>
      ) : isLoading || !data ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} style={cardStyle}><Skeleton height={56} /></div>
          ))}
        </div>
      ) : (
        <>
          {data.scope_note && (
            <div
              style={{
                padding: "10px 14px",
                borderRadius: "6px",
                backgroundColor: "#eef4fb",
                border: "1px solid #d6e4f5",
                color: NAVY,
                fontSize: "12px",
              }}
            >
              <strong>Analytical Note:</strong> {data.scope_note}
            </div>
          )}

          {activeSlug === "placement" && <PlacementAnalyticsView data={data} />}
          {activeSlug === "internship" && <InternshipAnalyticsView data={data} />}
          {activeSlug === "training" && <TrainingAnalyticsView data={data} />}
          {activeSlug === "infrastructure" && <InfrastructureAnalyticsView data={data} />}
          {activeSlug === "duty-chart" && <DutyChartAnalyticsView data={data} />}
        </>
      )}
    </div>
  );
};

/* eslint-disable @typescript-eslint/no-explicit-any */
const KpiCard: React.FC<{ label: string; value: string | number; sub?: string }> = ({ label, value, sub }) => (
  <div style={cardStyle}>
    <div style={{ fontSize: "12px", color: SLATE, fontWeight: 500 }}>{label}</div>
    <div style={{ fontSize: "24px", fontWeight: 700, color: "#0f172a", marginTop: "4px" }}>{value}</div>
    {sub && <div style={{ fontSize: "11px", color: SLATE, marginTop: "2px" }}>{sub}</div>}
  </div>
);

const ChartCard: React.FC<{ title: string; subtitle?: string; empty?: boolean; children: React.ReactNode }> = ({
  title,
  subtitle,
  empty,
  children,
}) => (
  <section style={cardStyle}>
    <h3 style={{ margin: 0, fontSize: "14px", fontWeight: 600, color: "#0f172a" }}>{title}</h3>
    {subtitle && <p style={{ margin: "2px 0 12px", fontSize: "12px", color: SLATE }}>{subtitle}</p>}
    {empty ? (
      <div style={{ padding: "40px 0", textAlign: "center", fontSize: "12px", color: SLATE }}>
        No data available for the selected filters.
      </div>
    ) : (
      <div style={{ width: "100%", height: 260, marginTop: subtitle ? 0 : "12px" }}>{children}</div>
    )}
  </section>
);

const fmtLpa = (val: number | null | undefined) => (val == null ? "—" : `₹${val} LPA`);

const PlacementAnalyticsView: React.FC<{ data: any }> = ({ data }) => {
  const s = data.summary || {};
  const ctc = data.ctc_stats || {};
  const pipe = data.pipeline_context;
  return (
    <>
      <div style={kpiGrid}>
        <KpiCard label="Placement Notices" value={s.total_notices ?? 0} />
        <KpiCard label="Recruiting Companies" value={s.total_companies ?? 0} />
        <KpiCard label="Job Profiles Offered" value={s.total_job_profiles ?? 0} sub={`${s.profiles_with_ctc ?? 0} with CTC specified`} />
        <KpiCard label="Avg CTC (Specified)" value={fmtLpa(ctc.avg_lpa)} sub={`Median ${fmtLpa(ctc.median_lpa)} · ${ctc.count_missing_ctc ?? 0} unspecified`} />
        <KpiCard label="CTC Range" value={ctc.min_lpa != null ? `${ctc.min_lpa}–${ctc.max_lpa}` : "—"} sub="LPA (excludes missing values)" />
      </div>

      {pipe && (
        <section style={cardStyle}>
          <h3 style={{ margin: "0 0 8px", fontSize: "14px", fontWeight: 600 }}>
            Opportunities vs Actual Application Pipeline
          </h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "10px" }}>
            {[
              ["Opportunities Announced", pipe.opportunities_announced],
              ["Applications Received", pipe.applications_received],
              ["Shortlisted (Aptitude)", pipe.students_shortlisted],
              ["Selected / Offered", pipe.students_selected],
              ["Offers Accepted", pipe.offers_accepted],
            ].map(([label, val]) => (
              <div key={String(label)} style={{ padding: "10px", border: "1px solid #e2e8f0", borderRadius: "6px", backgroundColor: "#f8fafc" }}>
                <div style={{ fontSize: "11px", color: SLATE }}>{label}</div>
                <div style={{ fontSize: "18px", fontWeight: 600, color: NAVY }}>{val ?? 0}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div style={chartGrid}>
        <ChartCard title="Top Job Profiles" subtitle="Number of opportunities per role" empty={!(data.job_profiles || []).length}>
          <ResponsiveContainer>
            <BarChart data={(data.job_profiles || []).slice(0, 10)} layout="vertical" margin={{ left: 20, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis type="number" allowDecimals={false} fontSize={11} />
              <YAxis type="category" dataKey="job_profile" width={130} fontSize={11} />
              <Tooltip />
              <Bar dataKey="opportunities" fill={NAVY} radius={[0, 3, 3, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Department-wise Opportunities" empty={!(data.departments || []).length}>
          <ResponsiveContainer>
            <BarChart data={data.departments || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="department" fontSize={11} />
              <YAxis allowDecimals={false} fontSize={11} />
              <Tooltip />
              <Bar dataKey="opportunities" fill={BLUE_MID} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Batch-wise Comparison" empty={!(data.batches || []).length}>
          <ResponsiveContainer>
            <BarChart data={data.batches || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="batch" fontSize={11} />
              <YAxis allowDecimals={false} fontSize={11} />
              <Tooltip />
              <Bar dataKey="opportunities" name="Notices" fill={NAVY} radius={[3, 3, 0, 0]} />
              <Bar dataKey="job_profiles" name="Job Profiles" fill={BLUE_MID} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="In-Demand Skills (Normalized)" empty={!(data.skills || []).length}>
          <ResponsiveContainer>
            <BarChart data={(data.skills || []).slice(0, 12)}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="skill" fontSize={11} angle={-20} textAnchor="end" height={55} />
              <YAxis allowDecimals={false} fontSize={11} />
              <Tooltip />
              <Bar dataKey="count" fill={NAVY} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {(data.companies || []).length > 0 && (
        <section style={{ ...cardStyle, overflowX: "auto" }}>
          <h3 style={{ margin: "0 0 10px", fontSize: "14px", fontWeight: 600 }}>Company History Summary</h3>
          <table style={tableStyle}>
            <thead>
              <tr>
                {["Company", "Visits", "Job Profiles", "Departments", "Batches", "Avg CTC"].map((h) => (
                  <th key={h} style={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(data.companies || []).map((c: any) => (
                <tr key={c.company_name}>
                  <td style={{ ...tdStyle, fontWeight: 600 }}>{c.company_name}</td>
                  <td style={tdStyle}>{c.visits}</td>
                  <td style={tdStyle}>{(c.job_profiles || []).join(", ") || "—"}</td>
                  <td style={tdStyle}>{(c.departments || []).join(", ") || "—"}</td>
                  <td style={tdStyle}>{(c.batches || []).join(", ") || "—"}</td>
                  <td style={tdStyle}>{fmtLpa(c.avg_ctc_lpa)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
};

const InternshipAnalyticsView: React.FC<{ data: any }> = ({ data }) => {
  const s = data.summary || {};
  const st = data.stipend_stats || {};
  return (
    <>
      <div style={kpiGrid}>
        <KpiCard label="Internship Notices" value={s.total_notices ?? 0} />
        <KpiCard label="Companies" value={s.total_companies ?? 0} />
        <KpiCard label="Paid / Unpaid Offers" value={`${s.paid_offers ?? 0} / ${s.unpaid_offers ?? 0}`} sub={`${s.unspecified_offers ?? 0} unspecified`} />
        <KpiCard label="Avg Stipend" value={st.avg_amount != null ? `₹${st.avg_amount}` : "—"} sub={`Median ${st.median_amount != null ? `₹${st.median_amount}` : "—"}`} />
      </div>
      <div style={chartGrid}>
        <ChartCard title="Paid vs Unpaid Split" empty={(s.total_role_offers ?? 0) === 0}>
          <ResponsiveContainer>
            <PieChart>
              <Pie data={data.compensation_split || []} dataKey="count" nameKey="label" cx="50%" cy="50%" outerRadius={85} label>
                {(data.compensation_split || []).map((_: any, i: number) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Department-wise Opportunities" empty={!(data.departments || []).length}>
          <ResponsiveContainer>
            <BarChart data={data.departments || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="department" fontSize={11} />
              <YAxis allowDecimals={false} fontSize={11} />
              <Tooltip />
              <Bar dataKey="count" fill={NAVY} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Batch-wise Internships" empty={!(data.batches || []).length}>
          <ResponsiveContainer>
            <BarChart data={data.batches || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="batch" fontSize={11} />
              <YAxis allowDecimals={false} fontSize={11} />
              <Tooltip />
              <Bar dataKey="count" fill={BLUE_MID} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </>
  );
};

const TrainingAnalyticsView: React.FC<{ data: any }> = ({ data }) => {
  const s = data.summary || {};
  return (
    <>
      <div style={kpiGrid}>
        <KpiCard label="Training Programs" value={s.total_programs ?? 0} />
        <KpiCard label="Avg Duration" value={s.avg_duration_days != null ? `${s.avg_duration_days} days` : "—"} sub={`${s.programs_with_duration ?? 0} with dates`} />
      </div>
      <div style={chartGrid}>
        <ChartCard title="Programs by Department" empty={!(data.by_department || []).length}>
          <ResponsiveContainer>
            <BarChart data={data.by_department || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="department" fontSize={11} />
              <YAxis allowDecimals={false} fontSize={11} />
              <Tooltip />
              <Bar dataKey="count" fill={NAVY} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Programs by Mode" empty={!(data.by_mode || []).length}>
          <ResponsiveContainer>
            <BarChart data={data.by_mode || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="mode" fontSize={11} />
              <YAxis allowDecimals={false} fontSize={11} />
              <Tooltip />
              <Bar dataKey="count" fill={BLUE_MID} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </>
  );
};

const InfrastructureAnalyticsView: React.FC<{ data: any }> = ({ data }) => {
  const s = data.summary || {};
  return (
    <>
      <div style={kpiGrid}>
        <KpiCard label="Infrastructure Notices" value={s.total_notices ?? 0} />
        <KpiCard label="Requirement Items" value={s.total_items ?? 0} />
      </div>
      <div style={chartGrid}>
        <ChartCard title="By Category" empty={!(data.by_category || []).length}>
          <ResponsiveContainer>
            <BarChart data={data.by_category || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="category" fontSize={11} />
              <YAxis allowDecimals={false} fontSize={11} />
              <Tooltip />
              <Bar dataKey="count" fill={NAVY} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="By Venue" empty={!(data.by_venue || []).length}>
          <ResponsiveContainer>
            <BarChart data={data.by_venue || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="venue" fontSize={11} />
              <YAxis allowDecimals={false} fontSize={11} />
              <Tooltip />
              <Bar dataKey="count" fill={BLUE_MID} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </>
  );
};

const DutyChartAnalyticsView: React.FC<{ data: any }> = ({ data }) => {
  const s = data.summary || {};
  return (
    <>
      <div style={kpiGrid}>
        <KpiCard label="Duty Charts" value={s.total_charts ?? 0} />
        <KpiCard label="Total Assignments" value={s.total_assignments ?? 0} />
        <KpiCard label="Unique Faculty" value={s.unique_faculty ?? 0} />
      </div>
      <div style={chartGrid}>
        <ChartCard title="Faculty-wise Duty Allocation" empty={!(data.by_faculty || []).length}>
          <ResponsiveContainer>
            <BarChart data={(data.by_faculty || []).slice(0, 12)} layout="vertical" margin={{ left: 20, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis type="number" allowDecimals={false} fontSize={11} />
              <YAxis type="category" dataKey="faculty_name" width={130} fontSize={11} />
              <Tooltip />
              <Bar dataKey="assignments" fill={NAVY} radius={[0, 3, 3, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Department-wise Duty Distribution" empty={!(data.by_department || []).length}>
          <ResponsiveContainer>
            <BarChart data={data.by_department || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="department" fontSize={11} />
              <YAxis allowDecimals={false} fontSize={11} />
              <Tooltip />
              <Bar dataKey="count" fill={BLUE_MID} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </>
  );
};

const cardStyle: React.CSSProperties = {
  backgroundColor: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: "8px",
  padding: "16px",
};

const kpiGrid: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
  gap: "12px",
};

const chartGrid: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))",
  gap: "16px",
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

const btnStyle: React.CSSProperties = {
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

const tableStyle: React.CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: "13px",
};

const thStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "8px 10px",
  fontSize: "11px",
  fontWeight: 600,
  textTransform: "uppercase",
  color: "#334155",
  borderBottom: "1px solid #cbd5e1",
  backgroundColor: "#f8fafc",
};

const tdStyle: React.CSSProperties = {
  padding: "8px 10px",
  borderBottom: "1px solid #f1f5f9",
  color: "#1e293b",
};

export default NoticeAnalyticsPage;
