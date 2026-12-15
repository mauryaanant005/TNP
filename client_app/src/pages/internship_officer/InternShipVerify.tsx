/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Container,
  FormControl,
  Grid,
  InputAdornment,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import {
  CheckCircle,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
} from "lucide-react";
import toast from "react-hot-toast";
import { api, getMediaUrl } from "@/lib/api";

interface PendingInternship {
  id: string;
  batch: string;
  company_name: string;
  offer_letter: string;
  verified: boolean;
  uid: string;
  student_name: string;
  domain_name: string;
}

interface VerifiedInternship {
  id: string;
  student_name: string;
  uid: string;
  company_name: string;
  domain_name: string;
  start_date: string;
  completion_date: string;
  total_hours: number | null;
  type: string;
  salary: number | null;
  is_verified: boolean;
  year: string;
  branch: string;
}

const outlineButtonSx = {
  borderColor: "#cbd5e1",
  color: "#0f172a",
  bgcolor: "#ffffff",
  "&:hover": { bgcolor: "#f8fafc", borderColor: "#94a3b8" },
  textTransform: "none",
  borderRadius: 1.5,
  fontWeight: 600,
  boxShadow: "none",
};

const JobVerification = () => {
  const [activeTab, setActiveTab] = useState<"pending" | "verified">("pending");
  const [pendingJobs, setPendingJobs] = useState<PendingInternship[]>([]);
  const [verifiedJobs, setVerifiedJobs] = useState<VerifiedInternship[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [batchFilter, setBatchFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const fetchData = async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const verifiedParams =
        batchFilter !== "all" ? `?batch=${encodeURIComponent(batchFilter)}` : "";
      const [pendingRes, verifiedRes] = await Promise.all([
        api.get("/api/internship/jobs/verify/"),
        api.get(`/api/internship/jobs/reports/${verifiedParams}`),
      ]);
      const pendingList = Array.isArray(pendingRes.data) ? pendingRes.data : [];
      const verifiedList = Array.isArray(verifiedRes.data)
        ? verifiedRes.data
        : [];
      setPendingJobs(pendingList);
      setVerifiedJobs(verifiedList);
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        "Failed to load internship verification records.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [batchFilter]);

  const availableBatches = useMemo(() => {
    const set = new Set<string>(["2026", "2027", "2028", "2029", "2030"]);
    pendingJobs.forEach((j) => {
      if (j.batch && /^\d{4}$/.test(String(j.batch))) {
        set.add(String(j.batch));
      }
    });
    return Array.from(set).sort();
  }, [pendingJobs]);

  const filteredPending = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pendingJobs.filter((job) => {
      if (batchFilter !== "all" && String(job.batch) !== batchFilter) {
        return false;
      }
      if (!q) return true;
      return (
        job.uid?.toLowerCase().includes(q) ||
        job.student_name?.toLowerCase().includes(q) ||
        job.company_name?.toLowerCase().includes(q) ||
        job.domain_name?.toLowerCase().includes(q)
      );
    });
  }, [pendingJobs, searchQuery, batchFilter]);

  const filteredVerified = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return verifiedJobs;
    return verifiedJobs.filter(
      (job) =>
        job.uid?.toLowerCase().includes(q) ||
        job.student_name?.toLowerCase().includes(q) ||
        job.company_name?.toLowerCase().includes(q) ||
        job.domain_name?.toLowerCase().includes(q) ||
        job.branch?.toLowerCase().includes(q)
    );
  }, [verifiedJobs, searchQuery]);

  const handleToggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const allVisiblePendingIds = filteredPending.map((j) => String(j.id));
  const allVisibleSelected =
    allVisiblePendingIds.length > 0 &&
    allVisiblePendingIds.every((id) => selectedIds.includes(id));

  const handleToggleAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) =>
        prev.filter((id) => !allVisiblePendingIds.includes(id))
      );
    } else {
      setSelectedIds((prev) =>
        Array.from(new Set([...prev, ...allVisiblePendingIds]))
      );
    }
  };

  const handleVerifySelected = async () => {
    if (selectedIds.length === 0) return;
    setVerifying(true);
    try {
      await api.post("/api/internship/jobs/verify/selected/", {
        jobIds: selectedIds,
      });
      toast.success(
        `Verified ${selectedIds.length} ${
          selectedIds.length === 1 ? "internship" : "internships"
        } successfully.`
      );
      setSelectedIds([]);
      await fetchData();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.detail ||
          "Failed to verify selected internships."
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleDownloadReport = async () => {
    setDownloading(true);
    try {
      const params =
        batchFilter !== "all" ? `?batch=${encodeURIComponent(batchFilter)}` : "";
      const res = await api.get(`/api/internship/jobs/download-report/${params}`, {
        responseType: "blob",
      });
      const blob = new Blob([res.data], {
        type:
          res.headers["content-type"] ||
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        batchFilter !== "all"
          ? `verified_internships_batch_${batchFilter}.xlsx`
          : "verified_internships.xlsx"
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success("Downloaded verified internships report.");
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error || "Failed to download verified report."
      );
    } finally {
      setDownloading(false);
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
      {/* Header & Filter Card */}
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
            Internship Verification
          </Typography>

          <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
            <Button
              variant="outlined"
              size="small"
              startIcon={<RefreshCw size={15} />}
              onClick={fetchData}
              disabled={loading}
              sx={outlineButtonSx}
            >
              Refresh
            </Button>
            <Button
              variant="outlined"
              size="small"
              startIcon={
                downloading ? (
                  <CircularProgress size={14} color="inherit" />
                ) : (
                  <Download size={15} />
                )
              }
              onClick={handleDownloadReport}
              disabled={downloading || verifiedJobs.length === 0}
              sx={outlineButtonSx}
            >
              Export Verified (.xlsx)
            </Button>
            {activeTab === "pending" && (
              <Button
                variant="outlined"
                size="small"
                startIcon={
                  verifying ? (
                    <CircularProgress size={14} color="inherit" />
                  ) : (
                    <CheckCircle size={15} />
                  )
                }
                disabled={selectedIds.length === 0 || verifying}
                onClick={handleVerifySelected}
                sx={outlineButtonSx}
              >
                {verifying
                  ? "Verifying..."
                  : `Verify Selected (${selectedIds.length})`}
              </Button>
            )}
          </Box>
        </Box>

        <Grid container spacing={2} alignItems="center">
          <Grid item xs={12} sm={6} md={5}>
            <TextField
              fullWidth
              size="small"
              placeholder="Search UID, student name, company, or domain..."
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
              <InputLabel>Batch</InputLabel>
              <Select
                label="Batch"
                value={batchFilter}
                onChange={(e) => setBatchFilter(String(e.target.value))}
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

      {/* Tabs + Table Card */}
      <Paper
        elevation={0}
        sx={{
          borderRadius: 2,
          border: "1px solid #e4e4e7",
          bgcolor: "#ffffff",
          overflow: "hidden",
        }}
      >
        <Box sx={{ borderBottom: "1px solid #e4e4e7", px: 2 }}>
          <Tabs
            value={activeTab}
            onChange={(_e, val) => setActiveTab(val)}
            sx={{
              "& .MuiTab-root": {
                textTransform: "none",
                fontWeight: 600,
                color: "#52525b",
              },
              "& .Mui-selected": {
                color: "#18181b !important",
              },
              "& .MuiTabs-indicator": {
                backgroundColor: "#52525b",
              },
            }}
          >
            <Tab
              value="pending"
              label={`Pending Verification (${filteredPending.length})`}
            />
            <Tab
              value="verified"
              label={`Verified Records (${filteredVerified.length})`}
            />
          </Tabs>
        </Box>

        {loading ? (
          <Box sx={{ p: 6, textAlign: "center" }}>
            <CircularProgress size={32} sx={{ color: "#52525b", mb: 1.5 }} />
            <Typography variant="body2" color="text.secondary">
              Loading internship records...
            </Typography>
          </Box>
        ) : activeTab === "pending" ? (
          filteredPending.length === 0 ? (
            <Box sx={{ p: 5, textAlign: "center" }}>
              <Typography variant="body2" sx={{ fontWeight: 600, color: "#3f3f46" }}>
                No pending internships awaiting verification
              </Typography>
            </Box>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead sx={{ bgcolor: "#fafafa" }}>
                  <TableRow>
                    <TableCell padding="checkbox">
                      <Checkbox
                        size="small"
                        checked={allVisibleSelected}
                        indeterminate={
                          selectedIds.length > 0 && !allVisibleSelected
                        }
                        onChange={handleToggleAllVisible}
                        inputProps={{ "aria-label": "Select all pending" }}
                      />
                    </TableCell>
                    <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                      UID
                    </TableCell>
                    <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                      Student Name
                    </TableCell>
                    <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                      Batch
                    </TableCell>
                    <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                      Company Name
                    </TableCell>
                    <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                      Domain
                    </TableCell>
                    <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                      Offer Letter
                    </TableCell>
                    <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                      Status
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filteredPending.map((job) => {
                    const rowId = String(job.id);
                    const checked = selectedIds.includes(rowId);
                    return (
                      <TableRow key={rowId} hover selected={checked}>
                        <TableCell padding="checkbox">
                          <Checkbox
                            size="small"
                            checked={checked}
                            onChange={() => handleToggleRow(rowId)}
                            disabled={job.verified}
                          />
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: "#18181b" }}>
                          {job.uid || "—"}
                        </TableCell>
                        <TableCell>{job.student_name || "—"}</TableCell>
                        <TableCell>
                          <Chip
                            label={job.batch ? `Batch ${job.batch}` : "—"}
                            size="small"
                            sx={{
                              bgcolor: "#f4f4f5",
                              color: "#18181b",
                              fontWeight: 600,
                              border: "1px solid #e4e4e7",
                            }}
                          />
                        </TableCell>
                        <TableCell>{job.company_name || "In House"}</TableCell>
                        <TableCell>{job.domain_name || "—"}</TableCell>
                        <TableCell>
                          {job.offer_letter ? (
                            <Button
                              size="small"
                              variant="outlined"
                              component="a"
                              href={getMediaUrl(job.offer_letter)}
                              target="_blank"
                              rel="noopener noreferrer"
                              endIcon={<ExternalLink size={13} />}
                              sx={{
                                ...outlineButtonSx,
                                py: 0.25,
                                px: 1,
                                fontSize: "12px",
                              }}
                            >
                              View File
                            </Button>
                          ) : (
                            <Typography variant="caption" color="text.secondary">
                              Not uploaded
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <Chip
                            label={job.verified ? "Verified" : "Pending"}
                            size="small"
                            sx={{
                              bgcolor: "#f4f4f5",
                              color: "#3f3f46",
                              fontWeight: 600,
                              border: "1px solid #e4e4e7",
                            }}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )
        ) : filteredVerified.length === 0 ? (
          <Box sx={{ p: 5, textAlign: "center" }}>
            <Typography variant="body2" sx={{ fontWeight: 600, color: "#3f3f46" }}>
              No verified internship records found
            </Typography>
          </Box>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead sx={{ bgcolor: "#fafafa" }}>
                <TableRow>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    UID
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Student Name
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Branch
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Company Name
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Domain
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Type
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Stipend
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Hours
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredVerified.map((job) => (
                  <TableRow key={job.id} hover>
                    <TableCell sx={{ fontWeight: 600, color: "#18181b" }}>
                      {job.uid || "—"}
                    </TableCell>
                    <TableCell>{job.student_name || "—"}</TableCell>
                    <TableCell>{job.branch || "—"}</TableCell>
                    <TableCell>{job.company_name || "In House"}</TableCell>
                    <TableCell>{job.domain_name || "—"}</TableCell>
                    <TableCell>{job.type || "—"}</TableCell>
                    <TableCell>
                      {job.salary !== null && job.salary !== undefined
                        ? `₹${Number(job.salary).toLocaleString()}`
                        : "—"}
                    </TableCell>
                    <TableCell>
                      {job.total_hours !== null && job.total_hours !== undefined
                        ? `${job.total_hours} hrs`
                        : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>
    </Container>
  );
};

export default JobVerification;
