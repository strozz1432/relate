import { HttpError, route } from "@/lib/auth";
import { session } from "@/lib/api";
import { deletePhoto, readPhoto } from "@/lib/moments";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (req: Request, ctx: Ctx) => {
  const { user } = await session(req);
  const photo = readPhoto(user.id, (await ctx.params).id);
  if (!photo) throw new HttpError(404, "Not found.");
  return new Response(new Uint8Array(photo.data), { headers: { "Content-Type": photo.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=86400", "Content-Disposition": "inline" } });
});

export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const { user } = await session(req);
  if (!deletePhoto(user.id, (await ctx.params).id)) throw new HttpError(404, "Not found.");
  return Response.json({ ok: true });
});
