"use client";

import { ArrowUp, Square } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useEvidence } from "./evidence";
import { RichText } from "./rich-text";
import { api, Button, cx, Notice, Spinner } from "./ui";

type Turn = { role: "user" | "assistant"; text: string; validIds?: number[] | null; streaming?: boolean; activity?: string | null };

export function Analyst({ hasScores }: { hasScores: boolean }) {
  const { names } = useEvidence();
  const [turns, setTurns] = useState<Turn[] | null>(null);
  const [status, setStatus] = useState<{ aiConfigured: boolean; consent: boolean; company?: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ messages: Turn[]; aiConfigured: boolean; consent: boolean; company: string }>("/api/analyst").then(
      (d) => { setTurns(d.messages); setStatus(d); },
      (e) => setError(e.message),
    );
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [turns]);

  const suggestions = [
    "Who has been putting more effort into this relationship?",
    "Has the relationship improved over the last three months?",
    "When did the biggest deterioration happen, and why?",
    "Who tends to apologise first?",
    "Are we becoming emotionally distant?",
    "What are our most common arguments?",
    `What changed after our last big fight?`,
    "What are the biggest positive and negative patterns?",
  ];

  async function ask(question: string) {
    question = question.trim();
    if (!question || busy) return;
    setDraft("");
    setError(null);
    setBusy(true);
    setTurns((t) => [...(t ?? []), { role: "user", text: question }, { role: "assistant", text: "", streaming: true, activity: "Thinking" }]);
    const patch = (fn: (t: Turn) => Turn) => setTurns((t) => (t ? [...t.slice(0, -1), fn(t[t.length - 1])] : t));
    const ctrl = (abort.current = new AbortController());
    try {
      const res = await fetch("/api/analyst", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question }), signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? "The analyst could not be reached.");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const frames = buf.split("\n\n");
        buf = frames.pop()!;
        for (const frame of frames) {
          if (!frame.startsWith("data: ")) continue;
          const e = JSON.parse(frame.slice(6));
          if (e.type === "text") patch((t) => ({ ...t, text: t.text + e.delta, activity: null }));
          else if (e.type === "tool") patch((t) => ({ ...t, activity: e.label }));
          else if (e.type === "done") patch((t) => ({ ...t, text: e.text || t.text, validIds: e.validIds, streaming: false, activity: null }));
          else if (e.type === "error") throw new Error(e.message);
        }
      }
      patch((t) => ({ ...t, streaming: false, activity: null }));
    } catch (e) {
      const stopped = (e as Error).name === "AbortError";
      setTurns((t) => (t && !t[t.length - 1].text ? t.slice(0, -1) : t && [...t.slice(0, -1), { ...t[t.length - 1], streaming: false, activity: null }]));
      if (!stopped) setError((e as Error).message);
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }

  const blocked = status && (!status.aiConfigured || !status.consent);
  const empty = turns?.length === 0;

  return (
    <div className="flex min-h-[calc(100dvh-13rem)] max-w-[760px] flex-col lg:min-h-[calc(100dvh-11rem)]">
      <div className="flex-1">
        {!turns && !error && <div className="flex justify-center py-16 text-faint"><Spinner /></div>}
        {!hasScores && <Notice className="mb-5">The conversation has not been analysed yet, so the analyst can read messages but has no scores or events to draw on. <Link href="/import" className="text-paper underline underline-offset-4">Run the analysis</Link> for fuller answers.</Notice>}
        {empty && (
          <div className="anim-rise">
            <p className="max-w-[58ch] text-[15px] leading-relaxed text-mute">
              Ask about the history between <span className="text-you">{names.self}</span> and <span className="text-them">{names.partner}</span>. Answers are built from the imported messages and link to the ones they rely on, so you can check each claim. The analyst describes what both of you did and will say when the messages don't settle a question.
            </p>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {suggestions.map((q) => (
                <li key={q}><button disabled={!!blocked || busy} onClick={() => ask(q)} className="h-full w-full cursor-pointer rounded-3xl bg-panel px-5 py-4 text-left text-[15px] font-semibold leading-snug text-mute transition-colors hover:bg-raised hover:text-paper disabled:cursor-not-allowed disabled:opacity-50">{q}</button></li>
              ))}
            </ul>
          </div>
        )}
        <div className="space-y-7">
          {turns?.map((t, i) => t.role === "user" ? (
            <div key={i} className="flex justify-end"><p className="max-w-[85%] rounded-[22px] rounded-br-lg bg-raised px-4.5 py-3 text-[15px] leading-relaxed">{t.text}</p></div>
          ) : (
            <div key={i}>
              {t.text && <RichText text={t.text} validIds={t.streaming ? [] : t.validIds} />}
              {t.streaming && <p className="mt-2 flex items-center gap-2 text-[13px] text-faint" role="status"><Spinner className="size-3" /> {t.activity ?? "Writing"}</p>}
            </div>
          ))}
        </div>
        <div ref={end} className="h-6" />
      </div>

      <div className="sticky bottom-[4.5rem] bg-gradient-to-t from-ink from-70% pb-4 pt-6 lg:bottom-0">
        {error && <Notice tone="error" className="mb-3">{error}</Notice>}
        {status && !status.aiConfigured && <Notice tone="warn" className="mb-3">The analyst needs AI access. The owner of this bubble can add a key in <Link href="/settings#claude" className="underline underline-offset-4">Settings</Link>.</Notice>}
        {status?.aiConfigured && !status.consent && <Notice tone="warn" className="mb-3">Questions are answered by sending the relevant messages to {status.company ?? "the AI service"}. <Link href="/settings#privacy" className="text-paper underline underline-offset-4">Allow that in Settings</Link> to use the analyst.</Notice>}
        <form onSubmit={(e) => { e.preventDefault(); ask(draft); }} className={cx("flex items-end gap-2 rounded-[28px] border-2 bg-panel p-2 pl-5 transition-colors focus-within:border-violet", blocked ? "border-transparent opacity-60" : "border-transparent")}>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(draft); } }}
            rows={1}
            maxLength={2000}
            disabled={!!blocked}
            aria-label="Your question"
            placeholder="Ask about your conversation history"
            className="max-h-40 min-h-[36px] flex-1 resize-none bg-transparent py-2 text-[15px] leading-snug placeholder:text-faint focus:outline-none [field-sizing:content]"
          />
          {busy ? (
            <button type="button" onClick={() => abort.current?.abort()} aria-label="Stop" className="flex size-10 cursor-pointer items-center justify-center rounded-full bg-raised text-paper hover:bg-line-strong"><Square className="size-3.5" fill="currentColor" /></button>
          ) : (
            <button type="submit" disabled={!draft.trim() || !!blocked} aria-label="Ask" className="flex size-10 cursor-pointer items-center justify-center rounded-full bg-paper text-ink transition-colors hover:bg-white disabled:cursor-not-allowed disabled:bg-raised disabled:text-faint"><ArrowUp className="size-4" strokeWidth={2.25} /></button>
          )}
        </form>
        {turns && turns.length > 0 && !busy && (
          <Button variant="ghost" size="sm" className="mt-2" onClick={async () => { await api("/api/analyst", { method: "DELETE", json: {} }); setTurns([]); }}>Clear this thread</Button>
        )}
      </div>
    </div>
  );
}
