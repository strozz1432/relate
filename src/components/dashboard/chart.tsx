"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Area, Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { addDays, diffDays, formatDay, formatDayShort, formatMonth, formatMonthShort, monthEnd, monthStart, weekStart } from "@/lib/dates";
import { CATEGORY_INFO, METRIC_INFO, METRICS, type Metric, type RelationshipEvent, type Stage, type StageKind, type ScoreRow } from "@/lib/types";
import { eventEffects } from "@/lib/scoring/algorithm";
import { toneColor, useEvidence } from "../evidence";
import { Maximize2, Minimize2, Minus, Plus } from "lucide-react";
import { cx, Segmented } from "../ui";

export type Series = Metric | "overall";
type Bucket = "day" | "week" | "month" | "year";
type Range = "3m" | "6m" | "1y" | "all";
export type Selection = { from: string; to: string; label: string };
/** The stripe colour of each kind of stage. */
export const STAGE_COLOR: Record<StageKind, string> = { friends: "#a3a09f", talking: "#ffc2cb", dating: "#ff8a9b", exclusive: "#ff2e4a", engaged: "#ff5d73", married: "#f5f3f2", break: "#72706f", ended: "#4a4a4d", other: "#a3a09f" };

const RANGE_DAYS: Record<Range, number | null> = { "3m": 91, "6m": 182, "1y": 365, all: null };
const yearStart = (d: string) => d.slice(0, 4) + "-01-01";
const START: Record<Bucket, (d: string) => string> = { day: (d) => d, week: weekStart, month: monthStart, year: yearStart };
const END: Record<Bucket, (d: string) => string> = { day: (d) => d, week: (d) => addDays(d, 6), month: monthEnd, year: (d) => d.slice(0, 4) + "-12-31" };
const LABEL: Record<Bucket, (d: string) => string> = {
  day: formatDay,
  week: (d) => `Week of ${formatDay(d)}`,
  month: formatMonth,
  year: (d) => d.slice(0, 4),
};
const TICK: Record<Bucket, (d: string) => string> = { day: formatDayShort, week: formatDayShort, month: formatMonthShort, year: (d) => d.slice(0, 4) };

/** net: summed effect of the marked events on the series shown. weight: 0..1, how much the biggest of them mattered. */
type Point = { key: string; value: number; delta: number | null; prev?: number; events: RelationshipEvent[]; net: number; weight: number; marker?: number; bar?: [number, number]; thought?: number };

/** How far an event pushed the series on screen. Zero means it did not touch that metric. */
function effectOn(e: RelationshipEvent, series: Series): number {
  const fx = eventEffects(e);
  if (series !== "overall") return fx[series] ?? 0;
  const sum = Object.values(fx).reduce((a, b) => a + b, 0);
  if (sum !== 0) return sum;
  const tone = CATEGORY_INFO[e.category].tone;
  return tone === "positive" ? 0.05 : tone === "negative" ? -0.05 : 0.01; // still worth a faint dot on the overall line
}

function bucketize(rows: ScoreRow[], bucket: Bucket, series: Series): { key: string; value: number }[] {
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const k = START[bucket](r.day);
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r[series]);
  }
  return [...groups].map(([key, vs]) => ({ key, value: +(vs.reduce((a, b) => a + b, 0) / vs.length).toFixed(1) }));
}

const NO_DAYS: string[] = [];

