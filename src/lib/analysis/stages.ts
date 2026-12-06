import { z } from "zod";
import { addDays } from "../dates";
import { listEvents, replaceStages, scores, type Conversation } from "../store";
import { STAGE_KINDS, STATUS_LABEL, type Profile, type Stage } from "../types";
import { AiError, assistantTier, structured } from "./llm";

// Marks where the couple's status changed: friends, dating, exclusive, engaged, married, a break.
// A stage starts at the event that changed the status and runs until the next change. Ups and
// downs in mood are not stages. The model is not shown messages here: it gets the list of events
// the reading already produced, so a stage can only rest on things the user can already see and
// correct elsewhere in the app.

const Schema = z.object({
  stages: z.array(
    z.object({
      start: z.string().describe("YYYY-MM-DD, the day the status changed: the date of the event that shows it"),
      kind: z.enum(STAGE_KINDS),
      label: z.string().describe("One to three plain words for the status from that day on, e.g. 'Friends', 'Dating', 'Exclusive', 'Engaged', 'Married', 'On a break'."),
      why: z.string().describe("One sentence naming the listed event that shows this change. Say 'seems' or 'looks like' where it is not explicit."),
      confidence: z.number().describe("0 to 1: how explicitly the event shows the status changed"),
    }),
  ),
});

const SYSTEM = `You are reading a list of events that an earlier reading found in one couple's messages, as recorded by Relate.

Find the moments their relationship status changed, and nothing else. A status is what the two are to each other: friends, talking, dating, exclusive, engaged, married, on a break, broken up. Return one entry per change, dated on the event that shows it, with the status that holds from that day on.

Rules:
- Only a change of status counts. Arguments, making up, growing closer, drifting, busy or quiet periods are NOT stages. Do not return them.
- Use only the events given and what the couple told us. Do not invent events or dates. If no listed event shows a status change, return an empty list; that is a normal answer.
- You may add one entry on the "together since" date they gave us, if it falls inside the period, with the status that fits it.
- An event marked as an allegation, a joke or hypothetical is not a fact and must not define a stage. Never state or imply cheating, lying or unfaithfulness.
- Be neutral between the two people. Where an event only hints at a change, give a low confidence and say so in "why".
- Write in plain English.`;

const iso = /^\d{4}-\d{2}-\d{2}$/;

export async function detectStages(conv: Conversation, profile: Profile): Promise<Omit<Stage, "id">[]> {
  const rows = scores(conv.id);
  if (rows.length < 14) throw new AiError("There is not enough analysed history yet to find stages. Analyse at least two weeks first.");
  const first = rows[0].day, last = rows[rows.length - 1].day;

  const events = listEvents(conv.id, first, last).filter((e) => e.status === "active");
  // The strongest events matter most; a very long history is trimmed to them.
  const kept = events.length > 220 ? [...events].sort((a, b) => b.severity - a.severity).slice(0, 220).sort((a, b) => a.day.localeCompare(b.day)) : events;
  const eventLines = kept.map((e) => `${e.day} | ${e.category} | severity ${e.severity} | ${e.evidenceType} | ${e.title}`);

  const user = [
    `Period: ${first} to ${last}.`,
    `What they told us: status "${STATUS_LABEL[profile.status]}"${profile.startedOn ? `, together since ${profile.startedOn}` : ""}.`,
    "",
    "Events (date | kind | severity 1-5 | how direct the evidence is | title):",
    ...(eventLines.length ? eventLines : ["none found"]),
  ].join("\n");

  const res = await structured({ system: SYSTEM, user, schema: Schema, tier: assistantTier(), effort: "medium", maxTokens: 3000 });
  if (res.status !== "ok") throw new AiError(res.status === "refusal" ? "The AI declined to describe stages for this history." : "The AI's answer could not be read. Try again.");

  // Make whatever came back valid: inside the period, in order, each one running until the next change.
  const clean = res.data.stages
    .filter((s) => iso.test(s.start) && s.label.trim() && s.start >= first && s.start <= last)
    .sort((a, b) => a.start.localeCompare(b.start))
    .filter((s, i, all) => i === 0 || s.start !== all[i - 1].start)
    .slice(0, 10);
  const out = clean.map((s, i) => ({
    start: s.start,
    end: i === clean.length - 1 ? last : addDays(clean[i + 1].start, -1),
    kind: s.kind,
    label: s.label.trim().slice(0, 40),
    why: s.why.trim().slice(0, 300),
    confidence: Math.max(0, Math.min(1, s.confidence)),
  }));
  // No status change found is a real answer: it clears any earlier stages.
  replaceStages(conv.id, out);
  return out;
}
