import { useEffect } from "react";
import Sidebar from "./components/sidebar";
import { Typography } from "@mui/material";
import "./placement.css";
import { Outlet, useNavigate } from "react-router";
import { useAtomValue } from "jotai";
import { authAtom } from "@/authAtom";
import { roleIsAllowed, ROLE_GROUPS } from "@/lib/roles";
const PlacementLayout = () => {
  const authUser = useAtomValue(authAtom);
  const navigate = useNavigate();
  useEffect(() => {
    if (!authUser || !roleIsAllowed(authUser.role, ROLE_GROUPS.PLACEMENT_REPORTS)) {
      navigate("/");
    }
  }, [authUser, navigate]);
  return (
    <div className="ribbon">
      <div
        className="app"
        style={{
          marginLeft: "22%",
          width: "calc(100% - 22%)",
          maxWidth: "100%",
          boxSizing: "border-box",
        }}
      >
        <Sidebar />
        <main
          className="main-content1"
          style={{
            width: "100%",
            maxWidth: "100%",
            minWidth: 0,
            boxSizing: "border-box",
            margin: "16px 16px 24px 0",
          }}
        >
          <Typography variant="h3" gutterBottom sx={{ mb: 2 }}>
            <u>Placement Coordinator</u>
          </Typography>
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default PlacementLayout;
