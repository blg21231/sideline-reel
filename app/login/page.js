"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState("signin"); // signin | signup | magic
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const done = () => router.push("/dashboard");

  // Surface errors bounced back by the server-side /auth/confirm and
  // /auth/callback route handlers (?error=...).
  useEffect(() => {
    const e = new URLSearchParams(window.location.search).get("error");
    if (e) setErr(e);
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setErr(""); setMsg(""); setBusy(true);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/confirm` },
        });
        if (error) throw error;
        if (data.session) return done();
        setMsg("Account created — check your email to confirm, then sign in.");
        setMode("signin");
      } else if (mode === "magic") {
        const { error } = await supabase.auth.signInWithOtp({
          email,
          // Server-side token_hash confirm — the emailed link carries
          // no PKCE verifier dependency, so it works in any browser.
          options: { emailRedirectTo: `${window.location.origin}/auth/confirm` },
        });
        if (error) throw error;
        setMsg("Magic link sent — check your email.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        done();
      }
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  // Public demo accounts (seeded, shared, low-stakes by design): the
  // credentials are intentionally shown so anyone can walk the full
  // Free and Premium experiences end to end.
  const demo = async (email, password) => {
    setErr(""); setMsg(""); setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      done();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    setErr(""); setMsg("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      // The shared project's Google provider is enabled (verified
      // Dec 2); surface any real error honestly instead of faking success.
      setErr(`Google sign-in failed: ${error.message}`);
    }
  };

  return (
    <div className="panel authCard">
      <span className="eyebrow">{mode === "signup" ? "Join SidelineReel" : "Welcome back"}</span>
      <h1 style={{ fontSize: 34, margin: "10px 0 6px" }}>{mode === "signup" ? "Create your account" : "Sign in"}</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        {mode === "signup"
          ? "Free to start. Upload a game tonight, share a reel by dinner."
          : "Your games, your reels — right where you left them."}
      </p>
      <button className="btn gbtn" onClick={google}>
        Continue with Google
      </button>
      <div className="divider">or with email</div>
      <form onSubmit={submit}>
        <label>Email</label>
        <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        {mode !== "magic" && (
          <>
            <label>Password</label>
            <input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </>
        )}
        <button className="btn" style={{ width: "100%", marginTop: 18 }} disabled={busy}>
          {busy ? "One moment…" : mode === "signup" ? "Create account" : mode === "magic" ? "Email me a magic link" : "Sign in"}
        </button>
      </form>
      {msg && <p className="notice" style={{ marginTop: 14 }}>{msg}</p>}
      {err && <p className="error">{err}</p>}
      <div className="divider">just looking around?</div>
      <p className="muted" style={{ fontSize: 13.5, margin: "0 0 10px" }}>
        Preview the full product with a seeded demo account — real games,
        real AI reels, no sign-up:
      </p>
      <div className="row">
        <button
          className="btn ghost"
          style={{ flex: 1 }}
          disabled={busy}
          onClick={() => demo("demo-free@sideline-reel.demo", "DemoFree123!")}
        >
          Preview Free mode
        </button>
        <button
          className="btn"
          style={{ flex: 1 }}
          disabled={busy}
          onClick={() => demo("demo-premium@sideline-reel.demo", "DemoPremium123!")}
        >
          Preview Premium mode
        </button>
      </div>
      <p className="muted" style={{ fontSize: 13, marginTop: 16 }}>
        {mode === "signin" && (
          <>New here? <a href="#" onClick={(e) => { e.preventDefault(); setMode("signup"); }}>Create an account</a> · <a href="#" onClick={(e) => { e.preventDefault(); setMode("magic"); }}>Use a magic link instead</a></>
        )}
        {mode !== "signin" && (
          <>Already have an account? <a href="#" onClick={(e) => { e.preventDefault(); setMode("signin"); }}>Sign in</a></>
        )}
      </p>
    </div>
  );
}
