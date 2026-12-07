import { db, now } from "../db";
import { detectStages } from "./stages";
import { listStages, markStagesTried } from "../store";
import { decrypt, encrypt, randomId } from "../crypto";
import { dayAnalyses, messagesBetween, messagesByIds, putDayAnalysis, recomputeScores, insertEvent, listEvents, type Conversation, type Message } from "../store";
import { METRICS, type DayAnalysis, type EventCategory, type Metric, type Person, type Profile } from "../types";
import { concurrency, describeAiError, modelFor, structured, type Tier } from "./llm";
import { analysisSystem, analysisUser, BatchSchema, type BatchOutput } from "./prompts";

// The analysis pipeline. Walks the days that still need analysis in chronological batches,
// several at a time. Each batch gets the running notes of the latest earlier batch that has
// finished (a few batches back while others are in flight) plus the messages just before it,
// so context carries across the whole history. Results are stored per batch, which makes a
// run resumable at any point.

const BATCH_CHARS = 30000;
const BATCH_MESSAGES = 400;
/** Output is written per day, so a quiet stretch is capped by days to keep each reply well inside the output limit. */
const BATCH_DAYS = 20;
const LEAD_MESSAGES = 12;
const MAX_OUTPUT_TOKENS = 32000;

/** Negative categories where a wrong call is costly: always put in front of the user for review. */
const SENSITIVE: EventCategory[] = ["potential_dishonesty", "cheating_discussion", "breakup_discussion", "boundary_violation"];

export type Batch = { messages: Message[]; days: { day: string; part: number; count: number }[] };

export function planBatches(messages: Message[], firstPartOf: (day: string) => number = () => 0): Batch[] {
  const batches: Batch[] = [];
  let cur: Message[] = [];
  let chars = 0;
  const flush = () => {
    if (cur.length) batches.push({ messages: cur, days: [] });
    cur = [];
    chars = 0;
    daysIn = 0;
  };
  let daysIn = 0;
  const byDay = new Map<string, Message[]>();
  for (const m of messages) byDay.set(m.day, [...(byDay.get(m.day) ?? []), m]);

  for (const dayMsgs of byDay.values()) {
    const size = dayMsgs.reduce((s, m) => s + m.text.length + 24, 0);
    if (cur.length && (chars + size > BATCH_CHARS || cur.length + dayMsgs.length > BATCH_MESSAGES || daysIn >= BATCH_DAYS)) flush();
    if (size <= BATCH_CHARS && dayMsgs.length <= BATCH_MESSAGES) {
      cur.push(...dayMsgs);
      chars += size;
      daysIn++;
      continue;
    }
    // One very long day: split it into consecutive parts, each its own batch.
    for (const m of dayMsgs) {
      const len = m.text.length + 24;
      if (cur.length && (chars + len > BATCH_CHARS || cur.length >= BATCH_MESSAGES)) flush();
      cur.push(m);
      chars += len;
    }
    flush();
  }
  flush();

  const partCounter = new Map<string, number>();
  for (const b of batches) {
    const counts = new Map<string, number>();
    for (const m of b.messages) counts.set(m.day, (counts.get(m.day) ?? 0) + 1);
    b.days = [...counts].map(([day, count]) => {
      const part = partCounter.get(day) ?? firstPartOf(day);
      partCounter.set(day, part + 1);
      return { day, part, count };
    });
  }
  return batches;
}

/* ---------- jobs ---------- */

export type Job = { id: string; status: "running" | "done" | "failed" | "cancelled" | "interrupted"; done: number; total: number; note: string | null; error: string | null; updatedAt: number; startedAt: number };

type Handle = { cancel: boolean; abort: AbortController };

const live = ((globalThis as unknown as { __rosJobs?: Map<string, Handle> }).__rosJobs ??= new Map());

