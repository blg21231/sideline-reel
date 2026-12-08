"use client";
import { useEffect, useState } from "react";
import { apiPublic } from "../../../lib/api";

// The whole page is the shared item: its title and its video.
// Nothing else — no navigation into the app, no other reels, no
// account prompts. The backend resolves the token to exactly the
// one item the coach shared (a game reel, a player reel, or a
// single clip) and mints a fresh playback URL for this view.
export default function ShareView({ token }) {
  const [data, setData] = useState(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    apiPublic(`/shares/${encodeURIComponent(token)}`)
      .then(setData)
      .catch(() => setGone(true));
  }, [token]);

  if (gone) {
    return (
      <div style={{ maxWidth: 640, margin: "48px auto 0" }}>
        <div className="panel">
          <h1 style={{ fontSize: 26, marginTop: 0 }}>This link is no longer available</h1>
          <p className="muted" style={{ marginBottom: 0 }}>
            The share may have been revoked by the coach, or the link may be
            incomplete. Ask the coach to share it with you again.
          </p>
        </div>
      </div>
    );
  }
  if (!data) return <p className="muted">Loading…</p>;

  const src =
    data.clipStartS != null
      ? `${data.playbackUrl}#t=${data.clipStartS},${data.clipEndS}`
      : data.playbackUrl;
  const kindLabel =
    data.kind === "clip" ? "Shared clip" : data.kind === "player" ? "Shared player reel" : "Shared game reel";

  return (
    <div style={{ maxWidth: 900, margin: "22px auto 0" }}>
      <span className="eyebrow">{kindLabel}</span>
      <h1 style={{ fontSize: 36, margin: "8px 0 14px" }}>{data.title}</h1>
      <div className="playerShell">
        <video
          controls
          playsInline
          preload="metadata"
          className="player"
          src={src}
          poster={data.posterUrl || undefined}
        />
      </div>
      <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>
        Shared with you by {data.sharedBy} via SidelineReel. This is a private
        link, emailed only to the people named on the share — please don&rsquo;t
        post it publicly.
      </p>
    </div>
  );
}
