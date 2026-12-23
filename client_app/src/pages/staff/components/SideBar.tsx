import {
  NotebookPen,
  Building2,
  BriefcaseBusiness,
  BadgeCheck,
  Users,
  Tag,
  Bell,
  FileChartColumn,
  Database,
} from "lucide-react";
import RoleSidebar, { SidebarNavItem } from "@/components/RoleSidebar";

export const STAFF_SIDEBAR_ITEMS: readonly SidebarNavItem[] = [
  { label: "Notice Creation", to: "/staff", end: true, icon: NotebookPen },
  { label: "Notice Data", to: "/notice-data", icon: Database },
  { label: "Placement Companies", to: "/staff/placement_companies", icon: Building2 },
  { label: "InternShip Company Form", to: "/staff/internship/register", icon: BriefcaseBusiness },
  { label: "Verify Internship", to: "/staff/internship/verify", icon: BadgeCheck },
  { label: "Student Management", to: "/staff/student-management", icon: Users },
  { label: "Student Category", to: "/staff/batch-categorize", icon: Tag },
  { label: "Notification", to: "/notifications", icon: Bell },
  { label: "Report", to: "/staff/reports", icon: FileChartColumn },
];

interface SidebarProps {
  isCollapsed?: boolean;
  onToggle?: () => void;
}

const Sidebar = ({ isCollapsed = false, onToggle }: SidebarProps) => {
  return (
    <RoleSidebar
      items={STAFF_SIDEBAR_ITEMS}
      isCollapsed={isCollapsed}
      onToggle={onToggle}
    />
  );
};

export default Sidebar;
