import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { ArrowRight, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { OverviewResponse } from "./types";

const STATUS_BADGE: Record<string, { bg: string; color: string }> = {
  PUBLISHED: { bg: "#dcfce7", color: "#166534" },
  CANCELLED: { bg: "#fee2e2", color: "#991b1b" },
  CLOSED: { bg: "#e2e8f0", color: "#334155" },
  ARCHIVED: { bg: "#f1f5f9", color: "#475569" },
  SUCCESS: { bg: "#dcfce7", color: "#166534" },
  FAILED: { bg: "#fee2e2", color: "#991b1b" },
  SKIPPED: { bg: "#f1f5f9", color: "#475569" },
};

const NoticeDataOverview: React.FC = () => {
  const [filters, setFilters] = useState({
    academic_session: "",
    batch: "",
    department: "",
    category: "all",
    status: "ALL",
    date_from: "",
    date_to: "",
  });

  const { data, isLoading, isError, refetch } = useQuery<OverviewResponse>({
    queryKey: ["notice-data", "overview", filters],
    queryFn: async () => {
      const res = await api.get("/api/notice-data/overview/", { params: filters });
      return res.data;
    },
  });

  const counts = data?.counts;
  const opts = data?.filter_options;

  const cards = [
    { label: "Published Notices", value: counts?.total_published_notices ?? 0, to: "/notice-data/placement" },
    { label: "Placement Opportunities", value: counts?.placement_opportunities ?? 0, sub: `${counts?.placement_job_profiles ?? 0} job profiles`, to: "/notice-data/placement" },
    { label: "Internship Opportunities", value: counts?.internship_opportunities ?? 0, to: "/notice-data/internship" },
    { label: "Training Programs", value: counts?.training_programs ?? 0, to: "/notice-data/training" },
    { label: "Infrastructure Notices", value: counts?.infrastructure_notices ?? 0, to: "/notice-data/infrastructure" },
    { label: "Duty Assignments", value: counts?.duty_assignments ?? 0, to: "/notice-data/duty-chart" },
    { label: "Companies Master", value: counts?.total_companies ?? 0, to: "/notice-data/placement" },
  ];

  const resetFilters = () =>
    setFilters({
      academic_session: "",
      batch: "",
      department: "",
      category: "all",
      status: "ALL",
      date_from: "",
      date_to: "",
    });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* Filters */}
      <section
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "8px",
          padding: "16px",
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "12px",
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
              <option value="">All Departments</option>
              {(opts?.departments || []).map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </label>
          <label style={labelStyle}>
            Category
            <select
              value={filters.category}
              onChange={(e) => setFilters((p) => ({ ...p, category: e.target.value }))}
              style={inputStyle}
            >
              <option value="all">All Categories</option>
              <option value="placement">Placement</option>
              <option value="internship">Internship</option>
              <option value="training">Training</option>
              <option value="infrastructure">Infrastructure</option>
              <option value="duty_chart">Duty Chart</option>
            </select>
          </label>
          <label style={labelStyle}>
            Status
            <select
              value={filters.status}
              onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value }))}
              style={inputStyle}
            >
              <option value="ALL">All Statuses</option>
              <option value="PUBLISHED">Published</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="CLOSED">Closed</option>
              <option value="ARCHIVED">Archived</option>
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
            onClick={resetFilters}
            style={{
              padding: "8px 12px",
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              color: "#334155",
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            Clear Filters
          </button>
        </div>
      </section>

      {isError && (
        <div
          style={{
            padding: "14px 16px",
            backgroundColor: "#fef2f2",
            border: "1px solid #fecaca",
            borderRadius: "8px",
            color: "#991b1b",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span>Could not load Notice Data overview.</span>
          <button type="button" onClick={() => refetch()} style={{ ...btnSecondaryStyle, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      )}

      {/* Summary KPI Grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))",
          gap: "12px",
        }}
      >
        {cards.map((card) => (
          <Link
            key={card.label}
            to={card.to}
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "8px",
              padding: "16px",
              textDecoration: "none",
              color: "inherit",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: "6px",
            }}
          >
            <span style={{ fontSize: "12px", color: "#64748b", fontWeight: 500 }}>{card.label}</span>
            <span style={{ fontSize: "26px", fontWeight: 600, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>
              {isLoading ? "—" : card.value}
            </span>
            <span style={{ fontSize: "12px", color: "#153f74", display: "inline-flex", alignItems: "center", gap: "4px" }}>
              {card.sub || "Open register"} <ArrowRight size={12} />
            </span>
          </Link>
        ))}
      </div>

      {/* Note distinguishing Opportunities vs Placements */}
      <div
        style={{
          padding: "10px 14px",
          border: "1px solid #cbd5e1",
          borderRadius: "6px",
          backgroundColor: "#f1f5f9",
          fontSize: "12px",
          color: "#334155",
        }}
      >
        <strong>Note:</strong> Register counts reflect <strong>opportunities announced via notices</strong>, not actual student placement outcomes. Actual selections and offers remain tracked in Report Management.
      </div>

      {/* Recent Activity Split */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "16px" }}>
        <section style={cardStyle}>
          <div style={cardHeaderStyle}>
            <h2 style={cardTitleStyle}>Recently Published &amp; Updated Notices</h2>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>Notice</th>
                  <th style={thStyle}>Category</th>
                  <th style={thStyle}>Status</th>
                  <th style={thStyle}>Date</th>
                </tr>
              </thead>
              <tbody>
                {(data?.recent_notices || []).map((n) => {
                  const badge = STATUS_BADGE[n.status] || STATUS_BADGE.ARCHIVED;
                  return (
                    <tr key={n.id}>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 500 }}>{n.subject}</div>
                        <div style={{ fontSize: "11px", color: "#64748b" }}>{n.sr_no || `#${n.id}`}</div>
                      </td>
                      <td style={tdStyle}>{n.notice_type}</td>
                      <td style={tdStyle}>
                        <span style={{ ...pillStyle, backgroundColor: badge.bg, color: badge.color }}>{n.status}</span>
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap", color: "#64748b" }}>{n.date}</td>
                    </tr>
                  );
                })}
                {!isLoading && (data?.recent_notices || []).length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ ...tdStyle, textAlign: "center", color: "#64748b", padding: "24px" }}>
                      No published notices yet for the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section style={cardStyle}>
          <div style={{ ...cardHeaderStyle, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={cardTitleStyle}>Recent Synchronization Activity</h2>
            <Link to="/notice-data/audit" style={{ fontSize: "12px", color: "#153f74", textDecoration: "none", fontWeight: 500 }}>
              View all
            </Link>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>Category</th>
                  <th style={thStyle}>Event</th>
                  <th style={thStyle}>Status</th>
                  <th style={thStyle}>Changes</th>
                </tr>
              </thead>
              <tbody>
                {(data?.recent_syncs || []).map((s) => {
                  const badge = STATUS_BADGE[s.status] || STATUS_BADGE.SKIPPED;
                  return (
                    <tr key={s.id}>
                      <td style={tdStyle}>{s.category}</td>
                      <td style={tdStyle}>
                        <div>{s.event_type}</div>
                        <div style={{ fontSize: "11px", color: "#64748b" }}>Notice #{s.notice}</div>
                      </td>
                      <td style={tdStyle}>
                        <span style={{ ...pillStyle, backgroundColor: badge.bg, color: badge.color }}>{s.status}</span>
                      </td>
                      <td style={{ ...tdStyle, color: "#475569", fontSize: "12px" }}>
                        +{s.records_created} / ~{s.records_updated} / -{s.records_deactivated}
                      </td>
                    </tr>
                  );
                })}
                {!isLoading && (data?.recent_syncs || []).length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ ...tdStyle, textAlign: "center", color: "#64748b", padding: "24px" }}>
                      No synchronization events logged yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};

const labelStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  fontSize: "12px",
  fontWeight: 500,
  color: "#475569",
};

const inputStyle: React.CSSProperties = {
  padding: "7px 9px",
  borderRadius: "6px",
  border: "1px solid #cbd5e1",
  fontSize: "13px",
  color: "#0f172a",
  backgroundColor: "#ffffff",
};

const btnSecondaryStyle: React.CSSProperties = {
  padding: "6px 10px",
  borderRadius: "6px",
  border: "1px solid #cbd5e1",
  backgroundColor: "#ffffff",
  color: "#0f172a",
  fontSize: "12px",
  cursor: "pointer",
};

const cardStyle: React.CSSProperties = {
  backgroundColor: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: "8px",
  overflow: "hidden",
};

const cardHeaderStyle: React.CSSProperties = {
  padding: "12px 16px",
  borderBottom: "1px solid #e2e8f0",
  backgroundColor: "#f8fafc",
};

const cardTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: "14px",
  fontWeight: 600,
  color: "#0f172a",
};

const tableStyle: React.CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: "13px",
};

const thStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "8px 14px",
  fontSize: "11px",
  textTransform: "uppercase",
  letterSpacing: "0.03em",
  color: "#64748b",
  borderBottom: "1px solid #e2e8f0",
  backgroundColor: "#ffffff",
};

const tdStyle: React.CSSProperties = {
  padding: "10px 14px",
  borderBottom: "1px solid #f1f5f9",
  color: "#0f172a",
  verticalAlign: "top",
};

const pillStyle: React.CSSProperties = {
  display: "inline-block",
  padding: "2px 8px",
  borderRadius: "9999px",
  fontSize: "11px",
  fontWeight: 600,
};

export default NoticeDataOverview;
