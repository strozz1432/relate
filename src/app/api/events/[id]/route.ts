import { z } from "zod";
import { HttpError, route } from "@/lib/auth";
import { body, DayString, workspace } from "@/lib/api";
import { deleteEvent, recomputeScores, updateEvent } from "@/lib/store";
import { EVENT_CATEGORIES, EVIDENCE_TYPES } from "@/lib/types";

const Patch = z.object({
  day: DayString.optional(),
  category: z.enum(EVENT_CATEGORIES).optional(),
  severity: z.number().int().min(1).max(5).optional(),
  title: z.string().trim().min(1).max(120).optional(),
  explanation: z.string().trim().max(2000).optional(),
  evidenceType: z.enum(EVIDENCE_TYPES).optional(),
  people: z.array(z.enum(["self", "partner"])).max(2).optional(),
  status: z.enum(["active", "dismissed"]).optional(),
});

type Ctx = { params: Promise<{ id: string }> };

// Correcting or dismissing an event re-runs the scoring straight away.
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const { conv } = await workspace(req);
  const { id } = await ctx.params;
  if (!updateEvent(conv.id, id, await body(req, Patch))) throw new HttpError(404, "Event not found.");
  recomputeScores(conv.id);
  return Response.json({ ok: true });
});

export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const { conv } = await workspace(req);
  const { id } = await ctx.params;
  if (!deleteEvent(conv.id, id)) throw new HttpError(409, "Only events you added can be deleted. Dismiss AI events instead.");
  recomputeScores(conv.id);
  return Response.json({ ok: true });
});
