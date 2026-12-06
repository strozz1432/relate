import { addDays, diffDays, monthStart, weekStart } from "./dates";
import { sumStats, type PeriodStats } from "./stats";
import { dailyStats, dayAnalyses, factorsBetween, listEvents, scores, type Conversation } from "./store";
import { BEHAVIOURS, METRICS, type Behaviour, type Factor, type Metric, type Person, type RelationshipEvent, type ScoreRow } from "./types";

// Deterministic summaries of a period, built only from stored scores, factors, events and
// counts. Used by the dashboard, the reports and the analyst's tools.

export type BehaviourCounts = Record<Behaviour, Record<Person, number>>;

export function behaviourCounts(convId: string, from: string, to: string): BehaviourCounts {
  const out = Object.fromEntries(BEHAVIOURS.map((b) => [b, { self: 0, partner: 0 }])) as BehaviourCounts;
  for (const row of dayAnalyses(convId, from, to)) for (const b of row.data.behaviours) out[b.type][b.person]++;
  return out;
}

export type FactorSummary = { label: string; metric: Metric; delta: number; days: number; eventId?: string; kind: Factor["kind"]; day: string; peak: number };

/** The biggest reasons scores moved in a period, with repeats of the same reason added up. */
export function topFactors(convId: string, from: string, to: string, limit = 6) {
  const acc = new Map<string, FactorSummary>();
  for (const { day, factors } of factorsBetween(convId, from, to)) {
    for (const f of factors) {
      const key = `${f.metric}|${f.eventId ?? f.label}`;
      const cur = acc.get(key) ?? { label: f.label, metric: f.metric, delta: 0, days: 0, eventId: f.eventId, kind: f.kind, day, peak: 0 };
      if (Math.abs(f.delta) > cur.peak) { cur.peak = Math.abs(f.delta); cur.day = day; }
      cur.delta += f.delta;
      cur.days++;
      acc.set(key, cur);
    }
  }
  const all = [...acc.values()].map((f) => ({ ...f, delta: +f.delta.toFixed(1) }));
  return {
    up: all.filter((f) => f.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, limit),
    down: all.filter((f) => f.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, limit),
  };
}

export type PeriodFacts = {
  from: string;
  to: string;
  start: ScoreRow | null;
  end: ScoreRow | null;
  change: Record<Metric | "overall", number> | null;
  low: { day: string; overall: number } | null;
  high: { day: string; overall: number } | null;
  factors: ReturnType<typeof topFactors>;
  events: RelationshipEvent[];
  stats: PeriodStats;
  previousStats: PeriodStats;
  behaviours: BehaviourCounts;
  previousBehaviours: BehaviourCounts;
};

export function periodFacts(conv: Conversation, from: string, to: string): PeriodFacts {
  const rows = scores(conv.id, from, to);
  const before = scores(conv.id, addDays(from, -1), addDays(from, -1))[0] ?? rows[0] ?? null;
  const end = rows.at(-1) ?? null;
  const len = diffDays(from, to) + 1;
  const prevFrom = addDays(from, -len);
  const prevTo = addDays(from, -1);
  const change = before && end
    ? (Object.fromEntries((["overall", ...METRICS] as const).map((k) => [k, +(end[k] - before[k]).toFixed(1)])) as PeriodFacts["change"])
    : null;
  const byOverall = [...rows].sort((a, b) => a.overall - b.overall);
  return {
    from, to, start: before, end, change,
    low: byOverall[0] ? { day: byOverall[0].day, overall: byOverall[0].overall } : null,
    high: byOverall.at(-1) ? { day: byOverall.at(-1)!.day, overall: byOverall.at(-1)!.overall } : null,
    factors: topFactors(conv.id, from, to),
    events: listEvents(conv.id, from, to).filter((e) => e.status === "active"),
    stats: sumStats([...dailyStats(conv.id, from, to).values()]),
    previousStats: sumStats([...dailyStats(conv.id, prevFrom, prevTo).values()]),
    behaviours: behaviourCounts(conv.id, from, to),
    previousBehaviours: behaviourCounts(conv.id, prevFrom, prevTo),
  };
}

export type Bucket = "day" | "week" | "month";
export function bucketScores(rows: ScoreRow[], bucket: Bucket): ScoreRow[] {
  if (bucket === "day") return rows;
  const key = bucket === "week" ? weekStart : monthStart;
  const groups = new Map<string, ScoreRow[]>();
  for (const r of rows) groups.set(key(r.day), [...(groups.get(key(r.day)) ?? []), r]);
  return [...groups].map(([day, g]) => {
    const avg = (k: Metric | "overall") => +(g.reduce((s, r) => s + r[k], 0) / g.length).toFixed(1);
    return { day, overall: avg("overall"), ...(Object.fromEntries(METRICS.map((m) => [m, avg(m)])) as Record<Metric, number>) };
  });
}
