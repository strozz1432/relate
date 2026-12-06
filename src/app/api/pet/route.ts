import { z } from "zod";
import { HttpError, route } from "@/lib/auth";
import { body, session } from "@/lib/api";
import { CLOTH_IDS } from "@/lib/pet";
import { saveProfile } from "@/lib/store";

// The heart's name and clothes. Its size is not stored: it is worked out from the scores.
export const PUT = route(async (req) => {
  const { user, state } = await session(req);
  if (user.role === "read") throw new HttpError(403, "You can view this bubble but not change it.");
  if (!state) throw new HttpError(409, "Finish onboarding first.");
  const pet = await body(req, z.object({ name: z.string().trim().max(30), wearing: z.array(z.enum(CLOTH_IDS)).max(CLOTH_IDS.length) }));
  saveProfile(user.id, { ...state.profile, pet: { name: pet.name, wearing: [...new Set(pet.wearing)] } });
  return Response.json({ ok: true });
});
