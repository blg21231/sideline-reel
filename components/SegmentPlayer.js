"use client";
import { useEffect, useRef, useState } from "react";
import { fmtTime } from "../lib/api";

// Plays a reel. A finished reel is a RENDERED standalone video: `src`
// is the compiled MP4 of just the moments, and each segment carries
// play_start_s/play_end_s — its cumulative offsets inside that file
// (start_s/end_s remain the game timestamps, used for display). A
// segment may also carry a clipUrl: its own tiny rendered clip, which
// Preview plays directly so a single moment starts instantly.
// Legacy unrendered reels have no play offsets; segments are then
// timestamp ranges over the source video and are seek-played in
// place. `playRequest` ({index, nonce}) plays one clip on demand.
// The moments timeline spans the played file; click a mark to watch
// just that moment.
export default function SegmentPlayer({ src, segments, playRequest, showTimeline = true }) {
  const videoRef = useRef(null);
  const [current, setCurrent] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [duration, setDuration] = useState(0);
  const modeRef = useRef("idle"); // idle | reel | single | clip
  const singleRef = useRef(-1);
  const currentRef = useRef(-1);
  const activeSrcRef = useRef(null);
  const pendingRef = useRef(null); // {mode, idx} awaiting canplay
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;
  const srcRef = useRef(src);
  srcRef.current = src;

  const pStart = (s) => Number(s.play_start_s ?? s.start_s);
  const pEnd = (s) => Number(s.play_end_s ?? s.end_s);

  const loadSrc = (url) => {
    const v = videoRef.current;
    if (!v || !url || activeSrcRef.current === url) return;
    activeSrcRef.current = url;
    v.src = url;
    v.load();
  };

  const seekPlay = (idx) => {
    const v = videoRef.current;
    const segs = segmentsRef.current;
    if (!v || !segs[idx]) return;
    currentRef.current = idx;
    setCurrent(idx);
    try { v.currentTime = pStart(segs[idx]); } catch { /* metadata not ready; canplay retries via pending */ }
    v.play().catch(() => {});
  };

  const runPending = () => {
    const p = pendingRef.current;
    if (!p) return;
    pendingRef.current = null;
    if (p.mode === "clip") {
      const v = videoRef.current;
      if (!v) return;
      currentRef.current = p.idx;
      setCurrent(p.idx);
      try { v.currentTime = 0; } catch { /* noop */ }
      v.play().catch(() => {});
    } else {
      seekPlay(p.idx);
    }
  };

  const playReel = () => {
    modeRef.current = "reel";
    setPlaying(true);
    setReady(true); // the native player shows its own buffering state from here
    if (activeSrcRef.current !== srcRef.current) {
      pendingRef.current = { mode: "reel", idx: 0 };
      loadSrc(srcRef.current);
    } else seekPlay(0);
  };

  const playSingle = (idx) => {
    const seg = segmentsRef.current[idx];
    if (!seg) return;
    singleRef.current = idx;
    setPlaying(true);
    setReady(true);
    if (seg.clipUrl) {
      modeRef.current = "clip";
      pendingRef.current = { mode: "clip", idx };
      if (activeSrcRef.current !== seg.clipUrl) loadSrc(seg.clipUrl);
      else runPending();
    } else {
      modeRef.current = "single";
      if (activeSrcRef.current !== srcRef.current) {
        pendingRef.current = { mode: "single", idx };
        loadSrc(srcRef.current);
      } else seekPlay(idx);
    }
  };

  useEffect(() => {
    if (playRequest && playRequest.index >= 0) playSingle(playRequest.index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playRequest?.nonce]);

  useEffect(() => { setReady(false); loadSrc(src); }, [src]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      if (activeSrcRef.current !== srcRef.current) return; // a moment clip is loaded; it ends naturally
      if (modeRef.current !== "reel" && modeRef.current !== "single") return;
      const segs = segmentsRef.current;
      const cur = modeRef.current === "single" ? singleRef.current : currentRef.current;
      if (cur < 0 || !segs[cur]) return;
      if (v.currentTime >= pEnd(segs[cur])) {
        if (modeRef.current === "reel" && cur < segs.length - 1) {
          seekPlay(cur + 1);
        } else {
          v.pause();
          setPlaying(false);
          modeRef.current = "idle";
        }
      }
    };
    const onMeta = () => { if (activeSrcRef.current === srcRef.current) setDuration(v.duration || 0); };
    const onCanPlay = () => { setReady(true); runPending(); };
    const onData = () => setReady(true);
    const onEnded = () => { setPlaying(false); modeRef.current = "idle"; };
    if (v.readyState >= 2) setReady(true);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("loadedmetadata", onMeta);
    v.addEventListener("canplay", onCanPlay);
    v.addEventListener("loadeddata", onData);
    v.addEventListener("ended", onEnded);
    return () => {
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("loadedmetadata", onMeta);
      v.removeEventListener("canplay", onCanPlay);
      v.removeEventListener("loadeddata", onData);
      v.removeEventListener("ended", onEnded);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!segments.length) {
    // No moments in this reel — but when a playable src exists, the
    // film itself must stay watchable: for a game reel with no
    // rendered compilation, src IS the source game film. Render a
    // plain full-length player (native controls, no timeline or
    // clip sequencing) instead of discarding a good video.
    if (!src) return <p className="muted">No clips in this reel yet.</p>;
    return (
      <div>
        <div className="playerShell">
          <video ref={videoRef} controls className="player" playsInline preload="metadata" />
          {!ready && (
            <div className="playerLoading" aria-hidden="true">▶</div>
          )}
        </div>
      </div>
    );
  }
  const total = duration || Math.max(...segments.map((s) => pEnd(s)), 1);
  return (
    <div>
      <div className="playerShell">
        <video ref={videoRef} controls className="player" playsInline preload="metadata" />
        {!ready && (
          <div className="playerLoading" aria-hidden="true">▶</div>
        )}
      </div>
      {showTimeline && (
        <div className="timeline" aria-label="Detected moments on the game timeline">
          <span className="tlabel" style={{ left: 0, transform: "none" }}>0:00</span>
          <div className="track" />
          {segments.map((s, i) => (
            <button
              key={s.id || i}
              className={`segmark${current === i ? " active" : ""}`}
              style={{
                left: `${(pStart(s) / total) * 100}%`,
                width: `${Math.max(2.5, ((pEnd(s) - pStart(s)) / total) * 100)}%`,
              }}
              title={`${s.label} · ${fmtTime(Number(s.start_s))}–${fmtTime(Number(s.end_s))}`}
              onClick={() => playSingle(i)}
            />
          ))}
          <span className="tlabel" style={{ right: 0, left: "auto", transform: "none" }}>{fmtTime(total)}</span>
        </div>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn" onClick={playReel} disabled={playing}>
          ▶ Play reel ({segments.length} {segments.length === 1 ? "clip" : "clips"})
        </button>
        {current >= 0 && segments[current] && (
          <span className="muted">
            Now playing: <strong style={{ color: "var(--text)" }}>{segments[current].label}</strong> ·{" "}
            {fmtTime(Number(segments[current].start_s))}–{fmtTime(Number(segments[current].end_s))}
          </span>
        )}
      </div>
    </div>
  );
}
