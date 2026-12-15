import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  Typography,
  Chip,
  CircularProgress,
  Paper,
  Divider,
  IconButton,
} from "@mui/material";
import { FileText, X, Trash2, ArrowRight, Clock, Plus } from "lucide-react";
import { api } from "@/lib/api";
import { getCookie } from "@/utils";
import toast from "react-hot-toast";

export interface DraftItem {
  id: number | string;
  sr_no: string;
  subject: string;
  batch?: string;
  company_name?: string;
  date?: string;
  updated_at: string;
}

interface SavedDraftsModalProps {
  open: boolean;
  onClose: () => void;
  onSelectDraft: (draftId: any) => void;
  onNewNotice: () => void;
  noticeType?: "Placement" | "Internship" | "Training" | "Infrastructure" | "Duty Chart";
  title?: string;
  subtitle?: string;
  /** Optional externally managed drafts (used by Infrastructure localStorage & Duty Chart API) */
  externalDrafts?: DraftItem[];
  externalLoading?: boolean;
  onDeleteExternalDraft?: (e: React.MouseEvent, id: number | string) => void;
}

const DEFAULT_TITLES: Record<NonNullable<SavedDraftsModalProps["noticeType"]>, string> = {
  Placement: "Saved Placement Notice Drafts",
  Internship: "Saved Internship Notice Drafts",
  Training: "Saved Training Notice Drafts",
  Infrastructure: "Saved Infrastructure Drafts",
  "Duty Chart": "Saved Duty Chart Drafts",
};

