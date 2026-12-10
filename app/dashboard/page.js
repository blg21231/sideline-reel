"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { api } from "../../lib/api";
import { groupByPlayer, sortPlayers } from "../../lib/players";
import UpgradeButton from "../../components/UpgradeButton";

// My Reels is organized by the entity model: a GAMES tab (one card
// per game; the game page holds the game reel and the roster) and a
// PLAYERS tab (one entry per player across all games, grouped by
// team + number; opening a player lists their per-game player reels).

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// Card badge for an unfinished job. Processing is page-driven, so a
// job nobody has driven for over an hour is not "processing" in any
// honest sense — abandoned test jobs sat wearing PROCESSING badges
// for days (Dec 4–7, 2026). Display only: the badge reads the job's
// updated_at and never writes status; a fresh job shows its status
// exactly as before, and opening the game resumes a paused one.
const STALE_JOB_MS = 60 * 60 * 1000; // 1 hour
function jobBadgeLabel(job) {
  if (
    job.status === "processing" &&
    job.updated_at &&
    Date.now() - new Date(job.updated_at).getTime() > STALE_JOB_MS
  ) {
    return "Paused — open to resume";
  }
  return `${job.status}…`;
}

export default function DashboardPage() {
  const router = useRouter();
  const [reels, setReels] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [me, setMe] = useState(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState("games");
  const [query, setQuery] = useState("");
  const [playerSort, setPlayerSort] = useState("number");
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [generatingId, setGeneratingId] = useState(null);
  const [genErr, setGenErr] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) return router.replace("/login");
      load();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const load = () => {
    api("/reels/mine").then(setReels).catch((e) => setErr(e.message));
    api("/jobs").then(setJobs).catch(() => {});
    api("/me").then(setMe).catch(() => {});
  };

  // Poll while any job is still queued/processing, and while a
  // finished livestream's recording is still uploading (a pending
  // placeholder entry) — so the placeholder is replaced by the real
  // library entry on its own when the upload lands.
  useEffect(() => {
    const jobActive = jobs.some((j) => j.status === "queued" || j.status === "processing");
    const uploadPending = (reels || []).some((r) => r.pending_upload);
    if (!jobActive && !uploadPending) return;
    const h = setInterval(load, 2500);
    return () => clearInterval(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, reels]);

  const jobFor = (reel) => jobs.find((j) => j.id === reel.job_id);
  const q = query.trim().toLowerCase();

  // Generate highlights for a saved recording that has no job yet
  // (a finished livestream): the same POST /jobs the upload flow
  // uses. The reload picks up the real reel + queued job, and the
  // poll-while-active effect above takes it from there.
  const generateFor = async (g) => {
    setGenErr("");
    setGeneratingId(g.upload.id);
    try {
      await api("/jobs", {
        method: "POST",
        body: { uploadId: g.upload.id, presets: ["goals"] },
      });
      load();
    } catch (e) {
      setGenErr(e.message);
    } finally {
      setGeneratingId(null);
    }
  };

  // ---- Games: one entity per upload ----
  const games = useMemo(() => {
    if (!reels) return [];
    const byUpload = new Map();
    for (const r of reels) {
      if (!byUpload.has(r.upload_id)) byUpload.set(r.upload_id, { upload: r.upload, reels: [] });
      byUpload.get(r.upload_id).reels.push(r);
    }
    const out = [...byUpload.values()].map(({ upload, reels: rs }) => {
      const gameReel = rs.find((r) => r.kind !== "player") || rs[0];
      const playerReels = rs.filter((r) => r.kind === "player");
      const players = groupByPlayer(playerReels);
      const created = rs.reduce(
        (min, r) => (r.created_at && (!min || r.created_at < min) ? r.created_at : min),
        null
      );
      return {
        upload,
        gameReel,
        title: upload?.title || gameReel?.title || "Untitled game",
        poster: gameReel?.poster_url || playerReels[0]?.poster_url || null,
        date: created,
        moments: gameReel?.moment_count ?? playerReels.reduce((a, r) => a + (r.moment_count ?? 0), 0),
        playerCount: players.length,
        job: gameReel ? jobFor(gameReel) : null,
        // A finished livestream whose recording is still uploading:
        // the entry is a placeholder (no upload/reel exists yet) and
        // renders as a status card, not a playable game.
        pending: Boolean(gameReel?.pending_upload),
      };
    });
    out.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reels, jobs]);

  // ---- Players: one entity per (team + number) across all games ----
  const players = useMemo(() => {
    if (!reels) return [];
    const playerReels = reels.filter((r) => r.kind === "player");
    const grouped = groupByPlayer(playerReels).map((g) => {
      const byGame = new Map();
      for (const r of g.items) {
        if (!byGame.has(r.upload_id)) byGame.set(r.upload_id, { upload: r.upload, reels: [] });
        byGame.get(r.upload_id).reels.push(r);
      }
      const gameList = [...byGame.values()].map(({ upload, reels: rs }) => ({
        upload,
        title: upload?.title || rs[0]?.title || "Untitled game",
        date: rs.reduce((min, r) => (r.created_at && (!min || r.created_at < min) ? r.created_at : min), null),
        // Variant reels of one player report the same identity-merged
        // count for the game — take the max, never the sum.
        moments: Math.max(0, ...rs.map((r) => r.moment_count ?? 0)),
        openReel: rs.reduce((a, b) => ((b.moment_count ?? 0) > (a.moment_count ?? 0) ? b : a)),
        locked: rs.every((r) => r.locked),
      }));
      gameList.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      return {
        ...g,
        games: gameList,
        gameCount: gameList.length,
        locked: g.items.every((i) => i.locked),
        poster_url: g.poster_url || g.items[0]?.poster_url || null,
      };
    });
    return sortPlayers(grouped, playerSort);
  }, [reels, playerSort]);

  const visibleGames = q
    ? games.filter(
        (g) =>
          g.title.toLowerCase().includes(q) ||
          (g.upload?.team_name || "").toLowerCase().includes(q)
      )
    : games;
  const visiblePlayers = q
    ? players.filter((p) => p.identity.display.toLowerCase().includes(q))
    : players;
  const activePlayer = selectedPlayer
    ? players.find((p) => p.identity.key === selectedPlayer) || null
    : null;

  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between", marginTop: 26 }}>
        <div>
          <span className="eyebrow">Your library</span>
          <h1 style={{ fontSize: 38, marginTop: 8 }}>My reels</h1>
        </div>
        <Link href="/upload" className="btn">+ Upload a game</Link>
      </div>
      {me && (
        <div className="panel tierbar">
          {me.premium ? (
            <>
              <span className="badge volt">★ Premium</span>
              <span className="muted">
                Unlimited uploads (games up to 3 hours), individual player reels unlocked,
                share any reel with anyone.
              </span>
            </>
          ) : (
            <>
              <span className="badge">Free plan</span>
              <span className="muted">
                {me.usage.uploadsThisMonth} of {me.limits.monthlyUploads} free upload used this
                month · games under 30 minutes · player reels locked · share game reels with up
                to {me.limits.maxShareRecipients} people.
              </span>
              <UpgradeButton className="btn small" />
            </>
          )}
        </div>
      )}
      {err && <p className="error">{err}</p>}
      {genErr && <p className="error">{genErr}</p>}
      {!reels && !err && <p className="muted">Loading your reels…</p>}
      {reels && reels.length === 0 && (
        <div className="panel" style={{ marginTop: 20, textAlign: "center", padding: 38 }}>
          <div style={{ fontSize: 34 }}>🎬</div>
          <h3 style={{ margin: "10px 0 6px", textTransform: "uppercase" }}>No reels yet</h3>
          <p className="muted" style={{ maxWidth: 420, margin: "0 auto 18px" }}>
            Upload your first game and the AI will find the moments worth keeping.
          </p>
          <Link href="/upload" className="btn">Upload a game</Link>
        </div>
      )}
      {reels && reels.length > 0 && !activePlayer && (
        <>
          <div className="row" style={{ marginTop: 22 }}>
            <button
              type="button"
              className={tab === "games" ? "btn" : "btn ghost"}
              onClick={() => setTab("games")}
            >
              Games
            </button>
            <button
              type="button"
              className={tab === "players" ? "btn" : "btn ghost"}
              onClick={() => setTab("players")}
            >
              Players
            </button>
            <input
              className="input"
              type="search"
              placeholder={tab === "games" ? "Search games…" : "Search players…"}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ flex: 1, minWidth: 160 }}
            />
            {tab === "players" && (
              <select
                className="input"
                value={playerSort}
                onChange={(e) => setPlayerSort(e.target.value)}
                style={{ width: "auto" }}
              >
                <option value="number">Sort: jersey number</option>
                <option value="moments">Sort: most moments</option>
              </select>
            )}
          </div>

          {tab === "games" && (
            <>
              {visibleGames.length === 0 && <p className="muted" style={{ marginTop: 18 }}>No games match that search.</p>}
              <div className="grid">
                {visibleGames.map((g) => (
                  <div key={g.gameReel.id} className={g.pending ? "card" : "card hoverable"}>
                    <div className="posterwrap">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={g.poster || "/hero.jpg"} alt="" className="poster" />
                      {g.pending ? (
                        <span className="lockbadge" aria-hidden="true">⏳ Uploading</span>
                      ) : (
                        <span className="playbadge" aria-hidden="true">▶</span>
                      )}
                    </div>
                    <div className="cardBody">
                      <strong>{g.title}</strong>
                      <span className="muted">
                        {[g.upload?.team_name, fmtDate(g.date)].filter(Boolean).join(" · ")}
                      </span>
                      {g.pending ? (
                        <span className="muted">
                          Uploading recording — it will be ready to view soon.
                        </span>
                      ) : (
                        <span className="muted">
                          {g.moments} {g.moments === 1 ? "moment" : "moments"} · {g.playerCount}{" "}
                          {g.playerCount === 1 ? "player" : "players"}
                        </span>
                      )}
                      <span className="row" style={{ gap: 7, marginTop: 4 }}>
                        <span className="badge">Game reel</span>
                        <span className="badge">Private — yours only</span>
                        {g.pending && (
                          <span className="badge warn">Uploading recording…</span>
                        )}
                        {!g.pending && g.gameReel.job_id == null && (
                          <span className="badge warn">Highlights not generated</span>
                        )}
                        {g.job && g.job.status !== "done" && (
                          <span className="badge warn">{jobBadgeLabel(g.job)}</span>
                        )}
                        {g.job && g.job.status !== "done" && g.job.progress?.partialReel && (
                          <span className="badge warn">
                            ⏳ Highlights so far — {g.job.progress.partialReel.makes}{" "}
                            {g.job.progress.partialReel.makes === 1 ? "moment" : "moments"}
                          </span>
                        )}
                        {g.job?.engine === "fallback" && <span className="badge warn">demo detector</span>}
                      </span>
                      {!g.pending && (
                      <span className="row" style={{ marginTop: 8, gap: 14, alignItems: "center" }}>
                        <Link href={`/reels/${g.gameReel.id}`}>Open game →</Link>
                        {g.gameReel.job_id == null && (
                          <button
                            type="button"
                            className="btn small"
                            disabled={generatingId === g.upload.id}
                            onClick={() => generateFor(g)}
                          >
                            {generatingId === g.upload.id ? "Starting…" : "Generate highlights"}
                          </button>
                        )}
                      </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === "players" && (
            <>
              {visiblePlayers.length === 0 && (
                <p className="muted" style={{ marginTop: 18 }}>
                  {players.length === 0
                    ? "No players yet — player reels appear here once a game is processed."
                    : "No players match that search."}
                </p>
              )}
              <div className="grid">
                {visiblePlayers.map((p) => (
                  <div key={p.identity.key} className="card hoverable">
                    <div className="posterwrap">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={p.poster_url || "/hero.jpg"}
                        alt=""
                        className={`poster${p.locked ? " blurred" : ""}`}
                      />
                      {p.locked ? (
                        <span className="lockbadge" aria-hidden="true">🔒 Premium</span>
                      ) : (
                        <span className="playbadge" aria-hidden="true">▶</span>
                      )}
                    </div>
                    <div className="cardBody">
                      <strong>{p.identity.display || "Player"}</strong>
                      <span className="muted">
                        {p.moment_count} {p.moment_count === 1 ? "moment" : "moments"} · {p.gameCount}{" "}
                        {p.gameCount === 1 ? "game" : "games"}
                      </span>
                      <span className="row" style={{ gap: 7, marginTop: 4 }}>
                        <span className="badge volt">Player</span>
                        {p.locked && <span className="badge warn">Locked — Premium</span>}
                      </span>
                      <span className="row" style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className="btn small ghost"
                          onClick={() => setSelectedPlayer(p.identity.key)}
                        >
                          View player →
                        </button>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {activePlayer && (
        <div style={{ marginTop: 22 }}>
          <button type="button" className="btn ghost small" onClick={() => setSelectedPlayer(null)}>
            ← All players
          </button>
          <div className="row" style={{ marginTop: 14 }}>
            <h2 style={{ fontSize: 30, margin: 0 }}>{activePlayer.identity.display || "Player"}</h2>
            {activePlayer.locked && <span className="badge warn">🔒 Locked — Premium</span>}
          </div>
          <p className="muted">
            {activePlayer.moment_count} {activePlayer.moment_count === 1 ? "moment" : "moments"}{" "}
            across {activePlayer.gameCount} {activePlayer.gameCount === 1 ? "game" : "games"}.
            Open a game to watch this player&rsquo;s reel from it.
          </p>
          {activePlayer.games.map((g) => (
            <div key={g.openReel.id} className="seg">
              <span>
                <strong>{g.title}</strong>{" "}
                <span className="muted">
                  {[fmtDate(g.date), `${g.moments} ${g.moments === 1 ? "moment" : "moments"}`]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {g.locked ? (
                <Link className="btn small ghost" href={`/reels/${g.openReel.id}`}>🔒 View</Link>
              ) : (
                <Link className="btn small ghost" href={`/reels/${g.openReel.id}`}>▶ Watch reel</Link>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
