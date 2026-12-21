import { useEffect, useState } from "react";
import { Typography } from "@mui/material";
import Sidebar from "./components/sidebar";
import "../placement_officer/placement.css";
import { useAtomValue } from "jotai";
import { authAtom } from "@/authAtom";
import { Outlet, useNavigate } from "react-router";
import { roleIsAllowed, ROLE_GROUPS } from "@/lib/roles";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from "chart.js";

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend
);

const ProgramCoordinatorLayout = () => {
  const authUser = useAtomValue(authAtom);
  const navigate = useNavigate();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (!authUser || !roleIsAllowed(authUser.role, ROLE_GROUPS.TRAINING_ALL)) {
      navigate("/");
    }
  }, [authUser, navigate]);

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
            margin: "16px 12px 16px 0",
            transition: "all 0.25s ease",
          }}
        >
          <Typography variant="h3" gutterBottom>
            <u>Program Coordinator</u>
          </Typography>
          <div
            className="staff-content-surface"
            style={{
              backgroundColor: "#ffffff",
              color: "#18181b",
              border: "1px solid #e4e4e7",
              borderRadius: "16px",
              padding: "20px 24px",
              marginTop: "8px",
              minHeight: "420px",
              boxShadow: "0 1px 3px rgba(0, 0, 0, 0.06)",
            }}
          >
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};

export default ProgramCoordinatorLayout;