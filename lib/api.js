import { supabase } from "./supabase";

export const BACKEND = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8787";

// Every call in this module is HARD-BOUNDED. A fetch (or a session
// read) that stalls used to park the caller forever: promises that
// never settle never reject, so retry logic downstream could never
// engage — on Dec 7, 2026 a stalled first advance call froze the
// upload page on a bare status sentence while the job sat unmoved
// server-side. Timeouts turn a stall into an ordinary, retryable
// error.
function timeoutError(what, ms) {
  const e = new Error(`${what} timed out after ${Math.round(ms / 1000)}s`);
  e.code = "TIMEOUT";
  return e;
}

async function token(timeoutMs = 8000) {
  const read = supabase.auth
    .getSession()
    .then(({ data }) => data.session?.access_token || null)
    .catch(() => null);
  return Promise.race([
    read,
    new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

// Authenticated call to the standalone backend with the user's JWT.
export async function api(path, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 30000;
  const t = await token();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`${BACKEND}${path}`, {
      method: opts.method || "GET",
      headers: {
        "Content-Type": "application/json",
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
      signal: ctl.signal,
    });
  } catch (e) {
    if (e?.name === "AbortError") throw timeoutError(`request to ${path}`, timeoutMs);
    throw e;
  } finally {
    clearTimeout(timer);
  }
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
