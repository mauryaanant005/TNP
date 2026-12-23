import React from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { ArrowLeft, Wifi, WifiOff, RefreshCw } from "lucide-react";
import { authAtom } from "@/authAtom";
import { api } from "@/lib/api";
import { homePathForUser } from "@/lib/roles";
import { useNoticeDataSync } from "@/hooks/useNoticeDataSync";
import { OverviewResponse } from "./types";

const NAV_ITEMS = [
  { label: "Overview", to: "/notice-data", end: true, slug: "overview" },
  { label: "Placement Register", to: "/notice-data/placement", slug: "placement" },
  { label: "Internship Register", to: "/notice-data/internship", slug: "internship" },
  { label: "Training Register", to: "/notice-data/training", slug: "training" },
  { label: "Infrastructure Register", to: "/notice-data/infrastructure", slug: "infrastructure" },
  { label: "Duty Chart Register", to: "/notice-data/duty-chart", slug: "duty-chart" },
  { label: "Analytics", to: "/notice-data/analytics", slug: "analytics" },
  { label: "Sync & Audit", to: "/notice-data/audit", slug: "audit" },
];

export const NoticeDataSyncContext = React.createContext<{
  lastSyncedAt: string | null;
  isConnected: boolean;
}>({ lastSyncedAt: null, isConnected: false });

const NoticeDataLayout: React.FC = () => {
  const authUser = useAtomValue(authAtom);
  const navigate = useNavigate();
  const { connectionState, isConnected, lastSyncedAt, lastError } = useNoticeDataSync({
    enabled: Boolean(authUser && authUser.role !== "student"),
  });

  const { data: caps } = useQuery<OverviewResponse>({
    queryKey: ["notice-data", "overview", "caps"],
    enabled: Boolean(authUser && authUser.role !== "student"),
    queryFn: async () => {
      const res = await api.get("/api/notice-data/overview/");
      return res.data;
    },
    staleTime: 60_000,
  });

  const allowedSet = React.useMemo(() => {
    if (!caps?.allowed_categories) return null;
    return new Set(caps.allowed_categories.map((c) => c.replace(/_/g, "-")));
  }, [caps]);

  const visibleNavItems = React.useMemo(() => {
    return NAV_ITEMS.filter((item) => {
      if (item.slug === "overview" || item.slug === "analytics") return true;
      if (item.slug === "audit") return caps ? caps.can_view_sync_logs : false;
      if (!allowedSet) return true;
      return allowedSet.has(item.slug);
    });
  }, [allowedSet, caps]);

  const formattedSync = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : "—";

  return (
    <NoticeDataSyncContext.Provider value={{ lastSyncedAt, isConnected }}>
      <div
        style={{
          minHeight: "100vh",
          backgroundColor: "#f8fafc",
          color: "#0f172a",
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        }}
      >
        {/* Top institutional header */}
        <header
          style={{
            backgroundColor: "#153f74",
            color: "#ffffff",
            borderBottom: "1px solid #0f2f57",
          }}
        >
          <div
            style={{
              maxWidth: "1400px",
              margin: "0 auto",
              padding: "14px 20px",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <button
                type="button"
                onClick={() => navigate(homePathForUser(authUser))}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "6px 10px",
                  borderRadius: "6px",
                  border: "1px solid rgba(255,255,255,0.28)",
                  backgroundColor: "transparent",
                  color: "#ffffff",
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                <ArrowLeft size={14} /> Back
              </button>
              <div>
                <h1 style={{ margin: 0, fontSize: "18px", fontWeight: 600, letterSpacing: "-0.01em" }}>
                  Notice Data Management
                </h1>
                <p style={{ margin: 0, fontSize: "12px", color: "rgba(255,255,255,0.78)" }}>
                  TCET Training &amp; Placement Cell &middot; Centralized Notice Registers
                </p>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "5px 10px",
                borderRadius: "6px",
                backgroundColor: "rgba(255,255,255,0.12)",
                fontSize: "12px",
              }}
              title={lastError || `Sync status: ${connectionState}`}
            >
              {connectionState === "connected" ? (
                <Wifi size={14} color="#86efac" />
              ) : connectionState === "reconnecting" || connectionState === "connecting" ? (
                <RefreshCw size={14} color="#fde68a" />
              ) : (
                <WifiOff size={14} color="#fca5a5" />
              )}
              <span>
                {connectionState === "connected"
                  ? "Live"
                  : connectionState === "reconnecting"
                    ? "Reconnecting"
                    : connectionState === "connecting"
                      ? "Connecting"
                      : "Offline"}
              </span>
              <span style={{ opacity: 0.7 }}>&middot; Last sync {formattedSync}</span>
            </div>
          </div>
        </header>

        {/* Sub-navigation tabs */}
        <nav
          aria-label="Notice Data Management sections"
          style={{
            backgroundColor: "#ffffff",
            borderBottom: "1px solid #e2e8f0",
          }}
        >
          <div
            style={{
              maxWidth: "1400px",
              margin: "0 auto",
              padding: "0 20px",
              display: "flex",
              gap: "4px",
              overflowX: "auto",
            }}
          >
            {visibleNavItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                style={({ isActive }) => ({
                  padding: "12px 14px",
                  fontSize: "13px",
                  fontWeight: isActive ? 600 : 500,
                  color: isActive ? "#153f74" : "#475569",
                  textDecoration: "none",
                  borderBottom: isActive ? "2px solid #153f74" : "2px solid transparent",
                  whiteSpace: "nowrap",
                })}
              >
                {item.label}
              </NavLink>
            ))}
          </div>
        </nav>

        <main style={{ maxWidth: "1400px", margin: "0 auto", padding: "20px" }}>
          <Outlet />
        </main>
      </div>
    </NoticeDataSyncContext.Provider>
  );
};

export default NoticeDataLayout;
