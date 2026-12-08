// Client-side frame sampling: the backend is serverless (no ffmpeg),
// so the browser samples frames from the local file with a <video> +
// <canvas> and sends JPEG snapshots with the processing request. The
// backend's detection engine (OpenRouter vision, or the labeled
// fallback) works from those frames + the user's criteria.

export async function sampleFrames(file, maxFrames = 12) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  await new Promise((res, rej) => {
    video.onloadedmetadata = res;
    video.onerror = () => rej(new Error("could not read video file"));
  });
  const duration = video.duration;
  if (!duration || !isFinite(duration)) throw new Error("could not read video duration");
  const n = Math.max(3, Math.min(maxFrames, Math.round(duration / 3)));
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 480 / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext("2d");
  const frames = [];
  for (let i = 0; i < n; i++) {
    const t = Math.min(duration - 0.1, (duration * (i + 0.5)) / n);
    await new Promise((res) => {
      video.onseeked = res;
      video.currentTime = t;
    });
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    frames.push({ t: Math.round(t * 10) / 10, dataUrl: canvas.toDataURL("image/jpeg", 0.72) });
  }
  URL.revokeObjectURL(url);
  return { duration, frames, poster: frames[0]?.dataUrl || null };
}

// Read ONLY the video's duration from metadata — no seeking, no
// frame sampling — with a HARD timeout. The old submit path ran
// sampleFrames() here: it seeked through the whole local file
// sampling frames, which on a multi-GB game video could hang
// indefinitely behind a bare "Reading the video…" line while the
// upload never even reached the server (Dec 7, 2026). Duration is
// all the registration needs; the poster is cosmetic and the
// backend stamps its own server-side. On timeout or error this
// resolves null and the caller proceeds WITHOUT a duration — the
// backend probes it server-side during chunking. This step can
// never block the journey.
export function readDuration(file, timeoutMs = 20000) {
  return new Promise((resolve) => {
    let settled = false;
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    const finish = (v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { URL.revokeObjectURL(url); } catch {}
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    video.onloadedmetadata = () => {
      const d = video.duration;
      finish(d && isFinite(d) ? d : null);
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}

// Upload with real progress, straight to Supabase Storage via the
// backend-issued signed URL — bytes never pass through the backend.
// Progress events carry {loaded, total, pct} so the page can show
// MB transferred and a live rate, not just a percentage.
export function putWithProgress(signedUrl, file, anonKey, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl);
    xhr.setRequestHeader("apikey", anonKey);
    xhr.setRequestHeader("Authorization", `Bearer ${anonKey}`);
    xhr.setRequestHeader("Content-Type", file.type || "video/mp4");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        onProgress({
          loaded: e.loaded,
          total: e.total,
          pct: Math.round((e.loaded / e.total) * 100),
        });
      }
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`upload failed: ${xhr.status} ${xhr.responseText.slice(0, 200)}`));
    xhr.onerror = () => reject(new Error("upload network error"));
    // Safety net only: progress reaching 100% means the bytes are
    // sent, but this promise settles on storage's final response,
    // which can lag minutes behind on multi-GB files. The generous
    // cap guarantees the wait can never be literally endless; the
    // page shows a "confirming" state for the gap.
    xhr.timeout = 30 * 60 * 1000;
    xhr.ontimeout = () => reject(new Error("upload timed out waiting for storage to confirm"));
    xhr.send(file);
  });
}
