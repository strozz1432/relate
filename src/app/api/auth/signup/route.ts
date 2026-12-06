import { blocked, clientIp, hit } from "@/lib/limits";
import { z } from "zod";
import { createUser, findUserByEmail, HttpError, route, startSession, assertSameOrigin } from "@/lib/auth";
import { body } from "@/lib/api";
import { db } from "@/lib/db";
import { findInvite } from "@/lib/sharing";

const Schema = z.object({ email: z.email().max(200), password: z.string().min(10, "Use at least 10 characters.").max(200), invite: z.string().max(100).optional(), adult: z.literal(true, "Confirm that you are 18 or older to create an account.") });

export const POST = route(async (req) => {
  await assertSameOrigin(req);
  // One address may create ten accounts an hour: enough for a household, not for a flood.
  const from = `signup:${clientIp(req)}`;
  if (blocked(from, 10)) throw new HttpError(429, "Too many new accounts from this address. Try again later.");
  const { email, password, invite } = await body(req, Schema);
  // SIGNUP_MODE=invite: only the first account and people holding a valid invite link may register.
  // Without it anyone may; a new bubble has no Claude access until its owner adds their own key.
  if (process.env.SIGNUP_MODE === "invite") {
    const users = (db().prepare("SELECT COUNT(*) n FROM users").get() as { n: number }).n;
    if (users > 0 && !(invite && findInvite(invite)?.state === "open")) throw new HttpError(403, "This server only accepts new accounts through an invite link.");
  }
  const normal = email.trim().toLowerCase();
  if (findUserByEmail(normal)) throw new HttpError(409, "An account with this email already exists. Sign in instead.");
  hit(from, 60 * 60_000);
  const user = createUser(normal, password);
  await startSession(user.id);
  return Response.json({ ok: true });
});
