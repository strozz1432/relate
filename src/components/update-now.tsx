"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api, cx } from "./ui";

// The Overview's "read now": reads whatever arrived since the last reading, or the last week
// again when nothing is new. The daily automatic reading carries on either way.

type Status = {
  job: { status: string; done: number; total: number } | null;
  pending: { days: number } | null;
  aiConfigured: boolean;
  consent: boolean;
  isDemo: boolean;
  auto: { on: boolean; hour: number };
  catchUpDays: number;
};

const PILL = "inline-flex items-center gap-2 rounded-full px-4 py-2";

export function UpdateNow({ pendingDays, canEdit }: { pendingDays: number; canEdit: boolean }) {
  const router = useRouter();
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wasRunning = useRef(false);

  const load = useCallback(async () => {
    try {
      const next = await api<Status>("/api/analysis");
      setS(next);
      const running = next.job?.status === "running";
      if (wasRunning.current && !running) router.refresh();
      wasRunning.current = running;
    } catch {
      /* the fallback link below stays */
    }
  }, [router]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);
  const running = s?.job?.status === "running";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [running, load]);

  const waiting = s ? (s.pending?.days ?? 0) : pendingDays;
  const toImport = waiting > 0 ? <Link href="/import" className={cx(PILL, "bg-panel text-mute hover:bg-raised")}>{waiting} {waiting === 1 ? "day" : "days"} not analysed yet</Link> : null;
  if (!s || s.isDemo) return toImport;

  if (running) {
    const { done, total } = s.job!;
    return <span role="status" className={cx(PILL, "tnum bg-panel text-paper")}><RefreshCw className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={2.5} aria-hidden />Reading{total > 0 ? ` ${done} of ${total}` : ""}</span>;
  }
  // The first run, a long backlog, missing AI access or consent: all handled in Import.
  if (!canEdit || !s.aiConfigured || !s.consent || waiting > s.catchUpDays) return toImport;

  async function start() {
    setBusy(true);
    setError(null);
    try {
      await api("/api/analysis", { json: waiting > 0 ? { update: true } : { recent: true } });
      wasRunning.current = true;
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={start} disabled={busy} title={s.auto.on ? `New messages are also read by themselves every day after ${String(s.auto.hour).padStart(2, "0")}:00.` : undefined}
        className={cx(PILL, "cursor-pointer disabled:opacity-60", waiting > 0 ? "bg-paper text-ink hover:bg-white" : "bg-panel text-mute hover:bg-raised")}>
        <RefreshCw className="size-4" strokeWidth={2.5} aria-hidden />
        {waiting > 0 ? "Read new messages now" : "Read the last 7 days again"}
      </button>
      {s.auto.on && <span className={cx(PILL, "px-1 text-faint")}>Read automatically every day</span>}
      {error && <span role="alert" className={cx(PILL, "px-1 text-down")}>{error}</span>}
    </>
  );
}
