import type { ChatImporter, NormalizedMessage, ParsedChat } from "./types";

// Parser for Telegram Desktop's official export (Settings > Advanced > Export Telegram data,
// or "Export chat history" on one chat, format: JSON). Handles both a single-chat result.json
// and a full-account export that lists many chats.

type TgEntity = string | { type: string; text: string };
type TgMessage = {
  id: number;
  type: string;
  date: string;
  date_unixtime?: string;
  from?: string | null;
  from_id?: string;
  text?: string | TgEntity[];
  edited?: string;
  edited_unixtime?: string;
  reply_to_message_id?: number;
  media_type?: string;
  sticker_emoji?: string;
  photo?: string;
  file?: string;
  duration_seconds?: number;
  // Not part of the official export. Honoured if a transcription tool added it.
  transcript?: string;
  transcription?: string;
};
type TgChat = { name?: string | null; type?: string; id?: number | string; messages?: TgMessage[] };

const flatten = (t: TgMessage["text"]): string =>
  typeof t === "string" ? t : Array.isArray(t) ? t.map((p) => (typeof p === "string" ? p : p.text)).join("") : "";

function toUnix(m: TgMessage): number {
  if (m.date_unixtime) return Number(m.date_unixtime);
  return Math.floor(new Date(m.date).getTime() / 1000);
}

function parseChat(chat: TgChat): ParsedChat | null {
  if (!Array.isArray(chat.messages)) return null;
  const people = new Map<string, { id: string; name: string; messages: number }>();
  const messages: NormalizedMessage[] = [];
  const skipped = { service: 0, voiceWithoutTranscript: 0 };

  for (const m of chat.messages) {
    if (m.type !== "message" || !m.from_id) {
      skipped.service++;
      continue;
    }
    const caption = flatten(m.text).trim();
    let kind: NormalizedMessage["kind"] = "text";
    let text = caption;

    if (m.media_type === "voice_message" || m.media_type === "video_message") {
      kind = "voice";
      text = (m.transcript ?? m.transcription ?? "").trim();
      if (!text) skipped.voiceWithoutTranscript++;
    } else if (m.media_type === "sticker") {
      kind = "media";
      text = `[sticker${m.sticker_emoji ? " " + m.sticker_emoji : ""}]`;
    } else if (!caption) {
      kind = "media";
      text = m.photo ? "[photo]" : m.media_type ? `[${m.media_type.replace(/_/g, " ")}]` : m.file ? "[file]" : "";
      if (!text) continue;
    } else if (m.photo || m.media_type || m.file) {
      text = `[${m.photo ? "photo" : (m.media_type ?? "file").replace(/_/g, " ")}] ${caption}`;
    }

    const person = people.get(m.from_id) ?? { id: m.from_id, name: m.from ?? "Deleted account", messages: 0 };
    person.messages++;
    if (m.from) person.name = m.from;
    people.set(m.from_id, person);

    messages.push({
      externalId: String(m.id),
      senderId: m.from_id,
      sentAt: toUnix(m),
      localIso: m.date,
      kind,
      text,
      editedAt: m.edited_unixtime ? Number(m.edited_unixtime) : m.edited ? Math.floor(new Date(m.edited).getTime() / 1000) : undefined,
      replyToExternalId: m.reply_to_message_id ? String(m.reply_to_message_id) : undefined,
    });
  }
  if (messages.length === 0) return null;
  messages.sort((a, b) => a.sentAt - b.sentAt || Number(a.externalId) - Number(b.externalId));

  const participants = [...people.values()].sort((a, b) => b.messages - a.messages);
  return {
    externalId: String(chat.id ?? chat.name ?? "chat"),
    title: chat.name ?? participants.map((p) => p.name).join(" & "),
    kind: chat.type === "personal_chat" ? "personal" : chat.type?.includes("group") ? "group" : "other",
    participants,
    messages,
    firstIso: messages[0].localIso,
    lastIso: messages[messages.length - 1].localIso,
    skipped,
  };
}

export const telegramImporter: ChatImporter = {
  id: "telegram",
  label: "Telegram",
  parse(raw) {
    const root = raw as { chats?: { list?: TgChat[] } } & TgChat;
    const list: TgChat[] = root?.chats?.list ?? (Array.isArray(root?.messages) ? [root] : []);
    if (list.length === 0) {
      throw new Error("This file isn't a chat export this app can read. It reads Telegram, WhatsApp, Instagram and TikTok exports; open the steps above for the app you use.");
    }
    const chats = list.map(parseChat).filter((c): c is ParsedChat => c !== null);
    if (chats.length === 0) throw new Error("The export contains no messages.");
    return chats.sort((a, b) => Number(b.kind === "personal") - Number(a.kind === "personal") || b.messages.length - a.messages.length);
  },
};

export const importers: Record<string, ChatImporter> = { telegram: telegramImporter };
