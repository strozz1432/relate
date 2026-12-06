"use client";

import { useEffect, useState } from "react";
import { Lock, Trash2 } from "lucide-react";
import { formatDay } from "@/lib/dates";
import type { Thought, ThoughtMark, Weight } from "@/lib/thoughts";
import { api, Button, Drawer, Field, Input, Notice, Segmented, Textarea } from "./ui";

// Private thoughts: written for yourself, opened with a second password. The password is kept
// only in this panel while it is open, and is sent with each request; closing the panel forgets it.

type Reply = { hasVault: boolean; thoughts?: Thought[]; marks: ThoughtMark[] };
const WEIGHTS: { value: `${Weight}`; label: string }[] = [{ value: "1", label: "A little" }, { value: "2", label: "Quite a bit" }, { value: "3", label: "A lot" }];

export function PrivateThoughts({ open, onClose, hasVault, focusDay, lastDay, onMarks }: { open: boolean; onClose: () => void; hasVault: boolean; focusDay: string | null; lastDay: string; onMarks: (marks: ThoughtMark[], hasVault: boolean) => void }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [thoughts, setThoughts] = useState<Thought[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [weight, setWeight] = useState<`${Weight}`>("2");
  const [day, setDay] = useState(lastDay);
  const [forgot, setForgot] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  // Closing locks it again.
  useEffect(() => {
    if (open) return;
    const t = setTimeout(() => { setPassword(""); setAgain(""); setThoughts(null); setError(null); setText(""); setForgot(false); }, 0);
    return () => clearTimeout(t);
  }, [open]);

  async function send(action: string, extra: Record<string, unknown> = {}, tag = action) {
    setBusy(tag);
    setError(null);
    try {
      const r = await api<Reply>("/api/thoughts", { json: { action, password, ...extra } });
      if (r.thoughts) setThoughts(r.thoughts);
      else setThoughts(null);
      onMarks(r.marks, r.hasVault);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  const shown = thoughts && focusDay ? [...thoughts].sort((a, b) => Number(b.day === focusDay) - Number(a.day === focusDay)) : thoughts;

  return (
    <Drawer open={open} onClose={onClose} title={<span className="inline-flex items-center gap-2"><Lock className="size-4" strokeWidth={2.5} /> Private thoughts</span>} wide>
      {error && <Notice tone="error" className="mb-4">{error}</Notice>}

      {!hasVault && (
        <form onSubmit={(e) => { e.preventDefault(); if (password !== again) setError("The two passwords are not the same."); else void send("setup"); }} className="space-y-4">
          <p className="text-[15px] leading-relaxed text-mute">Worries and thoughts you keep to yourself. Your partner never sees them: on their side the graph only dips. Choose a separate password to lock them.</p>
          <Field label="Password for your private thoughts"><Input type="password" autoFocus autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} required /></Field>
          <Field label="Again"><Input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} minLength={6} required /></Field>
          <Notice tone="warn">This password cannot be recovered. If you forget it, the thoughts can only be erased.</Notice>
          <Button type="submit" variant="primary" busy={busy === "setup"}>Set password</Button>
        </form>
      )}

      {hasVault && !thoughts && !forgot && (
        <form onSubmit={(e) => { e.preventDefault(); void send("unlock"); }} className="space-y-4">
          <Field label="Password for your private thoughts"><Input type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" variant="primary" busy={busy === "unlock"}>Open</Button>
            <button type="button" onClick={() => setForgot(true)} className="cursor-pointer text-[13px] font-bold text-mute underline underline-offset-4 hover:text-paper">Forgot it</button>
          </div>
        </form>
      )}

      {hasVault && !thoughts && forgot && (
        <div className="space-y-4">
          <p className="text-[15px] leading-relaxed text-mute">The password cannot be recovered or reset. You can erase all your private thoughts and start again with a new password. Their dips leave the graph too.</p>
          <div className="flex flex-wrap gap-3">
            <Button variant="danger" busy={busy === "erase"} onClick={async () => { if (await send("erase", { confirm: true })) setForgot(false); }}>Erase my private thoughts</Button>
            <Button onClick={() => setForgot(false)}>Back</Button>
          </div>
        </div>
      )}

      {thoughts && (
        <div className="space-y-6">
          <form onSubmit={async (e) => { e.preventDefault(); if (await send("add", { text, day, weight: Number(weight) })) setText(""); }} className="space-y-3">
            <Textarea rows={4} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="What is on your mind?" aria-label="A new private thought" required />
            <div className="flex flex-wrap items-end gap-3">
              <Field label="How much it weighs on you"><Segmented label="How much it weighs on you" size="sm" value={weight} onChange={setWeight} options={WEIGHTS} /></Field>
              <Field label="Day"><Input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} required className="w-[160px]" /></Field>
              <Button type="submit" variant="primary" busy={busy === "add"}>Save</Button>
            </div>
          </form>

          {shown!.length === 0 && <p className="text-[15px] text-faint">Nothing written yet.</p>}
          <ul className="space-y-3">
            {shown!.map((t) => (
              <li key={t.id} className="rounded-2xl bg-ink p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="tnum text-[13px] font-bold text-faint">{formatDay(t.day)} · {WEIGHTS[t.weight - 1].label.toLowerCase()}</p>
                  <button type="button" onClick={() => send("remove", { id: t.id }, "remove" + t.id)} aria-label="Delete this thought" className="grid size-8 cursor-pointer place-items-center rounded-full text-faint hover:text-paper"><Trash2 className="size-4" /></button>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed">{t.text}</p>
                {t.help && <p className="mt-3 whitespace-pre-wrap border-l-2 border-rose pl-3 text-[14px] leading-relaxed text-mute">{t.help}</p>}
                <Button size="sm" className="mt-3" busy={busy === "help" + t.id} onClick={() => send("help", { id: t.id }, "help" + t.id)} title="Sends this one thought to the AI. Your partner is not asked or told anything.">{t.help ? "Ask the AI again" : "Help me with this"}</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Drawer>
  );
}
