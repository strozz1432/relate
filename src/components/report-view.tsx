"use client";

import type { Report } from "@/lib/reports/generate";
import { BEHAVIOUR_LABEL, BEHAVIOURS, METRIC_INFO, METRICS, type Person } from "@/lib/types";
import { EventRow, useEvidence } from "./evidence";
import { Cite } from "./rich-text";
import { Notice } from "./ui";

type Pt = { text: string; messageIds: number[] };

function Points({ title, items }: { title: string; items: (Pt | string)[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h2 className="panel-title">{title}</h2>
      <ul className="mt-3 space-y-2.5">
        {items.map((it, i) => (
          <li key={i} className="flex gap-3 text-[15px] leading-relaxed text-paper/90">
            <span className="mt-[11px] size-1 shrink-0 rounded-full bg-faint" aria-hidden />
            <span>{typeof it === "string" ? it : <>{it.text} <Cite ids={it.messageIds} /></>}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ReportView({ report }: { report: Report }) {
  const { names } = useEvidence();
  const { facts: f, narrative: n } = report;
  const delta = (v: number) => <span className={Math.abs(v) < 0.05 ? "text-faint" : v > 0 ? "text-up" : "text-down"}>{v >= 0 ? "+" : ""}{v.toFixed(1)}</span>;
  const rows: { label: string; cur: Record<Person, number | null>; prev: Record<Person, number | null> }[] = [
    { label: "Messages sent", cur: f.stats.messages, prev: f.previousStats.messages },
    { label: "Average message length", cur: f.stats.avgLength, prev: f.previousStats.avgLength },
    { label: "Conversations started", cur: f.stats.initiations, prev: f.previousStats.initiations },
    { label: "Median reply time, minutes", cur: f.stats.replyMinutes, prev: f.previousStats.replyMinutes },
    ...BEHAVIOURS.map((b) => ({ label: BEHAVIOUR_LABEL[b], cur: f.behaviours[b], prev: f.previousBehaviours[b] })).filter((r) => r.cur.self || r.cur.partner || r.prev.self || r.prev.partner),
  ];
  const cell = (cur: number | null, prev: number | null) => (
    <>
      {cur ?? "n/a"} <span className="text-faint">({prev ?? "n/a"})</span>
    </>
  );

  return (
    <article className="max-w-[760px] space-y-10">
      {n ? (
        <section>
          <p className="font-serif text-[26px] leading-[1.25] tracking-[-0.015em]">{n.headline}</p>
          <p className="mt-4 text-[16px] leading-relaxed text-paper/90">{n.trend}</p>
        </section>
      ) : (
        <Notice>{report.narrativeNote ?? "The written summary could not be produced for this period. The numbers below are complete."}</Notice>
      )}

      <section>
        <h2 className="panel-title">Scores</h2>
        {!f.end || !f.start || !f.change ? <p className="mt-2 text-[15px] text-mute">No analysed days in this period.</p> : (
          <div className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-card bg-line sm:grid-cols-4">
            {(["overall", ...METRICS] as const).map((k) => (
              <div key={k} className={`bg-panel p-4 ${k === "overall" ? "col-span-2 sm:col-span-1" : ""}`}>
                <p className="text-[13px] text-mute">{k === "overall" ? "Overall" : METRIC_INFO[k].label}</p>
                <p className="tnum mt-1 font-serif text-[28px] leading-none">{Math.round(f.end![k])}</p>
                <p className="tnum mt-1.5 text-[13px]">{delta(f.change![k])} <span className="text-faint">from {Math.round(f.start![k])}</span></p>
              </div>
            ))}
          </div>
        )}
      </section>

      {n && <Points title="What went well" items={n.positives} />}
      {n && <Points title="What went badly" items={n.negatives} />}

      {f.events.length > 0 && (
        <section>
          <h2 className="panel-title">Significant events</h2>
          <div className="-mx-2 mt-2">{f.events.map((e) => <EventRow key={e.id} event={e} />)}</div>
        </section>
      )}

      <section>
        <h2 className="panel-title">How each of you acted</h2>
        {n && (n.behaviourSelf.length > 0 || n.behaviourPartner.length > 0) && (
          <div className="mt-3 grid gap-6 sm:grid-cols-2">
            {([["self", n.behaviourSelf], ["partner", n.behaviourPartner]] as const).map(([p, items]) => (
              <div key={p}>
                <h3 className={`text-sm ${p === "self" ? "text-you" : "text-them"}`}>{names[p]}</h3>
                <ul className="mt-2 space-y-2 text-[15px] leading-relaxed text-paper/90">{items.length ? items.map((t, i) => <li key={i}>{t}</li>) : <li className="text-mute">Nothing stood out.</li>}</ul>
              </div>
            ))}
          </div>
        )}
        <div className="scroll-quiet mt-4 overflow-x-auto">
          <table className="tnum w-full min-w-[420px] text-sm">
            <caption className="pb-2 text-left text-[13px] text-faint">Counted from the messages. The previous period of the same length is in brackets.</caption>
            <thead><tr className="border-b border-line text-left"><th className="py-2 font-normal text-faint"></th><th className="py-2 font-normal text-you">{names.self}</th><th className="py-2 font-normal text-them">{names.partner}</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => <tr key={r.label}><td className="py-2 pr-4 text-mute">{r.label}</td><td className="py-2 pr-4">{cell(r.cur.self, r.prev.self)}</td><td className="py-2">{cell(r.cur.partner, r.prev.partner)}</td></tr>)}
            </tbody>
          </table>
        </div>
      </section>

      {n && <Points title="Recurring problems" items={n.recurringProblems} />}
      {n && <Points title="Notable improvements" items={n.improvements} />}
      {n && <Points title="Worth talking about" items={n.worthDiscussing} />}

      {(f.factors.up.length > 0 || f.factors.down.length > 0) && (
        <section>
          <h2 className="panel-title">Why the scores moved</h2>
          <ul className="mt-3 divide-y divide-line">
            {[...f.factors.up, ...f.factors.down].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).map((x, i) => (
              <li key={i} className="flex gap-3 py-2.5 text-sm">
                <span className="tnum w-12 shrink-0 text-right">{delta(x.delta)}</span>
                <span className="leading-snug text-paper/90">{x.label}<span className="block text-[13px] text-faint">{METRIC_INFO[x.metric].label}{x.days > 1 ? `, over ${x.days} days` : ""}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="border-t border-line pt-5 text-[13px] leading-relaxed text-faint">
        {n ? `Written by ${report.model} from this period's analysed messages. ` : ""}Scores come from the documented scoring algorithm. This is a reading of a chat history, not a judgement of either person, and it only knows what was written.
      </p>
    </article>
  );
}
