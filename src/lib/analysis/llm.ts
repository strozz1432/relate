import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { PROVIDERS, type ProviderId } from "./providers";

// The only module that talks to Anthropic. Server-side only; credentials never reach the browser.
//
// Two ways in:
//   "api"          the Anthropic API, with ANTHROPIC_API_KEY or an `ant auth login` profile.
//   "claude-code"  the Claude Code program installed on this computer, which uses whatever it is
//                  signed in with (for example a Claude Max plan). No API key involved. This is
//                  for running the app yourself on your own machine.

//   "openai"       another AI service a bubble's owner connected with their own key (OpenAI,
//                  Gemini, OpenRouter and others; see providers.ts). Plain HTTPS, no SDK.

export type Backend = "api" | "claude-code" | "openai";
export const TIERS = ["fast", "balanced", "thorough"] as const;
export type Tier = (typeof TIERS)[number];
export type Effort = "low" | "medium" | "high";

const API_MODELS: Record<Tier, string> = { fast: "claude-haiku-5-5", balanced: "claude-sonnet-5-5", thorough: process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5" };
const CLI_MODELS: Record<Tier, string> = { fast: "haiku", balanced: "sonnet", thorough: "opus" };
export const TIER_LABEL: Record<Tier, string> = { fast: "Haiku", balanced: "Sonnet", thorough: "Opus" };

/** If the model declines a request on policy grounds, the API retries on its default fallback model. */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/**
 * Whose Claude access a request uses. Each bubble can carry its own key, so one person's reading
 * never spends another's credits:
 *   an object   the bubble's own Anthropic API key, its own Claude subscription token, or its
 *               own key for another AI service together with the model it chose there
 *   "server"    whatever this server is set up with (see the two routes above)
 *   "none"      this bubble has no key and may not use the server's
 * Set with withCredential() around the work; code that runs outside one uses the server's.
 */
export type OtherCredential = { kind: "openai"; secret: string; provider: ProviderId; model: string; baseUrl?: string };
export type Credential = { kind: "api-key" | "claude-token"; secret: string } | OtherCredential | "server" | "none";
const current = new AsyncLocalStorage<Credential>();
export const withCredential = <T>(c: Credential, fn: () => T): T => current.run(c, fn);
// Outside withCredential there is no access at all: the server's own must be asked for by name.
const cred = (): Credential => current.getStore() ?? "none";

let cached: Anthropic | null = null;
const own = new Map<string, Anthropic>();
export function anthropic(): Anthropic {
  const c = cred();
  if (typeof c === "object" && c.kind === "api-key") {
    let client = own.get(c.secret);
    if (!client) {
      if (own.size > 50) own.clear();
      own.set(c.secret, (client = new Anthropic({ apiKey: c.secret })));
    }
    return client;
  }
  if (c !== "server") throw new AiError(noAi());
  return (cached ??= new Anthropic());
}

function hasApiCredentials(): boolean {
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) return true;
  try {
    const dir = path.join(os.homedir(), ".config", "anthropic");
    return fs.existsSync(dir) && fs.readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

let cliPath: string | null | undefined;
export function claudeCodePath(): string | null {
  if (cliPath !== undefined) return cliPath;
  const dirs = [...(process.env.PATH ?? "").split(path.delimiter), path.join(os.homedir(), ".local", "bin"), path.join(os.homedir(), ".claude", "local"), "/opt/homebrew/bin", "/usr/local/bin"];
  const found = process.env.CLAUDE_CODE_PATH ?? dirs.map((d) => path.join(d, "claude")).find((p) => {
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
  return (cliPath = found ?? null);
}

/** Which route AI requests take. AI_BACKEND=api|claude-code forces one; otherwise an API credential wins. */
export function aiBackend(): Backend | null {
  const c = cred();
  if (c === "none") return null;
  if (typeof c === "object") return c.kind === "openai" ? "openai" : c.kind === "api-key" ? "api" : claudeCodePath() ? "claude-code" : null;
  const forced = process.env.AI_BACKEND;
  if (forced === "api") return hasApiCredentials() ? "api" : null;
  if (forced === "claude-code") return claudeCodePath() ? "claude-code" : null;
  if (hasApiCredentials()) return "api";
  return claudeCodePath() ? "claude-code" : null;
}
export const aiConfigured = () => aiBackend() !== null;

const isTier = (t: unknown): t is Tier => TIERS.includes(t as Tier);
/** The lighter model is the default through Claude Code, where requests count against a plan's limits. */
export function defaultTier(): Tier {
  if (isTier(process.env.AI_TIER)) return process.env.AI_TIER;
  return aiBackend() === "claude-code" ? "fast" : "thorough";
}
/** The analyst and reports are a handful of requests, so they get the middle model through Claude Code. */
export function assistantTier(): Tier {
  if (isTier(process.env.AI_TIER)) return process.env.AI_TIER;
  return aiBackend() === "claude-code" ? "balanced" : "thorough";
}
export const apiModel = (tier: Tier) => API_MODELS[tier];
export const asTier = (t: unknown): Tier => (isTier(t) ? t : defaultTier());
export function modelFor(tier: Tier): string {
  const c = cred();
  if (typeof c === "object" && c.kind === "openai") return `${c.provider}/${c.model}`;
  return aiBackend() === "claude-code" ? `claude-code/${CLI_MODELS[tier]}` : API_MODELS[tier];
}
/** The company message text is sent to for this bubble, for the privacy wording. */
export function aiCompany(): string {
  const c = cred();
  return typeof c === "object" && c.kind === "openai" ? PROVIDERS[c.provider].company : "Anthropic";
}
/** The one model another service's key was saved with; null when the bubble uses Claude. */
export function otherModel(): string | null {
  const c = cred();
  return typeof c === "object" && c.kind === "openai" ? c.model : null;
}
/** How many analysis requests run at once. */
export const concurrency = () => Math.min(8, Math.max(1, Number(process.env.ANALYSIS_CONCURRENCY) || (aiBackend() === "claude-code" ? 4 : 3)));

/**
 * Rough wall-clock estimate for a run, shown before it starts. Most of the time goes on writing
 * the per-day output, so it scales with days more than with messages. Measured through Claude
 * Code with Haiku; the other two are scaled guesses, and a live figure replaces it once running.
 */
const PACE: Record<Tier, number> = { fast: 1, balanced: 2.2, thorough: 3.5 };
export const estimateSeconds = (days: number, batches: number): Record<Tier, number> =>
  Object.fromEntries(TIERS.map((t) => [t, Math.ceil(((days * 3.5 + batches * 8) * PACE[t]) / Math.min(concurrency(), Math.max(1, batches)))])) as Record<Tier, number>;

const NO_SERVER_AI = "No way to reach Claude from this server. Install and sign in to Claude Code, or add ANTHROPIC_API_KEY to .env.local, then restart.";
/** Why the AI can't be used right now, in words for the person. */
export function noAi(): string {
  const c = cred();
  if (c === "none") return "This bubble has no AI key yet. Its owner can add one in Settings, under AI access.";
  if (typeof c === "object" && c.kind === "openai") return "This bubble's AI key can't be used right now. Check it in Settings, under AI access.";
  if (typeof c === "object") return "Claude subscription tokens need the Claude Code program on the server, and it isn't installed. Use an Anthropic API key instead.";
  return NO_SERVER_AI;
}
const ownKey = () => typeof cred() === "object";

export class AiError extends Error {}

export function describeAiError(e: unknown): string {
  if (e instanceof AiError) return e.message;
  if (e instanceof Anthropic.AuthenticationError) return ownKey() ? "Anthropic rejected this bubble's key. Check it in Settings, under AI access." : "Anthropic rejected the credentials. Check ANTHROPIC_API_KEY in .env.local, then restart the server.";
  if (e instanceof Anthropic.PermissionDeniedError) return "This Anthropic account can't use the configured model.";
  if (e instanceof Anthropic.RateLimitError) return "Anthropic's rate limit was reached. Wait a minute, then resume.";
  if (e instanceof Anthropic.APIConnectionError) return "Couldn't reach Anthropic. Check the connection, then resume.";
  if (e instanceof Anthropic.APIError) return `Anthropic returned an error (${e.status ?? "no status"}): ${e.message}`;
  if (e instanceof Error && /credential|api key|apiKey|authToken/i.test(e.message)) return noAi();
  return e instanceof Error ? e.message : "Unknown error";
}

export const textOf = (content: { type: string; text?: string }[]) =>
  content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");

/* ---------- one structured request, on either backend ---------- */

export type Structured<T> = { status: "ok"; data: T; inputTokens: number; outputTokens: number } | { status: "refusal" | "truncated" | "invalid"; inputTokens: number; outputTokens: number };

export async function structured<T>(opts: { system: string; user: string; schema: z.ZodType<T>; tier: Tier; effort: Effort; maxTokens: number; cacheSystem?: boolean; signal?: AbortSignal }): Promise<Structured<T>> {
  const backend = aiBackend();
  if (!backend) throw new AiError(noAi());
  const done = (raw: unknown, inputTokens: number, outputTokens: number): Structured<T> => {
    const parsed = opts.schema.safeParse(raw);
    return parsed.success ? { status: "ok", data: parsed.data, inputTokens, outputTokens } : { status: "invalid", inputTokens, outputTokens };
  };

  if (backend === "openai") {
    const r = await chatJson(cred() as OtherCredential, { system: opts.system, user: opts.user, schema: cliSchema(opts.schema), maxTokens: opts.maxTokens, signal: opts.signal });
    if (r.stop === "content_filter") return { status: "refusal", inputTokens: r.inputTokens, outputTokens: r.outputTokens };
    if (r.stop === "length") return { status: "truncated", inputTokens: r.inputTokens, outputTokens: r.outputTokens };
    return done(looseJson(r.text), r.inputTokens, r.outputTokens);
  }

  if (backend === "claude-code") {
    const r = await runClaudeCode({ system: opts.system, prompt: opts.user, model: CLI_MODELS[opts.tier], effort: opts.effort, maxTokens: opts.maxTokens, jsonSchema: cliSchema(opts.schema), signal: opts.signal });
    if (r.stopReason === "refusal") return { status: "refusal", inputTokens: r.inputTokens, outputTokens: r.outputTokens };
    if (r.stopReason === "max_tokens") return { status: "truncated", inputTokens: r.inputTokens, outputTokens: r.outputTokens };
    return done(r.structured ?? safeJson(r.text), r.inputTokens, r.outputTokens);
  }

  const stream = anthropic().beta.messages.stream(
    {
      model: API_MODELS[opts.tier],
      max_tokens: opts.maxTokens,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: opts.effort, format: betaZodOutputFormat(opts.schema) },
      system: opts.cacheSystem ? [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }] : opts.system,
      messages: [{ role: "user", content: opts.user }],
    },
    { signal: opts.signal },
  );
  const message = await stream.finalMessage();
  const { input_tokens, output_tokens } = message.usage;
  if (message.stop_reason === "refusal") return { status: "refusal", inputTokens: input_tokens, outputTokens: output_tokens };
  if (message.stop_reason === "max_tokens") return { status: "truncated", inputTokens: input_tokens, outputTokens: output_tokens };
  return done(safeJson(textOf(message.content)), input_tokens, output_tokens);
}

/** Claude Code validates against a plain schema and rejects the "$schema" dialect header. */
function cliSchema(schema: z.ZodType): unknown {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  void _dialect;
  return rest;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/* ---------- other AI services (chat completions) ---------- */

const baseOf = (c: OtherCredential) => c.baseUrl ?? PROVIDERS[c.provider].baseUrl;

function serviceError(c: OtherCredential, status: number, body: string): AiError {
  const name = PROVIDERS[c.provider].company;
  const said = body.replace(/\s+/g, " ").slice(0, 240);
  if (status === 401 || status === 403) return new AiError(`${name} rejected this bubble's key. Check it in Settings, under AI access.`);
  if (status === 404) return new AiError(`${name} doesn't offer the model "${c.model}" to this key. Choose another model in Settings, under AI access.`);
  if (status === 402 || /insufficient|quota|billing|credit/i.test(said)) return new AiError(`The ${name} account has run out of credit or quota. Top it up, then resume. (${said})`);
  if (status === 429) return new AiError(`${name}'s rate limit was reached. Wait a minute, then resume.`);
  return new AiError(`${name} returned an error (${status}): ${said}`);
}

/** The models a key can use, which doubles as a free check that the key works. */
export async function listModels(c: Omit<OtherCredential, "model">): Promise<string[]> {
  let res: Response;
  try {
    res = await fetch(`${baseOf({ ...c, model: "" })}/models`, { headers: { Authorization: `Bearer ${c.secret}` }, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new AiError(`Couldn't reach ${PROVIDERS[c.provider].company}. Try again in a moment.`);
  }
  if (!res.ok) throw serviceError({ ...c, model: "" }, res.status, await res.text().catch(() => ""));
  const j = (await res.json().catch(() => null)) as { data?: { id?: string }[]; models?: { id?: string; name?: string }[] } | null;
  const ids = (j?.data ?? j?.models ?? []).map((m) => String(m.id ?? (m as { name?: string }).name ?? "").replace(/^models\//, "")).filter(Boolean);
  // Leave out what cannot read a chat: speech, images, embeddings, moderation.
  return [...new Set(ids)].filter((id) => !/embed|tts|whisper|dall-e|image|audio|moderation|realtime|transcri|rerank|guard|speech|video|sora|veo|imagen/i.test(id)).sort();
}

/**
 * One request that must come back as a JSON object. These services differ in the fine print
 * (the name of the output limit, whether a JSON mode exists), so a request the service rejects
 * as malformed is retried once without the limit, then once more without JSON mode; the shape
 * is spelled out in the prompt and checked by the caller either way.
 */
async function chatJson(c: OtherCredential, opts: { system: string; user: string; schema: unknown; maxTokens: number; signal?: AbortSignal }): Promise<{ text: string; stop: string | null; inputTokens: number; outputTokens: number }> {
  const system = `${opts.system}\n\n# Output format\nReply with one JSON object and nothing else: no explanation, no code fence. It must match this JSON Schema exactly:\n${JSON.stringify(opts.schema)}`;
  const base = { model: c.model, messages: [{ role: "system", content: system }, { role: "user", content: opts.user }] };
  const limit = c.provider === "openai" ? { max_completion_tokens: opts.maxTokens } : { max_tokens: opts.maxTokens };
  const attempts = [{ ...base, ...limit, response_format: { type: "json_object" } }, { ...base, response_format: { type: "json_object" } }, base];
  const signal = opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(900_000)]) : AbortSignal.timeout(900_000);

  let last: AiError | null = null;
  for (const body of attempts) {
    let res: Response;
    try {
      res = await fetch(`${baseOf(c)}/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${c.secret}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      throw new AiError(`Couldn't reach ${PROVIDERS[c.provider].company}. Check the connection, then resume.`);
    }
    if (res.status === 400 || res.status === 422) {
      last = serviceError(c, res.status, await res.text().catch(() => ""));
      continue;
    }
    if (!res.ok) throw serviceError(c, res.status, await res.text().catch(() => ""));
    const j = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string | null }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } } | null;
    const choice = j?.choices?.[0];
    return {
      text: choice?.message?.content ?? "",
      stop: choice?.message?.refusal ? "content_filter" : choice?.finish_reason ?? null,
      inputTokens: j?.usage?.prompt_tokens ?? 0,
      outputTokens: j?.usage?.completion_tokens ?? 0,
    };
  }
  throw last ?? new AiError("The AI service rejected the request.");
}

/** Some models wrap their JSON in a code fence or a sentence despite being told not to. */
function looseJson(text: string): unknown {
  const direct = safeJson(text.trim());
  if (direct !== null) return direct;
  const from = text.indexOf("{"), to = text.lastIndexOf("}");
  return from >= 0 && to > from ? safeJson(text.slice(from, to + 1)) : null;
}

/* ---------- Claude Code ---------- */

let workDir: string | null = null;
/** An empty folder to run Claude Code in, so it picks up no project files or instructions. */
const emptyDir = () => (workDir ??= fs.mkdtempSync(path.join(os.tmpdir(), "relationship-os-")));

type CliResult = { text: string; structured: unknown; stopReason: string | null; inputTokens: number; outputTokens: number };

/**
 * One request through `claude -p`: our own system prompt, no tools, no plugins, hooks, MCP servers
 * or saved session. The prompt goes in on stdin, so message text never appears in the process list.
 */
let isolated: string | null = null;
function isolatedConfigDir(): string {
  return (isolated ??= fs.mkdtempSync(path.join(os.tmpdir(), "relate-bubble-")));
}

function runClaudeCode(opts: { system: string; prompt: string; model: string; effort: Effort; maxTokens: number; jsonSchema?: unknown; signal?: AbortSignal }): Promise<CliResult> {
  const bin = claudeCodePath();
  if (!bin) throw new AiError(noAi());
  const args = ["-p", "--output-format", "json", "--model", opts.model, "--effort", opts.effort, "--tools", "", "--strict-mcp-config", "--safe-mode", "--no-session-persistence", "--disable-slash-commands", "--system-prompt", opts.system];
  if (opts.jsonSchema) args.push("--json-schema", JSON.stringify(opts.jsonSchema));

  // Claude Code must use its own sign-in here, not a stray key or the settings of a session that launched this server.
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(opts.maxTokens) };
  for (const k of Object.keys(env)) if (/^(ANTHROPIC_|CLAUDECODE$|CLAUDE_CODE_(ENTRYPOINT|SSE_PORT|SESSION))/.test(k)) delete env[k];
  // A bubble's own subscription token replaces the server's sign-in for this one request.
  const c = cred();
  const mine = typeof c === "object" && c.kind === "claude-token";
  if (mine) {
    env.CLAUDE_CODE_OAUTH_TOKEN = c.secret;
    // With an empty settings folder the program has no stored sign-in to fall back on, so a
    // bubble's bad or expired token fails instead of quietly using the server's account.
    env.CLAUDE_CONFIG_DIR = isolatedConfigDir();
  } else if (c !== "server") throw new AiError(noAi());

  return new Promise<CliResult>((resolve, reject) => {
    const child = spawn(bin, args, { cwd: emptyDir(), env, stdio: ["pipe", "pipe", "pipe"], signal: opts.signal });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => reject(e.name === "AbortError" ? e : new AiError(`Couldn't start Claude Code: ${e.message}`)));
    child.on("close", (code) => {
      let j: { is_error?: boolean; result?: string; structured_output?: unknown; stop_reason?: string | null; subtype?: string; usage?: { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number } } | null = null;
      try {
        j = JSON.parse(out.trim().split("\n").at(-1) ?? "");
      } catch {
        /* handled below */
      }
      const said = `${j?.result ?? ""} ${err} ${j ? "" : out}`.trim();
      if (!j || j.is_error || code !== 0) {
        if (/usage limit|limit reached|rate limit|out of (extra )?usage|quota/i.test(said)) return reject(new AiError(`Your Claude plan's usage limit was reached. Finished batches are kept; resume when the limit resets. (${said.slice(0, 160)})`));
        if (/log ?in|not authenticated|invalid api key|oauth|credential/i.test(said)) return reject(new AiError(mine ? "Claude rejected this bubble's subscription token. Make a new one with `claude setup-token` and save it in Settings." : "Claude Code isn't signed in. Open Terminal, run `claude`, sign in, then try again."));
        if (/max.*tokens|output token/i.test(said) || j?.subtype === "error_max_turns") return resolve({ text: "", structured: null, stopReason: "max_tokens", inputTokens: 0, outputTokens: 0 });
        return reject(new AiError(`Claude Code returned an error: ${said.slice(0, 300) || `exit code ${code}`}`));
      }
      const u = j.usage ?? {};
      resolve({
        text: j.result ?? "",
        structured: j.structured_output ?? null,
        stopReason: j.stop_reason ?? null,
        inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
        outputTokens: u.output_tokens ?? 0,
      });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(opts.prompt);
  });
}

/** One tiny request, to check that a key works before it is saved. Throws with the reason if not. */
export async function ping(): Promise<void> {
  const backend = aiBackend();
  if (!backend) throw new AiError(noAi());
  if (backend === "claude-code") await runClaudeCode({ system: "Reply with the single word OK.", prompt: "Say OK.", model: CLI_MODELS.fast, effort: "low", maxTokens: 1000 });
  else await anthropic().messages.create({ model: API_MODELS.fast, max_tokens: 16, messages: [{ role: "user", content: "Say OK." }] });
}
