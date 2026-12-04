"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { api } from "../../lib/api";
import UpgradeButton from "../../components/UpgradeButton";

export default function DashboardPage() {
  const router = useRouter();
  const [reels, setReels] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [me, setMe] = useState(null);
  const [err, setErr] = useState("");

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

  // Poll while any job is still queued/processing.
  useEffect(() => {
    if (!jobs.some((j) => j.status === "queued" || j.status === "processing")) return;
    const h = setInterval(load, 2500);
    return () => clearInterval(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs]);

  const jobFor = (reel) => jobs.find((j) => j.id === reel.job_id);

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
      <div className="grid">
        {reels &&
          reels.map((r) => {
            const job = jobFor(r);
            return (
              <div key={r.id} className="card hoverable">
                <div className="posterwrap">
                  {r.poster_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.poster_url} alt="" className={`poster${r.locked ? " blurred" : ""}`} />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src="/hero.jpg" alt="" className={`poster${r.locked ? " blurred" : ""}`} />
                  )}
                  {r.locked ? (
                    <span className="lockbadge" aria-hidden="true">🔒 Premium</span>
                  ) : (
                    <span className="playbadge" aria-hidden="true">▶</span>
                  )}
                </div>
                <div className="cardBody">
                  <strong>{r.title}</strong>
                  <span className="muted">
                    {r.kind === "player"
                      ? `${r.player_label || "Player"} · ${r.moment_count ?? 0} ${(r.moment_count ?? 0) === 1 ? "moment" : "moments"} found`
                      : [r.upload?.team_name, r.upload?.player_name].filter(Boolean).join(" · ")}
                  </span>
                  <span className="row" style={{ gap: 7, marginTop: 4 }}>
                    {r.kind === "player" && <span className="badge volt">Player reel</span>}
                    {r.locked && <span className="badge warn">Locked — Premium</span>}
                    <span className="badge">Private — yours only</span>
                    {job && job.status !== "done" && <span className="badge warn">{job.status}…</span>}
                    {job?.engine === "fallback" && <span className="badge warn">demo detector</span>}
                  </span>
                  <span className="row" style={{ marginTop: 8 }}>
                    <Link href={`/reels/${r.id}`}>Open reel →</Link>
                  </span>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
