import {
  Users,
  BarChart3,
  Calendar,
  ClipboardCheck,
  Upload,
  AlertCircle,
  Bell,
  Database,
} from "lucide-react";
import RoleSidebar, { SidebarNavItem } from "@/components/RoleSidebar";

export const PROGRAM_COORDINATOR_SIDEBAR_ITEMS: readonly SidebarNavItem[] = [
  {
    label: "Session Attendance",
    to: "/program_coordinator",
    end: true,
    icon: ClipboardCheck,
  },
  {
    label: "Student Data",
    to: "/program_coordinator/student-data",
    icon: Users,
  },
  {
    label: "Attendance & Marks",
    to: "/program_coordinator/attendance-and-marks",
    icon: BarChart3,
  },
  {
    label: "Session Creation",
    to: "/program_coordinator/session-creation",
    icon: Calendar,
  },
  {
    label: "Training Performance",
    to: "/program_coordinator/performance-upload",
    icon: Upload,
  },
  {
    label: "Grievance",
    to: "/program_coordinator/update-attendance",
    icon: AlertCircle,
  },
  { label: "Notifications", to: "/notifications", icon: Bell },
  { label: "Notice Data", to: "/notice-data", icon: Database },
];

interface SidebarProps {
  isCollapsed?: boolean;
  onToggle?: () => void;
}

const Sidebar = ({ isCollapsed = false, onToggle }: SidebarProps) => {
  return (
    <RoleSidebar
      items={PROGRAM_COORDINATOR_SIDEBAR_ITEMS}
      profilePath="/program_coordinator/profile"
      isCollapsed={isCollapsed}
      onToggle={onToggle}
    />
  );
};

export default Sidebar;
