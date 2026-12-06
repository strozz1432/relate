import crypto from "node:crypto";
import { decrypt, encrypt, randomId } from "./crypto";
import { addDays } from "./dates";
import { db, now } from "./db";
import type { ScoreRow } from "./types";

// Private thoughts: worries one person writes down for themselves inside a bubble.
//
// What is written is locked with a second password that only its author knows. The key is derived
// from that password and is never stored, so the text cannot be read from the database, by the
// partner, or by whoever runs the server, without it. A forgotten password cannot be recovered.
//
// The only things kept readable are the day and how heavy the thought is, because those lower the
// score on the graph. Everyone in the bubble sees that dip; only the author sees where it came
// from.

export type Weight = 1 | 2 | 3;
export type Thought = { id: string; day: string; weight: Weight; text: string; help?: string; createdAt: number };
/** What the graph needs and nothing more. */
export type ThoughtMark = { id: string; day: string };

/** Points taken off the overall score on the day itself; it fades out over the following week. */
const DIP: Record<Weight, number> = { 1: 2, 2: 4, 3: 7 };
const FADE_DAYS = 7;
const CHECK = "relate-private-thoughts";

const derive = (password: string, salt: Buffer) => crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
const checkOf = (key: Buffer) => crypto.createHmac("sha256", key).update(CHECK).digest();

export const hasVault = (actorId: string) => !!db().prepare("SELECT 1 FROM thought_vaults WHERE user_id = ?").get(actorId);

export function createVault(actorId: string, password: string): Buffer {
  const salt = crypto.randomBytes(16);
  const key = derive(password, salt);
  db().prepare("INSERT INTO thought_vaults (user_id, salt, verifier, created_at) VALUES (?, ?, ?, ?)").run(actorId, salt.toString("base64"), checkOf(key).toString("base64"), now());
  return key;
}

/** The key that opens this person's thoughts, or null when the password is wrong. */
export function openVault(actorId: string, password: string): Buffer | null {
  const v = db().prepare("SELECT salt, verifier FROM thought_vaults WHERE user_id = ?").get(actorId) as { salt: string; verifier: string } | undefined;
  if (!v) return null;
  const key = derive(password, Buffer.from(v.salt, "base64"));
  const want = Buffer.from(v.verifier, "base64"), got = checkOf(key);
  return want.length === got.length && crypto.timingSafeEqual(want, got) ? key : null;
}

/** Forgotten password: the thoughts cannot be opened, so the only way on is to erase them. */
export function eraseVault(actorId: string) {
  const d = db();
  d.transaction(() => {
    d.prepare("DELETE FROM private_thoughts WHERE author_id = ?").run(actorId);
    d.prepare("DELETE FROM thought_vaults WHERE user_id = ?").run(actorId);
  })();
}

function seal(key: Buffer, value: unknown): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  // Wrapped once more with the server's own key, like every other stored field.
  return encrypt(`${iv.toString("base64")}.${c.getAuthTag().toString("base64")}.${ct.toString("base64")}`);
}

function unseal<T>(key: Buffer, packed: string): T {
  const [iv, tag, ct] = decrypt(packed).split(".");
  const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(ct, "base64")), d.final()]).toString("utf8")) as T;
}

type Row = { id: string; day: string; weight: Weight; data_enc: string; created_at: number };

export function listThoughts(convId: string, actorId: string, key: Buffer): Thought[] {
  const rows = db().prepare("SELECT id, day, weight, data_enc, created_at FROM private_thoughts WHERE conversation_id = ? AND author_id = ? ORDER BY day DESC, created_at DESC").all(convId, actorId) as Row[];
  return rows.map((r) => ({ id: r.id, day: r.day, weight: r.weight, createdAt: r.created_at, ...unseal<{ text: string; help?: string }>(key, r.data_enc) }));
}

export function addThought(convId: string, actorId: string, key: Buffer, t: { day: string; weight: Weight; text: string }) {
  db().prepare("INSERT INTO private_thoughts (id, conversation_id, author_id, day, weight, data_enc, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(randomId(), convId, actorId, t.day, t.weight, seal(key, { text: t.text }), now());
}

export function saveHelp(convId: string, actorId: string, key: Buffer, id: string, help: string) {
  const r = db().prepare("SELECT data_enc FROM private_thoughts WHERE id = ? AND conversation_id = ? AND author_id = ?").get(id, convId, actorId) as { data_enc: string } | undefined;
  if (!r) return;
  const cur = unseal<{ text: string }>(key, r.data_enc);
  db().prepare("UPDATE private_thoughts SET data_enc = ? WHERE id = ? AND author_id = ?").run(seal(key, { text: cur.text, help }), id, actorId);
}

export const removeThought = (convId: string, actorId: string, id: string) =>
  void db().prepare("DELETE FROM private_thoughts WHERE id = ? AND conversation_id = ? AND author_id = ?").run(id, convId, actorId);

/** Where this person's own thoughts sit on the graph. Never returned for anyone else. */
export const thoughtMarks = (convId: string, actorId: string) =>
  db().prepare("SELECT id, day FROM private_thoughts WHERE conversation_id = ? AND author_id = ? ORDER BY day").all(convId, actorId) as ThoughtMark[];

/**
 * The scores with everyone's private thoughts taken off: a dip on the day of each thought that
 * fades over the next week. A thought dated after the last scored day counts on that last day.
 */
export function withThoughts(convId: string, rows: ScoreRow[]): ScoreRow[] {
  const all = db().prepare("SELECT day, weight FROM private_thoughts WHERE conversation_id = ?").all(convId) as { day: string; weight: Weight }[];
  if (!all.length || !rows.length) return rows;
  const last = rows[rows.length - 1].day;
  const off = new Map<string, number>();
  for (const t of all) {
    const day = t.day > last ? last : t.day;
    for (let k = 0; k < FADE_DAYS; k++) {
      const d = addDays(day, k);
      off.set(d, (off.get(d) ?? 0) + DIP[t.weight] * (1 - k / FADE_DAYS));
    }
  }
  return rows.map((r) => (off.has(r.day) ? { ...r, overall: Math.max(0, +(r.overall - off.get(r.day)!).toFixed(1)) } : r));
}
