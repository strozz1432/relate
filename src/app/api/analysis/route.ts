import { requireOwner } from "@/lib/auth";
import { HttpError, route } from "@/lib/auth";
import { workspace } from "@/lib/api";
import { aiBackend, aiCompany, aiConfigured, asTier, concurrency, defaultTier, estimateSeconds, noAi, otherModel } from "@/lib/analysis/llm";
import { withAi } from "@/lib/analysis/credentials";
import { cancelJob, declinedDays, estimateRun, latestJob, markForRereading, startAnalysis } from "@/lib/analysis/engine";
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
  });
  });
});

export const POST = route(async (req) => {
  const { conv, state, profile, user } = await workspace(req);
  requireOwner(user);
  if (conv.isDemo) throw new HttpError(409, "The demo conversation comes with a pre-written analysis. Import your own chat to run the AI.");
  if (!state.aiConsentAt) throw new HttpError(409, `Confirm that message text may be sent to ${withAi(user.id, aiCompany)} before starting.`);
  const input = (await req.json().catch(() => ({}))) as { tier?: unknown; redo?: unknown; days?: unknown };
  // The run that starts here keeps using this bubble's own Claude access until it ends.
  return withAi(user.id, () => {
  if (!aiConfigured()) throw new HttpError(409, noAi());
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
