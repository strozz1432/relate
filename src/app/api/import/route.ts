import { requireOwner } from "@/lib/auth";
import { z } from "zod";
import { HttpError, route } from "@/lib/auth";
import { body, session } from "@/lib/api";
import { SOURCES } from "@/lib/importers/read";
import { latestJob } from "@/lib/analysis/engine";
import { addSource, bumpImportSeq, conversationSpan, createConversation, deleteConversations, finishImport, getSource, listSources, recomputeScores, removeSource, upsertMessages, analysisCoverage } from "@/lib/store";

// Import happens in three steps so the browser can show real progress on large exports:
// start (create or match the conversation), chunk (repeat), finish.

const Message = z.object({
  externalId: z.string().max(40),
  senderId: z.string().max(80),
  sentAt: z.number().int(),
  localIso: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/),
  kind: z.enum(["text", "voice", "media"]),
  text: z.string().max(20000),
  editedAt: z.number().int().optional(),
  replyToExternalId: z.string().max(40).optional(),
});

const Schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    source: z.enum(SOURCES),
    chat: z.object({ externalId: z.string().max(80), title: z.string().max(200) }),
    selfId: z.string().max(80),
    partnerId: z.string().max(80),
    replace: z.boolean().optional(),
  }),
  z.object({ action: z.literal("chunk"), source: z.enum(SOURCES), seq: z.number().int(), messages: z.array(Message).max(3000) }),
  z.object({ action: z.literal("finish"), source: z.enum(SOURCES), seq: z.number().int(), firstSentAt: z.number().int(), lastSentAt: z.number().int() }),
]);

export const POST = route(async (req) => {
  const { user, state, conv } = await session(req);
  requireOwner(user);
  if (!state) throw new HttpError(409, "Finish onboarding first.");
  const input = await body(req, Schema);

  if (input.action === "start") {
    if (input.selfId === input.partnerId) throw new HttpError(400, "Choose two different people.");
    const chat = { source: input.source, externalId: input.chat.externalId, title: input.chat.title, selfExternalId: input.selfId, partnerExternalId: input.partnerId };
    let target = conv?.isDemo ? null : conv;
    if (conv?.isDemo) deleteConversations(user.id);
    const had = target ? getSource(target.id, input.source) : null;
    // The same chat again is merged. A different chat from an app that is already in this bubble
    // would mix two conversations, so that needs a clear yes first. A new app is simply added.
    const sameChat = !!had && had.externalId === chat.externalId && had.selfExternalId === chat.selfExternalId;
    if (target && had && !sameChat) {
      if (!input.replace) return Response.json({ error: "A different chat from this app is already imported.", needsReplace: true, current: had.title }, { status: 409 });
      removeSource(target.id, input.source);
    }
    if (!target) target = createConversation(user.id, { ...chat, selfName: state.profile.name, partnerName: state.profile.partnerName, isDemo: false });
    else if (!sameChat) addSource(target.id, chat);
    return Response.json({ seq: bumpImportSeq(target.id), merged: sameChat, added: !!conv && !conv.isDemo && !had });
  }

  if (!conv || conv.isDemo) throw new HttpError(409, "Start the import first.");
  if (input.seq !== conv.importSeq) throw new HttpError(409, "This import was superseded by a newer one.");
  const src = getSource(conv.id, input.source);
  if (!src) throw new HttpError(409, "Start the import first.");

  if (input.action === "chunk") return Response.json(upsertMessages(conv, input.seq, input.messages, src));

  const { removed } = finishImport(conv, input.seq, input.firstSentAt, input.lastSentAt, src.source);
  recomputeScores(conv.id);
  return Response.json({ removed, span: conversationSpan(conv.id), coverage: analysisCoverage(conv.id) });
});

// Takes one app out of the bubble. The last one cannot go this way: that is deleting the bubble.
export const DELETE = route(async (req) => {
  const { user, conv } = await session(req);
  requireOwner(user);
  const { source } = await body(req, z.object({ source: z.enum(SOURCES) }));
  if (!conv || conv.isDemo) throw new HttpError(409, "Nothing imported.");
  const all = listSources(conv.id);
  if (!all.some((x) => x.source === source)) throw new HttpError(404, "That app is not in this bubble.");
  if (all.length === 1) throw new HttpError(409, "This is the only app in the bubble. To remove it, delete the bubble in Settings.");
  if (latestJob(conv.id)?.status === "running") throw new HttpError(409, "Stop the reading that is in progress first.");
  removeSource(conv.id, source);
  recomputeScores(conv.id);
  return Response.json({ sources: listSources(conv.id) });
});
