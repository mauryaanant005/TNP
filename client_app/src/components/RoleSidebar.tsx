import React from "react";
import { NavLink } from "react-router";
import { ChevronRight, ChevronLeft, LucideIcon } from "lucide-react";
import "@/pages/placement_officer/components/sidebar.css";
import { logout } from "@/utils";
import { SERVER_URL } from "@/constant";
import Logo from "@/assets/img/logo.png";
import ProfileIcon from "@/assets/img/user_profile_new.png";
import LogoutIcon from "@/assets/img/logout_new.png";

export interface SidebarNavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  end?: boolean;
}

export interface RoleSidebarProps {
  items: readonly SidebarNavItem[];
  profilePath?: string;
  isCollapsed?: boolean;
  onToggle?: () => void;
}

const RoleSidebar: React.FC<RoleSidebarProps> = ({
  items,
  profilePath,
  isCollapsed = false,
  onToggle,
}) => {
  const resolvedProfilePath =
    profilePath ||
    (() => {
      const firstSeg = items[0]?.to?.split("/").filter(Boolean)[0];
      return firstSeg ? `/${firstSeg}/profile` : "/profile";
    })();
  const handleLogout = async () => {
    await logout();
    window.location.href = `${SERVER_URL}/auth/login/`;
  };

  const sidebarStyle: React.CSSProperties = {
    width: isCollapsed ? "76px" : "20%",
    minWidth: isCollapsed ? "76px" : undefined,
    padding: isCollapsed ? "16px 8px" : "20px",
    transition: "all 0.25s ease",
    overflow: "hidden",
    position: "fixed",
    top: 0,
    left: 0,
    height: "90vh",
    zIndex: 100,
    boxSizing: "border-box",
  };

  return (
    <aside className="sidebar" style={sidebarStyle}>
      {/* Toggle button */}
      <button
        onClick={onToggle}
        aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        style={{
          position: "absolute",
          top: "10px",
          right: isCollapsed ? "8px" : "12px",
          background: "transparent",
          border: "none",
          cursor: "pointer",
          color: "#153f74",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "4px",
          borderRadius: "6px",
          zIndex: 10,
        }}
      >
        {isCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
      </button>

      <div
        className="logo-container"
        style={{ paddingTop: isCollapsed ? "20px" : "8px" }}
      >
        <img
          src={Logo}
          alt="TCET Logo"
          className="logo"
          style={{
            height: isCollapsed ? "44px" : "80px",
            width: isCollapsed ? "44px" : "auto",
            objectFit: "contain",
            marginBottom: isCollapsed ? "8px" : "10px",
            transition: "all 0.25s ease",
          }}
        />
        {!isCollapsed && <h1 className="title">TCET - TNP</h1>}
      </div>

      <ul className="menu">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className="menu-item gap-3"
              title={item.label}
              style={{
                justifyContent: isCollapsed ? "center" : "flex-start",
                padding: isCollapsed ? "10px 0" : undefined,
              }}
            >
              <Icon size={22} strokeWidth={1.8} />
              {!isCollapsed && <p>{item.label}</p>}
            </NavLink>
          );
        })}
      </ul>

      <div
        className="bottom-menu"
        style={{
          display: "flex",
          flexDirection: isCollapsed ? "column" : "row",
          alignItems: "center",
          justifyContent: isCollapsed ? "center" : "space-between",
          gap: isCollapsed ? "8px" : "0",
          width: "100%",
        }}
      >
        <NavLink
          to={resolvedProfilePath}
          className="sidebar-action-button profile-icon bg-transparent hover:bg-transparent"
          title="Profile"
          aria-label="Profile"
          style={{
            width: isCollapsed ? "42px" : "60px",
            height: isCollapsed ? "42px" : "60px",
          }}
        >
          <img
            src={ProfileIcon}
            alt="Profile"
            className="sidebar-action-icon"
            style={{
              width: isCollapsed ? "34px" : "52px",
              height: isCollapsed ? "34px" : "52px",
            }}
          />
        </NavLink>
        <button
          className="sidebar-action-button logout-icon bg-transparent hover:bg-transparent"
          onClick={handleLogout}
          title="Logout"
          aria-label="Logout"
          style={{
            width: isCollapsed ? "42px" : "60px",
            height: isCollapsed ? "42px" : "60px",
          }}
        >
          <img
            src={LogoutIcon}
            alt="Logout"
            className="sidebar-action-icon"
            style={{
              width: isCollapsed ? "34px" : "52px",
              height: isCollapsed ? "34px" : "52px",
            }}
          />
        </button>
      </div>
    </aside>
  );
};

export default RoleSidebar;
