import { db } from "../db";
import { bumpImportSeq, createConversation, deleteConversations, finishImport, insertEvent, putDayAnalysis, recomputeScores, upsertMessages } from "../store";
import type { Profile } from "../types";
import { DEMO_PARTNER, DEMO_SELF, generateDemo } from "./generate";

/** Replaces the account's conversation with the labelled demo conversation. */
export function loadDemo(userId: string, profile: Profile) {
  deleteConversations(userId);
  const conv = createConversation(userId, {
    source: "demo", externalId: "demo", title: "Demo conversation", selfExternalId: DEMO_SELF, partnerExternalId: DEMO_PARTNER,
    selfName: profile.name, partnerName: profile.partnerName, isDemo: true,
  });
  const demo = generateDemo(profile.name, profile.partnerName);
  const seq = bumpImportSeq(conv.id);
  upsertMessages(conv, seq, demo.messages);
  finishImport(conv, seq, demo.messages[0].sentAt, demo.messages.at(-1)!.sentAt);

  const idOf = new Map((db().prepare("SELECT id, external_id FROM messages WHERE conversation_id = ?").all(conv.id) as { id: number; external_id: string }[]).map((r) => [r.external_id, r.id]));
  const ids = (refs: string[]) => refs.map((r) => idOf.get(r)!).filter(Boolean);
  const counts = new Map<string, number>();
  for (const m of demo.messages) counts.set(m.localIso.slice(0, 10), (counts.get(m.localIso.slice(0, 10)) ?? 0) + 1);

  db().transaction(() => {
    for (const d of demo.days) {
      putDayAnalysis(conv.id, d.day, 0, null, counts.get(d.day) ?? 0, { ...d.analysis, behaviours: d.analysis.behaviours.map((b) => ({ type: b.type, person: b.person, messageIds: ids(b.refs) })) });
    }
    for (const e of demo.events) {
      insertEvent(conv.id, { day: e.day, category: e.category, severity: e.severity, confidence: e.confidence, evidenceType: e.evidenceType, people: e.people, messageIds: ids(e.refs), title: e.title, explanation: e.explanation, source: "ai", needsReview: e.category === "potential_dishonesty" || e.category === "breakup_discussion" });
    }
  })();
  recomputeScores(conv.id);
  return conv;
}
