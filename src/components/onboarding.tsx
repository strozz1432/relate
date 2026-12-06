"use client";

import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DYNAMIC_INFO, DYNAMICS, type Profile } from "@/lib/types";
import { analyseOptions, EMPTY_PROFILE, LANGUAGE_OPTIONS, PLATFORM_OPTIONS, STATUS_OPTIONS } from "./profile-fields";
import { api, Button, cx, Input, Notice, Textarea } from "./ui";
import { Wordmark } from "./wordmark";
import { AiAccess, type AiStatus } from "./ai-access";

type Step = { key: keyof Profile; title: (p: Profile) => string; help?: string; optional?: boolean };

const STEPS: Step[] = [
  { key: "name", title: () => "What is your name?", help: "This is how you appear in transcripts and reports." },
  { key: "partnerName", title: () => "Who is your partner?", help: "Their first name is enough." },
  { key: "startedOn", title: (p) => `When did you and ${p.partnerName || "your partner"} get together?`, help: "An approximate date is fine.", optional: true },
  { key: "status", title: () => "What is your relationship status?" },
  { key: "languages", title: () => "What languages do you write to each other in?", help: "The analysis reads slang, sarcasm and mixed-language messages in context." },
  { key: "analyse", title: () => "Whose behaviour should the analysis describe?", help: "Scores always cover the relationship as a whole. This controls whose tone and habits get reported." },
  { key: "platform", title: () => "Where do you mostly talk?" },
  { key: "dynamics", title: () => "How do you two talk?", help: "Tick what is true for you, so play is not mistaken for a problem.", optional: true },
  { key: "importantEvents", title: () => "Are there important events the analysis should know about?", help: "Moves, trips, a breakup and reunion, a death in the family: anything that explains what it will read.", optional: true },
  { key: "knownProblems", title: () => "Any known problems or recurring arguments?", help: "This is treated as your account of things, not as fact.", optional: true },
];