const SavedDraftsModal: React.FC<SavedDraftsModalProps> = ({
  open,
  onClose,
  onSelectDraft,
  onNewNotice,
  noticeType = "Placement",
  title,
  subtitle = "Private work-in-progress notice drafts",
  externalDrafts,
  externalLoading = false,
  onDeleteExternalDraft,
}) => {
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | string | null>(null);

  const isExternal = externalDrafts !== undefined;
  const activeDrafts = isExternal ? externalDrafts : drafts;
  const activeLoading = isExternal ? externalLoading : loading;
  const modalTitle = title || DEFAULT_TITLES[noticeType];

  const fetchDrafts = () => {
    if (isExternal) return;
    setLoading(true);
    setFetchError(null);
    const params = noticeType === "Placement" ? {} : { type: noticeType };
    api
      .get("/api/staff/placement-notices/drafts/", { params })
      .then((res) => {
        setDrafts(res.data || []);
      })
      .catch((err) => {
        console.error("Error fetching drafts:", err);
        setDrafts([]);
        setFetchError(
          err?.response?.data?.error ||
            err?.response?.data?.detail ||
            "Failed to load saved drafts."
        );
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (open && !isExternal) {
      fetchDrafts();
    }
  }, [open, noticeType, isExternal]);

  const handleDeleteDraft = async (e: React.MouseEvent, id: number | string) => {
    e.stopPropagation();
    if (deletingId !== null) return;

    if (onDeleteExternalDraft) {
      onDeleteExternalDraft(e, id);
      return;
    }
    if (!window.confirm("Are you sure you want to delete this notice draft?")) return;

    setDeletingId(id);
    try {
      const csrfToken = getCookie("csrftoken");
      const query = noticeType ? `?type=${encodeURIComponent(noticeType)}` : "";
      await api.delete(`/api/staff/placement-notices/drafts/${id}/${query}`, {
        headers: { "X-CSRFToken": csrfToken || "" },
      });
      toast.success("Draft deleted successfully.");
      setDrafts((prev) => prev.filter((item) => item.id !== id));
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 404) {
        toast.error("Draft no longer exists.");
        setDrafts((prev) => prev.filter((item) => item.id !== id));
      } else {
        toast.error(
          err?.response?.data?.error ||
            err?.response?.data?.detail ||
            "Failed to delete draft."
        );
      }
    } finally {
      setDeletingId(null);
    }
  };

  const formatUpdatedTime = (raw: string) => {
    const parsed = new Date(raw);
    if (isNaN(parsed.getTime())) return raw || "Recently";
    return parsed.toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const canDelete = !isExternal || Boolean(onDeleteExternalDraft);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogTitle sx={{ m: 0, p: 2.5, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
          <Box
            sx={{
              width: 36,
              height: 36,
              borderRadius: "8px",
              bgcolor: "#fef3c7",
              color: "#d97706",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <FileText size={20} />
          </Box>
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700, fontSize: "18px", color: "#0f172a" }}>
              {modalTitle}
            </Typography>
            <Typography variant="caption" sx={{ color: "#64748b" }}>
              {subtitle}
            </Typography>
          </Box>
        </Box>
        <IconButton onClick={onClose} size="small">
          <X size={18} />
        </IconButton>
      </DialogTitle>

      <Divider />

      <DialogContent sx={{ p: 2.5 }}>
        {activeLoading ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 5, gap: 1.5 }}>
            <CircularProgress size={24} />
            <Typography variant="body2" sx={{ color: "#64748b" }}>
              Loading drafts...
            </Typography>
          </Box>
        ) : fetchError && !isExternal ? (
          <Box sx={{ textAlign: "center", py: 4 }}>
            <Typography variant="body2" sx={{ color: "#dc2626", mb: 2 }}>
              {fetchError}
            </Typography>
            <Button variant="outlined" size="small" onClick={fetchDrafts} sx={{ textTransform: "none", borderRadius: 2 }}>
              Retry
            </Button>
          </Box>
        ) : activeDrafts.length === 0 ? (
          <Box sx={{ textAlign: "center", py: 4 }}>
            <Typography variant="body1" sx={{ color: "#64748b", mb: 2 }}>
              No saved drafts found.
            </Typography>
            <Button
              variant="contained"
              color="primary"
              startIcon={<Plus size={16} />}
              onClick={() => {
                onNewNotice();
                onClose();
              }}
              sx={{ textTransform: "none", borderRadius: 2 }}
            >
              Start New Notice
            </Button>
          </Box>
        ) : (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, maxHeight: 380, overflowY: "auto" }}>
            {activeDrafts.map((d) => {
              const updatedStr = formatUpdatedTime(d.updated_at);

              return (
                <Paper
                  key={d.id}
                  elevation={0}
                  onClick={() => {
                    onSelectDraft(d.id);
                    onClose();
                  }}
                  sx={{
                    p: 2,
                    borderRadius: 2,
                    border: "1px solid #e2e8f0",
                    bgcolor: "#ffffff",
                    cursor: "pointer",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    transition: "all 0.15s ease",
                    "&:hover": {
                      borderColor: "#3b82f6",
                      bgcolor: "#f8fafc",
                    },
                  }}
                >
                  <Box sx={{ flex: 1, pr: 2 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
                      <Chip
                        label={d.sr_no || `Draft #${d.id}`}
                        size="small"
                        sx={{ height: 20, fontSize: "10px", bgcolor: "#f1f5f9", fontWeight: 600 }}
                      />
                      {d.batch && (
                        <Chip
                          label={`Batch ${d.batch}`}
                          size="small"
                          sx={{ height: 20, fontSize: "10px", bgcolor: "#eff6ff", color: "#1d4ed8" }}
                        />
                      )}
                    </Box>
                    <Typography variant="subtitle2" sx={{ fontWeight: 600, color: "#1e293b", mb: 0.5 }}>
                      {d.subject || "Untitled Draft"}
                    </Typography>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, color: "#94a3b8", fontSize: "11px" }}>
                      <Clock size={12} />
                      <span>Last saved: {updatedStr}</span>
                    </Box>
                  </Box>

                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    {canDelete && (
                      <IconButton
                        size="small"
                        color="error"
                        disabled={deletingId === d.id}
                        onClick={(e) => handleDeleteDraft(e, d.id)}
                        title="Delete draft"
                      >
                        <Trash2 size={16} />
                      </IconButton>
                    )}
                    <Button
                      size="small"
                      variant="outlined"
                      endIcon={<ArrowRight size={14} />}
                      sx={{ textTransform: "none", fontSize: "12px", borderRadius: 1.5 }}
                    >
                      Resume
                    </Button>
                  </Box>
                </Paper>
              );
            })}
          </Box>
        )}
      </DialogContent>

      <DialogActions sx={{ p: 2, justifyContent: "space-between" }}>
        <Button
          startIcon={<Plus size={16} />}
          onClick={() => {
            onNewNotice();
            onClose();
          }}
          sx={{ textTransform: "none" }}
        >
          New Notice
        </Button>
        <Button onClick={onClose} sx={{ textTransform: "none" }}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default SavedDraftsModal;
