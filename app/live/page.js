"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { api } from "../../lib/api";
import { publishWhip } from "../../lib/whip";

// Go Live: a coach streams a game from this device's camera and mic.
// One tap creates the stream session on the backend and publishes
// over WHIP to the media server; families watch on the public link
// (no account). Ending the stream deactivates the link and the
// recording is saved into the library as a normal game.

export default function GoLivePage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [title, setTitle] = useState("");
  const [team, setTeam] = useState("");
  const [phase, setPhase] = useState("idle"); // idle | starting | live | ending | ended
  const [err, setErr] = useState("");
  const [session, setSession] = useState(null); // {id, watchUrl, ...}
  const [elapsed, setElapsed] = useState(0);
  const [emails, setEmails] = useState("");
  const [notifyMsg, setNotifyMsg] = useState("");
  const [notifyBusy, setNotifyBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const pcRef = useRef(null);
  const startedAtRef = useRef(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) router.replace("/login");
      else setReady(true);
    });
  }, [router]);

  useEffect(() => {
    if (phase !== "live") return;
    const iv = setInterval(
      () => setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000)),
      1000
    );
    return () => clearInterval(iv);
  }, [phase]);

  // Keep the screen awake while streaming — a phone that sleeps
  // pauses its camera, which would end the broadcast picture.
  useEffect(() => {
    if (phase !== "live") return;
    let lock = null;
    navigator.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => {});
    return () => { lock?.release?.().catch(() => {}); };
  }, [phase]);

  const start = async (e) => {
    e.preventDefault();
    setErr("");
    setPhase("starting");
    let media = null;
    try {
      media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      streamRef.current = media;
      if (videoRef.current) {
        videoRef.current.srcObject = media;
        videoRef.current.play().catch(() => {});
      }
      const s = await api("/streams", {
        method: "POST",
        body: { title: title.trim(), teamName: team.trim() },
      });
      setSession(s);
      const { pc } = await publishWhip(s.whipUrl, media);
      pcRef.current = pc;
      startedAtRef.current = Date.now();
      setPhase("live");
    } catch (e2) {
      media?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setPhase("idle");
      setErr(
        e2.name === "NotAllowedError"
          ? "Camera and microphone access was blocked — allow it in your browser and try again."
          : e2.message || "Could not start the stream."
      );
    }
  };

  const notify = async () => {
    if (!session) return;
    const recipients = emails.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    if (!recipients.length) return setNotifyMsg("Add at least one email address.");
    setNotifyBusy(true);
    setNotifyMsg("");
    try {
      const out = await api(`/streams/${session.id}/notify`, {
        method: "POST",
        body: { recipients },
      });
      setNotifyMsg(
        out.emailDelivery === "sent"
          ? `Sent — ${out.recipients.length} ${out.recipients.length === 1 ? "person" : "people"} got the live link.`
          : out.emailDelivery === "partial"
            ? "Some invites were delivered; a few addresses failed. The live link above works for anyone."
            : out.emailDelivery === "not_configured"
              ? "Email delivery isn't configured — share the live link above directly."
              : "Email delivery failed — share the live link above directly."
      );
    } catch (e2) {
      setNotifyMsg(e2.message);
    } finally {
      setNotifyBusy(false);
    }
  };

  const end = async () => {
    if (!session) return;
    setPhase("ending");
    try {
      pcRef.current?.close();
    } catch {}
    streamRef.current?.getTracks().forEach((t) => t.stop());
    try {
      await api(`/streams/${session.id}/end`, { method: "POST", body: {} });
    } catch {}
    setPhase("ended");
  };

  const mmss = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;

  if (!ready) return <p className="muted" style={{ marginTop: 40 }}>Checking your session…</p>;
  return (
    <div style={{ maxWidth: 680, margin: "28px auto" }}>
      <span className="eyebrow">Livestream</span>
      <h1 style={{ fontSize: 38, margin: "10px 0 6px" }}>Go live</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        Stream the game from this device&rsquo;s camera and mic. Families watch on a
        link — no account needed — and when you end the stream, the recording is
        saved to your library as a game, ready for highlight reels.
      </p>

      <div className="panel" style={{ marginTop: 18 }}>
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          style={{
            width: "100%",
            borderRadius: 10,
            background: "#000",
            aspectRatio: "16 / 9",
            objectFit: "cover",
            display: phase === "idle" || phase === "ended" ? "none" : "block",
          }}
        />
        {(phase === "idle" || phase === "ended") && (
          <div
            className="muted"
            style={{
              border: "1px dashed var(--border, #333)",
              borderRadius: 10,
              padding: "52px 12px",
              textAlign: "center",
            }}
          >
            {phase === "ended" ? "Stream ended" : "Your camera preview appears here"}
          </div>
        )}
        {phase === "live" && (
          <p style={{ margin: "12px 0 0" }}>
            <span className="badge volt">● LIVE</span>{" "}
            <span className="muted">{mmss} — keep this screen open while you stream.</span>
          </p>
        )}

        {phase === "idle" && (
          <form onSubmit={start}>
            <label>Game title</label>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Hawks vs Riverton — Oct 12"
            />
            <label>Team</label>
            <input
              className="input"
              value={team}
              onChange={(e) => setTeam(e.target.value)}
              placeholder="Westside U12 Hawks"
            />
            {err && <p className="error">{err}</p>}
            <button className="btn" style={{ marginTop: 20, width: "100%" }}>
              ● Start livestream
            </button>
          </form>
        )}
        {phase === "starting" && <p className="muted" style={{ marginTop: 16 }}>Starting your stream…</p>}

        {(phase === "live" || phase === "ending") && session && (
          <div style={{ marginTop: 16 }}>
            <label style={{ marginTop: 0 }}>Live link — anyone with it can watch</label>
            <div className="row">
              <input className="input" readOnly value={session.watchUrl} style={{ flex: 1 }} />
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  navigator.clipboard?.writeText(session.watchUrl).catch(() => {});
                  setCopied(true);
                }}
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <label>Email the link to your team</label>
            <textarea
              className="input"
              rows={3}
              value={emails}
              onChange={(e) => setEmails(e.target.value)}
              placeholder="Parent and family emails — one per line, or separated by commas"
            />
            {notifyMsg && <p className="notice" style={{ marginTop: 10 }}>{notifyMsg}</p>}
            <div className="row" style={{ marginTop: 14 }}>
              <button type="button" className="btn ghost" onClick={notify} disabled={notifyBusy}>
                {notifyBusy ? "Sending…" : "Send live link"}
              </button>
              <button type="button" className="btn" onClick={end} disabled={phase === "ending"} style={{ marginLeft: "auto" }}>
                {phase === "ending" ? "Ending…" : "End stream"}
              </button>
            </div>
          </div>
        )}

        {phase === "ended" && (
          <div style={{ marginTop: 16 }}>
            <strong>Stream ended.</strong>
            <p className="muted" style={{ margin: "6px 0 12px" }}>
              The live link is deactivated. The recording is being saved to your
              library as a game — it already has a place in My Reels, marked
              Uploading recording while the file comes in, and it will be ready
              to view soon. Highlights are up to you: open the game there and
              choose Generate highlights when you&rsquo;re ready.
            </p>
            <Link className="btn" href="/dashboard">Go to My Reels →</Link>
          </div>
        )}
      </div>
    </div>
  );
}
