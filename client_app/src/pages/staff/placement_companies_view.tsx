/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  Grid,
  InputAdornment,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  TextField,
  Typography,
} from "@mui/material";
import {
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { useNavigate } from "react-router";
import toast from "react-hot-toast";
import { api, toList } from "@/lib/api";

interface PlacementOfferSummary {
  id?: string | number;
  role?: string;
  salary?: string;
  skills?: string;
}

interface PlacementCompanyItem {
  id: string;
  name: string;
  batch: string;
  min_tenth_marks?: number | string;
  min_higher_secondary_marks?: number | string;
  min_cgpa?: number | string;
  accepted_kt?: boolean;
  domain?: string;
  departments?: string;
  selected_departments?: string[];
  is_aedp_or_pli?: boolean;
  is_aedp_or_ojt?: boolean;
  job_offers?: PlacementOfferSummary[];
}

const DEFAULT_BATCHES = ["2026", "2027", "2028", "2029", "2030"];

const primaryNeutralButtonSx = {
  borderColor: "#cbd5e1",
  color: "#0f172a",
  bgcolor: "#ffffff",
  "&:hover": { bgcolor: "#f8fafc", borderColor: "#94a3b8" },
  textTransform: "none",
  borderRadius: 1.5,
  fontWeight: 600,
  boxShadow: "none",
};

const outlineNeutralButtonSx = {
  borderColor: "#e2e8f0",
  color: "#334155",
  bgcolor: "#ffffff",
  "&:hover": { bgcolor: "#f8fafc", borderColor: "#cbd5e1" },
  textTransform: "none",
  borderRadius: 1.5,
  fontWeight: 500,
};

const CompanyPage = () => {
  const navigate = useNavigate();
  const [selectedBatch, setSelectedBatch] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [companies, setCompanies] = useState<PlacementCompanyItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [deleteTarget, setDeleteTarget] =
    useState<PlacementCompanyItem | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const fetchCompanies = async (batchValue: string) => {
    setLoading(true);
    setErrorMsg("");
    try {
      const collected: PlacementCompanyItem[] = [];
      let nextUrl: string | null =
        batchValue === "all"
          ? "/api/staff/placement/company/?batch=all"
          : `/api/staff/placement/company/?batch=${encodeURIComponent(batchValue)}`;

      let guard = 0;
      while (nextUrl && guard < 10) {
        const res: {
          data?: { next?: string | null; results?: PlacementCompanyItem[] } | PlacementCompanyItem[];
        } = await api.get(nextUrl);
        const pageItems = toList<PlacementCompanyItem>(res.data);
        collected.push(...pageItems);
        const nextRaw: unknown =
          res.data && !Array.isArray(res.data) ? res.data.next : null;
        if (typeof nextRaw === "string" && nextRaw.length > 0) {
          try {
            const parsed: URL = new URL(nextRaw, window.location.origin);
            nextUrl = `${parsed.pathname}${parsed.search}`;
          } catch {
            nextUrl = nextRaw;
          }
        } else {
          nextUrl = null;
        }
        guard += 1;
      }

      setCompanies(collected);
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        "Failed to load placement companies.";
      setErrorMsg(msg);
      toast.error(msg);
      setCompanies([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCompanies(selectedBatch);
  }, [selectedBatch]);

  const availableBatches = useMemo(() => {
    const set = new Set<string>(DEFAULT_BATCHES);
    companies.forEach((c) => {
      if (c.batch) set.add(String(c.batch));
    });
    return Array.from(set).sort();
  }, [companies]);

  const filteredCompanies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return companies;
    return companies.filter((c) => {
      const nameMatch = c.name?.toLowerCase().includes(q);
      const domainMatch = c.domain?.toLowerCase().includes(q);
      const batchMatch = String(c.batch || "")
        .toLowerCase()
        .includes(q);
      const offerMatch = (c.job_offers || []).some(
        (o) =>
          o.role?.toLowerCase().includes(q) ||
          String(o.salary || "")
            .toLowerCase()
            .includes(q)
      );
      return nameMatch || domainMatch || batchMatch || offerMatch;
    });
  }, [companies, searchQuery]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/staff/placement/company/${deleteTarget.id}/`);
      toast.success(`Deleted ${deleteTarget.name} successfully.`);
      setCompanies((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.detail ||
          "Failed to delete placement company."
      );
    } finally {
      setDeleting(false);
    }
  };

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
      {/* Header & Filter Bar */}
      <Paper
        elevation={0}
        sx={{
          p: { xs: 2, sm: 2.5 },
          mb: 3,
          borderRadius: 2,
          border: "1px solid #e4e4e7",
          bgcolor: "#ffffff",
        }}
      >
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 2,
            mb: 2,
          }}
        >
          <Typography
            variant="h5"
            sx={{ fontWeight: 700, color: "#18181b", lineHeight: 1.25 }}
          >
            Placement Company Management
          </Typography>

          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Button
              variant="outlined"
              size="small"
              startIcon={<RefreshCw size={15} />}
              onClick={() => fetchCompanies(selectedBatch)}
              disabled={loading}
              sx={{ ...outlineNeutralButtonSx, px: 1.75, py: 0.8 }}
            >
              Refresh
            </Button>
            <Button
              variant="outlined"
              startIcon={<Plus size={16} />}
              onClick={() => navigate("/staff/placement_companies/register")}
              sx={{ ...primaryNeutralButtonSx, px: 2, py: 0.85 }}
            >
              Register Company
            </Button>
          </Box>
        </Box>

        <Grid container spacing={2} alignItems="center">
          <Grid item xs={12} sm={6} md={5}>
            <TextField
              fullWidth
              size="small"
              placeholder="Search company, job role, package, or domain..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Search size={16} color="#71717a" />
                  </InputAdornment>
                ),
              }}
            />
          </Grid>
          <Grid item xs={12} sm={4} md={3}>
            <FormControl fullWidth size="small">
              <InputLabel>Passing Batch</InputLabel>
              <Select
                label="Passing Batch"
                value={selectedBatch}
                onChange={(e) => setSelectedBatch(String(e.target.value))}
              >
                <MenuItem value="all">All Batches</MenuItem>
                {availableBatches.map((batch) => (
                  <MenuItem key={batch} value={batch}>
                    Batch {batch}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid
            item
            xs={12}
            sm={2}
            md={4}
            sx={{
              display: "flex",
              justifyContent: { xs: "flex-start", md: "flex-end" },
            }}
          >
            <Typography variant="body2" sx={{ color: "#52525b", fontWeight: 600 }}>
              {filteredCompanies.length}{" "}
              {filteredCompanies.length === 1 ? "Company" : "Companies"}
            </Typography>
          </Grid>
        </Grid>
      </Paper>

      {errorMsg && (
        <Alert
          severity="error"
          onClose={() => setErrorMsg("")}
          sx={{ mb: 3, borderRadius: 2 }}
        >
          {errorMsg}
        </Alert>
      )}

      {loading ? (
        <Paper
          elevation={0}
          sx={{
            p: 6,
            textAlign: "center",
            borderRadius: 2,
            border: "1px solid #e4e4e7",
            bgcolor: "#ffffff",
          }}
        >
          <CircularProgress size={32} sx={{ color: "#18181b", mb: 1.5 }} />
          <Typography variant="body2" color="text.secondary">
            Loading placement companies...
          </Typography>
        </Paper>
      ) : filteredCompanies.length === 0 ? (
        <Paper
          elevation={0}
          sx={{
            p: 5,
            textAlign: "center",
            borderRadius: 2,
            border: "1px dashed #d4d4d8",
            bgcolor: "#fafafa",
          }}
        >
          <Typography
            variant="h6"
            sx={{ fontWeight: 600, color: "#18181b", mb: 1.5 }}
          >
            No placement companies found
          </Typography>
          <Button
            variant="outlined"
            startIcon={<Plus size={16} />}
            onClick={() => navigate("/staff/placement_companies/register")}
            sx={{ ...primaryNeutralButtonSx, px: 2 }}
          >
            Register Company
          </Button>
        </Paper>
      ) : (
        <Grid container spacing={2.5}>
          {filteredCompanies.map((company) => {
            const offers = company.job_offers || [];
            const deptsLabel =
              company.departments === "all" || !company.departments
                ? "All Departments"
                : Array.isArray(company.selected_departments) &&
                  company.selected_departments.length > 0
                ? company.selected_departments.join(", ")
                : "Selected Departments";

            return (
              <Grid item xs={12} md={6} lg={4} key={company.id}>
                <Paper
                  elevation={0}
                  sx={{
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    p: 2.5,
                    borderRadius: 2,
                    border: "1px solid #e4e4e7",
                    bgcolor: "#ffffff",
                    transition: "border-color 0.2s",
                    "&:hover": {
                      borderColor: "#a1a1aa",
                    },
                  }}
                >
                  <Box>
                    <Box
                      sx={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        gap: 1,
                        mb: 1.5,
                      }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Typography
                          variant="h6"
                          sx={{
                            fontWeight: 700,
                            color: "#18181b",
                            fontSize: "17px",
                            lineHeight: 1.3,
                            wordBreak: "break-word",
                          }}
                        >
                          {company.name}
                        </Typography>
                        <Typography
                          variant="caption"
                          sx={{ color: "#71717a", display: "block", mt: 0.25 }}
                        >
                          {deptsLabel}
                        </Typography>
                      </Box>

                      <Box
                        sx={{
                          display: "flex",
                          gap: 0.5,
                          flexWrap: "wrap",
                          justifyContent: "flex-end",
                          flexShrink: 0,
                        }}
                      >
                        <Chip
                          label={`Batch ${company.batch || "N/A"}`}
                          size="small"
                          sx={{
                            bgcolor: "#f4f4f5",
                            color: "#18181b",
                            fontWeight: 600,
                            fontSize: "11px",
                            border: "1px solid #e4e4e7",
                          }}
                        />
                        {company.domain && (
                          <Chip
                            label={company.domain.toUpperCase()}
                            size="small"
                            sx={{
                              bgcolor: "#fafafa",
                              color: "#52525b",
                              fontWeight: 600,
                              fontSize: "11px",
                              border: "1px solid #e4e4e7",
                            }}
                          />
                        )}
                      </Box>
                    </Box>

                    <Box
                      sx={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 1.5,
                        p: 1.25,
                        mb: 1.75,
                        borderRadius: 1.5,
                        bgcolor: "#fafafa",
                        border: "1px solid #f4f4f5",
                      }}
                    >
                      <Typography variant="caption" sx={{ color: "#3f3f46" }}>
                        <strong>10th:</strong>{" "}
                        {company.min_tenth_marks ?? "—"}%
                      </Typography>
                      <Typography variant="caption" sx={{ color: "#3f3f46" }}>
                        <strong>12th:</strong>{" "}
                        {company.min_higher_secondary_marks ?? "—"}%
                      </Typography>
                      <Typography variant="caption" sx={{ color: "#3f3f46" }}>
                        <strong>CGPA:</strong> {company.min_cgpa ?? "—"}
                      </Typography>
                      <Typography variant="caption" sx={{ color: "#3f3f46" }}>
                        <strong>KT:</strong>{" "}
                        {company.accepted_kt ? "Allowed" : "No"}
                      </Typography>
                      {(company.is_aedp_or_pli || company.is_aedp_or_ojt) && (
                        <Typography variant="caption" sx={{ color: "#18181b", fontWeight: 700 }}>
                          {company.is_aedp_or_pli ? "PLI" : "OJT"}
                        </Typography>
                      )}
                    </Box>

                    <Box sx={{ mb: 2 }}>
                      <Typography
                        variant="caption"
                        sx={{
                          fontWeight: 700,
                          color: "#3f3f46",
                          display: "block",
                          mb: 0.75,
                        }}
                      >
                        Roles &amp; Packages
                      </Typography>
                      {offers.length === 0 ? (
                        <Typography variant="caption" color="text.secondary">
                          No job offers listed
                        </Typography>
                      ) : (
                        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
                          {offers.slice(0, 3).map((offer, i) => (
                            <Chip
                              key={offer.id || i}
                              size="small"
                              variant="outlined"
                              label={`${offer.role || "Role"}${
                                offer.salary ? ` • ${offer.salary}` : ""
                              }`}
                              sx={{
                                fontSize: "11px",
                                borderColor: "#d4d4d8",
                                color: "#18181b",
                                maxWidth: "100%",
                              }}
                            />
                          ))}
                          {offers.length > 3 && (
                            <Chip
                              size="small"
                              label={`+${offers.length - 3} more`}
                              sx={{ fontSize: "11px", bgcolor: "#f4f4f5" }}
                            />
                          )}
                        </Box>
                      )}
                    </Box>
                  </Box>

                  <Box>
                    <Divider sx={{ mb: 1.5 }} />
                    <Box
                      sx={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 1,
                        justifyContent: "space-between",
                      }}
                    >
                      <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<Users size={14} />}
                          onClick={() =>
                            navigate(
                              `/staff/placement_companies/view?id=${company.id}`
                            )
                          }
                          sx={{ ...primaryNeutralButtonSx, fontSize: "12px" }}
                        >
                          Applicants
                        </Button>
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<Mail size={14} />}
                          onClick={() =>
                            navigate(
                              `/staff/placement_companies/message?id=${company.id}`
                            )
                          }
                          sx={{ ...outlineNeutralButtonSx, fontSize: "12px" }}
                        >
                          Message
                        </Button>
                      </Box>

                      <Box sx={{ display: "flex", gap: 0.75 }}>
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<Pencil size={13} />}
                          onClick={() =>
                            navigate(
                              `/staff/placement_companies/edit?id=${company.id}`
                            )
                          }
                          sx={{ ...outlineNeutralButtonSx, fontSize: "12px" }}
                        >
                          Edit
                        </Button>
                        <Button
                          size="small"
                          variant="outlined"
                          color="error"
                          onClick={() => setDeleteTarget(company)}
                          sx={{
                            minWidth: 34,
                            px: 1,
                            borderRadius: 1.5,
                          }}
                          title="Delete company"
                        >
                          <Trash2 size={14} />
                        </Button>
                      </Box>
                    </Box>
                  </Box>
                </Paper>
              </Grid>
            );
          })}
        </Grid>
      )}

      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
      >
        <DialogTitle sx={{ fontWeight: 700, color: "#18181b" }}>
          Delete Placement Company?
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to delete{" "}
            <strong>{deleteTarget?.name}</strong> (Batch {deleteTarget?.batch})?
            This action removes the company record, job offers, and associated
            student applications.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            onClick={() => setDeleteTarget(null)}
            disabled={deleting}
            sx={{ textTransform: "none", color: "#52525b" }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleConfirmDelete}
            disabled={deleting}
            sx={{ textTransform: "none" }}
          >
            {deleting ? "Deleting..." : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
};

export default CompanyPage;
