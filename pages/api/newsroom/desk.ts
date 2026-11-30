import type { NextApiRequest, NextApiResponse } from "next";
import { groqChatJSON } from "@/lib/gemini";
import { JOURNALISTS } from "@/agents/journalist";
import { normalizeDesk } from "@/lib/newsroom";

// POST /api/newsroom/desk
// All three Anam journalists work the evidence packet at once: hidden pieces
// first, then the story each journalist would report from their own lens.
export const config = { api: { bodyParser: { sizeLimit: "2mb" } } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).end();

  const storyTitle = typeof req.body?.storyTitle === "string" ? req.body.storyTitle : "Untitled story";
  const storyContext = typeof req.body?.storyContext === "string" ? req.body.storyContext : "";
  if (!storyContext.trim()) {
    return res.status(400).json({ error: "Upload or paste the evidence first — the desk needs a document packet." });
  }

  const lenses = JOURNALISTS.map(j => `- ${j.id} — ${j.name}, ${j.title}: ${j.specialty}`).join("\n");
  const packet = storyContext.slice(0, 14000);

  try {
    const raw = await groqChatJSON(
      `You are the story desk editor at We The People News, an investigative newsroom.
You read raw evidence and find what others miss: contradictions between documents, missing records, timelines that do not line up, names that repeat, money that moves, claims nobody has checked.
Output ONLY valid JSON. No markdown, no commentary.`,
      `EVIDENCE PACKET
Title: ${storyTitle}

${packet}

The three journalists on this desk each pitch the strongest story THEY can prove from this evidence:
${lenses}

First find the hidden pieces — what the documents reveal only when read together, what is conspicuously absent, what dates, names or numbers contradict each other.
Then give each journalist a DIFFERENT story in their own voice, grounded in specific evidence.

Return JSON exactly in this shape:
{
  "crossFindings": ["3-5 short findings, each naming the specific document detail"],
  "reports": [
    {
      "journalistId": "marcus-cole",
      "headline": "8-12 word broadcast headline",
      "angle": "1-2 sentences: the story this journalist would report and why it lands",
      "whyItMatters": "1 sentence on the stakes",
      "hiddenFindings": ["2-3 specific facts or contradictions from the evidence"],
      "followUps": ["3 hard questions this journalist would ask on camera"],
      "reelHook": "1 sentence on-air tease that opens the story"
    }
  ]
}
Include one report for each of these ids: ${JOURNALISTS.map(j => j.id).join(", ")}.
Every finding must cite a specific name, date, number or document detail from the packet.`,
      2200
    );

    const result = normalizeDesk(raw);
    if (result.reports.length === 0) {
      return res.status(502).json({ error: "The desk could not build a story from that packet. Try adding more evidence." });
    }
    return res.status(200).json(result);
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || "Story desk failed" });
  }
}
