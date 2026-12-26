import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { Button, Drawer, Box, IconButton, Typography, Divider, Chip, CircularProgress } from "@mui/material";
import { Download, ExternalLink, FileText, RefreshCw, X } from "lucide-react";
import toast from "react-hot-toast";
import { authAtom } from "@/authAtom";
import { api } from "@/lib/api";
import { getCookie } from "@/utils";
import NoticePdfViewerDialog, { downloadStoredNoticePdf } from "./NoticePdfViewerDialog";
import {
  RegisterSlug,
  PlacementRecord,
  InternshipRecord,
  TrainingRecord,
  InfrastructureRecord,
  DutyChartRecord,
} from "./types";

interface RegisterDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  slug: RegisterSlug;
  recordId: number | null;
}

const FieldRow: React.FC<{ label: string; value?: React.ReactNode }> = ({ label, value }) => (
  <Box sx={{ display: "grid", gridTemplateColumns: "150px 1fr", gap: 1, py: 0.75, borderBottom: "1px solid #f1f5f9" }}>
    <Typography sx={{ fontSize: "12px", color: "#64748b", fontWeight: 500 }}>{label}</Typography>
    <Typography component="div" sx={{ fontSize: "13px", color: "#0f172a", wordBreak: "break-word" }}>
      {value || "—"}
    </Typography>
  </Box>
);

