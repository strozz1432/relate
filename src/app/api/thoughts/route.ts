import { z } from "zod";
import { HttpError, route } from "@/lib/auth";
import { body, DayString, workspace } from "@/lib/api";
import { hasAiAccess, withAi } from "@/lib/analysis/credentials";
import { aiCompany, describeAiError, noAi } from "@/lib/analysis/llm";
import { helpWithThought } from "@/lib/analysis/thought-help";
import { blocked, forget, hit } from "@/lib/limits";
import { addThought, createVault, eraseVault, hasVault, listThoughts, openVault, removeThought, saveHelp, thoughtMarks } from "@/lib/thoughts";

// Private thoughts belong to the account that wrote them, never to the bubble: every query here
// is keyed on the signed-in person (actorId), so a partner in the same bubble gets nothing back.

const Password = z.string().min(6, "Use at least 6 characters.").max(200);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("setup"), password: Password }),
  z.object({ action: z.literal("unlock"), password: z.string().max(200) }),
  z.object({ action: z.literal("add"), password: z.string().max(200), text: z.string().trim().min(1).max(4000), day: DayString, weight: z.union([z.literal(1), z.literal(2), z.literal(3)]) }),
  z.object({ action: z.literal("remove"), password: z.string().max(200), id: z.string().max(80) }),
  z.object({ action: z.literal("help"), password: z.string().max(200), id: z.string().max(80) }),
  z.object({ action: z.literal("erase"), confirm: z.literal(true) }),
]);

/** Whether a password has been set, and where this person's own thoughts sit on the graph. */
export const GET = route(async (req) => {
  const { user, conv } = await workspace(req);
  return Response.json({ hasVault: hasVault(user.actorId), marks: thoughtMarks(conv.id, user.actorId) });
});

export const POST = route(async (req) => {
  const { user, state, profile, conv } = await workspace(req);
  const me = user.actorId;
  const b = await body(req, Body);
  const marks = () => thoughtMarks(conv.id, me);

  if (b.action === "erase") {
    eraseVault(me);
    return Response.json({ hasVault: false, marks: [] });
  }
  if (b.action === "setup") {
    if (hasVault(me)) throw new HttpError(409, "A password for your private thoughts is already set.");
    createVault(me, b.password);
    return Response.json({ hasVault: true, thoughts: [], marks: marks() });
  }

  // Everything else needs the password, and guessing it is slowed down.
  const limit = "thoughts:" + me;
  if (blocked(limit, 8)) throw new HttpError(429, "Too many wrong passwords. Wait ten minutes and try again.");
  const key = openVault(me, b.password);
  if (!key) {
    hit(limit, 10 * 60_000);
    throw new HttpError(403, "That is not the password for your private thoughts.");
  }
  forget(limit);

  if (b.action === "add") {
    const today = new Date().toISOString().slice(0, 10);
    addThought(conv.id, me, key, { day: b.day > today ? today : b.day, weight: b.weight, text: b.text });
  } else if (b.action === "remove") {
    removeThought(conv.id, me, b.id);
  } else if (b.action === "help") {
    const thought = listThoughts(conv.id, me, key).find((t) => t.id === b.id);
    if (!thought) throw new HttpError(404, "That thought is not there any more.");
    if (!hasAiAccess(user.id)) throw new HttpError(409, withAi(user.id, noAi));
    if (!state.aiConsentAt) throw new HttpError(409, `Confirm in Import that data may be sent to ${withAi(user.id, aiCompany)} first.`);
    try {
      saveHelp(conv.id, me, key, b.id, await withAi(user.id, () => helpWithThought(thought.text, profile)));
    } catch (e) {
      throw new HttpError(502, withAi(user.id, () => describeAiError(e)));
    }
  }
  return Response.json({ hasVault: true, thoughts: listThoughts(conv.id, me, key), marks: marks() });
});
