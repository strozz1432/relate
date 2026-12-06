"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DYNAMIC_INFO, DYNAMICS, type Profile } from "@/lib/types";
import { analyseOptions, LANGUAGE_OPTIONS, PLATFORM_OPTIONS, STATUS_OPTIONS } from "./profile-fields";
import { api, Button, Card, Field, Input, Notice, Select, Textarea } from "./ui";

export function Settings({ initial, email, consent, hasConversation, isDemo, viaClaudeCode, company }: { initial: Profile; email: string; consent: boolean; hasConversation: boolean; isDemo: boolean; viaClaudeCode: boolean; company: string }) {
  const router = useRouter();
  const [p, setP] = useState(initial);
  const [saved, setSaved] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [allow, setAllow] = useState(consent);
  const [confirm, setConfirm] = useState<"conversation" | "bubble" | "account" | null>(null);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => { setP((c) => ({ ...c, [k]: v })); setSaved("idle"); };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaved("busy");
    setError(null);
    try {
      await api("/api/profile", { method: "PUT", json: p });
      setSaved("done");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setSaved("idle");
    }
  }

  async function remove() {
    if (!confirm) return;
    setDeleting(true);
    try {
      await api("/api/data", { method: "DELETE", json: { scope: confirm } });
      router.replace(confirm === "account" ? "/signup" : confirm === "bubble" ? "/bubbles" : "/import");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setDeleting(false);
    }
  }

  return (
    <div className="max-w-[720px] space-y-5">
      <Card className="p-6">
        <h2 className="panel-title">About the two of you</h2>
        <p className="mt-1 text-sm text-mute">Your answers from setup. The analysis uses them as context, so days analysed after a change will reflect it.</p>
        <form onSubmit={save} className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Your name"><Input required maxLength={60} value={p.name} onChange={(e) => set("name", e.target.value)} /></Field>
            <Field label="Your partner's name"><Input required maxLength={60} value={p.partnerName} onChange={(e) => set("partnerName", e.target.value)} /></Field>
            <Field label="Together since"><Input type="date" value={p.startedOn} onChange={(e) => set("startedOn", e.target.value)} /></Field>
            <Field label="Relationship status"><Select value={p.status} onChange={(e) => set("status", e.target.value as Profile["status"])}>{STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></Field>
            <Field label="Languages you write in"><Select value={p.languages} onChange={(e) => set("languages", e.target.value as Profile["languages"])}>{LANGUAGE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></Field>
            {p.languages === "other" && <Field label="Which language"><Input maxLength={60} value={p.otherLanguage ?? ""} onChange={(e) => set("otherLanguage", e.target.value)} /></Field>}
            <Field label="Whose behaviour to describe"><Select value={p.analyse} onChange={(e) => set("analyse", e.target.value as Profile["analyse"])}>{analyseOptions(p).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></Field>
            <Field label="Where you mostly talk"><Select value={p.platform} onChange={(e) => set("platform", e.target.value as Profile["platform"])}>{PLATFORM_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></Field>
          </div>
          <fieldset>
            <legend className="text-sm font-bold">How you two talk</legend>
            <p className="mt-1 text-[13px] leading-relaxed text-mute">Tick what is true for you. The analysis takes it as given, so play is not mistaken for a problem. Applies to days analysed from now on.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {DYNAMICS.map((d) => (
                <label key={d} className="flex cursor-pointer items-start gap-2.5 rounded-2xl bg-ink px-4 py-3 text-sm leading-snug">
                  <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-rose)]" checked={(p.dynamics ?? []).includes(d)} onChange={(e) => set("dynamics", e.target.checked ? [...(p.dynamics ?? []), d] : (p.dynamics ?? []).filter((x) => x !== d))} />
                  <span>{DYNAMIC_INFO[d].label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Anything else about the two of you" hint="Pet names, running jokes, what a normal day sounds like."><Textarea rows={3} maxLength={4000} value={p.aboutUs ?? ""} onChange={(e) => set("aboutUs", e.target.value)} /></Field>
          <Field label="Important events the analysis should know about"><Textarea rows={3} maxLength={4000} value={p.importantEvents} onChange={(e) => set("importantEvents", e.target.value)} /></Field>
          <Field label="Known problems or recurring arguments" hint="Treated as your account of things, not as fact."><Textarea rows={3} maxLength={4000} value={p.knownProblems} onChange={(e) => set("knownProblems", e.target.value)} /></Field>
          <div className="flex items-center gap-3">
            <Button type="submit" variant="primary" busy={saved === "busy"}>Save changes</Button>
            {saved === "done" && <span className="text-sm text-up" role="status">Saved</span>}
          </div>
        </form>
      </Card>

      <Card className="p-6">
        <h2 id="privacy" className="scroll-mt-6 panel-title">Privacy and your data</h2>
        <dl className="mt-4 space-y-4 text-sm leading-relaxed">
          <div><dt className="text-paper">Where it is stored</dt><dd className="mt-0.5 text-mute">In a database on the server running this app. Message text, event explanations, summaries, reports and analyst threads are encrypted with AES-256-GCM; the key is kept outside the database. Your password is stored only as a salted scrypt hash.</dd></div>
          <div><dt className="text-paper">Who can see it</dt><dd className="mt-0.5 text-mute">Only this account ({email}). No other account can read it unless you invite someone under Share above.</dd></div>
          <div><dt className="text-paper">What goes to an outside AI provider</dt><dd className="mt-0.5 text-mute">When you run the analysis, ask the analyst a question or have a report written, the relevant message text, both first names and your setup answers are sent to {company}{viaClaudeCode ? ", through the Claude Code program on the server and the account it is signed in with" : "'s API"}, which processes them to produce the answer. Which company that is depends on the key under AI access above; if you switch to another company, this permission is asked again. Your email, password and chat-app identifiers are never sent. With the switch below off, nothing is sent and those three features stop working; everything already analysed stays.</dd></div>
          <div><dt className="text-paper">Telegram, WhatsApp, Instagram, TikTok</dt><dd className="mt-0.5 text-mute">The app reads export files you choose; it has no connection to WhatsApp, Instagram or TikTok. If you connect the optional Telegram bot, Telegram also passes it new messages from the chats you allowed, and the app keeps the text of the one chat you pick. It never signs in to Telegram, yours or anyone else's, and never sends messages in your chats.</dd></div>
        </dl>
        <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-2xl bg-ink px-4 py-3.5">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-paper)]" checked={allow} onChange={async (e) => { const v = e.target.checked; setAllow(v); try { await api("/api/profile", { method: "PATCH", json: { aiConsent: v } }); } catch (err) { setAllow(!v); setError((err as Error).message); } }} />
          <span className="text-sm leading-relaxed"><span className="text-paper">Allow sending message text to {company} for analysis</span><span className="block text-mute">I understand what is sent, and I have the right to share this conversation.</span></span>
        </label>
      </Card>

      <Card className="p-6">
        <h2 id="delete" className="scroll-mt-6 panel-title">Delete</h2>
        <div className="mt-4 divide-y divide-line">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <p className="max-w-[46ch] text-sm leading-relaxed text-mute"><span className="text-paper">{isDemo ? "Remove the demo conversation" : "Delete the imported conversation"}</span><br />Removes every message, the analysis, events, scores, reports and analyst threads. Your account and setup answers stay.</p>
            <Button variant="danger" disabled={!hasConversation} onClick={() => { setConfirm("conversation"); setTyped(""); }}>{hasConversation ? "Delete conversation" : "Nothing imported"}</Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <p className="max-w-[46ch] text-sm leading-relaxed text-mute"><span className="text-paper">End this bubble</span><br />Removes the bubble for you and everyone invited to it: messages, analysis, memories, photos, invitations and your setup answers. Your account stays, and you can start a new bubble.</p>
            <Button variant="danger" onClick={() => { setConfirm("bubble"); setTyped(""); }}>End bubble</Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
            <p className="max-w-[46ch] text-sm leading-relaxed text-mute"><span className="text-paper">Delete this account</span><br />Removes the account and everything in it.</p>
            <Button variant="danger" onClick={() => { setConfirm("account"); setTyped(""); }}>Delete account</Button>
          </div>
        </div>
        {confirm && (
          <Notice tone="error" className="mt-5">
            {confirm === "bubble" && <p className="mb-1 text-[17px] font-bold">Are you sure you want to end this?</p>}
            <p>This cannot be undone. Type <strong className="font-medium">delete</strong> to confirm {confirm === "account" ? "deleting your account and all its data" : confirm === "bubble" ? "ending the bubble and removing everything in it, for you and everyone you invited" : "deleting the conversation and everything analysed from it"}.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Input className="h-9 max-w-[180px]" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type delete to confirm" autoFocus />
              <Button variant="danger" disabled={typed.trim().toLowerCase() !== "delete"} busy={deleting} onClick={remove}>{confirm === "bubble" ? "End it permanently" : "Delete permanently"}</Button>
              <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
            </div>
          </Notice>
        )}
      </Card>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
