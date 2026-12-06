import { isInstagramThread, parseInstagram, type IgThread } from "./instagram";
import { telegramImporter } from "./telegram";
import { isTelegramHtmlFile, parseTelegramHtml, type ExportFile } from "./telegram-html";
import { findTikTokHistory, parseTikTok } from "./tiktok";
import type { ParsedChat } from "./types";
import { looksLikeWhatsApp, parseWhatsApp } from "./whatsapp";
import { textFilesInZip } from "./zip";

/** The apps whose exports can be read. */
export const SOURCES = ["telegram", "whatsapp", "instagram", "tiktok"] as const;
export type Source = (typeof SOURCES)[number];
export const SOURCE_LABEL: Record<string, string> = { telegram: "Telegram", whatsapp: "WhatsApp", instagram: "Instagram", tiktok: "TikTok", demo: "Demo" };

const isJson = (name: string) => /\.json$/i.test(name);
const isTxt = (name: string) => /\.txt$/i.test(name);
const isZip = (name: string) => /\.zip$/i.test(name);
const isInstagramFile = (name: string) => /(^|\/)messages\/(inbox|message_requests|archived_threads)\/.+\/message_\d+\.json$/i.test(name);
const isTikTokFile = (name: string) => /(^|\/)user_data(_tiktok)?\.json$/i.test(name);

/** Which of a dropped folder's files are worth reading at all. Media, CSS and scripts are not. */
export const isExportFile = (name: string) => isJson(name) || isTelegramHtmlFile(name) || isTxt(name) || isZip(name);

type Picked = { name: string; blob: Blob };
const texts = (files: Picked[]) => Promise.all(files.map(async (f) => ({ name: f.name, text: await f.blob.text() })));

/**
 * Opens only the files that can hold messages. A whole Instagram or TikTok download holds
 * thousands of unrelated files, and a .zip may hold either of those or a WhatsApp chat.
 */
export async function loadExport(picked: Picked[]): Promise<ParsedChat[]> {
  const instagram = picked.filter((f) => isInstagramFile(f.name));
  if (instagram.length) return readExport(await texts(instagram));
  const tiktok = picked.filter((f) => isTikTokFile(f.name));
  if (tiktok.length) return readExport(await texts(tiktok));
  const result = picked.filter((f) => /(^|\/)result\.json$/i.test(f.name));
  if (result.length) return readExport(await texts(result));
  const direct = picked.filter((f) => isJson(f.name) || isTelegramHtmlFile(f.name));
  if (direct.length) return readExport(await texts(direct));

  const files: ExportFile[] = await texts(picked.filter((f) => isTxt(f.name)));
  for (const f of picked.filter((x) => isZip(x.name))) {
    const inner = await textFilesInZip(f.blob, (n) => isInstagramFile(n) || isTikTokFile(n) || isTxt(n));
    const wanted = inner.some((i) => isInstagramFile(i.name)) ? inner.filter((i) => isInstagramFile(i.name)) : inner;
    for (const i of wanted) files.push({ name: `${f.name}/${i.name}`, text: i.text });
  }
  return readExport(files);
}

const NOTHING = "No chat export found there. Open the steps above for the app you use to see which file or folder to choose.";

/** Works out which app a set of files came from, and parses it. */
export function readExport(files: ExportFile[]): ParsedChat[] {
  const jsons = files.filter((f) => isJson(f.name));
  if (jsons.length) {
    const parsed: { name: string; raw: unknown }[] = [];
    for (const f of jsons) {
      try {
        parsed.push({ name: f.name, raw: JSON.parse(f.text) });
      } catch {
        /* not readable: judged below */
      }
    }
    if (parsed.length === 0) throw new Error("That JSON file can't be read. Choose the file or folder the app's export created, unchanged.");
    const threads = parsed.filter((p): p is { name: string; raw: IgThread } => isInstagramThread(p.raw));
    if (threads.length) return parseInstagram(threads);
    for (const p of parsed) {
      const history = findTikTokHistory(p.raw);
      if (history) return parseTikTok(history);
    }
    const main = parsed.find((p) => /(^|\/)result\.json$/i.test(p.name)) ?? parsed[0];
    return telegramImporter.parse(main.raw);
  }
  if (files.some((f) => isTelegramHtmlFile(f.name))) return parseTelegramHtml(files);

  const chats = files.filter((f) => isTxt(f.name) && looksLikeWhatsApp(f.text)).map(parseWhatsApp);
  if (chats.length === 0) throw new Error(NOTHING);
  return chats.sort((a, b) => b.messages.length - a.messages.length);
}
