import { z } from "zod";
import { HttpError, requireOwner, route } from "@/lib/auth";
import { body, session } from "@/lib/api";
import { keyInfo, keyKind, mayUseServer, removeKey, saveKey } from "@/lib/analysis/credentials";
import { aiConfigured, describeAiError, ping, withCredential } from "@/lib/analysis/llm";

// The bubble's own Claude key. It is checked with one tiny request, stored encrypted, and never
// sent back to the browser: only its last four characters are shown.

const status = (ownerId: string) => {
  const server = mayUseServer(ownerId);
  return { key: keyInfo(ownerId), server, serverReady: server && withCredential("server", aiConfigured) };
};

export const GET = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  return Response.json(status(user.id));
});

export const PUT = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  const { secret } = await body(req, z.object({ secret: z.string().trim().min(20).max(400) }));
  const kind = keyKind(secret);
  if (!kind) throw new HttpError(400, "That doesn't look like an Anthropic API key (sk-ant-api…) or a Claude subscription token (sk-ant-oat…).");
  try {
    await withCredential({ kind, secret }, ping);
  } catch (e) {
    throw new HttpError(400, `The key was not saved because a test request failed. ${withCredential({ kind, secret }, () => describeAiError(e))}`);
  }
  saveKey(user.id, kind, secret);
  return Response.json(status(user.id));
});

export const DELETE = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  removeKey(user.id);
  return Response.json(status(user.id));
});
