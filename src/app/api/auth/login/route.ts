import { z } from "zod";
import { findUserByEmail, hashPassword, HttpError, route, startSession, verifyPassword, assertSameOrigin } from "@/lib/auth";
import { body } from "@/lib/api";
import { blocked, clientIp, forget, hit } from "@/lib/limits";

const Schema = z.object({ email: z.string().max(200), password: z.string().max(200) });

// Slows down password guessing three ways: five failures for one email from one address lock
// that pair for five minutes (so a stranger cannot lock someone else out by failing on purpose);
// one address may fail 30 times in ten minutes across all emails; and one email may fail 40
// times in ten minutes across all addresses.
const MIN5 = 5 * 60_000, MIN10 = 10 * 60_000;
const TOO_MANY = "Too many attempts. Try again in a few minutes.";
// Checked when the email is unknown, so the answer takes as long as for a real account.
let dummy: string | null = null;

export const POST = route(async (req) => {
  await assertSameOrigin(req);
  const { email, password } = await body(req, Schema);
  const key = email.trim().toLowerCase();
  const ip = clientIp(req);
  const pair = `login:${ip}:${key}`, byIp = `login-ip:${ip}`, byEmail = `login-email:${key}`;
  if (blocked(pair, 5) || blocked(byIp, 30) || blocked(byEmail, 40)) throw new HttpError(429, TOO_MANY);
  const user = findUserByEmail(key);
  const ok = verifyPassword(password, user?.password_hash ?? (dummy ??= hashPassword("not a real account"))) && !!user;
  if (!ok) {
    hit(pair, MIN5);
    hit(byIp, MIN10);
    hit(byEmail, MIN10);
    throw new HttpError(401, "Email or password is incorrect.");
  }
  forget(pair);
  await startSession(user!.id);
  return Response.json({ ok: true });
});
