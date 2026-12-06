import crypto from "node:crypto";
import { db, now } from "./db";
import { decrypt, encrypt } from "./crypto";
import { HttpError } from "./auth";
import type { NormalizedMessage } from "./importers/types";
import { addSource, createConversation, deleteConversations, getConversation, getProfile, getSource, refreshStats, upsertMessages } from "./store";

// Telegram Business bot. The owner adds the bot to their OWN Telegram account (Settings >
// Telegram Business > Chatbots); Telegram then forwards new messages from the chats the owner
// allowed. The bot never sends anything into those chats, and nothing here signs in to Telegram.

const token = () => process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
export const telegramConfigured = () => !!token();
export const webhookSecret = () => crypto.createHmac("sha256", token() ?? "").update("relationship-os-webhook").digest("hex");
const UPDATES = ["message", "business_connection", "business_message", "edited_business_message", "deleted_business_messages"];

async function tg<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  const t = token();
  if (!t) throw new HttpError(409, "No Telegram bot token is set on this server.");
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${t}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params), signal: AbortSignal.timeout(10000) });
  } catch {
    throw new HttpError(502, "Could not reach Telegram. Try again in a moment.");
  }
  const data = (await res.json().catch(() => null)) as { ok: boolean; result?: T; description?: string } | null;
  if (!data?.ok) throw new HttpError(res.status === 401 ? 409 : 502, res.status === 401 ? "Telegram rejected the bot token. Check it and save it again." : `Telegram said: ${data?.description ?? "unknown error"}`);
  return data.result as T;
}

type LinkRow = { user_id: string; link_code: string | null; code_at: number | null; tg_user_id: string | null; tg_name_enc: string | null; connection_id: string | null; enabled: number; watched_chat_id: string | null; tz: string | null; saved: number; last_message_at: number | null };
const linkOf = (userId: string) => db().prepare("SELECT * FROM telegram_links WHERE user_id = ?").get(userId) as LinkRow | undefined;

export type TelegramStatus = {
  configured: boolean;
  bot: { username: string; name: string; businessMode: boolean } | null;
  webhook: boolean;
  error: string | null;
  linkUrl: string | null;
  linkedAs: string | null;
  connected: boolean;
  chats: { id: string; name: string; seen: number; lastAt: number | null }[];
  watched: string | null;
  saved: number;
  lastMessageAt: number | null;
};

export async function telegramStatus(userId: string, origin: string): Promise<TelegramStatus> {
  const s: TelegramStatus = { configured: telegramConfigured(), bot: null, webhook: false, error: null, linkUrl: null, linkedAs: null, connected: false, chats: [], watched: null, saved: 0, lastMessageAt: null };
  if (!s.configured) return s;
  try {
    const me = await tg<{ username: string; first_name: string; can_connect_to_business?: boolean }>("getMe");
    s.bot = { username: me.username, name: me.first_name, businessMode: !!me.can_connect_to_business };
    const hook = await tg<{ url: string }>("getWebhookInfo");
    s.webhook = hook.url === `${origin}/api/telegram/webhook`;
  } catch (e) {
    s.error = (e as Error).message;
    return s;
  }
  let row = linkOf(userId);
  if (!row?.tg_user_id) {
    // A short-lived code ties the Telegram account that presses Start to this website account.
    if (!row || !row.link_code || (row.code_at ?? 0) < now() - 1800) {
      const code = crypto.randomBytes(12).toString("base64url");
      db().prepare("INSERT INTO telegram_links (user_id, link_code, code_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET link_code = excluded.link_code, code_at = excluded.code_at").run(userId, code, now());
      row = linkOf(userId)!;
    }
    s.linkUrl = `https://t.me/${s.bot.username}?start=${row.link_code}`;
    return s;
  }
  s.linkedAs = row.tg_name_enc ? decrypt(row.tg_name_enc) : "your Telegram account";
  s.connected = !!row.connection_id && !!row.enabled;
  s.watched = row.watched_chat_id;
  s.saved = row.saved;
  s.lastMessageAt = row.last_message_at;
  s.chats = (db().prepare("SELECT chat_id, name_enc, seen, last_at FROM telegram_chats WHERE user_id = ? ORDER BY last_at DESC").all(userId) as { chat_id: string; name_enc: string; seen: number; last_at: number | null }[]).map((c) => ({ id: c.chat_id, name: decrypt(c.name_enc), seen: c.seen, lastAt: c.last_at }));
  return s;
}

export async function setupWebhook(origin: string) {
  if (!origin.startsWith("https://")) throw new HttpError(409, "Telegram only delivers to a public https address. Set PUBLIC_URL in the server's settings to this site's https address, then try again.");
  await tg("setWebhook", { url: `${origin}/api/telegram/webhook`, secret_token: webhookSecret(), allowed_updates: UPDATES, drop_pending_updates: true });
}

