import type { ExportFile } from "./telegram-html";
import type { NormalizedMessage, ParsedChat } from "./types";
import { hash } from "./util";

// Parser for WhatsApp's "Export chat" text file (_chat.txt on iPhone, "WhatsApp Chat with X.txt"
// on Android). It is string-based so it runs the same in the browser and in Node.
//
// What the export does not carry, and how that is handled:
// - No message ids. Each message gets an id derived from its time, sender and text, so importing
//   a newer export of the same chat matches what is already there. An edited message therefore
//   shows up as a new message, and the old wording as no longer in the export.
// - No time zone. Times are read as the local time of the computer doing the import.
// - No fixed date format: it follows the phone's language. Day/month order is worked out from
//   the whole file.
// - Android writes "<Media omitted>" for every attachment, voice notes included, so those are
//   recorded as media of unknown type.

const BRACKETED = /^\[(\d{1,4})[./-](\d{1,2})[./-](\d{1,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s?(?:([ap])\.?\s?m\.?)?\]\s?(.*)$/i;
const DASHED = /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s?(?:([ap])\.?\s?m\.?)?\s+[-–]\s(.*)$/i;

const MARKS = /[‎‏‪-‮﻿]/g;
const OMITTED = /^(?:<[^<>\n]{3,60}>|(?:image|video|audio|sticker|gif|document|contact card|video note|photo) omitted|.{0,40}(?:отсутствует|omitido|omitida|weggelassen|omis|omesso)\.?)$/i;
const ATTACHED = /^<(?:attached|прикреплено|adjunto|anhang|pièce jointe|allegato):\s*([^<>\n]+)>$/i;
const FILE_ATTACHED = /^(\S[^\n]{0,120}\.[a-z0-9]{2,5}) \((?:file attached|файл добавлен|archivo adjunto|Datei angehängt|fichier joint|file allegato)\)/i;
const DELETED = /^(?:this message was deleted|you deleted this message|данное сообщение удалено|вы удалили данное сообщение|сообщение удалено|вы удалили это сообщение)\.?$/i;
const SYSTEM = /end-to-end encrypted|сквозным шифрованием|missed (?:voice|video) call|пропущенный (?:аудио|видео)звонок|^null$/i;
const EDITED = /\s*<(?:this message was edited|сообщение изменено|данное сообщение изменено)>\s*$/i;

const pad = (n: number) => String(n).padStart(2, "0");

function mediaKind(file: string): { kind: NormalizedMessage["kind"]; label: string } {
  if (/PTT|AUDIO|\.(opus|m4a|mp3|aac|ogg|amr)$/i.test(file)) return { kind: "voice", label: "" };
  if (/STK|STICKER|\.webp$/i.test(file)) return { kind: "media", label: "[sticker]" };
  if (/GIF/i.test(file)) return { kind: "media", label: "[gif]" };
  if (/IMG|PHOTO|\.(jpe?g|png|heic)$/i.test(file)) return { kind: "media", label: "[photo]" };
  if (/VID|VIDEO|\.(mp4|mov|3gp)$/i.test(file)) return { kind: "media", label: "[video]" };
  if (/\.vcf$/i.test(file)) return { kind: "media", label: "[contact]" };
  return { kind: "media", label: "[file]" };
}

type Raw = { a: number; b: number; c: number; aLen: number; h: number; mi: number; s: number; rest: string };

function titleFrom(name: string): string | null {
  const parts = name.split("/");
  for (const p of parts.reverse()) {
    const m = p.match(/^(?:WhatsApp Chat (?:with|-)|Чат WhatsApp с|Chat de WhatsApp con|WhatsApp-Chat mit|Discussion WhatsApp avec|Chat WhatsApp con)\s+(.+?)(?:\.(?:txt|zip))?$/i);
    if (m) return m[1].trim();
  }
  return null;
}

export function looksLikeWhatsApp(text: string): boolean {
  let hits = 0;
  for (const line of text.slice(0, 4000).split(/\r?\n/, 30)) {
    const l = line.replace(MARKS, "").replace(/[  ]/g, " ");
    if (BRACKETED.test(l) || DASHED.test(l)) hits++;
  }
  return hits >= 1;
}

export function parseWhatsApp(file: ExportFile): ParsedChat {
  const raws: Raw[] = [];
  let service = 0;
  for (const original of file.text.split(/\r?\n/)) {
    const line = original.replace(/[  ]/g, " ");
    const m = line.replace(/^[‎‏﻿]+/, "").match(BRACKETED) ?? line.replace(/^[‎‏﻿]+/, "").match(DASHED);
    if (!m) {
      // A line without a timestamp continues the previous message.
      if (raws.length) raws[raws.length - 1].rest += "\n" + line;
      continue;
    }
    let h = Number(m[4]);
    if (m[7]) h = (h % 12) + (m[7].toLowerCase() === "p" ? 12 : 0);
    raws.push({ a: Number(m[1]), b: Number(m[2]), c: Number(m[3]), aLen: m[1].length, h, mi: Number(m[5]), s: Number(m[6] ?? 0), rest: m[8] });
  }
  if (raws.length === 0) throw new Error("This doesn't look like a WhatsApp export. Choose the .zip or .txt file WhatsApp created with Export chat.");

  // Year first (2024-03-09) is unambiguous. Otherwise decide between day/month and month/day:
  // a number above 12 settles it, and failing that whichever reading keeps the days in step.
  const yearFirst = raws.every((r) => r.aLen === 4);
  let dayFirst = true;
  if (!yearFirst) {
    if (raws.some((r) => r.a > 12)) dayFirst = true;
    else if (raws.some((r) => r.b > 12)) dayFirst = false;
    else {
      // Read the wrong way round, consecutive days land months apart and sometimes run
      // backwards, so the reading with the fewest reversals and the smallest jumps is right.
      const cost = (df: boolean) => {
        let back = 0, jump = 0, prev = 0;
        for (const r of raws) {
          const v = Date.UTC(r.c, (df ? r.b : r.a) - 1, df ? r.a : r.b) / 86400000;
          if (prev) { if (v < prev) back++; jump += Math.abs(v - prev); }
          prev = v;
        }
        return back * 1e6 + jump;
      };
      dayFirst = cost(true) <= cost(false);
    }
  }

  const people = new Map<string, { id: string; name: string; messages: number }>();
  const messages: NormalizedMessage[] = [];
  const seen = new Map<string, number>();
  const skipped = { service: 0, voiceWithoutTranscript: 0 };

  for (const r of raws) {
    const [y0, mo, d] = yearFirst ? [r.a, r.b, r.c] : dayFirst ? [r.c, r.b, r.a] : [r.c, r.a, r.b];
    const y = y0 < 100 ? 2000 + y0 : y0;
    const split = r.rest.indexOf(": ");
    // Lines like "Messages and calls are end-to-end encrypted" have no sender.
    if (split < 1 || split > 80) { service++; continue; }
    const name = r.rest.slice(0, split).replace(MARKS, "").trim();
    const body = r.rest.slice(split + 2);
    // On iPhone, text the app wrote itself (notices, attachment lines) starts with a hidden mark.
    const appWritten = /^[‎‏]/.test(body);
    let text = body.replace(MARKS, "").trim();
    if (!name || !text) { service++; continue; }

    let edited = false;
    if (EDITED.test(text)) { edited = true; text = text.replace(EDITED, "").trim(); }

    let kind: NormalizedMessage["kind"] = "text";
    const attached = text.match(ATTACHED);
    const fileAttached = text.match(FILE_ATTACHED);
    if (DELETED.test(text) || SYSTEM.test(text.split("\n")[0]) && (appWritten || text.length < 200)) { service++; continue; }
    if (attached) {
      const k = mediaKind(attached[1]);
      kind = k.kind;
      text = k.label;
    } else if (fileAttached) {
      const k = mediaKind(fileAttached[1]);
      const caption = text.slice(fileAttached[0].length).trim();
      kind = k.kind;
      text = k.kind === "voice" ? "" : caption ? `${k.label} ${caption}` : k.label;
    } else if (OMITTED.test(text)) {
      if (/^audio omitted$/i.test(text) || /аудио/i.test(text)) { kind = "voice"; text = ""; }
      else {
        const what = text.match(/^(image|video|sticker|gif|document|contact card|video note|photo) omitted$/i)?.[1].toLowerCase();
        kind = "media";
        text = `[${what === "image" ? "photo" : what ?? "media"}]`;
      }
    } else if (appWritten) { service++; continue; }

    if (kind === "voice") skipped.voiceWithoutTranscript++;

    const id = name.slice(0, 80);
    const person = people.get(id) ?? { id, name, messages: 0 };
    person.messages++;
    people.set(id, person);

    const localIso = `${y}-${pad(mo)}-${pad(d)}T${pad(r.h)}:${pad(r.mi)}:${pad(r.s)}`;
    const sentAt = Math.floor(new Date(y, mo - 1, d, r.h, r.mi, r.s).getTime() / 1000);
    if (!Number.isFinite(sentAt)) { service++; continue; }
    const key = hash(`${localIso}|${id}|${kind}|${text}`);
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    messages.push({ externalId: `w${key}${nth ? "-" + nth : ""}`, senderId: id, sentAt, localIso, kind, text: text.slice(0, 20000), editedAt: edited ? sentAt : undefined });
  }
  skipped.service = service;
  if (messages.length === 0) throw new Error("That WhatsApp export contains no messages.");

  // The export is written in order; a stable sort keeps same-minute messages as they were.
  messages.sort((a, b) => a.sentAt - b.sentAt);
  const participants = [...people.values()].sort((a, b) => b.messages - a.messages);
  const names = participants.map((p) => p.name);
  return {
    source: "whatsapp",
    // Stable across exports of the same chat, whatever the file is called.
    externalId: "wa-" + hash([...names].sort().join("|")),
    title: (titleFrom(file.name) ?? names.join(" & ")).slice(0, 200),
    kind: participants.length <= 2 ? "personal" : "group",
    participants,
    messages,
    firstIso: messages[0].localIso,
    lastIso: messages[messages.length - 1].localIso,
    skipped,
  };
}
