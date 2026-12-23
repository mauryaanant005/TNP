import React, { useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogContent,
  IconButton,
  Tooltip,
  Typography,
} from "@mui/material";
import { AlertTriangle, Maximize2, Minus, Plus, Printer, Save, Send, X } from "lucide-react";
import A4Preview from "./A4Preview";

export interface QualityChecklistItem {
  label: string;
  critical: boolean;
}

/**
 * Shared missing-field validation alert list matching Placement's exact
 * Alert styling, icon, and positioning.
 */
export const NoticeQualityAlerts: React.FC<{ items: QualityChecklistItem[] }> = ({
  items,
}) => {
  if (items.length === 0) return null;
  return (
    <Box sx={{ mb: 3 }}>
      {items.map((item, idx) => (
        <Alert
          key={idx}
          severity={item.critical ? "error" : "warning"}
          icon={<AlertTriangle size={16} />}
          sx={{ mb: 1, py: 0.5, borderRadius: 2, fontSize: "12px" }}
        >
          {item.label}
        </Alert>
      ))}
    </Box>
  );
};

/**
 * Enforces genuine A4 portrait (210mm x 297mm) page dimensions across all
 * Notice Management tabs when printing or exporting to PDF via react-to-print.
 */
export const A4_PRINT_PAGE_STYLE = `
  @page {
    size: A4 portrait;
    margin: 0 !important;
  }
  @media print {
    html,
    body {
      width: 210mm !important;
      height: auto !important;
      margin: 0 !important;
      padding: 0 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .a4-preview-stage {
      width: auto !important;
      height: auto !important;
    }
    .a4-preview-sheet {
      transform: none !important;
      width: 210mm !important;
    }
    .main-notice,
    .dc-document-container {
      width: 210mm !important;
      box-sizing: border-box !important;
      margin: 0 auto !important;
      border: none !important;
      box-shadow: none !important;
    }
  }
`;

interface LiveInstitutionalPreviewProps {
  saving?: boolean;
  saveLabel?: string;
  publishing?: boolean;
  publishLabel?: string;
  neutralButtons?: boolean;
  onSaveDraft: () => void;
  onPublish?: () => void;
  onPrint: () => void;
  children: React.ReactNode;
}

/**
 * Shared Live Preview container used across Placement, Internship, Training,
 * Infrastructure, and Duty Chart tabs in Notice Management.
 */
