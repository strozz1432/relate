import { z } from "zod";
import { HttpError, route, requireOwner } from "@/lib/auth";
import { body, workspace } from "@/lib/api";
import { runAnalyst, type AnalystEvent } from "@/lib/analysis/analyst";
import { aiCompany, aiConfigured, describeAiError, noAi } from "@/lib/analysis/llm";
import { withAi } from "@/lib/analysis/credentials";
import { db, now } from "@/lib/db";
import { decryptJson, encryptJson } from "@/lib/crypto";

type Stored = { text: string; validIds?: number[] };

function history(convId: string) {
  return (db().prepare("SELECT id, role, content_enc FROM analyst_messages WHERE conversation_id = ? ORDER BY id").all(convId) as { id: number; role: "user" | "assistant"; content_enc: string }[])
    .map((r) => ({ id: r.id, role: r.role, ...decryptJson<Stored>(r.content_enc) }));
}

export const GET = route(async (req) => {
  const { conv, state, user } = await workspace(req);
  return Response.json({ messages: history(conv.id), aiConfigured: withAi(user.id, aiConfigured), company: withAi(user.id, aiCompany), consent: !!state.aiConsentAt });
});

export const DELETE = route(async (req) => {
  const { user, conv } = await workspace(req);
  // The thread belongs to the bubble; only its owner may wipe it.
  requireOwner(user);
  db().prepare("DELETE FROM analyst_messages WHERE conversation_id = ?").run(conv.id);
  return Response.json({ ok: true });
});

export const POST = route(async (req) => {
  const { conv, profile, state, user } = await workspace(req);
  const { question } = await body(req, z.object({ question: z.string().trim().min(1).max(2000) }));
  if (!withAi(user.id, aiConfigured)) throw new HttpError(409, withAi(user.id, noAi));
  if (!state.aiConsentAt) throw new HttpError(409, `Allow sending message text to ${withAi(user.id, aiCompany)} in Settings to use the analyst.`);

  // Recent turns only: older ones stay visible in the thread but are not re-sent.
  const prior = history(conv.id).slice(-12).map((m) => ({ role: m.role, content: m.text }));
  const save = db().prepare("INSERT INTO analyst_messages (conversation_id, role, content_enc, created_at) VALUES (?, ?, ?, ?)");
  save.run(conv.id, "user", encryptJson({ text: question } satisfies Stored), now());

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: AnalystEvent) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
      try {
        await withAi(user.id, () => runAnalyst({
          conv, profile, history: prior, question, signal: req.signal,
          emit: (e) => {
            if (e.type === "done" && e.text) save.run(conv.id, "assistant", encryptJson({ text: e.text, validIds: e.validIds } satisfies Stored), now());
            send(e);
          },
        }));
      } catch (e) {
        if (!req.signal.aborted) send({ type: "error", message: withAi(user.id, () => describeAiError(e)) });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
});
