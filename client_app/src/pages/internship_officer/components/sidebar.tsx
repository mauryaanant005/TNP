import { NavLink } from "react-router"; // Import Link for routing
import "../../placement_officer/components/sidebar.css";
import { Building2, Database, NotebookPen, Send, Verified, FileText } from "lucide-react";
import { logout } from "@/utils";
import Logo from "@/assets/img/logo.png";
import Stats from "@/assets/img/Placement_statics.png";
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
        <NavLink to="/internship_officer" end className="menu-item">
          <img src={Stats} alt="Placement Statistics" className="menu-icon" />
          <p>Internship Statistics</p>
        </NavLink>
        <NavLink to="/internship_officer/notice" className="menu-item gap-3">
          <NotebookPen />
          <p>Notice Creation</p>
        </NavLink>
        <NavLink to="/internship_officer/company_register" className="menu-item gap-3">
          <Building2 />
          <p>Company Registration Form</p>
        </NavLink>
        <NavLink to="/internship_officer/verify" className="menu-item gap-3">
          <Verified />
          <p>Verify</p>
        </NavLink>
        <NavLink to="/notifications" className="menu-item gap-3">
          <Send />
          <p>Notification</p>
        </NavLink>
        <NavLink to="/internship_officer/internship-reports" className="menu-item gap-3">
          <FileText />
          <p>Internship Reports</p>
        </NavLink>
        <NavLink to="/notice-data" className="menu-item gap-3">
          <Database />
          <p>Notice Data</p>
        </NavLink>
      </ul>
      <div className="bottom-menu">
        <NavLink
          to="/internship_officer/profile"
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
