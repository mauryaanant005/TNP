import { useState } from "react";
import { Outlet } from "react-router";
import {
  UserRound,
  CalendarCheck,
  ChartNoAxesColumnIncreasing,
  IdCard,
  BriefcaseBusiness,
  FileText,
  Bell,
} from "lucide-react";
import { Typography } from "@mui/material";
import "../placement_officer/placement.css";
import RoleSidebar, { SidebarNavItem } from "@/components/RoleSidebar";

export const STUDENT_SIDEBAR_ITEMS: readonly SidebarNavItem[] = [
  { label: "Personal Info", to: "/student", end: true, icon: UserRound },
  { label: "Training Attendance", to: "/student/session-attendance", icon: CalendarCheck },
  {
    label: "Training Performance",
    to: "/student/training-performance",
    icon: ChartNoAxesColumnIncreasing,
  },
  { label: "Placement Card", to: "/student/placement-card", icon: IdCard },
  { label: "Internship Summary", to: "/student/internships", icon: BriefcaseBusiness },
  { label: "Resume", to: "/student/resume", icon: FileText },
  { label: "Notifications", to: "/notifications", icon: Bell },
];

const StudentLayout = () => {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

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
        <RoleSidebar
          items={STUDENT_SIDEBAR_ITEMS}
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
            <u>Student Dashboard</u>
          </Typography>
          <div
            className="staff-content-surface"
            style={{
              backgroundColor: "#ffffff",
              color: "#18181b",
              border: "1px solid #e4e4e7",
              borderRadius: "16px",
              padding: "24px",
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

export default StudentLayout;
