import { z } from "zod";
import { addDays } from "../dates";
import { dayAnalyses, listEvents, listStages, replaceStages, scores, type Conversation } from "../store";
import { STAGE_KIND_LABEL, STAGE_KINDS, STATUS_LABEL, type Profile, type Stage, type StageKind } from "../types";
import { HttpError } from "../auth";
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

const SYSTEM = `You are reading what an earlier reading recorded about one couple's messages in Relate: a short summary of each day, and a list of notable events.

Find the moments their relationship status changed, and nothing else. A status is what the two are to each other: friends, talking, dating, exclusive, engaged, married, on a break, broken up. Return one entry per change, dated on the day that shows it, with the status that holds from that day on.

Most couples pass through more than one status, so look for each step separately:
- Start with what they were on the first day of the period (often friends, or talking) and return that as the first entry, dated on the first day. Give it a low confidence if you are inferring it from how the early days read.
- dating: they agree to be a couple, one asks the other out and it is accepted, they start calling each other boyfriend/girlfriend, or the first date is followed by them acting as a couple.
- exclusive: they agree to see only each other, to be "official", delete dating apps, or define the relationship in those terms. If "dating" and "exclusive" happen in the same conversation, return only "exclusive".
- engaged, married, on a break, broken up, back together: when the summaries or events say so.
- The status they told us is where they are now. If no change you found reaches it, look once more for the day it began. If you still cannot find it, leave it out; they can add it themselves. Never invent a date.

Rules:
- Only a change of status counts. Arguments, making up, growing closer, drifting, busy or quiet periods are NOT stages. Do not return them.
- Use only the summaries and events given and what the couple told us. Do not invent events or dates. If no listed event shows a status change, return an empty list; that is a normal answer.
- You may add one entry on the "together since" date they gave us, if it falls inside the period, with the status that fits it.
- First saying "I love you", a first kiss, a trip or meeting family are milestones, not status changes, unless the status changes with them.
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
  const top = events.length > 220 ? [...events].sort((a, b) => b.severity - a.severity).slice(0, 220).sort((a, b) => a.day.localeCompare(b.day)) : events;
  const eventLines = top.map((e) => `${e.day} | ${e.category} | severity ${e.severity} | ${e.evidenceType} | ${e.title}`);

  // What happened each day, in the earlier reading's own words. A long history keeps the days that stood out.
  const all = dayAnalyses(conv.id, first, last).filter((a) => !a.stale && a.part === 0);
  const days = all.length > 700 ? all.filter((a) => a.data.mood !== "neutral").slice(-700) : all;
  const dayLines = days.map((a) => `${a.day} | ${a.data.summary.replace(/\s+/g, " ").slice(0, 260)}`);

  const user = [
    `Period: ${first} to ${last}.`,
    `What they told us: status "${STATUS_LABEL[profile.status]}"${profile.startedOn ? `, together since ${profile.startedOn}` : ""}.`,
    "",
    "Events (date | kind | severity 1-5 | how direct the evidence is | title):",
    ...(eventLines.length ? eventLines : ["none found"]),
    "",
    "Days (date | what happened):",
    ...dayLines,
  ].join("\n");

  const res = await structured({ system: SYSTEM, user, schema: Schema, tier: assistantTier(), effort: "medium", maxTokens: 3000 });
  if (res.status !== "ok") throw new AiError(res.status === "refusal" ? "The AI declined to describe stages for this history." : "The AI's answer could not be read. Try again.");

  // Make whatever came back valid: inside the period, in order, each one running until the next change.
  const clean = res.data.stages
    .filter((s) => iso.test(s.start) && s.label.trim() && s.start >= first && s.start <= last)
    .sort((a, b) => a.start.localeCompare(b.start))
    .filter((s, i, all) => i === 0 || s.start !== all[i - 1].start)
    .slice(0, 10);
  // Stages a person added themselves stay, and replace the AI's guess for the same status or day.
  const kept = listStages(conv.id).filter((s) => s.mine);
  const read = clean
    .filter((s) => !kept.some((k) => k.kind === s.kind || k.start === s.start))
    .map((s) => ({ start: s.start, end: last, kind: s.kind, label: s.label.trim().slice(0, 40), why: s.why.trim().slice(0, 300), confidence: Math.max(0, Math.min(1, s.confidence)) }));
  // No status change found is a real answer: it clears any earlier AI stages.
  return settle(conv.id, [...kept, ...read], last);
}

/** Saves the stages in order, each one running until the day before the next. */
function settle(convId: string, stages: Omit<Stage, "id">[], last: string) {
  const sorted = [...stages].sort((a, b) => a.start.localeCompare(b.start) || Number(!!b.mine) - Number(!!a.mine)).filter((s, i, all) => i === 0 || s.start !== all[i - 1].start);
  const out = sorted.map((s, i) => ({ ...s, end: i === sorted.length - 1 ? last : addDays(sorted[i + 1].start, -1) }));
  replaceStages(convId, out);
  return out;
}

/** A stage the person states themselves: the status and the day it began. Replaces any stage of the same status. */
export function addStage(conv: Conversation, kind: StageKind, start: string) {
  const rows = scores(conv.id);
  if (rows.length === 0) throw new HttpError(409, "Nothing is analysed yet, so there is no graph to mark.");
  const first = rows[0].day, last = rows[rows.length - 1].day;
  if (start > last) throw new HttpError(400, "That day is after the last analysed day.");
  const mine = { start: start < first ? first : start, end: last, kind, label: STAGE_KIND_LABEL[kind], why: "Added by you.", confidence: 1, mine: true };
  return settle(conv.id, [...listStages(conv.id).filter((s) => s.kind !== kind && s.start !== mine.start), mine], last);
}

/** After one is removed, the others close the gap. */
export function resettleStages(conv: Conversation) {
  const last = scores(conv.id).at(-1)?.day;
  if (last) settle(conv.id, listStages(conv.id), last);
}
