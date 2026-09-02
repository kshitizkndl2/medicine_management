import type { AuthResponse } from "../types";

const BASE = import.meta.env.VITE_API_URL ?? "/api";
let token: string | null = null;
let refreshing: Promise<AuthResponse> | null = null;

export function setAccessToken(value: string | null) { token = value; }

async function parseError(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (typeof data.detail === "string") return new Error(data.detail);
  if (Array.isArray(data.detail)) return new Error("Please check the entered information.");
  return new Error(`Request failed (${response.status})`);
}

export async function refreshSession(): Promise<AuthResponse> {
  if (!refreshing) {
    refreshing = fetch(`${BASE}/auth/refresh`, { method: "POST", credentials: "include" })
      .then(async (r) => { if (!r.ok) throw await parseError(r); return r.json(); })
      .then((data: AuthResponse) => { token = data.access_token; return data; })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

export async function api<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${BASE}${path}`, { ...init, headers, credentials: "include" });
  if (response.status === 401 && retry && path !== "/auth/login" && path !== "/auth/refresh") {
    await refreshSession();
    return api<T>(path, init, false);
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  return response.json();
}
