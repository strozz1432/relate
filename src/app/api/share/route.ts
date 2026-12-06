import { z } from "zod";
import { requireOwner, route } from "@/lib/auth";
import { body, session } from "@/lib/api";
import { createInvite, listShares } from "@/lib/sharing";

export const GET = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  return Response.json({ shares: listShares(user.id) });
});

export const POST = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  const { role } = await body(req, z.object({ role: z.enum(["read", "edit"]) }));
  const { token } = createInvite(user.id, role);
  return Response.json({ path: `/invite/${token}`, shares: listShares(user.id) });
});
