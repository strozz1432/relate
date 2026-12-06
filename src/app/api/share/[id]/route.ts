import { z } from "zod";
import { HttpError, requireOwner, route } from "@/lib/auth";
import { body, session } from "@/lib/api";
import { listShares, removeShare, setShareRole } from "@/lib/sharing";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const { user } = await session(req);
  requireOwner(user);
  const { role } = await body(req, z.object({ role: z.enum(["read", "edit"]) }));
  if (!setShareRole(user.id, (await ctx.params).id, role)) throw new HttpError(404, "Not found.");
  return Response.json({ shares: listShares(user.id) });
});

export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const { user } = await session(req);
  requireOwner(user);
  if (!removeShare(user.id, (await ctx.params).id)) throw new HttpError(404, "Not found.");
  return Response.json({ shares: listShares(user.id) });
});
