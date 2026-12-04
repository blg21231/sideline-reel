"use client";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "../../../lib/supabase";
import { api, fmtTime } from "../../../lib/api";
import SegmentPlayer from "../../../components/SegmentPlayer";
import UpgradeButton from "../../../components/UpgradeButton";

// A reel page does exactly two things, per the PRD: watch the reel,
// and send it to people by email. There is no editing here — the PRD
// puts reel editing (labels, cutting clips, titles) out of scope.
export default function ReelPage() {
  const { id } = useParams();
  const router = useRouter();
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [playRequest, setPlayRequest] = useState(null);
  const [me, setMe] = useState(null);
  const [recipients, setRecipients] = useState([]);
  const [recipientInput, setRecipientInput] = useState("");
  const [shareResult, setShareResult] = useState(null);
  const [shareErr, setShareErr] = useState("");
  const [shares, setShares] = useState([]);

  const load = () =>
    api(`/reels/${id}`)
      .then(setData)
      .catch((e) => setErr(e.message));

  useEffect(() => {
    supabase.auth.getSession().then(({ data: s }) => {
      if (!s.session) return router.replace("/login");
      load();
      api("/me").then(setMe).catch(() => {});
      api(`/reels/${id}/shares`).then(setShares).catch(() => {});
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, router]);

  if (err) return <p className="error">{err}</p>;
  if (!data) return <p className="muted">Loading reel…</p>;

  // ---- Locked player reel (Free plan): the teaser surface. The AI
  // generated this reel; its moments are listed with timestamps, but
  // playback is Premium — the backend minted no playback URL.
  if (data.locked) {
    const { reel: lr, segments: ls, upload: lu } = data;
    return (
      <div style={{ maxWidth: 900, margin: "22px auto 0" }}>
        <span className="eyebrow">Player reel · Premium</span>
        <div className="row" style={{ margin: "8px 0 14px" }}>
          <h1 style={{ fontSize: 36, margin: 0 }}>{lr.title}</h1>
          <span className="badge warn">🔒 Locked</span>
        </div>
        <div className="posterwrap lockedwrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lr.poster_url || "/hero.jpg"} alt="" className="poster blurred big" />
          <span className="lockbadge big" aria-hidden="true">🔒 Premium</span>
        </div>
        <div className="panel" style={{ marginTop: 22 }}>
          <h3 style={{ textTransform: "uppercase", letterSpacing: "0.03em", marginTop: 0 }}>
            The AI found {ls.length} {ls.length === 1 ? "moment" : "moments"} for {lr.player_label}
          </h3>
          <p className="muted">
            {lu?.team_name ? `${lu.team_name} · ` : ""}Upgrade to Premium to watch and
            share {lr.player_label}&rsquo;s individual reel.
          </p>
          {ls.map((s) => (
            <div key={s.id} className="seg">
              <span>
                <strong>{s.label}</strong>{" "}
                <span className="muted">
                  {fmtTime(Number(s.start_s))}–{fmtTime(Number(s.end_s))} · {s.moment_type}
                </span>
              </span>
              <span aria-hidden="true">🔒</span>
            </div>
          ))}
          <div style={{ marginTop: 18 }}>
            <UpgradeButton />
          </div>
          {data.gameReel && (
            <p style={{ marginTop: 16 }}>
              <a href={`/reels/${data.gameReel.id}`}>← The game reel — all {data.gameReel.moment_count} moments from this game</a>
            </p>
          )}
        </div>
      </div>
    );
  }
  const { reel, segments, upload, playbackUrl } = data;
  const included = segments.filter((s) => s.included);
  const includedIdx = (seg) => included.findIndex((s) => s.id === seg.id);

  const addRecipient = () => {
    const v = recipientInput.trim().toLowerCase();
    if (!v) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return setShareErr(`"${v}" doesn't look like an email address.`);
    setShareErr("");
    if (!recipients.includes(v)) setRecipients([...recipients, v]);
    setRecipientInput("");
  };
  const shareByEmail = async () => {
    setShareErr(""); setShareResult(null);
    const list = recipientInput.trim() ? [...recipients, recipientInput.trim().toLowerCase()] : recipients;
    if (!list.length) return setShareErr("Add at least one email address.");
    try {
      await api(`/reels/${id}/share`, { method: "POST", body: { recipients: list } });
      setShareResult({ recipients: list });
      setRecipients([]);
      setRecipientInput("");
      api(`/reels/${id}/shares`).then(setShares).catch(() => {});
      load();
    } catch (e) {
      setShareErr(e.message);
    }
  };

  return (
    <div style={{ maxWidth: 900, margin: "22px auto 0" }}>
      <span className="eyebrow">Your reel</span>
      <p className="muted" style={{ margin: "8px 0 2px" }}>
        {upload?.team_name} {upload?.player_name && `· ${upload.player_name}`} {upload?.jersey_number && `#${upload.jersey_number}`}
      </p>
      <div className="row" style={{ marginBottom: 14 }}>
        <h1 style={{ fontSize: 36, margin: 0 }}>{reel.title}</h1>
        {shares.length ? <span className="badge live">● Shared</span> : <span className="badge">Not shared yet</span>}
      </div>
      <SegmentPlayer
        src={playbackUrl}
        segments={included}
        playRequest={playRequest}
      />
      <h2 style={{ marginTop: 34, fontSize: 26 }}>Moments in this reel</h2>
      <p className="muted">The AI found these moments in your game film. Preview any moment on its own.</p>
      {segments.map((s) => (
        <div key={s.id} className={`seg${s.included ? "" : " off"}`}>
          <span>
            <strong>{s.label}</strong>{" "}
            <span className="muted">
              {fmtTime(Number(s.start_s))}–{fmtTime(Number(s.end_s))} · {s.moment_type}
            </span>
          </span>
          <button
            className="btn small ghost"
            onClick={() => setPlayRequest({ index: includedIdx(s), nonce: Date.now() })}
            disabled={!s.included}
          >
            ▶ Preview
          </button>
        </div>
      ))}
      {data.gameReel && reel.kind === "player" && (
        <p style={{ marginTop: 26 }}>
          <a href={`/reels/${data.gameReel.id}`}>← The game reel — all {data.gameReel.moment_count} moments from this game</a>
        </p>
      )}
      {data.playerReels && data.playerReels.length > 0 && (
        <div style={{ marginTop: 30 }}>
          <h2 style={{ fontSize: 26 }}>Player reels from this game</h2>
          <p className="muted">
            One reel per player, cut from the same game.
            {me && !me.premium ? " Player reels are a Premium feature — on your plan they stay locked." : ""}
          </p>
          {data.playerReels.map((pr) => (
            <div key={pr.id} className="seg">
              <span>
                <strong>{pr.player_label}</strong>{" "}
                <span className="muted">
                  {pr.moment_count} {pr.moment_count === 1 ? "moment" : "moments"}
                </span>
              </span>
              {pr.locked ? (
                <span className="badge warn">🔒 Premium</span>
              ) : (
                <a className="btn small ghost" href={`/reels/${pr.id}`}>▶ Watch</a>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="panel" style={{ marginTop: 30 }}>
        <h3 style={{ textTransform: "uppercase", letterSpacing: "0.03em", marginTop: 0 }}>
          Share by email
        </h3>
        <p className="muted" style={{ marginTop: 0 }}>
          {me && !me.premium
            ? `Free plan: share this game reel with up to ${me.limits.maxShareRecipients} people.`
            : "Send this reel to your team — families, players, coaches."}{" "}
          Sharing records the people you name — nothing is posted publicly and no
          public link is created. Delivery by email isn&rsquo;t connected yet, so
          your recipients are recorded and no email has been sent.
        </p>
        <div className="chips" style={{ marginBottom: 8 }}>
          {recipients.map((r) => (
            <button
              type="button"
              key={r}
              className="chip static on"
              title="Remove"
              onClick={() => setRecipients(recipients.filter((x) => x !== r))}
            >
              {r} ✕
            </button>
          ))}
        </div>
        <div className="row">
          <input
            className="input"
            type="email"
            placeholder="grandma@example.com"
            value={recipientInput}
            onChange={(e) => setRecipientInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addRecipient(); } }}
            style={{ flex: 1 }}
          />
          <button className="btn ghost" type="button" onClick={addRecipient}>+ Add</button>
          <button className="btn" type="button" onClick={shareByEmail}>Share reel</button>
        </div>
        {shareErr && <p className="error">{shareErr}</p>}
        {shareErr && /Premium|upgrade/i.test(shareErr) && (
          <div style={{ marginTop: 8 }}><UpgradeButton className="btn small" /></div>
        )}
        {shareResult && (
          <div className="notice" style={{ marginTop: 14 }}>
            <p style={{ margin: 0 }}>
              ✓ Recorded — this reel is shared with {shareResult.recipients.join(", ")}.
              Delivery by email isn&rsquo;t connected yet, so no email has been sent;
              your recipients are saved on this reel.
            </p>
          </div>
        )}
        {shares.length > 0 && (
          <p className="muted" style={{ fontSize: 13, marginTop: 14 }}>
            Previously shared with:{" "}
            {[...new Set(shares.flatMap((s) => s.recipients))].join(", ")}
          </p>
        )}
      </div>
    </div>
  );
}
