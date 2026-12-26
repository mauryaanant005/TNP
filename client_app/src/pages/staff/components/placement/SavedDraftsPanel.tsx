import React, { useCallback, useEffect, useState } from "react";
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  Paper,
  Typography,
} from "@mui/material";
import { ArrowRight, FileText, RefreshCw, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { getCookie } from "@/utils";
import { DraftItem } from "./SavedDraftsModal";

interface SavedDraftsPanelProps {
  noticeType: "Placement" | "Internship" | "Training" | "Infrastructure";
  activeDraftId: number | null;
  refreshTrigger?: number;
  onSelectDraft: (draftId: number) => void;
  onDeletedDraft?: (draftId: number) => void;
  /** Optional externally managed drafts list (for callers that already fetch drafts for a modal). */
  externalDrafts?: DraftItem[];
  externalLoading?: boolean;
  onRefreshExternal?: () => void;
  onDeleteExternal?: (e: React.MouseEvent, id: number | string) => void;
}

const PANEL_LABELS: Record<SavedDraftsPanelProps["noticeType"], { title: string; empty: string; untitled: string }> = {
  Placement: {
    title: "Saved Placement Drafts",
    empty: "No saved placement notice drafts yet. Save a draft to see it listed here.",
    untitled: "Untitled Placement Notice",
  },
  Internship: {
    title: "Saved Internship Drafts",
    empty: "No saved internship notice drafts yet. Save a draft to see it listed here.",
    untitled: "Untitled Internship Notice",
  },
  Training: {
    title: "Saved Training Drafts",
    empty: "No saved training notice drafts yet. Save a draft to see it listed here.",
    untitled: "Untitled Training Notice",
  },
  Infrastructure: {
    title: "Saved Infrastructure Drafts",
    empty: "No saved infrastructure notice drafts yet. Save a draft to see it listed here.",
    untitled: "Untitled Infrastructure Notice",
  },
};

const SavedDraftsPanel: React.FC<SavedDraftsPanelProps> = ({
  noticeType,
  activeDraftId,
  refreshTrigger = 0,
  onSelectDraft,
  onDeletedDraft,
  externalDrafts,
  externalLoading = false,
  onRefreshExternal,
  onDeleteExternal,
}) => {
  const [internalDrafts, setInternalDrafts] = useState<DraftItem[]>([]);
  const [internalLoading, setInternalLoading] = useState(false);

  const isExternal = externalDrafts !== undefined;
  const drafts = isExternal ? externalDrafts : internalDrafts;
  const loading = isExternal ? externalLoading : internalLoading;
  const copy = PANEL_LABELS[noticeType];

  const fetchDrafts = useCallback(async () => {
    if (isExternal) {
      onRefreshExternal?.();
      return;
    }
    setInternalLoading(true);
    try {
      const params = noticeType === "Placement" ? { type: "Placement" } : { type: noticeType };
      const res = await api.get("/api/staff/placement-notices/drafts/", { params });
      setInternalDrafts(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error(`Error fetching ${noticeType} drafts:`, err);
      setInternalDrafts([]);
    } finally {
      setInternalLoading(false);
    }
  }, [isExternal, noticeType, onRefreshExternal]);

  useEffect(() => {
    if (!isExternal) {
      fetchDrafts();
    }
  }, [isExternal, fetchDrafts, refreshTrigger]);

  const handleDelete = async (e: React.MouseEvent, rawId: number | string) => {
    e.stopPropagation();
    if (isExternal && onDeleteExternal) {
      onDeleteExternal(e, rawId);
      return;
    }
    const id = Number(rawId);
    if (!window.confirm(`Are you sure you want to delete this ${noticeType.toLowerCase()} notice draft?`)) {
      return;
    }
    try {
      const csrfToken = getCookie("csrftoken");
      await api.delete(`/api/staff/placement-notices/drafts/${id}/`, {
        params: { type: noticeType },
        headers: { "X-CSRFToken": csrfToken || "" },
      });
      setInternalDrafts((prev) => prev.filter((item) => Number(item.id) !== id));
      onDeletedDraft?.(id);
      toast.success(`${noticeType} draft deleted successfully.`);
    } catch (err: unknown) {
      const apiErr = err as { response?: { data?: { error?: string; detail?: string } } };
      toast.error(
        apiErr?.response?.data?.error ||
          apiErr?.response?.data?.detail ||
          "Failed to delete draft."
      );
    }
  };

  return (
    <Paper
      elevation={0}
      sx={{
        p: 2.5,
        mb: 3,
        borderRadius: 3,
        border: "1px solid #e2e8f0",
        bgcolor: "#ffffff",
        boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
      }}
    >
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 1.5, flexWrap: "wrap", gap: 1 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <FileText size={18} color="#2563eb" />
          <Typography variant="subtitle1" sx={{ fontWeight: 700, color: "#0f172a" }}>
            {copy.title} ({drafts.length})
          </Typography>
        </Box>
        <Button
          size="small"
          variant="outlined"
          startIcon={<RefreshCw size={14} />}
          onClick={fetchDrafts}
          disabled={loading}
          sx={{ textTransform: "none", borderRadius: 2 }}
        >
          Refresh Drafts
        </Button>
      </Box>

      {loading ? (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, py: 2 }}>
          <CircularProgress size={18} />
          <Typography variant="body2" sx={{ color: "#64748b" }}>
            Loading saved {noticeType.toLowerCase()} drafts...
          </Typography>
        </Box>
      ) : drafts.length === 0 ? (
        <Typography variant="body2" sx={{ color: "#64748b", py: 1 }}>
          {copy.empty}
        </Typography>
      ) : (
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(auto-fill, minmax(300px, 1fr))" }, gap: 1.5 }}>
          {drafts.map((d) => {
            const idNum = Number(d.id);
            const isActive = activeDraftId === idNum;
            return (
              <Paper
                key={d.id}
                elevation={0}
                onClick={() => onSelectDraft(idNum)}
                sx={{
                  p: 1.75,
                  borderRadius: 2,
                  border: isActive ? "1.5px solid #2563eb" : "1px solid #e2e8f0",
                  bgcolor: isActive ? "#eff6ff" : "#f8fafc",
                  cursor: "pointer",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 1,
                  "&:hover": { borderColor: "#3b82f6", bgcolor: "#f1f5f9" },
                }}
              >
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mb: 0.5, flexWrap: "wrap" }}>
                    <Chip
                      label={d.sr_no || `Draft #${d.id}`}
                      size="small"
                      sx={{ height: 20, fontSize: "11px", fontWeight: 600, bgcolor: "#dbeafe", color: "#1d4ed8" }}
                    />
                    {isActive && (
                      <Chip
                        label="Editing"
                        size="small"
                        color="primary"
                        sx={{ height: 20, fontSize: "11px", fontWeight: 600 }}
                      />
                    )}
                  </Box>
                  <Typography variant="body2" noWrap sx={{ fontWeight: 700, color: "#0f172a" }}>
                    {d.subject || d.company_name || copy.untitled}
                  </Typography>
                  <Typography variant="caption" sx={{ color: "#64748b" }}>
                    Date: {d.date || "N/A"}
                  </Typography>
                </Box>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <IconButton
                    size="small"
                    color="error"
                    onClick={(e) => handleDelete(e, d.id)}
                    title="Delete draft"
                  >
                    <Trash2 size={15} />
                  </IconButton>
                  <ArrowRight size={16} color="#2563eb" />
                </Box>
              </Paper>
            );
          })}
        </Box>
      )}
    </Paper>
  );
};

export default SavedDraftsPanel;
