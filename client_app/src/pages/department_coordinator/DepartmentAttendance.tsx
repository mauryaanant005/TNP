import React, { useState } from "react";
import { useAtomValue } from "jotai";
import toast from "react-hot-toast";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import {
  AlertTriangle,
  CheckCircle2,
  GraduationCap,
  UserCheck,
  XCircle,
} from "lucide-react";
import { authAtom } from "@/authAtom";
import { apiFetch } from "@/lib/api";
import { FileUploadCard, formatFileSize } from "./components/FileUploadCard";

interface PreviewRow {
  row_number: number;
  uid: string;
  semester: string;
  department?: string;
  attendance?: string | number | null;
  performance?: string | number | null;
  status: "valid" | "department_mismatch" | "invalid";
  reason?: string;
}

interface PreviewResponse {
  preview: boolean;
  department: string;
  file_name: string;
  file_size: number;
  columns: string[];
  total_rows: number;
  valid_count: number;
  mismatch_count: number;
  invalid_count: number;
  can_import: boolean;
  errors: string[];
  rows: PreviewRow[];
}

type UploadKind = "attendance" | "performance";

const UPLOAD_CONFIG: Record<
  UploadKind,
  {
    endpoint: string;
    fieldName: string;
    valueLabel: string;
    valueKey: "attendance" | "performance";
    successMessage: string;
  }
> = {
  attendance: {
    endpoint: "/api/department_coordinator/attendance/upload-attendance/",
    fieldName: "file_attendance",
    valueLabel: "Attendance",
    valueKey: "attendance",
    successMessage: "Attendance file imported successfully",
  },
  performance: {
    endpoint: "/api/department_coordinator/attendance/upload-performance/",
    fieldName: "file_performance",
    valueLabel: "Performance",
    valueKey: "performance",
    successMessage: "Academic performance file imported successfully",
  },
};

