"use client";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "../../../lib/supabase";
import { api, fmtTime } from "../../../lib/api";
import { playerIdentity, groupByPlayer, sortPlayers, derivedReelTitle } from "../../../lib/players";
import SegmentPlayer from "../../../components/SegmentPlayer";
import UpgradeButton from "../../../components/UpgradeButton";

// A reel page does exactly two things, per the PRD: watch the reel,
// and send it to people by email. There is no editing here — the PRD
// puts reel editing (labels, cutting clips, titles) out of scope.
//
// The three shareable things map to three surfaces: a GAME reel page
// (the game reel + this game's player roster), a PLAYER reel page
// (that player and their moments — no roster; the roster lives on
// the game page), and individual CLIPS (each moment row can be
// shared on its own from either reel page).

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function useRecipients() {
  const [recipients, setRecipients] = useState([]);
  const [input, setInput] = useState("");
  const [err, setErr] = useState("");
  const add = () => {
    const v = input.trim().toLowerCase();
    if (!v) return true;
    if (!EMAIL_RE.test(v)) {
      setErr(`"${v}" doesn't look like an email address.`);
      return false;
    }
    setErr("");
    if (!recipients.includes(v)) setRecipients([...recipients, v]);
    setInput("");
    return true;
  };
  const list = () => {
    const v = input.trim().toLowerCase();
    if (v && !EMAIL_RE.test(v)) {
      setErr(`"${v}" doesn't look like an email address.`);
      return null;
    }
    const out = v ? [...new Set([...recipients, v])] : recipients;
    if (!out.length) {
      setErr("Add at least one email address.");
      return null;
    }
    return out;
  };
  const reset = () => {
    setRecipients([]);
    setInput("");
    setErr("");
  };
  return { recipients, setRecipients, input, setInput, err, setErr, add, list, reset };
}

function RecipientInput({ rec, onSubmit, submitLabel }) {
  return (
    <>
      <div className="chips" style={{ marginBottom: 8 }}>
        {rec.recipients.map((r) => (
          <button
            type="button"
            key={r}
            className="chip static on"
            title="Remove"
            onClick={() => rec.setRecipients(rec.recipients.filter((x) => x !== r))}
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
          value={rec.input}
          onChange={(e) => rec.setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); rec.add(); } }}
          style={{ flex: 1 }}
        />
        <button className="btn ghost" type="button" onClick={rec.add}>+ Add</button>
        <button className="btn" type="button" onClick={onSubmit}>{submitLabel}</button>
      </div>
      {rec.err && <p className="error">{rec.err}</p>}
      {rec.err && /Premium|upgrade/i.test(rec.err) && (
        <div style={{ marginTop: 8 }}><UpgradeButton className="btn small" /></div>
      )}
    </>
  );
}

// What a finished share actually did, in one factual sentence —
// driven by the delivery outcome the backend recorded on the share
// row, never by assumption.
function deliverySentence(out, itemNoun) {
  const recips = (out.recipients || []).join(", ");
  switch (out.emailDelivery) {
    case "sent":
      return `✓ Sent — this ${itemNoun} was emailed to ${recips} with a private link.`;
    case "partial": {
      const sent = (out.delivery || []).filter((d) => d.status === "sent").map((d) => d.email);
      const failed = (out.delivery || []).filter((d) => d.status !== "sent").map((d) => d.email);
      return `✓ Sent to ${sent.join(", ")} — but the email to ${failed.join(", ")} couldn't be sent. The share is recorded; try again or check the address.`;
    }
    case "failed":
      return `The share is recorded for ${recips}, but the email couldn't be sent. Your recipients are saved on this ${itemNoun}.`;
    default:
      return `✓ Recorded — this ${itemNoun} is shared with ${recips}. Email delivery isn't configured, so no email was sent.`;
  }
}

// One line per past share in the history list: what went to whom,
// and what delivery actually did.
function shareStatusText(s) {
  const recips = (s.recipients || []).join(", ");
  switch (s.delivery_status) {
    case "sent":
      return `Sent to ${recips}`;
    case "partial": {
      const sent = (s.delivery || []).filter((d) => d.status === "sent").map((d) => d.email);
      const failed = (s.delivery || []).filter((d) => d.status !== "sent").map((d) => d.email);
      return `Sent to ${sent.join(", ")}${failed.length ? ` · couldn't send to ${failed.join(", ")}` : ""}`;
    }
    case "failed":
      return `Email failed — recorded only (${recips})`;
    case "not_configured":
      return `Recorded only — no email sent (${recips})`;
    default:
      return `Recorded — shared with ${recips}`;
  }
}

