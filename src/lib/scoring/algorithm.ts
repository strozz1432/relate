import { addDays, eachDay } from "../dates";
import { METRICS, type EventCategory, type EvidenceType, type Factor, type Metric, type RelationshipEvent, type ScoreRow } from "../types";

// The scoring algorithm. Pure and deterministic: the same evidence always gives the same
// scores, and every point of movement is recorded as a Factor. Documented in docs/SCORING.md;
// keep the two in step.

export const SCORING = {
  start: 65,
  /** Metrics can run past 100 when things are exceptionally good. */
  max: 110,
  /** Share of the gap to the evidence's target level that one full-volume day closes. */
  alpha: 0.12,
  /** The level each strength of evidence pulls a metric toward. Sustained +2 days settle near 82, not 100. */
  targets: { 1: 74, 2: 88, 3: 108, [-1]: 50, [-2]: 36, [-3]: 20 } as Record<number, number>,
  /** Messages in a day at which evidence counts in full. */
  fullVolume: 20,
  minVolumeWeight: 0.25,
  recurrenceWindow: 14,
  recurrence: { isolated: 0.45, once: 0.8, pattern: 1.2 },
  eventHeadroom: 40,
  openConflict: { days: 6, minSeverity: 4, calmPerDay: 0.25, repairPerDay: 0.15, expiryRepairPenalty: 1, apologyRefund: 0.4, reconciliationRefund: 0.6 },
  silence: { afterDays: 3, perDay: 0.6, cap: 12 },
  /** Things settle. A metric that nothing has knocked for a week drifts back up toward its resting level. Calm and trust rest highest, because they are mostly shown by nothing going wrong. */
  quietCredit: { rate: 0.06, window: 7, rest: { conflict: 85, trust: 82, affection: 68, communication: 68, connection: 68, reconciliation: 68, intimacy: 65 } as Record<Metric, number> },
  weights: { affection: 0.18, trust: 0.18, communication: 0.13, conflict: 0.13, connection: 0.18, reconciliation: 0.1, intimacy: 0.1 } as Record<Metric, number>,
} as const;

/** Points at severity 5, confidence 1, stated directly. Scaled down from there. */
export const EVENT_EFFECTS: Record<EventCategory, Partial<Record<Metric, number>>> = {
  argument: { conflict: -6, communication: -2, connection: -2 },
  serious_disagreement: { conflict: -8, trust: -2, connection: -3 },
  potential_dishonesty: { trust: -8, connection: -2 },
  cheating_discussion: { trust: -9, connection: -3, conflict: -3 },
  broken_promise: { trust: -5, reconciliation: -1 },
  jealousy: { trust: -3, conflict: -2 },
  boundary_violation: { trust: -5, connection: -3, conflict: -3 },
  apology: { reconciliation: 8, conflict: 3, trust: 2 },
  reconciliation: { reconciliation: 11, conflict: 8, connection: 5, trust: 4 },
  breakup_discussion: { connection: -8, trust: -4, conflict: -6 },
  expression_of_love: { affection: 7, connection: 4, trust: 1 },
  milestone: { connection: 6, affection: 4, trust: 3 },
  affection_period: { affection: 6, connection: 3, intimacy: 3 },
  distance_period: { connection: -6, communication: -4, affection: -2 },
  communication_change: {},
};

/** How much an event counts depending on what kind of evidence it rests on. */
export const EVIDENCE_FACTOR: Record<EvidenceType, number> = {
  direct: 1,
  user: 1,
  allegation: 0.4,
  interpretation: 0.3,
  hypothetical: 0.1,
  joke: 0,
};

const OPENS_CONFLICT: EventCategory[] = ["argument", "serious_disagreement", "breakup_discussion", "boundary_violation"];

export const eventStrength = (e: Pick<RelationshipEvent, "severity" | "confidence" | "evidenceType">) =>
  (e.severity / 5) * e.confidence * EVIDENCE_FACTOR[e.evidenceType];