export function watchChat(userId: string, chatId: string | null, tz: string) {
  const row = linkOf(userId);
  if (!row?.tg_user_id) throw new HttpError(409, "Link your Telegram account first.");
  if (chatId === null) {
    db().prepare("UPDATE telegram_links SET watched_chat_id = NULL WHERE user_id = ?").run(userId);
    return;
  }
  const chat = db().prepare("SELECT name_enc FROM telegram_chats WHERE user_id = ? AND chat_id = ?").get(userId, chatId) as { name_enc: string } | undefined;
  if (!chat) throw new HttpError(404, "That chat is not in the list.");
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); } catch { throw new HttpError(400, "Unknown time zone."); }
  const conv = getConversation(userId);
  const ids = { source: "telegram", externalId: `tg:${chatId}`, title: decrypt(chat.name_enc), selfExternalId: `tg:${row.tg_user_id}`, partnerExternalId: `tg:${chatId}` };
  // A bubble that so far only holds another app's chat gains Telegram as one more app.
  if (conv && !conv.isDemo && !getSource(conv.id, "telegram")) addSource(conv.id, ids);
  if (!conv || conv.isDemo) {
    // Nothing real imported yet: start a conversation from this chat (this replaces the demo).
    const profile = getProfile(userId)?.profile;
    if (!profile) throw new HttpError(409, "Finish onboarding first.");
    if (conv) deleteConversations(userId);
    createConversation(userId, { ...ids, selfName: profile.name, partnerName: profile.partnerName, isDemo: false });
  }
  db().prepare("UPDATE telegram_links SET watched_chat_id = ?, tz = ? WHERE user_id = ?").run(chatId, tz, userId);
}

/** Forgets the link and the chat list. Messages already saved stay in the conversation. */
export function unlinkTelegram(userId: string) {
  db().prepare("DELETE FROM telegram_links WHERE user_id = ?").run(userId);
  db().prepare("DELETE FROM telegram_chats WHERE user_id = ?").run(userId);
}

// ---- incoming updates ----

type TgUser = { id: number; first_name?: string; last_name?: string; username?: string };
type TgMessage = {
  message_id: number; date: number; edit_date?: number; chat: { id: number; type: string; first_name?: string; last_name?: string; username?: string };
  from?: TgUser; text?: string; caption?: string; business_connection_id?: string; reply_to_message?: { message_id: number };
  photo?: unknown; voice?: unknown; video_note?: unknown; video?: unknown; sticker?: { emoji?: string }; document?: unknown; audio?: unknown; animation?: unknown; location?: unknown; contact?: unknown;
};
type Update = {
  message?: TgMessage;
  business_connection?: { id: string; user: TgUser; is_enabled: boolean };
  business_message?: TgMessage;
  edited_business_message?: TgMessage;
  deleted_business_messages?: { business_connection_id: string; chat: { id: number }; message_ids: number[] };
};

const fullName = (u: { first_name?: string; last_name?: string; username?: string }) => [u.first_name, u.last_name].filter(Boolean).join(" ") || u.username || "Unnamed";

async function resolve(connectionId: string): Promise<LinkRow | undefined> {
  const known = db().prepare("SELECT * FROM telegram_links WHERE connection_id = ?").get(connectionId) as LinkRow | undefined;
  if (known) return known;
  // The connection may have been made before the account was linked: ask Telegram whose it is.
  try {
    const bc = await tg<{ id: string; user: TgUser; is_enabled: boolean }>("getBusinessConnection", { business_connection_id: connectionId });
    db().prepare("UPDATE telegram_links SET connection_id = ?, enabled = ? WHERE tg_user_id = ?").run(bc.id, bc.is_enabled ? 1 : 0, String(bc.user.id));
    return db().prepare("SELECT * FROM telegram_links WHERE connection_id = ?").get(connectionId) as LinkRow | undefined;
  } catch {
    return undefined;
  }
}

