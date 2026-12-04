// /auth/callback — server-side route handler for code-based flows
// (Google OAuth / PKCE). The code is exchanged for a session ON THE
// SERVER via the @supabase/ssr server client, which reads the
// code-verifier cookie (set by the @supabase/ssr browser client when
// the OAuth flow started) and writes the session cookies. This
// supersedes the old client page, whose browser-side exchange failed
// whenever the flow crossed browsers.
//
// Email magic links no longer come here — they use /auth/confirm
// (token_hash + verifyOtp, no verifier needed). If a token_hash does
// show up here we verify it the same way, for robustness.
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "../../../lib/supabase-server";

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

function loginError(request, message) {
  const url = new URL("/login", request.url);
  url.searchParams.set("error", message);
  return NextResponse.redirect(url);
}

export async function GET(request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const next = safeNext(searchParams.get("next"), origin);

  const providerError =
    searchParams.get("error_description") || searchParams.get("error");
  if (providerError) {
    return loginError(request, `Sign-in failed: ${providerError}`);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return loginError(request, "Sign-in is not configured.");
  }

  try {
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) throw error;
    } else if (tokenHash) {
      const type = searchParams.get("type") || "email";
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (error) throw error;
    } else {
      return loginError(
        request,
        "Sign-in link was invalid or expired. Please try again."
      );
    }
  } catch (e) {
    return loginError(request, `Sign-in failed: ${e.message}`);
  }

  return NextResponse.redirect(new URL(next, request.url));
}

export const dynamic = "force-dynamic";
