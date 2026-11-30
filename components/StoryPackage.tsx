"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clipRanges, formatClock, StoryPackageResult, StoryTurn } from "@/lib/newsroom";
import { trimReel } from "@/lib/reelTrim";
import {
  AlertCircle, Clapperboard, Download, Film, Loader2, RefreshCw, Scissors, Sparkles,
} from "lucide-react";

interface Props {
  transcript: string;
  storyTitle: string;
  journalistName: string;
  outlet: string;
  reelBlob: Blob | null;
  turns: StoryTurn[];
}

function deriveTurns(transcript: string): StoryTurn[] {
  return transcript
    .split(/\n{2,}/)
    .map(block => {
      const match = block.match(/^([^:\n]{1,60}):\s*([\s\S]+)$/);
      if (!match) return null;
      const speaker = match[1].trim();
      const content = match[2].trim();
      if (!content) return null;
      return {
        role: speaker === "Interviewee" ? ("interviewee" as const) : ("journalist" as const),
        content,
        at: 0,
      };
    })
    .filter((t): t is StoryTurn => !!t);
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "story";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function articleHtml(
  article: StoryPackageResult["article"],
  journalistName: string,
  outlet: string,
  videoSrc: string | null,
  videoNote: string
): string {
  const body = article.paragraphs
    .map((p, i) => {
      const quote =
        i === 0 && article.pullQuotes[0]
          ? `<blockquote>“${escapeHtml(article.pullQuotes[0])}”</blockquote>`
          : "";
      return `${quote}<p>${escapeHtml(p)}</p>`;
    })
    .join("\n");
  const video = videoSrc
    ? `<video controls playsinline style="width:100%;border-radius:8px;background:#000" src="${videoSrc}"></video>
       <p class="caption">${escapeHtml(article.caption || videoNote)}</p>`
    : `<p class="caption">${escapeHtml(videoNote)}</p>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(article.headline)}</title>
<style>
  body{font-family:Georgia,'Times New Roman',serif;max-width:760px;margin:0 auto;padding:32px 20px;line-height:1.65;color:#16161f;background:#fff}
  h1{font-size:34px;line-height:1.15;margin:0 0 10px}
  .dek{font-size:19px;color:#4a4a5a;margin:0 0 14px}
  .byline{font-size:13px;color:#8a8a9a;text-transform:uppercase;letter-spacing:.08em;margin-bottom:22px;border-bottom:1px solid #e3e3ea;padding-bottom:14px}
  p{font-size:17px;margin:0 0 18px}
  blockquote{border-left:4px solid #cc2936;margin:24px 0;padding:4px 0 4px 18px;font-size:22px;font-style:italic;color:#2a2a38}
  .caption{font-size:12px;color:#8a8a9a;margin:6px 0 24px}
  .footer{margin-top:36px;padding-top:16px;border-top:1px solid #e3e3ea;font-size:12px;color:#9a9aaa}
</style></head>
<body>
  <h1>${escapeHtml(article.headline)}</h1>
  <p class="dek">${escapeHtml(article.dek)}</p>
  <div class="byline">By ${escapeHtml(journalistName)}, ${escapeHtml(outlet)}</div>
  ${video}
  ${body}
  <div class="footer">Filed by the We The People News story desk · ${new Date().toLocaleDateString()}</div>
</body></html>`;
}

export default function StoryPackage({
  transcript, storyTitle, journalistName, outlet, reelBlob, turns,
}: Props) {
  const allTurns = useMemo(
    () => (turns.length >= 2 ? turns : deriveTurns(transcript)),
    [turns, transcript]
  );
  const hasTiming = allTurns.some(t => t.at > 0);

  const [result, setResult] = useState<StoryPackageResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reelUrl, setReelUrl] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<Blob | null>(null);
  const [highlightUrl, setHighlightUrl] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [trimError, setTrimError] = useState<string | null>(null);
  const [downloadingArticle, setDownloadingArticle] = useState(false);
  const ranRef = useRef(false);

  useEffect(() => {
    if (!reelBlob) {
      setReelUrl(null);
      return;
    }
    const url = URL.createObjectURL(reelBlob);
    setReelUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [reelBlob]);

  useEffect(() => {
    if (!highlight) {
      setHighlightUrl(null);
      return;
    }
    const url = URL.createObjectURL(highlight);
    setHighlightUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [highlight]);

  const runEdit = useCallback(async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    setHighlight(null);
    setTrimError(null);
    try {
      const res = await fetch("/api/newsroom/package", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storyTitle,
          journalistName,
          outlet,
          turns: allTurns.map(t => ({ role: t.role, content: t.content, at: t.at })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Edit desk failed (${res.status})`);
      setResult(data);
    } catch (err: any) {
      setError(err.message || "Edit desk failed");
    } finally {
      setLoading(false);
    }
  }, [allTurns, storyTitle, journalistName, outlet]);

  useEffect(() => {
    if (ranRef.current || allTurns.length < 2) return;
    ranRef.current = true;
    runEdit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ranges = useMemo(
    () => (result && hasTiming ? clipRanges(result.clips, allTurns, 0) : []),
    [result, allTurns, hasTiming]
  );

  const buildHighlight = async () => {
    if (!reelBlob || ranges.length === 0) return;
    setBuilding(true);
    setTrimError(null);
    setProgress(0);
    try {
      const cut = await trimReel(reelBlob, ranges, setProgress);
      setHighlight(cut);
    } catch (err: any) {
      setTrimError(err.message || "Could not cut the highlight reel");
    } finally {
      setBuilding(false);
    }
  };

  const downloadArticle = async () => {
    if (!result) return;
    setDownloadingArticle(true);
    try {
      const videoBlob = highlight ?? reelBlob;
      let src: string | null = null;
      let note = "Video: no reel was recorded for this interview.";
      if (videoBlob && videoBlob.size < 45 * 1024 * 1024) {
        src = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Could not embed the video"));
          reader.readAsDataURL(videoBlob);
        });
      } else if (videoBlob) {
        note = `Video: the reel is too large to embed — open it alongside this article (${slug(storyTitle)}-reel.webm).`;
      }
      const html = articleHtml(result.article, journalistName, outlet, src, note);
      download(new Blob([html], { type: "text/html" }), `${slug(result.article.headline)}.html`);
    } catch (err: any) {
      setError(err.message || "Could not build the article file");
    } finally {
      setDownloadingArticle(false);
    }
  };

  const videoUrl = highlightUrl ?? reelUrl;

  return (
    <div className="space-y-4">
      {/* Edit desk header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Clapperboard size={15} className="text-studio-accent" /> News reel &amp; article
          </h3>
          <p className="text-[11px] text-studio-muted mt-0.5">
            The edit desk cuts the strongest moments out of the recorded interview and writes the story around them.
          </p>
        </div>
        <button
          onClick={runEdit}
          disabled={loading || allTurns.length < 2}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-studio-border text-xs text-studio-muted hover:text-white disabled:opacity-40 transition-colors"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Re-cut
        </button>
      </div>

      {allTurns.length < 2 && (
        <div className="rounded-xl border border-studio-border bg-studio-card p-4 text-xs text-studio-muted">
          This interview is too short to cut a reel — at least one question and one answer are needed.
        </div>
      )}

      {loading && (
        <div className="rounded-xl border border-studio-border bg-studio-card p-6 flex flex-col items-center gap-2">
          <Loader2 size={18} className="animate-spin text-studio-accent" />
          <div className="text-xs text-white">Cutting the reel and filing the story…</div>
        </div>
      )}

      {error && !loading && (
        <div className="flex items-center gap-2 rounded-xl border border-red-700/40 bg-red-900/15 p-3 text-xs text-red-300">
          <AlertCircle size={14} /> {error}
          <button onClick={runEdit} className="ml-auto text-red-300 underline">Retry</button>
        </div>
      )}

      {result && !loading && (
        <>
          {/* Highlights */}
          <div className="rounded-xl border border-studio-border bg-studio-card p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-studio-accent flex items-center gap-1.5">
                <Scissors size={11} /> Moments that make the reel
              </div>
              {ranges.length > 0 && reelBlob && (
                <button
                  onClick={buildHighlight}
                  disabled={building}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-studio-accent text-black text-[11px] font-bold disabled:opacity-50"
                >
                  {building ? <Loader2 size={11} className="animate-spin" /> : <Film size={11} />}
                  {building ? `Cutting ${Math.round(progress * 100)}%` : highlight ? "Re-cut highlight reel" : "Build highlight reel"}
                </button>
              )}
            </div>
            {result.clips.length === 0 && (
              <p className="text-xs text-studio-muted">The edit desk found no clean moments to cut.</p>
            )}
            <ul className="space-y-2">
              {result.clips.map((clip, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="flex-shrink-0 text-[10px] font-mono text-studio-accent mt-0.5">
                    {formatClock(allTurns[clip.startIndex]?.at ?? 0)}
                  </span>
                  <div>
                    <div className="text-xs text-white font-semibold">{clip.label}</div>
                    {clip.why && <div className="text-[11px] text-studio-muted leading-relaxed">{clip.why}</div>}
                  </div>
                </li>
              ))}
            </ul>
            {!hasTiming && reelBlob && (
              <p className="text-[10px] text-studio-muted mt-2">
                This session has no timecodes, so only the full reel can be exported.
              </p>
            )}
            {trimError && (
              <p className="text-[11px] text-red-400 mt-2">{trimError}</p>
            )}
          </div>

          {/* Reel player */}
          {videoUrl && (
            <div className="rounded-xl overflow-hidden border border-studio-border bg-black">
              <video key={videoUrl} src={videoUrl} controls playsInline className="w-full aspect-video bg-black" />
              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-studio-card">
                <span className="text-[10px] text-studio-muted">
                  {highlight ? "Highlight reel" : "Full recorded interview"} · both sides recorded
                </span>
                <button
                  onClick={() => {
                    const blob = highlight ?? reelBlob;
                    if (blob) download(blob, `${slug(storyTitle)}-${highlight ? "highlight" : "reel"}.webm`);
                  }}
                  className="flex items-center gap-1 text-[11px] text-studio-accent hover:text-white"
                >
                  <Download size={11} /> Download {highlight ? "highlight" : "reel"}
                </button>
              </div>
            </div>
          )}

          {!reelBlob && (
            <div className="rounded-xl border border-studio-border bg-studio-card p-3 text-[11px] text-studio-muted">
              No reel was recorded this session — enable the camera / connect the video journalist and the next interview
              will record both sides automatically.
            </div>
          )}

          {/* Article */}
          <div className="rounded-xl border border-studio-border bg-studio-panel p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-studio-accent flex items-center gap-1.5">
                <Sparkles size={11} /> Filed story
              </div>
              <button
                onClick={downloadArticle}
                disabled={downloadingArticle}
                className="flex items-center gap-1 text-[11px] text-studio-accent hover:text-white disabled:opacity-50"
              >
                {downloadingArticle ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />}
                Download article (.html)
              </button>
            </div>
            <h2 className="font-display text-2xl text-white leading-tight">{result.article.headline}</h2>
            {result.article.dek && (
              <p className="text-sm text-white/70 mt-1.5 leading-relaxed">{result.article.dek}</p>
            )}
            <div className="text-[10px] uppercase tracking-wider text-studio-muted mt-2 mb-3">
              By {journalistName}, {outlet}
            </div>
            {videoUrl && (
              <figure className="mb-4">
                <video src={videoUrl} controls playsInline className="w-full aspect-video bg-black rounded-lg" />
                {result.article.caption && (
                  <figcaption className="text-[11px] text-studio-muted mt-1">{result.article.caption}</figcaption>
                )}
              </figure>
            )}
            <div className="space-y-3">
              {result.article.paragraphs.map((paragraph, i) => (
                <div key={i}>
                  <p className="text-[13px] text-white/80 leading-relaxed">{paragraph}</p>
                  {i === 0 && result.article.pullQuotes[0] && (
                    <blockquote className="border-l-2 border-studio-red pl-3 my-3 text-sm italic text-white/85">
                      “{result.article.pullQuotes[0]}”
                    </blockquote>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
