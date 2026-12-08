"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { api } from "../../lib/api";
import { readDuration, putWithProgress } from "../../lib/frames";
import UpgradeButton from "../../components/UpgradeButton";

const MAX_MB = 10240; // matches backend + storage limit (10 GB, raised 2026-12-04); real game footage is multi-GB

// The job THIS browser session started (or explicitly resumed).
// Only this job may auto-attach on page load — a bare visit to
// /upload always renders the fresh form, even when the account
// has other games still processing (Dec 7, 2026: the reattach
// effect dropped Bruce into an old abandoned job's processing
// view when he came to start a NEW game, and kept that job
// looking fresh). Other in-flight jobs are offered as a link.
const SESSION_JOB_KEY = "sidelineReelActiveJobId";

function readSessionJobId() {
  try {
    return sessionStorage.getItem(SESSION_JOB_KEY);
  } catch {
    return null;
  }
}

function writeSessionJobId(jobId) {
  try {
    if (jobId) sessionStorage.setItem(SESSION_JOB_KEY, jobId);
    else sessionStorage.removeItem(SESSION_JOB_KEY);
  } catch {}
}

// Count only IN-SCOPE windows (offsets under the plan's analysis cap)
// in a progress map — a job planned before the cap existed can
// carry spliced/judged entries beyond it, and those must not push
// the displayed progress past 100% or distort the ETA.
function countInScope(map, capS) {
  const keys = Object.keys(map ?? {});
  if (!capS) return keys.length;
  return keys.filter((k) => Number(k) < capS).length;
}

// "About X min left at current pace" — WHOLE-RUN rate on the
// judged basis. The previous version summed per-stage remainders,
// each priced at a stage rate derived from gap-clamped "active"
// time; on the 809-window Olympic test (Dec 7, 2026) it printed
// "26 min left" at 75 judged while the run's own measured
// average already said ~38 — the active-time clamp excluded the
// dead time between bursts, and the splice term priced splicing
// as if it ran after judging instead of feeding it. Rules now:
//  - ONE rate: judged completions over the WHOLE run's measured
//    span (first to last rate sample, real elapsed time). A
//    window counts only once fully settled — triage "no", or
//    double-verified for candidates — so the average prices in
//    every stage and stall the run has actually experienced, and
//    the estimate can never assume a pace faster than the run's
//    own measured average so far.
//  - Verify-backlog weighting: candidates triage found that the
//    strict pass has not settled yet finish at the VERIFY drain
//    rate, not the blended judged rate — a run whose triage
//    mostly says "no" can look fast while a verify queue grows
//    behind it. The drain rate is measured from this page's own
//    polls of verifyStats.windows (verifyPollRatePerMin), under
//    the same minimum-evidence gates; while it is not yet
//    measurable, the blended rate carries the whole remainder.
//  - Minimum evidence before any number: >= 8 judged units over
//    a >= 30s sample span. Below that, no numeric ETA at all —
//    never project from 1–3 samples.
//  - Every window judged but the job not done: what remains is
//    rendering/finalizing — a finishing state, never a count.
// (Rate samples are capped at 240 by the pipeline, oldest first;
// on very long jobs the "whole run" is the retained window of it,
// still the run's own measured average over that window.)
const ETA_MIN_UNITS = 8;
const ETA_MIN_SPAN_MS = 30000;

function wholeRunJudgedRatePerMin(samples) {
  const pts = (samples ?? []).filter(
    (s) => s && typeof s.t === "number" && typeof s.j === "number"
  );
  if (pts.length < 2) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (last.j < ETA_MIN_UNITS) return null;
  const units = last.j - first.j;
  if (units < 4) return null;
  const spanMs = last.t - first.t;
  if (spanMs < ETA_MIN_SPAN_MS) return null;
  return units / (spanMs / 60000);
}

// The verify drain rate from this page's own poll history of
// verifyStats.windows ({t, v} samples, one per distinct count the
// page observes): verified windows over the wall span in which
// they landed. Null until enough verifies have been watched.
function verifyPollRatePerMin(pollSamples) {
  const pts = (pollSamples ?? []).filter(
    (s) => s && typeof s.t === "number" && typeof s.v === "number"
  );
  if (pts.length < 2) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const gained = last.v - first.v;
  if (gained < 4) return null;
  const spanMs = last.t - first.t;
  if (spanMs < ETA_MIN_SPAN_MS) return null;
  return gained / (spanMs / 60000);
}

