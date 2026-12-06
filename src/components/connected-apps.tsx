"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDay } from "@/lib/dates";
import { SOURCE_LABEL } from "@/lib/importers/read";
import type { SourceInfo } from "@/lib/store";
import { api, Button, Card, Notice } from "./ui";

/** The apps whose chats this bubble holds. Their messages are read together as one conversation. */
export function ConnectedApps({ sources, telegramLive, names }: { sources: SourceInfo[]; telegramLive: boolean; names: { self: string; partner: string } }) {
  const router = useRouter();
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove(source: string) {
    setBusy(true);
    setError(null);
    try {
      await api("/api/import", { method: "DELETE", json: { source } });
      setAsking(null);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-6">
      <h2 className="panel-title">What is imported</h2>
      <p className="mt-1.5 max-w-[64ch] text-[15px] leading-relaxed text-mute">
        {sources.length > 1
          ? <><span className="tnum text-paper">{sources.reduce((n, x) => n + x.messages, 0).toLocaleString("en")}</span> messages from {sources.length} apps. They are one relationship: everything is put in time order and read as a single conversation, and adding or updating one app never removes another.</>
          : <>Everything in this bubble so far. Import your chat from another app below and it joins this one: all apps are put in time order and read as a single conversation.</>}
      </p>
      <ul className="mt-4 divide-y divide-line">
        {sources.map((s) => {
          const live = s.source === "telegram" && telegramLive;
          return (
            <li key={s.source} className="py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[15px] font-bold">
                    {SOURCE_LABEL[s.source] ?? s.source}
                    <span className={live ? "ml-2 rounded-full bg-up/15 px-2.5 py-0.5 text-xs font-bold text-up" : "ml-2 rounded-full bg-raised px-2.5 py-0.5 text-xs font-bold text-mute"}>{live ? "Followed live by the bot" : "From an export"}</span>
                  </p>
                  <p className="tnum mt-0.5 text-[13px] text-mute">
                    {s.title}: {s.messages.toLocaleString("en")} messages{s.firstDay ? `, ${formatDay(s.firstDay)} to ${formatDay(s.lastDay!)}` : ""}
                  </p>
                  <p className="tnum mt-0.5 text-[13px] text-faint">
                    {names.self} {s.fromSelf.toLocaleString("en")}, {names.partner} {s.fromPartner.toLocaleString("en")}
                    {s.lastImportAt ? ` · last import ${formatDay(new Date(s.lastImportAt * 1000).toISOString().slice(0, 10))}` : ""}
                  </p>
                </div>
                {sources.length > 1 && <Button variant="ghost" size="sm" onClick={() => setAsking(s.source)}>Remove</Button>}
              </div>
              {asking === s.source && (
                <Notice tone="warn" className="mt-3">
                  <p>Remove the {SOURCE_LABEL[s.source] ?? s.source} messages from this bubble? The days they were on will need reading again.</p>
                  <div className="mt-3 flex gap-2"><Button variant="danger" size="sm" busy={busy} onClick={() => remove(s.source)}>Remove them</Button><Button variant="ghost" size="sm" onClick={() => setAsking(null)}>Cancel</Button></div>
                </Notice>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-3 max-w-[64ch] text-[13px] leading-relaxed text-faint">Only Telegram can be followed as you chat, through the bot in Settings. WhatsApp, Instagram and TikTok give apps no way to read personal chats, so those are brought up to date by importing a newer export.</p>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
    </Card>
  );
}
