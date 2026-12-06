import { HttpError, route } from "@/lib/auth";
import { workspace } from "@/lib/api";
import { topFactors } from "@/lib/insights";
import { dayAnalyses, factorsBetween, listEvents, scores } from "@/lib/store";
import { addDays } from "@/lib/dates";
import type { Metric } from "@/lib/types";

// Everything behind the score for one day or one stretch: the "why did this change" panel.
export const GET = route(async (req) => {
  const { conv } = await workspace(req);
  const p = new URL(req.url).searchParams;
  const from = p.get("from") ?? "";
  const to = p.get("to") ?? from;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) throw new HttpError(400, "Bad range.");
  const single = from === to;
  const rows = scores(conv.id, addDays(from, -1), to);
  const notes = dayAnalyses(conv.id, from, to);
  const events = listEvents(conv.id, from, to);
  // For each reason, the day and the exact messages behind it, so the reader can be taken there.
  const locate = <T extends { metric: Metric; kind: string; eventId?: string }>(f: T, day: string) => {
    const event = f.eventId ? events.find((e) => e.id === f.eventId) : undefined;
    if (event) return { ...f, day: event.day, messageIds: event.messageIds };
    const ids = f.kind === "evidence" ? notes.filter((n) => n.day === day).flatMap((n) => n.data.evidence[f.metric]?.messageIds ?? []) : [];
    return { ...f, day, messageIds: ids };
  };
  const top = single ? null : topFactors(conv.id, from, to, 8);
  return Response.json({
    from, to,
    before: rows.find((r) => r.day < from) ?? rows[0] ?? null,
    after: rows.at(-1) ?? null,
    factors: single ? (factorsBetween(conv.id, from, to)[0]?.factors ?? []).map((f) => locate(f, from)) : null,
    top: top && { up: top.up.map((f) => locate(f, f.day)), down: top.down.map((f) => locate(f, f.day)) },
    summaries: (single ? notes : notes.filter((n) => n.data.mood !== "neutral").slice(-6)).map((n) => ({ day: n.day, mood: n.data.mood, summary: n.data.summary })),
    events: events.filter((e) => e.status === "active"),
  });
});
