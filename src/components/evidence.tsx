"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatDay } from "@/lib/dates";
import { eventEffects } from "@/lib/scoring/algorithm";
import type { Message } from "@/lib/store";
import { CATEGORY_INFO, EVENT_CATEGORIES, EVIDENCE_INFO, EVIDENCE_TYPES, METRIC_INFO, type EventCategory, type EvidenceType, type Metric, type Person, type RelationshipEvent } from "@/lib/types";
import { api, Button, cx, Drawer, Field, Input, Notice, Select, Spinner, Textarea } from "./ui";

type Names = Record<Person, string>;
type View =
  | { kind: "messages"; ids: number[]; title: string }
  | { kind: "day"; day: string; ids?: number[] }
  | { kind: "event"; event: RelationshipEvent }
  | { kind: "new"; day?: string };

type Ctx = { names: Names; lastDay: string; showMessages: (ids: number[], title?: string) => void; showDay: (day: string, ids?: number[]) => void; showEvent: (e: RelationshipEvent) => void; addEvent: (day?: string) => void };
const EvidenceContext = createContext<Ctx | null>(null);
export const useEvidence = () => useContext(EvidenceContext)!;

export function EvidenceProvider({ names, lastDay, children }: { names: Names; lastDay: string; children: ReactNode }) {
  const [view, setView] = useState<View | null>(null);
  const close = useCallback(() => setView(null), []);
  const ctx = useMemo<Ctx>(
    () => ({
      names, lastDay,
      showMessages: (ids, title = "Messages") => setView({ kind: "messages", ids, title }),
      showDay: (day, ids) => setView({ kind: "day", day, ids }),
      showEvent: (event) => setView({ kind: "event", event }),
      addEvent: (day) => setView({ kind: "new", day }),
    }),
    [names, lastDay],
  );
  return (
    <EvidenceContext.Provider value={ctx}>
      {children}
      <Drawer
        open={!!view}
        onClose={close}
        wide
        title={!view ? "" : view.kind === "messages" ? view.title : view.kind === "day" ? formatDay(view.day) : view.kind === "new" ? "Add an event" : CATEGORY_INFO[view.event.category].label}
      >
        {view?.kind === "messages" && <Thread key={view.ids.join(",")} query={`ids=${view.ids.join(",")}`} names={names} />}
        {view?.kind === "day" && view.ids && view.ids.length === 0 && <Notice className="mb-4">The exact message was not recorded for this reading, so here is the whole day. Readings made from now on point to the message.</Notice>}
        {view?.kind === "day" && <Reread key={`again-${view.day}`} day={view.day} />}
        {view?.kind === "day" && <Thread key={`${view.day}-${view.ids?.join(",")}`} query={`day=${view.day}${view.ids?.length ? `&hi=${view.ids.join(",")}` : ""}`} names={names} />}
        {view?.kind === "event" && <EventPanel key={view.event.id} event={view.event} names={names} onDone={close} />}
        {view?.kind === "new" && <EventForm day={view.day ?? lastDay} names={names} onDone={close} />}
      </Drawer>
    </EvidenceContext.Provider>
  );
}

/* ---------- messages ---------- */

/** Ask the AI to read one day again, for when its reading of that day is wrong. */
function Reread({ day }: { day: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "started" | string>("idle");
  const go = async () => {
    setState("busy");
    try {
      await api("/api/analysis", { json: { days: [day] } });
      setState("started");
      setTimeout(() => router.refresh(), 45000);
    } catch (e) {
      setState((e as Error).message);
    }
  };
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-ink px-4 py-3">
      <p className="min-w-0 flex-1 text-[13px] leading-snug text-mute">
        {state === "started" ? "Reading this day again. The scores update in about a minute; reload the page then." : state !== "idle" && state !== "busy" ? <span className="text-down">{state}</span> : "Reading of this day wrong? Have the AI read it again."}
      </p>
      {state !== "started" && <Button size="sm" busy={state === "busy"} onClick={go}>Read this day again</Button>}
    </div>
  );
}

