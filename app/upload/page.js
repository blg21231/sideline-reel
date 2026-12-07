"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { api } from "../../lib/api";
import { readDuration, putWithProgress } from "../../lib/frames";
import UpgradeButton from "../../components/UpgradeButton";

const MAX_MB = 10240; // matches backend + storage limit (10 GB, raised 2026-12-04); real game footage is multi-GB

// Count only IN-SCOPE windows (offsets under the 10-minute cap)
// in a progress map — a job planned before the cap existed can
// carry spliced/judged entries beyond it, and those must not push
// the displayed progress past 100% or distort the ETA.
function countInScope(map, capS) {
  const keys = Object.keys(map ?? {});
  if (!capS) return keys.length;
  return keys.filter((k) => Number(k) < capS).length;
}

// "About X min left at current pace" from the backend's rate
// samples ({t, n} of spliced+judged over time). Uses the recent
// window (last ~90s of samples) so the estimate tracks speedups;
// returns null until there is enough progress to estimate honestly.
function etaText(jobInfo) {
  const p = jobInfo?.progress;
  const total = p?.windowsTotal;
  if (!total) return null;
  const done = countInScope(p.spliced, p.capSeconds) + countInScope(p.judged, p.capSeconds);
  const remaining = 2 * total - done;
  if (done < 4 || remaining <= 0) return null;
  const samples = (p.rateSamples ?? []).filter((s) => s && s.t && typeof s.n === "number");
  let ratePerMin = null;
  if (samples.length >= 2) {
    const last = samples[samples.length - 1];
    let first = samples[0];
    for (const s of samples) {
      if (last.t - s.t <= 90000) { first = s; break; }
    }
    const spanMin = (last.t - first.t) / 60000;
    if (spanMin >= 0.25 && last.n > first.n) ratePerMin = (last.n - first.n) / spanMin;
  }
  if (!ratePerMin) {
    // Fallback for jobs without samples yet: overall average pace.
    const started = jobInfo?.job?.created_at ? Date.parse(jobInfo.job.created_at) : null;
    if (started) {
      const elapsedMin = (Date.now() - started) / 60000;
      if (elapsedMin >= 0.5) ratePerMin = done / elapsedMin;
    }
  }
  if (!ratePerMin || ratePerMin <= 0) return null;
  const mins = Math.max(1, Math.round(remaining / ratePerMin));
  return `About ${mins} min left at current pace.`;
}