function localIso(unix: number, tz: string | null): string {
  const f = new Intl.DateTimeFormat("sv-SE", { timeZone: tz ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  return f.format(new Date(unix * 1000)).replace(" ", "T");
}

function normalise(m: TgMessage, senderId: string, tz: string | null): NormalizedMessage | null {
  const caption = (m.text ?? m.caption ?? "").trim();
  let kind: NormalizedMessage["kind"] = "text";
  let text = caption;
  if (m.voice || m.video_note) { kind = "voice"; text = ""; }
  else if (m.sticker) { kind = "media"; text = `[sticker${m.sticker.emoji ? " " + m.sticker.emoji : ""}]`; }
  else {
    const label = m.photo ? "photo" : m.video ? "video" : m.animation ? "animation" : m.audio ? "audio" : m.document ? "file" : m.location ? "location" : m.contact ? "contact" : null;
    if (label) { kind = caption ? "text" : "media"; text = caption ? `[${label}] ${caption}` : `[${label}]`; }
    else if (!caption) return null;
  }
  return { externalId: String(m.message_id), senderId, sentAt: m.date, localIso: localIso(m.date, tz), kind, text, editedAt: m.edit_date, replyToExternalId: m.reply_to_message ? String(m.reply_to_message.message_id) : undefined };
}

// Daily statistics are recomputed over the whole conversation, so do it once after a burst.
const pending = new Map<string, ReturnType<typeof setTimeout>>();
function scheduleStats(convId: string) {
  clearTimeout(pending.get(convId));
  pending.set(convId, setTimeout(() => { pending.delete(convId); try { refreshStats(convId); } catch (e) { console.error(e); } }, 8000));
}

export async function handleUpdate(u: Update) {
  if (u.message) {
    const m = u.message;
    if (m.chat.type !== "private" || !m.from || !m.text?.startsWith("/start")) return;
    const code = m.text.split(/\s+/)[1];
    const row = code ? (db().prepare("SELECT * FROM telegram_links WHERE link_code = ? AND code_at > ?").get(code, now() - 1800) as LinkRow | undefined) : undefined;
    if (!row) {
      await tg("sendMessage", { chat_id: m.chat.id, text: "This bot belongs to a private Relate server. To link it, open Settings on the website and use the link shown there." }).catch(() => {});
      return;
    }
    // A Telegram account already linked to someone else's Relate account is never moved by a
    // link: otherwise sending a person your link and having them press Start would hand you
    // their chats. They must unlink on the website first.
    const taken = db().prepare("SELECT 1 FROM telegram_links WHERE tg_user_id = ? AND user_id != ?").get(String(m.from.id), row.user_id);
    if (taken) {
      await tg("sendMessage", { chat_id: m.chat.id, text: "This Telegram account is already linked to a different Relate account, so nothing was changed. If you meant to move it, first unlink it in that account's Settings on the website. If someone else sent you this link, ignore it." }).catch(() => {});
      return;
    }
    db().transaction(() => {
      db().prepare("UPDATE telegram_links SET tg_user_id = ?, tg_name_enc = ?, link_code = NULL, code_at = NULL WHERE user_id = ?").run(String(m.from!.id), encrypt(fullName(m.from!)), row.user_id);
    })();
    await tg("sendMessage", { chat_id: m.chat.id, text: "Linked to your Relate account.\n\nNext, in Telegram: Settings > Telegram Business > Chatbots, enter this bot's username, and choose which chats it may access. Then go back to the website to pick the chat to save." }).catch(() => {});
    return;
  }

  if (u.business_connection) {
    const bc = u.business_connection;
    db().prepare("UPDATE telegram_links SET connection_id = ?, enabled = ? WHERE tg_user_id = ?").run(bc.id, bc.is_enabled ? 1 : 0, String(bc.user.id));
    return;
  }

  const msg = u.business_message ?? u.edited_business_message;
  if (msg?.business_connection_id) {
    if (msg.chat.type !== "private") return;
    const row = await resolve(msg.business_connection_id);
    if (!row?.tg_user_id || !row.enabled) return;
    const chatId = String(msg.chat.id);
    if (!u.edited_business_message) {
      db().prepare("INSERT INTO telegram_chats (user_id, chat_id, name_enc, seen, last_at) VALUES (?, ?, ?, 1, ?) ON CONFLICT(user_id, chat_id) DO UPDATE SET name_enc = excluded.name_enc, seen = seen + 1, last_at = excluded.last_at").run(row.user_id, chatId, encrypt(fullName(msg.chat)), msg.date);
    }
    if (row.watched_chat_id !== chatId) return; // not the chosen chat: the text is dropped here
    const conv = getConversation(row.user_id);
    if (!conv || conv.isDemo) return;
    const src = getSource(conv.id, "telegram");
    if (!src) return;
    const mine = String(msg.from?.id) === row.tg_user_id;
    const n = normalise(msg, mine ? src.selfExternalId : src.partnerExternalId, row.tz);
    if (!n) return;
    const tally = upsertMessages(conv, conv.importSeq, [n], src);
    if (tally.added) db().prepare("UPDATE telegram_links SET saved = saved + 1, last_message_at = ? WHERE user_id = ?").run(msg.date, row.user_id);
    if (tally.added || tally.updated) scheduleStats(conv.id);
    return;
  }

  if (u.deleted_business_messages) {
    const d = u.deleted_business_messages;
    const row = await resolve(d.business_connection_id);
    if (!row || row.watched_chat_id !== String(d.chat.id)) return;
    const conv = getConversation(row.user_id);
    if (!conv || conv.isDemo) return;
    const mark = db().prepare("UPDATE messages SET removed_at = ? WHERE conversation_id = ? AND external_id = ? AND removed_at IS NULL");
    for (const id of d.message_ids.slice(0, 500)) mark.run(now(), conv.id, String(id));
  }
}
