import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router";
import { useAtomValue } from "jotai";
import toast from "react-hot-toast";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Skeleton,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import {
  Bell,
  Edit3,
  Eye,
  Inbox,
  Paperclip,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { authAtom } from "@/authAtom";
import { api, buildWebSocketUrl } from "@/lib/api";
import {
  CATEGORY_LABEL_MAP,
  CATEGORY_OPTIONS,
  NotificationItem,
  PRIMARY_NAVY,
  PRIMARY_NAVY_HOVER,
  canCreateNotification,
  formatAudienceSummary,
} from "./notification-constants";

type ActiveTab = "inbox" | "sent";

const fetchNotifications = async (
  tab: ActiveTab,
  category: string,
  readFilter: string
): Promise<NotificationItem[]> => {
  const params: Record<string, string> = {};
  if (tab === "sent") {
    params.sent = "true";
  }
  if (category) {
    params.category = category;
  }
  if (tab === "inbox" && readFilter) {
    params.is_read = readFilter;
  }

  const response = await api.get("/api/notifications/", { params });
  return Array.isArray(response.data) ? response.data : response.data?.results ?? [];
};

const NotificationSkeleton = () => (
  <Stack spacing={2}>
    {[1, 2, 3].map((item) => (
      <Skeleton
        key={item}
        variant="rounded"
        height={118}
        sx={{ borderRadius: "12px" }}
      />
    ))}
  </Stack>
);

const NotificationList = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const authUser = useAtomValue(authAtom);
  const [searchParams, setSearchParams] = useSearchParams();

  const canCreate = canCreateNotification(authUser?.role);
  const initialTab: ActiveTab =
    canCreate && searchParams.get("tab") === "sent" ? "sent" : "inbox";

  const [activeTab, setActiveTab] = useState<ActiveTab>(initialTab);
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [readFilter, setReadFilter] = useState<string>("");
  const [deleteTarget, setDeleteTarget] = useState<NotificationItem | null>(null);

  useEffect(() => {
    const paramTab = searchParams.get("tab");
    if (canCreate && paramTab === "sent") {
      setActiveTab("sent");
    } else {
      setActiveTab("inbox");
    }
  }, [canCreate, searchParams]);

  const {
    data: notifications = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: [
      "notifications",
      authUser?.email || "",
      authUser?.role || "",
      activeTab,
      selectedCategory,
      readFilter,
    ],
    queryFn: () => fetchNotifications(activeTab, selectedCategory, readFilter),
  });

  useEffect(() => {
    const socket = new WebSocket(buildWebSocketUrl("/ws/notifications/"));
    socket.onmessage = () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["notifications-unread-count"] });
    };
    return () => {
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close();
      }
    };
  }, [queryClient]);

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/api/notifications/${id}/`);
    },
    onSuccess: () => {
      toast.success("Notification deleted successfully.");
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["notifications-unread-count"] });
    },
    onError: (err: unknown) => {
      const errorData = (err as { response?: { data?: { error?: string; detail?: string } } })
        ?.response?.data;
      toast.error(
        errorData?.error || errorData?.detail || "Failed to delete notification."
      );
    },
  });

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications]
  );

  const handleTabChange = (_: unknown, nextTab: ActiveTab) => {
    setActiveTab(nextTab);
    if (nextTab === "sent") {
      setSearchParams({ tab: "sent" });
    } else {
      setSearchParams({});
    }
  };

  const handleOpenDetail = (item: NotificationItem) => {
    navigate(`/notifications/${item.id}`, {
      state: { fromTab: activeTab },
    });
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
    queryClient.invalidateQueries({ queryKey: ["notifications-unread-count"] });
  };

  const isOwner = (item: NotificationItem): boolean =>
    Boolean(item.is_creator);

  return (
    <Box
      sx={{
        width: "100%",
        maxWidth: "980px",
        mx: "auto",
        px: { xs: 1, sm: 2 },
        py: { xs: 1, sm: 2 },
        boxSizing: "border-box",
        overflowX: "hidden",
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
          overflow: "hidden",
        }}
      >
        {/* Header */}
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
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0 }}>
            <Box
              sx={{
                width: 42,
                height: 42,
                borderRadius: "12px",
                backgroundColor: "#eff6ff",
                color: PRIMARY_NAVY,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Bell size={22} />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                <Typography
                  variant="h5"
                  sx={{ fontWeight: 700, color: PRIMARY_NAVY, lineHeight: 1.2 }}
                >
                  Notifications
                </Typography>
                {activeTab === "inbox" && unreadCount > 0 && (
                  <Chip
                    label={`${unreadCount} Unread`}
                    size="small"
                    sx={{
                      backgroundColor: "#eff6ff",
                      color: PRIMARY_NAVY,
                      fontWeight: 700,
                      border: "1px solid #bfdbfe",
                    }}
                  />
                )}
              </Box>
              <Typography variant="body2" sx={{ color: "#64748b", mt: 0.25 }}>
                {activeTab === "sent"
                  ? "View, edit, or delete notifications you have sent."
                  : "Showing notifications from up to 30 days prior to joining and newer."}
              </Typography>
            </Box>
          </Box>

          {canCreate && (
            <Button
              variant="contained"
              startIcon={<Plus size={18} />}
              onClick={() => navigate("/notifications/create")}
              sx={{
                backgroundColor: PRIMARY_NAVY,
                color: "#ffffff",
                textTransform: "none",
                fontWeight: 600,
                px: 2.5,
                py: 1,
                borderRadius: "10px",
                boxShadow: "none",
                "&:hover": {
                  backgroundColor: PRIMARY_NAVY_HOVER,
                  boxShadow: "0 4px 12px rgba(21, 63, 116, 0.22)",
                },
              }}
            >
              Create Notification
            </Button>
          )}
        </Box>

        {/* Creator Tabs + Filters */}
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 2,
            mt: 2,
            mb: 3,
          }}
        >
          {canCreate ? (
            <Tabs
              value={activeTab}
              onChange={handleTabChange}
              sx={{
                minHeight: 40,
                "& .MuiTabs-indicator": {
                  backgroundColor: PRIMARY_NAVY,
                  height: 3,
                  borderRadius: "3px 3px 0 0",
                },
              }}
            >
              <Tab
                value="inbox"
                icon={<Inbox size={16} />}
                iconPosition="start"
                label="Inbox"
                sx={{
                  textTransform: "none",
                  fontWeight: 600,
                  minHeight: 40,
                  color: "#475569",
                  "&.Mui-selected": { color: PRIMARY_NAVY },
                }}
              />
              <Tab
                value="sent"
                icon={<Send size={16} />}
                iconPosition="start"
                label="Sent by Me"
                sx={{
                  textTransform: "none",
                  fontWeight: 600,
                  minHeight: 40,
                  color: "#475569",
                  "&.Mui-selected": { color: PRIMARY_NAVY },
                }}
              />
            </Tabs>
          ) : (
            <Box />
          )}

          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 1.5,
              width: { xs: "100%", sm: "auto" },
            }}
          >
            <FormControl size="small" sx={{ minWidth: { xs: "100%", sm: 180 } }}>
              <InputLabel id="category-filter-label">Category</InputLabel>
              <Select
                labelId="category-filter-label"
                value={selectedCategory}
                label="Category"
                onChange={(e) => setSelectedCategory(e.target.value)}
              >
                <MenuItem value="">All Categories</MenuItem>
                {CATEGORY_OPTIONS.map((cat) => (
                  <MenuItem key={cat.value} value={cat.value}>
                    {cat.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            {activeTab === "inbox" && (
              <FormControl size="small" sx={{ minWidth: { xs: "100%", sm: 150 } }}>
                <InputLabel id="read-filter-label">Status</InputLabel>
                <Select
                  labelId="read-filter-label"
                  value={readFilter}
                  label="Status"
                  onChange={(e) => setReadFilter(e.target.value)}
                >
                  <MenuItem value="">All</MenuItem>
                  <MenuItem value="false">Unread Only</MenuItem>
                  <MenuItem value="true">Read Only</MenuItem>
                </Select>
              </FormControl>
            )}
          </Box>
        </Box>

        {/* Body */}
        {isLoading && <NotificationSkeleton />}

        {isError && (
          <Alert severity="error" sx={{ borderRadius: "10px" }}>
            Failed to load notifications. Please refresh and try again.
          </Alert>
        )}

        {!isLoading && !isError && notifications.length === 0 && (
          <Box
            sx={{
              textAlign: "center",
              py: 6,
              px: 2,
              borderRadius: "14px",
              backgroundColor: "#f8fafc",
              border: "1px dashed #cbd5e1",
            }}
          >
            <Bell size={40} color="#94a3b8" />
            <Typography variant="h6" sx={{ mt: 1.5, fontWeight: 600, color: "#334155" }}>
              {activeTab === "sent" ? "No sent notifications yet" : "No notifications found"}
            </Typography>
            <Typography variant="body2" sx={{ color: "#64748b", mt: 0.5 }}>
              {selectedCategory || readFilter
                ? "Try clearing your filters to see other notifications."
                : activeTab === "sent"
                ? "Notifications you create will appear here so you can edit or delete them."
                : "You are all caught up."}
            </Typography>
          </Box>
        )}

        {!isLoading && !isError && notifications.length > 0 && (
          <Stack spacing={2}>
            {notifications.map((notification) => {
              const creatorOwned = isOwner(notification);
              const showUnread = activeTab === "inbox" && !notification.is_read;

              return (
                <Card
                  key={notification.id}
                  variant="outlined"
                  sx={{
                    borderRadius: "14px",
                    borderColor: showUnread ? "#93c5fd" : "#e2e8f0",
                    borderLeft: showUnread ? `4px solid ${PRIMARY_NAVY}` : "1px solid #e2e8f0",
                    backgroundColor: showUnread ? "#f8fbff" : "#ffffff",
                    transition: "box-shadow 0.2s ease, border-color 0.2s ease",
                    width: "100%",
                    boxSizing: "border-box",
                    overflow: "hidden",
                    "&:hover": {
                      borderColor: "#93c5fd",
                      boxShadow: "0 4px 14px rgba(21, 63, 116, 0.08)",
                    },
                  }}
                >
                  <CardContent sx={{ p: { xs: 2, sm: 2.5 }, "&:last-child": { pb: { xs: 2, sm: 2.5 } } }}>
                    {/* Title + Status Row */}
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "flex-start",
                        justifyContent: "space-between",
                        gap: 1.5,
                        flexWrap: "wrap",
                      }}
                    >
                      <Box
                        onClick={() => handleOpenDetail(notification)}
                        sx={{
                          minWidth: 0,
                          flex: "1 1 260px",
                          cursor: "pointer",
                        }}
                      >
                        <Typography
                          variant="subtitle1"
                          sx={{
                            fontWeight: 700,
                            color: "#0f172a",
                            wordBreak: "break-word",
                            "&:hover": { color: PRIMARY_NAVY, textDecoration: "underline" },
                          }}
                        >
                          {notification.title}
                        </Typography>
                      </Box>

                      <Box
                        sx={{
                          display: "flex",
                          alignItems: "center",
                          gap: 1,
                          flexShrink: 0,
                          flexWrap: "wrap",
                        }}
                      >
                        <Chip
                          label={CATEGORY_LABEL_MAP[notification.category] || notification.category}
                          size="small"
                          sx={{
                            backgroundColor: "#f1f5f9",
                            color: "#334155",
                            fontWeight: 600,
                          }}
                        />
                        {showUnread && (
                          <Chip
                            label="Unread"
                            size="small"
                            sx={{
                              backgroundColor: PRIMARY_NAVY,
                              color: "#ffffff",
                              fontWeight: 600,
                            }}
                          />
                        )}
                      </Box>
                    </Box>

                    {/* Message Preview */}
                    <Typography
                      variant="body2"
                      onClick={() => handleOpenDetail(notification)}
                      sx={{
                        mt: 1,
                        color: "#475569",
                        cursor: "pointer",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                        wordBreak: "break-word",
                      }}
                    >
                      {notification.message}
                    </Typography>

                    {/* Footer Meta + Actions */}
                    <Box
                      sx={{
                        mt: 2,
                        pt: 1.5,
                        borderTop: "1px solid #f1f5f9",
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 1.5,
                      }}
                    >
                      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5, minWidth: 0 }}>
                        <Typography variant="caption" sx={{ color: "#475569", fontWeight: 500 }}>
                          {activeTab === "sent"
                            ? `Audience: ${formatAudienceSummary(notification)}`
                            : `From: ${notification.creator_name || "T&P Office"}`}
                        </Typography>
                        <Typography variant="caption" sx={{ color: "#64748b" }}>
                          {new Date(notification.created_at).toLocaleString()}
                        </Typography>
                        {notification.files && (
                          <Chip
                            icon={<Paperclip size={13} />}
                            label="Attachment"
                            size="small"
                            variant="outlined"
                            sx={{ height: 24, fontSize: "0.75rem" }}
                          />
                        )}
                      </Box>

                      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0 }}>
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<Eye size={14} />}
                          onClick={() => handleOpenDetail(notification)}
                          sx={{
                            textTransform: "none",
                            fontWeight: 600,
                            borderColor: "#cbd5e1",
                            color: "#334155",
                            "&:hover": {
                              borderColor: PRIMARY_NAVY,
                              color: PRIMARY_NAVY,
                              backgroundColor: "#f8fafc",
                            },
                          }}
                        >
                          View
                        </Button>

                        {creatorOwned && (
                          <>
                            <Button
                              size="small"
                              variant="outlined"
                              startIcon={<Edit3 size={14} />}
                              onClick={() =>
                                navigate(`/notifications/edit/${notification.id}`, {
                                  state: { fromTab: activeTab },
                                })
                              }
                              sx={{
                                textTransform: "none",
                                fontWeight: 600,
                                borderColor: "#bfdbfe",
                                color: PRIMARY_NAVY,
                                "&:hover": {
                                  borderColor: PRIMARY_NAVY,
                                  backgroundColor: "#eff6ff",
                                },
                              }}
                            >
                              Edit
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              color="error"
                              startIcon={<Trash2 size={14} />}
                              onClick={() => setDeleteTarget(notification)}
                              sx={{ textTransform: "none", fontWeight: 600 }}
                            >
                              Delete
                            </Button>
                          </>
                        )}
                      </Box>
                    </Box>
                  </CardContent>
                </Card>
              );
            })}
          </Stack>
        )}
      </Paper>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleteMutation.isPending && setDeleteTarget(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 700, color: "#0f172a" }}>
          Delete Notification?
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to delete{" "}
            <strong>&ldquo;{deleteTarget?.title}&rdquo;</strong>? This action cannot
            be undone and will remove it for all recipients.
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button
            onClick={() => setDeleteTarget(null)}
            disabled={deleteMutation.isPending}
            sx={{ textTransform: "none", color: "#475569" }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            disabled={deleteMutation.isPending}
            onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            sx={{ textTransform: "none", fontWeight: 600 }}
          >
            {deleteMutation.isPending ? "Deleting..." : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default NotificationList;