/** The effect an event has on each metric, before headroom scaling. Shown in the UI. */
export function eventEffects(e: Pick<RelationshipEvent, "category" | "severity" | "confidence" | "evidenceType">) {
  const out: Partial<Record<Metric, number>> = {};
  for (const [m, base] of Object.entries(EVENT_EFFECTS[e.category])) out[m as Metric] = +(base * eventStrength(e)).toFixed(1);
  return out;
}

export type DayInput = {
  messages: number;
  evidence: Record<Metric, { value: number; note: string } | null> | null;
};

const clamp = (v: number, lo = 0, hi: number = SCORING.max) => Math.min(hi, Math.max(lo, v));

export function computeScores(
  from: string,
  to: string,
  days: Map<string, DayInput>,
  events: RelationshipEvent[],
): { rows: ScoreRow[]; factors: Map<string, Factor[]> } {
  const S = Object.fromEntries(METRICS.map((m) => [m, SCORING.start])) as Record<Metric, number>;
  const lastNegativeEvent = Object.fromEntries(METRICS.map((m) => [m, ""])) as Record<Metric, string>;
  const negativeDays = Object.fromEntries(METRICS.map((m) => [m, [] as string[]])) as Record<Metric, string[]>;
  const eventsByDay = new Map<string, RelationshipEvent[]>();
  for (const e of events) {
    if (e.status !== "active") continue;
    eventsByDay.set(e.day, [...(eventsByDay.get(e.day) ?? []), e]);
  }

  type Open = { title: string; severity: number; age: number; calmPenalty: number; eventId: string };
  let open: Open[] = [];
  let silentDays = 0;
  let silencePenalty = 0;

  const rows: ScoreRow[] = [];
  const factors = new Map<string, Factor[]>();

  for (const day of eachDay(from, to)) {
    const f: Factor[] = [];
    const touched = new Set<Metric>();
    const move = (metric: Metric, delta: number, kind: Factor["kind"], label: string, eventId?: string) => {
      const before = S[metric];
      S[metric] = clamp(before + delta);
      const actual = S[metric] - before;
      if (Math.abs(actual) >= 0.05) f.push({ metric, delta: +actual.toFixed(2), kind, label, eventId });
      touched.add(metric);
    };

    const input = days.get(day);
    const hasMessages = !!input && input.messages > 0;

    // 1. Daily evidence from the AI: moves a share of the remaining headroom.
    if (input?.evidence) {
      const volume = clamp(Math.sqrt(input.messages / SCORING.fullVolume), SCORING.minVolumeWeight, 1);
      for (const m of METRICS) {
        const ev = input.evidence[m];
        if (!ev || ev.value === 0) continue;
        const level = Math.min(3, Math.max(1, Math.round(Math.abs(ev.value))));
        if (ev.value > 0) {
          const gap = SCORING.targets[level] - S[m];
          // Positive evidence never lowers a metric that is already above its target.
          if (gap > 0) move(m, SCORING.alpha * volume * gap, "evidence", ev.note);
          else touched.add(m);
        } else {
          const cutoff = addDays(day, -SCORING.recurrenceWindow);
          negativeDays[m] = negativeDays[m].filter((d) => d >= cutoff);
          const prior = negativeDays[m].length;
          const rec = prior === 0 ? SCORING.recurrence.isolated : prior === 1 ? SCORING.recurrence.once : SCORING.recurrence.pattern;
          const gap = SCORING.targets[-level] - S[m];
          if (gap < 0) move(m, SCORING.alpha * volume * rec * gap, "evidence", prior >= 2 ? `${ev.note} (recurring: ${prior + 1} times in two weeks)` : ev.note);
          negativeDays[m].push(day);
        }
      }
    }

    // 2. Significant events: a bounded impulse, scaled by severity, confidence and evidence type.
    for (const e of eventsByDay.get(day) ?? []) {
      const strength = eventStrength(e);
      for (const [metric, base] of Object.entries(EVENT_EFFECTS[e.category]) as [Metric, number][]) {
        const pts = base * strength;
        if (pts < 0) lastNegativeEvent[metric] = day;
        const headroom = pts > 0 ? SCORING.max - S[metric] : S[metric];
        move(metric, pts * Math.min(1, headroom / SCORING.eventHeadroom), "event", e.title, e.id);
      }
      if (OPENS_CONFLICT.includes(e.category) && e.severity >= SCORING.openConflict.minSeverity && e.confidence * EVIDENCE_FACTOR[e.evidenceType] >= 0.4) {
        open.push({ title: e.title, severity: e.severity, age: 0, calmPenalty: 0, eventId: e.id });
      }
      if (e.category === "reconciliation" || e.category === "apology") {
        const isRecon = e.category === "reconciliation";
        const closing = open.filter((o) => isRecon || o.severity <= 4);
        const refund = closing.reduce((s, o) => s + o.calmPenalty, 0) * (isRecon ? SCORING.openConflict.reconciliationRefund : SCORING.openConflict.apologyRefund);
        if (refund > 0) move("conflict", refund, "event", `Resolved: ${closing.map((o) => o.title).join("; ")}`, e.id);
        open = open.filter((o) => !closing.includes(o));
      }
    }

    // 3. Unresolved conflict keeps costing a little each day until it is repaired or expires.
    for (const o of open) {
      if (o.age > 0) {
        const before = S.conflict;
        move("conflict", -SCORING.openConflict.calmPerDay, "open_conflict", `Still unresolved: ${o.title}`, o.eventId);
        o.calmPenalty += before - S.conflict;
        move("reconciliation", -SCORING.openConflict.repairPerDay, "open_conflict", `Still unresolved: ${o.title}`, o.eventId);
      }
      o.age++;
    }
    for (const o of open.filter((o) => o.age > SCORING.openConflict.days)) {
      move("reconciliation", -SCORING.openConflict.expiryRepairPenalty, "open_conflict", `Never repaired: ${o.title}`, o.eventId);
    }
    open = open.filter((o) => o.age <= SCORING.openConflict.days);

    // 4. Silence.
    if (hasMessages) {
      silentDays = 0;
      silencePenalty = 0;
    } else {
      silentDays++;
      if (silentDays >= SCORING.silence.afterDays && silencePenalty < SCORING.silence.cap) {
        const before = S.communication;
        move("communication", -SCORING.silence.perDay, "silence", `No messages for ${silentDays} days`);
        silencePenalty += before - S.communication;
      }
    }

    // 5. Quiet credit: calm and trust recover slowly while nothing has gone wrong for two weeks.
    if (hasMessages && day >= addDays(from, SCORING.quietCredit.window)) {
      const cutoff = addDays(day, -SCORING.quietCredit.window);
      for (const [m, rest] of Object.entries(SCORING.quietCredit.rest) as [Metric, number][]) {
        if (touched.has(m) || S[m] >= rest) continue;
        if (negativeDays[m].some((d) => d >= cutoff) || lastNegativeEvent[m] >= cutoff) continue;
        if (m === "conflict" && open.length > 0) continue;
        move(m, (rest - S[m]) * SCORING.quietCredit.rate, "quiet", m === "conflict" ? "A week without conflict" : m === "trust" ? "A week with nothing to shake trust" : "A quiet week: settling back");
      }
    }

    const overall = METRICS.reduce((s, m) => s + S[m] * SCORING.weights[m], 0);
    rows.push({ day, overall: +overall.toFixed(2), ...(Object.fromEntries(METRICS.map((m) => [m, +S[m].toFixed(2)])) as Record<Metric, number>) });
    if (f.length) factors.set(day, f);
  }
  return { rows, factors };
}
