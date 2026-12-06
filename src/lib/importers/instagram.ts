import type { NormalizedMessage, ParsedChat } from "./types";
import { hash, idMaker, localIso } from "./util";

// Parser for Instagram's data download (Accounts Center > Your information and permissions >
// Download your information, format: JSON). Each chat is a folder under messages/inbox holding
// message_1.json, message_2.json and so on. Facebook Messenger's download has the same shape.
//
// The download has no message ids, so each message gets one derived from its time, sender and
// text. Its text is also mis-encoded (UTF-8 bytes written out as separate characters), which is
// undone here so that Cyrillic and emoji read correctly.

type IgMessage = {
  sender_name?: string; timestamp_ms?: number; content?: string;
  photos?: unknown[]; videos?: unknown[]; audio_files?: unknown[]; gifs?: unknown[]; sticker?: unknown;
  share?: { link?: string; share_text?: string }; call_duration?: number; is_unsent?: boolean;
};
export type IgThread = { participants?: { name?: string }[]; messages?: IgMessage[]; title?: string; thread_path?: string };

export const isInstagramThread = (raw: unknown): raw is IgThread => {
  const t = raw as IgThread;
  return !!t && Array.isArray(t.participants) && Array.isArray(t.messages) && (t.messages.length === 0 || typeof t.messages[0]?.timestamp_ms === "number");
};

const utf8 = new TextDecoder("utf-8", { fatal: true });
function fix(s: string | undefined): string {
  if (!s) return "";
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0xff) return s; // already proper text
  try {
    return utf8.decode(Uint8Array.from(s, (c) => c.charCodeAt(0)));
  } catch {
    return s;
  }
}

// Lines the app writes in place of a reaction; they are not something a person typed.
const REACTION = /^(?:liked a message|reacted .{1,12} to your message\.?|понравилось сообщение)$/i;
const ATTACHMENT = /^(?:you|.{1,60}) sent an attachment\.?$/i;

export function parseInstagram(files: { name: string; raw: IgThread }[]): ParsedChat[] {
  const threads = new Map<string, IgThread[]>();
  for (const f of files) {
    const key = f.raw.thread_path || f.name.replace(/\/[^/]*$/, "");
    threads.set(key, [...(threads.get(key) ?? []), f.raw]);
  }

  const chats: ParsedChat[] = [];
  for (const [key, parts] of threads) {
    const people = new Map<string, { id: string; name: string; messages: number }>();
    const skipped = { service: 0, voiceWithoutTranscript: 0 };
    const all = parts.flatMap((p) => p.messages ?? []).filter((m) => typeof m.timestamp_ms === "number" && m.sender_name).sort((a, b) => a.timestamp_ms! - b.timestamp_ms!);
    const makeId = idMaker("i");
    const messages: NormalizedMessage[] = [];

    for (const m of all) {
      const name = fix(m.sender_name).trim();
      const content = fix(m.content).trim();
      let kind: NormalizedMessage["kind"] = "text";
      let text = content;
      if (m.is_unsent || REACTION.test(content) || m.call_duration !== undefined) { skipped.service++; continue; }
      if (m.audio_files?.length) { kind = "voice"; text = ""; skipped.voiceWithoutTranscript++; }
      else if (m.photos?.length) { kind = "media"; text = content ? `[photo] ${content}` : "[photo]"; }
      else if (m.videos?.length) { kind = "media"; text = content ? `[video] ${content}` : "[video]"; }
      else if (m.gifs?.length) { kind = "media"; text = "[gif]"; }
      else if (m.sticker) { kind = "media"; text = "[sticker]"; }
      else if (m.share) { kind = "media"; const said = fix(m.share.share_text).trim(); text = ATTACHMENT.test(content) || !content ? `[shared post]${said ? " " + said.slice(0, 300) : ""}` : `[shared post] ${content}`; }
      else if (ATTACHMENT.test(content)) { kind = "media"; text = "[attachment]"; }
      else if (!content) { skipped.service++; continue; }

      const id = name.slice(0, 80);
      const person = people.get(id) ?? { id, name, messages: 0 };
      person.messages++;
      people.set(id, person);
      const iso = localIso(m.timestamp_ms!);
      messages.push({ externalId: makeId(`${m.timestamp_ms}|${id}|${kind}|${text}`), senderId: id, sentAt: Math.floor(m.timestamp_ms! / 1000), localIso: iso, kind, text: text.slice(0, 20000) });
    }
    if (messages.length === 0) continue;

    const participants = [...people.values()].sort((a, b) => b.messages - a.messages);
    const listed = parts[0].participants?.length ?? participants.length;
    chats.push({
      source: "instagram",
      externalId: "ig-" + hash(key),
      title: (fix(parts[0].title).trim() || participants.map((p) => p.name).join(" & ")).slice(0, 200),
      kind: listed <= 2 ? "personal" : "group",
      participants,
      messages,
      firstIso: messages[0].localIso,
      lastIso: messages[messages.length - 1].localIso,
      skipped,
    });
  }
  if (chats.length === 0) throw new Error("That Instagram download contains no messages.");
  return chats.sort((a, b) => Number(b.kind === "personal") - Number(a.kind === "personal") || b.messages.length - a.messages.length);
}