export function latestJob(convId: string): Job | null {
  const r = db().prepare("SELECT id, status, done, total, note, error, updated_at, created_at FROM jobs WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(convId) as
    | { id: string; status: Job["status"]; done: number; total: number; note: string | null; error: string | null; updated_at: number; created_at: number }
    | undefined;
  if (!r) return null;
  // A job marked running that this process doesn't know about died with a previous server.
  if (r.status === "running" && !live.has(r.id)) {
    db().prepare("UPDATE jobs SET status = 'interrupted' WHERE id = ?").run(r.id);
    r.status = "interrupted";
  }
  return { id: r.id, status: r.status, done: r.done, total: r.total, note: r.note, error: r.error, updatedAt: r.updated_at, startedAt: r.created_at };
}

export function cancelJob(convId: string) {
  const job = latestJob(convId);
  if (job?.status !== "running") return;
  const handle = live.get(job.id)!;
  handle.cancel = true;
  // Stop at once: end the AI requests in flight rather than waiting minutes for them to finish.
  setJob(job.id, { status: "cancelled", note: "Stopped. Finished batches are kept." });
  handle.abort.abort();
}

const setJob = (id: string, patch: Partial<{ status: string; done: number; total: number; note: string | null; error: string | null }>) => {
  const keys = Object.keys(patch);
  db().prepare(`UPDATE jobs SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...Object.values(patch), now(), id);
};

/** Days that have messages but no current analysis, oldest first. */
export function pendingDays(convId: string): string[] {
  return (
    db()
      .prepare(
        `SELECT DISTINCT m.day FROM messages m
         WHERE m.conversation_id = ? AND NOT EXISTS (
           SELECT 1 FROM day_analysis a WHERE a.conversation_id = m.conversation_id AND a.day = m.day AND a.stale = 0)
         ORDER BY m.day`,
      )
      .all(convId) as { day: string }[]
  ).map((r) => r.day);
}

export const DECLINED_NOTE = "The AI declined to analyse this stretch";

/** Days whose reading the AI refused, so they can be offered for another try. */
export function declinedDays(convId: string): string[] {
  return [...new Set(dayAnalyses(convId).filter((a) => !a.stale && a.data.summary.startsWith(DECLINED_NOTE)).map((a) => a.day))];
}

/** Mark days as needing a fresh reading. The next run picks them up. */
export function markForRereading(convId: string, days: string[]) {
  const mark = db().prepare("UPDATE day_analysis SET stale = 1 WHERE conversation_id = ? AND day = ?");
  db().transaction(() => { for (const day of days) mark.run(convId, day); })();
}

/** How much work a run would be, without starting one. */
export function estimateRun(convId: string) {
  const days = pendingDays(convId);
  if (days.length === 0) return { days: 0, messages: 0, batches: 0 };
  const want = new Set(days);
  const msgs = messagesBetween(convId, days[0], days[days.length - 1]).filter((m) => want.has(m.day));
  return { days: days.length, messages: msgs.length, batches: planBatches(msgs).length };
}

export function startAnalysis(conv: Conversation, profile: Profile, tier: Tier): Job {
  const existing = latestJob(conv.id);
  if (existing?.status === "running") return existing;
  const id = randomId();
  db().prepare("INSERT INTO jobs (id, conversation_id, status, note, created_at, updated_at) VALUES (?, ?, 'running', 'Preparing', ?, ?)").run(id, conv.id, now(), now());
  const handle: Handle = { cancel: false, abort: new AbortController() };
  live.set(id, handle);
  // Runs in the background of the Node server process. The page polls for progress.
  void run(id, conv, profile, handle, tier)
    .catch((e) => {
      if (handle.cancel) return; // stopped on purpose
      console.error("analysis failed", e);
      setJob(id, { status: "failed", error: describeAiError(e) });
    })
    .finally(() => {
      try {
        recomputeScores(conv.id);
      } finally {
        live.delete(id);
      }
    });
  return latestJob(conv.id)!;
}

async function run(jobId: string, conv: Conversation, profile: Profile, handle: Handle, tier: Tier) {
  const d = db();
  const days = pendingDays(conv.id);
  if (days.length === 0) return setJob(jobId, { status: "done", note: "Everything is already analysed" });

  // Clear out what the pending days had before: stale evidence and untouched AI events.
  const want = new Set(days);
  const dropAnalysis = d.prepare("DELETE FROM day_analysis WHERE conversation_id = ? AND day = ?");
  const dropEvents = d.prepare("DELETE FROM events WHERE conversation_id = ? AND day = ? AND source = 'ai' AND user_edited = 0 AND status = 'active'");
  d.transaction(() => {
    for (const day of days) {
      dropAnalysis.run(conv.id, day);
      dropEvents.run(conv.id, day);
    }
  })();

  const messages = messagesBetween(conv.id, days[0], days[days.length - 1]).filter((m) => want.has(m.day));
  const batches = planBatches(messages);
  setJob(jobId, { total: batches.length, note: `Reading ${messages.length.toLocaleString("en")} messages` });

  const system = analysisSystem(profile);
  const names = { self: conv.selfName, partner: conv.partnerName };

  // A small pool: batches start in chronological order, a few in flight at once.
  const span = (b: Batch) => `${b.days[0].day}${b.days.length > 1 ? ` to ${b.days.at(-1)!.day}` : ""}`;
  let next = 0;
  let done = 0;
  let failure: unknown = null;
  const worker = async () => {
    while (!handle.cancel && !failure && next < batches.length) {
      const batch = batches[next++];
      if (handle.cancel) return;
      setJob(jobId, { note: `Analysing ${span(batch)}` });
      try {
        await analyseBatch(conv, profile, system, names, batch, tier, handle.abort.signal);
      } catch (e) {
        if (handle.cancel) return;
        failure ??= e;
        return;
      }
      if (handle.cancel) return;
      setJob(jobId, { done: ++done });
      if (done % 4 === 0) recomputeScores(conv.id);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency(), batches.length) }, worker));
  if (failure) throw failure;
  if (handle.cancel) return;
  // A sizeable new reading can change the shape of the history, so the stages are read again.
  // A day or two (the daily read) leaves them alone unless there are none yet.
  if (days.length >= 7 || listStages(conv.id).length === 0) {
    setJob(jobId, { note: "Working out the stages" });
    try {
      recomputeScores(conv.id);
      markStagesTried(conv.id);
      await detectStages(conv, profile);
    } catch (e) {
      console.error("stage detection failed", e instanceof Error ? e.message : e);
    }
  }
  setJob(jobId, { status: "done", note: null });
}

function previousContext(convId: string, firstMessageId: number): string | null {
  const r = db()
    .prepare("SELECT context_enc FROM analysis_batches WHERE conversation_id = ? AND last_message_id < ? ORDER BY last_message_id DESC, id DESC LIMIT 1")
    .get(convId, firstMessageId) as { context_enc: string } | undefined;
  return r ? decrypt(r.context_enc) : null;
}

async function analyseBatch(conv: Conversation, profile: Profile, system: string, names: { self: string; partner: string }, batch: Batch, tier: Tier, signal?: AbortSignal): Promise<void> {
  const first = batch.messages[0];
  const lead = db()
    .prepare("SELECT id FROM messages WHERE conversation_id = ? AND id < ? ORDER BY id DESC LIMIT ?")
    .all(conv.id, first.id, LEAD_MESSAGES) as { id: number }[];
  const leadMsgs = messagesByIds(conv.id, lead.map((x) => x.id));
  const dates = batch.days.map((x) => x.day);

  const context = previousContext(conv.id, first.id);
  const res = await structured({
    system, // identical for every batch of a run, so it is cached
    cacheSystem: true,
    user: analysisUser({ context, lead: leadMsgs, batch: batch.messages, names, dates }),
    schema: BatchSchema,
    tier,
    signal,
    effort: tier === "thorough" ? "high" : "medium",
    maxTokens: MAX_OUTPUT_TOKENS,
  });
  const out: BatchOutput | null = res.status === "ok" ? res.data : res.status === "refusal" ? { days: [], events: [], context: context ?? "" } : null;

  if (!out) {
    // Output was cut off or malformed. Halve the batch and try again; a single day that still fails is an error.
    if (batch.days.length < 2) throw new Error(`The AI's analysis of ${dates[0]} came back incomplete. Resume to try again.`);
    const mid = batch.days.length >> 1;
    const leftDays = new Set(batch.days.slice(0, mid).map((x) => x.day));
    const split = (keep: (m: Message) => boolean, daysPart: Batch["days"]): Batch => ({ messages: batch.messages.filter(keep), days: daysPart });
    await analyseBatch(conv, profile, system, names, split((m) => leftDays.has(m.day), batch.days.slice(0, mid)), tier, signal);
    await analyseBatch(conv, profile, system, names, split((m) => !leftDays.has(m.day), batch.days.slice(mid)), tier, signal);
    return;
  }

  store(conv, profile, batch, out, res.status === "refusal", res.inputTokens, res.outputTokens, modelFor(tier));
}

const clampInt = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

function store(conv: Conversation, profile: Profile, batch: Batch, out: BatchOutput, declined: boolean, inTok: number, outTok: number, model: string) {
  const d = db();
  const ids = new Set(batch.messages.map((m) => m.id));
  const dayOf = new Map(batch.messages.map((m) => [m.id, m.day]));
  const only: Person | null = profile.analyse === "both" ? null : profile.analyse;
  const validIds = (xs: number[]) => [...new Set(xs.filter((x) => ids.has(x)))];
  const returned = new Map(out.days.map((x) => [x.date, x]));
  const existing = listEvents(conv.id, batch.days[0].day, batch.days.at(-1)!.day);

  d.transaction(() => {
    const batchId = Number(
      d.prepare("INSERT INTO analysis_batches (conversation_id, from_day, to_day, last_message_id, context_enc, model, input_tokens, output_tokens, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(conv.id, batch.days[0].day, batch.days.at(-1)!.day, batch.messages.at(-1)!.id, encrypt(out.context), model, inTok, outTok, now()).lastInsertRowid,
    );

    for (const { day, part, count } of batch.days) {
      const r = returned.get(day);
      const evidence = {} as DayAnalysis["evidence"];
      for (const m of METRICS) {
        const ev = r?.evidence[m as Metric];
        const value = ev ? clampInt(ev.value, -3, 3) : 0;
        evidence[m] = ev && value !== 0 ? { value, note: ev.note.trim(), messageIds: validIds(ev.message_ids ?? []).filter((id) => dayOf.get(id) === day).slice(0, 3) } : null;
      }
      const analysis: DayAnalysis = {
        summary: r?.summary.trim() ?? (declined ? `${DECLINED_NOTE}, so it does not affect the scores.` : "The AI returned nothing for this day."),
        mood: r?.mood ?? "neutral",
        evidence,
        tones: (r?.tones ?? []).filter((t) => !only || t.person === only || t.person === "both").map((t) => ({ ...t, intensity: clampInt(t.intensity, 1, 3) })),
        behaviours: (r?.behaviours ?? [])
          .filter((b) => !only || b.person === only)
          .map((b) => ({ type: b.type, person: b.person, messageIds: validIds(b.message_ids) }))
          .filter((b) => b.messageIds.length > 0),
      };
      putDayAnalysis(conv.id, day, part, batchId, count, analysis);
    }

    for (const e of out.events) {
      const messageIds = validIds(e.message_ids);
      if (messageIds.length === 0) continue; // no evidence, no event
      const day = dayOf.get(messageIds[0])!;
      // The user already corrected or dismissed an event built on these messages: leave their version.
      if (existing.some((x) => (x.userEdited || x.status === "dismissed") && x.messageIds.some((id) => messageIds.includes(id)))) continue;
      const confidence = Math.min(1, Math.max(0, e.confidence));
      insertEvent(conv.id, {
        day,
        category: e.category,
        severity: clampInt(e.severity, 1, 5),
        confidence,
        evidenceType: e.evidence_type,
        people: [...new Set(e.people)],
        messageIds,
        title: e.title.trim().slice(0, 120),
        explanation: e.explanation.trim(),
        source: "ai",
        needsReview: SENSITIVE.includes(e.category) || (confidence < 0.6 && e.category !== "expression_of_love" && e.category !== "milestone"),
      });
    }
  })();
}
