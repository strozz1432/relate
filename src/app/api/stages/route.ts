import { z } from "zod";
import { HttpError, route } from "@/lib/auth";
import { body, workspace } from "@/lib/api";
import { hasAiAccess, withAi } from "@/lib/analysis/credentials";
import { aiCompany, describeAiError, noAi } from "@/lib/analysis/llm";
import { addStage, detectStages, resettleStages } from "@/lib/analysis/stages";
import { STAGE_KINDS } from "@/lib/types";
import { DayString } from "@/lib/api";
import { listStages, markStagesTried, removeStage } from "@/lib/store";

// Stages of the relationship, as the AI reads them from the scores and events.

export const GET = route(async (req) => {
  const { conv } = await workspace(req);
  return Response.json({ stages: listStages(conv.id) });
});

/** Detect them (again). Replaces the ones there. */
export const POST = route(async (req) => {
  const { user, state, profile, conv } = await workspace(req);
  if (user.role === "read") throw new HttpError(403, "You can view this bubble but not change it.");
  // Adding one yourself needs no AI.
  const input = await body(req, z.object({ add: z.object({ kind: z.enum(STAGE_KINDS), start: DayString }).optional() }));
  if (input.add) {
    addStage(conv, input.add.kind, input.add.start);
    return Response.json({ stages: listStages(conv.id) });
  }
  if (conv.isDemo) throw new HttpError(409, "This is the demo conversation. Import your own chat to detect its stages.");
  markStagesTried(conv.id);
  if (!hasAiAccess(user.id)) throw new HttpError(409, withAi(user.id, noAi));
  if (!state.aiConsentAt) throw new HttpError(409, `Confirm in Import that your data may be sent to ${withAi(user.id, aiCompany)} first.`);
  try {
    await withAi(user.id, () => detectStages(conv, profile));
  } catch (e) {
    throw new HttpError(502, withAi(user.id, () => describeAiError(e)));
  }
  return Response.json({ stages: listStages(conv.id) });
});

/** Remove one stage that is wrong, or all of them. */
export const DELETE = route(async (req) => {
  const { user, conv } = await workspace(req);
  if (user.role === "read") throw new HttpError(403, "You can view this bubble but not change it.");
  const { id } = await body(req, z.object({ id: z.string().max(80).optional() }));
  removeStage(conv.id, id);
  if (id) resettleStages(conv);
  return Response.json({ stages: listStages(conv.id) });
});
