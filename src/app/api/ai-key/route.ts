import { z } from "zod";
import { HttpError, requireOwner, route } from "@/lib/auth";
import { body, session } from "@/lib/api";
import { keyInfo, keyKind, mayUseServer, removeKey, savedSecret, saveKey, withAi } from "@/lib/analysis/credentials";
import { aiCompany, aiConfigured, describeAiError, listModels, ping, withCredential } from "@/lib/analysis/llm";
import { setAiConsent } from "@/lib/store";
import { PROVIDER_IDS, PROVIDERS } from "@/lib/analysis/providers";

// The bubble's own AI key. It is checked before it is saved, stored encrypted, and never sent
// back to the browser: only its last four characters are shown.

const status = (ownerId: string) => {
  const server = mayUseServer(ownerId);
  return { key: keyInfo(ownerId), server, serverReady: server && withCredential("server", aiConfigured) };
};

/**
 * Permission to send message text was given for one company. If a change of key means the text
 * would now go to a different one, the permission is withdrawn and has to be given again.
 */
function changing(ownerId: string, change: () => void) {
  const before = withAi(ownerId, aiCompany);
  change();
  if (withAi(ownerId, aiCompany) !== before) setAiConsent(ownerId, false);
}

const Secret = z.string().trim().min(8).max(400);
const Provider = z.enum(PROVIDER_IDS);

/** The key typed just now, or the one already saved for this service. */
function secretFor(ownerId: string, provider: z.infer<typeof Provider>, typed?: string): string {
  const secret = typed || savedSecret(ownerId, provider);
  if (!secret) throw new HttpError(400, "Paste your key first.");
  return secret;
}

export const GET = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  return Response.json(status(user.id));
});

// Lists the models a key can use at another AI service. Asking for the list is free, and it
// only works with a valid key, so this is also how the key is checked.
export const POST = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  const input = await body(req, z.object({ provider: Provider, secret: Secret.optional() }));
  try {
    return Response.json({ models: await listModels({ kind: "openai", provider: input.provider, secret: secretFor(user.id, input.provider, input.secret) }) });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, describeAiError(e));
  }
});

export const PUT = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  const input = await body(req, z.union([
    z.object({ provider: z.literal("anthropic").optional(), secret: Secret }),
    z.object({ provider: Provider, secret: Secret.optional(), model: z.string().trim().min(1).max(200) }),
  ]));

  if ("model" in input) {
    const secret = secretFor(user.id, input.provider, input.secret);
    let models: string[];
    try {
      models = await listModels({ kind: "openai", provider: input.provider, secret });
    } catch (e) {
      throw new HttpError(400, `The key was not saved. ${describeAiError(e)}`);
    }
    if (!models.includes(input.model)) throw new HttpError(400, `${PROVIDERS[input.provider].company} doesn't list the model "${input.model}" for this key.`);
    changing(user.id, () => saveKey(user.id, "openai", secret, { provider: input.provider, model: input.model }));
    return Response.json(status(user.id));
  }

  const kind = keyKind(input.secret);
  if (!kind) throw new HttpError(400, "That doesn't look like an Anthropic API key (sk-ant-api…) or a Claude subscription token (sk-ant-oat…). For another service, choose it in the list first.");
  try {
    await withCredential({ kind, secret: input.secret }, ping);
  } catch (e) {
    throw new HttpError(400, `The key was not saved because a test request failed. ${withCredential({ kind, secret: input.secret }, () => describeAiError(e))}`);
  }
  changing(user.id, () => saveKey(user.id, kind, input.secret));
  return Response.json(status(user.id));
});

export const DELETE = route(async (req) => {
  const { user } = await session(req);
  requireOwner(user);
  changing(user.id, () => removeKey(user.id));
  return Response.json(status(user.id));
});