export function RelationshipChart({ thoughtDays = NO_DAYS, onThought, rows, events, stages = [], series, onSeries, selection, onSelect, expanded, onExpand }: { thoughtDays?: string[]; onThought?: (day: string) => void; expanded: boolean; onExpand: (v: boolean) => void; rows: ScoreRow[]; events: RelationshipEvent[]; stages?: Stage[]; series: Series; onSeries: (s: Series) => void; selection: Selection | null; onSelect: (s: Selection | null) => void }) {
  const { showEvent } = useEvidence();
  const span = rows.length ? diffDays(rows[0].day, rows.at(-1)!.day) : 0;
  const [bucket, setBucket] = useState<Bucket>(span > 500 ? "week" : "day");
  const [range, setRange] = useState<Range>(span > 400 ? "1y" : "all");
  const [compare, setCompare] = useState(false);

  const base = useMemo(() => {
    const last = rows.at(-1)?.day ?? "";
    const days = RANGE_DAYS[range];
    const from = days ? addDays(last, -days + 1) : rows[0]?.day ?? "";
    const inRange = rows.filter((r) => r.day >= from);
    const pts: Point[] = bucketize(inRange, bucket, series).map((p, i, all) => ({ ...p, delta: i ? +(p.value - all[i - 1].value).toFixed(1) : null, events: [], net: 0, weight: 0 }));

    if (compare && days) {
      const prevRows = rows.filter((r) => r.day >= addDays(from, -days) && r.day < from);
      const prev = bucketize(prevRows, bucket, series);
      // Align the previous period to the right edge so "now" lines up with "then".
      const offset = pts.length - prev.length;
      prev.forEach((p, i) => { if (pts[i + offset]) pts[i + offset].prev = p.value; });
    }
    return { pts, from };
  }, [rows, bucket, range, series, compare]);

  // The zoom window chosen with the bar under the graph. It belongs to one view of the chart.
  const viewKey = `${bucket}-${range}-${series}-${expanded}`;
  const [win, setWin] = useState<{ k: string; s: number; e: number } | null>(null);
  const winS = win?.k === viewKey ? win.s : 0;
  const winE = win?.k === viewKey ? win.e : base.pts.length - 1;
  const total = base.pts.length;
  const zoomed = winE - winS + 1 < total;
  const canZoom = expanded && total > 14;

  /** factor < 1 zooms in. `at` is where in the window (0 = left edge, 1 = right) the zoom is centred. */
  const zoom = useCallback((factor: number, at = 0.5) => {
    setWin((w) => {
      const s = w?.k === viewKey ? w.s : 0;
      const e = w?.k === viewKey ? w.e : total - 1;
      const span = e - s + 1;
      const next = Math.min(total, Math.max(7, Math.round(span * factor)));
      if (next === span) return w;
      const start = Math.min(total - next, Math.max(0, Math.round(s + at * span - at * next)));
      return { k: viewKey, s: start, e: start + next - 1 };
    });
  }, [viewKey, total]);
  const pan = useCallback((start: number) => {
    setWin((w) => {
      if (w?.k !== viewKey) return w;
      const span = w.e - w.s + 1;
      const s = Math.min(total - span, Math.max(0, Math.round(start)));
      return { k: viewKey, s, e: s + span - 1 };
    });
  }, [viewKey, total]);

  // Scrolling over the enlarged graph zooms around the pointer; sideways scrolling moves along it.
  const plot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = plot.current;
    if (!el || !canZoom) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const box = el.getBoundingClientRect();
      if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) {
        setWin((w) => {
          if (w?.k !== viewKey) return w;
          const span = w.e - w.s + 1;
          const s = Math.min(total - span, Math.max(0, w.s + Math.round((ev.deltaX / box.width) * span) || Math.sign(ev.deltaX)));
          return { k: viewKey, s, e: s + span - 1 };
        });
      } else if (ev.deltaY !== 0) {
        zoom(ev.deltaY < 0 ? 0.85 : 1.18, Math.min(1, Math.max(0, (ev.clientX - box.left - 50) / (box.width - 70))));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [canZoom, viewKey, total, zoom]);

  const all = useMemo(() => {
    const index = new Map(base.pts.map((p, i) => [p.key, i]));
    // Only events that moved the series on screen, each with how far it moved it.
    const scored = events
      .filter((e) => e.status === "active" && e.day >= base.from)
      .map((ev) => ({ ev, i: index.get(START[bucket](ev.day)), fx: effectOn(ev, series) }))
      .filter((x): x is { ev: RelationshipEvent; i: number; fx: number } => x.i != null && x.fx !== 0);
    // Mark the ones that mattered most within the visible window; zooming in makes room for the smaller ones.
    const visible = scored.filter((x) => x.i >= winS && x.i <= winE).sort((a, b) => Math.abs(b.fx) - Math.abs(a.fx));
    const room = expanded ? 60 : 26;
    const shown = new Set(visible.slice(0, room).map((x) => x.ev.id));
    const top = Math.max(0.1, ...scored.map((x) => Math.abs(x.fx)));
    const pts = base.pts.map((p) => ({ ...p, events: [] as RelationshipEvent[] }));
    for (const x of scored) {
      if (!shown.has(x.ev.id)) continue;
      const p = pts[x.i];
      p.events.push(x.ev);
      p.net += x.fx;
      p.weight = Math.max(p.weight, Math.abs(x.fx) / top);
    }
    for (const p of pts) if (p.events.length) p.marker = p.value;
    // The viewer's own private thoughts: a ring on the line where each one sits.
    const lastKey = pts.at(-1)?.key;
    for (const day of thoughtDays) {
      const i = index.get(START[bucket](day)) ?? (lastKey && START[bucket](day) > lastKey ? pts.length - 1 : undefined);
      if (i != null) pts[i].thought = pts[i].value;
    }
    return pts;
  }, [base, events, bucket, series, expanded, winS, winE, thoughtDays]);

  const { plotted, lo, hi, ticks } = useMemo(() => {
    const data = all.slice(winS, winE + 1);
    const values = data.flatMap((p) => (p.prev != null ? [p.value, p.prev] : [p.value]));
    const lo = Math.max(0, Math.floor((Math.min(...values) - 6) / 5) * 5);
    const hi = Math.min(110, Math.ceil((Math.max(...values) + 4) / 5) * 5);
    const step = hi - lo > 50 ? 10 : 5;
    const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
    // Change bars sit in a thin band at the foot of the plot, drawn on the same axis as the line.
    const maxDelta = Math.max(1, ...data.map((p) => Math.abs(p.delta ?? 0)));
    const base = lo + (hi - lo) * 0.075;
    const plotted = data.map((p) => {
      const h = ((p.delta ?? 0) / maxDelta) * (hi - lo) * 0.065;
      return { ...p, bar: (h >= 0 ? [base, base + h] : [base + h, base]) as [number, number] };
    });
    return { plotted, lo, hi, ticks };
  }, [all, winS, winE]);

  // Stage stripes: each stage covers the plotted points whose dates fall inside it, and runs up
  // to the first point of the next stage so the stripes meet.
  const bands = useMemo(() => {
    if (plotted.length < 2) return [];
    const found = stages
      .map((st) => {
        const inside = plotted.filter((p) => END[bucket](p.key) >= st.start && p.key <= st.end);
        return inside.length ? { id: st.id, kind: st.kind, label: st.label, first: inside[0].key, last: inside[inside.length - 1].key, n: inside.length } : null;
      })
      .filter((b) => b !== null);
    return found.map((b, i) => ({ id: b.id, kind: b.kind, label: b.label, x1: b.first, x2: found[i + 1] && found[i + 1].first > b.last ? found[i + 1].first : b.last, share: b.n / plotted.length })).filter((b) => b.x1 !== b.x2);
  }, [plotted, stages, bucket]);
  const select = (key: string | undefined) => {
    if (!key) return;
    const s = { from: key, to: END[bucket](key), label: LABEL[bucket](key) };
    onSelect(selection?.from === s.from && selection.to === s.to ? null : s);
  };

  const comparing = compare && range !== "all";

  return (
    <div>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-2 px-6 pt-6 sm:px-7">
        <label className="mr-auto">
          <span className="sr-only">Series</span>
          <select value={series} onChange={(e) => onSeries(e.target.value as Series)} className="panel-title -ml-1 cursor-pointer appearance-none rounded-xl bg-transparent py-1 pl-1 pr-7 text-paper hover:bg-raised focus:outline-none" style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%239d9fae' stroke-width='3'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")", backgroundRepeat: "no-repeat", backgroundPosition: "right 6px center", backgroundSize: "14px" }}>
            <option value="overall">Relationship health</option>
            {METRICS.map((m) => <option key={m} value={m}>{METRIC_INFO[m].label}</option>)}
          </select>
        </label>
        <button
          aria-pressed={comparing}
          disabled={range === "all"}
          onClick={() => setCompare(!compare)}
          title={range === "all" ? "Choose 3M, 6M or 1Y to compare with the period before it" : "Overlay the period before this one"}
          className={cx("h-10 cursor-pointer rounded-full px-4 text-[13px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40", comparing ? "bg-them/20 text-them" : "bg-ink text-faint hover:text-paper")}
        >
          Compare
        </button>
        <Segmented label="Range" value={range} onChange={(r) => { setRange(r); onSelect(null); }} options={[{ value: "3m", label: "3M" }, { value: "6m", label: "6M" }, { value: "1y", label: "1Y" }, { value: "all", label: "All" }]} />
        <Segmented label="Group by" value={bucket} onChange={(b) => { setBucket(b); onSelect(null); }} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }, { value: "year", label: "Year" }]} />
        {canZoom && (
          <div className="inline-flex items-center rounded-full bg-ink p-1">
            <button onClick={() => zoom(1.5)} disabled={!zoomed} aria-label="Zoom out" title="Zoom out" className="grid size-8 cursor-pointer place-items-center rounded-full text-mute hover:text-paper disabled:cursor-not-allowed disabled:opacity-35"><Minus className="size-4" strokeWidth={3} /></button>
            <button onClick={() => zoom(0.6)} disabled={winE - winS + 1 <= 7} aria-label="Zoom in" title="Zoom in" className="grid size-8 cursor-pointer place-items-center rounded-full text-mute hover:text-paper disabled:cursor-not-allowed disabled:opacity-35"><Plus className="size-4" strokeWidth={3} /></button>
            {zoomed && <button onClick={() => setWin(null)} className="h-8 cursor-pointer rounded-full px-3 text-[13px] font-bold text-mute hover:text-paper">Show all</button>}
          </div>
        )}
        <button onClick={() => onExpand(!expanded)} aria-label={expanded ? "Shrink the graph" : "Expand the graph"} title={expanded ? "Shrink (Esc)" : "Expand"} className="grid size-10 cursor-pointer place-items-center rounded-full bg-ink text-mute transition-colors hover:text-paper">
          {expanded ? <Minimize2 className="size-4" strokeWidth={2.5} /> : <Maximize2 className="size-4" strokeWidth={2.5} />}
        </button>
      </header>

      <div ref={plot} key={viewKey} className={cx("anim-reveal mt-4 w-full px-3 sm:px-4", expanded ? "h-[max(340px,calc(100dvh-290px))]" : "h-[300px] sm:h-[330px]")}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={plotted} margin={{ top: 14, right: 14, bottom: 0, left: 0 }} onClick={(s) => { if (expanded) select(s?.activeLabel as string | undefined); else onExpand(true); }} style={{ cursor: "pointer" }}>
            <defs>
              {/* Flat red, no fades. The ids stay so the line and area keep pointing at them. */}
              <linearGradient id="health-line"><stop offset="0%" stopColor="var(--color-rose)" /></linearGradient>
              <linearGradient id="health-fill"><stop offset="0%" stopColor="var(--color-rose)" stopOpacity={0.1} /></linearGradient>
            </defs>
            {bands.map((b) => (
              <ReferenceLine key={b.id} x={b.x1} stroke="#f5f3f2" strokeOpacity={0.75} strokeWidth={1.5} strokeDasharray="2 5" strokeLinecap="round" ifOverflow="hidden"
                label={{ value: b.label.length > 22 ? b.label.slice(0, 21) + "…" : b.label, position: "insideTopLeft", fill: "#f5f3f2", fontSize: 11, fontWeight: 700, offset: 8 }} />
            ))}
            <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
            <XAxis dataKey="key" tickFormatter={TICK[bucket]} tick={{ fill: "var(--color-faint)", fontSize: 12, fontWeight: 600 }} tickLine={false} axisLine={false} minTickGap={56} tickMargin={10} />
            <YAxis domain={[lo, hi]} tick={{ fill: "var(--color-faint)", fontSize: 12, fontWeight: 600 }} tickLine={false} axisLine={false} width={38} ticks={ticks} />
            <Tooltip content={<Tip bucket={bucket} compare={comparing} />} cursor={{ stroke: "var(--color-line-strong)", strokeWidth: 2 }} isAnimationActive={false} />
            <Bar dataKey="bar" barSize={plotted.length > 150 ? 2 : plotted.length > 60 ? 4 : 8} radius={2} isAnimationActive={false}>
              {plotted.map((p) => <Cell key={p.key} fill={(p.delta ?? 0) >= 0 ? "var(--color-up)" : "var(--color-down)"} fillOpacity={0.5} />)}
            </Bar>
            {comparing && <Line dataKey="prev" stroke="var(--color-faint)" strokeWidth={1.5} strokeDasharray="2 6" strokeLinecap="round" dot={false} activeDot={false} connectNulls isAnimationActive={false} />}
            <Area dataKey="value" type="monotone" stroke="url(#health-line)" strokeWidth={2} strokeLinecap="round" fill="url(#health-fill)" dot={false} activeDot={{ r: 5, fill: "var(--color-paper)", stroke: "var(--color-panel)", strokeWidth: 3 }} isAnimationActive={false} />
            <Scatter
              dataKey="thought"
              isAnimationActive={false}
              shape={(props: unknown) => {
                const { cx: x, cy: y, payload } = props as { cx: number; cy: number; payload: Point };
                if (payload.thought == null || y == null) return <g />;
                return (
                  <g role="button" tabIndex={0} aria-label={`Your private thought, ${LABEL[bucket](payload.key)}. Opens with your password.`} style={{ cursor: "pointer" }}
                    onClick={(e) => { e.stopPropagation(); onThought?.(payload.key); }} onKeyDown={(e) => { if (e.key === "Enter") onThought?.(payload.key); }}>
                    <circle cx={x} cy={y} r={15} fill="transparent" />
                    <circle cx={x} cy={y} r={8} fill="var(--color-panel)" stroke="var(--color-paper)" strokeWidth={2} />
                    <circle cx={x} cy={y} r={2.5} fill="var(--color-paper)" />
                  </g>
                );
              }}
            />
            <Scatter
              dataKey="marker"
              isAnimationActive={false}
              shape={(props: unknown) => {
                const { cx: x, cy: y, payload } = props as { cx: number; cy: number; payload: Point };
                if (!payload.events.length || y == null) return <g />;
                const top = payload.events.reduce((a, b) => (b.severity > a.severity ? b : a));
                const many = payload.events.length > 1;
                return (
                  <g
                    role="button"
                    tabIndex={0}
                    aria-label={many ? `${payload.events.length} events, ${LABEL[bucket](payload.key)}` : `${CATEGORY_INFO[top.category].label}: ${top.title}`}
                    onClick={(e) => { e.stopPropagation(); if (many) select(payload.key); else showEvent(top); }}
                    onKeyDown={(e) => { if (e.key === "Enter") { if (many) select(payload.key); else showEvent(top); } }}
                    style={{ cursor: "pointer" }}
                  >
                    <circle cx={x} cy={y} r={14} fill="transparent" />
                    <circle cx={x} cy={y} r={many ? 7.5 : 3 + payload.weight * 3.5} fill={payload.net > 0.02 ? "var(--color-up)" : payload.net < -0.02 ? "var(--color-down)" : "var(--color-mute)"} fillOpacity={0.3 + payload.weight * 0.7} stroke="var(--color-panel)" strokeWidth={2} />
                    {many && <text x={x} y={y + 3.5} textAnchor="middle" fontSize={10} fontWeight={800} fill="#131314">{payload.events.length}</text>}
                  </g>
                );
              }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {zoomed && (
        <div className="flex items-center gap-3 px-6 pt-3 text-[13px] font-semibold text-faint sm:px-7">
          <span className="tnum shrink-0">{TICK[bucket](plotted[0].key)}</span>
          <input type="range" aria-label="Move along the timeline" min={0} max={total - plotted.length} value={winS} onChange={(e) => pan(Number(e.target.value))} className="h-1.5 w-full cursor-pointer accent-[var(--color-violet)]" />
          <span className="tnum shrink-0">{TICK[bucket](plotted.at(-1)!.key)}</span>
        </div>
      )}
      {expanded ? <p className="px-6 pb-6 pt-4 text-[13px] font-semibold text-faint sm:px-7">Tap a point to see why it moved.{canZoom ? " Scroll or use + and − to zoom in." : ""}</p> : <div className="pb-4" />}
    </div>
  );
}

