"use client";

import { MessageSquare, X } from "lucide-react";
import { useEffect, useState } from "react";
import { formatDay } from "@/lib/dates";
import type { FactorSummary } from "@/lib/insights";
import { METRIC_INFO, type Factor, type RelationshipEvent, type ScoreRow } from "@/lib/types";
import { EventRow, useEvidence } from "../evidence";
import { api, Button, Notice, Spinner } from "../ui";
import type { Selection } from "./chart";

type Where = { day: string; messageIds: number[] };
type Explain = {
  from: string; to: string; before: ScoreRow | null; after: ScoreRow | null;
  factors: (Factor & Where)[] | null; top: { up: (FactorSummary & Where)[]; down: (FactorSummary & Where)[] } | null;
  summaries: { day: string; mood: string; summary: string }[]; events: RelationshipEvent[];
};

const KIND_NOTE: Record<Factor["kind"], string> = {
  evidence: "From that day's messages",
  event: "Significant event",
  open_conflict: "Unresolved conflict",
  silence: "Silence",
  quiet: "Quiet credit",
};

/** "Why did this move": the recorded reasons behind a point on the graph. */
export function ExplainPanel({ selection, onClose }: { selection: Selection; onClose: () => void }) {
  const { showDay } = useEvidence();
  const [data, setData] = useState<Explain | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<Explain>(`/api/explain?from=${selection.from}&to=${selection.to}`).then((d) => live && setData(d), (e) => live && setError(e.message));
    return () => { live = false; };
  }, [selection.from, selection.to]);

  const single = selection.from === selection.to;
  const change = data?.before && data.after ? data.after.overall - data.before.overall : null;
  const list: ((Factor | FactorSummary) & Where)[] = data ? data.factors ?? [...data.top!.up, ...data.top!.down].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)) : [];

  return (
    <div className="anim-rise border-t border-line px-5 py-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="panel-title">Why it moved: {selection.label}</h3>
          {data && change != null && (
            <p className="tnum mt-1 text-sm text-mute">
              Overall {data.before!.overall.toFixed(1)} to {data.after!.overall.toFixed(1)}{" "}
              <span className={change >= 0 ? "text-up" : "text-down"}>({change >= 0 ? "+" : ""}{change.toFixed(1)})</span>
            </p>
          )}
        </div>
        <button onClick={onClose} aria-label="Close explanation" className="rounded-md p-1.5 text-faint hover:bg-raised hover:text-paper"><X className="size-4" /></button>
      </div>

      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {!data && !error && <div className="flex justify-center py-8 text-faint"><Spinner /></div>}
      {data && (
        <div className="mt-5 grid gap-8 lg:grid-cols-[1.2fr_1fr]">
          <div>
            {list.length === 0 ? (
              <p className="text-sm leading-relaxed text-mute">Nothing was recorded that moved the scores here. {single ? "The day's messages carried no clear signal either way." : ""}</p>
            ) : (
              <ul className="divide-y divide-line">
                {list.map((f, i) => (
                  <li key={i}>
                  <button onClick={() => showDay(f.day, f.messageIds)} title={f.messageIds.length ? "Show the exact message" : "Show that day's messages"} className="-mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-start gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-raised">
                    <span className={`tnum w-12 shrink-0 text-right text-sm ${f.delta >= 0 ? "text-up" : "text-down"}`}>{f.delta > 0 ? "+" : ""}{f.delta.toFixed(1)}</span>
                    <span className="min-w-0 text-sm leading-snug">
                      <span className="text-paper/90">{f.label}</span>
                      <span className="mt-0.5 block text-[13px] text-faint">
                        {METRIC_INFO[f.metric].label} · {KIND_NOTE[f.kind]}{"days" in f && f.days > 1 ? ` · over ${f.days} days` : ""}
                      </span>
                    </span>
                    <MessageSquare className="ml-auto mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
                  </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-[13px] leading-snug text-faint">Tap a line to open the messages at the one behind it. Points are on each metric's own 0 to 100 scale. The overall score is their weighted average, so it moves less.</p>
          </div>
          <div className="space-y-5">
            {data.summaries.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm text-mute">{single ? "What happened" : "Days that stood out"}</h4>
                <ul className="space-y-2">
                  {data.summaries.map((s) => (
                    <li key={s.day} className="text-sm leading-relaxed text-paper/90">
                      {!single && <button onClick={() => showDay(s.day)} className="tnum mr-2 text-faint underline decoration-line-strong underline-offset-4 hover:text-paper">{formatDay(s.day)}</button>}
                      {s.summary}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {data.events.length > 0 && (
              <div>
                <h4 className="mb-1 text-sm text-mute">Events</h4>
                <div className="-mx-2">{data.events.map((e) => <EventRow key={e.id} event={e} showDate={!single} />)}</div>
              </div>
            )}
            {single && <Button size="sm" onClick={() => showDay(selection.from)}>Read that day's messages</Button>}
          </div>
        </div>
      )}
    </div>
  );
}
