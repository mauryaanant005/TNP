import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import toast from "react-hot-toast";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  Paper,
  Skeleton,
  Typography,
} from "@mui/material";
import {
  ArrowLeft,
  Calendar,
  Download,
  Edit3,
  Trash2,
  User as UserIcon,
  Users,
} from "lucide-react";
import { SERVER_URL } from "@/constant";
import { api } from "@/lib/api";
import {
  CATEGORY_LABEL_MAP,
  NotificationItem,
  PRIMARY_NAVY,
  PRIMARY_NAVY_HOVER,
  formatAudienceSummary,
} from "./notification-constants";

const fetchNotificationDetail = async (
  id: string,
  fromSent: boolean
): Promise<NotificationItem> => {
  const response = await api.get<NotificationItem>(`/api/notifications/${id}/`);
  if (!fromSent && !response.data.is_read) {
    api.patch(`/api/notifications/${id}/mark-read/`).catch(() => {
      // Non-critical if GET already marked it read
    });
  }
  return response.data;
};

const NotificationDetail = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const fromSent =
    (location.state as { fromTab?: string } | null)?.fromTab === "sent";
  const backPath = fromSent ? "/notifications?tab=sent" : "/notifications";

  const {
    data: notification,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["notification-detail", id, fromSent ? "sent" : "inbox"],
    queryFn: () => fetchNotificationDetail(id!, fromSent),
    enabled: Boolean(id),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await api.delete(`/api/notifications/${id}/`);
    },
    onSuccess: () => {
      toast.success("Notification deleted successfully.");
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["notifications-unread-count"] });
      navigate("/notifications?tab=sent");
    },
    onError: (err: unknown) => {
      const errData = (err as { response?: { data?: { error?: string; detail?: string } } })
        ?.response?.data;
      toast.error(
        errData?.error || errData?.detail || "Failed to delete notification."
      );
    },
  });

  const handleBack = () => {
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
    queryClient.invalidateQueries({ queryKey: ["notifications-unread-count"] });
    navigate(backPath);
  };

  const canModify = Boolean(notification?.is_creator);

  const fileUrl = notification?.files
    ? notification.files.startsWith("http")
      ? notification.files
      : `${SERVER_URL}${notification.files.startsWith("/") ? "" : "/"}${notification.files}`
    : null;

  const extractPortalActionPath = (msg?: string): string | null => {
    if (!msg) return null;
    const match = msg.match(
      /(\/student\/(?:internship|placement)\/registration\/[A-Za-z0-9\-]+)/
    );
    return match ? match[1] : null;
  };

  const renderMessageWithLinks = (msg: string) => {
    const parts = msg.split(
      /(https?:\/\/[^\s]+|\/student\/(?:internship|placement)\/registration\/[A-Za-z0-9\-]+)/g
    );
    return parts.map((part, idx) => {
      if (part.startsWith("/student/")) {
        return (
          <Link
            key={idx}
            to={part}
            style={{
              color: "#153f74",
              fontWeight: 600,
              textDecoration: "underline",
            }}
          >
            {part}
          </Link>
        );
      }
      if (/^https?:\/\//.test(part)) {
        return (
          <a
            key={idx}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: "#153f74",
              fontWeight: 600,
              textDecoration: "underline",
            }}
          >
            {part}
          </a>
        );
      }
      return <span key={idx}>{part}</span>;
    });
  };

  const portalActionPath = extractPortalActionPath(notification?.message);

  return (
    <Box
      sx={{
        width: "100%",
        maxWidth: "900px",
        mx: "auto",
        px: { xs: 1, sm: 2 },
        py: { xs: 1, sm: 2 },
        boxSizing: "border-box",
      }}
    >
      <Paper
        elevation={0}
        sx={{
          p: { xs: 2, sm: 3, md: 4 },
          borderRadius: "18px",
          backgroundColor: "#ffffff",
          color: "#0f172a",
          border: "1px solid #e2e8f0",
          boxShadow: "0 8px 24px rgba(15, 23, 42, 0.06)",
          width: "100%",
          boxSizing: "border-box",
        }}
      >
        {/* Top Action Bar */}
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1.5,
            mb: 3,
          }}
        >
          <Button
            variant="outlined"
            startIcon={<ArrowLeft size={16} />}
            onClick={handleBack}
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

          {canModify && notification && (
            <Box sx={{ display: "flex", gap: 1 }}>
              <Button
                variant="outlined"
                startIcon={<Edit3 size={16} />}
                onClick={() => navigate(`/notifications/edit/${notification.id}`)}
                sx={{
                  textTransform: "none",
                  fontWeight: 600,
                  borderColor: "#bfdbfe",
                  color: PRIMARY_NAVY,
                  borderRadius: "10px",
                  "&:hover": {
                    borderColor: PRIMARY_NAVY,
                    backgroundColor: "#eff6ff",
                  },
                }}
              >
                Edit
              </Button>
              <Button
                variant="outlined"
                color="error"
                startIcon={<Trash2 size={16} />}
                onClick={() => setConfirmDeleteOpen(true)}
                sx={{
                  textTransform: "none",
                  fontWeight: 600,
                  borderRadius: "10px",
                }}
              >
                Delete
              </Button>
            </Box>
          )}
        </Box>

        {isLoading && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <Skeleton variant="text" width="70%" height={40} />
            <Skeleton variant="text" width="40%" height={24} />
            <Skeleton variant="rounded" height={160} />
          </Box>
        )}

        {isError && (
          <Alert severity="error" sx={{ borderRadius: "10px" }}>
            Notification not found or you no longer have access to view it.
          </Alert>
        )}

        {!isLoading && !isError && notification && (
          <>
            <Box
              sx={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 1,
                mb: 1.5,
              }}
            >
              <Chip
                label={CATEGORY_LABEL_MAP[notification.category] || notification.category}
                size="small"
                sx={{
                  backgroundColor: "#eff6ff",
                  color: PRIMARY_NAVY,
                  fontWeight: 700,
                  border: "1px solid #bfdbfe",
                }}
              />
              <Chip
                icon={<Users size={14} />}
                label={formatAudienceSummary(notification)}
                size="small"
                variant="outlined"
                sx={{ fontWeight: 500, color: "#475569" }}
              />
            </Box>

            <Typography
              variant="h5"
              sx={{ fontWeight: 700, color: "#0f172a", wordBreak: "break-word" }}
            >
              {notification.title}
            </Typography>

            <Box
              sx={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 2.5,
                mt: 1.5,
                color: "#64748b",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <UserIcon size={15} />
                <Typography variant="body2">
                  Sent by <strong>{notification.creator_name || "T&P Office"}</strong>
                </Typography>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <Calendar size={15} />
                <Typography variant="body2">
                  {new Date(notification.created_at).toLocaleString()}
                </Typography>
              </Box>
            </Box>

            <Divider sx={{ my: 2.5 }} />

            <Typography
              variant="body1"
              sx={{
                color: "#1e293b",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                lineHeight: 1.75,
              }}
            >
              {renderMessageWithLinks(notification.message)}
            </Typography>

            {portalActionPath && !canModify && (
              <Box sx={{ mt: 2.5 }}>
                <Button
                  component={Link}
                  to={portalActionPath}
                  variant="outlined"
                  sx={{
                    borderColor: "#cbd5e1",
                    color: "#0f172a",
                    bgcolor: "#ffffff",
                    "&:hover": { bgcolor: "#f8fafc", borderColor: "#94a3b8" },
                    textTransform: "none",
                    fontWeight: 600,
                    borderRadius: 1.5,
                  }}
                >
                  Open Registration Form
                </Button>
              </Box>
            )}

            {fileUrl && (
              <Box
                sx={{
                  mt: 3,
                  p: 2,
                  borderRadius: "12px",
                  backgroundColor: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 1.5,
                }}
              >
                <Typography variant="body2" sx={{ fontWeight: 600, color: "#334155" }}>
                  Attached File:{" "}
                  {decodeURIComponent(fileUrl.split("?")[0].split("/").pop() || "File")}
                </Typography>
                <Button
                  component="a"
                  href={fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download
                  variant="contained"
                  size="small"
                  startIcon={<Download size={16} />}
                  sx={{
                    backgroundColor: PRIMARY_NAVY,
                    textTransform: "none",
                    fontWeight: 600,
                    boxShadow: "none",
                    "&:hover": {
                      backgroundColor: PRIMARY_NAVY_HOVER,
                    },
                  }}
                >
                  Download Attachment
                </Button>
              </Box>
            )}
          </>
        )}
      </Paper>

      <Dialog
        open={confirmDeleteOpen}
        onClose={() => !deleteMutation.isPending && setConfirmDeleteOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 700, color: "#0f172a" }}>
          Delete Notification?
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to delete this notification? This action cannot
            be undone and will remove it for all recipients.
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button
            onClick={() => setConfirmDeleteOpen(false)}
            disabled={deleteMutation.isPending}
            sx={{ textTransform: "none", color: "#475569" }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            disabled={deleteMutation.isPending}
            onClick={() => deleteMutation.mutate()}
            sx={{ textTransform: "none", fontWeight: 600 }}
          >
            {deleteMutation.isPending ? "Deleting..." : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default NotificationDetail;