// Inline share form for ONE clip, opened from its moment row. Same
// behavior as reel sharing: each named recipient is emailed a
// private link that plays just this clip.
function ClipShareForm({ segment, reelId, premium, onShared }) {
  const rec = useRecipients();
  const [result, setResult] = useState(null);
  const share = async () => {
    const list = rec.list();
    if (!list) return;
    try {
      const out = await api(`/segments/${segment.id}/share`, {
        method: "POST",
        body: { recipients: list, reelId },
      });
      setResult(out);
      rec.reset();
      onShared?.();
    } catch (e) {
      rec.setErr(e.message);
    }
  };
  return (
    <div className="panel" style={{ margin: "4px 0 12px", padding: 16 }}>
      <strong style={{ fontSize: 14, textTransform: "uppercase", letterSpacing: "0.03em" }}>
        Share this clip
      </strong>
      <p className="muted" style={{ margin: "6px 0 10px", fontSize: 14 }}>
        {premium
          ? "Send just this moment to the people you name."
          : "Free plan: share with up to 3 people."}{" "}
        Each person gets an email with a private link that plays just this
        clip — nothing is posted publicly.
      </p>
      <RecipientInput rec={rec} onSubmit={share} submitLabel="Share clip" />
      {result && (
        <div className="notice" style={{ marginTop: 12 }}>
          <p style={{ margin: 0 }}>{deliverySentence(result, "clip")}</p>
        </div>
      )}
    </div>
  );
}

