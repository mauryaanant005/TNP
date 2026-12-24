import React from "react";
import { Box, Button, Grid, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import {
  NoticeLayoutSpacing,
  NoticeSpacingPreset,
  NOTICE_SPACING_PRESETS,
} from "./placement/placementNoticeRoles";

interface NoticeSpacingControlsProps {
  value: NoticeLayoutSpacing;
  onChange: (next: NoticeLayoutSpacing) => void;
  note?: string;
}

const NoticeSpacingControls: React.FC<NoticeSpacingControlsProps> = ({
  value,
  onChange,
  note = "Use Compact if the notice slightly spills to a second page. The signature and Copy to block always stay together.",
}) => {
  const applyPreset = (
    _e: React.MouseEvent<HTMLElement>,
    val: Exclude<NoticeSpacingPreset, "custom"> | null
  ) => {
    if (!val) return;
    onChange({ preset: val, ...NOTICE_SPACING_PRESETS[val] });
  };

  return (
    <Box
      sx={{
        mb: 3,
        p: 1.5,
        border: "1px solid #cbd5e1",
        borderRadius: 1.5,
        bgcolor: "#f8fafc",
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 1,
          mb: 1.25,
        }}
      >
        <Typography variant="caption" sx={{ fontWeight: 700, color: "#153f74", fontSize: "12px" }}>
          Page Spacing &amp; Signature Fit (Word-style)
        </Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={value.preset === "custom" ? null : value.preset}
          onChange={applyPreset}
          sx={{ bgcolor: "#ffffff" }}
        >
          {(["compact", "standard", "relaxed"] as const).map((p) => (
            <ToggleButton
              key={p}
              value={p}
              sx={{ textTransform: "capitalize", fontSize: "11px", py: 0.25, px: 1.2 }}
            >
              {p}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>

      <Grid container spacing={1.5}>
        <Grid item xs={12} sm={4}>
          <Typography variant="caption" sx={{ color: "#475569", display: "block", mb: 0.5 }}>
            Space between points: <strong>{value.fieldGapPx}px</strong>
          </Typography>
          <Box sx={{ display: "flex", gap: 0.75 }}>
            <Button
              size="small"
              variant="outlined"
              onClick={() =>
                onChange({
                  ...value,
                  preset: "custom",
                  fieldGapPx: Math.max(2, value.fieldGapPx - 1),
                })
              }
              sx={{ minWidth: 34, py: 0.2, fontSize: "13px" }}
            >
              −
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={() =>
                onChange({
                  ...value,
                  preset: "custom",
                  fieldGapPx: Math.min(24, value.fieldGapPx + 1),
                })
              }
              sx={{ minWidth: 34, py: 0.2, fontSize: "13px" }}
            >
              +
            </Button>
          </Box>
        </Grid>

        <Grid item xs={12} sm={4}>
          <Typography variant="caption" sx={{ color: "#475569", display: "block", mb: 0.5 }}>
            Line spacing: <strong>{value.lineHeight.toFixed(2)}</strong>
          </Typography>
          <Box sx={{ display: "flex", gap: 0.75 }}>
            <Button
              size="small"
              variant="outlined"
              onClick={() =>
                onChange({
                  ...value,
                  preset: "custom",
                  lineHeight: Math.max(1.15, Number((value.lineHeight - 0.05).toFixed(2))),
                })
              }
              sx={{ minWidth: 34, py: 0.2, fontSize: "13px" }}
            >
              −
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={() =>
                onChange({
                  ...value,
                  preset: "custom",
                  lineHeight: Math.min(1.9, Number((value.lineHeight + 0.05).toFixed(2))),
                })
              }
              sx={{ minWidth: 34, py: 0.2, fontSize: "13px" }}
            >
              +
            </Button>
          </Box>
        </Grid>

        <Grid item xs={12} sm={4}>
          <Typography variant="caption" sx={{ color: "#475569", display: "block", mb: 0.5 }}>
            Blank lines before signature: <strong>{value.signatureGapLines}</strong>
          </Typography>
          <Box sx={{ display: "flex", gap: 0.75 }}>
            <Button
              size="small"
              variant="outlined"
              onClick={() =>
                onChange({
                  ...value,
                  preset: "custom",
                  signatureGapLines: Math.max(0, value.signatureGapLines - 1),
                })
              }
              sx={{ minWidth: 34, py: 0.2, fontSize: "12px" }}
            >
              − Line
            </Button>
            <Button
              size="small"
              variant="outlined"
              onClick={() =>
                onChange({
                  ...value,
                  preset: "custom",
                  signatureGapLines: Math.min(12, value.signatureGapLines + 1),
                })
              }
              sx={{ minWidth: 34, py: 0.2, fontSize: "12px" }}
            >
              + Enter
            </Button>
          </Box>
        </Grid>
      </Grid>

      <Typography variant="caption" sx={{ color: "#64748b", display: "block", mt: 0.75, fontSize: "11px" }}>
        {note}
      </Typography>
    </Box>
  );
};

export default NoticeSpacingControls;
