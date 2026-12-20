import { Box, Typography, Button } from "@mui/material";
import Sidebar from "./components/sidebar";
import { useAtomValue } from "jotai";
import { authAtom } from "@/authAtom";
import { Outlet, useNavigate } from "react-router";
import { useEffect } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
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

  useEffect(() => {
    if (!authUser || authUser.role !== "faculty" || !authUser.program) {
      navigate("/");
    }
  }, [authUser, navigate]);

  return (
    <div>
      <Box
        sx={{
          display: "flex",
          minHeight: "100vh",
          backgroundColor: "#f8fafc",
        }}
      >
        <Sidebar />
        <Box
          component="main"
          sx={{
            flexGrow: 1,
            padding: { xs: "1rem", sm: "1.25rem", md: "1.5rem 2rem" },
            marginLeft: { xs: 0, md: "330px" },
            transition: "margin-left 0.3s ease-in-out",
            width: "100%",
            maxWidth: "100%",
            overflowX: "hidden",
            boxSizing: "border-box",
          }}
        >
          {/* Clean Header Bar */}
          <Box
            sx={{
              backgroundColor: "#ffffff",
              border: "1px solid #e4e4e7",
              borderRadius: "10px",
              padding: { xs: "1rem 1.25rem", md: "1.125rem 1.5rem" },
              marginBottom: "1.25rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 1.5,
            }}
          >
            <Box>
              <Typography
                variant="h6"
                sx={{
                  fontWeight: 700,
                  color: "#18181b",
                  fontFamily: "'Inter', 'Roboto', sans-serif",
                  lineHeight: 1.25,
                }}
              >
                Program Coordinator
              </Typography>
              {authUser?.program && (
                <Typography
                  variant="body2"
                  sx={{ color: "#64748b", fontSize: "0.825rem", mt: 0.25 }}
                >
                  {authUser.program.replace(/_/g, " ")}
                </Typography>
              )}
            </Box>

            <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
              {!authUser?.department && (
                <Button
                  variant="outlined"
                  size="small"
                  onClick={() => navigate("/faculty_coordinator")}
                  sx={{
                    color: "#18181b",
                    borderColor: "#cbd5e1",
                    backgroundColor: "#ffffff",
                    borderRadius: "6px",
                    textTransform: "none",
                    fontWeight: 600,
                    fontSize: "0.825rem",
                    boxShadow: "none",
                    "&:hover": {
                      backgroundColor: "#f8fafc",
                      borderColor: "#94a3b8",
                    },
                  }}
                  startIcon={<ArrowLeft size={15} />}
                >
                  Session Attendance
                </Button>
              )}

              {authUser?.department && (
                <Button
                  variant="outlined"
                  size="small"
                  onClick={() => navigate("/department_coordinator")}
                  sx={{
                    color: "#18181b",
                    borderColor: "#cbd5e1",
                    backgroundColor: "#ffffff",
                    borderRadius: "6px",
                    textTransform: "none",
                    fontWeight: 600,
                    fontSize: "0.825rem",
                    boxShadow: "none",
                    "&:hover": {
                      backgroundColor: "#f8fafc",
                      borderColor: "#94a3b8",
                    },
                  }}
                  endIcon={<ArrowRight size={15} />}
                >
                  Department Portal
                </Button>
              )}
            </Box>
          </Box>

          {/* Content Area */}
          <Box
            sx={{
              backgroundColor: "#ffffff",
              border: "1px solid #e4e4e7",
              borderRadius: "10px",
              padding: { xs: "1rem", sm: "1.25rem", md: "1.5rem" },
              minHeight: "420px",
            }}
          >
            <Outlet />
          </Box>
        </Box>
      </Box>
    </div>
  );
};

export default ProgramCoordinatorLayout;