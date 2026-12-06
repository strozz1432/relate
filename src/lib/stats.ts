import type { DayStats, Person } from "./types";

// Deterministic conversation statistics. No AI: counted straight from timestamps and authors.

const GAP = 6 * 3600; // a message after 6h of quiet starts a new conversation

const empty = (): DayStats => ({
  messages: { self: 0, partner: 0 },
  chars: { self: 0, partner: 0 },
  initiations: { self: 0, partner: 0 },
  replySeconds: { self: null, partner: null },
});

export function computeDailyStats(messages: { sender: Person; sentAt: number; day: string; length: number }[]) {
  const out = new Map<string, DayStats>();
  const replies = new Map<string, Record<Person, number[]>>();
  let prev: { sender: Person; sentAt: number } | null = null;

  for (const m of messages) {
    const s = out.get(m.day) ?? empty();
    out.set(m.day, s);
    s.messages[m.sender]++;
    s.chars[m.sender] += m.length;
    if (!prev || m.sentAt - prev.sentAt >= GAP) {
      s.initiations[m.sender]++;
    } else if (prev.sender !== m.sender) {
      const r = replies.get(m.day) ?? { self: [], partner: [] };
      replies.set(m.day, r);
      r[m.sender].push(m.sentAt - prev.sentAt);
    }
    prev = m;
  }
  for (const [day, r] of replies) {
    const s = out.get(day)!;
    for (const p of ["self", "partner"] as Person[]) s.replySeconds[p] = median(r[p]);
  }
  return out;
}

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const a = [...xs].sort((x, y) => x - y);
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

export type PeriodStats = {
  messages: Record<Person, number>;
  avgLength: Record<Person, number>;
  initiations: Record<Person, number>;
  replyMinutes: Record<Person, number | null>;
  activeDays: number;
};

export function sumStats(days: DayStats[]): PeriodStats {
  const t = empty();
  const reply: Record<Person, number[]> = { self: [], partner: [] };
  for (const d of days) {
    for (const p of ["self", "partner"] as Person[]) {
      t.messages[p] += d.messages[p];
      t.chars[p] += d.chars[p];
      t.initiations[p] += d.initiations[p];
      if (d.replySeconds[p] != null) reply[p].push(d.replySeconds[p]!);
    }
  }
  const mins = (p: Person) => {
    const m = median(reply[p]);
    return m == null ? null : +(m / 60).toFixed(1);
  };
  return {
    messages: t.messages,
    avgLength: {
      self: t.messages.self ? Math.round(t.chars.self / t.messages.self) : 0,
      partner: t.messages.partner ? Math.round(t.chars.partner / t.messages.partner) : 0,
    },
    initiations: t.initiations,
    replyMinutes: { self: mins("self"), partner: mins("partner") },
    activeDays: days.length,
  };
}
