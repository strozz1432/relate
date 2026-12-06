import { z } from "zod";
import { HttpError, requireRealUserApi, route, setBubble } from "@/lib/auth";
import { body } from "@/lib/api";
import { canOpen } from "@/lib/bubbles";

/** Choose which bubble to look at. */
export const POST = route(async (req) => {
  const me = await requireRealUserApi(req);
  const { ownerId } = await body(req, z.object({ ownerId: z.string().max(40) }));
  const target = ownerId === "mine" ? me.id : ownerId;
  if (!canOpen(me.id, target)) throw new HttpError(404, "You no longer have access to that bubble.");
  await setBubble(target === me.id ? null : target);
  return Response.json({ ok: true });
});
