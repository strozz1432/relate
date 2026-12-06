import { endSession, route, assertSameOrigin } from "@/lib/auth";

export const POST = route(async (req) => {
  await assertSameOrigin(req);
  await endSession();
  return Response.json({ ok: true });
});
