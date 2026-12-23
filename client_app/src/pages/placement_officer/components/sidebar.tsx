import { NavLink } from "react-router";
import "./sidebar.css";
import {
  BarChart3,
  Bell,
  ClipboardList,
  Database,
  FileSpreadsheet,
  GitBranch,
  GraduationCap,
  Upload,
} from "lucide-react";
import { logout } from "@/utils";
import Logo from "@/assets/img/logo.png";
import ProfileIcon from "@/assets/img/user_profile_new.png";
import LogoutIcon from "@/assets/img/logout_new.png";
const Sidebar = () => {
  return (
    <aside className="sidebar">
      <div className="logo-container">
        <img src={Logo} alt="TCET Logo" className="logo" />
        <h1 className="title">TCET - TNP</h1>
      </div>
      <ul className="menu">
        <NavLink to="/placement_officer" end className="menu-item gap-3">
          <BarChart3 size={20} />
          <p>Placement Statistics</p>
        </NavLink>
        <NavLink to="/placement_officer/duty-chart" className="menu-item gap-3">
          <ClipboardList size={20} />
          <p>Duty Chart</p>
        </NavLink>
        <NavLink to="/placement_officer/placement-consolidated-report" className="menu-item gap-3">
          <FileSpreadsheet size={20} />
          <p>Consolidated Report</p>
        </NavLink>
        <NavLink to="/placement_officer/branch-wise-report" className="menu-item gap-3">
          <GitBranch size={20} />
          <p>Branch-wise Report</p>
        </NavLink>
        <NavLink to="/placement_officer/student-performance" className="menu-item gap-3">
          <GraduationCap size={20} />
          <p>Student Performance</p>
        </NavLink>
        <NavLink to="/placement_officer/upload-historical-data" className="menu-item gap-3">
          <Upload size={20} />
          <p>Import Historical Data</p>
        </NavLink>
        <NavLink to="/notifications" className="menu-item gap-3">
          <Bell size={20} />
          <p>Notification</p>
        </NavLink>
        <NavLink to="/notice-data" className="menu-item gap-3">
          <Database size={20} />
          <p>Notice Data</p>
        </NavLink>
      </ul>
      <div className="bottom-menu">
        <NavLink
          to="/placement_officer/profile"
          className="sidebar-action-button profile-icon bg-transparent hover:bg-transparent"
          title="Profile"
          aria-label="Profile"
        >
          <img src={ProfileIcon} alt="Profile" className="sidebar-action-icon" />
        </NavLink>
        <button
          className="sidebar-action-button logout-icon bg-transparent hover:bg-transparent"
          onClick={logout}
          aria-label="Logout"
        >
          <img src={LogoutIcon} alt="Logout" className="sidebar-action-icon" />
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
