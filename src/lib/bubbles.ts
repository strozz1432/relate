import { db } from "./db";
import { getConversation, getProfile } from "./store";

export type Bubble = { ownerId: string; self: string; partner: string; role: "owner" | "edit" | "read"; score: number | null; people: number; isDemo: boolean };

function describe(ownerId: string, role: Bubble["role"]): Bubble | null {
  const state = getProfile(ownerId);
  if (!state?.onboardedAt) return null;
  const conv = getConversation(ownerId);
  const score = conv ? (db().prepare("SELECT overall FROM daily_scores WHERE conversation_id = ? ORDER BY day DESC LIMIT 1").get(conv.id) as { overall: number } | undefined)?.overall ?? null : null;
  const members = (db().prepare("SELECT COUNT(*) n FROM shares WHERE owner_id = ? AND member_id IS NOT NULL").get(ownerId) as { n: number }).n;
  return { ownerId, self: state.profile.name, partner: state.profile.partnerName, role, score, people: 1 + members, isDemo: !!conv?.isDemo };
}

/** Every bubble this person can open: their own first, then the ones they were invited to. */
export function listBubbles(meId: string): Bubble[] {
  const shared = db().prepare("SELECT owner_id, role FROM shares WHERE member_id = ? ORDER BY accepted_at").all(meId) as { owner_id: string; role: "edit" | "read" }[];
  return [describe(meId, "owner"), ...shared.map((s) => describe(s.owner_id, s.role))].filter((b): b is Bubble => b !== null);
}

export const canOpen = (meId: string, ownerId: string) => ownerId === meId || !!db().prepare("SELECT 1 FROM shares WHERE member_id = ? AND owner_id = ?").get(meId, ownerId);
