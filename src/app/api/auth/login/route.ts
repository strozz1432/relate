import { z } from "zod";
import { findUserByEmail, HttpError, route, startSession, verifyPassword, assertSameOrigin } from "@/lib/auth";
import { body } from "@/lib/api";

const Schema = z.object({ email: z.string().max(200), password: z.string().max(200) });

// Slows down password guessing: five failures per email lock it for a few minutes.
const failures = new Map<string, { count: number; until: number }>();

export const POST = route(async (req) => {
  await assertSameOrigin(req);
  const { email, password } = await body(req, Schema);
  const key = email.trim().toLowerCase();
  const f = failures.get(key);
  if (f && f.count >= 5 && f.until > Date.now()) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
  const user = findUserByEmail(key);
  if (!user || !verifyPassword(password, user.password_hash)) {
    failures.set(key, { count: (f?.count ?? 0) + 1, until: Date.now() + 5 * 60_000 });
    throw new HttpError(401, "Email or password is incorrect.");
  }
  failures.delete(key);
  await startSession(user.id);
  return Response.json({ ok: true });
});
