import { z } from "zod";
import { db, now } from "../db";
import { decryptJson, encryptJson, randomId } from "../crypto";
import { addDays, monthEnd, monthStart, weekStart } from "../dates";
import { periodFacts, type PeriodFacts } from "../insights";
import { conversationSpan, dayAnalyses, messagesByIds, type Conversation } from "../store";
import { BEHAVIOUR_LABEL, CATEGORY_INFO, EVIDENCE_INFO, METRIC_INFO, type Profile } from "../types";
import { aiConfigured, assistantTier, modelFor, structured } from "../analysis/llm";
import { profileBlock, renderTranscript } from "../analysis/prompts";

// Weekly and monthly reports. The numbers come from stored scores and counts; the narrative is
// written by the model from the period's analysed evidence and may only cite messages it was shown.

const Point = z.object({ text: z.string(), message_ids: z.array(z.number().int()).describe("Ids of messages shown to you that support this. Empty if it rests on counts or scores alone.") });
const Narrative = z.object({
  headline: z.string().describe("One sentence that sums up the period, specific to what happened."),
  trend: z.string().describe("Two to four sentences on the overall direction and why."),
  positives: z.array(Point),
  negatives: z.array(Point),
  behaviour_self: z.array(z.string()).describe("How the app user's behaviour changed or stood out this period, based on the counts and evidence."),
  behaviour_partner: z.array(z.string()),
  recurring_problems: z.array(Point).describe("Only problems that appear more than once in the data."),
  improvements: z.array(z.string()),
  worth_discussing: z.array(z.string()).describe("Specific topics from this period the two of them might talk about. Not generic advice."),
});
export type Narrative = {
  headline: string; trend: string;
  positives: { text: string; messageIds: number[] }[]; negatives: { text: string; messageIds: number[] }[];
  behaviourSelf: string[]; behaviourPartner: string[];
  recurringProblems: { text: string; messageIds: number[] }[]; improvements: string[]; worthDiscussing: string[];
};

export type Report = {
  id: string; kind: "weekly" | "monthly"; periodStart: string; periodEnd: string; createdAt: number;
  facts: PeriodFacts; narrative: Narrative | null; narrativeNote: string | null; model: string | null;
};

export type ReportPeriod = { kind: "weekly" | "monthly"; start: string; end: string; reportId: string | null };

/** Every week and month that has scored data, newest first, with any report already written. */
export function reportPeriods(conv: Conversation): ReportPeriod[] {
  const span = conversationSpan(conv.id);
  const last = (db().prepare("SELECT MAX(day) AS d FROM daily_scores WHERE conversation_id = ?").get(conv.id) as { d: string | null }).d;
  if (!span.firstDay || !last) return [];
  const have = new Map((db().prepare("SELECT id, kind, period_start FROM reports WHERE conversation_id = ?").all(conv.id) as { id: string; kind: string; period_start: string }[]).map((r) => [`${r.kind}|${r.period_start}`, r.id]));
  const out: ReportPeriod[] = [];
  for (let s = weekStart(last); addDays(s, 6) >= span.firstDay && out.length < 26; s = addDays(s, -7)) out.push({ kind: "weekly", start: s, end: addDays(s, 6), reportId: have.get(`weekly|${s}`) ?? null });
  let n = 0;
  for (let s = monthStart(last); monthEnd(s) >= span.firstDay && n < 24; s = monthStart(addDays(s, -1)), n++) out.push({ kind: "monthly", start: s, end: monthEnd(s), reportId: have.get(`monthly|${s}`) ?? null });
  return out;
}

export function getReport(conv: Conversation, id: string): Report | null {
  const r = db().prepare("SELECT id, kind, period_start, period_end, content_enc, created_at FROM reports WHERE conversation_id = ? AND id = ?").get(conv.id, id) as
    | { id: string; kind: "weekly" | "monthly"; period_start: string; period_end: string; content_enc: string; created_at: number }
    | undefined;
  if (!r) return null;
  return { id: r.id, kind: r.kind, periodStart: r.period_start, periodEnd: r.period_end, createdAt: r.created_at, ...decryptJson<Pick<Report, "facts" | "narrative" | "narrativeNote" | "model">>(r.content_enc) };
}

export async function generateReport(conv: Conversation, profile: Profile, kind: "weekly" | "monthly", start: string, allowAi: boolean): Promise<string> {
  const periodStart = kind === "weekly" ? weekStart(start) : monthStart(start);
  const periodEnd = kind === "weekly" ? addDays(periodStart, 6) : monthEnd(periodStart);
  const facts = periodFacts(conv, periodStart, periodEnd);

  let narrative: Narrative | null = null;
  let narrativeNote: string | null = null;
  if (!facts.end) narrativeNote = "No analysed days fall in this period.";
  else if (conv.isDemo && !aiConfigured()) narrativeNote = "Numbers only. The written summary needs Claude access; add a key in Settings.";
  else if (!aiConfigured()) narrativeNote = "Numbers only. Add a Claude key in Settings to get the written summary.";
  else if (!allowAi) narrativeNote = "Numbers only. Sending data to the AI is switched off in Settings.";
  else narrative = await writeNarrative(conv, profile, facts);

  const id = randomId();
  db()
    .prepare(
      `INSERT INTO reports (id, conversation_id, kind, period_start, period_end, content_enc, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(conversation_id, kind, period_start) DO UPDATE SET id = excluded.id, period_end = excluded.period_end, content_enc = excluded.content_enc, created_at = excluded.created_at`,
    )
    .run(id, conv.id, kind, periodStart, periodEnd, encryptJson({ facts, narrative, narrativeNote, model: narrative ? modelFor(assistantTier()) : null }), now());
  return id;
}

