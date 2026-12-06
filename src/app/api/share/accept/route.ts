import { z } from "zod";
import { currentUser, HttpError, requireRealUserApi, route, setBubble } from "@/lib/auth";
import { body } from "@/lib/api";
import { acceptInvite, leaveShare } from "@/lib/sharing";

// These act on the signed-in account itself, not on the bubble it is viewing.
export const POST = route(async (req) => {
  const me = await requireRealUserApi(req);
  if (!me.adult) throw new HttpError(403, "Confirm that you are 18 or older first.");
  const { token } = await body(req, z.object({ token: z.string().min(10).max(100) }));
  await setBubble(acceptInvite(token, me.id));
  return Response.json({ ok: true });
});

/** Leave the shared bubble currently being viewed. */
export const DELETE = route(async (req) => {
  await requireRealUserApi(req);
  const user = await currentUser();
  if (!user || user.role === "owner") throw new HttpError(409, "You are not viewing a bubble that was shared with you.");
  leaveShare(user.actorId, user.id);
  await setBubble(null);
  return Response.json({ ok: true });
});
