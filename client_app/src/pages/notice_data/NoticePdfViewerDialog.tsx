import React, { useEffect, useState } from "react";
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Typography,
} from "@mui/material";
import { Download, ExternalLink, X } from "lucide-react";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { RegisterSlug } from "./types";

function parseDownloadFilename(contentDisposition?: string, fallback = "tcet_notice.pdf"): string {
  if (!contentDisposition) return fallback;
  const m = contentDisposition.match(/filename="?([^";]+)"?/i);
  return m?.[1]?.trim() || fallback;
}

export async function downloadStoredNoticePdf(
  slug: RegisterSlug,
  recordId: number,
  fallbackFilename?: string
): Promise<void> {
  const res = await api.get(`/api/notice-data/registers/${slug}/${recordId}/pdf/`, {
    responseType: "blob",
  });
  const cd = res.headers?.["content-disposition"] as string | undefined;
  const filename = parseDownloadFilename(cd, fallbackFilename || `tcet_notice_${recordId}.pdf`);
  const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

interface NoticePdfViewerDialogProps {
  open: boolean;
  onClose: () => void;
  slug: RegisterSlug;
  recordId: number | null;
  title?: string;
}

const NoticePdfViewerDialog: React.FC<NoticePdfViewerDialogProps> = ({
  open,
  onClose,
  slug,
  recordId,
  title,
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!open || recordId === null) {
      return;
    }
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);
    setBlobUrl(null);

    api
      .get(`/api/notice-data/registers/${slug}/${recordId}/pdf/?inline=1`, {
        responseType: "blob",
      })
      .then((res) => {
        if (!active) return;
        createdUrl = window.URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
        setBlobUrl(createdUrl);
      })
      .catch(() => {
        if (!active) return;
        setError("Could not load stored Notice PDF copy.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) {
        window.URL.revokeObjectURL(createdUrl);
      }
    };
  }, [open, slug, recordId]);

  const handleDownload = async () => {
    if (recordId === null) return;
    try {
      setDownloading(true);
      await downloadStoredNoticePdf(slug, recordId, title ? `${title.replace(/\s+/g, "_")}.pdf` : undefined);
    } catch {
      toast.error("Failed to download Notice PDF.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 1.5,
          py: 1.5,
          px: 2.5,
          borderBottom: "1px solid #e2e8f0",
          bgcolor: "#f8fafc",
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: "15px", fontWeight: 600, color: "#0f172a" }} noWrap>
            {title || "Digital Notice PDF Copy"}
          </Typography>
          <Typography sx={{ fontSize: "12px", color: "#64748b" }}>
            Stored digital copy from Notice Register Book
          </Typography>
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0 }}>
          {blobUrl && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<ExternalLink size={14} />}
              onClick={() => window.open(blobUrl, "_blank", "noopener,noreferrer")}
              sx={{ textTransform: "none", fontSize: "12px", borderColor: "#cbd5e1", color: "#1e293b" }}
            >
              Open Tab
            </Button>
          )}
          <Button
            size="small"
            variant="contained"
            startIcon={<Download size={14} />}
            disabled={downloading || recordId === null}
            onClick={handleDownload}
            sx={{ textTransform: "none", fontSize: "12px", bgcolor: "#153f74", "&:hover": { bgcolor: "#0f2f57" } }}
          >
            {downloading ? "Downloading..." : "Download PDF"}
          </Button>
          <IconButton onClick={onClose} size="small" aria-label="Close PDF viewer">
            <X size={18} />
          </IconButton>
        </Box>
      </DialogTitle>
      <DialogContent sx={{ p: 0, bgcolor: "#f1f5f9", minHeight: "74vh", display: "flex", flexDirection: "column" }}>
        {loading && (
          <Box sx={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1.5, py: 8 }}>
            <CircularProgress size={28} sx={{ color: "#153f74" }} />
            <Typography sx={{ fontSize: "13px", color: "#475569" }}>Loading stored Notice PDF...</Typography>
          </Box>
        )}
        {!loading && error && (
          <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", py: 8 }}>
            <Typography sx={{ fontSize: "13px", color: "#991b1b" }}>{error}</Typography>
          </Box>
        )}
        {!loading && !error && blobUrl && (
          <iframe
            src={blobUrl}
            title={title || "Notice PDF Preview"}
            style={{ width: "100%", height: "76vh", border: "none", backgroundColor: "#ffffff" }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};

export default NoticePdfViewerDialog;
