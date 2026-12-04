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

// Upload with real progress, straight to Supabase Storage via the
// backend-issued signed URL — bytes never pass through the backend.
export function putWithProgress(signedUrl, file, anonKey, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl);
    xhr.setRequestHeader("apikey", anonKey);
    xhr.setRequestHeader("Authorization", `Bearer ${anonKey}`);
    xhr.setRequestHeader("Content-Type", file.type || "video/mp4");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`upload failed: ${xhr.status} ${xhr.responseText.slice(0, 200)}`));
    xhr.onerror = () => reject(new Error("upload network error"));
    xhr.send(file);
  });
}
