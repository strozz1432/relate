import { decrypt, encrypt } from "../crypto";
import { db, now } from "../db";
import { withCredential, type Credential } from "./llm";
import { PROVIDERS, type ProviderId } from "./providers";

// AI access is per bubble. A bubble's owner can save their own key: an Anthropic API key, a
// Claude subscription token, or a key for another AI service with the model to use there.
// Everything read for that bubble, by the owner or anyone they invited, is charged to it.
//
// The server's own Claude access (its API key or the Claude Code sign-in) belongs to the person
// who set the server up, and is used for that one account's bubble only. There is no setting
// that shares it: every other bubble needs its own key, and has no AI without one. Who that
// account is gets recorded once, when it is created; if it is ever deleted, nobody inherits it.

export type KeyKind = "api-key" | "claude-token" | "openai";
export type KeyInfo = { kind: KeyKind; hint: string; addedAt: number; provider: ProviderId | null; model: string | null };
type Config = { provider: ProviderId; model: string };

/** What kind of Anthropic secret this is, from its prefix. Null if it is neither. */
export function keyKind(secret: string): "api-key" | "claude-token" | null {
  if (/^sk-ant-oat\d\d-[\w-]{20,}$/.test(secret)) return "claude-token";
  if (/^sk-ant-[\w-]{20,}$/.test(secret)) return "api-key";
  return null;
}

type Row = { kind: KeyKind; secret_enc: string; hint: string; added_at: number; config: string | null };
const rowOf = (ownerId: string) => db().prepare("SELECT kind, secret_enc, hint, added_at, config FROM ai_keys WHERE user_id = ?").get(ownerId) as Row | undefined;
function configOf(r: Row): Config | null {
  if (r.kind !== "openai" || !r.config) return null;
  const c = JSON.parse(r.config) as Config;
  return c.provider in PROVIDERS && c.model ? c : null;
}

export function keyInfo(ownerId: string): KeyInfo | null {
  const r = rowOf(ownerId);
  if (!r) return null;
  const c = configOf(r);
  return { kind: r.kind, hint: r.hint, addedAt: r.added_at, provider: c?.provider ?? null, model: c?.model ?? null };
}

export function saveKey(ownerId: string, kind: KeyKind, secret: string, config?: Config) {
  db()
    .prepare("INSERT INTO ai_keys (user_id, kind, secret_enc, hint, added_at, config) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET kind = excluded.kind, secret_enc = excluded.secret_enc, hint = excluded.hint, added_at = excluded.added_at, config = excluded.config")
    .run(ownerId, kind, encrypt(secret), `…${secret.slice(-4)}`, now(), config ? JSON.stringify(config) : null);
}

/** The saved key for this service, so its model can be changed without typing the key again. */
export function savedSecret(ownerId: string, provider: ProviderId): string | null {
  const r = rowOf(ownerId);
  return r && configOf(r)?.provider === provider ? decrypt(r.secret_enc) : null;
}

export function removeKey(ownerId: string) {
  db().prepare("DELETE FROM ai_keys WHERE user_id = ?").run(ownerId);
}

/** Is this the one account the server's own Claude access belongs to? */
export function mayUseServer(ownerId: string): boolean {
  const owner = db().prepare("SELECT value FROM meta WHERE key = 'server_ai_owner'").get() as { value: string } | undefined;
  return owner?.value === ownerId;
}

/** A bubble cannot be created without AI access: its own key, or the server owner's own access. */
export const hasAiAccess = (ownerId: string) => credentialFor(ownerId) !== "none";

export function credentialFor(ownerId: string): Credential {
  const r = rowOf(ownerId);
  if (r) {
    if (r.kind !== "openai") return { kind: r.kind, secret: decrypt(r.secret_enc) };
    const c = configOf(r);
    if (c) return { kind: "openai", secret: decrypt(r.secret_enc), ...c };
  }
  return mayUseServer(ownerId) ? "server" : "none";
}

/** Runs AI work with the access that belongs to this bubble. */
export const withAi = <T>(ownerId: string, fn: () => T): T => withCredential(credentialFor(ownerId), fn);
