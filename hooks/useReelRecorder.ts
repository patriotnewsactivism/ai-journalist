// ─────────────────────────────────────────────────
//  useReelRecorder — record the interview both ways as a news reel
// ─────────────────────────────────────────────────
// Composites the live Anam journalist feed and the interviewee's webcam
// into one 1280x720 broadcast frame (lower thirds, WTP NEWS bug, REC
// clock, running caption, ticker) and records that frame plus both
// voices into a single webm the edit desk can cut highlights from.
// ─────────────────────────────────────────────────

import { useCallback, useEffect, useRef, useState } from "react";

export type ReelState = "idle" | "recording" | "stopped";

export interface ReelStartOptions {
  journalistName: string;
  journalistTitle: string;
  outlet: string;
  accentColor: string;
  storyTitle: string;
  /** Anam (or D-ID) face stream. */
  journalistStream?: MediaStream | null;
  /** Interviewee webcam stream (video only is enough). */
  userStream?: MediaStream | null;
  /** Audio that carries the journalist's voice (Anam stream, else TTS mix). */
  journalistAudioStream?: MediaStream | null;
  /** Interviewee microphone. */
  micStream?: MediaStream | null;
}

export interface ReelRecorderHandle {
  start: (opts: ReelStartOptions) => void;
  stop: () => Promise<Blob | null>;
  setUserStream: (stream: MediaStream | null) => void;
  setJournalistStream: (stream: MediaStream | null) => void;
  setCaption: (caption: string) => void;
  state: ReelState;
  elapsed: number;
  blob: Blob | null;
}

const W = 1280;
const H = 720;
const SPLIT = 780;
const TICKER_H = 34;
const CAPTION_H = 50;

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

function makeVideo(stream: MediaStream | null): HTMLVideoElement {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.style.cssText = "position:fixed;left:-8px;top:-8px;width:2px;height:2px;opacity:0;pointer-events:none";
  document.body.appendChild(video);
  if (stream) {
    video.srcObject = stream;
    video.play().catch(() => {});
  }
  return video;
}

