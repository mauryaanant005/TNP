import axios from "axios";
import { SERVER_URL } from "@/constant";

// Centralized API client. The frontend (served by Nginx at the apex domain)
// and the Django API (served at api.<domain>) are separate origins in
// production, so every backend call needs an absolute base URL and
// `credentials: "include"` to send/receive the session + CSRF cookies
// cross-origin. SERVER_URL is "" in local dev (Vite's dev-server proxy
// handles same-origin relative requests instead).

const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS", "TRACE"]);

export function getCookie(name: string): string | null {
  if (typeof document === "undefined" || !document.cookie) {
    return null;
  }
  const cookies = document.cookie.split(";");
  for (let i = 0; i < cookies.length; i++) {
    const cookie = cookies[i].trim();
    if (cookie.substring(0, name.length + 1) === `${name}=`) {
      return decodeURIComponent(cookie.substring(name.length + 1));
    }
  }
  return null;
}

export const api = axios.create({
  baseURL: SERVER_URL,
  withCredentials: true,
});

// Axios skips built-in XSRF headers on cross-origin requests (e.g. apex domain
// calling api.<domain>), so attach X-CSRFToken explicitly on unsafe methods.
api.interceptors.request.use((config) => {
  const method = (config.method || "GET").toUpperCase();
  if (!SAFE_HTTP_METHODS.has(method)) {
    const csrfToken = getCookie("csrftoken");
    if (csrfToken) {
      config.headers = config.headers ?? {};
      if (!config.headers["X-CSRFToken"] && !config.headers["x-csrftoken"]) {
        config.headers["X-CSRFToken"] = csrfToken;
      }
    }
  }
  return config;
});

export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method || "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (!SAFE_HTTP_METHODS.has(method) && !headers.has("X-CSRFToken")) {
    const csrfToken = getCookie("csrftoken");
    if (csrfToken) {
      headers.set("X-CSRFToken", csrfToken);
    }
  }
  return fetch(`${SERVER_URL}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
}

// DRF now paginates every list endpoint by default (T-15), so a list response
// is `{count, next, previous, results}` rather than a bare array. Endpoints
// that are plain APIViews still return an array, and older callers were
// written against that shape, so this accepts both.
//
// It only reads the first page. That is correct for the small, filtered lists
// it is used on; anything that can exceed PAGE_SIZE (50) needs real pagination
// UI, not this helper.
export function toList<T = unknown>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === "object" && Array.isArray((data as { results?: unknown }).results)) {
    return (data as { results: T[] }).results;
  }
  return [];
}

// Resolves a media file path (e.g. "/media/offer_letters/abc.pdf") to the full API server URL.
export function getMediaUrl(path?: string | null): string {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${SERVER_URL}${cleanPath}`;
}

export function buildWebSocketUrl(path: string): string {
  if (SERVER_URL) {
    const apiUrl = new URL(SERVER_URL);
    const wsProtocol = apiUrl.protocol === "https:" ? "wss:" : "ws:";
    return `${wsProtocol}//${apiUrl.host}${path}`;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${path}`;
}
