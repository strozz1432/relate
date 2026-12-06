import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db, now } from "../db";
import { randomId } from "../crypto";

const COOKIE = "ros_session";
const BUBBLE = "ros_bubble";
const SESSION_DAYS = 30;

export type Role = "owner" | "edit" | "read";
/** The signed-in person. */
export type Account = { id: string; email: string; adult: boolean };
/**
 * What the rest of the app works with. `id` is the owner of the dashboard being viewed, so every
 * existing query scopes to the right data; `actorId` is who is actually signed in. They differ
 * only for someone who accepted an invite to another person's dashboard.
 */
export type User = { id: string; email: string; actorId: string; role: Role; adult: boolean };

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt.${salt.toString("base64")}.${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [, salt, hash] = stored.split(".");
  const expected = Buffer.from(hash, "base64");
  const actual = crypto.scryptSync(password, Buffer.from(salt, "base64"), 64, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, actual);
}

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("base64url");

export function createUser(email: string, password: string): Account {
  const id = randomId();
  db()
    .prepare("INSERT INTO users (id, email, password_hash, created_at, adult_confirmed_at) VALUES (?, ?, ?, ?, ?)")
    .run(id, email, hashPassword(password), now(), now());
  // The very first account on a new server is the person running it (see credentials.ts).
  db().prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('server_ai_owner', ?)").run(id);
  return { id, email, adult: true };
}

export const confirmAdult = (userId: string) => db().prepare("UPDATE users SET adult_confirmed_at = COALESCE(adult_confirmed_at, ?) WHERE id = ?").run(now(), userId);

/** Which bubble the signed-in person is looking at: their own (null) or one shared with them. */
export async function setBubble(ownerId: string | null) {
  const jar = await cookies();
  if (ownerId) jar.set(BUBBLE, ownerId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 365 * 86400 });
  else jar.delete(BUBBLE);
}

export function findUserByEmail(email: string) {
  return db().prepare("SELECT id, email, password_hash FROM users WHERE email = ?").get(email) as
    | { id: string; email: string; password_hash: string }
    | undefined;
}

export async function startSession(userId: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = now() + SESSION_DAYS * 86400;
  db().prepare("DELETE FROM sessions WHERE expires_at < ?").run(now());
  db().prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(sha(token), userId, expires);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) db().prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha(token));
  jar.delete(COOKIE);
  jar.delete(BUBBLE);
}

export async function currentUser(): Promise<User | null> {
  const me = await realUser();
  if (!me) return null;
  const chosen = (await cookies()).get(BUBBLE)?.value;
  // The cookie only expresses a wish; access is decided by the shares table on every request.
  const share = chosen && chosen !== me.id ? (db().prepare("SELECT owner_id, role FROM shares WHERE member_id = ? AND owner_id = ?").get(me.id, chosen) as { owner_id: string; role: "edit" | "read" } | undefined) : undefined;
  return share ? { id: share.owner_id, email: me.email, actorId: me.id, role: share.role, adult: me.adult } : { ...me, actorId: me.id, role: "owner" };
}

/** The signed-in account itself, ignoring any shared dashboard. */
export async function realUser(): Promise<Account | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const row = db()
    .prepare(
      "SELECT u.id, u.email, u.adult_confirmed_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
    )
    .get(sha(token), now()) as { id: string; email: string; adult_confirmed_at: number | null } | undefined;
  return row ? { id: row.id, email: row.email, adult: row.adult_confirmed_at != null } : null;
}

/** For pages: send signed-out visitors to the sign-in screen. */
export async function requireUserPage(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!user.adult) redirect("/confirm-age");
  return user;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** For API routes: reject signed-out and cross-site requests. */
export async function requireUserApi(req: Request): Promise<User> {
  if (req.method !== "GET") await assertSameOrigin(req);
  const user = await currentUser();
  if (!user) throw new HttpError(401, "Sign in to continue.");
  if (!user.adult) throw new HttpError(403, "Confirm that you are 18 or older first.");
  if (req.method !== "GET" && user.role === "read") throw new HttpError(403, "You have view-only access to this dashboard.");
  return user;
}

/** For things only the dashboard's owner may do: importing, running analysis, settings, deleting, sharing. */
export function requireOwner(user: User) {
  if (user.role !== "owner") throw new HttpError(403, "Only the owner of this dashboard can do that.");
}

export async function requireRealUserApi(req: Request): Promise<Account> {
  if (req.method !== "GET") await assertSameOrigin(req);
  const me = await realUser();
  if (!me) throw new HttpError(401, "Sign in to continue.");
  return me;
}

export async function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = (await headers()).get("host");
  if (new URL(origin).host !== host) throw new HttpError(403, "Cross-site request blocked.");
}

/** Wraps a route handler so thrown HttpErrors become JSON responses. */
export function route<A extends unknown[]>(fn: (req: Request, ...rest: A) => Promise<Response>) {
  return async (req: Request, ...rest: A): Promise<Response> => {
    try {
      return await fn(req, ...rest);
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: "Something went wrong on the server." }, { status: 500 });
    }
  };
}
