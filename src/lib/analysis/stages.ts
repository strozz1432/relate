import { z } from "zod";
import { addDays, weekStart } from "../dates";
import { listEvents, replaceStages, scores, type Conversation } from "../store";
import { STAGE_KINDS, STATUS_LABEL, type Profile, type Stage } from "../types";
import { AiError, assistantTier, structured } from "./llm";

// Splits the whole history into a handful of named stages. The model is not shown messages
// here: it gets what the reading already produced (weekly scores and the list of events), so a
// stage can only rest on things the user can already see and correct elsewhere in the app.

const Schema = z.object({
  stages: z.array(
    z.object({
      start: z.string().describe("YYYY-MM-DD, first day of the stage"),
      end: z.string().describe("YYYY-MM-DD, last day of the stage"),
      kind: z.enum(STAGE_KINDS),
      label: z.string().describe("Two to four plain words naming the stage, e.g. 'Getting to know each other', 'Long quiet stretch'. Neutral: no blame, no accusations."),
      why: z.string().describe("One sentence on what in the scores and events marks this stage, naming one or two of the listed events where they matter. Say 'seems' or 'looks like' where the data is thin."),
      confidence: z.number().describe("0 to 1: how clearly the data separates this stage from its neighbours"),
    }),
  ),
});

const SYSTEM = `You are reading the history of one couple's relationship as measured by Relate: a weekly score from 0 to 100+ (higher is healthier) and a list of events an earlier reading found in their messages.

Divide the whole period into stages: between 2 and 8 stretches of time, in order, that together cover every day from the first to the last with no gaps and no overlaps. A stage is a stretch where the relationship was in one recognisable state (starting out, growing closer, steady, strained, distant, repairing). A single bad week inside a good season is not its own stage; a stage normally lasts at least three weeks.

Rules:
- Use only the scores and events given. Do not invent events, causes or motives.
- Be neutral between the two people. Never name one of them as the cause of a stage.
- Never state or imply cheating, lying or unfaithfulness. An event marked as an allegation, a joke or hypothetical is not a fact and must not define a stage.
- Where the data is thin or ambiguous, say so in "why" and give a lower confidence.
- Write in plain English.`;

const iso = /^\d{4}-\d{2}-\d{2}$/;

export async function detectStages(conv: Conversation, profile: Profile): Promise<Omit<Stage, "id">[]> {
  const rows = scores(conv.id);
  if (rows.length < 14) throw new AiError("There is not enough analysed history yet to tell stages apart. Analyse at least two weeks first.");
  const first = rows[0].day, last = rows[rows.length - 1].day;

  const weeks = new Map<string, number[]>();
  for (const r of rows) weeks.set(weekStart(r.day), [...(weeks.get(weekStart(r.day)) ?? []), r.overall]);
  const weekLines = [...weeks].map(([w, xs]) => `${w}: ${Math.round(xs.reduce((a, b) => a + b, 0) / xs.length)}`);
  const events = listEvents(conv.id, first, last).filter((e) => e.status === "active");
  // The strongest events matter most; a very long history is trimmed to them.
  const kept = events.length > 220 ? [...events].sort((a, b) => b.severity - a.severity).slice(0, 220).sort((a, b) => a.day.localeCompare(b.day)) : events;
  const eventLines = kept.map((e) => `${e.day} | ${e.category} | severity ${e.severity} | ${e.evidenceType} | ${e.title}`);

  const user = [
    `Period: ${first} to ${last}.`,
    `What they told us: status "${STATUS_LABEL[profile.status]}"${profile.startedOn ? `, together since ${profile.startedOn}` : ""}.`,
    "",
    "Average score per week (week starting date: score):",
    ...weekLines,
    "",
    "Events (date | kind | severity 1-5 | how direct the evidence is | title):",
    ...(eventLines.length ? eventLines : ["none found"]),
  ].join("\n");

  const res = await structured({ system: SYSTEM, user, schema: Schema, tier: assistantTier(), effort: "medium", maxTokens: 3000 });
  if (res.status !== "ok") throw new AiError(res.status === "refusal" ? "The AI declined to describe stages for this history." : "The AI's answer could not be read. Try again.");

  // Make whatever came back valid: inside the period, in order, each one ending where the next begins.
  const clean = res.data.stages
    .filter((s) => iso.test(s.start) && iso.test(s.end) && s.label.trim())
    .map((s) => ({ ...s, start: s.start < first ? first : s.start, end: s.end > last ? last : s.end }))
    .filter((s) => s.start <= s.end && s.start <= last && s.end >= first)
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 10);
  if (clean.length === 0) throw new AiError("The AI did not find any stages. Try again.");
  const out = clean.map((s, i) => ({
    start: i === 0 ? first : s.start,
    end: i === clean.length - 1 ? last : addDays(clean[i + 1].start, -1),
    kind: s.kind,
    label: s.label.trim().slice(0, 40),
    why: s.why.trim().slice(0, 300),
    confidence: Math.max(0, Math.min(1, s.confidence)),
  })).filter((s) => s.start <= s.end);
  replaceStages(conv.id, out);
  return out;
}
