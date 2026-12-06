import { z } from "zod";
import { route } from "@/lib/auth";
import { body, DayString, session } from "@/lib/api";
import { createMoment } from "@/lib/moments";

const MomentSchema = z.object({ day: DayString, title: z.string().trim().min(1).max(120), note: z.string().trim().max(4000) });

export const POST = route(async (req) => {
  const { user } = await session(req);
  return Response.json({ id: createMoment(user.id, user.actorId, await body(req, MomentSchema)) });
});
