import crypto from "node:crypto";
import { handleUpdate, telegramConfigured, webhookSecret } from "@/lib/telegram";

// Called by Telegram, not by a browser. Telegram proves itself with the secret we gave it
// when the webhook was registered.
export async function POST(req: Request) {
  if (!telegramConfigured()) return new Response("not configured", { status: 404 });
  const given = Buffer.from(req.headers.get("x-telegram-bot-api-secret-token") ?? "");
  const expected = Buffer.from(webhookSecret());
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return new Response("forbidden", { status: 403 });
  try {
    await handleUpdate(await req.json());
  } catch (e) {
    console.error("telegram update failed", e instanceof Error ? e.message : e);
  }
  return Response.json({ ok: true }); // always 200, or Telegram keeps re-sending the same update
}
