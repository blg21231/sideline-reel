import { supabase } from "./supabase";

export const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8787";

async function token() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token || null;
}

// Authenticated call to the standalone backend with the user's JWT.
export async function api(path, opts = {}) {
  const t = await token();
  const res = await fetch(`${BACKEND}${path}`, {
    method: opts.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    cache: "no-store",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(json.error || `request failed: ${res.status}`);
    e.status = res.status;
    e.code = json.code || null; // e.g. UPGRADE_REQUIRED on tier limits
    throw e;
  }
  return json;
}

// Public call (gallery, published reels) — no auth header.
export async function apiPublic(path) {
  const res = await fetch(`${BACKEND}${path}`, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `request failed: ${res.status}`);
  return json;
}

export function fmtTime(t) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
