"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Hls from "hls.js";
import { apiPublic } from "../../../lib/api";

// The public watch page for a livestream. The stream id in the URL
// is the only credential — no account, no session. While the stream
// is live this plays the HLS feed; once it ends, the page says so
// and points viewers to sign in for the recording (which by then is
// a game in the coach's library).

export default function LiveWatch({ id }) {
  const [state, setState] = useState(null); // backend /live/:id payload
  const [missing, setMissing] = useState(false);
  const [playing, setPlaying] = useState(false);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);

  // Poll the stream state: catches the live → ended flip while a
  // viewer sits on the page.
  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const out = await apiPublic(`/live/${id}`);
        if (!stop) setState(out);
      } catch {
        if (!stop) setMissing(true);
      }
    };
    load();
    const iv = setInterval(load, 8000);
    return () => {
      stop = true;
      clearInterval(iv);
    };
  }, [id]);

  const hlsUrl = state?.status === "live" ? state.hlsUrl : null;
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hlsUrl) return;
    let hls = null;
    let retryTimer = null;
    let retries = 0;
    if (Hls.isSupported()) {
      hls = new Hls({ liveSyncDurationCount: 2, maxLiveSyncPlaybackRate: 1.5 });
      hls.loadSource(hlsUrl);
      hls.attachMedia(video);
      hlsRef.current = hls;
      // The feed takes a few seconds to reach the server (and to be
      // transcoded) after the coach goes live, so the playlist can
      // 404 at first. Retry manifest loads instead of giving up —
      // a black "connecting" player that never recovers reads as a
      // broken stream.
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data || !data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && retries < 15) {
          retries += 1;
          retryTimer = setTimeout(() => hls && hls.startLoad(), 2000);
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        }
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = hlsUrl; // Safari plays HLS natively
      const onError = () => {
        if (retries < 15) {
          retries += 1;
          retryTimer = setTimeout(() => {
            video.src = hlsUrl;
            video.play().catch(() => {});
          }, 2000);
        }
      };
      video.addEventListener("error", onError);
      // stash for cleanup
      video._liveOnError = onError;
    }
    video.play().catch(() => {});
    const onPlaying = () => setPlaying(true);
    video.addEventListener("playing", onPlaying);
    return () => {
      video.removeEventListener("playing", onPlaying);
      if (video._liveOnError) {
        video.removeEventListener("error", video._liveOnError);
        delete video._liveOnError;
      }
      if (retryTimer) clearTimeout(retryTimer);
      if (hls) hls.destroy();
      hlsRef.current = null;
    };
  }, [hlsUrl]);

  if (missing) {
    return (
      <div className="panel" style={{ maxWidth: 560, margin: "60px auto", textAlign: "center", padding: 38 }}>
        <div style={{ fontSize: 34 }}>📺</div>
        <h1 style={{ fontSize: 30, margin: "10px 0 6px" }}>This live link isn&rsquo;t available</h1>
        <p className="muted">The link may have been mistyped, or the stream it pointed to is gone.</p>
      </div>
    );
  }
  if (!state) return <p className="muted" style={{ marginTop: 40 }}>Connecting to the stream…</p>;

  if (state.status !== "live") {
    return (
      <div style={{ maxWidth: 680, margin: "28px auto" }}>
        <span className="eyebrow">Livestream</span>
        <h1 style={{ fontSize: 38, margin: "10px 0 6px" }}>{state.title}</h1>
        {state.teamName && <p className="muted" style={{ marginTop: 0 }}>{state.teamName}</p>}
        <div className="panel" style={{ marginTop: 18, textAlign: "center", padding: 38 }}>
          <div style={{ fontSize: 34 }}>🏁</div>
          <h3 style={{ margin: "10px 0 6px", textTransform: "uppercase" }}>This livestream has ended</h3>
          <p className="muted" style={{ maxWidth: 440, margin: "0 auto 18px" }}>
            {state.recordingReady
              ? "The game recording is saved in the team's SidelineReel library. Sign in to watch the recording and its highlight reels."
              : "The game recording is being saved to the team's SidelineReel library. Sign in shortly to watch the recording and its highlight reels."}
          </p>
          <Link className="btn" href="/login">Sign in to view the recording →</Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 860, margin: "28px auto" }}>
      <span className="eyebrow">Livestream</span>
      <h1 style={{ fontSize: 38, margin: "10px 0 6px" }}>{state.title}</h1>
      {state.teamName && <p className="muted" style={{ marginTop: 0 }}>{state.teamName}</p>}
      <div className="panel" style={{ marginTop: 14 }}>
        <video
          ref={videoRef}
          controls
          playsInline
          style={{ width: "100%", borderRadius: 10, background: "#000", aspectRatio: "16 / 9" }}
        />
        <p style={{ margin: "12px 0 0" }}>
          <span className="badge volt">● LIVE</span>{" "}
          <span className="muted">
            {playing ? "You're watching live." : "Connecting to the live feed — the picture appears as soon as the stream reaches us."}
          </span>
        </p>
      </div>
    </div>
  );
}
