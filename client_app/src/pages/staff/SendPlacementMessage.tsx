/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  Divider,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  TextField,
  Typography,
} from "@mui/material";
import { ArrowLeft, RotateCcw, Send } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import toast from "react-hot-toast";
import { api } from "@/lib/api";

interface CompanyHeaderInfo {
  name?: string;
  batch?: string;
  domain?: string;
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

export default function SendPlacementMessage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const companyId = searchParams.get("id") || "";

  const [companyInfo, setCompanyInfo] = useState<CompanyHeaderInfo>({});
  const [title, setTitle] = useState("");
  const [sendTo, setSendTo] = useState<"registered" | "eligible" | "">("");
  const [content, setContent] = useState("");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!companyId) return;
    let cancelled = false;
    api
      .get(`/api/staff/placement/company/${companyId}/`)
      .then((res) => {
        if (!cancelled && res.data) {
          setCompanyInfo({
            name: res.data.name,
            batch: res.data.batch,
            domain: res.data.domain,
          });
        }
      })
      .catch(() => {
        // Non-blocking: header falls back gracefully when company metadata isn't loaded
      });
    return () => {
      cancelled = true;
    };
  }, [companyId]);

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    if (!companyId) {
      const msg = "Missing company ID. Go back and select a company.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    if (!title.trim()) {
      const msg = "Notification title is required.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    if (!sendTo) {
      const msg = "Please choose a target audience.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    if (!content.trim()) {
      const msg = "Message content cannot be empty.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    setSending(true);
    try {
      const res = await api.post(
        `/api/staff/placement/company/send_notifications/${companyId}/`,
        {
          title: title.trim(),
          sendTo,
          content: content.trim(),
        }
      );
      if (res.status === 201 || res.status === 200) {
        const count = res.data?.recipients_count;
        toast.success(
          typeof count === "number"
            ? `Notifications sent to ${count} student${count === 1 ? "" : "s"}.`
            : "Notifications sent successfully."
        );
        setTitle("");
        setSendTo("");
        setContent("");
      } else {
        toast.error("Failed to send notifications.");
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        "Failed to send notifications.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSending(false);
    }
  };

  return (
    <Container maxWidth="md" sx={{ py: 3, px: { xs: 1.5, sm: 2.5 } }}>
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
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1.5,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
          <Button
            variant="outlined"
            size="small"
            startIcon={<ArrowLeft size={15} />}
            onClick={() => navigate("/staff/placement_companies")}
            sx={outlineButtonSx}
          >
            Back
          </Button>
          <Typography variant="h6" sx={{ fontWeight: 700, color: "#18181b" }}>
            Send Placement Notification
            {companyInfo.name ? ` — ${companyInfo.name}` : ""}
          </Typography>
        </Box>

        {companyInfo.batch && (
          <Chip
            label={`Batch ${companyInfo.batch}`}
            size="small"
            sx={{
              bgcolor: "#f4f4f5",
              color: "#18181b",
              fontWeight: 600,
              border: "1px solid #e4e4e7",
            }}
          />
        )}
      </Paper>

      {errorMsg && (
        <Alert
          severity="error"
          onClose={() => setErrorMsg("")}
          sx={{ mb: 2.5, borderRadius: 2 }}
        >
          {errorMsg}
        </Alert>
      )}

      <Paper
        component="form"
        onSubmit={handleSendNotification}
        elevation={0}
        sx={{
          p: { xs: 2, sm: 3 },
          borderRadius: 2,
          border: "1px solid #e4e4e7",
          bgcolor: "#ffffff",
        }}
      >
        <Typography
          variant="subtitle2"
          sx={{ fontWeight: 700, color: "#18181b", mb: 2 }}
        >
          Message Details
        </Typography>

        <Grid container spacing={2.5}>
          <Grid item xs={12} sm={7}>
            <TextField
              label="Notification Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              fullWidth
              size="small"
              required
              placeholder="e.g. Shortlist Update / Interview Schedule"
            />
          </Grid>

          <Grid item xs={12} sm={5}>
            <FormControl fullWidth size="small" required>
              <InputLabel>Send To</InputLabel>
              <Select
                label="Send To"
                value={sendTo}
                onChange={(e) =>
                  setSendTo(e.target.value as "registered" | "eligible" | "")
                }
              >
                <MenuItem value="registered">Registered Students</MenuItem>
                <MenuItem value="eligible">Eligible Students</MenuItem>
              </Select>
            </FormControl>
          </Grid>

          <Grid item xs={12}>
            <TextField
              label="Message Content"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              fullWidth
              multiline
              rows={6}
              required
              placeholder="Write instructions, interview reporting time, or drive updates for students..."
              sx={{
                "& textarea": {
                  border: "none !important",
                  outline: "none !important",
                  boxShadow: "none !important",
                },
              }}
            />
          </Grid>
        </Grid>

        <Divider sx={{ my: 2.5 }} />

        <Box
          sx={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 1.5,
            flexWrap: "wrap",
          }}
        >
          <Button
            type="button"
            variant="outlined"
            startIcon={<RotateCcw size={15} />}
            disabled={sending}
            onClick={() => {
              setTitle("");
              setSendTo("");
              setContent("");
              setErrorMsg("");
            }}
            sx={outlineButtonSx}
          >
            Clear
          </Button>
          <Button
            type="submit"
            variant="outlined"
            disabled={sending}
            startIcon={
              sending ? (
                <CircularProgress size={15} color="inherit" />
              ) : (
                <Send size={15} />
              )
            }
            sx={{ ...outlineButtonSx, px: 3 }}
          >
            {sending ? "Sending..." : "Send Notification"}
          </Button>
        </Box>
      </Paper>
    </Container>
  );
}
