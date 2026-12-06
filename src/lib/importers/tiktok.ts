import type { NormalizedMessage, ParsedChat } from "./types";
import { hash, idMaker, localIso } from "./util";

// Parser for TikTok's data download (Settings > Account > Download your data, format: JSON).
// Direct messages sit in one file, grouped as "Chat History with <username>:" lists of
// { Date, From, Content }. Dates are UTC. There are no message ids, so each message gets one
// derived from its time, sender and text.

type TkMessage = { Date?: string; From?: string; Content?: string };
type History = Record<string, TkMessage[]>;

/** The download nests the chats a few levels down, under names that have changed over time. */
export function findTikTokHistory(raw: unknown, depth = 0): History | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || depth > 4) return null;
  const o = raw as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length && keys.every((k) => /^chat history with /i.test(k)) && Object.values(o).every(Array.isArray)) return o as History;
  for (const k of keys) {
    if (!/direct message|chat ?history/i.test(k)) continue;
    const found = findTikTokHistory(o[k], depth + 1);
    if (found) return found;
  }
  return null;
}

const SHARED = /^https?:\/\/\S*tiktok(?:v|cdn)?\.com\/\S*$/i;

export function parseTikTok(history: History): ParsedChat[] {
  const chats: ParsedChat[] = [];
  for (const [heading, list] of Object.entries(history)) {
    const other = heading.replace(/^chat history with\s*/i, "").replace(/:\s*$/, "").trim();
    const people = new Map<string, { id: string; name: string; messages: number }>();
    const makeId = idMaker("k");
    const messages: NormalizedMessage[] = [];
    let service = 0;
    for (const m of list) {
      const when = m.Date?.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
      const from = m.From?.trim();
      const content = (m.Content ?? "").trim();
      if (!when || !from || !content) { service++; continue; }
      const ms = Date.UTC(+when[1], +when[2] - 1, +when[3], +when[4], +when[5], +when[6]);
      const kind: NormalizedMessage["kind"] = SHARED.test(content) ? "media" : "text";
      const text = kind === "media" ? "[shared video]" : content;
      const id = from.slice(0, 80);
      const person = people.get(id) ?? { id, name: from, messages: 0 };
      person.messages++;
      people.set(id, person);
      messages.push({ externalId: makeId(`${ms}|${id}|${content}`), senderId: id, sentAt: ms / 1000, localIso: localIso(ms), kind, text: text.slice(0, 20000) });
    }
    if (messages.length === 0) continue;
    messages.sort((a, b) => a.sentAt - b.sentAt);
    const participants = [...people.values()].sort((a, b) => b.messages - a.messages);
    chats.push({
      source: "tiktok",
      externalId: "tt-" + hash(other.toLowerCase()),
      title: other || participants.map((p) => p.name).join(" & "),
      kind: "personal",
      participants,
      messages,
      firstIso: messages[0].localIso,
      lastIso: messages[messages.length - 1].localIso,
      skipped: { service, voiceWithoutTranscript: 0 },
    });
  }
  if (chats.length === 0) throw new Error("That TikTok download contains no direct messages. When requesting the data, make sure Direct messages is ticked and the format is JSON.");
  return chats.sort((a, b) => b.messages.length - a.messages.length);
}
