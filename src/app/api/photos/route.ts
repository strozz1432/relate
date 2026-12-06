import { HttpError, route } from "@/lib/auth";
import { session } from "@/lib/api";
import { addPhoto, MAX_PHOTO_BYTES } from "@/lib/moments";

// The request body is the image itself; ?moment= says which entry it belongs to.
export const POST = route(async (req) => {
  const { user } = await session(req);
  const moment = new URL(req.url).searchParams.get("moment");
  if (!moment) throw new HttpError(400, "Missing entry.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_PHOTO_BYTES) throw new HttpError(413, "That photo is too large.");
  const bytes = Buffer.from(await req.arrayBuffer());
  return Response.json({ id: addPhoto(user.id, moment, bytes) });
});