function attach(video: HTMLVideoElement | null, stream: MediaStream | null) {
  if (!video) return;
  video.srcObject = stream;
  if (stream) video.play().catch(() => {});
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | null,
  x: number,
  y: number,
  w: number,
  h: number
): boolean {
  if (!video || !video.videoWidth || !video.videoHeight || video.readyState < 2) return false;
  const scale = Math.max(w / video.videoWidth, h / video.videoHeight);
  const dw = video.videoWidth * scale;
  const dh = video.videoHeight * scale;
  ctx.drawImage(video, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  return true;
}

function wrap(ctx: CanvasRenderingContext2D, value: string, maxWidth: number, maxLines: number): string[] {
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) return lines;
    } else {
      line = next;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function useReelRecorder(): ReelRecorderHandle {
  const [state, setState] = useState<ReelState>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);

  const stateRef = useRef<ReelState>("idle");
  const optsRef = useRef<ReelStartOptions | null>(null);
  const captionRef = useRef("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const journalistVideoRef = useRef<HTMLVideoElement | null>(null);
  const userVideoRef = useRef<HTMLVideoElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const opts = optsRef.current;
    if (!canvas || !opts) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const secs = (Date.now() - startedAtRef.current) / 1000;

    // Background
    ctx.fillStyle = "#0a0a0f";
    ctx.fillRect(0, 0, W, H);

    // Journalist pane
    const drewJournalist = drawCover(ctx, journalistVideoRef.current, 0, 0, SPLIT, H);
    if (!drewJournalist) {
      const grad = ctx.createRadialGradient(SPLIT / 2, H / 2, 40, SPLIT / 2, H / 2, SPLIT);
      grad.addColorStop(0, `${opts.accentColor}33`);
      grad.addColorStop(1, "#0a0a0f");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, SPLIT, H);
      ctx.fillStyle = opts.accentColor;
      ctx.beginPath();
      ctx.arc(SPLIT / 2, H / 2 - 40, 64, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0a0a0f";
      ctx.font = "700 40px Inter, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        opts.journalistName.split(" ").map(n => n[0]).join("").slice(0, 2),
        SPLIT / 2,
        H / 2 - 26
      );
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 30px Inter, Arial, sans-serif";
      ctx.fillText(opts.journalistName, SPLIT / 2, H / 2 + 60);
      ctx.fillStyle = opts.accentColor;
      ctx.font = "500 17px Inter, Arial, sans-serif";
      ctx.fillText(opts.journalistTitle, SPLIT / 2, H / 2 + 90);
    }

    // Interviewee pane
    const userX = SPLIT + 2;
    const userW = W - userX;
    const drewUser = drawCover(ctx, userVideoRef.current, userX, 0, userW, H);
    if (!drewUser) {
      ctx.fillStyle = "#12121a";
      ctx.fillRect(userX, 0, userW, H);
      ctx.fillStyle = "#6b6b85";
      ctx.font = "600 20px Inter, Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("YOUR CAMERA", userX + userW / 2, H / 2 - 8);
      ctx.fillText("IS OFF", userX + userW / 2, H / 2 + 20);
    }

    // Divider
    ctx.fillStyle = opts.accentColor;
    ctx.fillRect(SPLIT, 0, 2, H);

    // Lower third — journalist
    const lowerY = H - TICKER_H - CAPTION_H;
    const grad = ctx.createLinearGradient(0, lowerY - 90, 0, lowerY);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, "rgba(0,0,0,0.85)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, lowerY - 90, SPLIT, 90);
    ctx.fillStyle = opts.accentColor;
    ctx.fillRect(24, lowerY - 62, 4, 52);
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 24px Inter, Arial, sans-serif";
    ctx.fillText(opts.journalistName, 40, lowerY - 40);
    ctx.fillStyle = opts.accentColor;
    ctx.font = "500 15px Inter, Arial, sans-serif";
    ctx.fillText(opts.journalistTitle, 40, lowerY - 20);
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = "400 13px Inter, Arial, sans-serif";
    ctx.fillText(opts.outlet, 40, lowerY - 2);

    // Lower third — interviewee
    const userGrad = ctx.createLinearGradient(userX, lowerY - 90, userX, lowerY);
    userGrad.addColorStop(0, "rgba(0,0,0,0)");
    userGrad.addColorStop(1, "rgba(0,0,0,0.85)");
    ctx.fillStyle = userGrad;
    ctx.fillRect(userX, lowerY - 90, userW, 90);
    ctx.fillStyle = "#1a6bff";
    ctx.fillRect(userX + 20, lowerY - 62, 4, 52);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 20px Inter, Arial, sans-serif";
    ctx.fillText("You", userX + 36, lowerY - 40);
    ctx.fillStyle = "#1a6bff";
    ctx.font = "500 14px Inter, Arial, sans-serif";
    ctx.fillText("Interviewee", userX + 36, lowerY - 20);
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = "400 12px Inter, Arial, sans-serif";
    ctx.fillText("Exclusive", userX + 36, lowerY - 2);

    // Caption strip
    ctx.fillStyle = "rgba(6,6,10,0.82)";
    ctx.fillRect(0, H - TICKER_H - CAPTION_H, W, CAPTION_H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f4f4f8";
    ctx.font = "500 17px Inter, Arial, sans-serif";
    const caption = captionRef.current.trim();
    if (caption) {
      const lines = wrap(ctx, caption, W - 80, 2);
      const startY = H - TICKER_H - CAPTION_H / 2 - (lines.length - 1) * 11;
      lines.forEach((line, i) => ctx.fillText(line, W / 2, startY + i * 22));
    } else {
      ctx.fillStyle = "rgba(244,244,248,0.35)";
      ctx.fillText("Recording both sides — the reel is running", W / 2, H - TICKER_H - 18);
    }

    // Ticker
    ctx.fillStyle = "#cc2936";
    ctx.fillRect(0, H - TICKER_H, W, TICKER_H);
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.font = "600 14px Inter, Arial, sans-serif";
    const ticker = `● LIVE  |  WE THE PEOPLE NEWS  |  ${opts.storyTitle || "Exclusive Interview"}`;
    const offset = Math.floor(secs * 60) % Math.max(W + 400, 1);
    ctx.fillText(ticker, W - offset, H - 12);

    // WTP NEWS bug
    ctx.fillStyle = "#cc2936";
    ctx.fillRect(24, 24, 96, 58);
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 17px Inter, Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("WTP", 72, 46);
    ctx.fillText("NEWS", 72, 68);

    // REC + clock
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(W - 190, 24, 166, 38);
    ctx.fillStyle = "#ff4d5a";
    ctx.beginPath();
    ctx.arc(W - 168, 43, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 16px Inter, Arial, sans-serif";
    ctx.fillText(`REC  ${clock(secs)}`, W - 36, 49);
  }, []);

  const loop = useCallback(() => {
    if (stateRef.current !== "recording") return;
    paint();
    rafRef.current = requestAnimationFrame(loop);
  }, [paint]);

  const start = useCallback((opts: ReelStartOptions) => {
    if (stateRef.current === "recording") return;

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    canvasRef.current = canvas;
    optsRef.current = opts;
    captionRef.current = "";

    journalistVideoRef.current = makeVideo(opts.journalistStream ?? null);
    userVideoRef.current = makeVideo(opts.userStream ?? null);

    // Mix the journalist voice and the interviewee mic into one audio track.
    const audioTracks: MediaStreamTrack[] = [];
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const dest = ctx.createMediaStreamDestination();
      for (const stream of [opts.journalistAudioStream, opts.micStream]) {
        if (stream && stream.getAudioTracks().length > 0) {
          ctx.createMediaStreamSource(stream).connect(dest);
        }
      }
      ctx.resume().catch(() => {});
      audioTracks.push(...dest.stream.getAudioTracks());
    } catch {
      // Video-only reel if the audio graph cannot start.
    }

    const videoTrack = canvas.captureStream(30).getVideoTracks()[0];
    const mime = pickMime();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(new MediaStream([videoTrack, ...audioTracks]), { mimeType: mime });
    } catch {
      recorder = new MediaRecorder(new MediaStream([videoTrack, ...audioTracks]));
    }

    chunksRef.current = [];
    recorder.ondataavailable = e => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.start(1000);
    recorderRef.current = recorder;

    startedAtRef.current = Date.now();
    setState("recording");
    stateRef.current = "recording";
    setElapsed(0);
    setBlob(null);
    timerRef.current = setInterval(
      () => setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000)),
      1000
    );
    rafRef.current = requestAnimationFrame(loop);
  }, [loop]);

  const stop = useCallback((): Promise<Blob | null> => {
    if (stateRef.current !== "recording") return Promise.resolve(null);
    stateRef.current = "stopped";
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (timerRef.current) clearInterval(timerRef.current);
    rafRef.current = null;
    timerRef.current = null;

    return new Promise<Blob | null>(resolve => {
      const recorder = recorderRef.current;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        const out = chunksRef.current.length
          ? new Blob(chunksRef.current, { type: recorder?.mimeType || "video/webm" })
          : null;
        setBlob(out);
        setState("stopped");
        // Release capture resources.
        journalistVideoRef.current?.remove();
        userVideoRef.current?.remove();
        journalistVideoRef.current = null;
        userVideoRef.current = null;
        audioCtxRef.current?.close().catch(() => {});
        audioCtxRef.current = null;
        canvasRef.current = null;
        recorderRef.current = null;
        resolve(out);
      };
      if (!recorder || recorder.state === "inactive") {
        finish();
        return;
      }
      recorder.onstop = finish;
      try {
        recorder.stop();
      } catch {
        finish();
      }
      setTimeout(finish, 2500);
    });
  }, []);

  const setUserStream = useCallback((stream: MediaStream | null) => {
    attach(userVideoRef.current, stream);
  }, []);

  const setJournalistStream = useCallback((stream: MediaStream | null) => {
    attach(journalistVideoRef.current, stream);
  }, []);

  const setCaption = useCallback((caption: string) => {
    captionRef.current = caption;
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
      journalistVideoRef.current?.remove();
      userVideoRef.current?.remove();
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  return { start, stop, setUserStream, setJournalistStream, setCaption, state, elapsed, blob };
}
