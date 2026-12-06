import type { NormalizedMessage, ParsedChat } from "./types";

// Parser for Telegram's HTML chat export (messages.html, messages2.html, ... in a ChatExport
// folder). This is what the macOS app writes, and what Telegram Desktop writes when the format
// is left on HTML. It is string-based on purpose, so it runs the same in the browser and in Node.
//
// Compared with the JSON export, the HTML carries no edit history, no account ids and no time
// zone: senders are told apart by their avatar file or display name, and times are taken as the
// local time of the computer doing the import.

export type ExportFile = { name: string; text: string };

const MONTHS: Record<string, number> = {};
[
  ["january", "января", "январь"], ["february", "февраля", "февраль"], ["march", "марта", "март"], ["april", "апреля", "апрель"],
  ["may", "мая", "май"], ["june", "июня", "июнь"], ["july", "июля", "июль"], ["august", "августа", "август"],
  ["september", "сентября", "сентябрь"], ["october", "октября", "октябрь"], ["november", "ноября", "ноябрь"], ["december", "декабря", "декабрь"],
].forEach((names, i) => names.forEach((n) => { MONTHS[n] = i; MONTHS[n.slice(0, 3)] = i; }));

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e.toLowerCase()] ?? all),
  );
const plain = (html: string) => decode(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/[ \t]+\n/g, "\n").trim();
const pad = (n: number) => String(n).padStart(2, "0");

/** "16 December 2025, 10:40:32" (macOS app) or "16.12.2025 10:40:32 UTC+03:00" (Telegram Desktop). */
export function parseStamp(title: string): { sentAt: number; localIso: string } | null {
  let y: number, mo: number, d: number, time: string;
  const numeric = title.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}:\d{2}(?::\d{2})?)/);
  const named = title.match(/^(\d{1,2})\s+([^\s,.\d]+)\.?\s+(\d{4})[,\s]+(?:at\s+|в\s+)?(\d{1,2}:\d{2}(?::\d{2})?)/i);
  if (numeric) [d, mo, y, time] = [Number(numeric[1]), Number(numeric[2]) - 1, Number(numeric[3]), numeric[4]];
  else if (named && MONTHS[named[2].toLowerCase()] !== undefined) [d, mo, y, time] = [Number(named[1]), MONTHS[named[2].toLowerCase()], Number(named[3]), named[4]];
  else return null;
  const [h, mi, s = 0] = time.split(":").map(Number);
  const localIso = `${y}-${pad(mo + 1)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(s)}`;
  const zone = title.match(/UTC([+-])(\d{1,2}):?(\d{2})?/);
  const sentAt = zone
    ? Date.UTC(y, mo, d, h, mi, s) / 1000 - (zone[1] === "+" ? 1 : -1) * (Number(zone[2]) * 3600 + Number(zone[3] ?? 0) * 60)
    : Math.floor(new Date(y, mo, d, h, mi, s).getTime() / 1000);
  return { sentAt, localIso };
}

const WRAPS: [RegExp, string][] = [[/class="[^"]*sticker_wrap/, "sticker"], [/class="[^"]*photo_wrap/, "photo"], [/class="[^"]*video_file_wrap/, "video"], [/class="[^"]*animated_wrap/, "gif"]];

export function isTelegramHtmlFile(name: string) {
  return /(^|\/)messages\d*\.html?$/i.test(name);
}

