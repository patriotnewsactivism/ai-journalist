import type { NextApiRequest, NextApiResponse } from "next";
import { groqChatJSON } from "@/lib/gemini";
import { normalizePackage, StoryTurn } from "@/lib/newsroom";

// POST /api/newsroom/package
// Cuts the recorded face-to-face interview into a highlight reel plan and
// writes the article that runs with the video.
export const config = { api: { bodyParser: { sizeLimit: "2mb" } } };

function cleanTurns(value: unknown): StoryTurn[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (t: any) =>
        t && (t.role === "journalist" || t.role === "interviewee") && typeof t.content === "string" && t.content.trim()
    )
    .map((t: any) => ({
      role: t.role as StoryTurn["role"],
      content: t.content.trim(),
      at: Number.isFinite(Number(t.at)) ? Math.max(0, Number(t.at)) : 0,
    }));
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).end();

  const storyTitle = typeof req.body?.storyTitle === "string" ? req.body.storyTitle : "Untitled story";
  const journalistName = typeof req.body?.journalistName === "string" ? req.body.journalistName : "AI Journalist";
  const outlet = typeof req.body?.outlet === "string" ? req.body.outlet : "We The People News";
  const turns = cleanTurns(req.body?.turns);

  if (turns.length < 2) {
    return res.status(400).json({ error: "The interview is too short to cut a reel — at least one question and answer are needed." });
  }

  const numbered = turns
    .slice(-60)
    .map((t, i) => `${i} | ${t.role === "journalist" ? journalistName : "Interviewee"} | ${Math.round(t.at)}s | ${t.content}`)
    .join("\n");

  try {
    const raw = await groqChatJSON(
      `You are the broadcast editor and clip producer for We The People News.
You cut recorded face-to-face interviews into highlight reels and write the article that runs with the video.
Output ONLY valid JSON. No markdown, no commentary.`,
      `STORY: ${storyTitle}
ON AIR: ${journalistName}, ${outlet}

NUMBERED TRANSCRIPT (index | speaker | time in recorded reel | words):
${numbered}

Pick the 3-4 strongest exchanges for the highlight reel: a hard question followed by a revealing answer, or a clean quotable moment. Clips must be chronological, non-overlapping, and startIndex <= endIndex.
Write the article that carries the video: broadcast-desk tone, specific, no filler, no invented facts.

Return JSON exactly in this shape:
{
  "clips": [
    { "startIndex": 2, "endIndex": 3, "label": "3-5 word slug", "why": "one sentence on why it makes the cut" }
  ],
  "article": {
    "headline": "strong article headline",
    "dek": "one-sentence standfirst",
    "paragraphs": ["4-6 paragraphs, 2-4 sentences each"],
    "pullQuotes": ["2-3 direct quotes taken from the transcript"],
    "caption": "one-line caption for the video"
  }
}`,
      2400
    );

    const result = normalizePackage(raw, turns.length);
    if (!result.article.headline || result.article.paragraphs.length === 0) {
      return res.status(502).json({ error: "The edit desk could not write this story. Try again." });
    }
    return res.status(200).json(result);
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || "Story package failed" });
  }
}
