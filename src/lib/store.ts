import { db, now } from "./db";
import { decrypt, decryptJson, encrypt, encryptJson, fingerprint, randomId } from "./crypto";
import { computeScores, type DayInput } from "./scoring/algorithm";
import { computeDailyStats } from "./stats";
import { METRICS, type DayAnalysis, type DayStats, type EventCategory, type EvidenceType, type Factor, type Metric, type Person, type Profile, type RelationshipEvent, type ScoreRow, type Stage, type StageKind } from "./types";
import type { NormalizedMessage } from "./importers/types";

// The data layer. Every function takes a user id or a conversation already resolved for a
// user, so one account can never read another's rows. Swap this file to move to Postgres.

/* ---------- profile ---------- */

export type ProfileState = { profile: Profile; onboardedAt: number | null; aiConsentAt: number | null };

export function getProfile(userId: string): ProfileState | null {
  const r = db().prepare("SELECT data_enc, onboarded_at, ai_consent_at FROM profiles WHERE user_id = ?").get(userId) as
    | { data_enc: string; onboarded_at: number | null; ai_consent_at: number | null }
    | undefined;
  return r ? { profile: decryptJson<Profile>(r.data_enc), onboardedAt: r.onboarded_at, aiConsentAt: r.ai_consent_at } : null;
}

export function saveProfile(userId: string, profile: Profile) {
  db()
    .prepare(
      `INSERT INTO profiles (user_id, data_enc, onboarded_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET data_enc = excluded.data_enc, onboarded_at = COALESCE(profiles.onboarded_at, excluded.onboarded_at)`,
    )
    .run(userId, encryptJson(profile), now());
}

export function setAiConsent(userId: string, granted: boolean) {
  db().prepare("UPDATE profiles SET ai_consent_at = ? WHERE user_id = ?").run(granted ? now() : null, userId);
}

/* ---------- conversation ---------- */

export type Conversation = {
  id: string;
  source: string;
  externalId: string;
  title: string;
  selfExternalId: string;
  partnerExternalId: string;
  selfName: string;
  partnerName: string;
  isDemo: boolean;
  importSeq: number;
  lastImportAt: number | null;
};

type ConvRow = {
  id: string; source: string; external_id: string; title: string; self_external_id: string; partner_external_id: string;
  self_name: string; partner_name: string; is_demo: number; import_seq: number; last_import_at: number | null;
};
const toConv = (r: ConvRow): Conversation => ({
  id: r.id, source: r.source, externalId: r.external_id, title: r.title, selfExternalId: r.self_external_id,
  partnerExternalId: r.partner_external_id, selfName: r.self_name, partnerName: r.partner_name, isDemo: !!r.is_demo,
  importSeq: r.import_seq, lastImportAt: r.last_import_at,
});

/** Each account analyses one relationship: its single conversation. */
export function getConversation(userId: string): Conversation | null {
  const r = db().prepare("SELECT * FROM conversations WHERE user_id = ? ORDER BY created_at DESC LIMIT 1").get(userId) as ConvRow | undefined;
  return r ? toConv(r) : null;
}

