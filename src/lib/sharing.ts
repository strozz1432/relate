import crypto from "node:crypto";
import { db, now } from "./db";
import { randomId } from "./crypto";
import { HttpError } from "./auth";
import { getProfile } from "./store";

export type ShareRole = "read" | "edit";
export type Share = { id: string; role: ShareRole; memberEmail: string | null; createdAt: number; acceptedAt: number | null };

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("base64url");

/** Returns the secret for the invite link. It is shown once; only its hash is kept. The link works for one person and does not expire: it stays valid until someone uses it or the owner cancels it. Access, once accepted, lasts until the owner removes it. */
export function createInvite(ownerId: string, role: ShareRole): { id: string; token: string } {
  const open = (db().prepare("SELECT COUNT(*) n FROM shares WHERE owner_id = ?").get(ownerId) as { n: number }).n;
  if (open >= 12) throw new HttpError(409, "Remove an existing invite or person first (12 at most).");
  const id = randomId();
  const token = crypto.randomBytes(24).toString("base64url");
  db().prepare("INSERT INTO shares (id, owner_id, token_hash, role, created_at) VALUES (?, ?, ?, ?, ?)").run(id, ownerId, sha(token), role, now());
  return { id, token };
}

export function listShares(ownerId: string): Share[] {
  const rows = db().prepare("SELECT s.id, s.role, s.created_at, s.accepted_at, s.member_id, u.email FROM shares s LEFT JOIN users u ON u.id = s.member_id WHERE s.owner_id = ? ORDER BY s.created_at DESC").all(ownerId) as { id: string; role: ShareRole; created_at: number; accepted_at: number | null; member_id: string | null; email: string | null }[];
  return rows.map((r) => ({ id: r.id, role: r.role, memberEmail: r.email, createdAt: r.created_at, acceptedAt: r.accepted_at }));
}

export const setShareRole = (ownerId: string, id: string, role: ShareRole) => db().prepare("UPDATE shares SET role = ? WHERE id = ? AND owner_id = ?").run(role, id, ownerId).changes > 0;
export const removeShare = (ownerId: string, id: string) => db().prepare("DELETE FROM shares WHERE id = ? AND owner_id = ?").run(id, ownerId).changes > 0;
export const leaveShare = (memberId: string, ownerId: string) => db().prepare("DELETE FROM shares WHERE member_id = ? AND owner_id = ?").run(memberId, ownerId).changes > 0;

export type Invite = { ownerId: string; ownerName: string; partnerName: string; role: ShareRole; state: "open" | "taken" };

export function findInvite(token: string): Invite | null {
  const r = db().prepare("SELECT owner_id, role, member_id, created_at FROM shares WHERE token_hash = ?").get(sha(token)) as { owner_id: string; role: ShareRole; member_id: string | null; created_at: number } | undefined;
  if (!r) return null;
  const profile = getProfile(r.owner_id)?.profile;
  return { ownerId: r.owner_id, ownerName: profile?.name ?? "Someone", partnerName: profile?.partnerName ?? "", role: r.role, state: r.member_id ? "taken" : "open" };
}

export function acceptInvite(token: string, memberId: string) {
  const inv = findInvite(token);
  if (!inv) throw new HttpError(404, "This invite link is not valid. Ask for a new one.");
  if (inv.state === "taken") throw new HttpError(409, "This invite has already been used. Ask for a new one.");
  if (inv.ownerId === memberId) throw new HttpError(409, "This is your own invite. Send the link to your partner.");
  db().transaction(() => {
    db().prepare("DELETE FROM shares WHERE member_id = ? AND owner_id = ?").run(memberId, inv.ownerId); // re-invited: the new role replaces the old
    db().prepare("UPDATE shares SET member_id = ?, accepted_at = ? WHERE token_hash = ? AND member_id IS NULL").run(memberId, now(), sha(token));
  })();
  return inv.ownerId;
}
