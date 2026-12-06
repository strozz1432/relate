"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PROVIDER_IDS, PROVIDERS, type ProviderId } from "@/lib/analysis/providers";
import { api, Button, Card, Field, Input, Notice, Select } from "./ui";

export type AiStatus = { key: { kind: "api-key" | "claude-token" | "openai"; hint: string; addedAt: number; provider: ProviderId | null; model: string | null } | null; server: boolean; serverReady: boolean };
type Choice = "anthropic" | ProviderId;

const Plain = ({ className, children }: { className?: string; children: React.ReactNode }) => <div className={className}>{children}</div>;

/** The bubble's own AI key: what pays for its readings, analyst answers and reports. */
export function AiAccess({ initial, plain, onChange }: { initial: AiStatus; plain?: boolean; onChange?: (s: AiStatus) => void }) {
  const router = useRouter();
  const Wrap = plain ? Plain : Card;
  const [s, setS] = useState(initial);
  const [provider, setProvider] = useState<Choice>(initial.key?.provider ?? "anthropic");
  const [secret, setSecret] = useState("");
  const [models, setModels] = useState<string[] | null>(null);
  const [model, setModel] = useState(initial.key?.model ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const other = provider !== "anthropic";
  const savedHere = other && s.key?.provider === provider; // a key for this service is already saved
  const typed = secret.trim();

  async function run<T>(fn: () => Promise<T>) {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // The page is refreshed because the privacy wording below names the company in use.
  const saved = (next: AiStatus) => { setS(next); setSecret(""); setModels(null); onChange?.(next); if (!plain) router.refresh(); };

  const findModels = () => run(async () => {
    const r = await api<{ models: string[] }>("/api/ai-key", { json: { provider, secret: typed || undefined } });
    setModels(r.models);
    if (!r.models.includes(model)) setModel("");
    if (r.models.length === 0) setError("The key works, but this service lists no chat models for it.");
  });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    return run(async () => saved(await api<AiStatus>("/api/ai-key", { method: "PUT", json: other ? { provider, secret: typed || undefined, model } : { secret: typed } })));
  };
  const remove = () => run(async () => { saved(await api<AiStatus>("/api/ai-key", { method: "DELETE", json: {} })); setModel(""); });

  return (
    <Wrap className={plain ? "" : "p-6"}>
      {!plain && (
        <>
          <h2 id="claude" className="scroll-mt-6 panel-title">AI access</h2>
          <p className="mt-1.5 max-w-[62ch] text-sm leading-relaxed text-mute">
            Reading the chat, the analyst and written reports are done by an AI model. Each bubble uses its own key, so nobody spends anyone else&rsquo;s credits. People you invite to this bubble use this key too.
          </p>
        </>
      )}

      <div className="mt-4 rounded-2xl bg-ink px-4 py-3.5 text-sm leading-relaxed">
        {s.key ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p>
              <span className="text-paper">{s.key.kind === "openai" && s.key.provider ? `This bubble uses ${PROVIDERS[s.key.provider].company}, model ${s.key.model}` : s.key.kind === "claude-token" ? "This bubble uses its own Claude subscription token" : "This bubble uses its own Anthropic API key"}</span>{" "}
              <span className="tnum text-mute">key ending {s.key.hint}</span>
            </p>
            <Button variant="ghost" size="sm" onClick={remove} disabled={busy}>Remove key</Button>
          </div>
        ) : s.server ? (
          <p>{s.serverReady ? <><span className="text-paper">This bubble uses the server&rsquo;s own Claude access.</span> <span className="text-mute">That is only allowed for the account that runs this server. Add a key below to use a different one.</span></> : <span className="text-paper">No AI access yet. Add a key below, or set one up on the server.</span>}</p>
        ) : (
          <p><span className="text-paper">No key yet.</span> <span className="text-mute">{plain ? "Add yours below to continue." : "Until you add one, nothing is read by the AI."}</span></p>
        )}
      </div>

      <form onSubmit={save} className="mt-4 space-y-3">
        <Field label="AI service">
          <Select value={provider} onChange={(e) => { setProvider(e.target.value as Choice); setModels(null); setModel(""); setSecret(""); setError(null); }}>
            <option value="anthropic">Claude (Anthropic)</option>
            {PROVIDER_IDS.map((id) => <option key={id} value={id}>{PROVIDERS[id].label}</option>)}
          </Select>
        </Field>
        <Field
          label={savedHere ? "Key (leave empty to keep the saved one)" : "Your key"}
          hint={other ? `Create one at ${PROVIDERS[provider].keysAt}.` : "An Anthropic API key (starts sk-ant-api) or a Claude subscription token (starts sk-ant-oat)."}
        >
          <Input type="password" autoComplete="off" spellCheck={false} placeholder={other ? "Paste the key" : "sk-ant-…"} value={secret} onChange={(e) => { setSecret(e.target.value); setModels(null); }} maxLength={400} />
        </Field>

        {other && models && models.length > 0 && (
          <Field label="Model" hint="Used for every reading, the analyst and reports. Larger models read more carefully and cost more.">
            <Select value={model} onChange={(e) => setModel(e.target.value)}>
              <option value="">Choose a model</option>
              {models.map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
          </Field>
        )}

        {!other && <Button type="submit" variant="primary" busy={busy} disabled={typed.length < 20}>Check and save</Button>}
        {other && (
          <div className="flex flex-wrap gap-2">
            {!models?.length && <Button type="button" variant="primary" busy={busy} disabled={typed.length < 8 && !savedHere} onClick={findModels}>Check key and list models</Button>}
            {!!models?.length && <Button type="submit" variant="primary" busy={busy} disabled={!model}>Save</Button>}
          </div>
        )}
      </form>

      {other && <p className="mt-3 max-w-[62ch] text-[13px] leading-relaxed text-faint">This app was built and tuned with Claude. Other models work through the same instructions, but small or older ones may misread tone, miss sarcasm or return incomplete days. If readings look off, pick a stronger model and read the chat again.</p>}
      <details className="mt-4 text-sm text-mute">
        <summary className="cursor-pointer text-paper">About keys</summary>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 leading-relaxed">
          <li>Claude API key: sign in at console.anthropic.com, open API keys and create one. You pay for what you use.</li>
          <li>Claude subscription token: on a computer with Claude Code installed and signed in to your Claude plan, run <code className="rounded bg-ink px-1.5 py-0.5 text-paper">claude setup-token</code> and paste what it prints. Readings then count against your plan&rsquo;s limits.</li>
          <li>Other services: create a key on their site, shown under the key field once you choose one. You pay that service for what you use.</li>
        </ul>
        <p className="mt-2 leading-relaxed">The key is checked before it is saved, stored encrypted on the server, and never shown again; only its last four characters are. Message text goes to whichever service the key belongs to.</p>
      </details>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
    </Wrap>
  );
}
