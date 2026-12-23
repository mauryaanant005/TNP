import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Skeleton } from "@mui/material";
import { api } from "@/lib/api";
import { AuditEntry, OverviewResponse, PaginatedResponse, SyncLogEntry } from "./types";

const STATUS_BADGE: Record<string, { bg: string; color: string }> = {
  SUCCESS: { bg: "#dcfce7", color: "#166534" },
  FAILED: { bg: "#fee2e2", color: "#991b1b" },
  SKIPPED: { bg: "#f1f5f9", color: "#475569" },
};

const NoticeSyncAuditPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"sync" | "audit">("sync");
  const [syncPage, setSyncPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [syncCategory, setSyncCategory] = useState("all");
  const [syncStatus, setSyncStatus] = useState("ALL");
  const [auditAction, setAuditAction] = useState("ALL");
  const [resyncMessage, setResyncMessage] = useState<string | null>(null);

  const { data: overviewData } = useQuery<OverviewResponse>({
    queryKey: ["notice-data", "overview", "caps"],
    queryFn: async () => {
      const res = await api.get("/api/notice-data/overview/");
      return res.data;
    },
    staleTime: 60_000,
  });

  const canResync = Boolean(overviewData?.can_trigger_resync);

  const syncQuery = useQuery<PaginatedResponse<SyncLogEntry>>({
    queryKey: ["notice-data", "sync-logs", syncPage, syncCategory, syncStatus],
    enabled: tab === "sync",
    queryFn: async () => {
      const res = await api.get("/api/notice-data/sync-logs/", {
        params: {
          page: syncPage,
          page_size: 25,
          category: syncCategory,
          status: syncStatus,
        },
      });
      return res.data;
    },
  });

  const auditQuery = useQuery<PaginatedResponse<AuditEntry & { notice?: number; notice_subject?: string }>>({
    queryKey: ["notice-data", "audit-history", auditPage, auditAction],
    enabled: tab === "audit",
    queryFn: async () => {
      const res = await api.get("/api/notice-data/audit-history/", {
        params: {
          page: auditPage,
          page_size: 25,
          action: auditAction,
        },
      });
      return res.data;
    },
  });

  const resyncMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post("/api/notice-data/resync/", {});
      return res.data as { message: string; stats?: Record<string, number> };
    },
    onSuccess: (payload) => {
      const s = payload.stats;
      const summary = s
        ? `Resynced ${(s.success ?? 0) + (s.failed ?? 0) + (s.skipped ?? 0)} notices (${s.success ?? 0} succeeded, ${s.failed ?? 0} failed, ${s.skipped ?? 0} skipped).`
        : payload.message;
      setResyncMessage(summary);
      queryClient.invalidateQueries({ queryKey: ["notice-data"] });
    },
    onError: () => {
      setResyncMessage("Resync failed. Check server logs or permissions.");
    },
  });

  const isError = tab === "sync" ? syncQuery.isError : auditQuery.isError;
  const errStatus = ((tab === "sync" ? syncQuery.error : auditQuery.error) as { response?: { status?: number } })?.response?.status;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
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
            Synchronization &amp; Audit History
          </h2>
          <p style={{ margin: "2px 0 0", fontSize: "13px", color: "#64748b" }}>
            Monitor notice-to-register sync outcomes and review historical notice modifications.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            type="button"
            onClick={() => (tab === "sync" ? syncQuery.refetch() : auditQuery.refetch())}
            style={secondaryBtnStyle}
          >
            <RefreshCw size={13} /> Refresh
          </button>
          {canResync && (
            <button
              type="button"
              onClick={() => {
                setResyncMessage(null);
                resyncMutation.mutate();
              }}
              disabled={resyncMutation.isPending}
              style={{
                ...secondaryBtnStyle,
                backgroundColor: "#153f74",
                borderColor: "#153f74",
                color: "#ffffff",
                opacity: resyncMutation.isPending ? 0.7 : 1,
              }}
            >
              <RefreshCw size={13} /> {resyncMutation.isPending ? "Resyncing..." : "Resync All Published"}
            </button>
          )}
        </div>
      </div>

      {resyncMessage && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "6px",
            backgroundColor: "#eef4fb",
            border: "1px solid #d6e4f5",
            color: "#153f74",
            fontSize: "13px",
          }}
        >
          {resyncMessage}
        </div>
      )}

      {/* Tabs + filters */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "8px",
          padding: "10px 14px",
        }}
      >
        <div style={{ display: "flex", gap: "6px" }}>
          <button
            type="button"
            onClick={() => setTab("sync")}
            style={tabBtnStyle(tab === "sync")}
          >
            Sync Logs
          </button>
          <button
            type="button"
            onClick={() => setTab("audit")}
            style={tabBtnStyle(tab === "audit")}
          >
            Audit Trail
          </button>
        </div>

        {tab === "sync" ? (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <select
              value={syncCategory}
              onChange={(e) => {
                setSyncCategory(e.target.value);
                setSyncPage(1);
              }}
              style={inputStyle}
            >
              <option value="all">All Categories</option>
              <option value="placement">Placement</option>
              <option value="internship">Internship</option>
              <option value="training">Training</option>
              <option value="infrastructure">Infrastructure</option>
              <option value="duty_chart">Duty Chart</option>
            </select>
            <select
              value={syncStatus}
              onChange={(e) => {
                setSyncStatus(e.target.value);
                setSyncPage(1);
              }}
              style={inputStyle}
            >
              <option value="ALL">All Statuses</option>
              <option value="SUCCESS">Success</option>
              <option value="FAILED">Failed</option>
              <option value="SKIPPED">Skipped</option>
            </select>
          </div>
        ) : (
          <select
            value={auditAction}
            onChange={(e) => {
              setAuditAction(e.target.value);
              setAuditPage(1);
            }}
            style={inputStyle}
          >
            <option value="ALL">All Actions</option>
            <option value="CREATED">Created</option>
            <option value="UPDATED">Updated</option>
            <option value="PUBLISHED">Published</option>
            <option value="SYNCED">Synced</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="CLOSED">Closed</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        )}
      </div>

      {/* Table */}
      <section
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "8px",
          overflow: "hidden",
        }}
      >
        {isError ? (
          <div style={{ padding: "40px 20px", textAlign: "center", color: "#991b1b" }}>
            <AlertCircle size={22} style={{ marginBottom: "8px" }} />
            <p style={{ margin: 0, fontSize: "14px", fontWeight: 500 }}>
              {errStatus === 403
                ? "You do not have permission to view sync and audit logs."
                : "Could not load logs. Please try again."}
            </p>
          </div>
        ) : tab === "sync" ? (
          <>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead>
                  <tr>
                    {["Timestamp", "Notice", "Category", "Event", "Status", "Changes", "Triggered By", "Details"].map((h) => (
                      <th key={h} style={thStyle}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {syncQuery.isLoading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i}>
                        {Array.from({ length: 8 }).map((__, j) => (
                          <td key={j} style={tdStyle}><Skeleton variant="text" height={18} /></td>
                        ))}
                      </tr>
                    ))
                  ) : (syncQuery.data?.results || []).length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ ...tdStyle, textAlign: "center", padding: "36px", color: "#64748b" }}>
                        No synchronization logs match your filters.
                      </td>
                    </tr>
                  ) : (
                    (syncQuery.data?.results || []).map((log) => {
                      const badge = STATUS_BADGE[log.status] || STATUS_BADGE.SKIPPED;
                      return (
                        <tr key={log.id}>
                          <td style={{ ...tdStyle, whiteSpace: "nowrap", fontSize: "12px", color: "#475569" }}>
                            {new Date(log.created_at).toLocaleString()}
                          </td>
                          <td style={tdStyle}>
                            <div style={{ fontWeight: 500 }}>{log.notice_subject || `Notice #${log.notice}`}</div>
                            <div style={{ fontSize: "11px", color: "#64748b", fontFamily: "monospace" }}>
                              {log.notice_sr_no || `#${log.notice}`}
                            </div>
                          </td>
                          <td style={tdStyle}>{log.category}</td>
                          <td style={{ ...tdStyle, fontSize: "12px" }}>{log.event_type}</td>
                          <td style={tdStyle}>
                            <span style={{ padding: "2px 7px", borderRadius: "4px", fontSize: "11px", fontWeight: 600, backgroundColor: badge.bg, color: badge.color }}>
                              {log.status}
                            </span>
                          </td>
                          <td style={{ ...tdStyle, fontSize: "12px", whiteSpace: "nowrap" }}>
                            +{log.records_created} / ~{log.records_updated} / -{log.records_deactivated}
                          </td>
                          <td style={{ ...tdStyle, fontSize: "12px" }}>{log.triggered_by_name || log.triggered_by_email || "System"}</td>
                          <td style={{ ...tdStyle, fontSize: "12px", color: log.error_message ? "#991b1b" : "#64748b" }}>
                            {log.error_message || "—"}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={syncPage}
              totalPages={syncQuery.data?.total_pages ?? 1}
              count={syncQuery.data?.count ?? 0}
              onChange={setSyncPage}
            />
          </>
        ) : (
          <>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <thead>
                  <tr>
                    {["Timestamp", "Action", "Notice", "Version", "Performed By"].map((h) => (
                      <th key={h} style={thStyle}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {auditQuery.isLoading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i}>
                        {Array.from({ length: 5 }).map((__, j) => (
                          <td key={j} style={tdStyle}><Skeleton variant="text" height={18} /></td>
                        ))}
                      </tr>
                    ))
                  ) : (auditQuery.data?.results || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ ...tdStyle, textAlign: "center", padding: "36px", color: "#64748b" }}>
                        No audit events match your filters.
                      </td>
                    </tr>
                  ) : (
                    (auditQuery.data?.results || []).map((a) => (
                      <tr key={a.id}>
                        <td style={{ ...tdStyle, whiteSpace: "nowrap", fontSize: "12px", color: "#475569" }}>
                          {new Date(a.timestamp).toLocaleString()}
                        </td>
                        <td style={{ ...tdStyle, fontWeight: 600 }}>{a.action}</td>
                        <td style={tdStyle}>{a.notice_subject || (a.notice ? `Notice #${a.notice}` : "—")}</td>
                        <td style={tdStyle}>{a.version_number ? `v${a.version_number}` : "—"}</td>
                        <td style={tdStyle}>{a.performed_by_name || a.performed_by_email || "System"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={auditPage}
              totalPages={auditQuery.data?.total_pages ?? 1}
              count={auditQuery.data?.count ?? 0}
              onChange={setAuditPage}
            />
          </>
        )}
      </section>
    </div>
  );
};

const PaginationBar: React.FC<{
  page: number;
  totalPages: number;
  count: number;
  onChange: (next: number) => void;
}> = ({ page, totalPages, count, onChange }) => (
  <div
    style={{
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      padding: "10px 14px",
      borderTop: "1px solid #e2e8f0",
      backgroundColor: "#f8fafc",
      fontSize: "12px",
      color: "#475569",
    }}
  >
    <span>
      Page {page} of {Math.max(totalPages, 1)} ({count} total)
    </span>
    <div style={{ display: "flex", gap: "6px" }}>
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onChange(Math.max(page - 1, 1))}
        style={{ ...secondaryBtnStyle, opacity: page <= 1 ? 0.5 : 1 }}
      >
        <ChevronLeft size={13} /> Prev
      </button>
      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
        style={{ ...secondaryBtnStyle, opacity: page >= totalPages ? 0.5 : 1 }}
      >
        Next <ChevronRight size={13} />
      </button>
    </div>
  </div>
);

const thStyle: React.CSSProperties = {
  backgroundColor: "#f8fafc",
  borderBottom: "1px solid #cbd5e1",
  textAlign: "left",
  padding: "10px 12px",
  fontSize: "11px",
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: "0.03em",
  color: "#334155",
  whiteSpace: "nowrap",
};

const tdStyle: React.CSSProperties = {
  padding: "10px 12px",
  borderBottom: "1px solid #f1f5f9",
  color: "#1e293b",
  verticalAlign: "top",
};

const inputStyle: React.CSSProperties = {
  padding: "5px 8px",
  borderRadius: "6px",
  border: "1px solid #cbd5e1",
  fontSize: "12px",
  color: "#0f172a",
  backgroundColor: "#ffffff",
};

const secondaryBtnStyle: React.CSSProperties = {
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

const tabBtnStyle = (active: boolean): React.CSSProperties => ({
  padding: "6px 12px",
  borderRadius: "6px",
  border: active ? "1px solid #153f74" : "1px solid #cbd5e1",
  backgroundColor: active ? "#153f74" : "#ffffff",
  color: active ? "#ffffff" : "#334155",
  fontSize: "12px",
  fontWeight: 600,
  cursor: "pointer",
});

export default NoticeSyncAuditPage;