export function parseTelegramHtml(files: ExportFile[]): ParsedChat[] {
  const pages = files
    .filter((f) => isTelegramHtmlFile(f.name) && f.text.includes('class="history"'))
    .sort((a, b) => Number(a.name.match(/messages(\d*)\.html?$/i)?.[1] || 1) - Number(b.name.match(/messages(\d*)\.html?$/i)?.[1] || 1));
  if (pages.length === 0) throw new Error("No Telegram messages found. Choose the export folder, or the messages.html files inside it.");

  const title = plain(pages[0].text.match(/class="page_header[\s\S]*?class="(?:text|name) bold"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "") || "Telegram chat";
  const people = new Map<string, { id: string; name: string; messages: number }>();
  const byId = new Map<string, NormalizedMessage>();
  const skipped = { service: 0, voiceWithoutTranscript: 0 };
  let unreadable = 0;

  for (const page of pages) {
    const html = page.text;
    const heads = [...html.matchAll(/<div class="message (service|default[^"]*)"(?: id="message(-?\d+)")?>/g)];
    let sender = "";
    heads.forEach((head, i) => {
      if (head[1] === "service" || !head[2]) return void skipped.service++;
      const block = html.slice(head.index! + head[0].length, heads[i + 1]?.index ?? html.length);
      const stamp = parseStamp(decode(block.match(/class="[^"]*\bdate\b[^"]*" title="([^"]*)"/)?.[1] ?? ""));
      if (!stamp) return void unreadable++;

      // Forwarded messages nest the original author in a second from_name; only the first counts.
      const own = block.split(/class="forwarded[ _]/)[0];
      const nameHtml = own.match(/<div class="from_name">([\s\S]*?)<\/div>/)?.[1];
      if (nameHtml !== undefined) {
        const name = plain(nameHtml.replace(/<span[\s\S]*?<\/span>/g, "")) || "Deleted account";
        const avatar = own.match(/src="[^"]*author_(\d+)\.[a-z]+"/)?.[1];
        sender = avatar ? `author${avatar}` : `name:${name}`;
        if (!people.has(sender)) people.set(sender, { id: sender, name, messages: 0 });
      }
      if (!sender) return void unreadable++;

      const caption = plain(block.match(/<div class="text">([\s\S]*?)<\/div>/)?.[1] ?? "");
      const mediaClass = block.match(/class="media [^"]*\bmedia_(\w+)"/)?.[1];
      const mediaTitle = plain(block.match(/class="title bold">([\s\S]*?)<\/div>/)?.[1] ?? "");
      const status = plain(block.match(/class="status details">([\s\S]*?)<\/div>/)?.[1] ?? "");
      let media = WRAPS.find(([re]) => re.test(block))?.[1] ?? mediaClass?.replace(/_/g, " ");
      if (/^(sticker|стикер)$/i.test(mediaTitle)) media = `sticker${status && status.length <= 8 ? " " + status : ""}`;

      let kind: NormalizedMessage["kind"] = "text";
      let text = caption;
      if (mediaClass === "voice_message" || mediaClass === "video_message") {
        kind = "voice";
        text = "";
        skipped.voiceWithoutTranscript++;
      } else if (!caption) {
        if (!media) return;
        kind = "media";
        text = `[${media}]`;
      } else if (media) text = `[${media}] ${caption}`;

      const reply = block.match(/class="reply_to[^"]*"[^>]*>[\s\S]*?go_to_message(-?\d+)/)?.[1];
      if (!byId.has(head[2])) people.get(sender)!.messages++;
      byId.set(head[2], { externalId: head[2], senderId: sender, sentAt: stamp.sentAt, localIso: stamp.localIso, kind, text, replyToExternalId: reply });
    });
  }

  const messages = [...byId.values()].sort((a, b) => a.sentAt - b.sentAt || Number(a.externalId) - Number(b.externalId));
  if (messages.length === 0) throw new Error(unreadable > 0 ? "The export was found, but its message dates are in a format this importer cannot read." : "The export contains no messages.");
  const participants = [...people.values()].filter((p) => p.messages > 0).sort((a, b) => b.messages - a.messages);
  return [{
    externalId: `html:${title}`,
    title,
    kind: participants.length <= 2 ? "personal" : "group",
    participants,
    messages,
    firstIso: messages[0].localIso,
    lastIso: messages[messages.length - 1].localIso,
    skipped,
  }];
}
