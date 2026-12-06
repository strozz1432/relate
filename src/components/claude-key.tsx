"use client";

import { useState } from "react";
import { api, Button, Card, Field, Input, Notice } from "./ui";

type Status = { key: { kind: "api-key" | "claude-token"; hint: string; addedAt: number } | null; server: boolean; serverReady: boolean };
const KIND = { "api-key": "Anthropic API key", "claude-token": "Claude subscription token" };

/** The bubble's own Claude key: what pays for its readings, analyst answers and reports. */
export function ClaudeKey({ initial }: { initial: Status }) {
  const [s, setS] = useState(initial);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setS(await api<Status>("/api/ai-key", { method: "PUT", json: { secret: secret.trim() } }));
      setSecret("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setError(null);
    try {
      setS(await api<Status>("/api/ai-key", { method: "DELETE", json: {} }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-6">
      <h2 id="claude" className="scroll-mt-6 panel-title">Claude access</h2>
      <p className="mt-1.5 max-w-[62ch] text-sm leading-relaxed text-mute">
        Reading the chat, the analyst and written reports all run on Claude. Each bubble uses its own key, so nobody spends anyone else&rsquo;s credits. People you invite to this bubble use this key too.
      </p>

      <div className="mt-4 rounded-2xl bg-ink px-4 py-3.5 text-sm leading-relaxed">
        {s.key ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p><span className="text-paper">This bubble uses its own {KIND[s.key.kind]}</span> <span className="tnum text-mute">ending {s.key.hint}</span></p>
            <Button variant="ghost" size="sm" onClick={remove} disabled={busy}>Remove key</Button>
          </div>
        ) : s.server ? (
          <p>{s.serverReady ? <><span className="text-paper">This bubble uses the server&rsquo;s own Claude access.</span> <span className="text-mute">That is only allowed for the account that runs this server. Add a key below to use a different one.</span></> : <span className="text-paper">No Claude access yet. Add a key below, or set one up on the server.</span>}</p>
        ) : (
          <p><span className="text-paper">No key yet.</span> <span className="text-mute">Until you add one you can import and browse, but nothing is read by the AI.</span></p>
        )}
      </div>

      <form onSubmit={save} className="mt-4 space-y-3">
        <Field label={s.key ? "Replace with another key" : "Add your key"} hint="An Anthropic API key (starts sk-ant-api) or a Claude subscription token (starts sk-ant-oat).">
          <Input type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={secret} onChange={(e) => setSecret(e.target.value)} maxLength={400} />
        </Field>
        <Button type="submit" variant="primary" busy={busy} disabled={secret.trim().length < 20}>Check and save</Button>
      </form>
      <details className="mt-4 text-sm text-mute">
        <summary className="cursor-pointer text-paper">Where to get one</summary>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 leading-relaxed">
          <li>API key: sign in at console.anthropic.com, open API keys and create one. You pay for what you use.</li>
          <li>Subscription token: on a computer with Claude Code installed and signed in to your Claude plan, run <code className="rounded bg-ink px-1.5 py-0.5 text-paper">claude setup-token</code> and paste what it prints. Readings then count against your plan&rsquo;s limits.</li>
        </ul>
        <p className="mt-2 leading-relaxed">The key is tested with one tiny request, stored encrypted on the server, and never shown again; only its last four characters are.</p>
      </details>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
    </Card>
  );
}
