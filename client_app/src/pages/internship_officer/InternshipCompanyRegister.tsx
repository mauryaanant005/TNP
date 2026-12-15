/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  Grid,
  IconButton,
  InputAdornment,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import {
  Copy,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import toast from "react-hot-toast";
import { Link } from "react-router";
import { api } from "@/lib/api";
import { TCET_DEPARTMENTS } from "@/pages/staff/components/placement/PlacementCompanyEditor";

interface InternshipOfferInput {
  type: string;
  stipend: string;
  position: string;
}

interface RegisteredOfferItem {
  id?: string | number;
  type?: string;
  stipend?: number | null;
  position?: string;
}

interface RegisteredCompanyItem {
  company: {
    id: string;
    name: string;
    batch: string;
    domain?: string;
    min_tenth_marks?: number;
    min_higher_secondary_marks?: number;
    min_cgpa?: number;
    min_attendance?: number;
    is_kt?: boolean;
    is_backlog?: boolean;
    departments?: string;
    created_at?: string;
  };
  offers: RegisteredOfferItem[];
}

const INTERNSHIP_BATCHES = ["2027", "2028", "2029", "2030"];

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

const createInitialForm = () => ({
  name: "",
  min_tenth_marks: "0",
  min_higher_secondary_marks: "0",
  min_cgpa: "6.5",
  min_attendance: "75",
  batch: "2027",
  is_kt: false,
  is_backlog: false,
  domain: "it",
  departmentsMode: "all" as "all" | "select",
  selectedDepartments: [] as string[],
  offers: [{ type: "Internship", stipend: "", position: "" }] as InternshipOfferInput[],
});

const extractError = (err: any, fallback: string): string => {
  const data = err?.response?.data;
  if (!data) return fallback;
  if (typeof data === "string") return data;
  if (typeof data.error === "string") return data.error;
  if (typeof data.detail === "string") return data.detail;
  if (typeof data === "object") {
    return Object.entries(data)
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : JSON.stringify(v)}`)
      .join(" | ");
  }
  return fallback;
};

const InternshipCompanyRegister: React.FC = () => {
  const [formData, setFormData] = useState(createInitialForm);
  const [submitting, setSubmitting] = useState(false);
  const [loadingDrives, setLoadingDrives] = useState(true);
  const [registeredDrives, setRegisteredDrives] = useState<RegisteredCompanyItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [errorBanner, setErrorBanner] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<RegisteredCompanyItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchRegisteredDrives = async () => {
    setLoadingDrives(true);
    try {
      const res = await api.get("/api/internship/company/?source=registered&min_batch=2027");
      const list = Array.isArray(res.data) ? res.data : [];
      setRegisteredDrives(list);
    } catch (err: any) {
      toast.error(extractError(err, "Failed to load internship drives."));
      setRegisteredDrives([]);
    } finally {
      setLoadingDrives(false);
    }
  };

  useEffect(() => {
    fetchRegisteredDrives();
  }, []);

  const handleToggleDept = (dept: string) => {
    setFormData((prev) => {
      const exists = prev.selectedDepartments.includes(dept);
      return {
        ...prev,
        selectedDepartments: exists
          ? prev.selectedDepartments.filter((d) => d !== dept)
          : [...prev.selectedDepartments, dept],
      };
    });
  };

  const handleOfferChange = (
    index: number,
    field: keyof InternshipOfferInput,
    value: string
  ) => {
    setFormData((prev) => ({
      ...prev,
      offers: prev.offers.map((offer, i) =>
        i === index ? { ...offer, [field]: value } : offer
      ),
    }));
  };

  const handleAddOffer = () => {
    setFormData((prev) => ({
      ...prev,
      offers: [...prev.offers, { type: "Internship", stipend: "", position: "" }],
    }));
  };

  const handleRemoveOffer = (index: number) => {
    setFormData((prev) => {
      if (prev.offers.length <= 1) return prev;
      return {
        ...prev,
        offers: prev.offers.filter((_, i) => i !== index),
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner("");

    if (!formData.name.trim()) {
      const msg = "Company Name is required.";
      setErrorBanner(msg);
      toast.error(msg);
      return;
    }

    const batchNum = parseInt(formData.batch, 10);
    if (isNaN(batchNum) || batchNum < 2027) {
      const msg = "Please select a valid passing batch.";
      setErrorBanner(msg);
      toast.error(msg);
      return;
    }

    if (
      formData.departmentsMode === "select" &&
      formData.selectedDepartments.length === 0
    ) {
      const msg = "Select at least one department or choose All Departments.";
      setErrorBanner(msg);
      toast.error(msg);
      return;
    }

    const validOffers = formData.offers
      .filter((o) => o.position.trim() || o.stipend.trim())
      .map((o) => ({
        type: o.type.trim() || "Internship",
        stipend: Number(o.stipend) || 0,
        position: o.position.trim() || "Intern",
      }));

    if (validOffers.length === 0) {
      const msg = "Please add at least one internship position / stipend.";
      setErrorBanner(msg);
      toast.error(msg);
      return;
    }

    const payload = {
      min_batch: 2027,
      company: {
        name: formData.name.trim(),
        min_tenth_marks: Number(formData.min_tenth_marks) || 0,
        min_higher_secondary_marks: Number(formData.min_higher_secondary_marks) || 0,
        min_cgpa: Number(formData.min_cgpa) || 0,
        min_attendance: Number(formData.min_attendance) || 0,
        is_kt: formData.is_kt,
        is_backlog: formData.is_backlog,
        domain: formData.domain,
        departments:
          formData.departmentsMode === "all"
            ? "all"
            : formData.selectedDepartments.join(", "),
        batch: formData.batch,
      },
      offers: validOffers,
    };

    setSubmitting(true);
    try {
      const res = await api.post("/api/internship/company/register/?min_batch=2027", payload);
      const notifiedCount = Number(res.data?.notified_count || 0);
      toast.success(
        notifiedCount > 0
          ? `Registered ${payload.company.name} and notified ${notifiedCount} eligible student${
              notifiedCount === 1 ? "" : "s"
            }!`
          : `Registered ${payload.company.name}! (0 eligible students matched current criteria.)`
      );
      setFormData(createInitialForm());
      await fetchRegisteredDrives();
    } catch (err: any) {
      const msg = extractError(err, "Failed to register internship drive.");
      setErrorBanner(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleNotifyEligible = async (companyId: string) => {
    try {
      const res = await api.post(`/api/internship/company/${companyId}/notify/`);
      const count = Number(res.data?.notified_count || 0);
      if (count > 0) {
        toast.success(res.data?.message || `Notified ${count} eligible students!`);
      } else {
        toast(res.data?.message || "No matching eligible students found.");
      }
    } catch (err: any) {
      toast.error(extractError(err, "Failed to notify eligible students."));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/internship/company/register/${deleteTarget.company.id}/`);
      toast.success(`Deleted ${deleteTarget.company.name}.`);
      setRegisteredDrives((prev) =>
        prev.filter((d) => d.company.id !== deleteTarget.company.id)
      );
      setDeleteTarget(null);
    } catch (err: any) {
      toast.error(extractError(err, "Failed to delete internship drive."));
    } finally {
      setDeleting(false);
    }
  };

  const filteredDrives = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return registeredDrives;
    return registeredDrives.filter((item) => {
      const nameMatch = item.company.name?.toLowerCase().includes(q);
      const batchMatch = String(item.company.batch || "").includes(q);
      const offerMatch = (item.offers || []).some((o) =>
        o.position?.toLowerCase().includes(q)
      );
      return nameMatch || batchMatch || offerMatch;
    });
  }, [registeredDrives, searchQuery]);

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
      {/* Header Bar */}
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
          justifyContent: "space-between",
          alignItems: "center",
          gap: 2,
        }}
      >
        <Typography
          variant="h5"
          sx={{ fontWeight: 700, color: "#18181b", lineHeight: 1.25 }}
        >
          Internship Drive Registration
        </Typography>

        <Typography variant="body2" sx={{ color: "#52525b", fontWeight: 600 }}>
          {registeredDrives.length}{" "}
          {registeredDrives.length === 1 ? "Drive" : "Drives"}
        </Typography>
      </Paper>

      {errorBanner && (
        <Alert
          severity="error"
          onClose={() => setErrorBanner("")}
          sx={{ mb: 3, borderRadius: 2 }}
        >
          {errorBanner}
        </Alert>
      )}

      {/* Creation Form */}
      <Paper
        component="form"
        onSubmit={handleSubmit}
        elevation={0}
        sx={{
          p: { xs: 2, sm: 3 },
          mb: 4,
          borderRadius: 2,
          border: "1px solid #e4e4e7",
          bgcolor: "#ffffff",
        }}
      >
        <Typography
          variant="subtitle2"
          sx={{ fontWeight: 700, color: "#18181b", mb: 2 }}
        >
          Company &amp; Drive Meta
        </Typography>

        <Grid container spacing={2} sx={{ mb: 2.5 }}>
          <Grid item xs={12} md={5}>
            <TextField
              label="Company Name"
              value={formData.name}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, name: e.target.value }))
              }
              fullWidth
              size="small"
              required
              placeholder="e.g. TCS Innovation Labs"
            />
          </Grid>
          <Grid item xs={12} sm={6} md={3.5}>
            <FormControl fullWidth size="small" required>
              <InputLabel>Passing Batch</InputLabel>
              <Select
                label="Passing Batch"
                value={formData.batch}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    batch: String(e.target.value),
                  }))
                }
              >
                {INTERNSHIP_BATCHES.map((batch) => (
                  <MenuItem key={batch} value={batch}>
                    Batch {batch}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid item xs={12} sm={6} md={3.5}>
            <FormControl fullWidth size="small">
              <InputLabel>Domain</InputLabel>
              <Select
                label="Domain"
                value={formData.domain}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    domain: String(e.target.value),
                  }))
                }
              >
                <MenuItem value="it">IT / Software</MenuItem>
                <MenuItem value="core">Core Engineering</MenuItem>
              </Select>
            </FormControl>
          </Grid>
        </Grid>

        <Divider sx={{ my: 2.5 }} />

        <Typography
          variant="subtitle2"
          sx={{ fontWeight: 700, color: "#18181b", mb: 2 }}
        >
          Eligibility Criteria &amp; TCET Departments
        </Typography>

        <Grid container spacing={2} sx={{ mb: 2 }}>
          <Grid item xs={12} sm={6} md={3}>
            <TextField
              label="Min 10th (%)"
              type="number"
              inputProps={{ step: "0.01", min: 0, max: 100 }}
              value={formData.min_tenth_marks}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  min_tenth_marks: e.target.value,
                }))
              }
              fullWidth
              size="small"
            />
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <TextField
              label="Min 12th / Diploma (%)"
              type="number"
              inputProps={{ step: "0.01", min: 0, max: 100 }}
              value={formData.min_higher_secondary_marks}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  min_higher_secondary_marks: e.target.value,
                }))
              }
              fullWidth
              size="small"
            />
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <TextField
              label="Min CGPA"
              type="number"
              inputProps={{ step: "0.01", min: 0, max: 10 }}
              value={formData.min_cgpa}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, min_cgpa: e.target.value }))
              }
              fullWidth
              size="small"
            />
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <TextField
              label="Min Attendance (%)"
              type="number"
              inputProps={{ step: "0.1", min: 0, max: 100 }}
              value={formData.min_attendance}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  min_attendance: e.target.value,
                }))
              }
              fullWidth
              size="small"
            />
          </Grid>

          <Grid item xs={12} md={4}>
            <FormControl fullWidth size="small">
              <InputLabel>Eligible Departments</InputLabel>
              <Select
                label="Eligible Departments"
                value={formData.departmentsMode}
                onChange={(e) => {
                  const val = e.target.value as "all" | "select";
                  setFormData((prev) => ({
                    ...prev,
                    departmentsMode: val,
                    selectedDepartments:
                      val === "all" ? [] : prev.selectedDepartments,
                  }));
                }}
              >
                <MenuItem value="all">All Departments</MenuItem>
                <MenuItem value="select">Select Specific Departments</MenuItem>
              </Select>
            </FormControl>
          </Grid>

          <Grid
            item
            xs={12}
            md={8}
            sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}
          >
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={formData.is_kt}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, is_kt: e.target.checked }))
                  }
                />
              }
              label={<Typography variant="body2">Accept Active KT</Typography>}
            />
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={formData.is_backlog}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      is_backlog: e.target.checked,
                    }))
                  }
                />
              }
              label={<Typography variant="body2">Accept Backlogs</Typography>}
            />
          </Grid>

          {formData.departmentsMode === "select" && (
            <Grid item xs={12}>
              <Box
                sx={{
                  p: 1.5,
                  borderRadius: 1.5,
                  border: "1px solid #e4e4e7",
                  bgcolor: "#fafafa",
                }}
              >
                <Typography
                  variant="caption"
                  sx={{ fontWeight: 700, color: "#3f3f46", display: "block", mb: 1 }}
                >
                  Select Target TCET Departments
                </Typography>
                <Grid container spacing={0.5}>
                  {TCET_DEPARTMENTS.map((dept) => (
                    <Grid item xs={6} sm={4} md={2} key={dept}>
                      <FormControlLabel
                        control={
                          <Checkbox
                            size="small"
                            checked={formData.selectedDepartments.includes(dept)}
                            onChange={() => handleToggleDept(dept)}
                          />
                        }
                        label={
                          <Typography variant="caption" sx={{ fontWeight: 600 }}>
                            {dept}
                          </Typography>
                        }
                      />
                    </Grid>
                  ))}
                </Grid>
              </Box>
            </Grid>
          )}
        </Grid>

        <Divider sx={{ my: 2.5 }} />

        <Box
          sx={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            mb: 1.5,
          }}
        >
          <Typography
            variant="subtitle2"
            sx={{ fontWeight: 700, color: "#18181b" }}
          >
            Internship Roles &amp; Stipend Offers
          </Typography>
          <Button
            size="small"
            variant="outlined"
            startIcon={<Plus size={14} />}
            onClick={handleAddOffer}
            sx={outlineNeutralButtonSx}
          >
            Add Offer
          </Button>
        </Box>

        <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, mb: 3 }}>
          {formData.offers.map((offer, idx) => (
            <Box
              key={idx}
              sx={{
                p: 1.5,
                borderRadius: 1.5,
                border: "1px solid #e4e4e7",
                bgcolor: "#fafafa",
              }}
            >
              <Grid container spacing={1.5} alignItems="center">
                <Grid item xs={12} sm={3}>
                  <TextField
                    label="Offer Type"
                    value={offer.type}
                    onChange={(e) =>
                      handleOfferChange(idx, "type", e.target.value)
                    }
                    fullWidth
                    size="small"
                    placeholder="Internship / PLI"
                  />
                </Grid>
                <Grid item xs={12} sm={4.5}>
                  <TextField
                    label="Position / Role"
                    value={offer.position}
                    onChange={(e) =>
                      handleOfferChange(idx, "position", e.target.value)
                    }
                    fullWidth
                    size="small"
                    placeholder="e.g. Frontend Developer Intern"
                  />
                </Grid>
                <Grid item xs={10} sm={3.5}>
                  <TextField
                    label="Monthly Stipend (₹)"
                    type="number"
                    inputProps={{ min: 0 }}
                    value={offer.stipend}
                    onChange={(e) =>
                      handleOfferChange(idx, "stipend", e.target.value)
                    }
                    fullWidth
                    size="small"
                    placeholder="e.g. 15000"
                  />
                </Grid>
                <Grid item xs={2} sm={1} sx={{ textAlign: "right" }}>
                  <IconButton
                    size="small"
                    color="error"
                    onClick={() => handleRemoveOffer(idx)}
                    disabled={formData.offers.length <= 1}
                    title="Remove offer"
                  >
                    <Trash2 size={15} />
                  </IconButton>
                </Grid>
              </Grid>
            </Box>
          ))}
        </Box>

        <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
          <Button
            type="submit"
            variant="outlined"
            disabled={submitting}
            startIcon={
              submitting ? (
                <CircularProgress size={16} color="inherit" />
              ) : (
                <Send size={16} />
              )
            }
            sx={{ ...primaryNeutralButtonSx, px: 3, py: 1 }}
          >
            {submitting ? "Registering Drive..." : "Create Internship Drive"}
          </Button>
        </Box>
      </Paper>

      {/* Registered Drives List */}
      <Paper
        elevation={0}
        sx={{
          p: { xs: 2, sm: 3 },
          mb: 6,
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
            mb: 2.5,
          }}
        >
          <Typography
            variant="h6"
            sx={{ fontWeight: 700, color: "#18181b", lineHeight: 1.25 }}
          >
            Registered Internship Drives ({filteredDrives.length})
          </Typography>

          <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, flexWrap: "wrap" }}>
            <TextField
              size="small"
              placeholder="Search drive or role..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Search size={15} color="#71717a" />
                  </InputAdornment>
                ),
              }}
              sx={{ minWidth: { xs: 200, sm: 240 } }}
            />
            <Button
              variant="outlined"
              size="small"
              startIcon={<RefreshCw size={15} />}
              onClick={fetchRegisteredDrives}
              disabled={loadingDrives}
              sx={outlineNeutralButtonSx}
            >
              Refresh
            </Button>
          </Box>
        </Box>

        {loadingDrives ? (
          <Box sx={{ textAlign: "center", py: 5 }}>
            <CircularProgress size={32} sx={{ color: "#18181b", mb: 1 }} />
            <Typography variant="body2" color="text.secondary">
              Loading internship drives...
            </Typography>
          </Box>
        ) : filteredDrives.length === 0 ? (
          <Box
            sx={{
              textAlign: "center",
              py: 4,
              borderRadius: 1.5,
              border: "1px dashed #d4d4d8",
              bgcolor: "#fafafa",
            }}
          >
            <Typography variant="body2" sx={{ fontWeight: 600, color: "#3f3f46" }}>
              No internship drives created yet
            </Typography>
          </Box>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead sx={{ bgcolor: "#fafafa" }}>
                <TableRow>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Company
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Batch
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Domain
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Min CGPA / Att.
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Departments
                  </TableCell>
                  <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                    Positions &amp; Stipend
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ fontWeight: 700, color: "#27272a" }}
                  >
                    Actions
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredDrives.map((item) => {
                  const comp = item.company;
                  const offers = item.offers || [];
                  const driveUrl = `/student/internship/registration/${comp.id}`;
                  const previewUrl = `/staff/internship/preview/${comp.id}`;
                  return (
                    <TableRow key={comp.id} hover>
                      <TableCell sx={{ fontWeight: 700, color: "#18181b" }}>
                        {comp.name}
                      </TableCell>
                      <TableCell>
                        <Chip
                          label={`Batch ${comp.batch}`}
                          size="small"
                          sx={{
                            bgcolor: "#f4f4f5",
                            color: "#18181b",
                            fontWeight: 600,
                            border: "1px solid #e4e4e7",
                          }}
                        />
                      </TableCell>
                      <TableCell>{comp.domain || "it"}</TableCell>
                      <TableCell>
                        {comp.min_cgpa ?? "0"} CGPA /{" "}
                        {comp.min_attendance ?? "0"}%
                      </TableCell>
                      <TableCell>
                        <Typography
                          variant="caption"
                          sx={{ maxWidth: 160, display: "block", color: "#52525b" }}
                        >
                          {comp.departments === "all" || !comp.departments
                            ? "All Departments"
                            : comp.departments}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                          {offers.length === 0 ? (
                            <Typography variant="caption" color="text.secondary">
                              No offers
                            </Typography>
                          ) : (
                            offers.map((off, idx) => (
                              <Chip
                                key={off.id || idx}
                                size="small"
                                label={`${off.position || "Intern"} (₹${
                                  off.stipend?.toLocaleString() || 0
                                }/m)`}
                                sx={{
                                  bgcolor: "#f4f4f5",
                                  color: "#18181b",
                                  fontWeight: 600,
                                  border: "1px solid #e4e4e7",
                                }}
                              />
                            ))
                          )}
                        </Box>
                      </TableCell>
                      <TableCell align="right">
                        <Box sx={{ display: "inline-flex", gap: 0.5 }}>
                          <Tooltip title="Notify Eligible Students">
                            <IconButton
                              size="small"
                              onClick={() => handleNotifyEligible(comp.id)}
                            >
                              <Send size={15} />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Copy Student Application URL">
                            <IconButton
                              size="small"
                              onClick={() => {
                                navigator.clipboard.writeText(
                                  `${window.location.origin}${driveUrl}`
                                );
                                toast.success(
                                  "Student application link copied!"
                                );
                              }}
                            >
                              <Copy size={15} />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Preview Student Registration Form">
                            <IconButton
                              size="small"
                              component={Link}
                              to={previewUrl}
                            >
                              <ExternalLink size={15} />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Delete Drive">
                            <IconButton
                              size="small"
                              color="error"
                              onClick={() => setDeleteTarget(item)}
                            >
                              <Trash2 size={15} />
                            </IconButton>
                          </Tooltip>
                        </Box>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>

      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
      >
        <DialogTitle sx={{ fontWeight: 700, color: "#18181b" }}>
          Delete Internship Drive?
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to delete{" "}
            <strong>{deleteTarget?.company.name}</strong> (Batch{" "}
            {deleteTarget?.company.batch})?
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

export default InternshipCompanyRegister;