async function writeNarrative(conv: Conversation, profile: Profile, facts: PeriodFacts): Promise<Narrative | null> {
  const names = { self: conv.selfName, partner: conv.partnerName };
  const days = dayAnalyses(conv.id, facts.from, facts.to);
  const cited = new Set<number>();
  for (const e of facts.events) e.messageIds.forEach((i) => cited.add(i));
  for (const d of days) for (const b of d.data.behaviours) b.messageIds.forEach((i) => cited.add(i));
  const shown = messagesByIds(conv.id, [...cited].slice(0, 600));
  const ids = new Set(shown.map((m) => m.id));

  const fmt = (v: number | null) => (v == null ? "n/a" : String(v));
  const statLine = (label: string, cur: Record<"self" | "partner", number | null>, prev: Record<"self" | "partner", number | null>) =>
    `${label}: ${names.self} ${fmt(cur.self)} (previous period ${fmt(prev.self)}), ${names.partner} ${fmt(cur.partner)} (previous ${fmt(prev.partner)})`;

  const input = [
    `<period>${facts.from} to ${facts.to}</period>`,
    `<scores>\n${facts.change ? (["overall", "affection", "trust", "communication", "conflict", "connection", "reconciliation", "intimacy"] as const).map((k) => `${k === "overall" ? "Overall" : METRIC_INFO[k].label}: ${Math.round(facts.start![k])} -> ${Math.round(facts.end![k])} (${facts.change![k] >= 0 ? "+" : ""}${facts.change![k]})`).join("\n") : "none"}\nLowest overall: ${facts.low ? `${Math.round(facts.low.overall)} on ${facts.low.day}` : "n/a"}. Highest: ${facts.high ? `${Math.round(facts.high.overall)} on ${facts.high.day}` : "n/a"}.\n</scores>`,
    `<reasons_scores_moved>\nUp:\n${facts.factors.up.map((f) => `+${f.delta} ${f.metric}: ${f.label}`).join("\n") || "none"}\nDown:\n${facts.factors.down.map((f) => `${f.delta} ${f.metric}: ${f.label}`).join("\n") || "none"}\n</reasons_scores_moved>`,
    `<counts>\n${[
      statLine("Messages", facts.stats.messages, facts.previousStats.messages),
      statLine("Average message length", facts.stats.avgLength, facts.previousStats.avgLength),
      statLine("Conversations started", facts.stats.initiations, facts.previousStats.initiations),
      statLine("Median reply minutes", facts.stats.replyMinutes, facts.previousStats.replyMinutes),
      ...Object.entries(facts.behaviours).map(([k, v]) => statLine(BEHAVIOUR_LABEL[k as keyof typeof BEHAVIOUR_LABEL], v, facts.previousBehaviours[k as keyof typeof BEHAVIOUR_LABEL])),
    ].join("\n")}\n</counts>`,
    `<events>\n${facts.events.map((e) => `${e.day} ${CATEGORY_INFO[e.category].label}, severity ${e.severity}/5, ${EVIDENCE_INFO[e.evidenceType]}, confidence ${Math.round(e.confidence * 100)}%: ${e.title}. ${e.explanation} [messages ${e.messageIds.map((i) => "#" + i).join(" ")}]`).join("\n") || "none"}\n</events>`,
    `<daily_notes>\n${days.map((d) => `${d.day} [${d.data.mood}] ${d.data.summary}`).join("\n")}\n</daily_notes>`,
    `<messages_behind_the_events>\n${renderTranscript(shown, names)}\n</messages_behind_the_events>`,
  ].join("\n\n");

  const res = await structured({
    schema: Narrative,
    tier: assistantTier(),
    effort: "medium",
    maxTokens: 16000,
    user: input,
    system: `You write the ${facts.to > addDays(facts.from, 7) ? "monthly" : "weekly"} report in Relationship OS, an app in which one person studies how their relationship has developed using their own chat history.

${profileBlock(profile)}

You are given this period's scores, the recorded reasons they moved, counted facts for each person, the significant events, a note for each day, and the messages behind the events. Write the report from this material only. Everything in it should be something that happened in this period between these two people: name the days, the topics and what was said. General relationship advice has no place here; if a section has nothing real to report, return an empty list for it.

Be even-handed. Describe what each person did, including the person reading the report. A suspicion is a suspicion and an interpretation is an interpretation: keep the evidence type of each event intact, and never state that someone lied or was unfaithful unless they said so in the messages. Cite message ids only from the messages shown to you. Write in plain English, quoting short phrases in the original language where useful.`,
  });
  if (res.status !== "ok") return null;
  const n = res.data;
  const pts = (xs: z.infer<typeof Point>[]) => xs.map((p) => ({ text: p.text, messageIds: p.message_ids.filter((i) => ids.has(i)) }));
  return {
    headline: n.headline, trend: n.trend, positives: pts(n.positives), negatives: pts(n.negatives),
    behaviourSelf: n.behaviour_self, behaviourPartner: n.behaviour_partner, recurringProblems: pts(n.recurring_problems),
    improvements: n.improvements, worthDiscussing: n.worth_discussing,
  };
}
