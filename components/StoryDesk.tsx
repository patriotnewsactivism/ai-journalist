"use client";
import { useCallback, useEffect, useState } from "react";
import { JOURNALISTS } from "@/agents/journalist";
import { ANAM_AVATARS } from "@/lib/anam";
import { DeskResult, DeskReport } from "@/lib/newsroom";
import { AlertCircle, ArrowLeft, Loader2, Radar, RefreshCw, Search, Video } from "lucide-react";

interface Props {
  storyTitle: string;
  storyContext: string;
  /** Hands the chosen pitch to the interview studio. */
  onAssign: (journalistId: string, headline: string, deskBrief: string) => void;
  onBack: () => void;
}

function buildBrief(report: DeskReport, crossFindings: string[]): string {
  return [
    "STORY DESK BRIEF",
    `Headline: ${report.headline}`,
    `Angle: ${report.angle}`,
    report.whyItMatters ? `Why it matters: ${report.whyItMatters}` : "",
    report.reelHook ? `On-air hook: "${report.reelHook}"` : "",
    "",
    "Hidden pieces found in the evidence:",
    ...report.hiddenFindings.map(f => `- ${f}`),
    crossFindings.length ? "\nWhat the desk found across all documents:" : "",
    ...crossFindings.map(f => `- ${f}`),
    "",
    "Lines of questioning for this interview:",
    ...report.followUps.map(q => `- ${q}`),
  ]
    .filter(Boolean)
    .join("\n");
}

export default function StoryDesk({ storyTitle, storyContext, onAssign, onBack }: Props) {
  const [result, setResult] = useState<DeskResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runDesk = useCallback(async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/newsroom/desk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storyTitle, storyContext }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Story desk failed (${res.status})`);
      setResult(data);
    } catch (err: any) {
      setError(err.message || "Story desk failed");
    } finally {
      setLoading(false);
    }
  }, [storyTitle, storyContext]);

  useEffect(() => {
    if (storyContext.trim()) runDesk();
    // Run once for this evidence packet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-[calc(100dvh-53px)] overflow-y-auto">
      <div className="max-w-5xl mx-auto px-4 py-6 sm:px-6 md:py-8">

        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-5">
          <div>
            <div className="flex items-center gap-2 text-studio-red">
              <Radar size={16} />
              <span className="text-[10px] font-bold uppercase tracking-[0.18em]">Story Desk · Evidence Review</span>
            </div>
            <h1 className="text-2xl font-display text-white mt-1">{storyTitle || "Untitled evidence packet"}</h1>
            <p className="text-xs text-studio-muted mt-1 max-w-2xl">
              Three AI journalists read the same documents and find what everyone else missed. Pick the story you want
              fielded — that journalist then sits down with you, face to face, on the record.
            </p>
          </div>
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-studio-border text-xs text-studio-muted hover:text-white transition-colors flex-shrink-0"
          >
            <ArrowLeft size={13} /> Evidence
          </button>
        </div>

        {loading && (
          <div className="rounded-2xl border border-studio-border bg-studio-panel p-8 flex flex-col items-center gap-3">
            <Loader2 size={22} className="animate-spin text-studio-accent" />
            <div className="text-sm text-white">The desk is reading the evidence…</div>
            <div className="text-xs text-studio-muted text-center max-w-sm">
              Cross-checking dates, names and records, then building a story for each journalist.
            </div>
          </div>
        )}

        {error && !loading && (
          <div className="rounded-2xl border border-red-700/40 bg-red-900/15 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm text-red-300">
              <AlertCircle size={15} /> {error}
            </div>
            <div className="flex gap-2">
              <button
                onClick={runDesk}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-studio-accent text-black text-xs font-bold"
              >
                <RefreshCw size={12} /> Try again
              </button>
              <button
                onClick={onBack}
                className="px-3 py-1.5 rounded-lg border border-studio-border text-xs text-studio-muted hover:text-white"
              >
                Back to evidence
              </button>
            </div>
          </div>
        )}

        {result && !loading && (
          <>
            {result.crossFindings.length > 0 && (
              <div className="rounded-2xl border border-studio-accent/30 bg-studio-accent/5 p-4 mb-5">
                <div className="flex items-center gap-2 mb-2">
                  <Search size={14} className="text-studio-accent" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-studio-accent">
                    Hidden pieces the desk pulled out
                  </h2>
                </div>
                <ul className="space-y-1.5">
                  {result.crossFindings.map((finding, i) => (
                    <li key={i} className="text-[13px] text-white/80 leading-relaxed flex gap-2">
                      <span className="text-studio-accent flex-shrink-0">▸</span>
                      {finding}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-3">
              {result.reports.map(report => {
                const journalist = JOURNALISTS.find(j => j.id === report.journalistId);
                if (!journalist) return null;
                const hasAvatar = report.journalistId in ANAM_AVATARS;
                return (
                  <article
                    key={report.journalistId}
                    className="flex flex-col rounded-2xl border border-studio-border bg-studio-panel overflow-hidden"
                  >
                    <div
                      className="px-4 py-3 border-b border-studio-border"
                      style={{ background: `linear-gradient(135deg, ${journalist.accentColor}18, transparent 70%)` }}
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0"
                          style={{
                            background: `${journalist.accentColor}22`,
                            color: journalist.accentColor,
                            border: `1px solid ${journalist.accentColor}55`,
                          }}
                        >
                          {journalist.name.split(" ").map(n => n[0]).join("")}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white leading-tight">{journalist.name}</div>
                          <div className="text-[10px] truncate" style={{ color: journalist.accentColor }}>
                            {journalist.title}
                          </div>
                        </div>
                        {hasAvatar && (
                          <span className="ml-auto flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide text-blue-300 border border-blue-600/40 bg-blue-600/10 rounded px-1.5 py-0.5">
                            <Video size={9} /> Live avatar
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-4 flex-1 flex flex-col gap-3">
                      <h3 className="font-display text-lg text-white leading-snug">{report.headline}</h3>
                      <p className="text-xs text-white/75 leading-relaxed">{report.angle}</p>
                      {report.whyItMatters && (
                        <p className="text-[11px] text-studio-muted leading-relaxed">{report.whyItMatters}</p>
                      )}

                      {report.hiddenFindings.length > 0 && (
                        <div>
                          <div className="text-[9px] font-bold uppercase tracking-wider text-studio-accent mb-1">
                            Hidden in the documents
                          </div>
                          <ul className="space-y-1">
                            {report.hiddenFindings.map((finding, i) => (
                              <li key={i} className="text-[11px] text-white/70 leading-relaxed flex gap-1.5">
                                <span style={{ color: journalist.accentColor }} className="flex-shrink-0">•</span>
                                {finding}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {report.reelHook && (
                        <p
                          className="text-[11px] italic text-white/60 border-l-2 pl-2 leading-relaxed"
                          style={{ borderColor: journalist.accentColor }}
                        >
                          “{report.reelHook}”
                        </p>
                      )}
                    </div>

                    <button
                      onClick={() => onAssign(report.journalistId, report.headline, buildBrief(report, result.crossFindings))}
                      className="m-3 mt-0 py-2.5 rounded-xl text-black text-xs font-bold transition-all hover:opacity-90 active:scale-[0.98]"
                      style={{ background: journalist.accentColor }}
                    >
                      Field this story with {journalist.name.split(" ")[0]}
                    </button>
                  </article>
                );
              })}
            </div>

            <p className="text-center text-[10px] text-studio-muted/70 mt-5">
              Each journalist conducts a recorded, face-to-face interview. Both sides are captured, then cut into a news
              reel and an article with the video embedded.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
