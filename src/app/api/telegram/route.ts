import { headers } from "next/headers";
import { z } from "zod";
import { HttpError, requireOwner, route } from "@/lib/auth";
import { mayUseServer } from "@/lib/analysis/credentials";
import { body, session } from "@/lib/api";
import { setupWebhook, telegramStatus, unlinkTelegram, watchChat } from "@/lib/telegram";

/**
 * The address Telegram should deliver to. It comes from the server's configuration, never from
 * the request: the request's Host headers can be set by whoever sends it, and the bot would
 * then be pointed, with its secret, at an address of their choosing.
 */
async function origin() {
  const set = process.env.PUBLIC_URL?.trim().replace(/\/+$/, "");
  if (set) return set;
  const host = (await headers()).get("host") ?? "";
  return /^(localhost|127\.|\[::1\])/.test(host) ? `http://${host}` : "";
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
  if (input.action === "setup") {
    // The bot is one per server, so only the person running the server may point it somewhere.
    if (!mayUseServer(user.id)) throw new HttpError(403, "Only the person who runs this server can switch the bot on.");
    await setupWebhook(await origin());
  }
  if (input.action === "watch") watchChat(user.id, input.chatId, input.tz);
  if (input.action === "unlink") unlinkTelegram(user.id);
  return Response.json(await telegramStatus(user.id, await origin()));
});