export function Onboarding({ ai }: { ai: AiStatus }) {
  const router = useRouter();
  // A bubble starts with its own AI key. Only the person running the server may use the server's.
  const [access, setAccess] = useState(ai);
  const [keyDone, setKeyDone] = useState(false);
  const hasAccess = !!access.key || access.serverReady;
  const [p, setP] = useState<Profile>(EMPTY_PROFILE);
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const step = STEPS[i];
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((cur) => ({ ...cur, [k]: v }));
  // Most answers are text; "How do you two talk?" is a list of ticked boxes.
  const raw = p[step.key] as unknown;
  const value = typeof raw === "string" ? raw : "";
  const filled = Array.isArray(raw) ? raw.length > 0 : value.trim().length > 0;
  const canContinue = step.optional || filled;
  const last = i === STEPS.length - 1;

  async function next() {
    if (!canContinue || busy) return;
    if (!last) return setI(i + 1);
    setBusy(true);
    setError(null);
    try {
      await api("/api/profile", { method: "PUT", json: p });
      router.replace("/import");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const choice = <T extends string>(options: { value: T; label: string; note?: string }[], k: keyof Profile) => (
    <div role="radiogroup" className="grid gap-2">
      {options.map((o) => {
        const on = p[k] === o.value;
        return (
          <button
            key={o.value}
            role="radio"
            aria-checked={on}
            onClick={() => set(k, o.value as never)}
            className={cx("flex items-center justify-between rounded-xl border px-4 py-3.5 text-left text-[15px] transition-colors", on ? "border-paper bg-raised text-paper" : "border-line text-mute hover:border-line-strong hover:text-paper")}
          >
            <span>{o.label}{o.note && <span className="ml-2 text-[13px] text-faint">{o.note}</span>}</span>
            <span className={cx("size-4 rounded-full border", on ? "border-[5px] border-paper" : "border-line-strong")} aria-hidden />
          </button>
        );
      })}
    </div>
  );

  if (!keyDone) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-[560px] flex-col px-6 py-8">
        <header className="flex items-center justify-between"><Wordmark /><SignOut /></header>
        <div className="my-auto py-10">
          <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.02em]">First, connect your AI key</h1>
          <p className="mt-2 leading-relaxed text-mute">Relate reads your chat with an AI model, and every bubble pays for its own reading with its own key. Without a key a bubble can&rsquo;t be created. It is never shared with other bubbles, and no one else&rsquo;s key is ever used for yours.</p>
          <div className="mt-6"><AiAccess initial={access} plain onChange={setAccess} /></div>
          <div className="mt-8 flex justify-end">
            <Button type="button" variant="primary" size="lg" disabled={!hasAccess} onClick={() => setKeyDone(true)}>{hasAccess ? "Continue" : "Add a key to continue"}</Button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-[560px] flex-col px-6 py-8">
      <header className="flex items-center justify-between">
        <Wordmark />
        <span className="flex items-center gap-4"><span className="tnum text-[13px] text-faint">{i + 1} of {STEPS.length}</span><SignOut /></span>
      </header>
      <div className="mt-6 h-px w-full bg-line" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={i + 1} aria-label="Onboarding progress">
        <div className="h-px bg-paper transition-[width] duration-500 ease-[var(--ease-out-soft)]" style={{ width: `${((i + 1) / STEPS.length) * 100}%` }} />
      </div>

      <form
        key={i}
        onSubmit={(e) => { e.preventDefault(); next(); }}
        className="anim-rise flex flex-1 flex-col justify-center py-10"
      >
        <h1 className="font-serif text-[30px] leading-[1.15] tracking-[-0.015em] sm:text-[34px]">{step.title(p)}</h1>
        {step.help && <p className="mt-3 text-[15px] leading-relaxed text-mute">{step.help}</p>}

        <div className="mt-8">
          {(step.key === "name" || step.key === "partnerName") && (
            <Input autoFocus value={value} onChange={(e) => set(step.key, e.target.value as never)} maxLength={60} placeholder={step.key === "name" ? "Your first name" : "Their first name"} className="h-12 text-[17px]" />
          )}
          {step.key === "startedOn" && <Input autoFocus type="date" value={p.startedOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => set("startedOn", e.target.value)} className="h-12 text-[17px]" />}
          {step.key === "status" && choice(STATUS_OPTIONS, "status")}
          {step.key === "languages" && (
            <>
              {choice(LANGUAGE_OPTIONS, "languages")}
              {p.languages === "other" && <Input autoFocus className="mt-3" placeholder="Which language?" value={p.otherLanguage ?? ""} onChange={(e) => set("otherLanguage", e.target.value)} maxLength={60} />}
            </>
          )}
          {step.key === "analyse" && choice(analyseOptions(p), "analyse")}
          {step.key === "platform" && (
            <>
              {choice(PLATFORM_OPTIONS, "platform")}
              {p.platform === "other" && <Notice className="mt-3">Exports from Telegram, WhatsApp, Instagram and TikTok can be imported right now. You can finish setting up and look around with the demo conversation.</Notice>}
            </>
          )}
          {step.key === "dynamics" && (
            <div className="grid gap-2">
              {DYNAMICS.map((d) => (
                <label key={d} className="flex cursor-pointer items-start gap-3 rounded-2xl bg-panel px-4 py-3.5 leading-snug">
                  <input type="checkbox" className="mt-1 size-4 accent-[var(--color-rose)]" checked={(p.dynamics ?? []).includes(d)} onChange={(e) => set("dynamics", (e.target.checked ? [...(p.dynamics ?? []), d] : (p.dynamics ?? []).filter((x) => x !== d)) as never)} />
                  <span>{DYNAMIC_INFO[d].label}</span>
                </label>
              ))}
            </div>
          )}
          {(step.key === "importantEvents" || step.key === "knownProblems") && (
            <Textarea autoFocus rows={5} maxLength={4000} value={value} onChange={(e) => set(step.key, e.target.value as never)} placeholder={step.key === "importantEvents" ? "For example: moved in together in March; long-distance from June to September" : "For example: we argue about how much time I spend at work"} />
          )}
        </div>

        {error && <Notice tone="error" className="mt-5">{error}</Notice>}

        <div className="mt-10 flex items-center justify-between">
          <Button type="button" variant="ghost" onClick={() => setI(i - 1)} className={i === 0 ? "invisible" : ""}>
            <ArrowLeft className="size-4" /> Back
          </Button>
          <Button type="submit" variant="primary" size="lg" disabled={!canContinue} busy={busy}>
            {last ? "Finish setup" : step.optional && !filled ? "Skip" : "Continue"}
          </Button>
        </div>
      </form>
      <p className="text-center text-[13px] text-faint">You can change any of these later in Settings.</p>
    </main>
  );
}

/** A way out for someone who created an account by mistake or does not have a key yet. */
function SignOut() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function out() {
    setBusy(true);
    try {
      await api("/api/auth/logout", { method: "POST", json: {} });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }
  return <button type="button" onClick={out} disabled={busy} className="h-11 cursor-pointer rounded-full px-4 text-sm font-bold text-mute hover:bg-raised hover:text-paper">Sign out</button>;
}
