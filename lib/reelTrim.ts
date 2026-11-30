// ─────────────────────────────────────────────────
//  trimReel — cut highlight segments out of a recorded interview
// ─────────────────────────────────────────────────
// Browser-only. Plays the recorded reel (a webm/mp4 blob made by
// useReelRecorder) through each selected range and re-records only
// those frames + audio with MediaRecorder. Pausing the recorder
// between ranges keeps the output a single valid file.
//
// Requires HTMLVideoElement.captureStream (Chromium browsers).
// ─────────────────────────────────────────────────

export interface ReelRange {
  start: number;
  end: number;
}

function pickMime(): string {
  if (typeof MediaRecorder === "undefined") return "video/webm";
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];
  return candidates.find(m => MediaRecorder.isTypeSupported(m)) ?? "video/webm";
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  if (Math.abs(video.currentTime - time) < 0.05) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => {
      video.removeEventListener("seeked", done);
      resolve();
    };
    video.addEventListener("seeked", done);
    video.currentTime = time;
    // Some browsers never fire `seeked` for tiny seeks.
    setTimeout(done, 2500);
  });
}

function waitUntil(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise(resolve => {
    const tick = () => {
      if (video.ended || video.currentTime >= time) return resolve();
      requestAnimationFrame(tick);
    };
    tick();
  });
}

export async function trimReel(
  source: Blob,
  ranges: ReelRange[],
  onProgress?: (fraction: number) => void
): Promise<Blob> {
  if (ranges.length === 0) throw new Error("No highlight moments selected");

  const url = URL.createObjectURL(source);
  const video = document.createElement("video");
  video.src = url;
  video.playsInline = true;
  video.preload = "auto";
  // Must be in the document for reliable playback/capture in Chromium.
  video.style.cssText = "position:fixed;left:-4px;bottom:-4px;width:2px;height:2px;opacity:0;pointer-events:none";
  document.body.appendChild(video);

  const cleanup = () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
    URL.revokeObjectURL(url);
  };

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Could not read the recorded reel"));
    });

    const capture = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream;
    if (typeof capture !== "function") {
      throw new Error("This browser cannot cut video clips — use Chrome or Edge.");
    }
    const stream = capture.call(video);
    const mime = pickMime();
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks: Blob[] = [];
    recorder.ondataavailable = e => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const finished = new Promise<Blob>(resolve => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
    });

    recorder.start(500);
    recorder.pause();

    for (let i = 0; i < ranges.length; i++) {
      const range = ranges[i];
      await seek(video, range.start);
      recorder.resume();
      try {
        await video.play();
      } catch {
        /* autoplay block — the capture still runs from the play attempt */
      }
      await waitUntil(video, range.end);
      recorder.pause();
      video.pause();
      onProgress?.((i + 1) / ranges.length);
    }

    recorder.stop();
    return await finished;
  } finally {
    cleanup();
  }
}