function Tip({ active, payload, bucket, compare }: { active?: boolean; payload?: { payload: Point }[]; bucket: Bucket; compare: boolean }) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="max-w-[260px] rounded-2xl bg-raised px-4 py-3 text-[13px] font-semibold shadow-2xl">
      <p className="text-mute">{LABEL[bucket](p.key)}</p>
      <p className="tnum mt-0.5 flex items-baseline gap-2">
        <span className="text-[26px] font-extrabold leading-none tracking-[-0.03em] text-paper">{p.value.toFixed(1)}</span>
        {p.delta != null && p.delta !== 0 && <span className={p.delta > 0 ? "text-up" : "text-down"}>{p.delta > 0 ? "+" : "−"}{Math.abs(p.delta).toFixed(1)}</span>}
      </p>
      {compare && p.prev != null && <p className="tnum mt-1 text-mute">Period before: {p.prev.toFixed(1)}</p>}
      {p.events.slice(0, 3).map((e) => (
        <p key={e.id} className="mt-1.5 flex gap-1.5 leading-snug text-paper">
          <span className="mt-[5px] size-2 shrink-0 rounded-full" style={{ background: toneColor(e.category) }} />
          {e.title}
        </p>
      ))}
      {p.events.length > 3 && <p className="mt-1 text-faint">and {p.events.length - 3} more</p>}
    </div>
  );
}
