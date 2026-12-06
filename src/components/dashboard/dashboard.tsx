"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatDay, formatDayShort } from "@/lib/dates";
import { CATEGORY_INFO, METRIC_INFO, METRICS, type Metric, type Person, type RelationshipEvent, type ScoreRow } from "@/lib/types";
import { useEvidence } from "../evidence";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { cx, Panel } from "../ui";
import { OverHeart, PetCard } from "../heart-pet";
import type { ClothId, PetState } from "@/lib/pet";
import { RelationshipChart, type Selection, type Series } from "./chart";
import { ExplainPanel } from "./explain";

export type DashboardData = {
  rows: ScoreRow[];
  events: RelationshipEvent[];
  duration: string | null;
  status: string;
  mood: string;
  monthChange: number | null;
  monthAvgChange: number | null;
  metricNotes: Record<Metric, string | null>;
  duet: { label: string; self: number; partner: number; unit?: string }[];
  duetDays: number;
  pendingDays: number;
  pet: PetState | null;
  petLook: { name: string; wearing: ClothId[] };
  canEdit: boolean;
  isDemo: boolean;
};

export function Dashboard({ data }: { data: DashboardData }) {
  const { names, showEvent } = useEvidence();
  const [series, setSeries] = useState<Series>("overall");
  const [selection, setSelection] = useState<Selection | null>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);

  // While the graph is open large: Esc shrinks it (unless a drawer is on top), and the page behind does not scroll.
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".anim-drawer")) setExpanded(false); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [expanded]);
  const last = data.rows.at(-1)!;
  const monthAgo = data.rows.at(-31) ?? data.rows[0];
  const latest = [...data.events].reverse().find((e) => e.status === "active");
  const recent = data.events.filter((e) => e.status === "active").slice(-7).reverse();
  const review = data.events.filter((e) => e.needsReview && e.status === "active");
  const mc = data.monthChange;

  const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}`;
  const toneOf = (n: number) => (Math.abs(n) < 0.05 ? "text-faint" : n > 0 ? "text-up" : "text-down");
  const headline = mc == null ? "Just getting started" : mc > 2 ? `${data.mood} and getting steadier` : mc < -2 ? `${data.mood}, and slipping lately` : `${data.mood} and holding steady`;

  return (
    <div className="space-y-[18px]">
      <div className="grid gap-[18px] lg:grid-cols-[340px_1fr]">
        <section className="wash anim-rise flex min-h-[300px] flex-col justify-between rounded-card p-7 text-[#17131f] lg:min-h-[420px]">
          <p className="text-sm font-bold opacity-75">{names.self} &amp; {names.partner} · {formatDay(last.day)}</p>
          <div>
            <p className="tnum text-[132px] font-extrabold leading-[0.9] tracking-[-0.06em] sm:text-[150px]">{Math.round(last.overall)}{last.overall > 100 && <OverHeart className="ml-2 inline-block size-[0.42em] align-top" />}</p>
            <p className="mt-1 text-lg font-bold">{headline}</p>
            {mc != null && (
              <p className="tnum mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#17131f] px-3.5 py-1.5 text-sm font-bold text-white">
                <span className={mc >= 0 ? "text-up" : "text-down"}>{mc >= 0 ? "↑" : "↓"} {Math.abs(mc).toFixed(1)}</span> in 30 days
              </p>
            )}
          </div>
        </section>

        {expanded && <div className="anim-fade fixed inset-0 z-[44] bg-black/70" onClick={() => setExpanded(false)} aria-hidden />}
        <section className={cx("min-w-0 rounded-card bg-panel", expanded && "scroll-quiet fixed inset-2 z-[45] overflow-y-auto shadow-2xl sm:inset-4")} role={expanded ? "dialog" : undefined} aria-label={expanded ? "Graph, enlarged" : undefined}>
          <div ref={chartRef} className="scroll-mt-6">
            <RelationshipChart rows={data.rows} events={data.events} series={series} onSeries={setSeries} selection={selection} onSelect={setSelection} expanded={expanded} onExpand={(v) => { setExpanded(v); if (!v) setSelection(null); }} />
          </div>
          {selection && <div key={`${selection.from}-${selection.to}`} ref={(el) => { el?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }}><ExplainPanel selection={selection} onClose={() => setSelection(null)} /></div>}
        </section>
      </div>

      <div className="flex flex-wrap gap-2 text-sm font-semibold">
        <span className="rounded-full bg-panel px-4 py-2 text-mute">Together <span className="text-paper">{data.duration ?? "not set"}</span> · {data.status}</span>
        <span className="rounded-full bg-panel px-4 py-2 text-mute">Mood lately <span className="text-paper">{data.mood}</span></span>
        {data.monthAvgChange != null && <span className="tnum rounded-full bg-panel px-4 py-2 text-mute">Against the month before <span className={toneOf(data.monthAvgChange)}>{signed(data.monthAvgChange)}</span></span>}
        {latest && <button onClick={() => showEvent(latest)} className="max-w-full cursor-pointer truncate rounded-full bg-panel px-4 py-2 text-mute hover:bg-raised">Latest <span className="text-paper">{latest.title}</span></button>}
        {review.length > 0 && <Link href="/timeline?filter=review" className="rounded-full bg-you/15 px-4 py-2 text-you hover:bg-you/25">{review.length} sensitive {review.length === 1 ? "reading needs" : "readings need"} your check</Link>}
        {data.pendingDays > 0 && <Link href="/import" className="rounded-full bg-panel px-4 py-2 text-mute hover:bg-raised">{data.pendingDays} {data.pendingDays === 1 ? "day" : "days"} not analysed yet</Link>}
      </div>

      {data.pet && <PetCard pet={data.pet} initial={data.petLook} canEdit={data.canEdit} isDemo={data.isDemo} />}

      <section aria-label="Metrics" className="grid grid-cols-2 gap-[18px] sm:grid-cols-4 xl:grid-cols-7">
        {METRICS.map((m, i) => {
          const now = last[m];
          const diff = now - monthAgo[m];
          const on = series === m;
          return (
            <button
              key={m}
              onClick={() => { setSeries(on ? "overall" : m); chartRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }}
              aria-pressed={on}
              title={data.metricNotes[m] ?? METRIC_INFO[m].description}
              className={cx("cursor-pointer rounded-3xl px-3 py-5 text-center transition-colors hover:bg-raised", on ? "bg-raised ring-2 ring-inset ring-line-strong" : "bg-panel")}
            >
              <Ring value={now} color={RING_COLORS[i]} />
              <span className="mt-2.5 block text-sm font-bold">{METRIC_INFO[m].label}</span>
              <span className={cx("tnum text-[13px] font-bold", toneOf(diff))}>{signed(diff)}</span>
            </button>
          );
        })}
      </section>

      <div className="grid gap-[18px] lg:grid-cols-[1.2fr_1fr]">
        <Panel title="Recent events" right={<Link href="/timeline" className="rounded-full bg-raised px-3.5 py-1.5 text-[13px] font-bold text-mute hover:text-paper">Full timeline</Link>}>
          {recent.length === 0 ? <p className="text-mute">No significant events have been detected.</p> : (
            <ul className="-mx-2">
              {recent.map((e) => {
                const t = CATEGORY_INFO[e.category].tone;
                const Icon = t === "positive" ? ArrowUp : t === "negative" ? ArrowDown : Minus;
                return (
                  <li key={e.id}>
                    <button onClick={() => showEvent(e)} className="flex w-full cursor-pointer items-center gap-3.5 rounded-2xl px-2 py-2.5 text-left transition-colors hover:bg-raised">
                      <span className={cx("grid size-[42px] shrink-0 place-items-center rounded-[14px]", t === "positive" ? "bg-up/15 text-up" : t === "negative" ? "bg-down/15 text-down" : "bg-raised text-mute")}><Icon className="size-[18px]" strokeWidth={3} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2"><span className="truncate font-bold">{e.title}</span>{e.needsReview && <span className="shrink-0 rounded-full bg-you/15 px-2 py-0.5 text-xs font-bold text-you">Check this</span>}</span>
                        <span className="block text-[13px] font-semibold text-mute">{CATEGORY_INFO[e.category].label} · {formatDayShort(e.day)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Who does what" right={<span className="text-[13px] font-semibold text-faint">last {data.duetDays} days</span>}>
          <p className="mb-1 flex justify-between text-[13px] font-bold"><span className="text-you">{names.self}</span><span className="text-them">{names.partner}</span></p>
          <ul>
            {data.duet.map((d) => <Duet key={d.label} {...d} names={names} />)}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

const RING_COLORS = ["var(--color-rose)", "var(--color-them)", "var(--color-you)", "var(--color-up)", "var(--color-violet)", "#ff9f6b", "#ff5d8f"];

function Ring({ value, color }: { value: number; color: string }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative mx-auto block size-[76px]">
    {value > 100 && <OverHeart className="absolute -right-2.5 -top-3 size-8" />}
    <svg viewBox="0 0 76 76" width="76" height="76" className="block" role="img" aria-label={`${Math.round(value)} of 100`}>
      <circle cx="38" cy="38" r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="8" />
      <circle cx="38" cy="38" r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(c * Math.min(100, value)) / 100} ${c}`} transform="rotate(-90 38 38)" />
      <text x="38" y="44.5" textAnchor="middle" fontSize="19" fontWeight="700" fill="var(--color-paper)">{Math.round(value)}</text>
    </svg>
    </span>
  );
}

function Duet({ label, self, partner, unit, names }: { label: string; self: number; partner: number; unit?: string; names: Record<Person, string> }) {
  const total = self + partner;
  const share = total ? (self / total) * 100 : 50;
  const f = (n: number) => `${n.toLocaleString("en")}${unit ?? ""}`;
  return (
    <li className="py-2.5">
      <div className="tnum flex items-baseline justify-between text-sm font-bold">
        <span className="w-14 text-you">{f(self)}</span>
        <span className="font-semibold text-mute">{label}</span>
        <span className="w-14 text-right text-them">{f(partner)}</span>
      </div>
      <div className="mt-2 flex h-2.5 gap-1" role="img" aria-label={`${label}: ${names.self} ${f(self)}, ${names.partner} ${f(partner)}`}>
        {total === 0 ? <span className="w-full rounded-full bg-raised" /> : (
          <>
            {self > 0 && <span className="rounded-full bg-you" style={{ width: `${share}%` }} />}
            {partner > 0 && <span className="rounded-full bg-them" style={{ width: `${100 - share}%` }} />}
          </>
        )}
      </div>
    </li>
  );
}
