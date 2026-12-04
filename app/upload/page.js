"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { api } from "../../lib/api";
import { sampleFrames, putWithProgress } from "../../lib/frames";
import UpgradeButton from "../../components/UpgradeButton";

const MAX_MB = 10240; // matches backend + storage limit (10 GB, raised 2026-12-04); real game footage is multi-GB

export default function UploadPage() {
  const router = useRouter();
  const fileRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [file, setFile] = useState(null);
  const [drag, setDrag] = useState(false);
  const [title, setTitle] = useState("");
  const [team, setTeam] = useState("");
  const [stage, setStage] = useState(""); // '' | uploading | analyzing | processing
  const [progress, setProgress] = useState(0);
  const [err, setErr] = useState("");
  const [me, setMe] = useState(null);
  const [upgradeBlock, setUpgradeBlock] = useState("");
  const [jobInfo, setJobInfo] = useState(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) router.replace("/login");
      else {
        setReady(true);
        api("/me").then(setMe).catch(() => {});
      }
    });
  }, [router]);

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
      const { path, signedUrl } = await api("/uploads/sign", {
        method: "POST",
        body: { filename: file.name, sizeBytes: file.size },
      });
      await putWithProgress(signedUrl, file, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, setProgress);
      setStage("analyzing");
      const { duration } = await sampleFrames(file);
      const upload = await api("/uploads", {
        method: "POST",
        body: {
          title: title || file.name,
          teamName: team,
          storagePath: path,
          durationS: Math.round(duration * 10) / 10,
          sizeBytes: file.size,
        },
      });
      // No criteria to pick: per the PRD the AI finds the highlights
      // (starting with goals) and the player involved in each.
      const { job, reel } = await api("/jobs", {
        method: "POST",
        body: { uploadId: upload.id, presets: ["goals"] },
      });
      setStage("processing");
      // In-app pipeline: the backend advances the job in bounded
      // steps (chunking → detecting → verifying → finalizing →
      // rendering). Poll advance until the job settles; if the user
      // leaves mid-job, the backend cron keeps it moving and the
      // reel waits in My reels.
      let jobState = null;
      for (let i = 0; i < 300; i++) {
        jobState = await api(`/jobs/${job.id}/advance`, { method: "POST", body: {} });
        setJobInfo(jobState);
        if (jobState.job.status === "done" || jobState.job.status === "failed") break;
        await new Promise((r) => setTimeout(r, 2000));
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

  if (!ready) return <p className="muted" style={{ marginTop: 40 }}>Checking your session…</p>;
  return (
    <div style={{ maxWidth: 680, margin: "28px auto" }}>
      <span className="eyebrow">New reel</span>
      <h1 style={{ fontSize: 38, margin: "10px 0 6px" }}>Upload a game</h1>
      <p className="muted" style={{ marginTop: 0 }}>
        One video and a title. The AI finds the goals and the players in them,
        and builds your game reel and player reels.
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
            <p className="muted">Uploading… {progress}%</p>
          </div>
        )}
        {stage === "analyzing" && <p className="muted" style={{ marginTop: 18 }}>⏳ Reading the video and preparing your poster frame…</p>}
        {stage === "processing" && <p className="muted" style={{ marginTop: 18 }}>🤖 AI is finding your moments… a full game takes several minutes to analyze. You can leave this page — your reel will be waiting in My reels when it's ready.</p>}
        {stage === "processing" && jobInfo && (
          <p className="muted" style={{ marginTop: 6 }}>
            {jobInfo.stage === "splicing" && jobInfo.progress?.windowsTotal
              ? `Splicing the game film into clips… ${Object.keys(jobInfo.progress.spliced ?? {}).length} of ${jobInfo.progress.windowsTotal} clips.`
              : jobInfo.stage === "judging" && jobInfo.progress?.windowsTotal
                ? `Judging every play… ${Object.keys(jobInfo.progress.judged ?? {}).length} of ${jobInfo.progress.windowsTotal} clips · ${jobInfo.progress.makes ?? 0} made scores found so far.`
                : jobInfo.stage === "finalizing"
                  ? "Assembling your reels from the confirmed scores…"
                  : jobInfo.stage === "rendering"
                    ? "Building your game reel and player reels…"
                    : "Preparing your game…"}
          </p>
        )}
        {err && <p className="error">{err}</p>}
        <button className="btn" style={{ marginTop: 20, width: "100%" }} disabled={Boolean(stage)}>
          {stage ? "Working…" : "Upload & build my reel"}
        </button>
      </form>
    </div>
  );
}
