import { requireOwner } from "@/lib/auth";
import { HttpError, route } from "@/lib/auth";
import { workspace } from "@/lib/api";
import { aiBackend, aiCompany, aiConfigured, asTier, concurrency, defaultTier, estimateSeconds, noAi, otherModel } from "@/lib/analysis/llm";
import { withAi } from "@/lib/analysis/credentials";
import { cancelJob, declinedDays, estimateRun, latestJob, markForRereading, pendingDays, startAnalysis } from "@/lib/analysis/engine";
import { autoReading, CATCH_UP_DAYS } from "@/lib/analysis/daily";
import { blocked, hit } from "@/lib/limits";
import { addDays } from "@/lib/dates";
import { analysisCoverage, conversationSpan } from "@/lib/store";
import { db } from "@/lib/db";

/** The models that produced the stored analysis, for display. */
const analysedWith = (convId: string) =>
  (db().prepare("SELECT DISTINCT model FROM analysis_batches WHERE conversation_id = ?").all(convId) as { model: string }[]).map((r) => r.model.replace("claude-code/", "")).join(", ");

export const GET = route(async (req) => {
  const { conv, state, user } = await workspace(req);
  return withAi(user.id, () => {
  const job = latestJob(conv.id);
  const pending = job?.status === "running" ? null : estimateRun(conv.id);
  return Response.json({
    job,
    now: Math.floor(Date.now() / 1000),
    estimate: pending && pending.batches > 0 ? estimateSeconds(pending.days, pending.batches) : null,
    coverage: analysisCoverage(conv.id),
    span: conversationSpan(conv.id),
    pending,
    aiConfigured: aiConfigured(),
    consent: !!state.aiConsentAt,
    backend: aiBackend(),
    company: aiCompany(),
    otherModel: otherModel(),
    tier: defaultTier(),
    parallel: concurrency(),
    model: analysedWith(conv.id),
    isDemo: conv.isDemo,
    declined: conv.isDemo ? 0 : declinedDays(conv.id).length,
    auto: autoReading(user.id),
    catchUpDays: CATCH_UP_DAYS,
  });
  });
});

export const POST = route(async (req) => {
  const { conv, state, profile, user } = await workspace(req);
  const input = (await req.json().catch(() => ({}))) as { tier?: unknown; redo?: unknown; days?: unknown; update?: unknown; recent?: unknown };
  // Reading what is new, or the last week again, is open to everyone who can edit the bubble.
  // Everything larger (the first run, the whole chat again, picking a model) stays with the owner.
  const quick = input.update === true || input.recent === true;
  if (!quick) requireOwner(user);
  if (conv.isDemo) throw new HttpError(409, "The demo conversation comes with a pre-written analysis. Import your own chat to run the AI.");
  if (!state.aiConsentAt) throw new HttpError(409, `Confirm that message text may be sent to ${withAi(user.id, aiCompany)} before starting.`);
  // The run that starts here keeps using this bubble's own Claude access until it ends.
  return withAi(user.id, () => {
  if (!aiConfigured()) throw new HttpError(409, noAi());
  if (quick) {
    const running = latestJob(conv.id)?.status === "running";
    if (!running && input.recent === true) {
      const last = (db().prepare("SELECT MAX(day) AS day FROM messages WHERE conversation_id = ?").get(conv.id) as { day: string | null }).day;
      if (!last) throw new HttpError(409, "There are no messages to read yet.");
      const limit = "reread:" + user.id;
      if (blocked(limit, 4)) throw new HttpError(429, "The last week has been read again several times this hour. Try later.");
      hit(limit, 60 * 60_000);
      markForRereading(conv.id, Array.from({ length: 7 }, (_, i) => addDays(last, -i)));
    }
    if (!running && pendingDays(conv.id).length > CATCH_UP_DAYS) throw new HttpError(409, "There is a lot left to read. The owner starts that in Import, where the model can be chosen.");
    return Response.json({ job: startAnalysis(conv, profile, defaultTier()) });
  }
  // One day, or the days the AI refused: mark just those for a fresh reading.
  if (Array.isArray(input.days)) markForRereading(conv.id, input.days.filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 400));
  if (input.redo === "declined") markForRereading(conv.id, declinedDays(conv.id));
  // Reading everything again: mark what is there as out of date. Your own corrections to events are kept.
  if (input.redo === true && latestJob(conv.id)?.status !== "running") db().prepare("UPDATE day_analysis SET stale = 1 WHERE conversation_id = ?").run(conv.id);
  return Response.json({ job: startAnalysis(conv, profile, asTier(input.tier)) });
  });
});

export const DELETE = route(async (req) => {
  const { conv, user } = await workspace(req);
  requireOwner(user);
  cancelJob(conv.id);
  return Response.json({ ok: true });
});
