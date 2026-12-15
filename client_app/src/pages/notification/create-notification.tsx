import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import toast from "react-hot-toast";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  OutlinedInput,
  Paper,
  Select,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import {
  ArrowLeft,
  FileText,
  Inbox,
  Info,
  Plus,
  Send,
  Trash2,
  Upload,
} from "lucide-react";
import { authAtom } from "@/authAtom";
import { SERVER_URL } from "@/constant";
import { api } from "@/lib/api";
import {
  ACADEMIC_YEAR_OPTIONS,
  ALLOWED_EXTENSIONS,
  CATEGORY_OPTIONS,
  DEPARTMENT_OPTIONS,
  MAX_FILE_SIZE_BYTES,
  MAX_FILE_SIZE_MB,
  NotificationItem,
  PRIMARY_NAVY,
  PRIMARY_NAVY_HOVER,
  ROLE_AUDIENCE_OPTIONS,
  canCreateNotification,
  formatBytes,
} from "./notification-constants";

const buildAttachmentUrl = (filePath: string) =>
  filePath.startsWith("http")
    ? filePath
    : `${SERVER_URL}${filePath.startsWith("/") ? "" : "/"}${filePath}`;

const getFileName = (filePath: string) => {
  const clean = filePath.split("?")[0];
  return decodeURIComponent(clean.split("/").pop() || "Attachment");
};

