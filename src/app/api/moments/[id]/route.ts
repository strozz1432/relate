import { z } from "zod";
import { HttpError, route } from "@/lib/auth";
import { body, DayString, session } from "@/lib/api";
import { deleteMoment, updateMoment } from "@/lib/moments";

const Schema = z.object({ day: DayString, title: z.string().trim().min(1).max(120), note: z.string().trim().max(4000) });
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const { user } = await session(req);
  if (!updateMoment(user.id, (await ctx.params).id, await body(req, Schema))) throw new HttpError(404, "That entry no longer exists.");
  return Response.json({ ok: true });
});

export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const { user } = await session(req);
  if (!deleteMoment(user.id, (await ctx.params).id)) throw new HttpError(404, "That entry no longer exists.");
  return Response.json({ ok: true });
});