export default function DepartmentAttendance() {
  const authUser = useAtomValue(authAtom);
  const [attendanceFile, setAttendanceFile] = useState<File | null>(null);
  const [marksFile, setMarksFile] = useState<File | null>(null);

  const [previewKind, setPreviewKind] = useState<UploadKind | null>(null);
  const [previewData, setPreviewData] = useState<PreviewResponse | null>(null);
  const [isPreviewingKind, setIsPreviewingKind] = useState<UploadKind | null>(null);
  const [isSubmittingKind, setIsSubmittingKind] = useState<UploadKind | null>(null);

  const handlePreview = async (kind: UploadKind) => {
    const file = kind === "attendance" ? attendanceFile : marksFile;
    if (!file) {
      toast.error("Please select a file first.");
      return;
    }

    const cfg = UPLOAD_CONFIG[kind];
    const formData = new FormData();
    formData.append(cfg.fieldName, file);

    setIsPreviewingKind(kind);
    try {
      const res = await apiFetch(`${cfg.endpoint}?preview=true`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || "Unable to preview uploaded file.");
        return;
      }
      setPreviewKind(kind);
      setPreviewData(data as PreviewResponse);
    } catch {
      toast.error("Network error while generating preview.");
    } finally {
      setIsPreviewingKind(null);
    }
  };

  const executeImport = async (kind: UploadKind) => {
    const file = kind === "attendance" ? attendanceFile : marksFile;
    if (!file) {
      toast.error("Please select a file first.");
      return;
    }

    const cfg = UPLOAD_CONFIG[kind];
    const formData = new FormData();
    formData.append(cfg.fieldName, file);

    setIsSubmittingKind(kind);
    try {
      const res = await apiFetch(cfg.endpoint, {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(data?.message || cfg.successMessage);
        setPreviewData(null);
        setPreviewKind(null);
        if (kind === "attendance") {
          setAttendanceFile(null);
        } else {
          setMarksFile(null);
        }
      } else {
        toast.error(data?.error || "Failed to import uploaded file.");
      }
    } catch {
      toast.error("Network error while importing file.");
    } finally {
      setIsSubmittingKind(null);
    }
  };

  const handleAttendanceSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await executeImport("attendance");
  };

  const handleMarksSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await executeImport("performance");
  };

  const activeConfig = previewKind ? UPLOAD_CONFIG[previewKind] : null;

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-900 via-blue-900 to-gray-900 p-6 rounded-xl">
      <div className="max-w-7xl mx-auto">
        <header className="text-center mb-10">
          <h1 className="text-3xl md:text-4xl font-bold text-white mb-3">
            Academic Data Management
          </h1>
          <p className="text-blue-200 max-w-2xl mx-auto text-sm md:text-base">
            Upload, preview, and verify student attendance and academic performance
            records strictly for{" "}
            <strong className="text-white">
              {authUser?.department || "your assigned department"}
            </strong>
            .
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <FileUploadCard
            title="Student Attendance Records"
            description="Upload attendance data (uid, semester, attendance). Preview rows before final import."
            selectedFile={attendanceFile}
            onFileChange={setAttendanceFile}
            onPreview={() => handlePreview("attendance")}
            onSubmit={handleAttendanceSubmit}
            formType="attendance"
            department={authUser?.department}
            isPreviewing={isPreviewingKind === "attendance"}
            isSubmitting={isSubmittingKind === "attendance"}
          />

          <FileUploadCard
            title="Academic Performance Data"
            description="Import student marks (uid, semester, performance). Preview rows before final import."
            selectedFile={marksFile}
            onFileChange={setMarksFile}
            onPreview={() => handlePreview("performance")}
            onSubmit={handleMarksSubmit}
            formType="marks"
            department={authUser?.department}
            isPreviewing={isPreviewingKind === "performance"}
            isSubmitting={isSubmittingKind === "performance"}
          />
        </div>

        <footer className="mt-10 text-center text-blue-200 text-sm">
          <div className="flex flex-wrap justify-center gap-6 mb-3">
            <div className="flex items-center">
              <UserCheck className="w-5 h-5 mr-2 text-blue-400" />
              <span>Attendance Tracking</span>
            </div>
            <div className="flex items-center">
              <GraduationCap className="w-5 h-5 mr-2 text-blue-400" />
              <span>Performance Analytics</span>
            </div>
          </div>
          <p>
            Only records belonging to your assigned department are accepted. Max size: 10 MB per file.
          </p>
        </footer>
      </div>

      {/* Preview Dialog */}
      <Dialog
        open={Boolean(previewData && activeConfig)}
        onClose={() => {
          if (!isSubmittingKind) {
            setPreviewData(null);
            setPreviewKind(null);
          }
        }}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 700, color: "#153f74", pb: 1 }}>
          Preview {activeConfig?.valueLabel} Data
        </DialogTitle>

        <DialogContent dividers>
          {previewData && activeConfig && (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {/* File Info Summary */}
              <Box
                sx={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 1.5,
                  alignItems: "center",
                  p: 1.5,
                  borderRadius: "10px",
                  backgroundColor: "#f8fafc",
                  border: "1px solid #e2e8f0",
                }}
              >
                <Typography variant="body2" sx={{ fontWeight: 600, color: "#0f172a" }}>
                  File: {previewData.file_name} ({formatFileSize(previewData.file_size)})
                </Typography>
                <Chip
                  size="small"
                  label={`Dept: ${previewData.department}`}
                  sx={{ backgroundColor: "#eff6ff", color: "#153f74", fontWeight: 600 }}
                />
                <Chip
                  size="small"
                  icon={<CheckCircle2 size={14} />}
                  label={`Valid: ${previewData.valid_count}`}
                  color="success"
                  variant="outlined"
                />
                {previewData.mismatch_count > 0 && (
                  <Chip
                    size="small"
                    icon={<XCircle size={14} />}
                    label={`Dept Mismatch: ${previewData.mismatch_count}`}
                    color="error"
                  />
                )}
                {previewData.invalid_count > 0 && (
                  <Chip
                    size="small"
                    icon={<AlertTriangle size={14} />}
                    label={`Invalid: ${previewData.invalid_count}`}
                    color="warning"
                  />
                )}
              </Box>

              {previewData.errors.length > 0 && (
                <Alert severity="error" sx={{ borderRadius: "10px" }}>
                  {previewData.errors.map((errMsg, idx) => (
                    <div key={idx}>{errMsg}</div>
                  ))}
                </Alert>
              )}

              {previewData.rows.length > 0 && (
                <TableContainer sx={{ maxHeight: 380, border: "1px solid #e2e8f0", borderRadius: "10px" }}>
                  <Table stickyHeader size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 700 }}>Row</TableCell>
                        <TableCell sx={{ fontWeight: 700 }}>UID</TableCell>
                        <TableCell sx={{ fontWeight: 700 }}>Department</TableCell>
                        <TableCell sx={{ fontWeight: 700 }}>Semester</TableCell>
                        <TableCell sx={{ fontWeight: 700 }}>{activeConfig.valueLabel}</TableCell>
                        <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {previewData.rows.map((row) => (
                        <TableRow
                          key={`${row.row_number}-${row.uid}`}
                          sx={{
                            backgroundColor:
                              row.status === "department_mismatch"
                                ? "#fef2f2"
                                : row.status === "invalid"
                                ? "#fffbeb"
                                : "inherit",
                          }}
                        >
                          <TableCell>{row.row_number}</TableCell>
                          <TableCell sx={{ fontWeight: 600 }}>{row.uid}</TableCell>
                          <TableCell>{row.department || "—"}</TableCell>
                          <TableCell>{row.semester}</TableCell>
                          <TableCell>
                            {row[activeConfig.valueKey] ?? "—"}
                          </TableCell>
                          <TableCell>
                            {row.status === "valid" ? (
                              <Chip label="Valid" size="small" color="success" variant="outlined" />
                            ) : (
                              <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                                <Chip
                                  label={
                                    row.status === "department_mismatch"
                                      ? "Dept Mismatch"
                                      : "Invalid"
                                  }
                                  size="small"
                                  color={row.status === "department_mismatch" ? "error" : "warning"}
                                />
                                {row.reason && (
                                  <Typography variant="caption" color="error">
                                    {row.reason}
                                  </Typography>
                                )}
                              </Box>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}

              {previewData.total_rows > previewData.rows.length && (
                <Typography variant="caption" sx={{ color: "#64748b" }}>
                  Showing first {previewData.rows.length} of {previewData.total_rows} rows.
                </Typography>
              )}
            </Box>
          )}
        </DialogContent>

        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button
            onClick={() => {
              setPreviewData(null);
              setPreviewKind(null);
            }}
            disabled={Boolean(isSubmittingKind)}
            sx={{ textTransform: "none", color: "#475569" }}
          >
            Close
          </Button>
          <Button
            variant="contained"
            disabled={!previewData?.can_import || Boolean(isSubmittingKind)}
            onClick={() => previewKind && executeImport(previewKind)}
            sx={{
              backgroundColor: "#153f74",
              textTransform: "none",
              fontWeight: 600,
              "&:hover": { backgroundColor: "#0f2e55" },
            }}
          >
            {isSubmittingKind ? "Importing..." : `Confirm & Import (${previewData?.valid_count ?? 0} rows)`}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
