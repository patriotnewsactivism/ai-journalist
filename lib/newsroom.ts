// ─────────────────────────────────────────────────
//  Newsroom — shared types + sanitizers
// ─────────────────────────────────────────────────
// The story desk (all three Anam journalists work the
// evidence) and the story package (highlight reel cut
// from the recorded interview + the article that runs
// with the video) both speak this vocabulary.
// ─────────────────────────────────────────────────

import { JOURNALISTS } from "@/agents/journalist";

export interface StoryTurn {
  role: "journalist" | "interviewee";
  content: string;
  /** Seconds into the recorded reel when this turn began. */
  at: number;
}

export interface DeskReport {
  journalistId: string;
  headline: string;
  angle: string;
  whyItMatters: string;
  hiddenFindings: string[];
  followUps: string[];
  reelHook: string;
}

export interface DeskResult {
  crossFindings: string[];
  reports: DeskReport[];
}

export interface StoryClip {
  startIndex: number;
  endIndex: number;
  label: string;
  why: string;
}

export interface StoryArticle {
  headline: string;
  dek: string;
  paragraphs: string[];
  pullQuotes: string[];
  caption: string;
}

export interface StoryPackageResult {
  clips: StoryClip[];
  article: StoryArticle;
}

const strings = (value: unknown, max: number): string[] =>
  Array.isArray(value)
    ? value
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .slice(0, max)
        .map(v => v.trim())
    : [];

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Keep only reports for real journalists, and make sure every pitch has a headline. */
export function normalizeDesk(raw: any): DeskResult {
  const known = new Set(JOURNALISTS.map(j => j.id));
  const reports: DeskReport[] = Array.isArray(raw?.reports)
    ? raw.reports
        .filter((r: any) => r && known.has(r.journalistId) && text(r.headline))
        .map((r: any) => ({
          journalistId: r.journalistId,
          headline: text(r.headline),
          angle: text(r.angle),
          whyItMatters: text(r.whyItMatters),
          hiddenFindings: strings(r.hiddenFindings, 4),
          followUps: strings(r.followUps, 4),
          reelHook: text(r.reelHook),
        }))
    : [];
  return { crossFindings: strings(raw?.crossFindings, 5), reports };
}

/** Clamp the model's clip picks to the real transcript and drop overlaps. */
export function normalizePackage(raw: any, turnCount: number): StoryPackageResult {
  const clips: StoryClip[] = [];
  if (Array.isArray(raw?.clips)) {
    for (const c of raw.clips) {
      const start = Math.trunc(Number(c?.startIndex));
      const end = Math.trunc(Number(c?.endIndex));
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      if (start < 0 || end < start || end >= turnCount) continue;
      if (clips.some(prev => start <= prev.endIndex)) continue;
      clips.push({
        startIndex: start,
        endIndex: end,
        label: text(c?.label) || "Highlight",
        why: text(c?.why),
      });
      if (clips.length >= 5) break;
    }
  }
  const article = raw?.article ?? {};
  return {
    clips,
    article: {
      headline: text(article.headline),
      dek: text(article.dek),
      paragraphs: strings(article.paragraphs, 8),
      pullQuotes: strings(article.pullQuotes, 3),
      caption: text(article.caption),
    },
  };
}

/**
 * Map transcript indices to seconds in the recorded reel.
 * A turn's `at` is when it began, so a clip runs from just before its first
 * turn to just before the turn that follows its last.
 */
export function clipRanges(
  clips: StoryClip[],
  turns: StoryTurn[],
  duration: number
): { start: number; end: number; label: string }[] {
  const max = duration > 0 ? duration : Number.MAX_SAFE_INTEGER;
  return clips
    .map(clip => {
      const first = turns[clip.startIndex];
      if (!first) return null;
      const next = turns[clip.endIndex + 1];
      const last = turns[clip.endIndex] ?? first;
      const start = Math.max(0, first.at - 0.5);
      const rawEnd = next ? next.at - 0.2 : last.at + 8;
      const end = Math.min(max, Math.max(start + 1, rawEnd));
      return { start, end, label: clip.label };
    })
    .filter((r): r is { start: number; end: number; label: string } => !!r && r.end > r.start);
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