const RegisterDetailDrawer: React.FC<RegisterDetailDrawerProps> = ({ open, onClose, slug, recordId }) => {
  const authUser = useAtomValue(authAtom);
  const queryClient = useQueryClient();
  const [pdfOpen, setPdfOpen] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const canTransition =
    Boolean(authUser?.role) &&
    ["system_admin", "staff", "placement_officer", "internship_officer", "training_officer"].includes(
      String(authUser?.role)
    );

  const { data, isLoading, isError } = useQuery({
    queryKey: ["notice-data", "register", slug, "detail", recordId],
    enabled: open && recordId !== null,
    queryFn: async () => {
      const res = await api.get(`/api/notice-data/registers/${slug}/${recordId}/`);
      return res.data;
    },
  });

  const transitionMutation = useMutation({
    mutationFn: async (action: "cancel" | "close" | "archive") => {
      const csrfToken = getCookie("csrftoken");
      const res = await api.post(
        `/api/staff/placement-notices/${data.notice}/${action}/`,
        {},
        { headers: { "X-CSRFToken": csrfToken || "" } }
      );
      return res.data;
    },
    onSuccess: (_res, action) => {
      toast.success(`Notice marked as ${action.toUpperCase()}.`);
      queryClient.invalidateQueries({ queryKey: ["notice-data"] });
    },
    onError: (err: unknown) => {
      const msg = (err as { response?: { data?: { error?: string; detail?: string } } })?.response?.data;
      toast.error(msg?.error || msg?.detail || "Could not update notice status.");
    },
  });

  const regenPdfMutation = useMutation({
    mutationFn: async () => {
      const csrfToken = getCookie("csrftoken");
      const res = await api.post(
        `/api/notice-data/registers/${slug}/${recordId}/pdf/`,
        {},
        { headers: { "X-CSRFToken": csrfToken || "" } }
      );
      return res.data;
    },
    onSuccess: () => {
      toast.success("Stored Notice PDF copy updated.");
      queryClient.invalidateQueries({ queryKey: ["notice-data"] });
    },
    onError: () => {
      toast.error("Failed to regenerate stored PDF copy.");
    },
  });

  const handleDownloadPdf = async () => {
    if (recordId === null) return;
    try {
      setDownloadingPdf(true);
      const hint = data?.serial_number || data?.notice_subject || `notice_${recordId}`;
      await downloadStoredNoticePdf(slug, recordId, `${String(hint).replace(/\s+/g, "_")}.pdf`);
    } catch {
      toast.error("Could not download stored Notice PDF.");
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      PaperProps={{ sx: { width: { xs: "100%", sm: 540 }, p: 0, bgcolor: "#ffffff" } }}
    >
      {/* Header */}
      <Box
        sx={{
          px: 2.5,
          py: 2,
          borderBottom: "1px solid #e2e8f0",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          bgcolor: "#f8fafc",
        }}
      >
        <Box>
          <Typography sx={{ fontSize: "15px", fontWeight: 600, color: "#0f172a" }}>
            Register Record Details
          </Typography>
          <Typography sx={{ fontSize: "12px", color: "#64748b" }}>
            {data ? `${data.serial_number || `Notice #${data.notice}`} · v${data.source_version}` : "Loading..."}
          </Typography>
        </Box>
        <IconButton onClick={onClose} size="small" aria-label="Close drawer">
          <X size={18} />
        </IconButton>
      </Box>

      {/* Body */}
      <Box sx={{ p: 2.5, overflowY: "auto", flex: 1 }}>
        {isLoading && (
          <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
            <CircularProgress size={24} />
          </Box>
        )}

        {isError && (
          <Typography sx={{ color: "#991b1b", fontSize: "13px" }}>
            Could not load details for this record.
          </Typography>
        )}

        {data && (
          <>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 2, flexWrap: "wrap" }}>
              <Chip label={data.status} size="small" sx={{ fontWeight: 600, bgcolor: data.status === "PUBLISHED" ? "#dcfce7" : "#f1f5f9", color: data.status === "PUBLISHED" ? "#166534" : "#334155" }} />
              {data.academic_session && <Chip label={`AY ${data.academic_session}`} size="small" variant="outlined" />}
              <a
                href="/staff"
                style={{
                  marginLeft: "auto",
                  fontSize: "12px",
                  color: "#153f74",
                  textDecoration: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontWeight: 500,
                }}
              >
                Open Notice Management <ExternalLink size={12} />
              </a>
            </Box>

            {canTransition && data.status === "PUBLISHED" && (
              <Box sx={{ display: "flex", gap: 1, mb: 2, flexWrap: "wrap" }}>
                {(["close", "cancel", "archive"] as const).map((action) => (
                  <Button
                    key={action}
                    size="small"
                    variant="outlined"
                    disabled={transitionMutation.isPending}
                    onClick={() => transitionMutation.mutate(action)}
                    sx={{
                      textTransform: "capitalize",
                      fontSize: "12px",
                      borderColor: action === "cancel" ? "#fca5a5" : "#cbd5e1",
                      color: action === "cancel" ? "#991b1b" : "#334155",
                      py: 0.25,
                      px: 1.25,
                    }}
                  >
                    {action}
                  </Button>
                ))}
              </Box>
            )}

            <Box
              sx={{
                mb: 2,
                p: 1.5,
                borderRadius: 1.5,
                border: "1px solid #d6e4f5",
                bgcolor: "#f8fafc",
                display: "flex",
                flexDirection: "column",
                gap: 1,
              }}
            >
              <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                  <FileText size={16} color="#153f74" />
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, color: "#0f172a" }}>
                    Digital Notice PDF Copy
                  </Typography>
                </Box>
                <Typography sx={{ fontSize: "11px", color: "#475569" }}>
                  {data.has_pdf
                    ? `Stored · v${data.pdf_version || data.source_version}${data.pdf_generated_at ? ` · ${new Date(data.pdf_generated_at).toLocaleDateString()}` : ""}`
                    : "Will generate on first view"}
                </Typography>
              </Box>
              <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<FileText size={14} />}
                  onClick={() => setPdfOpen(true)}
                  sx={{ textTransform: "none", fontSize: "12px", bgcolor: "#153f74", "&:hover": { bgcolor: "#0f2f57" } }}
                >
                  View PDF
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<Download size={14} />}
                  disabled={downloadingPdf}
                  onClick={handleDownloadPdf}
                  sx={{ textTransform: "none", fontSize: "12px", borderColor: "#cbd5e1", color: "#1e293b", bgcolor: "#ffffff" }}
                >
                  {downloadingPdf ? "Downloading..." : "Download PDF"}
                </Button>
                {canTransition && (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<RefreshCw size={13} />}
                    disabled={regenPdfMutation.isPending}
                    onClick={() => regenPdfMutation.mutate()}
                    sx={{ textTransform: "none", fontSize: "12px", borderColor: "#cbd5e1", color: "#475569", bgcolor: "#ffffff" }}
                  >
                    {regenPdfMutation.isPending ? "Updating..." : "Refresh PDF"}
                  </Button>
                )}
              </Box>
            </Box>

            <FieldRow label="Original Notice" value={`#${data.notice} — ${data.notice_subject}`} />
            <FieldRow label="Serial Number" value={data.serial_number} />
            <FieldRow label="Notice Date" value={data.notice_date} />
            <FieldRow label="Published At" value={data.published_at ? new Date(data.published_at).toLocaleString() : "—"} />
            <FieldRow label="Created By" value={data.created_by_name || data.created_by_email} />
            <FieldRow label="Last Synced" value={data.last_synced_at ? new Date(data.last_synced_at).toLocaleString() : "—"} />

            {slug === "placement" && (() => {
              const r = data as PlacementRecord;
              return (
                <>
                  <Divider sx={{ my: 2 }} />
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, mb: 1 }}>Placement Details</Typography>
                  <FieldRow label="Company" value={r.company_name} />
                  <FieldRow label="Batches" value={(r.batch_labels || []).join(", ")} />
                  <FieldRow label="Departments" value={(r.department_labels || []).join(", ")} />
                  <FieldRow label="Location" value={r.job_location} />
                  <FieldRow label="Deadline" value={r.registration_deadline} />
                  <FieldRow label="Eligibility" value={r.eligibility_criteria} />
                  <FieldRow label="Skills" value={(r.skills || []).join(", ")} />
                  <FieldRow label="Selection Process" value={r.selection_process} />

                  <Typography sx={{ fontSize: "13px", fontWeight: 600, mt: 2, mb: 1 }}>
                    Job Profiles ({(r.job_profiles || []).length})
                  </Typography>
                  {(r.job_profiles || []).map((jp) => (
                    <Box key={jp.id} sx={{ p: 1.25, mb: 1, border: "1px solid #e2e8f0", borderRadius: 1, opacity: jp.is_active ? 1 : 0.6 }}>
                      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <Typography sx={{ fontSize: "13px", fontWeight: 600 }}>{jp.job_profile}</Typography>
                        <Typography sx={{ fontSize: "12px", color: "#153f74", fontWeight: 600 }}>
                          {jp.ctc_raw || "Not specified"}
                        </Typography>
                      </Box>
                      <Typography sx={{ fontSize: "11px", color: "#64748b" }}>
                        {jp.employment_type} {!jp.is_active && "· Removed (preserved in history)"}
                      </Typography>
                    </Box>
                  ))}
                </>
              );
            })()}

            {slug === "internship" && (() => {
              const r = data as InternshipRecord;
              return (
                <>
                  <Divider sx={{ my: 2 }} />
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, mb: 1 }}>Internship Details</Typography>
                  <FieldRow label="Company" value={r.company_name} />
                  <FieldRow label="Batches" value={(r.batch_labels || []).join(", ")} />
                  <FieldRow label="Departments" value={(r.department_labels || []).join(", ")} />
                  <FieldRow label="Domain" value={r.internship_domain} />
                  <FieldRow label="Duration" value={r.duration} />
                  <FieldRow label="Work Mode" value={r.work_mode} />
                  <FieldRow label="Location" value={r.job_location} />
                  <FieldRow label="Eligibility" value={r.eligibility_criteria} />
                  <FieldRow label="Skills" value={(r.skills || []).join(", ")} />

                  <Typography sx={{ fontSize: "13px", fontWeight: 600, mt: 2, mb: 1 }}>
                    Internship Roles &amp; Stipends ({(r.role_offers || []).length})
                  </Typography>
                  {(r.role_offers || []).map((ro) => (
                    <Box key={ro.id} sx={{ p: 1.25, mb: 1, border: "1px solid #e2e8f0", borderRadius: 1, opacity: ro.is_active ? 1 : 0.6 }}>
                      <Box sx={{ display: "flex", justifyContent: "space-between" }}>
                        <Typography sx={{ fontSize: "13px", fontWeight: 600 }}>{ro.role_title}</Typography>
                        <Typography sx={{ fontSize: "12px", color: "#153f74", fontWeight: 600 }}>
                          {ro.stipend_raw || "Not specified"}
                        </Typography>
                      </Box>
                      <Typography sx={{ fontSize: "11px", color: "#64748b" }}>
                        {ro.is_paid === true ? "Paid" : ro.is_paid === false ? "Unpaid" : "Unspecified"} {!ro.is_active && "· Removed"}
                      </Typography>
                    </Box>
                  ))}
                </>
              );
            })()}

            {slug === "training" && (() => {
              const r = data as TrainingRecord;
              return (
                <>
                  <Divider sx={{ my: 2 }} />
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, mb: 1 }}>Training Details</Typography>
                  <FieldRow label="Program Name" value={r.program_name} />
                  <FieldRow label="Category" value={r.training_category} />
                  <FieldRow label="Organiser" value={r.trainer_organization} />
                  <FieldRow label="Mode / Venue" value={r.training_mode || r.venue_platform} />
                  <FieldRow label="Batches" value={(r.batch_labels || []).join(", ")} />
                  <FieldRow label="Departments" value={(r.department_labels || []).join(", ")} />
                  <FieldRow label="Start Date" value={r.start_date} />
                  <FieldRow label="Schedule" value={r.schedule_time} />
                  <FieldRow label="Participants" value={r.target_participants} />
                  <FieldRow label="Topics / Highlights" value={(r.topics_covered || []).join(" · ")} />
                </>
              );
            })()}

            {slug === "infrastructure" && (() => {
              const r = data as InfrastructureRecord;
              return (
                <>
                  <Divider sx={{ my: 2 }} />
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, mb: 1 }}>Infrastructure Details</Typography>
                  <FieldRow label="Title" value={r.notice_title} />
                  <FieldRow label="Category" value={r.infra_category} />
                  <FieldRow label="Venue" value={r.location_venue} />
                  <FieldRow label="Responsible" value={r.responsible_person} />
                  <FieldRow label="Description" value={r.description} />
                  <FieldRow label="Instructions" value={r.instructions} />
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, mt: 2, mb: 1 }}>
                    Requirements ({(r.items || []).length})
                  </Typography>
                  {(r.items || []).map((item) => (
                    <Box key={item.id} sx={{ p: 1.25, mb: 1, border: "1px solid #e2e8f0", borderRadius: 1 }}>
                      <Typography sx={{ fontSize: "13px", fontWeight: 600 }}>{item.category_or_particulars}</Typography>
                      <Typography sx={{ fontSize: "12px", color: "#334155" }}>{item.requirements}</Typography>
                      {item.remarks && <Typography sx={{ fontSize: "11px", color: "#64748b" }}>Remark: {item.remarks}</Typography>}
                    </Box>
                  ))}
                </>
              );
            })()}

            {slug === "duty-chart" && (() => {
              const r = data as DutyChartRecord;
              return (
                <>
                  <Divider sx={{ my: 2 }} />
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, mb: 1 }}>Duty Chart Details</Typography>
                  <FieldRow label="Title" value={r.title} />
                  <FieldRow label="Location" value={r.location} />
                  <FieldRow label="Event Dates" value={(r.event_dates || []).join(", ")} />
                  <FieldRow label="Notes" value={r.notes} />
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, mt: 2, mb: 1 }}>
                    Assignments ({(r.assignments || []).length})
                  </Typography>
                  {(r.assignments || []).map((a) => (
                    <Box key={a.id} sx={{ p: 1.25, mb: 1, border: "1px solid #e2e8f0", borderRadius: 1, opacity: a.is_active ? 1 : 0.6 }}>
                      <Typography sx={{ fontSize: "13px", fontWeight: 600 }}>
                        {a.faculty_name} {a.department_name ? `(${a.department_name})` : ""}
                      </Typography>
                      <Typography sx={{ fontSize: "12px", color: "#334155" }}>
                        {a.duty_date || "TBD"} {a.start_time ? `· ${a.start_time}` : ""} · {a.assigned_responsibility || "General Duty"}
                      </Typography>
                    </Box>
                  ))}
                </>
              );
            })()}

            {/* Audit History */}
            <Divider sx={{ my: 2 }} />
            <Typography sx={{ fontSize: "13px", fontWeight: 600, mb: 1 }}>Historical Audit Trail</Typography>
            {(data.audit_history || []).length === 0 ? (
              <Typography sx={{ fontSize: "12px", color: "#64748b" }}>No audit events recorded yet.</Typography>
            ) : (
              (data.audit_history || []).map((log: { id: number; action: string; version_number: number | null; performed_by_name?: string; performed_by_email: string; timestamp: string }) => (
                <Box key={log.id} sx={{ py: 0.75, borderBottom: "1px solid #f1f5f9", fontSize: "12px" }}>
                  <strong>{log.action}</strong>
                  {log.version_number ? ` (v${log.version_number})` : ""} · {log.performed_by_name || log.performed_by_email || "System"}
                  <div style={{ color: "#64748b", fontSize: "11px" }}>
                    {new Date(log.timestamp).toLocaleString()}
                  </div>
                </Box>
              ))
            )}
          </>
        )}
      </Box>
      <NoticePdfViewerDialog
        open={pdfOpen}
        onClose={() => setPdfOpen(false)}
        slug={slug}
        recordId={recordId}
        title={data?.serial_number ? `${data.serial_number} — ${data.notice_subject}` : data?.notice_subject}
      />
    </Drawer>
  );
};

export default RegisterDetailDrawer;
