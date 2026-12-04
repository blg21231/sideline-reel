import { createBrowserClient } from "@supabase/ssr";

// Browser client (@supabase/ssr, cookie-based) — anon key only, used
// solely for Supabase Auth (sign-in/up, magic link, Google OAuth,
// session). Cookie storage is what lets the server-side /auth/confirm
// and /auth/callback route handlers' session be visible here after
// redirect (the plain supabase-js client's localStorage storage could
// not see it). All product data flows through the standalone backend
// with the session JWT (see lib/api.js). No service-role key exists
// in this app. Fallbacks keep static prerendering from crashing if
// env is absent at build time; in the browser the real NEXT_PUBLIC_
// values are inlined.
export const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co",
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key"
);