function etaText(jobInfo, verifyPollSamples) {
  const p = jobInfo?.progress;
  const total = p?.windowsTotal;
  if (!total) return null;
  const judgedN = countInScope(p.judged, p.capSeconds);
  if (judgedN >= total) {
    // Judging is complete; what remains is building the reels.
    return jobInfo?.job?.status === "done" ? null : "Finishing up — building your reels…";
  }
  const samples = (p.rateSamples ?? []).filter(
    (s) => s && s.t && (typeof s.s === "number" || typeof s.j === "number")
  );
  const rateJ = wholeRunJudgedRatePerMin(samples);
  if (!rateJ) return null;
  const remaining = total - judgedN;
  // Candidates found but not yet settled by the strict pass:
  // they finish at the verify drain rate, not the blended rate.
  const backlog = Math.min(
    remaining,
    Math.max(0, (p.triageStats?.candidates ?? 0) - (p.verifyStats?.windows ?? 0))
  );
  const rateV = backlog > 0 ? verifyPollRatePerMin(verifyPollSamples) : null;
  const mins =
    backlog > 0 && rateV
      ? (remaining - backlog) / rateJ + backlog / rateV
      : remaining / rateJ;
  return `About ${Math.max(1, Math.round(mins))} min left at current pace.`;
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
  const [otherJob, setOtherJob] = useState(null); // an in-flight job that is NOT this session's — offered as a resume link under the form, never auto-attached
  const [reconnecting, setReconnecting] = useState(false);
  const [resumePending, setResumePending] = useState(false); // upload registered, job start failed — retry affordance, never a dead button
  const [flowError, setFlowError] = useState(""); // terminal processing-view error (job failed only)
  const [watchNote, setWatchNote] = useState(""); // neutral note: this page stopped watching while the job itself is still processing — never an error
  const watchingRef = useRef(null); // jobId the observe loop is currently polling (loop guard)
  const verifyPollRef = useRef([]); // {t, v} — this page's own poll history of verifyStats.windows; the ETA's verify drain rate is measured from it
  const reelIdRef = useRef(null);
  const registeredRef = useRef(null); // the registered upload row, once POST /uploads succeeds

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

  // Poll history for the ETA's verify drain rate: one sample
  // per distinct verifyStats.windows count this page observes.
  useEffect(() => {
    const v = jobInfo?.progress?.verifyStats?.windows;
    if (typeof v !== "number") return;
    const arr = verifyPollRef.current;
    if (!arr.length || arr[arr.length - 1].v !== v) {
      arr.push({ t: Date.now(), v });
      if (arr.length > 400) arr.splice(0, arr.length - 400);
    }
  }, [jobInfo]);

  // The processing view OBSERVES the job — it never drives it.
  // Processing is owned by the standalone worker (Dec 7, 2026,
  // worker-ownership pass): this loop polls GET /jobs/:id on the
  // 2s cadence and renders from the job row until the job settles.
  // The page used to POST /jobs/:id/advance here, which made the
  // app a competing driver: its 75s claims fenced the worker out
  // of the very job the user was watching, and slice driving
  // hard-stuck fresh jobs whose adoption sweep outlasted a slice.
  // Every poll is timeout-bounded (lib/api.js), so a stalled call
  // rejects and the retry backoff below engages.
  const watchJob = async (jobId) => {
    if (watchingRef.current === jobId) return;
    watchingRef.current = jobId;
    let last = null;
    let pollFailures = 0;
    try {
      // No iteration cap: a full game can take well over an hour,
      // and the old 900-poll (~30 min) budget made the page declare
      // "Processing stopped" on healthy jobs that were still
      // running (Bruce's re-test, Dec 8, 2026). The page observes
      // until the job itself reaches a terminal state.
      for (;;) {
        let waitMs = 2000;
        try {
          last = await api(`/jobs/${jobId}`);
          pollFailures = 0;
          setReconnecting(false);
          setJobInfo(last);
          if (last.job.status === "done" || last.job.status === "failed") break;
        } catch {
          pollFailures += 1;
          if (pollFailures >= 3) setReconnecting(true);
          waitMs = Math.min(2000 * 2 ** (pollFailures - 1), 15000);
        }
        await new Promise((r) => setTimeout(r, waitMs));
      }
    } finally {
      if (watchingRef.current === jobId) watchingRef.current = null;
    }
    if (last?.job.status === "done") {
      writeSessionJobId(null); // settled — a later visit starts fresh
      if (reelIdRef.current) router.push(`/reels/${reelIdRef.current}`);
      else router.push("/dashboard");
    } else if (last?.job.status === "failed") {
      writeSessionJobId(null);
      setFlowError(last.job.error || "Processing failed — please try again.");
    } else if (last) {
      // The watch loop ended without a terminal state (e.g. the
      // component lifecycle cut it short) while the job itself is
      // still processing: that is a neutral note, NOT an error —
      // the worker keeps going regardless of this page.
      setWatchNote("Still processing — the worker keeps going on it even if you leave this page. Reload to keep watching here, or find the game in My Reels.");
    }
  };

  // Create the job for an already-registered upload and start
  // watching it. Used by submit and by the retry affordance shown
  // when job creation fails after the upload is safely registered.
  const startJob = async (uploadId) => {
    // No criteria to pick: per the PRD the AI finds the highlights
    // (starting with goals) and the player involved in each.
    const { job, reel } = await api("/jobs", {
      method: "POST",
      body: { uploadId, presets: ["goals"] },
    });
    writeSessionJobId(job.id); // this session's job — the only one page loads may auto-attach to
    setResumePending(false);
    setFlowError("");
    setWatchNote("");
    reelIdRef.current = reel.id;
    setReelId(reel.id);
    // Seed the processing view from the job row itself so stage,
    // counts, and the progress bar render from the first frame —
    // never a lone status sentence waiting on the first poll.
    setJobInfo({ job, stage: job.stage, progress: job.progress || {}, highlights: [] });
    setStage("processing");
    watchJob(job.id);
  };

  // Attach the processing view to a job row: resolve its game
  // reel, seed the view from the row, and start watching it.
  const attachJob = async (job) => {
    if (watchingRef.current) return;
    const reels = await api("/reels/mine").catch(() => []);
    const reel =
      (reels || []).find((r) => r.job_id === job.id && r.kind === "game") ||
      (reels || []).find((r) => r.job_id === job.id);
    if (watchingRef.current) return;
    if (reel) {
      reelIdRef.current = reel.id;
      setReelId(reel.id);
    }
    setJobInfo({ job, stage: job.stage, progress: job.progress || {}, highlights: [] });
    setStage("processing");
    watchJob(job.id);
  };

  // Explicitly resume an in-flight job that is not this
  // session's (the link under the form): it becomes the
  // session's job, so a later reload resumes it too.
  const resumeOther = async () => {
    const job = otherJob;
    if (!job) return;
    writeSessionJobId(job.id);
    setOtherJob(null);
    try {
      await attachJob(job);
    } catch {}
  };

  // Page load NEVER hijacks the form. Auto-attach happens only
  // for the job this session started or explicitly resumed
  // (sessionStorage) and only while it is still in flight — the
  // same-session reload case. Any OTHER in-flight job is
  // surfaced as a resume link under the form; a visit with
  // neither renders the fresh upload form, always.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      try {
        const jobs = await api("/jobs");
        if (cancelled) return;
        const list = jobs || [];
        const sessionId = readSessionJobId();
        const mine = sessionId ? list.find((j) => j.id === sessionId) : null;
        if (mine && (mine.status === "queued" || mine.status === "processing")) {
          await attachJob(mine);
          return;
        }
        if (sessionId) writeSessionJobId(null); // settled or gone — stop offering it
        const other = list.find(
          (j) => j.id !== sessionId && (j.status === "queued" || j.status === "processing")
        );
        if (other && !cancelled) setOtherJob(other);
      } catch {}
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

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
      // Bounded length check: metadata only, hard 5s cap, and a
      // null result simply means the server measures the video
      // instead (it did exactly that on the Dec 7, 2026 re-test).
      // Duration is cosmetic to registration, so this step is kept
      // SHORT — it must never gate the transition to processing.
      setStage("preparing");
      const duration = await readDuration(file, 5000);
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
      // From here the upload EXISTS server-side. Whatever happens
      // next, the UI transitions to the processing view — server
      // state is the truth — and a failure surfaces a retry
      // affordance there instead of resetting the form behind a
      // dead "Working…" button.
      registeredRef.current = upload;
      try {
        await startJob(upload.id);
      } catch (e2) {
        if (e2.code === "UPGRADE_REQUIRED") {
          setUpgradeBlock(e2.message);
          setStage("");
        } else {
          setStage("processing");
          setResumePending(true);
        }
      }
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
  // The stage headline names the DOMINANT activity: once every
  // in-scope clip is cut — or judging has checked more windows than
  // remain uncut — the headline is the checking wording alone, even
  // if the backend stage still reads "splicing" (one unsettled
  // window kept it on the combined label at 59 of 60 cut, Dec 7, 2026).
  const judgingDominant = totalW > 0 && (splicedN >= totalW || judgedN > totalW - splicedN);
  const procPct = totalW
    ? Math.min(100, Math.round(((splicedN + judgedN) / (2 * totalW)) * 100))
    : 0;
  const cappedGame = Boolean(proc?.windowsTotalFull && proc.windowsTotalFull > totalW);
  const capMinutes = Math.round((proc?.capSeconds || 1800) / 60);
  // Plays the fast pass found that the strict double-check has
  // not settled yet — named alongside the highlights count so
  // "0 highlights found so far" never shows without its reason
  // while candidates sit in the verification queue.
  const verifyBacklogN = Math.max(
    0,
    (proc?.triageStats?.candidates ?? 0) - (proc?.verifyStats?.windows ?? 0)
  );
  const verifyNote =
    verifyBacklogN > 0
      ? ` · ${verifyBacklogN} ${verifyBacklogN === 1 ? "play" : "plays"} found — being double-checked`
      : "";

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
        We analyze the <strong>first 30 minutes</strong> of your game on the Free plan, and
        the <strong>full game (up to 3 hours)</strong> on Premium. Upload the full game if
        you like — your reels are built from the footage your plan covers.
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
              {progress >= 100 ? "Upload sent — confirming with storage…" : `Uploading… ${progress}%`}
              {uploadStat
                ? ` — ${(uploadStat.loaded / 1048576).toFixed(1)} of ${(uploadStat.total / 1048576).toFixed(1)} MB${
                    uploadStat.rateMBs ? ` · ~${uploadStat.rateMBs.toFixed(1)} MB/s` : ""
                  }`
                : ""}
            </p>
            {progress >= 100 && (
              <p className="muted" style={{ marginTop: 2 }}>
                All bytes are sent. Storage confirms large games before registration — this
                can take a minute or two, and the page moves on by itself.
              </p>
            )}
            <p className="muted" style={{ marginTop: 2 }}>
              Next: a quick length check, then the AI starts analyzing your game.
            </p>
          </div>
        )}
        {stage === "preparing" && (
          <div style={{ marginTop: 18 }}>
            <p className="muted">
              ⏳ Reading your video&rsquo;s length… {prepElapsed}s
            </p>
            <p className="muted" style={{ marginTop: 2 }}>
              This step is capped at a few seconds and can never block your reel: if your
              browser can&rsquo;t read the file, the server measures it instead. Next:
              your game is registered and processing starts.
            </p>
          </div>
        )}
        {stage === "processing" && <p className="muted" style={{ marginTop: 18 }}>🤖 AI is finding your moments… your game takes a few minutes to analyze.</p>}
        {stage === "processing" && cappedGame && (
          <p className="muted" style={{ marginTop: 6 }}>
            This game runs longer than your plan&rsquo;s analysis scope — your reels are
            built from the first {capMinutes} minutes ({totalW} clips).
          </p>
        )}
        {stage === "processing" && (
          <div style={{ marginTop: 12 }}>
            <div className="progress"><div style={{ width: `${procPct}%` }} /></div>
          </div>
        )}
        {stage === "processing" && (
          <p className="muted" style={{ marginTop: 6 }}>
            {reconnecting
              ? "Reconnecting…"
              : resumePending
                ? "Your game is registered — starting processing…"
                : flowError
                  ? "Processing stopped — see below."
                  : jobInfo?.stage === "preparing"
                    ? `Preparing your game… ${splicedN} of ${totalW} clips found · ${judgedN} checked · ${proc.makes ?? 0} highlights found so far.${verifyNote}`
                    : (jobInfo?.stage === "splicing" || jobInfo?.stage === "judging") && totalW
                      ? judgingDominant
                        ? `Checking every play… ${judgedN} of ${totalW} clips checked · ${proc.makes ?? 0} highlights found so far.${verifyNote}`
                        : judgedN > 0
                          ? `Cutting clips and checking plays… ${splicedN} of ${totalW} clips cut · ${judgedN} checked · ${proc.makes ?? 0} highlights found so far.${verifyNote}`
                          : `Splicing the game film into clips… ${splicedN} of ${totalW} clips cut · ${judgedN} checked · ${proc.makes ?? 0} highlights found so far.${verifyNote}`
                      : jobInfo?.stage === "finalizing"
                        ? "Assembling your reels from the confirmed scores…"
                        : jobInfo?.stage === "rendering"
                          ? "Building your game reel and player reels…"
                          : `Preparing your game — cutting it into clips… ${splicedN} clips cut · ${judgedN} checked · ${proc?.makes ?? 0} highlights found so far.${verifyNote}`}
          </p>
        )}
        {stage === "processing" && resumePending && (
          <div className="panel" style={{ marginTop: 14, borderColor: "var(--volt)" }}>
            <strong>Your video is uploaded and saved.</strong>
            <p className="muted" style={{ margin: "6px 0 10px" }}>
              Starting processing hit a snag. Your game is registered — pick up right
              where you left off, no re-upload needed.
            </p>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                if (!registeredRef.current) return;
                try {
                  await startJob(registeredRef.current.id);
                } catch {
                  setResumePending(true);
                }
              }}
            >
              Start processing →
            </button>
          </div>
        )}
        {stage === "processing" && flowError && (
          <div className="panel" style={{ marginTop: 14 }}>
            <p className="error" style={{ marginTop: 0 }}>{flowError}</p>
            <a className="btn" href="/dashboard">Go to My Reels →</a>
          </div>
        )}
        {stage === "processing" && watchNote && !flowError && (
          <div className="panel" style={{ marginTop: 14, borderColor: "var(--volt)" }}>
            <p className="muted" style={{ marginTop: 0 }}>{watchNote}</p>
            <a className="btn" href="/dashboard">Go to My Reels →</a>
          </div>
        )}
        {stage === "processing" && etaText(jobInfo, verifyPollRef.current) && (
          <p className="muted" style={{ marginTop: 2 }}>{etaText(jobInfo, verifyPollRef.current)}</p>
        )}
        {stage === "processing" && reelId && jobInfo?.progress?.partialReel && (
          <div className="panel" style={{ marginTop: 14, borderColor: "var(--volt)" }}>
            <strong>▶ Your highlights reel so far is ready to watch.</strong>
            <p className="muted" style={{ margin: "6px 0 10px" }}>
              {jobInfo.progress.partialReel.makes}{" "}
              {jobInfo.progress.partialReel.makes === 1 ? "moment" : "moments"} found so far — the
              reel keeps growing as the AI checks the rest of your game.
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
          {stage === "uploading"
            ? `Uploading… ${progress}%`
            : stage === "preparing"
              ? "Registering your game…"
              : stage === "processing"
                ? totalW
                  ? `Processing… ${splicedN} of ${totalW} clips cut · ${judgedN} checked`
                  : "Processing your game…"
                : "Upload & build my reel"}
        </button>
      </form>
      {otherJob && !stage && (
        <p className="muted" style={{ marginTop: 14 }}>
          You have a game still processing —{" "}
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              resumeOther();
            }}
          >
            resume it →
          </a>
        </p>
      )}
    </div>
  );
}
