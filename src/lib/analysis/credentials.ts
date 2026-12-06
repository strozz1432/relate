import { decrypt, encrypt } from "../crypto";
import { db, now } from "../db";
import { withCredential, type Credential } from "./llm";

// Claude access is per bubble. A bubble's owner can save their own Anthropic API key or Claude
// subscription token; everything read for that bubble, by the owner or anyone they invited, is
// charged to it. The server's own access is only used for the first account created here (the
// person running the server), or for everyone when AI_SHARED=1.

export type KeyKind = "api-key" | "claude-token";
export type KeyInfo = { kind: KeyKind; hint: string; addedAt: number };

/** What kind of secret this is, from its prefix. Null if it is neither. */
export function keyKind(secret: string): KeyKind | null {
  if (/^sk-ant-oat\d\d-[\w-]{20,}$/.test(secret)) return "claude-token";
  if (/^sk-ant-[\w-]{20,}$/.test(secret)) return "api-key";
  return null;
}

export function keyInfo(ownerId: string): KeyInfo | null {
  const r = db().prepare("SELECT kind, hint, added_at FROM ai_keys WHERE user_id = ?").get(ownerId) as { kind: KeyKind; hint: string; added_at: number } | undefined;
  return r ? { kind: r.kind, hint: r.hint, addedAt: r.added_at } : null;
}

export function saveKey(ownerId: string, kind: KeyKind, secret: string) {
  db()
    .prepare("INSERT INTO ai_keys (user_id, kind, secret_enc, hint, added_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET kind = excluded.kind, secret_enc = excluded.secret_enc, hint = excluded.hint, added_at = excluded.added_at")
    .run(ownerId, kind, encrypt(secret), `…${secret.slice(-4)}`, now());
}

export function removeKey(ownerId: string) {
  db().prepare("DELETE FROM ai_keys WHERE user_id = ?").run(ownerId);
}

/** May this bubble fall back on the server's own Claude access? */
export function mayUseServer(ownerId: string): boolean {
  if (process.env.AI_SHARED === "1") return true;
  const first = db().prepare("SELECT id FROM users ORDER BY created_at, rowid LIMIT 1").get() as { id: string } | undefined;
  return first?.id === ownerId;
}

export function credentialFor(ownerId: string): Credential {
  const r = db().prepare("SELECT kind, secret_enc FROM ai_keys WHERE user_id = ?").get(ownerId) as { kind: KeyKind; secret_enc: string } | undefined;
  if (r) return { kind: r.kind, secret: decrypt(r.secret_enc) };
  return mayUseServer(ownerId) ? "server" : "none";
}

/** Runs AI work with the access that belongs to this bubble. */
export const withAi = <T>(ownerId: string, fn: () => T): T => withCredential(credentialFor(ownerId), fn);
