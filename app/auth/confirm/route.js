// /auth/confirm — server-side email-link confirmation (SSR token_hash
// flow). This replaces the old client-page PKCE exchange for email
// links. The magic-link email template links here with
// ?token_hash=...&type=email, and verifyOtp() needs NO code verifier
// from the initiating browser, so a link requested in one
// browser/device works when opened in any other — the exact failure
// the dashboard/tutor hit ("PKCE code verifier not found in storage").
//
// The session is written to cookies by the @supabase/ssr server
// client, then we redirect to the requested page (default /dashboard).
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "../../../lib/supabase-server";

const OTP_TYPES = new Set([
  "email",
  "magiclink",
  "signup",
  "invite",
  "recovery",
  "email_change",
  "email_change_current",
  "email_change_new",
]);

function safeNext(value, origin) {
  if (!value) return "/dashboard";
  try {
    if (value.startsWith("/")) {
      return value.startsWith("//") ? "/dashboard" : value;
    }
    const url = new URL(value);
    if (url.origin === origin) return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    // fall through to default
  }
  return "/dashboard";
}

// Public origin for redirects. Behind a proxy (Cloud Run), request.url
// carries the container's own origin (0.0.0.0:8080); the public origin is
// in the forwarded headers. On Vercel the forwarded host is also set, so
// this is correct on both hosts. (Phase 3 migration fix, Dec 7, 2026 —
// replicated from the dashboard's fixed auth routes.)
function publicOrigin(request) {
  const fwdHost = request.headers.get("x-forwarded-host");
  if (fwdHost) {
    const proto = request.headers.get("x-forwarded-proto") || "https";
    return `${proto}://${fwdHost}`;
  }
  return new URL(request.url).origin;
}

function loginError(request, message) {
  const url = new URL("/login", publicOrigin(request));
  url.searchParams.set("error", message);
  return NextResponse.redirect(url);
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const origin = publicOrigin(request);
  const tokenHash = searchParams.get("token_hash");
  const rawType = searchParams.get("type");
  const type = OTP_TYPES.has(rawType) ? rawType : "email";
  const next = safeNext(searchParams.get("next"), origin);

  if (!tokenHash) {
    return loginError(request, "Sign-in link is missing its token. Please request a new magic link.");
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return loginError(request, "Sign-in is not configured.");
  }

  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) {
    return loginError(request, `Sign-in failed: ${error.message}`);
  }

  return NextResponse.redirect(new URL(next, origin));
}

export const dynamic = "force-dynamic";
