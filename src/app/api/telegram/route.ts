import { headers } from "next/headers";
import { z } from "zod";
import { requireOwner, route } from "@/lib/auth";
import { body, session } from "@/lib/api";
import { setupWebhook, telegramStatus, unlinkTelegram, watchChat } from "@/lib/telegram";

async function origin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const local = /^(localhost|127\.|\[::1\])/.test(host);
  return `${h.get("x-forwarded-proto") ?? (local ? "http" : "https")}://${host}`;
}

export const GET = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  return Response.json(await telegramStatus(user.id, await origin()));
});

const Schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("setup") }),
  z.object({ action: z.literal("watch"), chatId: z.string().max(40).nullable(), tz: z.string().max(60) }),
  z.object({ action: z.literal("unlink") }),
]);

export const POST = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  const input = await body(req, Schema);
  if (input.action === "setup") await setupWebhook(await origin());
  if (input.action === "watch") watchChat(user.id, input.chatId, input.tz);
  if (input.action === "unlink") unlinkTelegram(user.id);
  return Response.json(await telegramStatus(user.id, await origin()));
});
