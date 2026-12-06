import { z } from "zod";
import { route } from "@/lib/auth";
import { body, DayString, workspace } from "@/lib/api";
import { insertEvent, recomputeScores } from "@/lib/store";
import { EVENT_CATEGORIES } from "@/lib/types";

const Schema = z.object({
  day: DayString,
  category: z.enum(EVENT_CATEGORIES),
  severity: z.number().int().min(1).max(5),
  title: z.string().trim().min(1).max(120),
  explanation: z.string().trim().max(2000),
  people: z.array(z.enum(["self", "partner"])).max(2),
});

export const POST = route(async (req) => {
  const { conv } = await workspace(req);
  const e = await body(req, Schema);
  const id = insertEvent(conv.id, { ...e, confidence: 1, evidenceType: "user", messageIds: [], source: "user", needsReview: false });
  recomputeScores(conv.id);
  return Response.json({ id });
});
