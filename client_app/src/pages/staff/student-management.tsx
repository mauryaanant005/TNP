/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Autocomplete,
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
  IconButton,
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
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Pencil, Plus, Save, Search, Trash2, X } from "lucide-react";
import toast from "react-hot-toast";
import { api, toList } from "@/lib/api";

interface PlacementOfferRecord {
  id: string;
  company_id: string;
  company_name: string;
  job_offer_id?: string | null;
  role: string;
  salary: number;
  offer_type: "PLACEMENT" | "AEDP_PLI" | "AEDP_OJT";
  status: "offered" | "accepted" | "joined" | "rejected";
  offer_date: string;
  is_aedp_pli?: boolean;
  is_aedp_ojt?: boolean;
}

interface CompanyOption {
  id: string;
  name: string;
  batch: string;
  job_offers?: { role?: string; salary?: string }[];
}

interface Student {
  id?: string;
  uid: string;
  full_name?: string;
  email?: string;
  department: string;
  academic_year: string;
  current_category: string;
  is_dse_student: boolean;
  gender: string;
  dob: string;
  contact: string;
  personal_email: string;
  tenth_grade: number;
  higher_secondary_grade: number;
  card: string;
  consent: string;
  batch: string;
  cgpa: number | null;
  attendance: number | null;
  is_kt: boolean;
  is_blacklisted: boolean;
  joined_company: boolean;
  student_offers?: PlacementOfferRecord[];
}

