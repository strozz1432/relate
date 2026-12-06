import { z } from "zod";
import { HttpError, route } from "@/lib/auth";
import { body, session } from "@/lib/api";
import { CLOTH_IDS } from "@/lib/pet";
import { saveProfile } from "@/lib/store";

// The bubble's heart is shared by everyone in the bubble: its name, its clothes, where it is on
// the page and when it was last tickled. Its size is not stored: it is worked out from the scores.

export const GET = route(async (req) => {
  const { state } = await session(req);
  const pet = state?.profile.pet;
  return Response.json({ name: pet?.name ?? "", wearing: pet?.wearing ?? [], pos: pet?.pos ?? null, tickledAt: pet?.tickledAt ?? 0, rev: pet?.rev ?? 0 });
});

const Change = z.object({
  name: z.string().trim().max(30).optional(),
  wearing: z.array(z.enum(CLOTH_IDS)).max(CLOTH_IDS.length).optional(),
  pos: z.object({ fx: z.number().min(0).max(1), fy: z.number().min(0).max(1) }).optional(),
  tickle: z.literal(true).optional(),
});

export const PUT = route(async (req) => {
  const { user, state } = await session(req);
  if (user.role === "read") throw new HttpError(403, "You can view this bubble but not change it.");
  if (!state) throw new HttpError(409, "Finish onboarding first.");
  const change = await body(req, Change);
  const old = state.profile.pet;
  const rev = Math.max(Date.now(), (old?.rev ?? 0) + 1);
  const pet = {
    name: change.name ?? old?.name ?? "",
    wearing: change.wearing ? [...new Set(change.wearing)] : old?.wearing ?? [],
    pos: change.pos ?? old?.pos,
    tickledAt: change.tickle ? rev : old?.tickledAt,
    rev,
  };
  saveProfile(user.id, { ...state.profile, pet });
  return Response.json({ ok: true, rev });
});