// The game's player roster: one entry per player (identity-grouped,
// so label variants of the same player merge), filterable and
// sortable, each entry opening that player's reel page.
function Roster({ playerReels, premium }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("number");
  const groups = useMemo(() => {
    const grouped = groupByPlayer(playerReels).map((g) => ({
      ...g,
      // Open the merged group's biggest reel; the reel page itself
      // shows the player's merged moments.
      openReel: g.items.reduce((a, b) => ((b.moment_count ?? 0) > (a.moment_count ?? 0) ? b : a)),
      locked: g.items.every((i) => i.locked),
    }));
    const q = query.trim().toLowerCase();
    const filtered = q
      ? grouped.filter((g) => g.identity.display.toLowerCase().includes(q))
      : grouped;
    return sortPlayers(filtered, sort);
  }, [playerReels, query, sort]);

  return (
    <div style={{ marginTop: 34 }}>
      <h2 style={{ fontSize: 26 }}>Players in this game</h2>
      <p className="muted">
        The roster for this game — one entry per player. Open a player to watch
        their individual reel.
        {!premium ? " Player reels are a Premium feature — on your plan they stay locked." : ""}
      </p>
      <div className="row" style={{ margin: "12px 0 4px" }}>
        <input
          className="input"
          type="search"
          placeholder="Search the roster…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ flex: 1, minWidth: 180 }}
        />
        <select className="input" value={sort} onChange={(e) => setSort(e.target.value)} style={{ width: "auto" }}>
          <option value="number">Sort: jersey number</option>
          <option value="moments">Sort: most moments</option>
        </select>
      </div>
      {groups.length === 0 && <p className="muted">No players match that search.</p>}
      <div className="grid">
        {groups.map((g) => (
          <div key={g.identity.key} className="card hoverable">
            <div className="posterwrap">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={g.poster_url || g.openReel.poster_url || "/hero.jpg"}
                alt=""
                className={`poster${g.locked ? " blurred" : ""}`}
              />
              {g.locked ? (
                <span className="lockbadge" aria-hidden="true">🔒 Premium</span>
              ) : (
                <span className="playbadge" aria-hidden="true">▶</span>
              )}
            </div>
            <div className="cardBody">
              <strong>{g.identity.display || "Player"}</strong>
              <span className="muted">
                {g.moment_count} {g.moment_count === 1 ? "moment" : "moments"}
              </span>
              <span className="row" style={{ marginTop: 8 }}>
                <a href={`/reels/${g.openReel.id}`}>{g.locked ? "View player →" : "Watch reel →"}</a>
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ReelPage() {
  const { id } = useParams();
  const router = useRouter();
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [playRequest, setPlayRequest] = useState(null);
  const [me, setMe] = useState(null);
  const [shares, setShares] = useState([]);
  const [shareSegId, setShareSegId] = useState(null);
  const rec = useRecipients();
  const [shareResult, setShareResult] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [genErr, setGenErr] = useState("");

  const load = () =>
    api(`/reels/${id}`)
      .then(setData)
      .catch((e) => setErr(e.message));

  const loadShares = () => api(`/reels/${id}/shares`).then(setShares).catch(() => {});

  useEffect(() => {
    supabase.auth.getSession().then(({ data: s }) => {
      if (!s.session) return router.replace("/login");
      load();
      api("/me").then(setMe).catch(() => {});
      loadShares();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, router]);

  // While a job for this reel is queued/processing, keep the page
  // fresh so the moments and the rendered reel land on their own
  // (same poll-while-active pattern as the dashboard).
  const jobStatus = data?.jobStatus ?? null;
  useEffect(() => {
    if (!jobStatus || jobStatus === "done" || jobStatus === "failed") return;
    const h = setInterval(load, 5000);
    return () => clearInterval(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobStatus]);

  if (err) return <p className="error">{err}</p>;
  if (!data) return <p className="muted">Loading reel…</p>;

  // ---- Locked player reel (Free plan): the teaser surface. The AI
  // generated this reel; its moments are listed with timestamps, but
  // playback is Premium — the backend minted no playback URL.
  if (data.locked) {
    const { reel: lr, segments: ls, upload: lu } = data;
    const lIdn = playerIdentity(lr);
    return (
      <div style={{ maxWidth: 900, margin: "22px auto 0" }}>
        <span className="eyebrow">Player reel · Premium</span>
        <div className="row" style={{ margin: "8px 0 14px" }}>
          <h1 style={{ fontSize: 36, margin: 0 }}>{derivedReelTitle(lr, lu)}</h1>
          <span className="badge warn">🔒 Locked</span>
        </div>
        <div className="posterwrap lockedwrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lr.poster_url || "/hero.jpg"} alt="" className="poster blurred big" />
          <span className="lockbadge big" aria-hidden="true">🔒 Premium</span>
        </div>
        <div className="panel" style={{ marginTop: 22 }}>
          <h3 style={{ textTransform: "uppercase", letterSpacing: "0.03em", marginTop: 0 }}>
            The AI found {ls.length} {ls.length === 1 ? "moment" : "moments"} for {lIdn.display || lr.player_label}
          </h3>
          <p className="muted">
            {lu?.team_name ? `${lu.team_name} · ` : ""}Upgrade to Premium to watch and
            share {lIdn.display || lr.player_label}&rsquo;s individual reel.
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
  const sharedClipIds = new Set(shares.filter((s) => s.segment_id).map((s) => s.segment_id));
  const isPlayerReel = reel.kind === "player";
  const idn = playerIdentity(reel);
  // No job attached to this reel: a saved recording (a finished
  // livestream) whose highlights were never requested. Processing
  // is on demand for these — the Generate highlights button below
  // is the only thing that starts it.
  const noJob = !reel.job_id;

  // Start highlight processing for a jobless recording, through
  // the exact mechanism the upload flow uses (POST /jobs with the
  // goals preset), then move to the real reel page the job
  // creation returns — from there the queued/processing state is
  // the standard jobStatus/partial plumbing.
  const generateHighlights = async () => {
    setGenErr("");
    setGenerating(true);
    try {
      const out = await api("/jobs", {
        method: "POST",
        body: { uploadId: upload.id, presets: ["goals"] },
      });
      router.push(`/reels/${out.reel.id}`);
    } catch (e) {
      setGenErr(e.message);
      setGenerating(false);
    }
  };

  const shareByEmail = async () => {
    const list = rec.list();
    if (!list) return;
    setShareResult(null);
    try {
      const out = await api(`/reels/${id}/share`, { method: "POST", body: { recipients: list } });
      setShareResult(out);
      rec.reset();
      loadShares();
      load();
    } catch (e) {
      rec.setErr(e.message);
    }
  };

  const revokeShare = async (shareId) => {
    try {
      await api(`/shares/${shareId}`, { method: "DELETE" });
      loadShares();
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div style={{ maxWidth: 900, margin: "22px auto 0" }}>
      <span className="eyebrow">{isPlayerReel ? "Player reel" : "Your reel"}</span>
      <p className="muted" style={{ margin: "8px 0 2px" }}>
        {upload?.team_name} {upload?.player_name && `· ${upload.player_name}`} {upload?.jersey_number && `#${upload.jersey_number}`}
      </p>
      <div className="row" style={{ marginBottom: 14 }}>
        <h1 style={{ fontSize: 36, margin: 0 }}>{derivedReelTitle(reel, upload)}</h1>
        {noJob ? (
          // Same status badge, same position as the library card:
          // the lifecycle state lives in the header badge row. No
          // share state is shown — there is no reel to share yet
          // (the share panel below is hidden for the same reason).
          <span className="badge warn">Highlights not generated</span>
        ) : shares.length ? (
          <span className="badge live">● Shared</span>
        ) : (
          <span className="badge">Not shared yet</span>
        )}
        {data.partial && (
          <span className="badge warn">
            ⏳ Highlights so far — {data.partial.makes} {data.partial.makes === 1 ? "moment" : "moments"} · still processing
          </span>
        )}
      </div>
      {isPlayerReel && (
        <p className="muted" style={{ marginTop: 0 }}>
          Every moment for {idn.display || reel.player_label} in this game.
        </p>
      )}
      <SegmentPlayer
        src={playbackUrl}
        segments={included}
        playRequest={playRequest}
      />
      <h2 style={{ marginTop: 34, fontSize: 26 }}>Moments in this reel</h2>
      {noJob ? (
        <p className="muted">This recording is saved in your library — highlights haven&rsquo;t been generated yet, and they won&rsquo;t start on their own. The full film is above.</p>
      ) : included.length === 0 && data.jobStatus === "done" ? (
        <p className="muted">Processing finished — the AI didn&rsquo;t find highlight moments in this footage. The full film is above.</p>
      ) : included.length === 0 && data.jobStatus && data.jobStatus !== "done" ? (
        <p className="muted">Still processing — moments will appear here as the AI finds them. The film so far is above.</p>
      ) : (
        <p className="muted">The AI found these moments in your game film. Preview any moment on its own, or share a single clip.</p>
      )}
      {noJob && (
        <div className="panel" style={{ marginTop: 16 }}>
          <h3 style={{ textTransform: "uppercase", letterSpacing: "0.03em", marginTop: 0 }}>
            Generate highlights
          </h3>
          <p className="muted" style={{ marginTop: 0 }}>
            Run the AI over this recording to find the moments worth keeping and
            build the highlight reel. Nothing is processed until you ask.
          </p>
          <button className="btn" onClick={generateHighlights} disabled={generating}>
            {generating ? "Starting…" : "Generate highlights"}
          </button>
          {genErr && <p className="error" style={{ marginBottom: 0 }}>{genErr}</p>}
        </div>
      )}
      {segments.map((s) => (
        <div key={s.id}>
          <div className={`seg${s.included ? "" : " off"}`}>
            <span>
              <strong>{s.label}</strong>{" "}
              <span className="muted">
                {fmtTime(Number(s.start_s))}–{fmtTime(Number(s.end_s))} · {s.moment_type}
              </span>
              {sharedClipIds.has(s.id) && <span className="badge live" style={{ marginLeft: 8 }}>● Shared</span>}
            </span>
            <span className="row" style={{ gap: 8 }}>
              <button
                className="btn small ghost"
                onClick={() => setShareSegId(shareSegId === s.id ? null : s.id)}
                disabled={!s.included}
              >
                Share
              </button>
              <button
                className="btn small ghost"
                onClick={() => setPlayRequest({ index: includedIdx(s), nonce: Date.now() })}
                disabled={!s.included}
              >
                ▶ Preview
              </button>
            </span>
          </div>
          {shareSegId === s.id && (
            <ClipShareForm segment={s} reelId={id} premium={Boolean(me?.premium)} onShared={loadShares} />
          )}
        </div>
      ))}
      {data.gameReel && isPlayerReel && (
        <p style={{ marginTop: 26 }}>
          <a href={`/reels/${data.gameReel.id}`}>← The game reel — all {data.gameReel.moment_count} moments from this game</a>
        </p>
      )}
      {!isPlayerReel && data.playerReels && data.playerReels.length > 0 && (
        <Roster playerReels={data.playerReels} premium={Boolean(me?.premium)} />
      )}
      {!noJob && (
      <div className="panel" style={{ marginTop: 30 }}>
        <h3 style={{ textTransform: "uppercase", letterSpacing: "0.03em", marginTop: 0 }}>
          Share by email
        </h3>
        <p className="muted" style={{ marginTop: 0 }}>
          {me && !me.premium
            ? `Free plan: share this game reel with up to ${me.limits.maxShareRecipients} people.`
            : "Send this reel to your team — families, players, coaches."}{" "}
          Each person gets an email with a private link that plays just this
          reel — nothing is posted publicly, and the link works only while
          this share exists.
        </p>
        <RecipientInput rec={rec} onSubmit={shareByEmail} submitLabel="Share reel" />
        {shareResult && (
          <div className="notice" style={{ marginTop: 14 }}>
            <p style={{ margin: 0 }}>{deliverySentence(shareResult, "reel")}</p>
          </div>
        )}
        {shares.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <strong style={{ fontSize: 13, textTransform: "uppercase", letterSpacing: "0.03em" }}>
              Share history
            </strong>
            {shares.map((s) => {
              const seg = s.segment_id ? segments.find((x) => x.id === s.segment_id) : null;
              return (
                <div key={s.id} className="seg" style={{ marginTop: 8 }}>
                  <span style={{ fontSize: 14 }}>
                    <strong>{s.segment_id ? `Clip${seg ? ` · ${seg.label}` : ""}` : "Reel"}</strong>{" "}
                    <span className="muted">
                      {shareStatusText(s)} · {new Date(s.created_at).toLocaleDateString()}
                    </span>
                  </span>
                  <button
                    className="btn small ghost"
                    type="button"
                    title="Revoke this share — its emailed link stops working"
                    onClick={() => revokeShare(s.id)}
                  >
                    Revoke
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
