import { requireOwner } from "@/lib/auth";
import { z } from "zod";
import { route } from "@/lib/auth";
import { body, session } from "@/lib/api";
import { getProfile, saveProfile, setAiConsent } from "@/lib/store";
import { HttpError } from "@/lib/auth";
import { hasAiAccess } from "@/lib/analysis/credentials";
import { db } from "@/lib/db";
import { DYNAMICS } from "@/lib/types";

const ProfileSchema = z.object({
  name: z.string().trim().min(1).max(60),
  partnerName: z.string().trim().min(1).max(60),
  startedOn: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/),
  status: z.enum(["dating", "exclusive", "engaged", "married", "complicated", "ex"]),
  languages: z.enum(["english", "russian", "both", "other"]),
  otherLanguage: z.string().max(60).optional(),
  analyse: z.enum(["both", "self", "partner"]),
  platform: z.enum(["telegram", "whatsapp", "instagram", "tiktok", "other"]),
  importantEvents: z.string().max(4000),
  knownProblems: z.string().max(4000),
  dynamics: z.array(z.enum(DYNAMICS)).max(DYNAMICS.length).optional(),
  aboutUs: z.string().max(4000).optional(),
});

export const PUT = route(async (req) => {
  const { user, conv } = await session(req);
  requireOwner(user);
  const profile = await body(req, ProfileSchema);
  // Creating a bubble: it needs its own AI key first, since it may not use anyone else's.
  if (!getProfile(user.id) && !hasAiAccess(user.id)) throw new HttpError(409, "Add your AI key first. A bubble can't be created without one.");
  // The settings form does not carry the heart, so keep what the bubble already has.
  saveProfile(user.id, { ...profile, pet: getProfile(user.id)?.profile.pet });
  // Keep the names shown in transcripts in step with the profile.
  if (conv) db().prepare("UPDATE conversations SET self_name = ?, partner_name = ? WHERE id = ?").run(profile.name, profile.partnerName, conv.id);
  return Response.json({ ok: true });
});

export const PATCH = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  const { aiConsent } = await body(req, z.object({ aiConsent: z.boolean() }));
  setAiConsent(user.id, aiConsent);
  return Response.json({ ok: true });
});
