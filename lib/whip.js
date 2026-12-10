// WHIP (WebRTC-HTTP Ingestion Protocol) publishing from the browser.
//
// The Go Live page captures camera + mic with getUserMedia and
// publishes the tracks to the media server's WHIP endpoint: an SDP
// offer POSTed to the publish URL, the answer applied to the peer
// connection. When the browser has an H.264 encoder, the video
// transceiver is constrained to H.264 ONLY (VP8/VP9/AV1 removed):
// H.264 is what the media server fans out to HLS and records.
// Browsers with no H.264 WebRTC encoder (some Linux Chrome builds)
// keep their default codec list — the media server transcodes
// every published stream to H.264 + AAC on its side, so the watch
// page and the recording are unaffected either way. (WebRTC has no
// AAC audio codec at all — browsers send Opus, and the server-side
// transcode is also what turns that into AAC for HLS/recording.)

export async function publishWhip(whipUrl, mediaStream, { timeoutMs = 20000 } = {}) {
  const pc = new RTCPeerConnection();
  const videoTrack = mediaStream.getVideoTracks()[0] || null;
  for (const track of mediaStream.getTracks()) {
    const sender = pc.addTrack(track, mediaStream);
    if (track.kind === "video") preferH264(sender);
  }
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  // Wait briefly for ICE gathering so the offer carries candidates.
  await waitForIce(pc, 2500);
  const res = await fetch(whipUrl, {
    method: "POST",
    headers: { "Content-Type": "application/sdp" },
    body: pc.localDescription.sdp,
  });
  if (!res.ok) {
    pc.close();
    throw new Error(`the streaming server refused the connection (${res.status})`);
  }
  const answerSdp = await res.text();
  await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
  await waitForConnected(pc, timeoutMs);
  return { pc, videoTrack };
}

function preferH264(sender) {
  try {
    const caps = RTCRtpSender.getCapabilities("video");
    if (!caps) return;
    const h264 = caps.codecs.filter((c) => c.mimeType === "video/H264");
    if (!h264.length) return; // no H.264 encoder — server transcodes the fallback codec
    // Keep H.264 plus the transport helper codecs bound to it (RTX,
    // RED, FEC); drop the other video codecs entirely so the
    // negotiation cannot land on VP8/VP9 when H.264 is available.
    const helpers = caps.codecs.filter((c) =>
      ["video/rtx", "video/red", "video/ulpfec", "video/flexfec-03"].includes(c.mimeType)
    );
    const transceiver = sender.transceiver;
    if (transceiver && transceiver.setCodecPreferences) {
      transceiver.setCodecPreferences([...h264, ...helpers]);
    }
  } catch {
    /* codec preference is an optimization, never a blocker */
  }
}

function waitForIce(pc, ms) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener("icegatheringstatechange", onChange);
      resolve();
    };
    const onChange = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    pc.addEventListener("icegatheringstatechange", onChange);
    setTimeout(done, ms);
  });
}

function waitForConnected(pc, ms) {
  if (pc.connectionState === "connected") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("the stream could not connect — check your connection and try again"));
    }, ms);
    const onChange = () => {
      if (pc.connectionState === "connected") {
        cleanup();
        resolve();
      } else if (pc.connectionState === "failed") {
        cleanup();
        reject(new Error("the stream connection failed"));
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      pc.removeEventListener("connectionstatechange", onChange);
    };
    pc.addEventListener("connectionstatechange", onChange);
  });
}
