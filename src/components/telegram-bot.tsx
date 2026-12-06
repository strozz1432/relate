"use client";

import { Check, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { TelegramStatus } from "@/lib/telegram";
import { api, Button, Card, cx, Notice, Spinner } from "./ui";

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3.5 py-3.5">
      <span className={cx("grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-extrabold", done ? "bg-up text-ink" : "bg-raised text-mute")}>{done ? <Check className="size-3.5" strokeWidth={3.5} /> : n}</span>
      <div className="min-w-0 flex-1">
        <p className={cx("font-bold", done && "text-mute")}>{title}</p>
        {children && <div className="mt-1.5 space-y-2.5 text-sm leading-relaxed text-mute">{children}</div>}
      </div>
    </li>
  );
}

export function TelegramBot({ partnerName, hasRealConversation }: { partnerName: string; hasRealConversation: boolean }) {
  const [s, setS] = useState<TelegramStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (fn?: () => Promise<TelegramStatus>) => {
    setBusy(true);
    setError(null);
    try { setS(await (fn ? fn() : api<TelegramStatus>("/api/telegram"))); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
  useEffect(() => { load(); }, [load]);

  // While setup is unfinished, check quietly every few seconds so each step ticks off by itself.
  const waiting = !!s && s.configured && !s.error && !(s.connected && s.watched) ;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") api<TelegramStatus>("/api/telegram").then(setS).catch(() => {}); }, 4000);
    return () => clearInterval(t);
  }, [waiting]);

  const post = (json: unknown) => load(() => api<TelegramStatus>("/api/telegram", { json }));
  const watched = s?.chats.find((c) => c.id === s.watched);
  const live = !!s && s.connected && !!s.watched;

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="telegram" className="panel-title mr-auto scroll-mt-6">Telegram bot</h2>
        {s && <span className={cx("rounded-full px-3 py-1 text-[13px] font-bold", live ? "bg-up/15 text-up" : "bg-raised text-mute")}>{live ? `Saving new messages from ${watched?.name ?? "the chosen chat"}` : "Not connected"}</span>}
        <button onClick={() => load()} aria-label="Check again" title="Check again" className="grid size-9 cursor-pointer place-items-center rounded-full bg-raised text-mute hover:text-paper">{busy ? <Spinner /> : <RefreshCw className="size-4" strokeWidth={2.5} />}</button>
      </div>
      <p className="mt-1.5 max-w-[62ch] text-sm leading-relaxed text-mute">
        Optional. A bot you add to your own Telegram account passes new messages from one chat to this site as they arrive, so you do not have to export again. It needs Telegram Premium, only sees messages sent after you connect it, and never writes in your chats. Older history still comes from an export.
      </p>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {s?.error && <Notice tone="error" className="mt-4">{s.error}</Notice>}

      {!s ? null : !s.configured ? (
        <Notice className="mt-4">
          No bot is set up on this server yet. Create one in Telegram by messaging <span className="text-paper">@BotFather</span> and sending <code className="text-paper">/newbot</code>, then in BotFather open the bot&rsquo;s settings and switch on <span className="text-paper">Business Mode</span>. Save the token BotFather gives you on the server as <code className="text-paper">TELEGRAM_BOT_TOKEN</code> and come back here.
        </Notice>
      ) : !s.bot ? null : (
        <ol className="mt-3 divide-y divide-line">
          <Step n={1} done={s.webhook && s.bot.businessMode} title={`Switch on @${s.bot.username}`}>
            {!s.bot.businessMode && <p>Business Mode is off for this bot. In Telegram, message @BotFather, send <code className="text-paper">/mybots</code>, choose the bot, then Bot Settings and Business Mode, and turn it on.</p>}
            {!s.webhook && <Button variant="primary" size="sm" busy={busy} onClick={() => post({ action: "setup" })}>Switch on</Button>}
          </Step>
          <Step n={2} done={!!s.linkedAs} title={s.linkedAs ? `Linked to ${s.linkedAs}` : "Tell the bot who you are"}>
            {!s.linkedAs && s.webhook && s.linkUrl && (
              <>
                <p>Open the bot in Telegram and press Start. That ties your Telegram account to this website account.</p>
                <a href={s.linkUrl} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center rounded-full bg-paper px-3.5 text-[13px] font-bold text-ink hover:bg-white">Open the bot in Telegram</a>
              </>
            )}
          </Step>
          <Step n={3} done={s.connected} title={s.connected ? "Added to your Telegram account" : "Add the bot to your Telegram account"}>
            {!!s.linkedAs && !s.connected && (
              <p>In Telegram: Settings, then Telegram Business, then Chatbots. Enter <span className="text-paper">@{s.bot.username}</span>. Under the chats it may access, choose <span className="text-paper">Selected chats</span> and pick only {partnerName || "your partner"}, so Telegram never sends the bot anything else.</p>
            )}
          </Step>
          <Step n={4} done={live} title={live ? `Saving messages from ${watched?.name ?? "the chosen chat"}` : "Choose the chat to save"}>
            {s.connected && (
              <>
                {s.chats.length === 0 ? (
                  <p>No chat has shown up yet. A chat appears here after the first new message in it, from either of you. Send one and it will appear here within a few seconds.</p>
                ) : (
                  <>
                    {!live && <p>These are the chats the bot has seen a new message in. For the others only the name is kept, never the text.{!hasRealConversation && " Choosing one starts a new conversation from it and replaces the demo."}</p>}
                    <ul className="space-y-1.5">
                      {s.chats.map((c) => (
                        <li key={c.id}>
                          <label className={cx("flex cursor-pointer items-center gap-3 rounded-2xl px-4 py-3", s.watched === c.id ? "bg-raised" : "bg-ink hover:bg-raised")}>
                            <input type="radio" name="tg-chat" className="size-4 accent-[var(--color-paper)]" checked={s.watched === c.id} disabled={busy} onChange={() => post({ action: "watch", chatId: c.id, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })} />
                            <span className="min-w-0 flex-1 truncate font-bold text-paper">{c.name}</span>
                            <span className="tnum text-[13px]">{c.seen} new {c.seen === 1 ? "message" : "messages"} seen</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                    {s.watched && (
                      <p>
                        <span className="tnum text-paper">{s.saved}</span> {s.saved === 1 ? "message" : "messages"} saved so far{s.lastMessageAt ? `, the latest on ${new Date(s.lastMessageAt * 1000).toLocaleString("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}` : ""}. New messages are read automatically once a day, early in the morning, and the scores update after that. To read sooner, use the <Link href="/import" className="text-paper underline underline-offset-4">Import page</Link>.
                      </p>
                    )}
                  </>
                )}
              </>
            )}
          </Step>
        </ol>
      )}

      {s?.linkedAs && (
        <div className="mt-2 flex flex-wrap gap-2 border-t border-line pt-4">
          {s.watched && <Button size="sm" disabled={busy} onClick={() => post({ action: "watch", chatId: null, tz: "UTC" })}>Stop saving messages</Button>}
          <Button size="sm" variant="danger" disabled={busy} onClick={() => post({ action: "unlink" })}>Unlink Telegram</Button>
          <p className="basis-full text-[13px] leading-snug text-faint">Unlinking forgets the link and the chat list here; messages already saved stay. To stop Telegram sending anything at all, also remove the bot under Telegram Business, Chatbots.</p>
        </div>
      )}
    </Card>
  );
}