const CreateNotification = () => {
  const { id } = useParams<{ id?: string }>();
  const isEditMode = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const authUser = useAtomValue(authAtom);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const role = authUser?.role;
  const canAuthor = canCreateNotification(role);
  const baseAudienceOptions = useMemo(
    () => (role && ROLE_AUDIENCE_OPTIONS[role]) || [],
    [role]
  );
  const isDeptLocked = role === "faculty" || role === "department_coordinator";

  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState<string>("general");
  const [targetAudience, setTargetAudience] = useState<string>(
    baseAudienceOptions[0]?.value || "all_students"
  );
  const audienceOptions = useMemo<{ value: string; label: string }[]>(() => {
    if (
      isEditMode &&
      targetAudience &&
      !baseAudienceOptions.some((opt) => opt.value === targetAudience)
    ) {
      return [
        ...baseAudienceOptions,
        {
          value: targetAudience,
          label: targetAudience.replace(/_/g, " "),
        },
      ];
    }
    return baseAudienceOptions;
  }, [baseAudienceOptions, isEditMode, targetAudience]);
  const [departments, setDepartments] = useState<string[]>(
    isDeptLocked && authUser?.department ? [authUser.department] : []
  );
  const [academicYears, setAcademicYears] = useState<string[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [existingFileUrl, setExistingFileUrl] = useState<string | null>(null);
  const [removeExistingFile, setRemoveExistingFile] = useState(false);

  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isLoadingInitial, setIsLoadingInitial] = useState(isEditMode);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sync default audience when authUser loads
  useEffect(() => {
    if (!isEditMode && audienceOptions.length > 0) {
      const validValues = new Set(audienceOptions.map((o) => o.value));
      if (!validValues.has(targetAudience)) {
        setTargetAudience(audienceOptions[0].value);
      }
    }
    if (isDeptLocked && authUser?.department && departments.length === 0) {
      setDepartments([authUser.department]);
    }
  }, [
    isEditMode,
    audienceOptions,
    targetAudience,
    isDeptLocked,
    authUser?.department,
    departments.length,
  ]);

  // Load existing notification data when editing
  useEffect(() => {
    if (!isEditMode || !id) return;
    let active = true;
    setIsLoadingInitial(true);

    api
      .get<NotificationItem>(`/api/notifications/${id}/`)
      .then((res) => {
        if (!active) return;
        const data = res.data;
        setTitle(data.title || "");
        setMessage(data.message || "");
        setCategory(data.category || "general");
        setTargetAudience(data.target_audience || audienceOptions[0]?.value || "all_students");
        setDepartments(Array.isArray(data.target_departments) ? data.target_departments : []);
        setAcademicYears(
          Array.isArray(data.target_academic_years) ? data.target_academic_years : []
        );
        setExistingFileUrl(data.files || null);
        setRemoveExistingFile(false);
        setSelectedFile(null);
      })
      .catch((err) => {
        if (!active) return;
        const errMsg =
          err?.response?.data?.error ||
          err?.response?.data?.detail ||
          "Unable to load notification for editing.";
        setFormError(errMsg);
        toast.error(errMsg);
      })
      .finally(() => {
        if (active) setIsLoadingInitial(false);
      });

    return () => {
      active = false;
    };
  }, [isEditMode, id, audienceOptions]);

  const showDepartments =
    targetAudience === "department_students" ||
    targetAudience === "department_faculty" ||
    targetAudience === "year_students";

  const showYears = targetAudience === "year_students";

  const clearSelectedFile = () => {
    setSelectedFile(null);
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const files = e.target.files;
    if (!files || files.length === 0) {
      return;
    }

    if (files.length > 1) {
      setFileError("Only 1 file can be uploaded at a time.");
      e.target.value = "";
      return;
    }

    const file = files[0];
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (!ALLOWED_EXTENSIONS.includes(ext as (typeof ALLOWED_EXTENSIONS)[number])) {
      setFileError(
        `Unsupported file format ".${ext}". Allowed: ${ALLOWED_EXTENSIONS.join(", ").toUpperCase()}.`
      );
      e.target.value = "";
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setFileError(
        `File size (${formatBytes(file.size)}) exceeds the maximum limit of ${MAX_FILE_SIZE_MB} MB.`
      );
      e.target.value = "";
      return;
    }

    setSelectedFile(file);
    setRemoveExistingFile(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!title.trim()) {
      setFormError("Title is required.");
      return;
    }
    if (!message.trim()) {
      setFormError("Message is required.");
      return;
    }
    if (fileError) {
      setFormError(fileError);
      return;
    }
    if (showDepartments && !isDeptLocked && departments.length === 0) {
      setFormError("Please select at least one target department.");
      return;
    }
    if (showYears && academicYears.length === 0) {
      setFormError("Please select at least one target academic year.");
      return;
    }

    const formData = new FormData();
    formData.append("title", title.trim());
    formData.append("message", message.trim());
    formData.append("category", category);
    formData.append("target_audience", targetAudience);

    if (showDepartments && departments.length > 0) {
      departments.forEach((dept) => formData.append("target_departments", dept));
    } else {
      formData.append("target_departments", "");
    }

    if (showYears && academicYears.length > 0) {
      academicYears.forEach((yr) => formData.append("target_academic_years", yr));
    } else {
      formData.append("target_academic_years", "");
    }

    if (selectedFile) {
      formData.append("files", selectedFile);
    } else if (isEditMode && removeExistingFile) {
      formData.append("remove_file", "true");
    }

    setIsSubmitting(true);
    try {
      if (isEditMode && id) {
        await api.patch(`/api/notifications/${id}/`, formData, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        toast.success("Notification updated successfully.");
      } else {
        await api.post("/api/notifications/", formData, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        toast.success("Notification created and sent successfully.");
      }

      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["notifications-unread-count"] });
      navigate("/notifications?tab=sent");
    } catch (err: unknown) {
      const errData = (err as { response?: { data?: { error?: string; detail?: string } } })
        ?.response?.data;
      const errMsg =
        errData?.error ||
        errData?.detail ||
        `Failed to ${isEditMode ? "update" : "create"} notification.`;
      setFormError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!canAuthor) {
    return (
      <Box sx={{ maxWidth: "760px", mx: "auto", p: 2 }}>
        <Paper sx={{ p: 3, borderRadius: "16px", backgroundColor: "#ffffff", color: "#0f172a" }}>
          <Alert severity="warning" sx={{ mb: 2 }}>
            You do not have permission to create or edit notifications.
          </Alert>
          <Button
            variant="contained"
            startIcon={<ArrowLeft size={16} />}
            onClick={() => navigate("/notifications")}
            sx={{
              backgroundColor: PRIMARY_NAVY,
              textTransform: "none",
              "&:hover": { backgroundColor: PRIMARY_NAVY_HOVER },
            }}
          >
            Back to Notifications
          </Button>
        </Paper>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        width: "100%",
        maxWidth: "980px",
        mx: "auto",
        px: { xs: 1, sm: 2 },
        py: { xs: 1, sm: 2 },
        boxSizing: "border-box",
      }}
    >
      <Paper
        elevation={0}
        sx={{
          p: { xs: 2, sm: 3, md: 3.5 },
          borderRadius: "18px",
          backgroundColor: "#ffffff",
          color: "#0f172a",
          border: "1px solid #e2e8f0",
          boxShadow: "0 8px 24px rgba(15, 23, 42, 0.06)",
          width: "100%",
          boxSizing: "border-box",
        }}
      >
        {/* Top Workspace Navigation */}
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 2,
            pb: 2,
            borderBottom: "1px solid #e2e8f0",
          }}
        >
          <Box>
            <Typography variant="h5" sx={{ fontWeight: 700, color: PRIMARY_NAVY }}>
              {isEditMode ? "Edit Notification" : "Create Notification"}
            </Typography>
            <Typography variant="body2" sx={{ color: "#64748b", mt: 0.25 }}>
              {isEditMode
                ? "Update the notification content, target audience, or attachment."
                : "Compose and send a notification to students, faculty, or staff."}
            </Typography>
          </Box>

          <Button
            variant="outlined"
            startIcon={<ArrowLeft size={16} />}
            onClick={() => navigate(isEditMode ? "/notifications?tab=sent" : "/notifications")}
            sx={{
              textTransform: "none",
              fontWeight: 600,
              borderColor: "#cbd5e1",
              color: "#334155",
              borderRadius: "10px",
              "&:hover": {
                borderColor: PRIMARY_NAVY,
                color: PRIMARY_NAVY,
                backgroundColor: "#f8fafc",
              },
            }}
          >
            Back to Notifications
          </Button>
        </Box>

        {/* Quick Workspace Tabs */}
        <Box sx={{ borderBottom: "1px solid #f1f5f9", mb: 3 }}>
          <Tabs
            value={isEditMode ? "edit" : "create"}
            onChange={(_, val) => {
              if (val === "inbox") navigate("/notifications");
              if (val === "sent") navigate("/notifications?tab=sent");
            }}
            sx={{
              minHeight: 40,
              "& .MuiTabs-indicator": {
                backgroundColor: PRIMARY_NAVY,
                height: 3,
              },
            }}
          >
            <Tab
              value="inbox"
              icon={<Inbox size={16} />}
              iconPosition="start"
              label="Inbox"
              sx={{ textTransform: "none", fontWeight: 600, minHeight: 40, color: "#475569" }}
            />
            <Tab
              value="sent"
              icon={<Send size={16} />}
              iconPosition="start"
              label="Sent by Me"
              sx={{ textTransform: "none", fontWeight: 600, minHeight: 40, color: "#475569" }}
            />
            <Tab
              value={isEditMode ? "edit" : "create"}
              icon={<Plus size={16} />}
              iconPosition="start"
              label={isEditMode ? "Edit Notification" : "Create Notification"}
              sx={{
                textTransform: "none",
                fontWeight: 600,
                minHeight: 40,
                "&.Mui-selected": { color: PRIMARY_NAVY },
              }}
            />
          </Tabs>
        </Box>

        {isLoadingInitial ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
            <CircularProgress sx={{ color: PRIMARY_NAVY }} />
          </Box>
        ) : (
          <Box component="form" onSubmit={handleSubmit} sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
            {formError && (
              <Alert severity="error" onClose={() => setFormError(null)} sx={{ borderRadius: "10px" }}>
                {formError}
              </Alert>
            )}

            <TextField
              label="Notification Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              fullWidth
              placeholder="Enter a clear, concise title"
              inputProps={{ maxLength: 255 }}
            />

            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
                gap: 2,
              }}
            >
              <FormControl fullWidth>
                <InputLabel id="notif-category-label">Category</InputLabel>
                <Select
                  labelId="notif-category-label"
                  value={category}
                  label="Category"
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              <FormControl fullWidth>
                <InputLabel id="notif-audience-label">Target Audience</InputLabel>
                <Select
                  labelId="notif-audience-label"
                  value={targetAudience}
                  label="Target Audience"
                  onChange={(e) => setTargetAudience(e.target.value)}
                >
                  {audienceOptions.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Box>

            {showDepartments && (
              <FormControl fullWidth>
                <InputLabel id="notif-dept-label">Target Departments</InputLabel>
                <Select
                  labelId="notif-dept-label"
                  multiple
                  value={departments}
                  disabled={isDeptLocked}
                  onChange={(e) =>
                    setDepartments(
                      typeof e.target.value === "string"
                        ? e.target.value.split(",")
                        : e.target.value
                    )
                  }
                  input={<OutlinedInput label="Target Departments" />}
                  renderValue={(selected) => (
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                      {selected.map((val) => (
                        <Chip key={val} label={val} size="small" />
                      ))}
                    </Box>
                  )}
                >
                  {(isDeptLocked && authUser?.department
                    ? Array.from(new Set([authUser.department, ...DEPARTMENT_OPTIONS]))
                    : DEPARTMENT_OPTIONS
                  ).map((dept) => (
                    <MenuItem key={dept} value={dept}>
                      <Checkbox checked={departments.includes(dept)} />
                      <ListItemText primary={dept} />
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}

            {showYears && (
              <FormControl fullWidth>
                <InputLabel id="notif-year-label">Target Academic Years</InputLabel>
                <Select
                  labelId="notif-year-label"
                  multiple
                  value={academicYears}
                  onChange={(e) =>
                    setAcademicYears(
                      typeof e.target.value === "string"
                        ? e.target.value.split(",")
                        : e.target.value
                    )
                  }
                  input={<OutlinedInput label="Target Academic Years" />}
                  renderValue={(selected) => (
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                      {selected.map((val) => (
                        <Chip key={val} label={val} size="small" />
                      ))}
                    </Box>
                  )}
                >
                  {ACADEMIC_YEAR_OPTIONS.map((yr) => (
                    <MenuItem key={yr} value={yr}>
                      <Checkbox checked={academicYears.includes(yr)} />
                      <ListItemText primary={yr} />
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}

            <TextField
              label="Message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
              fullWidth
              multiline
              minRows={5}
              placeholder="Write the full notification message..."
            />

            {/* Single-file 10MB Attachment Section */}
            <Box
              sx={{
                p: 2.5,
                borderRadius: "12px",
                backgroundColor: "#f8fafc",
                border: "1px solid #e2e8f0",
              }}
            >
              <Typography variant="subtitle2" sx={{ fontWeight: 700, color: "#1e293b", mb: 1 }}>
                Attachment (Optional)
              </Typography>

              <Alert
                severity="info"
                icon={<Info size={18} />}
                sx={{
                  mb: 2,
                  borderRadius: "8px",
                  backgroundColor: "#eff6ff",
                  color: "#1e3a8a",
                  border: "1px solid #bfdbfe",
                  "& .MuiAlert-icon": { color: PRIMARY_NAVY },
                }}
              >
                <strong>Note:</strong> Only <strong>1 file</strong> can be attached at a time.
                Maximum file size limit is <strong>{MAX_FILE_SIZE_MB} MB</strong>. Supported
                formats: PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, JPG, JPEG, PNG, GIF, WEBP, TXT, CSV.
              </Alert>

              {fileError && (
                <Alert
                  severity="error"
                  onClose={() => setFileError(null)}
                  sx={{ mb: 2, borderRadius: "8px" }}
                >
                  {fileError}
                </Alert>
              )}

              <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5 }}>
                <Button
                  component="label"
                  variant="outlined"
                  startIcon={<Upload size={16} />}
                  sx={{
                    textTransform: "none",
                    fontWeight: 600,
                    borderColor: PRIMARY_NAVY,
                    color: PRIMARY_NAVY,
                    "&:hover": {
                      borderColor: PRIMARY_NAVY_HOVER,
                      backgroundColor: "#eff6ff",
                    },
                  }}
                >
                  {selectedFile || (existingFileUrl && !removeExistingFile)
                    ? "Replace File"
                    : "Choose File (Max 10 MB)"}
                  <input
                    ref={fileInputRef}
                    type="file"
                    hidden
                    multiple={false}
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.gif,.webp,.txt,.csv"
                    onChange={handleFileChange}
                  />
                </Button>

                {selectedFile && (
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                      px: 1.5,
                      py: 0.75,
                      borderRadius: "8px",
                      backgroundColor: "#ffffff",
                      border: "1px solid #cbd5e1",
                    }}
                  >
                    <FileText size={16} color={PRIMARY_NAVY} />
                    <Typography variant="body2" sx={{ fontWeight: 500, color: "#0f172a" }}>
                      {selectedFile.name} ({formatBytes(selectedFile.size)})
                    </Typography>
                    <Button
                      size="small"
                      color="error"
                      onClick={clearSelectedFile}
                      sx={{ minWidth: "auto", px: 1, textTransform: "none" }}
                    >
                      Remove
                    </Button>
                  </Box>
                )}

                {!selectedFile && existingFileUrl && !removeExistingFile && (
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                      px: 1.5,
                      py: 0.75,
                      borderRadius: "8px",
                      backgroundColor: "#ffffff",
                      border: "1px solid #cbd5e1",
                    }}
                  >
                    <FileText size={16} color={PRIMARY_NAVY} />
                    <a
                      href={buildAttachmentUrl(existingFileUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: PRIMARY_NAVY, fontWeight: 600, fontSize: "0.875rem" }}
                    >
                      {getFileName(existingFileUrl)}
                    </a>
                    <Button
                      size="small"
                      color="error"
                      startIcon={<Trash2 size={14} />}
                      onClick={() => setRemoveExistingFile(true)}
                      sx={{ textTransform: "none", ml: 0.5 }}
                    >
                      Remove
                    </Button>
                  </Box>
                )}

                {removeExistingFile && existingFileUrl && !selectedFile && (
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <Typography variant="body2" sx={{ color: "#dc2626" }}>
                      Current attachment will be removed on save.
                    </Typography>
                    <Button
                      size="small"
                      onClick={() => setRemoveExistingFile(false)}
                      sx={{ textTransform: "none" }}
                    >
                      Undo
                    </Button>
                  </Box>
                )}
              </Box>
            </Box>

            <Box
              sx={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 1.5,
                pt: 1,
              }}
            >
              <Button
                type="button"
                variant="outlined"
                onClick={() =>
                  navigate(isEditMode ? "/notifications?tab=sent" : "/notifications")
                }
                disabled={isSubmitting}
                sx={{
                  textTransform: "none",
                  fontWeight: 600,
                  borderColor: "#cbd5e1",
                  color: "#475569",
                  px: 2.5,
                  borderRadius: "10px",
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="contained"
                disabled={isSubmitting}
                startIcon={
                  isSubmitting ? (
                    <CircularProgress size={16} color="inherit" />
                  ) : (
                    <Send size={16} />
                  )
                }
                sx={{
                  backgroundColor: PRIMARY_NAVY,
                  color: "#ffffff",
                  textTransform: "none",
                  fontWeight: 600,
                  px: 3,
                  py: 1,
                  borderRadius: "10px",
                  boxShadow: "none",
                  "&:hover": {
                    backgroundColor: PRIMARY_NAVY_HOVER,
                    boxShadow: "0 4px 12px rgba(21, 63, 116, 0.25)",
                  },
                }}
              >
                {isSubmitting
                  ? isEditMode
                    ? "Saving..."
                    : "Sending..."
                  : isEditMode
                  ? "Save Changes"
                  : "Create Notification"}
              </Button>
            </Box>
          </Box>
        )}
      </Paper>
    </Box>
  );
};

export default CreateNotification;