export function createConversation(userId: string, c: Omit<Conversation, "id" | "importSeq" | "lastImportAt">): Conversation {
  const id = randomId();
  db()
    .prepare(
      `INSERT INTO conversations (id, user_id, source, external_id, title, self_external_id, partner_external_id, self_name, partner_name, is_demo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, userId, c.source, c.externalId, c.title, c.selfExternalId, c.partnerExternalId, c.selfName, c.partnerName, c.isDemo ? 1 : 0, now());
  if (!c.isDemo) addSource(id, c);
  return { ...c, id, importSeq: 0, lastImportAt: null };
}

/* ---------- the apps a bubble's messages come from ---------- */

/** One app's chat inside a bubble: which chat it is and which of its two people is which. */
export type ChatSource = { source: string; externalId: string; title: string; selfExternalId: string; partnerExternalId: string };
export type SourceInfo = ChatSource & { messages: number; fromSelf: number; fromPartner: number; firstDay: string | null; lastDay: string | null; lastImportAt: number | null };

type SourceRow = { source: string; external_id: string; title: string; self_external_id: string; partner_external_id: string; last_import_at: number | null };
const toSource = (r: SourceRow): ChatSource => ({ source: r.source, externalId: r.external_id, title: r.title, selfExternalId: r.self_external_id, partnerExternalId: r.partner_external_id });

export function getSource(convId: string, source: string): ChatSource | null {
  const r = db().prepare("SELECT * FROM conversation_sources WHERE conversation_id = ? AND source = ?").get(convId, source) as SourceRow | undefined;
  return r ? toSource(r) : null;
}

export function addSource(convId: string, s: ChatSource) {
  db()
    .prepare("INSERT OR REPLACE INTO conversation_sources (conversation_id, source, external_id, title, self_external_id, partner_external_id, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(convId, s.source, s.externalId, s.title, s.selfExternalId, s.partnerExternalId, now());
}

export function listSources(convId: string): SourceInfo[] {
  const rows = db().prepare("SELECT * FROM conversation_sources WHERE conversation_id = ? ORDER BY added_at").all(convId) as SourceRow[];
  const count = db().prepare("SELECT COUNT(*) n, COALESCE(SUM(sender = 'self'), 0) mine, MIN(day) first, MAX(day) last FROM messages WHERE conversation_id = ? AND source = ?");
  return rows.map((r) => {
    const c = count.get(convId, r.source) as { n: number; mine: number; first: string | null; last: string | null };
    return { ...toSource(r), messages: c.n, fromSelf: c.mine, fromPartner: c.n - c.mine, firstDay: c.first, lastDay: c.last, lastImportAt: r.last_import_at };
  });
}

/** Takes one app's messages out of the bubble. The days they were on need reading again. */
export function removeSource(convId: string, source: string) {
  const d = db();
  d.transaction(() => {
    d.prepare("UPDATE day_analysis SET stale = 1 WHERE conversation_id = ? AND day IN (SELECT DISTINCT day FROM messages WHERE conversation_id = ? AND source = ?)").run(convId, convId, source);
    d.prepare("DELETE FROM messages WHERE conversation_id = ? AND source = ?").run(convId, source);
    d.prepare("DELETE FROM conversation_sources WHERE conversation_id = ? AND source = ?").run(convId, source);
    // Days left with no messages at all have nothing to read: drop what was written about them.
    d.prepare("DELETE FROM day_analysis WHERE conversation_id = ? AND day NOT IN (SELECT DISTINCT day FROM messages WHERE conversation_id = ?)").run(convId, convId);
    d.prepare("DELETE FROM events WHERE conversation_id = ? AND source = 'ai' AND day NOT IN (SELECT DISTINCT day FROM messages WHERE conversation_id = ?)").run(convId, convId);
  })();
  refreshStats(convId);
}

/** Deletes messages, analysis, events, scores, reports and analyst history (cascades). */
export function deleteConversations(userId: string) {
  db().prepare("DELETE FROM conversations WHERE user_id = ?").run(userId);
}

/**
 * Ends a bubble: the conversation and everything read from it, the setup answers, memories,
 * photos, invitations and the Telegram link. The account stays and can start a new bubble.
 * Photo files are removed by the caller first (see deleteOwnerPhotoFiles).
 */
export function deleteBubble(ownerId: string) {
  const d = db();
  d.transaction(() => {
    // The key goes with the bubble: a new bubble asks for one again.
    for (const t of ["conversations", "profiles", "telegram_links", "telegram_chats", "ai_keys"]) d.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(ownerId);
    for (const t of ["shares", "photos", "moments"]) d.prepare(`DELETE FROM ${t} WHERE owner_id = ?`).run(ownerId);
  })();
}

export function deleteAccount(userId: string) {
  db().prepare("DELETE FROM users WHERE id = ?").run(userId);
}

export function bumpImportSeq(convId: string): number {
  db().prepare("UPDATE conversations SET import_seq = import_seq + 1 WHERE id = ?").run(convId);
  return (db().prepare("SELECT import_seq FROM conversations WHERE id = ?").get(convId) as { import_seq: number }).import_seq;
}

/* ---------- messages ---------- */

export type Message = {
  id: number;
  externalId: string;
  sender: Person;
  sentAt: number;
  day: string;
  clock: string;
  kind: "text" | "voice" | "media";
  text: string;
  edited: boolean;
  removed: boolean;
  replyToId: number | null;
};

type MsgRow = {
  id: number; external_id: string; sender: Person; sent_at: number; day: string; clock: string; kind: Message["kind"];
  body_enc: string; edited_at: number | null; removed_at: number | null; reply_to_external_id: string | null;
};

export type ImportTally = { added: number; updated: number; unchanged: number };

/** Insert new messages, update edited ones, leave identical ones alone. Marks touched days stale. */
export function upsertMessages(conv: Conversation, seq: number, batch: NormalizedMessage[], src: ChatSource = conv): ImportTally {
  const d = db();
  const find = d.prepare("SELECT id, body_hash, day FROM messages WHERE conversation_id = ? AND external_id = ?");
  const insert = d.prepare(
    `INSERT INTO messages (conversation_id, external_id, sender, sent_at, day, clock, kind, body_enc, body_hash, edited_at, reply_to_external_id, import_seq, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const update = d.prepare("UPDATE messages SET body_enc = ?, body_hash = ?, edited_at = ?, kind = ?, removed_at = NULL, import_seq = ? WHERE id = ?");
  const touch = d.prepare("UPDATE messages SET import_seq = ?, removed_at = NULL WHERE id = ?");
  const stale = d.prepare("UPDATE day_analysis SET stale = 1 WHERE conversation_id = ? AND day = ?");
  const tally: ImportTally = { added: 0, updated: 0, unchanged: 0 };

  d.transaction(() => {
    for (const m of batch) {
      const sender: Person | null = m.senderId === src.selfExternalId ? "self" : m.senderId === src.partnerExternalId ? "partner" : null;
      if (!sender) continue;
      const hash = fingerprint(m.text);
      const day = m.localIso.slice(0, 10);
      const existing = find.get(conv.id, m.externalId) as { id: number; body_hash: string; day: string } | undefined;
      if (!existing) {
        insert.run(conv.id, m.externalId, sender, m.sentAt, day, m.localIso.slice(11, 16), m.kind, encrypt(m.text), hash, m.editedAt ?? null, m.replyToExternalId ?? null, seq, src.source);
        stale.run(conv.id, day);
        tally.added++;
      } else if (existing.body_hash !== hash) {
        update.run(encrypt(m.text), hash, m.editedAt ?? now(), m.kind, seq, existing.id);
        stale.run(conv.id, existing.day);
        tally.updated++;
      } else {
        touch.run(seq, existing.id);
        tally.unchanged++;
      }
    }
  })();
  return tally;
}

/** After the last chunk: flag messages that vanished from the export, refresh statistics. */
export function finishImport(conv: Conversation, seq: number, firstSentAt: number, lastSentAt: number, source: string = conv.source) {
  const d = db();
  // Only this app's messages are compared with its export; the other apps' are left alone.
  const removed = d
    .prepare("UPDATE messages SET removed_at = ? WHERE conversation_id = ? AND source = ? AND import_seq < ? AND removed_at IS NULL AND sent_at BETWEEN ? AND ?")
    .run(now(), conv.id, source, seq, firstSentAt, lastSentAt).changes;
  d.prepare("UPDATE conversations SET last_import_at = ? WHERE id = ?").run(now(), conv.id);
  d.prepare("UPDATE conversation_sources SET last_import_at = ? WHERE conversation_id = ? AND source = ?").run(now(), conv.id, source);
  refreshStats(conv.id);
  return { removed };
}

export function refreshStats(convId: string) {
  const d = db();
  const rows = d.prepare("SELECT sender, sent_at, day, body_enc FROM messages WHERE conversation_id = ? ORDER BY sent_at, id").all(convId) as
    { sender: Person; sent_at: number; day: string; body_enc: string }[];
  const stats = computeDailyStats(rows.map((r) => ({ sender: r.sender, sentAt: r.sent_at, day: r.day, length: decrypt(r.body_enc).length })));
  const put = d.prepare("INSERT INTO daily_stats (conversation_id, day, stats) VALUES (?, ?, ?)");
  d.transaction(() => {
    d.prepare("DELETE FROM daily_stats WHERE conversation_id = ?").run(convId);
    for (const [day, s] of stats) put.run(convId, day, JSON.stringify(s));
  })();
}

function hydrate(convId: string, rows: MsgRow[]): Message[] {
  const refs = [...new Set(rows.map((r) => r.reply_to_external_id).filter((x): x is string => !!x))];
  const idOf = new Map<string, number>();
  const q = db().prepare("SELECT id FROM messages WHERE conversation_id = ? AND external_id = ?");
  for (const ext of refs) {
    const hit = q.get(convId, ext) as { id: number } | undefined;
    if (hit) idOf.set(ext, hit.id);
  }
  return rows.map((r) => ({
    id: r.id, externalId: r.external_id, sender: r.sender, sentAt: r.sent_at, day: r.day, clock: r.clock, kind: r.kind,
    text: decrypt(r.body_enc), edited: r.edited_at != null, removed: r.removed_at != null,
    replyToId: r.reply_to_external_id ? idOf.get(r.reply_to_external_id) ?? null : null,
  }));
}

export function messagesBetween(convId: string, fromDay: string, toDay: string, limit = 100000, offset = 0): Message[] {
  const rows = db()
    .prepare("SELECT * FROM messages WHERE conversation_id = ? AND day BETWEEN ? AND ? ORDER BY sent_at, id LIMIT ? OFFSET ?")
    .all(convId, fromDay, toDay, limit, offset) as MsgRow[];
  return hydrate(convId, rows);
}

export function messagesByIds(convId: string, ids: number[]): Message[] {
  if (ids.length === 0) return [];
  const rows = db()
    .prepare(`SELECT * FROM messages WHERE conversation_id = ? AND id IN (${ids.map(() => "?").join(",")}) ORDER BY sent_at, id`)
    .all(convId, ...ids) as MsgRow[];
  return hydrate(convId, rows);
}

/** A message with the messages just before and after it, for showing evidence in context. */
export function messagesAround(convId: string, id: number, before: number, after: number): Message[] {
  const d = db();
  const prev = d.prepare("SELECT * FROM messages WHERE conversation_id = ? AND id < ? ORDER BY id DESC LIMIT ?").all(convId, id, before) as MsgRow[];
  const next = d.prepare("SELECT * FROM messages WHERE conversation_id = ? AND id >= ? ORDER BY id LIMIT ?").all(convId, id, after + 1) as MsgRow[];
  return hydrate(convId, [...prev.reverse(), ...next]);
}

export function conversationSpan(convId: string) {
  const r = db()
    .prepare("SELECT COUNT(*) AS n, MIN(day) AS first, MAX(day) AS last, SUM(removed_at IS NOT NULL) AS removed, SUM(kind = 'voice' AND body_hash = ?) AS voice FROM messages WHERE conversation_id = ?")
    .get(fingerprint(""), convId) as { n: number; first: string | null; last: string | null; removed: number | null; voice: number | null };
  return { messages: r.n, firstDay: r.first, lastDay: r.last, removed: r.removed ?? 0, voiceWithoutTranscript: r.voice ?? 0 };
}

export function dailyStats(convId: string, from = "0000", to = "9999"): Map<string, DayStats> {
  const rows = db().prepare("SELECT day, stats FROM daily_stats WHERE conversation_id = ? AND day BETWEEN ? AND ? ORDER BY day").all(convId, from, to) as { day: string; stats: string }[];
  return new Map(rows.map((r) => [r.day, JSON.parse(r.stats) as DayStats]));
}

/* ---------- AI analysis rows ---------- */

export type DayAnalysisRow = { day: string; part: number; messageCount: number; data: DayAnalysis; stale: boolean };

export function dayAnalyses(convId: string, from = "0000", to = "9999"): DayAnalysisRow[] {
  const rows = db()
    .prepare("SELECT day, part, message_count, data_enc, stale FROM day_analysis WHERE conversation_id = ? AND day BETWEEN ? AND ? ORDER BY day, part")
    .all(convId, from, to) as { day: string; part: number; message_count: number; data_enc: string; stale: number }[];
  return rows.map((r) => ({ day: r.day, part: r.part, messageCount: r.message_count, data: decryptJson<DayAnalysis>(r.data_enc), stale: !!r.stale }));
}

export function putDayAnalysis(convId: string, day: string, part: number, batchId: number | null, messageCount: number, data: DayAnalysis) {
  db()
    .prepare(
      `INSERT INTO day_analysis (conversation_id, day, part, batch_id, message_count, data_enc, stale) VALUES (?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(conversation_id, day, part) DO UPDATE SET batch_id = excluded.batch_id, message_count = excluded.message_count, data_enc = excluded.data_enc, stale = 0`,
    )
    .run(convId, day, part, batchId, messageCount, encryptJson(data));
}

/** How far analysis has got, and what still needs doing. */
export function analysisCoverage(convId: string) {
  const d = db();
  const days = (d.prepare("SELECT COUNT(DISTINCT day) AS n FROM messages WHERE conversation_id = ?").get(convId) as { n: number }).n;
  const analysed = (d.prepare("SELECT COUNT(DISTINCT day) AS n FROM day_analysis WHERE conversation_id = ? AND stale = 0").get(convId) as { n: number }).n;
  const firstPending = d
    .prepare(
      `SELECT MIN(m.day) AS day FROM messages m
       LEFT JOIN day_analysis a ON a.conversation_id = m.conversation_id AND a.day = m.day AND a.stale = 0
       WHERE m.conversation_id = ? AND a.day IS NULL`,
    )
    .get(convId) as { day: string | null };
  return { days, analysed, firstPendingDay: firstPending.day };
}

/* ---------- events ---------- */

type EventRow = {
  id: string; day: string; category: EventCategory; severity: number; confidence: number; evidence_type: EvidenceType;
  people: string; message_ids: string; body_enc: string; source: "ai" | "user"; status: "active" | "dismissed"; user_edited: number; needs_review: number;
};
const toEvent = (r: EventRow): RelationshipEvent => {
  const body = decryptJson<{ title: string; explanation: string }>(r.body_enc);
  return {
    id: r.id, day: r.day, category: r.category, severity: r.severity, confidence: r.confidence, evidenceType: r.evidence_type,
    people: JSON.parse(r.people), messageIds: JSON.parse(r.message_ids), title: body.title, explanation: body.explanation,
    source: r.source, status: r.status, userEdited: !!r.user_edited, needsReview: !!r.needs_review,
  };
};

export function listEvents(convId: string, from = "0000", to = "9999"): RelationshipEvent[] {
  return (db().prepare("SELECT * FROM events WHERE conversation_id = ? AND day BETWEEN ? AND ? ORDER BY day, created_at").all(convId, from, to) as EventRow[]).map(toEvent);
}

export function getEvent(convId: string, id: string): RelationshipEvent | null {
  const r = db().prepare("SELECT * FROM events WHERE conversation_id = ? AND id = ?").get(convId, id) as EventRow | undefined;
  return r ? toEvent(r) : null;
}

export function insertEvent(convId: string, e: Omit<RelationshipEvent, "id" | "status" | "userEdited">): string {
  const id = randomId();
  db()
    .prepare(
      `INSERT INTO events (id, conversation_id, day, category, severity, confidence, evidence_type, people, message_ids, body_enc, source, needs_review, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, convId, e.day, e.category, e.severity, e.confidence, e.evidenceType, JSON.stringify(e.people), JSON.stringify(e.messageIds),
      encryptJson({ title: e.title, explanation: e.explanation }), e.source, e.needsReview ? 1 : 0, now());
  return id;
}

export function updateEvent(convId: string, id: string, patch: Partial<Pick<RelationshipEvent, "day" | "category" | "severity" | "title" | "explanation" | "status" | "evidenceType" | "people">>) {
  const cur = getEvent(convId, id);
  if (!cur) return false;
  const next = { ...cur, ...patch };
  db()
    .prepare("UPDATE events SET day = ?, category = ?, severity = ?, evidence_type = ?, people = ?, body_enc = ?, status = ?, user_edited = 1, needs_review = 0 WHERE conversation_id = ? AND id = ?")
    .run(next.day, next.category, next.severity, next.evidenceType, JSON.stringify(next.people), encryptJson({ title: next.title, explanation: next.explanation }), next.status, convId, id);
  return true;
}

export function deleteEvent(convId: string, id: string) {
  return db().prepare("DELETE FROM events WHERE conversation_id = ? AND id = ? AND source = 'user'").run(convId, id).changes > 0;
}

/* ---------- scores ---------- */

/** Merge the AI's evidence for a day (a long day may have several parts), weighted by messages. */
export function mergedEvidence(rows: DayAnalysisRow[]): Map<string, DayInput["evidence"]> {
  const byDay = new Map<string, DayAnalysisRow[]>();
  for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  const out = new Map<string, DayInput["evidence"]>();
  for (const [day, parts] of byDay) {
    const ev = {} as NonNullable<DayInput["evidence"]>;
    const total = parts.reduce((s, p) => s + Math.max(1, p.messageCount), 0);
    for (const m of METRICS) {
      const have = parts.filter((p) => p.data.evidence[m]);
      if (have.length === 0) { ev[m] = null; continue; }
      const value = have.reduce((s, p) => s + p.data.evidence[m]!.value * Math.max(1, p.messageCount), 0) / total;
      const strongest = have.reduce((a, b) => (Math.abs(b.data.evidence[m]!.value) > Math.abs(a.data.evidence[m]!.value) ? b : a));
      ev[m] = { value, note: strongest.data.evidence[m]!.note };
    }
    out.set(day, ev);
  }
  return out;
}

/** Re-run the scoring algorithm over the whole history. Fast, so it runs after every change. */
export function recomputeScores(convId: string) {
  const d = db();
  const span = conversationSpan(convId);
  d.prepare("DELETE FROM daily_scores WHERE conversation_id = ?").run(convId);
  if (!span.firstDay || !span.lastDay) return;
  const evidence = mergedEvidence(dayAnalyses(convId));
  if (evidence.size === 0) return;
  const stats = dailyStats(convId);
  const days = new Map<string, DayInput>();
  for (const [day, s] of stats) days.set(day, { messages: s.messages.self + s.messages.partner, evidence: evidence.get(day) ?? null });
  const lastAnalysed = [...evidence.keys()].sort().at(-1)!;
  const { rows, factors } = computeScores(span.firstDay, lastAnalysed, days, listEvents(convId));
  const put = d.prepare("INSERT INTO daily_scores (conversation_id, day, overall, affection, trust, communication, conflict, connection, reconciliation, intimacy, factors_enc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  d.transaction(() => {
    for (const r of rows) put.run(convId, r.day, r.overall, r.affection, r.trust, r.communication, r.conflict, r.connection, r.reconciliation, r.intimacy, encryptJson(factors.get(r.day) ?? []));
  })();
}

/** Bump when the scoring rules change, so stored scores are worked out again under the new rules. */
const SCORE_RULES = 2;
let rulesChecked = false;
function applyCurrentRules() {
  if (rulesChecked) return;
  rulesChecked = true;
  const d = db();
  if ((d.pragma("user_version", { simple: true }) as number) >= SCORE_RULES) return;
  for (const c of d.prepare("SELECT id FROM conversations").all() as { id: string }[]) recomputeScores(c.id);
  d.pragma(`user_version = ${SCORE_RULES}`);
}

export function scores(convId: string, from = "0000", to = "9999"): ScoreRow[] {
  applyCurrentRules();
  return db()
    .prepare("SELECT day, overall, affection, trust, communication, conflict, connection, reconciliation, intimacy FROM daily_scores WHERE conversation_id = ? AND day BETWEEN ? AND ? ORDER BY day")
    .all(convId, from, to) as ScoreRow[];
}

export function factorsBetween(convId: string, from: string, to: string): { day: string; factors: Factor[] }[] {
  const rows = db().prepare("SELECT day, factors_enc FROM daily_scores WHERE conversation_id = ? AND day BETWEEN ? AND ? ORDER BY day").all(convId, from, to) as { day: string; factors_enc: string }[];
  return rows.map((r) => ({ day: r.day, factors: decryptJson<Factor[]>(r.factors_enc) })).filter((r) => r.factors.length > 0);
}

export type { Metric };

/* ---------- stages ---------- */

export function listStages(convId: string): Stage[] {
  const rows = db().prepare("SELECT id, start_day, end_day, kind, confidence, data_enc FROM stages WHERE conversation_id = ? ORDER BY start_day").all(convId) as { id: string; start_day: string; end_day: string; kind: StageKind; confidence: number; data_enc: string }[];
  return rows.map((r) => ({ id: r.id, start: r.start_day, end: r.end_day, kind: r.kind, confidence: r.confidence, ...(({ label, why, by }) => ({ label, why, mine: by === "user" }))(decryptJson<{ label: string; why: string; by?: string }>(r.data_enc)) }));
}

export function replaceStages(convId: string, stages: Omit<Stage, "id">[]) {
  const d = db();
  d.transaction(() => {
    d.prepare("DELETE FROM stages WHERE conversation_id = ?").run(convId);
    const add = d.prepare("INSERT INTO stages (id, conversation_id, start_day, end_day, kind, confidence, data_enc, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    for (const s of stages) add.run(randomId(), convId, s.start, s.end, s.kind, s.confidence, encryptJson({ label: s.label, why: s.why, ...(s.mine ? { by: "user" } : {}) }), now());
  })();
}

export function removeStage(convId: string, id?: string) {
  if (id) db().prepare("DELETE FROM stages WHERE conversation_id = ? AND id = ?").run(convId, id);
  else db().prepare("DELETE FROM stages WHERE conversation_id = ?").run(convId);
}

/** Whether stage detection has ever been tried for this conversation, so it is offered automatically only once. */
export const stagesTried = (convId: string) => !!db().prepare("SELECT 1 FROM meta WHERE key = ?").get("stages:" + convId);
export const markStagesTried = (convId: string) => void db().prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run("stages:" + convId, String(now()));
