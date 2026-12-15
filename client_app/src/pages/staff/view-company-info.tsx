import { useEffect, useState } from "react";
import { Box, Button, Chip, Container, Paper, Typography } from "@mui/material";
import { ArrowLeft } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { api } from "@/lib/api";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InterestedStudentsTab } from "./components/placement/InterestedStudentTab";
import NotInterestedStudentsTab from "./components/placement/NotInterestedStudentsTab";
import EligibleStudentsTab from "./components/placement/EligibleStudentsTab";

interface CompanySummary {
  name?: string;
  batch?: string;
}

export default function ViewCompanyForm() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const companyId = searchParams.get("id") || "";
  const [companyInfo, setCompanyInfo] = useState<CompanySummary>({});

  useEffect(() => {
    if (!companyId) return;
    let cancelled = false;
    api
      .get(`/api/staff/placement/company/${companyId}/`)
      .then((res) => {
        if (!cancelled && res.data) {
          setCompanyInfo({
            name: res.data.name,
            batch: res.data.batch,
          });
        }
      })
      .catch(() => {
        // Non-blocking fallback to generic title
      });
    return () => {
      cancelled = true;
    };
  }, [companyId]);

  return (
    <Container
      maxWidth="xl"
      sx={{
        py: 3,
        px: { xs: 1.5, sm: 2.5, md: 3 },
        width: "100%",
        maxWidth: "100%",
        boxSizing: "border-box",
      }}
    >
      <Paper
        elevation={0}
        sx={{
          p: { xs: 2, sm: 2.5 },
          mb: 3,
          borderRadius: 2,
          border: "1px solid #e4e4e7",
          bgcolor: "#ffffff",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1.5,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
          <Button
            variant="outlined"
            size="small"
            startIcon={<ArrowLeft size={15} />}
            onClick={() => navigate("/staff/placement_companies")}
            sx={{
              borderColor: "#cbd5e1",
              color: "#0f172a",
              bgcolor: "#ffffff",
              "&:hover": { bgcolor: "#f8fafc", borderColor: "#94a3b8" },
              textTransform: "none",
              borderRadius: 1.5,
              fontWeight: 600,
              boxShadow: "none",
            }}
          >
            Back
          </Button>
          <Typography variant="h6" sx={{ fontWeight: 700, color: "#18181b" }}>
            Company Applicants
            {companyInfo.name ? ` — ${companyInfo.name}` : ""}
          </Typography>
        </Box>

        {companyInfo.batch && (
          <Chip
            label={`Batch ${companyInfo.batch}`}
            size="small"
            sx={{
              bgcolor: "#f4f4f5",
              color: "#18181b",
              fontWeight: 600,
              border: "1px solid #e4e4e7",
            }}
          />
        )}
      </Paper>

      <Paper
        elevation={0}
        sx={{
          p: { xs: 2, sm: 3 },
          borderRadius: 2,
          border: "1px solid #e4e4e7",
          bgcolor: "#ffffff",
        }}
      >
        <Tabs defaultValue="interested">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="interested">Interested</TabsTrigger>
            <TabsTrigger value="not-interested">Not Interested</TabsTrigger>
            <TabsTrigger value="eligible">Eligible (Not Applied)</TabsTrigger>
          </TabsList>

          <TabsContent value="interested">
            <InterestedStudentsTab companyId={companyId} />
          </TabsContent>

          <TabsContent value="not-interested">
            <NotInterestedStudentsTab companyId={companyId} />
          </TabsContent>

          <TabsContent value="eligible">
            <EligibleStudentsTab companyId={companyId} />
          </TabsContent>
        </Tabs>
      </Paper>
    </Container>
  );
}
