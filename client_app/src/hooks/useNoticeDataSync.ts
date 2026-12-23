import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { buildWebSocketUrl } from "@/lib/api";

export type SyncConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "error"
  | "closed";

export interface NoticeDataSyncEvent {
  type: "notice_data_updated" | "sync_connected" | "pong";
  event_id?: string;
  action?: string;
  category?: string;
  category_slug?: string;
  notice_id?: number;
  record_id?: number;
  status?: string;
  version?: number;
  categories?: string[];
  timestamp?: string;
}

interface UseNoticeDataSyncOptions {
  enabled?: boolean;
  onEvent?: (event: NoticeDataSyncEvent) => void;
}

const MAX_SEEN_EVENT_IDS = 200;
const PING_INTERVAL_MS = 30_000;
const MAX_BACKOFF_MS = 30_000;

/**
 * Permission-aware WebSocket sync hook for Notice Data Management.
 *
 * - Deduplicates repeated `event_id`s and ignores stale `version`s per `notice_id`.
 * - Performs targeted TanStack Query invalidation for the affected category only.
 * - Reconnects automatically with exponential backoff and exposes sync status.
 */
export function useNoticeDataSync(options: UseNoticeDataSyncOptions = {}) {
  const { enabled = true, onEvent } = options;
  const queryClient = useQueryClient();
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const [connectionState, setConnectionState] = useState<SyncConnectionState>(
    enabled ? "connecting" : "closed"
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [subscribedCategories, setSubscribedCategories] = useState<string[]>([]);

  const seenEventIdsRef = useRef<string[]>([]);
  const latestVersionByNoticeRef = useRef<Map<number, number>>(new Map());

  useEffect(() => {
    if (!enabled || typeof window === "undefined") {
      setConnectionState("closed");
      return;
    }

    let cancelled = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempt = 0;

    const clearTimers = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (cancelled) return;
      const delay = Math.min(1000 * Math.pow(2, attempt), MAX_BACKOFF_MS);
      attempt += 1;
      setConnectionState("reconnecting");
      reconnectTimer = window.setTimeout(connect, delay);
    };

    const handleSyncEvent = (event: NoticeDataSyncEvent) => {
      if (event.type === "sync_connected") {
        setSubscribedCategories(event.categories || []);
        setLastSyncedAt(event.timestamp || new Date().toISOString());
        setLastError(null);
        return;
      }
      if (event.type === "pong") {
        return;
      }
      if (event.type !== "notice_data_updated") {
        return;
      }

      // Deduplicate by event_id
      if (event.event_id) {
        if (seenEventIdsRef.current.includes(event.event_id)) {
          return;
        }
        seenEventIdsRef.current.push(event.event_id);
        if (seenEventIdsRef.current.length > MAX_SEEN_EVENT_IDS) {
          seenEventIdsRef.current.shift();
        }
      }

      // Ignore stale version events for the same notice
      if (typeof event.notice_id === "number" && typeof event.version === "number") {
        const prevVer = latestVersionByNoticeRef.current.get(event.notice_id) ?? 0;
        if (event.version < prevVer) {
          return;
        }
        latestVersionByNoticeRef.current.set(event.notice_id, event.version);
      }

      setLastSyncedAt(event.timestamp || new Date().toISOString());
      setLastError(null);

      // Targeted invalidation — never broad full-app refetch
      const slug = event.category_slug;
      queryClient.invalidateQueries({ queryKey: ["notice-data", "overview"] });
      queryClient.invalidateQueries({ queryKey: ["notice-data", "sync-logs"] });
      queryClient.invalidateQueries({ queryKey: ["notice-data", "audit-history"] });
      if (slug) {
        queryClient.invalidateQueries({ queryKey: ["notice-data", "register", slug] });
        queryClient.invalidateQueries({ queryKey: ["notice-data", "analytics", slug] });
      }

      onEventRef.current?.(event);
    };

    const connect = () => {
      if (cancelled) return;
      clearTimers();
      setConnectionState(attempt === 0 ? "connecting" : "reconnecting");

      try {
        socket = new WebSocket(buildWebSocketUrl("/ws/notice-data/"));
      } catch {
        setConnectionState("error");
        setLastError("Unable to open live sync connection.");
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        setConnectionState("connected");
        setLastError(null);
        pingTimer = window.setInterval(() => {
          if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: "ping" }));
          }
        }, PING_INTERVAL_MS);
      };

      socket.onmessage = (msg) => {
        if (cancelled) return;
        try {
          const parsed = JSON.parse(msg.data) as NoticeDataSyncEvent;
          handleSyncEvent(parsed);
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onerror = () => {
        if (cancelled) return;
        setConnectionState("error");
        setLastError("Real-time sync interrupted. Reconnecting...");
      };

      socket.onclose = (ev) => {
        if (cancelled) return;
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        // Auth failure (4401 / 4403) should not hammer reconnects
        if (ev.code === 4401 || ev.code === 4403) {
          setConnectionState("error");
          setLastError("Unauthorized for live notice data sync.");
          return;
        }
        scheduleReconnect();
      };
    };

    connect();

    return () => {
      cancelled = true;
      clearTimers();
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        socket.close();
      }
      setConnectionState("closed");
    };
  }, [enabled, queryClient]);

  return {
    connectionState,
    isConnected: connectionState === "connected",
    lastSyncedAt,
    lastError,
    subscribedCategories,
  };
}
