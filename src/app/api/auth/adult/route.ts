import { confirmAdult, requireRealUserApi, route } from "@/lib/auth";

export const POST = route(async (req) => {
  const me = await requireRealUserApi(req);
  confirmAdult(me.id);
  return Response.json({ ok: true });
});