const LiveInstitutionalPreview: React.FC<LiveInstitutionalPreviewProps> = ({
  saving = false,
  saveLabel = "Save Draft",
  publishing = false,
  publishLabel = "Publish",
  neutralButtons = false,
  onSaveDraft,
  onPublish,
  onPrint,
  children,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [zoom, setZoom] = useState(100);

  const handleZoomOut = () => setZoom((z) => Math.max(70, z - 15));
  const handleZoomIn = () => setZoom((z) => Math.min(160, z + 15));
  const handleZoomReset = () => setZoom(100);

  return (
    <>
      <Box
        sx={{
          position: { xs: "static", md: "sticky" },
          top: { md: 12 },
          display: "flex",
          flexDirection: "column",
          bgcolor: "#f1f5f9",
          border: "1px solid #cbd5e1",
          p: 1,
          borderRadius: 2,
          maxHeight: { xs: "none", md: "calc(100dvh - 24px)" },
        }}
      >
        {/* Compact Preview Header */}
        <Box
          sx={{
            width: "100%",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            mb: 1,
            px: 0.5,
            flexWrap: "wrap",
            gap: 0.75,
          }}
        >
          <Typography
            variant="subtitle2"
            sx={{
              fontWeight: 700,
              fontSize: "13px",
              color: "#0f172a",
            }}
          >
            Live Preview
          </Typography>

          <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
            {/* Zoom Controls (-, 100%, +) */}
            <Box
              sx={{
                display: "inline-flex",
                alignItems: "center",
                bgcolor: "#ffffff",
                border: "1px solid #cbd5e1",
                borderRadius: 1.5,
                overflow: "hidden",
              }}
            >
              <Tooltip title="Zoom out">
                <span>
                  <IconButton
                    size="small"
                    onClick={handleZoomOut}
                    disabled={zoom <= 70}
                    aria-label="Zoom out"
                    sx={{ borderRadius: 0, p: 0.45, color: "#334155" }}
                  >
                    <Minus size={13} />
                  </IconButton>
                </span>
              </Tooltip>
              <Button
                size="small"
                onClick={handleZoomReset}
                title="Reset zoom to 100%"
                sx={{
                  minWidth: 44,
                  px: 0.5,
                  py: 0.25,
                  fontSize: "11px",
                  fontWeight: 600,
                  color: "#1e293b",
                  borderLeft: "1px solid #e2e8f0",
                  borderRight: "1px solid #e2e8f0",
                  borderRadius: 0,
                  textTransform: "none",
                }}
              >
                {zoom}%
              </Button>
              <Tooltip title="Zoom in">
                <span>
                  <IconButton
                    size="small"
                    onClick={handleZoomIn}
                    disabled={zoom >= 160}
                    aria-label="Zoom in"
                    sx={{ borderRadius: 0, p: 0.45, color: "#334155" }}
                  >
                    <Plus size={13} />
                  </IconButton>
                </span>
              </Tooltip>
            </Box>

            <Button
              size="small"
              variant="outlined"
              startIcon={
                saving ? <CircularProgress size={13} color="inherit" /> : <Save size={13} />
              }
              onClick={onSaveDraft}
              disabled={saving}
              sx={{
                bgcolor: "#ffffff",
                color: "#334155",
                borderColor: "#cbd5e1",
                "&:hover": {
                  bgcolor: "#f8fafc",
                  borderColor: "#94a3b8",
                },
                textTransform: "none",
                fontSize: "12px",
                fontWeight: 600,
                borderRadius: 1.5,
                py: 0.35,
                px: 1.1,
              }}
            >
              {saveLabel}
            </Button>

            {onPublish && (
              <Button
                size="small"
                variant="contained"
                startIcon={
                  publishing ? <CircularProgress size={13} color="inherit" /> : <Send size={13} />
                }
                onClick={onPublish}
                disabled={saving || publishing}
                sx={{
                  bgcolor: "#153f74",
                  "&:hover": { bgcolor: "#0f2f57" },
                  textTransform: "none",
                  fontSize: "12px",
                  fontWeight: 600,
                  borderRadius: 1.5,
                  boxShadow: "none",
                  py: 0.35,
                  px: 1.1,
                }}
              >
                {publishing ? "Publishing..." : publishLabel}
              </Button>
            )}

            <Button
              size="small"
              variant={neutralButtons ? "outlined" : "contained"}
              startIcon={<Printer size={13} />}
              onClick={onPrint}
              sx={
                neutralButtons
                  ? {
                      bgcolor: "#ffffff",
                      color: "#334155",
                      borderColor: "#cbd5e1",
                      "&:hover": {
                        bgcolor: "#f8fafc",
                        borderColor: "#94a3b8",
                      },
                      textTransform: "none",
                      fontSize: "12px",
                      fontWeight: 600,
                      borderRadius: 1.5,
                      boxShadow: "none",
                      py: 0.35,
                      px: 1.1,
                    }
                  : {
                      bgcolor: "#2563eb",
                      "&:hover": { bgcolor: "#1d4ed8" },
                      textTransform: "none",
                      fontSize: "12px",
                      fontWeight: 600,
                      borderRadius: 1.5,
                      boxShadow: "none",
                      py: 0.35,
                      px: 1.1,
                    }
              }
            >
              Print / Save PDF
            </Button>

            <Tooltip title="Full-screen preview">
              <IconButton
                size="small"
                onClick={() => setExpanded(true)}
                aria-label="Full-screen preview"
                sx={{
                  bgcolor: "#ffffff",
                  border: "1px solid #cbd5e1",
                  borderRadius: 1.5,
                  color: "#334155",
                  p: 0.5,
                  "&:hover": { bgcolor: "#f8fafc", borderColor: "#94a3b8" },
                }}
              >
                <Maximize2 size={13} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>

        {/* Fit by width, allow independent vertical scrolling inside viewport */}
        <A4Preview zoom={zoom} maxHeight="calc(100dvh - 82px)">
          {children}
        </A4Preview>
      </Box>

      {/* Full-Screen Preview Modal */}
      <Dialog
        open={expanded}
        onClose={() => setExpanded(false)}
        fullScreen
        PaperProps={{ sx: { bgcolor: "#f1f5f9" } }}
      >
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            px: 2.5,
            py: 1.25,
            bgcolor: "#ffffff",
            borderBottom: "1px solid #e2e8f0",
            position: "sticky",
            top: 0,
            zIndex: 10,
          }}
        >
          <Typography variant="subtitle1" sx={{ fontWeight: 700, color: "#0f172a" }}>
            Live Preview — A4 Document
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Button
              size="small"
              variant={neutralButtons ? "outlined" : "contained"}
              startIcon={<Printer size={14} />}
              onClick={onPrint}
              sx={
                neutralButtons
                  ? {
                      bgcolor: "#ffffff",
                      color: "#334155",
                      borderColor: "#cbd5e1",
                      "&:hover": {
                        bgcolor: "#f8fafc",
                        borderColor: "#94a3b8",
                      },
                      textTransform: "none",
                      borderRadius: 1.5,
                      boxShadow: "none",
                    }
                  : {
                      bgcolor: "#2563eb",
                      "&:hover": { bgcolor: "#1d4ed8" },
                      textTransform: "none",
                      borderRadius: 1.5,
                      boxShadow: "none",
                    }
              }
            >
              Print / Save PDF
            </Button>
            <IconButton
              onClick={() => setExpanded(false)}
              aria-label="Close full-screen preview"
              size="small"
              sx={{ color: "#475569" }}
            >
              <X size={18} />
            </IconButton>
          </Box>
        </Box>
        <DialogContent sx={{ py: 3, px: { xs: 1.5, sm: 3 }, display: "flex", justifyContent: "center" }}>
          <Box sx={{ width: "100%", maxWidth: "820px" }}>
            <A4Preview>{children}</A4Preview>
          </Box>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default LiveInstitutionalPreview;
