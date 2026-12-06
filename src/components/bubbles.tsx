"use client";

import { Coffee, LogOut, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Bubble } from "@/lib/bubbles";
import { api, cx, Notice } from "./ui";
import { OverHeart } from "./heart-pet";
import { Wordmark } from "./wordmark";

const ROLE = { owner: "Yours", edit: "Can edit", read: "View only" };
// Each bubble gets its own tint so they are easy to tell apart at a glance.
const TINTS = [
  "linear-gradient(160deg, var(--color-rose) 0%, var(--color-violet) 55%, var(--color-them) 100%)",
  "linear-gradient(160deg, var(--color-you) 0%, #ff9f6b 55%, var(--color-rose) 100%)",
  "linear-gradient(160deg, var(--color-up) 0%, var(--color-them) 60%, var(--color-violet) 100%)",
  "linear-gradient(160deg, var(--color-violet) 0%, var(--color-rose) 60%, var(--color-you) 100%)",
];

export function Bubbles({ bubbles, hasOwn, email, coffee }: { bubbles: Bubble[]; hasOwn: boolean; email: string; coffee?: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const open = async (ownerId: string, to: string) => {
    setBusy(ownerId);
    setError(null);
    try {
      await api("/api/bubble", { json: { ownerId } });
      router.push(to);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
      router.refresh();
    }
  };
  const signOut = async () => { await api("/api/auth/logout", { method: "POST", json: {} }); router.replace("/login"); router.refresh(); };

  return (
    <main className="mx-auto min-h-dvh w-full max-w-[1100px] px-5 pb-20 sm:px-8">
      <header className="flex items-center gap-3 py-5">
        <Wordmark className="mr-auto" />
        <span className="hidden text-[13px] font-semibold text-faint sm:inline">{email}</span>
        <button onClick={signOut} title="Sign out" aria-label="Sign out" className="grid size-10 cursor-pointer place-items-center rounded-full bg-panel text-mute transition-colors hover:text-paper"><LogOut className="size-4" strokeWidth={2.5} /></button>
      </header>

      <h1 className="page-title mt-6">Love bubbles</h1>
      <p className="mt-2 max-w-[58ch] leading-relaxed text-mute">Each bubble is one relationship: its scores, timeline, memories and photos, shared with the people invited to it. Open one to go in.</p>
      {error && <Notice tone="error" className="mt-5 max-w-[560px]">{error}</Notice>}

      <ul className="mt-10 grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:grid-cols-4">
        {bubbles.map((b, i) => (
          <li key={b.ownerId} className="text-center">
            <button onClick={() => open(b.ownerId, "/dashboard")} disabled={!!busy} aria-label={`Open ${b.self} and ${b.partner}`} className={cx("group mx-auto grid aspect-square w-full max-w-[220px] cursor-pointer place-items-center rounded-full text-[#17131f] transition-transform duration-200 hover:scale-[1.04] disabled:cursor-wait", busy === b.ownerId && "scale-95 opacity-70")} style={{ background: TINTS[i % TINTS.length] }}>
              <span>
                <span className="tnum block text-[64px] font-extrabold leading-none tracking-[-0.05em] sm:text-[76px]">{b.score != null ? Math.round(b.score) : "·"}{b.score != null && b.score > 100 && <OverHeart className="ml-1 inline-block size-7 align-top" />}</span>
                <span className="mt-1 block text-[13px] font-bold opacity-70">{b.score != null ? "of 100" : "not analysed yet"}</span>
              </span>
            </button>
            <p className="mt-4 text-[17px] font-bold leading-snug">{b.self} &amp; {b.partner}</p>
            <p className="mt-1.5 flex flex-wrap items-center justify-center gap-1.5 text-xs font-bold">
              <span className={cx("rounded-full px-2.5 py-1", b.role === "owner" ? "bg-paper text-ink" : "bg-them/15 text-them")}>{ROLE[b.role]}</span>
              <span className="rounded-full bg-panel px-2.5 py-1 text-mute">{b.people === 1 ? "Only you" : `${b.people} people`}</span>
              {b.isDemo && <span className="rounded-full bg-you/15 px-2.5 py-1 text-you">Demo data</span>}
            </p>
            {b.role === "owner" && (
              <p className="mt-2.5 flex justify-center gap-4 text-[13px] font-bold text-mute">
                <button onClick={() => open(b.ownerId, "/settings#sharing")} disabled={!!busy} className="cursor-pointer underline underline-offset-4 hover:text-paper">Invite someone</button>
                <button onClick={() => open(b.ownerId, "/settings#delete")} disabled={!!busy} className="cursor-pointer underline underline-offset-4 hover:text-down">End bubble</button>
              </p>
            )}
          </li>
        ))}
        {!hasOwn && (
          <li className="text-center">
            <button onClick={() => open("mine", "/onboarding")} disabled={!!busy} className="mx-auto grid aspect-square w-full max-w-[220px] cursor-pointer place-items-center rounded-full border-2 border-dashed border-line-strong text-mute transition-colors hover:border-violet hover:text-paper">
              <Plus className="size-9" strokeWidth={2.5} />
            </button>
            <p className="mt-4 text-[17px] font-bold">Start your own bubble</p>
            <p className="mt-1.5 text-[13px] font-semibold text-mute">Everyone has one bubble of their own. Import your chats and invite who you like.</p>
          </li>
        )}
      </ul>
      {coffee && (
        <p className="mt-16 text-center">
          <a href={coffee} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-full bg-you/15 px-5 text-sm font-bold text-you transition-colors hover:bg-you/25"><Coffee className="size-4" strokeWidth={2.5} />Buy us a coffee</a>
        </p>
      )}
    </main>
  );
}

export function ConfirmAge() {
  const router = useRouter();
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-2xl bg-ink px-4 py-3.5">
        <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-paper)]" checked={ok} onChange={(e) => setOk(e.target.checked)} />
        <span className="text-sm leading-relaxed">I am 18 or older, and the conversations I bring here are between adults.</span>
      </label>
      <button disabled={!ok || busy} onClick={async () => { setBusy(true); await api("/api/auth/adult", { json: {} }); router.replace("/"); router.refresh(); }} className="mt-5 inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-full bg-paper text-[15px] font-bold text-ink disabled:cursor-not-allowed disabled:bg-raised disabled:text-faint">Continue</button>
    </>
  );
}
