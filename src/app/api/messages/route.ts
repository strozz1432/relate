import { HttpError, route } from "@/lib/auth";
import { workspace } from "@/lib/api";
import { messagesAround, messagesBetween, messagesByIds, type Message } from "@/lib/store";

// ?ids=1,2,3 returns those messages, each with a little surrounding conversation.
// ?day=YYYY-MM-DD returns that day's messages.
export const GET = route(async (req) => {
  const { conv } = await workspace(req);
  const url = new URL(req.url);
  const day = url.searchParams.get("day");
  if (day) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new HttpError(400, "Bad day.");
    const mark = new Set((url.searchParams.get("hi") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 60));
    const messages = messagesBetween(conv.id, day, day, 2000);
    return Response.json({ messages, highlighted: messages.filter((m) => mark.has(m.id)).map((m) => m.id) });
  }
  const ids = (url.searchParams.get("ids") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 60);
  if (ids.length === 0) throw new HttpError(400, "No message ids.");
  const found = messagesByIds(conv.id, ids);
  const seen = new Map<number, Message>();
  for (const m of found) for (const c of messagesAround(conv.id, m.id, 3, 3)) seen.set(c.id, c);
  const messages = [...seen.values()].sort((a, b) => a.sentAt - b.sentAt || a.id - b.id);
  return Response.json({ messages, highlighted: found.map((m) => m.id) });
});