export function Thread({ query, names }: { query: string; names: Names }) {
  const [state, setState] = useState<{ messages: Message[]; highlighted: number[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<{ messages: Message[]; highlighted: number[] }>(`/api/messages?${query}`).then((d) => live && setState(d), (e) => live && setError(e.message));
    return () => { live = false; };
  }, [query]);

  // Bring the first marked message into view once the thread is on screen.
  const first = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state?.highlighted.length) first.current?.scrollIntoView({ block: "center" });
  }, [state]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!state) return <div className="flex justify-center py-10 text-faint"><Spinner /></div>;
  if (state.messages.length === 0) return <p className="text-sm text-mute">No messages to show.</p>;
  const hi = new Set(state.highlighted);
  return (
    <div className="space-y-1.5">
      {state.messages.map((m, i) => {
        const before = state.messages[i - 1];
        const newDay = m.day !== before?.day;
        const gap = !newDay && m.id - before.id > 1;
        const self = m.sender === "self";
        return (
          <div key={m.id} ref={m.id === state.highlighted[0] ? first : undefined}>
            {newDay && <p className="pb-1.5 pt-4 text-center text-xs text-faint first:pt-0">{formatDay(m.day)}</p>}
            {gap && <p className="py-2 text-center text-xs text-faint" aria-label="Messages omitted">· · ·</p>}
            <div className={cx("flex", self ? "justify-end" : "justify-start")}>
              <div
                className={cx(
                  "max-w-[82%] rounded-[20px] px-4 py-2.5 text-[15px] leading-snug",
                  self ? "rounded-br-lg bg-you/[0.14]" : "rounded-bl-lg bg-them/[0.14]",
                  hi.has(m.id) && (self ? "bg-you/25 ring-2 ring-you" : "bg-them/25 ring-2 ring-them"),
                  hi.size > 0 && !hi.has(m.id) && "opacity-55",
                )}
              >
                <p className={cx("mb-0.5 text-xs", self ? "text-you" : "text-them")}>
                  {names[m.sender]} <span className="tnum text-faint">{m.clock}</span>
                  {m.edited && <span className="text-faint"> · edited</span>}
                  {m.removed && <span className="text-faint"> · later deleted</span>}
                </p>
                <p className="whitespace-pre-wrap break-words">{m.kind === "voice" && !m.text ? <span className="text-faint">Voice message, no transcript</span> : m.text}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- events ---------- */

export function SeverityDots({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-[3px]" role="img" aria-label={`Severity ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => <span key={n} className={cx("size-1.5 rounded-full", n <= value ? "bg-paper" : "bg-line-strong")} />)}
    </span>
  );
}

export const toneColor = (c: EventCategory) => (CATEGORY_INFO[c].tone === "positive" ? "var(--color-up)" : CATEGORY_INFO[c].tone === "negative" ? "var(--color-down)" : "var(--color-mute)");

function EventPanel({ event, names, onDone }: { event: RelationshipEvent; names: Names; onDone: () => void }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const effects = Object.entries(eventEffects(event)) as [Metric, number][];

  async function mutate(method: "PATCH" | "DELETE", json?: unknown) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/events/${event.id}`, { method, json: json ?? {} });
      router.refresh();
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (editing) return <EventForm event={event} day={event.day} names={names} onDone={onDone} onCancel={() => setEditing(false)} />;

  return (
    <div className="space-y-6">
      <div>
        <h3 className="font-serif text-[22px] leading-snug tracking-[-0.01em]">{event.title}</h3>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-mute">
          <span>{formatDay(event.day)}</span>
          <SeverityDots value={event.severity} />
          {event.people.length > 0 && <span>{event.people.map((p) => names[p]).join(" and ")}</span>}
        </p>
      </div>

      {event.status === "dismissed" && <Notice>You dismissed this event. It no longer affects the scores.</Notice>}
      {event.needsReview && event.status === "active" && (
        <Notice tone="warn">
          Please check this one. It is a sensitive reading that rests on {EVIDENCE_INFO[event.evidenceType].toLowerCase()}, and the AI may be wrong. Read the messages below, then keep, correct or dismiss it.
        </Notice>
      )}

      {event.explanation && <p className="text-[15px] leading-relaxed text-paper/90">{event.explanation}</p>}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-line py-4 text-sm">
        <div><dt className="text-faint">Basis</dt><dd className="mt-0.5">{EVIDENCE_INFO[event.evidenceType]}</dd></div>
        <div><dt className="text-faint">Confidence</dt><dd className="tnum mt-0.5">{event.source === "user" ? "Yours" : `${Math.round(event.confidence * 100)}%`}{event.userEdited && event.source === "ai" ? ", corrected by you" : ""}</dd></div>
        <div className="col-span-2">
          <dt className="text-faint">Effect on scores</dt>
          <dd className="mt-1.5 flex flex-wrap gap-1.5">
            {event.status === "dismissed" ? <span className="text-mute">None while dismissed</span> : effects.length === 0 ? <span className="text-mute">None. Recorded for context only.</span> : effects.map(([m, v]) => (
              <span key={m} className="tnum rounded-full bg-ink px-3 py-1 text-[13px] font-semibold">
                {METRIC_INFO[m].label} <span className={v >= 0 ? "text-up" : "text-down"}>{v > 0 ? "+" : ""}{v}</span>
              </span>
            ))}
          </dd>
          {event.status === "active" && effects.length > 0 && <p className="mt-2 text-[13px] leading-snug text-faint">Points before headroom scaling. Lower confidence and weaker evidence shrink the effect.</p>}
        </div>
      </dl>

      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setEditing(true)} disabled={busy}>Correct it</Button>
        {event.status === "active" ? <Button onClick={() => mutate("PATCH", { status: "dismissed" })} busy={busy}>Dismiss as wrong</Button> : <Button onClick={() => mutate("PATCH", { status: "active" })} busy={busy}>Restore</Button>}
        {event.source === "user" && <Button variant="danger" onClick={() => mutate("DELETE")} disabled={busy}>Delete</Button>}
      </div>

      {event.messageIds.length > 0 && (
        <div>
          <h4 className="mb-3 text-sm text-mute">The messages behind this</h4>
          <Thread query={`ids=${event.messageIds.join(",")}`} names={names} />
        </div>
      )}
    </div>
  );
}

function EventForm({ event, day, names, onDone, onCancel }: { event?: RelationshipEvent; day: string; names: Names; onDone: () => void; onCancel?: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    day: event?.day ?? day,
    category: (event?.category ?? "milestone") as EventCategory,
    severity: event?.severity ?? 3,
    title: event?.title ?? "",
    explanation: event?.explanation ?? "",
    evidenceType: (event?.evidenceType ?? "user") as EvidenceType,
    people: event?.people ?? (["self", "partner"] as Person[]),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (event) await api(`/api/events/${event.id}`, { method: "PATCH", json: f });
      else await api("/api/events", { json: { day: f.day, category: f.category, severity: f.severity, title: f.title, explanation: f.explanation, people: f.people } });
      router.refresh();
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      {!event && <p className="text-sm leading-relaxed text-mute">Add something the chat does not show, or that the analysis missed. It affects the scores the same way a detected event of that kind and severity would.</p>}
      <Field label="What happened">
        <Input required maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Moved in together" autoFocus={!event} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><Input type="date" required value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></Field>
        <Field label="Severity">
          <Select value={f.severity} onChange={(e) => setF({ ...f, severity: Number(e.target.value) })}>
            {[["1", "1, small"], ["2", "2"], ["3", "3, significant"], ["4", "4"], ["5", "5, major"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Kind of event">
        <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as EventCategory })}>
          {EVENT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_INFO[c].label}</option>)}
        </Select>
      </Field>
      {event?.source === "ai" && (
        <Field label="What it rests on" hint="Jokes have no effect on scores; hypotheticals almost none; allegations and interpretations count half.">
          <Select value={f.evidenceType} onChange={(e) => setF({ ...f, evidenceType: e.target.value as EvidenceType })}>
            {EVIDENCE_TYPES.filter((t) => t !== "user").map((t) => <option key={t} value={t}>{EVIDENCE_INFO[t]}</option>)}
          </Select>
        </Field>
      )}
      <fieldset>
        <legend className="mb-1.5 text-sm text-mute">Who it involves</legend>
        <div className="flex gap-2">
          {(["self", "partner"] as Person[]).map((p) => {
            const on = f.people.includes(p);
            return (
              <button key={p} type="button" aria-pressed={on} onClick={() => setF({ ...f, people: on ? f.people.filter((x) => x !== p) : [...f.people, p] })}
                className={cx("rounded-full border px-3.5 py-1.5 text-sm transition-colors", on ? "border-paper text-paper" : "border-line text-faint hover:text-mute")}>
                {names[p]}
              </button>
            );
          })}
        </div>
      </fieldset>
      <Field label="Notes"><Textarea rows={4} maxLength={2000} value={f.explanation} onChange={(e) => setF({ ...f, explanation: e.target.value })} /></Field>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex gap-2 pt-1">
        <Button type="submit" variant="primary" busy={busy}>{event ? "Save correction" : "Add event"}</Button>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}

/** A row for lists of events: timeline, dashboard, reports. */
export function EventRow({ event, showDate = true }: { event: RelationshipEvent; showDate?: boolean }) {
  const { showEvent } = useEvidence();
  return (
    <button onClick={() => showEvent(event)} className={cx("group flex w-full items-start gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-raised", event.status === "dismissed" && "opacity-50")}>
      <span className="mt-[7px] size-2 shrink-0 rounded-full" style={{ background: toneColor(event.category) }} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className={cx("text-[15px] text-paper", event.status === "dismissed" && "line-through")}>{event.title}</span>
          {event.needsReview && event.status === "active" && <span className="rounded-full bg-you/15 px-2 py-0.5 text-xs font-bold text-you">Check this</span>}
          {event.source === "user" && <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-bold text-mute">Added by you</span>}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[13px] text-faint">
          <span>{CATEGORY_INFO[event.category].label}</span>
          {showDate && <span className="tnum">{formatDay(event.day)}</span>}
          <SeverityDots value={event.severity} />
        </span>
      </span>
    </button>
  );
}
