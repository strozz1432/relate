"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, Button, Field, Input, Notice } from "./ui";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adult, setAdult] = useState(false);
  const signup = mode === "signup";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const next = new URLSearchParams(location.search).get("next");
      const invite = next?.match(/^\/invite\/([A-Za-z0-9_-]+)$/)?.[1];
      await api(`/api/auth/${mode}`, { json: signup ? { email, password, invite, adult } : { email, password } });
      router.replace(next && /^\/invite\/[A-Za-z0-9_-]+$/.test(next) ? next : "/");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="anim-rise space-y-5">
      <div>
        <h2 className="page-title">{signup ? "Create your account" : "Sign in"}</h2>
        <p className="mt-2 text-sm text-mute">
          {signup ? "Already have one? " : "New here? "}
          <Link href={(signup ? "/login" : "/signup") + (typeof location === "undefined" ? "" : location.search)} suppressHydrationWarning className="text-paper underline decoration-line-strong underline-offset-4 hover:decoration-paper">
            {signup ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </div>
      <Field label="Email">
        <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
      </Field>
      <Field label="Password" hint={signup ? "At least 10 characters." : undefined}>
        <Input type="password" autoComplete={signup ? "new-password" : "current-password"} required minLength={signup ? 10 : undefined} value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      {signup && (
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-panel px-4 py-3.5">
          <input type="checkbox" required className="mt-0.5 size-4 accent-[var(--color-paper)]" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span className="text-sm leading-relaxed">I am 18 or older, and the conversations I bring here are between adults.</span>
        </label>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <Button type="submit" variant="primary" size="lg" busy={busy} className="w-full">
        {signup ? "Create account" : "Sign in"}
      </Button>
    </form>
  );
}
