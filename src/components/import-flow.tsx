"use client";

import { FileJson } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { formatDay } from "@/lib/dates";
import { isExportFile, loadExport, SOURCE_LABEL } from "@/lib/importers/read";
import type { ParsedChat } from "@/lib/importers/types";
import { api, Button, Card, cx, Input, Notice } from "./ui";

const CHUNK = 1500;
type Result = { added: number; updated: number; unchanged: number; removed: number };

export function ImportFlow({ hasConversation, isDemo, selfName }: { hasConversation: boolean; isDemo: boolean; selfName: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const [chats, setChats] = useState<ParsedChat[] | null>(null);
  const [chat, setChat] = useState<ParsedChat | null>(null);
  const [selfId, setSelfId] = useState("");
  const [partnerId, setPartnerId] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<{ sent: number; total: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [replace, setReplace] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  function pick(c: ParsedChat) {
    setChat(c);
    // Guess which participant is the user from their onboarding name; they confirm below.
    const me = c.participants.find((p) => p.name.toLowerCase().includes(selfName.toLowerCase()));
    setSelfId(me?.id ?? "");
    setPartnerId(me && c.participants.length === 2 ? c.participants.find((p) => p.id !== me.id)!.id : "");
  }

  async function read(files: File[]) {
    setError(null);
    setResult(null);
    setChat(null);
    setChats(null);
    setReading(true);
    try {
      // A folder holds photos, styles and scripts too; only the message files are opened.
      const wanted = files.filter((f) => isExportFile(f.webkitRelativePath || f.name));
      if (wanted.length === 0) throw new Error("No chat export found there. For Telegram choose the export folder or result.json; for WhatsApp choose the .zip or .txt from Export chat.");
      const parsed = await loadExport(wanted.map((f) => ({ name: f.webkitRelativePath || f.name, blob: f })));
      setChats(parsed);
      if (parsed.length === 1) pick(parsed[0]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false);
    }
  }

  async function dropped(e: React.DragEvent) {
    e.preventDefault();
    setOver(false);
    // Entries must be collected before the first await; the drop data is gone afterwards.
    const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => !!x);
    const loose = [...e.dataTransfer.files];
    if (entries.length === 0) return void (loose.length && read(loose));
    const out: File[] = [];
    const walk = async (entry: FileSystemEntry, depth: number): Promise<void> => {
      if (entry.isFile) {
        if (isExportFile(entry.name)) out.push(await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no)));
      } else if (entry.isDirectory && depth < 6) {
        const reader = (entry as FileSystemDirectoryEntry).createReader();
        for (;;) {
          const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
          if (batch.length === 0) break;
          for (const child of batch) if (child.isFile || depth < 5) await walk(child, depth + 1);
        }
      }
    };
    try {
      for (const entry of entries) await walk(entry, 0);
      await read(out);
    } catch {
      setError("That folder couldn't be read. Try the Choose folder button instead.");
    }
  }

  async function run(force = false) {
    if (!chat) return;
    setError(null);
    setReplace(null);
    const msgs = chat.messages.filter((m) => m.senderId === selfId || m.senderId === partnerId);
    try {
      const source = chat.source ?? "telegram";
      const { seq } = await api<{ seq: number }>("/api/import", { json: { action: "start", source, chat: { externalId: chat.externalId, title: chat.title }, selfId, partnerId, replace: force } });
      setProgress({ sent: 0, total: msgs.length });
      const tally = { added: 0, updated: 0, unchanged: 0 };
      for (let i = 0; i < msgs.length; i += CHUNK) {
        const t = await api<typeof tally>("/api/import", { json: { action: "chunk", source, seq, messages: msgs.slice(i, i + CHUNK) } });
        tally.added += t.added; tally.updated += t.updated; tally.unchanged += t.unchanged;
        setProgress({ sent: Math.min(msgs.length, i + CHUNK), total: msgs.length });
      }
      const fin = await api<{ removed: number }>("/api/import", { json: { action: "finish", source, seq, firstSentAt: msgs[0].sentAt, lastSentAt: msgs.at(-1)!.sentAt } });
      setResult({ ...tally, removed: fin.removed });
      setChats(null);
      setChat(null);
      router.refresh();
    } catch (e) {
      const err = e as Error & { data?: { needsReplace?: boolean; current?: string } };
      if (err.data?.needsReplace) setReplace(err.data.current ?? "another conversation");
      else setError(err.message);
    } finally {
      setProgress(null);
    }
  }

  const shown = chats?.filter((c) => c.title.toLowerCase().includes(search.toLowerCase())).slice(0, 40) ?? [];
  const ready = chat && selfId && partnerId && selfId !== partnerId;
  const count = chat && ready ? chat.messages.filter((m) => m.senderId === selfId || m.senderId === partnerId).length : 0;

  return (
    <Card className="p-6">
      <h2 className="panel-title">{hasConversation && !isDemo ? "Add an app or a newer export" : "Import your chat"}</h2>
      <p className="mt-1.5 max-w-[64ch] text-[15px] leading-relaxed text-mute">
        {hasConversation && !isDemo
          ? "Import the same chat again to bring it up to date: messages already here are matched and skipped, and only new days need reading. Or import your chat from another app to add it to this bubble."
          : "Relationship OS reads the chat export that Telegram, WhatsApp, Instagram or TikTok creates. It does not sign in to any of them; the file is read in your browser."}
      </p>

      <details className="mt-4 rounded-2xl bg-ink px-4 py-3 text-sm text-mute open:pb-4">
        <summary className="cursor-pointer text-paper">How to export a chat from Telegram</summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 leading-relaxed">
          <li>Open Telegram on a computer and open the chat with your partner.</li>
          <li>Open the menu at the top right of the chat and choose Export chat history.</li>
          <li>Turn photos, videos and other media off. Only text is analysed.</li>
          <li>If there is a format option, JSON is best, but HTML works too. Leave encryption off.</li>
          <li>Export, then choose the ChatExport folder it created here.</li>
        </ol>
        <p className="mt-3 leading-relaxed">Voice messages are skipped unless the export contains a transcript for them, which Telegram's export does not. The HTML export has no time zone or edit history: times are read as this computer's local time.</p>
      </details>

      <details className="mt-2 rounded-2xl bg-ink px-4 py-3 text-sm text-mute open:pb-4">
        <summary className="cursor-pointer text-paper">How to export a chat from WhatsApp</summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 leading-relaxed">
          <li>Open WhatsApp on your phone and open the chat with your partner.</li>
          <li>iPhone: tap their name at the top, scroll down and choose Export chat. Android: open the menu, then More, then Export chat.</li>
          <li>Choose Without media. Only text is analysed.</li>
          <li>Send the file to this computer (AirDrop, email to yourself, or a cloud drive).</li>
          <li>Choose the .zip or .txt file here. There is no need to unzip it.</li>
        </ol>
        <p className="mt-3 leading-relaxed">WhatsApp's export has no time zone, so times are read as this computer's local time. Voice messages and photos appear as sent but their content is not analysed. If you edit a message later and import again, the new wording is added and the old one is marked as no longer in the export.</p>
      </details>

      <details className="mt-2 rounded-2xl bg-ink px-4 py-3 text-sm text-mute open:pb-4">
        <summary className="cursor-pointer text-paper">How to export your chats from Instagram</summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 leading-relaxed">
          <li>In Instagram open Settings, then Accounts Center, then Your information and permissions, then Download your information.</li>
          <li>Choose to download some of your information and tick only Messages.</li>
          <li>Set the format to JSON (not HTML) and media quality to low. Choose the date range you want.</li>
          <li>Instagram prepares the download, which can take from minutes to a day, and tells you when it is ready.</li>
          <li>Choose the .zip here, or unzip it and choose the folder. Then pick the chat with your partner.</li>
        </ol>
        <p className="mt-3 leading-relaxed">Times come out in this computer&rsquo;s time zone. Photos, voice messages and shared posts appear as sent but their content is not analysed.</p>
      </details>

      <details className="mt-2 rounded-2xl bg-ink px-4 py-3 text-sm text-mute open:pb-4">
        <summary className="cursor-pointer text-paper">How to export your chats from TikTok</summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 leading-relaxed">
          <li>In TikTok open Settings and privacy, then Account, then Download your data.</li>
          <li>Tick Direct messages, set the file format to JSON, and request the data.</li>
          <li>When it is ready (it can take a few days), download it from the same screen.</li>
          <li>Choose the .zip or the user_data file here, then pick the chat with your partner.</li>
        </ol>
        <p className="mt-3 leading-relaxed">TikTok names people by username. Shared videos appear as sent but are not analysed.</p>
      </details>

      {!chats && !progress && (
        <div
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={dropped}
          className={cx("mt-5 flex flex-col items-center rounded-3xl border-2 border-dashed px-6 py-10 text-center transition-colors", over ? "border-violet bg-raised" : "border-line-strong")}
        >
          <FileJson className="size-6 text-faint" strokeWidth={1.5} />
          <p className="mt-3 text-[17px] font-bold">Drop the export here</p>
          <p className="mt-1 text-[13px] text-faint">Telegram: the ChatExport folder or result.json. WhatsApp: the exported .zip or .txt. Instagram and TikTok: the downloaded .zip or folder. Files are read in your browser; photos and videos are ignored.</p>
          <input ref={input} type="file" multiple accept=".json,.html,.htm,.txt,.zip,application/json,text/html,text/plain,application/zip" className="sr-only" onChange={(e) => { const f = [...(e.target.files ?? [])]; if (f.length) read(f); e.target.value = ""; }} />
          <input ref={(el) => { folder.current = el; el?.setAttribute("webkitdirectory", ""); }} type="file" multiple className="sr-only" onChange={(e) => { const f = [...(e.target.files ?? [])]; if (f.length) read(f); e.target.value = ""; }} />
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={() => folder.current?.click()} busy={reading}>Choose folder</Button>
            <Button variant="ghost" onClick={() => input.current?.click()} disabled={reading}>Choose files</Button>
          </div>
        </div>
      )}

      {chats && !chat && (
        <div className="mt-5">
          <h3 className="text-sm text-mute">This export contains {chats.length.toLocaleString("en")} chats. Which one is with your partner?</h3>
          <Input className="mt-2" placeholder="Search by name" value={search} onChange={(e) => setSearch(e.target.value)} />
          <ul className="scroll-quiet mt-2 max-h-72 divide-y divide-line overflow-y-auto rounded-2xl bg-ink">
            {shown.map((c) => (
              <li key={c.externalId}>
                <button onClick={() => pick(c)} className="flex w-full items-baseline justify-between gap-4 px-4 py-2.5 text-left hover:bg-raised">
                  <span className="truncate text-[15px]">{c.title}{c.kind !== "personal" && <span className="ml-2 text-[13px] text-faint">group</span>}</span>
                  <span className="tnum shrink-0 text-[13px] text-faint">{c.messages.length.toLocaleString("en")} messages</span>
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="px-4 py-3 text-sm text-mute">No chat matches that name.</li>}
          </ul>
        </div>
      )}

      {chat && !progress && (
        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3">
            <p className="text-[15px]"><span className="mr-2 rounded-full bg-raised px-2.5 py-0.5 text-xs font-bold text-mute">{SOURCE_LABEL[chat.source ?? "telegram"]}</span>{chat.title} <span className="tnum text-[13px] text-faint">{formatDay(chat.firstIso.slice(0, 10))} to {formatDay(chat.lastIso.slice(0, 10))}</span></p>
            <button className="text-[13px] text-mute underline decoration-line-strong underline-offset-4 hover:text-paper" onClick={() => (chats && chats.length > 1 ? setChat(null) : (setChats(null), setChat(null)))}>{chats && chats.length > 1 ? "Choose another chat" : "Choose another export"}</button>
          </div>
          <Who label="Which one is you?" people={chat.participants} value={selfId} onChange={(id) => { setSelfId(id); if (chat.participants.length === 2) setPartnerId(chat.participants.find((p) => p.id !== id)!.id); }} tone="you" />
          {chat.participants.length !== 2 && <Who label="Which one is your partner?" people={chat.participants.filter((p) => p.id !== selfId)} value={partnerId} onChange={setPartnerId} tone="them" />}
          {chat.participants.length < 2 && <Notice tone="warn">Only one person wrote in this chat, so there is no conversation to analyse.</Notice>}
          {(chat.skipped.voiceWithoutTranscript > 0 || chat.participants.length > 2) && (
            <Notice>
              {chat.skipped.voiceWithoutTranscript > 0 && <>{chat.skipped.voiceWithoutTranscript.toLocaleString("en")} voice messages have no transcript. They are recorded as sent but their content is not analysed. </>}
              {chat.participants.length > 2 && <>Messages from anyone other than the two of you are left out.</>}
            </Notice>
          )}
          {replace && (
            <Notice tone="warn">
              <p>This bubble already holds a different {SOURCE_LABEL[chat.source ?? "telegram"]} chat, "{replace}". Importing this one instead removes that chat&rsquo;s messages; chats from other apps stay.</p>
              <div className="mt-3 flex gap-2"><Button variant="danger" size="sm" onClick={() => run(true)}>Replace it</Button><Button variant="ghost" size="sm" onClick={() => setReplace(null)}>Cancel</Button></div>
            </Notice>
          )}
          {!replace && <Button variant="primary" disabled={!ready} onClick={() => run()}>{ready ? `Import ${count.toLocaleString("en")} messages` : "Choose who is who to continue"}</Button>}
        </div>
      )}

      {progress && (
        <div className="mt-6" role="status" aria-live="polite">
          <div className="tnum flex justify-between text-sm"><span>Importing and encrypting</span><span className="text-mute">{progress.sent.toLocaleString("en")} of {progress.total.toLocaleString("en")}</span></div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line"><div className="wash h-full rounded-full transition-[width] duration-300" style={{ width: `${(progress.sent / Math.max(1, progress.total)) * 100}%` }} /></div>
        </div>
      )}

      {error && <Notice tone="error" className="mt-5">{error}</Notice>}
      {result && (
        <Notice className="mt-5 text-paper">
          Imported. <span className="tnum">{result.added.toLocaleString("en")} new, {result.updated.toLocaleString("en")} edited, {result.unchanged.toLocaleString("en")} already here{result.removed > 0 ? `, ${result.removed.toLocaleString("en")} no longer in the export (kept and marked as later deleted)` : ""}.</span>
        </Notice>
      )}
    </Card>
  );
}

function Who({ label, people, value, onChange, tone }: { label: string; people: ParsedChat["participants"]; value: string; onChange: (id: string) => void; tone: "you" | "them" }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm text-mute">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {people.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={value === p.id} onClick={() => onChange(p.id)}
            className={cx("cursor-pointer rounded-full px-4 py-2 text-sm font-bold transition-colors", value === p.id ? (tone === "you" ? "bg-you text-ink" : "bg-them text-ink") : "bg-ink text-mute hover:text-paper")}>
            {p.name} <span className="tnum text-[13px] font-semibold opacity-60">{p.messages.toLocaleString("en")}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
