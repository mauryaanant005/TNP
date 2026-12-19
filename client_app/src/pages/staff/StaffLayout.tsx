import { useEffect, useState } from "react";
import Sidebar from "./components/SideBar";
import { Typography } from "@mui/material";
import "../placement_officer/placement.css";
import { Outlet, useNavigate, useLocation } from "react-router";
import { useAtomValue } from "jotai";
import { authAtom } from "@/authAtom";
import { roleIsAllowed, ROLE_GROUPS } from "@/lib/roles";

const StaffLayout = () => {
  const authUser = useAtomValue(authAtom);
  const navigate = useNavigate();
  const location = useLocation();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (!authUser || !roleIsAllowed(authUser.role, ROLE_GROUPS.PLACEMENT_DRIVE)) {
      navigate("/");
    }
  }, [authUser, navigate]);

  // Auto-collapse sidebar when on the index /staff route (notice creation page)
  useEffect(() => {
    if (location.pathname === "/staff" || location.pathname === "/staff/") {
      setIsSidebarCollapsed(true);
    } else {
      setIsSidebarCollapsed(false);
    }
  }, [location.pathname]);

  const sidebarMargin = isSidebarCollapsed ? "95px" : "22%";

  return (
    <div className="ribbon">
      <div
        className="app"
        style={{
          marginLeft: sidebarMargin,
          width: isSidebarCollapsed ? "calc(100% - 95px)" : "calc(100% - 22%)",
          maxWidth: "100%",
          boxSizing: "border-box",
          transition: "margin-left 0.25s ease, width 0.25s ease",
        }}
      >
        <Sidebar
          isCollapsed={isSidebarCollapsed}
          onToggle={() => setIsSidebarCollapsed((prev) => !prev)}
        />
        <main
          className="main-content1"
          style={{
            width: "100%",
            maxWidth: "100%",
            minWidth: 0,
            boxSizing: "border-box",
            margin: isSidebarCollapsed ? "16px 12px 16px 0" : "16px 12px 16px 0",
            transition: "all 0.25s ease",
          }}
        >
          <Typography variant="h3" gutterBottom>
            <u>Staff</u>
          </Typography>
          <div className="staff-content-surface">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};

export default StaffLayout;