export default function UploadPage() {
  const router = useRouter();
  const fileRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [file, setFile] = useState(null);
  const [drag, setDrag] = useState(false);
  const [title, setTitle] = useState("");
  const [team, setTeam] = useState("");
  const [stage, setStage] = useState(""); // '' | uploading | preparing | processing
  const [progress, setProgress] = useState(0);
  const [uploadStat, setUploadStat] = useState(null); // {loaded, total, rateMBs} during the upload phase
  const [prepElapsed, setPrepElapsed] = useState(0); // seconds spent in the bounded length-check step
  const uploadSamplesRef = useRef([]); // {t, loaded} samples for the live transfer rate
  const [err, setErr] = useState("");
  const [me, setMe] = useState(null);
  const [upgradeBlock, setUpgradeBlock] = useState("");
  const [jobInfo, setJobInfo] = useState(null);
  const [reelId, setReelId] = useState(null);
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) router.replace("/login");
      else {
        setReady(true);
        api("/me").then(setMe).catch(() => {});
      }
    });
  }, [router]);

  // Elapsed-seconds ticker for the length-check step, so the user
  // watches it count toward its hard 20s cap instead of staring at
  // a spinner that might never end.
  useEffect(() => {
    if (stage !== "preparing") return;
    setPrepElapsed(0);
    const started = Date.now();
    const iv = setInterval(() => setPrepElapsed(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(iv);
  }, [stage]);

  const pickFile = (f) => {
    if (!f) return;
    setErr("");
    setFile(f);
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    if (!file) return setErr("Choose a game video first.");
    if (file.size > MAX_MB * 1024 * 1024) return setErr(`That file is over the ${MAX_MB} MB limit for v1 uploads.`);
    try {
      setStage("uploading");
      setUploadStat(null);
      uploadSamplesRef.current = [];
      const { path, signedUrl } = await api("/uploads/sign", {
        method: "POST",
        body: { filename: file.name, sizeBytes: file.size },
      });
      await putWithProgress(
        signedUrl,
        file,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        ({ loaded, total, pct }) => {
          setProgress(pct);
          // Live transfer rate from the last ~4s of samples.
          const now = performance.now();
          const samples = uploadSamplesRef.current;
          samples.push({ t: now, loaded });
          while (samples.length > 2 && now - samples[0].t > 4000) samples.shift();
          const first = samples[0];
          let rateMBs = null;
          if (first && now > first.t && loaded > first.loaded) {
            rateMBs = (loaded - first.loaded) / ((now - first.t) / 1000) / (1024 * 1024);
          }
          setUploadStat({ loaded, total, rateMBs });
        }
      );
      // Bounded length check: metadata only, hard 20s cap, and a
      // null result simply means the server measures the video
      // instead. This step can never hang the journey (the old
      // frame-sampling version could, on multi-GB files).
      setStage("preparing");
      const duration = await readDuration(file, 20000);
      const upload = await api("/uploads", {
        method: "POST",
        body: {
          title: title || file.name,
          teamName: team,
          storagePath: path,
          durationS: duration ? Math.round(duration * 10) / 10 : null,
          sizeBytes: file.size,
        },
      });
      // No criteria to pick: per the PRD the AI finds the highlights
      // (starting with goals) and the player involved in each.
      const { job, reel } = await api("/jobs", {
        method: "POST",
        body: { uploadId: upload.id, presets: ["goals"] },
      });
      setReelId(reel.id);
      setStage("processing");
      // In-app pipeline: the backend advances the job in bounded
      // steps (splicing → judging → finalizing → rendering). This
      // page polls advance until the job settles.
      let jobState = null;
      // A failed poll never kills the flow: a long job will
      // inevitably hit a transient burst (e.g. a backend redeploy),
      // so the page keeps retrying with capped backoff instead of
      // giving up and orphaning the job.
      let pollFailures = 0;
      for (let i = 0; i < 900; i++) {
        let waitMs = 2000;
        try {
          jobState = await api(`/jobs/${job.id}/advance`, { method: "POST", body: {} });
          pollFailures = 0;
          setReconnecting(false);
          setJobInfo(jobState);
          if (jobState.job.status === "done" || jobState.job.status === "failed") break;
        } catch {
          pollFailures += 1;
          if (pollFailures >= 3) setReconnecting(true);
          waitMs = Math.min(2000 * 2 ** (pollFailures - 1), 15000);
        }
        await new Promise((r) => setTimeout(r, waitMs));
      }
      if (jobState?.job.status === "failed") {
        throw new Error(jobState.job.error || "Processing failed — please try again.");
      }
      router.push(`/reels/${reel.id}`);
    } catch (e2) {
      if (e2.code === "UPGRADE_REQUIRED") setUpgradeBlock(e2.message);
      else setErr(e2.message);
      setStage("");
    }
  };

  // Processing-phase display numbers, in-scope under the cap and
  // clamped — a job planned before the cap can carry spliced/judged
  // entries beyond its (now capped) windowsTotal.
  const proc = jobInfo?.progress;
  const splicedN = countInScope(proc?.spliced, proc?.capSeconds);
  const judgedN = countInScope(proc?.judged, proc?.capSeconds);
  const totalW = proc?.windowsTotal ?? 0;
  const procPct = totalW
    ? Math.min(100, Math.round(((splicedN + judgedN) / (2 * totalW)) * 100))
    : 0;
  const cappedGame = Boolean(proc?.windowsTotalFull && proc.windowsTotalFull > totalW);

  if (!ready) return <p className="muted" style={{ marginTop: 40 }}>Checking your session…</p>;
  return (
    <div style={{ maxWidth: 680, margin: "28px auto" }}>
      <span className="eyebrow">New reel</span>
      <h1 style={{ fontSize: 38, margin: "10px 0 6px" }}>Upload a game</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        One video and a title. The AI finds the goals and the players in them,
        and builds your game reel and player reels.
      </p>
      <p className="notice">
        Proof of concept: we analyze the <strong>first 10 minutes</strong> of your game.
        Upload the full game if you like — your reels are built from those first 10 minutes.
      </p>
      {me && !me.premium && (
        <p className="notice">
          Free plan: {me.usage.uploadsThisMonth} of {me.limits.monthlyUploads} upload used this
          month · footage under 30 minutes · individual player reels are generated but locked
          (Premium).{" "}
          {me.usage.uploadsThisMonth >= me.limits.monthlyUploads
            ? "You've reached this month's free upload."
            : ""}
        </p>
      )}
      {upgradeBlock && (
        <div className="panel" style={{ marginTop: 16, borderColor: "var(--volt)" }}>
          <strong>That&rsquo;s a Premium move.</strong>
          <p className="muted" style={{ margin: "6px 0 12px" }}>{upgradeBlock}</p>
          <UpgradeButton />
        </div>
      )}
      <form onSubmit={submit} className="panel" style={{ marginTop: 18 }}>
        <label style={{ marginTop: 0 }}>Game video</label>
        <div
          className={`dropzone${drag ? " drag" : ""}`}
          role="button"
          tabIndex={0}
          aria-label="Choose a game video"
          onClick={() => fileRef.current?.click()}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileRef.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pickFile(e.dataTransfer.files?.[0]); }}
        >
          <div className="dz-icon">🎥</div>
          {file ? (
            <>
              <strong>{file.name}</strong>
              <span className="muted">{(file.size / 1024 / 1024).toFixed(1)} MB — click to choose a different video</span>
            </>
          ) : (
            <>
              <strong>Drag your game video here, or click to browse</strong>
              <span className="muted">MP4 or MOV, up to {MAX_MB} MB. Your film stays private.</span>
            </>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="video/*"
          hidden
          onChange={(e) => pickFile(e.target.files[0])}
        />
        <label>Title</label>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Hawks vs Riverton — Oct 12" />
        <label>Team</label>
        <input className="input" value={team} onChange={(e) => setTeam(e.target.value)} placeholder="Westside U12 Hawks" />
        {stage === "uploading" && (
          <div style={{ marginTop: 18 }}>
            <div className="progress"><div style={{ width: `${progress}%` }} /></div>
            <p className="muted">
              Uploading… {progress}%
              {uploadStat
                ? ` — ${(uploadStat.loaded / 1048576).toFixed(1)} of ${(uploadStat.total / 1048576).toFixed(1)} MB${
                    uploadStat.rateMBs ? ` · ~${uploadStat.rateMBs.toFixed(1)} MB/s` : ""
                  }`
                : ""}
            </p>
            <p className="muted" style={{ marginTop: 2 }}>
              Your video goes straight to private storage — nothing is processed on your
              phone or computer. Next: a quick length check, then the AI starts on the
              first 10 minutes.
            </p>
          </div>
        )}
        {stage === "preparing" && (
          <div style={{ marginTop: 18 }}>
            <p className="muted">
              ⏳ Reading your video&rsquo;s length… {prepElapsed}s
            </p>
            <p className="muted" style={{ marginTop: 2 }}>
              This step is capped at 20 seconds and can never block your reel: if your
              browser can&rsquo;t read the file, the server measures it instead. Next:
              your game is registered and processing starts.
            </p>
          </div>
        )}
        {stage === "processing" && <p className="muted" style={{ marginTop: 18 }}>🤖 AI is finding your moments… the first 10 minutes of your game take a few minutes to analyze.</p>}
        {stage === "processing" && cappedGame && (
          <p className="muted" style={{ marginTop: 6 }}>
            This game is longer than 10 minutes — proof-of-concept scope covers the first
            10 minutes ({totalW} clips), and your reels are built from those.
          </p>
        )}
        {stage === "processing" && totalW > 0 && (
          <div style={{ marginTop: 12 }}>
            <div className="progress"><div style={{ width: `${procPct}%` }} /></div>
          </div>
        )}
        {stage === "processing" && (jobInfo || reconnecting) && (
          <p className="muted" style={{ marginTop: 6 }}>
            {reconnecting
              ? "Reconnecting…"
              : jobInfo.stage === "splicing" && totalW
              ? judgedN > 0
                ? `Cutting clips and checking plays… ${splicedN} of ${totalW} clips cut · ${judgedN} checked · ${proc.makes ?? 0} highlights found so far.`
                : `Splicing the game film into clips… ${splicedN} of ${totalW} clips cut · ${judgedN} checked · ${proc.makes ?? 0} highlights found so far.`
              : jobInfo.stage === "judging" && totalW
                ? `Checking every play… ${judgedN} of ${totalW} clips checked · ${proc.makes ?? 0} highlights found so far.`
                : jobInfo.stage === "finalizing"
                  ? "Assembling your reels from the confirmed scores…"
                  : jobInfo.stage === "rendering"
                    ? "Building your game reel and player reels…"
                    : "Preparing your game…"}
          </p>
        )}
        {stage === "processing" && etaText(jobInfo) && (
          <p className="muted" style={{ marginTop: 2 }}>{etaText(jobInfo)}</p>
        )}
        {stage === "processing" && reelId && jobInfo?.progress?.partialReel && (
          <div className="panel" style={{ marginTop: 14, borderColor: "var(--volt)" }}>
            <strong>▶ Your highlights reel so far is ready to watch.</strong>
            <p className="muted" style={{ margin: "6px 0 10px" }}>
              {jobInfo.progress.partialReel.makes}{" "}
              {jobInfo.progress.partialReel.makes === 1 ? "moment" : "moments"} found so far — the
              reel keeps growing as the AI checks the rest of the first 10 minutes.
            </p>
            <a className="btn" href={`/reels/${reelId}`} target="_blank" rel="noreferrer">
              Watch highlights so far →
            </a>
          </div>
        )}
        {stage === "processing" && (jobInfo?.highlights?.length ?? 0) > 0 && (
          <div style={{ marginTop: 16 }}>
            <label style={{ marginTop: 0 }}>Highlights so far</label>
            <div style={{ display: "grid", gap: 12 }}>
              {jobInfo.highlights.map((h) => (
                <div key={h.id} className="panel" style={{ padding: 12 }}>
                  {h.clipUrl ? (
                    <video
                      src={h.clipUrl}
                      controls
                      preload="metadata"
                      style={{ width: "100%", borderRadius: 8, background: "#000" }}
                    />
                  ) : (
                    <div
                      className="muted"
                      style={{
                        border: "1px dashed var(--border, #333)",
                        borderRadius: 8,
                        padding: "18px 12px",
                        textAlign: "center",
                      }}
                    >
                      ⏳ Clip rendering…
                    </div>
                  )}
                  <p style={{ margin: "8px 0 0" }}>
                    <strong>{h.timeLabel}</strong> — {h.label}
                    {h.player_label ? <span className="muted"> · {h.player_label}</span> : null}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
        {err && <p className="error">{err}</p>}
        <button className="btn" style={{ marginTop: 20, width: "100%" }} disabled={Boolean(stage)}>
          {stage ? "Working…" : "Upload & build my reel"}
        </button>
      </form>
    </div>
  );
}