interface PlacementFormState {
  editingOfferId: string | null;
  company_id: string | null;
  company_name: string;
  role: string;
  salary: string;
  offer_type: "PLACEMENT" | "AEDP_PLI" | "AEDP_OJT";
  status: "offered" | "accepted" | "joined" | "rejected";
  offer_date: string;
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

const todayIso = () => new Date().toISOString().split("T")[0];

const createEmptyPlacementForm = (): PlacementFormState => ({
  editingOfferId: null,
  company_id: null,
  company_name: "",
  role: "",
  salary: "",
  offer_type: "PLACEMENT",
  status: "joined",
  offer_date: todayIso(),
});

const OFFER_TYPE_LABELS: Record<string, string> = {
  PLACEMENT: "Placement",
  AEDP_PLI: "AEDP / PLI",
  AEDP_OJT: "AEDP / OJT",
};

const STATUS_LABELS: Record<string, string> = {
  offered: "Offered",
  accepted: "Accepted",
  joined: "Joined",
  rejected: "Rejected",
};

const extractApiError = (err: any, fallback: string): string => {
  const data = err?.response?.data;
  if (!data) return fallback;
  if (typeof data === "string") return data;
  if (typeof data.error === "string") return data.error;
  if (typeof data.detail === "string") return data.detail;
  if (typeof data === "object") {
    return Object.entries(data)
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
      .join(" | ");
  }
  return fallback;
};

export default function StudentManager() {
  const [uid, setUid] = useState("");
  const [student, setStudent] = useState<Student | null>(null);
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [placementForm, setPlacementForm] = useState<PlacementFormState>(
    createEmptyPlacementForm
  );
  const [savingPlacement, setSavingPlacement] = useState(false);
  const [deleteTarget, setDeleteTarget] =
    useState<PlacementOfferRecord | null>(null);
  const [deletingOffer, setDeletingOffer] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadCompanies = async () => {
      try {
        const collected: CompanyOption[] = [];
        let nextUrl: string | null = "/api/staff/placement/company/?batch=all";
        let guard = 0;
        while (nextUrl && guard < 10) {
          const res: {
            data?:
              | { next?: string | null; results?: CompanyOption[] }
              | CompanyOption[];
          } = await api.get(nextUrl);
          collected.push(...toList<CompanyOption>(res.data));
          const nextRaw =
            res.data && !Array.isArray(res.data) ? res.data.next : null;
          if (typeof nextRaw === "string" && nextRaw.length > 0) {
            try {
              const parsed = new URL(nextRaw, window.location.origin);
              nextUrl = `${parsed.pathname}${parsed.search}`;
            } catch {
              nextUrl = nextRaw;
            }
          } else {
            nextUrl = null;
          }
          guard += 1;
        }
        if (!cancelled) setCompanies(collected);
      } catch {
        // Non-blocking: staff can still type any company name manually
      }
    };
    loadCompanies();
    return () => {
      cancelled = true;
    };
  }, []);

  const companyOptions = useMemo(() => {
    if (!student?.batch) return companies;
    return [...companies].sort((a, b) => {
      const aMatch = String(a.batch) === String(student.batch) ? 0 : 1;
      const bMatch = String(b.batch) === String(student.batch) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.name.localeCompare(b.name);
    });
  }, [companies, student?.batch]);

  const fetchStudent = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanUid = uid.trim();
    if (!cleanUid) {
      toast.error("Please enter a Student UID.");
      return;
    }
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await api.get<Student>(
        `/api/staff/update/student/${encodeURIComponent(cleanUid)}/`
      );
      setStudent(res.data);
      setPlacementForm(createEmptyPlacementForm());
      toast.success("Student record loaded.");
    } catch (err: any) {
      const msg = extractApiError(err, "Student not found.");
      setErrorMsg(msg);
      toast.error(msg);
      setStudent(null);
    } finally {
      setLoading(false);
    }
  };

  const updateStudent = async () => {
    if (!student) return;
    setUpdating(true);
    setErrorMsg("");
    try {
      const payload = {
        department: student.department,
        academic_year: student.academic_year,
        current_category: student.current_category,
        batch: student.batch,
        cgpa: student.cgpa,
        attendance: student.attendance,
        tenth_grade: student.tenth_grade,
        higher_secondary_grade: student.higher_secondary_grade,
        contact: student.contact,
        personal_email: student.personal_email,
        consent: student.consent,
        card: student.card,
        gender: student.gender,
        dob: student.dob,
        is_dse_student: student.is_dse_student,
        is_kt: student.is_kt,
        is_blacklisted: student.is_blacklisted,
        joined_company: student.joined_company,
      };
      const res = await api.patch<Student>(
        `/api/staff/update/student/${encodeURIComponent(student.uid)}/`,
        payload
      );
      setStudent(res.data);
      toast.success("Student profile updated in database.");
    } catch (err: any) {
      const msg = extractApiError(err, "Failed to update student profile.");
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setUpdating(false);
    }
  };

  const handleFieldChange = (field: keyof Student, value: any) => {
    if (!student) return;
    setStudent({ ...student, [field]: value });
  };

  const handleSavePlacement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student) return;

    const cleanCompany = placementForm.company_name.trim();
    if (!cleanCompany && !placementForm.company_id) {
      toast.error("Please enter or select the placed company name.");
      return;
    }

    const body = {
      company_id: placementForm.company_id || undefined,
      company_name: cleanCompany,
      role: placementForm.role.trim() || "Placed",
      salary: placementForm.salary === "" ? 0 : Number(placementForm.salary),
      offer_type: placementForm.offer_type,
      status: placementForm.status,
      offer_date: placementForm.offer_date || todayIso(),
    };

    setSavingPlacement(true);
    try {
      let res;
      if (placementForm.editingOfferId) {
        res = await api.patch<Student>(
          `/api/staff/update/student/${encodeURIComponent(
            student.uid
          )}/placements/${placementForm.editingOfferId}/`,
          body
        );
        toast.success(`Updated placement at ${cleanCompany}.`);
      } else {
        res = await api.post<Student>(
          `/api/staff/update/student/${encodeURIComponent(
            student.uid
          )}/placements/`,
          body
        );
        toast.success(`Saved placement at ${cleanCompany} in database.`);
      }
      setStudent(res.data);
      setPlacementForm(createEmptyPlacementForm());
    } catch (err: any) {
      toast.error(extractApiError(err, "Failed to save placement record."));
    } finally {
      setSavingPlacement(false);
    }
  };

  const handleEditOffer = (offer: PlacementOfferRecord) => {
    setPlacementForm({
      editingOfferId: offer.id,
      company_id: offer.company_id || null,
      company_name: offer.company_name || "",
      role: offer.role || "",
      salary:
        offer.salary !== null && offer.salary !== undefined
          ? String(offer.salary)
          : "",
      offer_type: offer.offer_type || "PLACEMENT",
      status: offer.status || "joined",
      offer_date: offer.offer_date || todayIso(),
    });
  };

  const handleConfirmDeleteOffer = async () => {
    if (!student || !deleteTarget) return;
    setDeletingOffer(true);
    try {
      const res = await api.delete<Student>(
        `/api/staff/update/student/${encodeURIComponent(
          student.uid
        )}/placements/${deleteTarget.id}/`
      );
      setStudent(res.data);
      if (placementForm.editingOfferId === deleteTarget.id) {
        setPlacementForm(createEmptyPlacementForm());
      }
      setDeleteTarget(null);
      toast.success("Placement record removed.");
    } catch (err: any) {
      toast.error(extractApiError(err, "Failed to delete placement record."));
    } finally {
      setDeletingOffer(false);
    }
  };

  const offers = student?.student_offers || [];
  const activeOfferCount = offers.filter((o) => o.status !== "rejected").length;

  return (
    <Container maxWidth="lg" sx={{ py: 3, px: { xs: 1.5, sm: 2.5 } }}>
      {/* Header & Search Card */}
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
        <Typography
          variant="h5"
          sx={{ fontWeight: 700, color: "#18181b", mb: 2 }}
        >
          Student Management
        </Typography>

        <Box
          component="form"
          onSubmit={fetchStudent}
          sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center" }}
        >
          <TextField
            size="small"
            placeholder="Enter Student UID (e.g. 24-IT-A01-28)"
            value={uid}
            onChange={(e) => setUid(e.target.value)}
            sx={{ flexGrow: 1, minWidth: { xs: 200, sm: 320 } }}
          />
          <Button
            type="submit"
            variant="outlined"
            disabled={loading}
            startIcon={
              loading ? (
                <CircularProgress size={15} color="inherit" />
              ) : (
                <Search size={15} />
              )
            }
            sx={{ ...outlineButtonSx, px: 2.5, py: 0.9 }}
          >
            {loading ? "Fetching..." : "Fetch Student"}
          </Button>
        </Box>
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

      {student && (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
          {/* Student Placement Records Card */}
          <Paper
            elevation={0}
            sx={{
              p: { xs: 2, sm: 3 },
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
                gap: 1.5,
                mb: 2,
              }}
            >
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 700, color: "#18181b" }}>
                  {student.full_name || student.uid} — Placement Records
                </Typography>
                <Typography variant="caption" sx={{ color: "#52525b" }}>
                  UID: {student.uid}
                  {student.email ? ` · ${student.email}` : ""} ·{" "}
                  {student.department} (Batch {student.batch})
                </Typography>
              </Box>
              <Chip
                label={
                  activeOfferCount > 0
                    ? `Placed (${activeOfferCount})`
                    : "Not Placed"
                }
                size="small"
                sx={{
                  bgcolor: "#f4f4f5",
                  color: "#18181b",
                  fontWeight: 600,
                  border: "1px solid #e4e4e7",
                }}
              />
            </Box>

            {/* Existing Offers Table */}
            {offers.length === 0 ? (
              <Box
                sx={{
                  p: 2.5,
                  mb: 2.5,
                  textAlign: "center",
                  borderRadius: 1.5,
                  border: "1px dashed #d4d4d8",
                  bgcolor: "#fafafa",
                }}
              >
                <Typography variant="body2" sx={{ color: "#52525b" }}>
                  No company placement records recorded for this student yet.
                </Typography>
              </Box>
            ) : (
              <TableContainer
                sx={{
                  mb: 2.5,
                  border: "1px solid #e4e4e7",
                  borderRadius: 1.5,
                }}
              >
                <Table size="small">
                  <TableHead sx={{ bgcolor: "#fafafa" }}>
                    <TableRow>
                      <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                        Company Name
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                        Role
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                        Package (LPA)
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                        Type
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                        Status
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700, color: "#27272a" }}>
                        Date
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
                    {offers.map((offer) => (
                      <TableRow key={offer.id} hover>
                        <TableCell sx={{ fontWeight: 700, color: "#18181b" }}>
                          {offer.company_name}
                        </TableCell>
                        <TableCell>{offer.role}</TableCell>
                        <TableCell>
                          {offer.salary !== null && offer.salary !== undefined
                            ? `${offer.salary} LPA`
                            : "—"}
                        </TableCell>
                        <TableCell>
                          {OFFER_TYPE_LABELS[offer.offer_type] ||
                            offer.offer_type}
                        </TableCell>
                        <TableCell>
                          <Chip
                            label={STATUS_LABELS[offer.status] || offer.status}
                            size="small"
                            sx={{
                              bgcolor: "#f4f4f5",
                              color: "#18181b",
                              fontWeight: 600,
                              border: "1px solid #e4e4e7",
                            }}
                          />
                        </TableCell>
                        <TableCell>{offer.offer_date || "—"}</TableCell>
                        <TableCell align="right">
                          <Box sx={{ display: "inline-flex", gap: 0.5 }}>
                            <Tooltip title="Edit Placement">
                              <IconButton
                                size="small"
                                onClick={() => handleEditOffer(offer)}
                              >
                                <Pencil size={14} />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Remove Placement">
                              <IconButton
                                size="small"
                                color="error"
                                onClick={() => setDeleteTarget(offer)}
                              >
                                <Trash2 size={14} />
                              </IconButton>
                            </Tooltip>
                          </Box>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}

            {/* Add / Edit Placement Form */}
            <Box
              component="form"
              onSubmit={handleSavePlacement}
              sx={{
                p: 2,
                borderRadius: 1.5,
                border: "1px solid #e4e4e7",
                bgcolor: "#fafafa",
              }}
            >
              <Box
                sx={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  mb: 2,
                }}
              >
                <Typography
                  variant="subtitle2"
                  sx={{ fontWeight: 700, color: "#18181b" }}
                >
                  {placementForm.editingOfferId
                    ? "Edit Placement Record"
                    : "Add / Update Placed Company"}
                </Typography>
                {placementForm.editingOfferId && (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<X size={14} />}
                    onClick={() => setPlacementForm(createEmptyPlacementForm())}
                    sx={outlineButtonSx}
                  >
                    Cancel Edit
                  </Button>
                )}
              </Box>

              <Grid container spacing={2}>
                <Grid item xs={12} md={4}>
                  <Autocomplete
                    freeSolo
                    size="small"
                    options={companyOptions}
                    getOptionLabel={(opt) =>
                      typeof opt === "string"
                        ? opt
                        : `${opt.name}${opt.batch ? ` (Batch ${opt.batch})` : ""}`
                    }
                    inputValue={placementForm.company_name}
                    onInputChange={(_e, newInput) => {
                      setPlacementForm((prev) => ({
                        ...prev,
                        company_id: null,
                        company_name: newInput,
                      }));
                    }}
                    onChange={(_e, selected) => {
                      if (selected && typeof selected !== "string") {
                        const firstOffer = selected.job_offers?.[0];
                        const parsedSal = firstOffer?.salary
                          ? String(firstOffer.salary).replace(/[^\d.]/g, "")
                          : "";
                        setPlacementForm((prev) => ({
                          ...prev,
                          company_id: selected.id,
                          company_name: selected.name,
                          role: prev.role || firstOffer?.role || "",
                          salary: prev.salary || parsedSal,
                        }));
                      }
                    }}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Placed Company Name"
                        placeholder="Select or type company name"
                        required
                        sx={{ bgcolor: "#ffffff" }}
                      />
                    )}
                  />
                </Grid>

                <Grid item xs={12} sm={6} md={3}>
                  <TextField
                    label="Job Role / Designation"
                    value={placementForm.role}
                    onChange={(e) =>
                      setPlacementForm((prev) => ({
                        ...prev,
                        role: e.target.value,
                      }))
                    }
                    fullWidth
                    size="small"
                    placeholder="e.g. Software Engineer"
                    sx={{ bgcolor: "#ffffff" }}
                  />
                </Grid>

                <Grid item xs={12} sm={6} md={2}>
                  <TextField
                    label="Package (LPA)"
                    type="number"
                    inputProps={{ step: "0.01", min: 0 }}
                    value={placementForm.salary}
                    onChange={(e) =>
                      setPlacementForm((prev) => ({
                        ...prev,
                        salary: e.target.value,
                      }))
                    }
                    fullWidth
                    size="small"
                    placeholder="e.g. 6.5"
                    sx={{ bgcolor: "#ffffff" }}
                  />
                </Grid>

                <Grid item xs={12} sm={4} md={3}>
                  <FormControl fullWidth size="small" sx={{ bgcolor: "#ffffff" }}>
                    <InputLabel>Placement Status</InputLabel>
                    <Select
                      label="Placement Status"
                      value={placementForm.status}
                      onChange={(e) =>
                        setPlacementForm((prev) => ({
                          ...prev,
                          status: e.target.value as PlacementFormState["status"],
                        }))
                      }
                    >
                      <MenuItem value="joined">Joined</MenuItem>
                      <MenuItem value="accepted">Accepted</MenuItem>
                      <MenuItem value="offered">Offered</MenuItem>
                      <MenuItem value="rejected">Rejected</MenuItem>
                    </Select>
                  </FormControl>
                </Grid>

                <Grid item xs={12} sm={4} md={3}>
                  <FormControl fullWidth size="small" sx={{ bgcolor: "#ffffff" }}>
                    <InputLabel>Offer Type</InputLabel>
                    <Select
                      label="Offer Type"
                      value={placementForm.offer_type}
                      onChange={(e) =>
                        setPlacementForm((prev) => ({
                          ...prev,
                          offer_type:
                            e.target.value as PlacementFormState["offer_type"],
                        }))
                      }
                    >
                      <MenuItem value="PLACEMENT">Placement</MenuItem>
                      <MenuItem value="AEDP_PLI">AEDP / PLI</MenuItem>
                      <MenuItem value="AEDP_OJT">AEDP / OJT</MenuItem>
                    </Select>
                  </FormControl>
                </Grid>

                <Grid item xs={12} sm={4} md={3}>
                  <TextField
                    label="Offer / Joining Date"
                    type="date"
                    value={placementForm.offer_date}
                    onChange={(e) =>
                      setPlacementForm((prev) => ({
                        ...prev,
                        offer_date: e.target.value,
                      }))
                    }
                    fullWidth
                    size="small"
                    InputLabelProps={{ shrink: true }}
                    sx={{ bgcolor: "#ffffff" }}
                  />
                </Grid>

                <Grid
                  item
                  xs={12}
                  md={6}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: { xs: "flex-start", md: "flex-end" },
                  }}
                >
                  <Button
                    type="submit"
                    variant="outlined"
                    disabled={savingPlacement}
                    startIcon={
                      savingPlacement ? (
                        <CircularProgress size={15} color="inherit" />
                      ) : (
                        <Plus size={15} />
                      )
                    }
                    sx={{ ...outlineButtonSx, px: 2.5 }}
                  >
                    {savingPlacement
                      ? "Saving..."
                      : placementForm.editingOfferId
                      ? "Update Placement Record"
                      : "Save Placement Record"}
                  </Button>
                </Grid>
              </Grid>
            </Box>
          </Paper>

          {/* Student Profile Details Card */}
          <Paper
            elevation={0}
            sx={{
              p: { xs: 2, sm: 3 },
              borderRadius: 2,
              border: "1px solid #e4e4e7",
              bgcolor: "#ffffff",
            }}
          >
            <Typography
              variant="h6"
              sx={{ fontWeight: 700, color: "#18181b", mb: 2.5 }}
            >
              Academic &amp; Profile Details
            </Typography>

            <Grid container spacing={2}>
              <Grid item xs={12} sm={6} md={4}>
                <TextField
                  label="Department"
                  value={student.department || ""}
                  onChange={(e) =>
                    handleFieldChange("department", e.target.value)
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={4}>
                <TextField
                  label="Academic Year"
                  value={student.academic_year || ""}
                  onChange={(e) =>
                    handleFieldChange("academic_year", e.target.value)
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={4}>
                <TextField
                  label="Batch"
                  value={student.batch || ""}
                  onChange={(e) => handleFieldChange("batch", e.target.value)}
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={4}>
                <TextField
                  label="CGPA"
                  type="number"
                  inputProps={{ step: "0.01" }}
                  value={student.cgpa ?? ""}
                  onChange={(e) =>
                    handleFieldChange(
                      "cgpa",
                      e.target.value === "" ? null : parseFloat(e.target.value)
                    )
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={4}>
                <TextField
                  label="Attendance (%)"
                  type="number"
                  inputProps={{ step: "0.01" }}
                  value={student.attendance ?? ""}
                  onChange={(e) =>
                    handleFieldChange(
                      "attendance",
                      e.target.value === "" ? null : parseFloat(e.target.value)
                    )
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={4}>
                <TextField
                  label="10th Grade (%)"
                  type="number"
                  inputProps={{ step: "0.01" }}
                  value={student.tenth_grade ?? 0}
                  onChange={(e) =>
                    handleFieldChange(
                      "tenth_grade",
                      e.target.value === "" ? 0 : parseFloat(e.target.value)
                    )
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={4}>
                <TextField
                  label="12th / Diploma (%)"
                  type="number"
                  inputProps={{ step: "0.01" }}
                  value={student.higher_secondary_grade ?? 0}
                  onChange={(e) =>
                    handleFieldChange(
                      "higher_secondary_grade",
                      e.target.value === "" ? 0 : parseFloat(e.target.value)
                    )
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={4}>
                <TextField
                  label="Contact"
                  value={student.contact || ""}
                  onChange={(e) => handleFieldChange("contact", e.target.value)}
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={4}>
                <TextField
                  label="Personal Email"
                  value={student.personal_email || ""}
                  onChange={(e) =>
                    handleFieldChange("personal_email", e.target.value)
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={3}>
                <TextField
                  label="Category"
                  value={student.current_category || ""}
                  onChange={(e) =>
                    handleFieldChange("current_category", e.target.value)
                  }
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={3}>
                <TextField
                  label="Consent"
                  value={student.consent || ""}
                  onChange={(e) => handleFieldChange("consent", e.target.value)}
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={3}>
                <TextField
                  label="Card"
                  value={student.card || ""}
                  onChange={(e) => handleFieldChange("card", e.target.value)}
                  fullWidth
                  size="small"
                />
              </Grid>
              <Grid item xs={12} sm={6} md={3}>
                <TextField
                  label="Gender"
                  value={student.gender || ""}
                  onChange={(e) => handleFieldChange("gender", e.target.value)}
                  fullWidth
                  size="small"
                />
              </Grid>
            </Grid>

            <Divider sx={{ my: 2.5 }} />

            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Switch
                  id="is_dse_student"
                  checked={Boolean(student.is_dse_student)}
                  onCheckedChange={(checked) =>
                    handleFieldChange("is_dse_student", checked)
                  }
                />
                <Label htmlFor="is_dse_student">DSE Student</Label>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Switch
                  id="is_kt"
                  checked={Boolean(student.is_kt)}
                  onCheckedChange={(checked) =>
                    handleFieldChange("is_kt", checked)
                  }
                />
                <Label htmlFor="is_kt">Has KT</Label>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Switch
                  id="is_blacklisted"
                  checked={Boolean(student.is_blacklisted)}
                  onCheckedChange={(checked) =>
                    handleFieldChange("is_blacklisted", checked)
                  }
                />
                <Label htmlFor="is_blacklisted">Blacklisted</Label>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Switch
                  id="joined_company"
                  checked={Boolean(student.joined_company)}
                  onCheckedChange={(checked) =>
                    handleFieldChange("joined_company", checked)
                  }
                />
                <Label htmlFor="joined_company">Joined Company</Label>
              </Box>
            </Box>

            <Box
              sx={{
                mt: 3,
                pt: 2,
                borderTop: "1px solid #e4e4e7",
                display: "flex",
                justifyContent: "flex-end",
              }}
            >
              <Button
                variant="outlined"
                disabled={updating}
                onClick={updateStudent}
                startIcon={
                  updating ? (
                    <CircularProgress size={15} color="inherit" />
                  ) : (
                    <Save size={15} />
                  )
                }
                sx={{ ...outlineButtonSx, px: 3 }}
              >
                {updating ? "Updating..." : "Update Student"}
              </Button>
            </Box>
          </Paper>
        </Box>
      )}

      {/* Delete Placement Record Confirmation */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !deletingOffer && setDeleteTarget(null)}
      >
        <DialogTitle sx={{ fontWeight: 700, color: "#18181b" }}>
          Remove Placement Record?
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Remove <strong>{deleteTarget?.company_name}</strong> (
            {deleteTarget?.role}) from {student?.uid}? This updates the database
            and linked cohort reports immediately.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            onClick={() => setDeleteTarget(null)}
            disabled={deletingOffer}
            sx={{ textTransform: "none", color: "#52525b" }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleConfirmDeleteOffer}
            disabled={deletingOffer}
            sx={{ textTransform: "none" }}
          >
            {deletingOffer ? "Removing..." : "Remove"}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}
