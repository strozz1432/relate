"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, Button, Card, Notice, Segmented } from "./ui";

type Tier = "fast" | "balanced" | "thorough";
/** "about 12 minutes", "about 1 hour 20 minutes". Deliberately coarse: it is an estimate. */
function duration(seconds: number) {
  if (seconds < 90) return "about a minute";
  const m = Math.round(seconds / 60);
  if (m < 60) return `about ${m} minutes`;
  const h = Math.floor(m / 60);
  const rest = Math.round((m % 60) / 5) * 5;
  return `about ${h} ${h === 1 ? "hour" : "hours"}${rest ? ` ${rest} minutes` : ""}`;
}

const TIER_NOTE: Record<Tier, string> = {
  fast: "Haiku. Quickest and lightest on usage. Good for a first pass over a long history.",
  balanced: "Sonnet. Better at sarcasm, slang and mixed-language nuance; a few times slower.",
  thorough: "Opus. The most careful reading; slowest, and the heaviest on a plan's limits.",
};

type Status = {
  job: { status: "running" | "done" | "failed" | "cancelled" | "interrupted"; done: number; total: number; note: string | null; error: string | null; startedAt: number } | null;
  now: number;
  estimate: Record<Tier, number> | null;
  declined?: number;
  coverage: { days: number; analysed: number };
  span: { messages: number };
  pending: { days: number; messages: number; batches: number } | null;
  aiConfigured: boolean;
  consent: boolean;
  model: string;
  backend: "api" | "claude-code" | "openai" | null;
  company: string;
  otherModel: string | null;
  tier: Tier;
  parallel: number;
  isDemo: boolean;
  auto?: { on: boolean; lastDay: string | null; hour: number };
};

export function AnalysisPanel() {
  const router = useRouter();
  const [s, setS] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tier, setTier] = useState<Tier | null>(null);
  const wasRunning = useRef(false);
  /** Which re-read the person is choosing a model for, if any. */
  const [asking, setAsking] = useState<"all" | "declined" | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api<Status>("/api/analysis");
      setS(next);
      const running = next.job?.status === "running";
      if (wasRunning.current && !running) router.refresh();
      wasRunning.current = running;
    } catch (e) {
      setError((e as Error).message);
    }
  }, [router]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);
  const running = s?.job?.status === "running";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [running, load]);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!s) return <Card className="p-6 text-sm text-mute">{error ?? "Loading analysis status"}</Card>;
  const { job, coverage, pending } = s;
  const complete = coverage.days > 0 && coverage.analysed >= coverage.days;
  const chosen = tier ?? s.tier;
  const viaCC = s.backend === "claude-code";
  // A key for another AI service comes with one chosen model, so there is nothing to pick.
  const note = (t: Tier) => (s.otherModel ? `Read with ${s.otherModel} from ${s.company}, the model chosen in Settings.` : TIER_NOTE[t]);
  // Once a batch has finished, the time left is projected from this run's own pace.
  const left = job && job.done > 0 && job.total > job.done ? ((s.now - job.startedAt) / job.done) * (job.total - job.done) : null;

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="panel-title">Analysis</h2>
        <p className="tnum text-sm text-mute">{coverage.analysed.toLocaleString("en")} of {coverage.days.toLocaleString("en")} days analysed</p>
      </div>
      <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-ink" role="progressbar" aria-label="Days analysed" aria-valuemin={0} aria-valuemax={coverage.days} aria-valuenow={coverage.analysed}>
        <div className="wash h-full rounded-full transition-[width] duration-500" style={{ width: `${coverage.days ? (coverage.analysed / coverage.days) * 100 : 0}%` }} />
      </div>

      {s.isDemo ? (
        <p className="mt-5 max-w-[64ch] text-[15px] leading-relaxed text-mute">The demo conversation ships with a hand-written analysis, so there is nothing to run. Its scores are still calculated by the real scoring algorithm. Import your own chat to run the AI on it.</p>
      ) : running ? (
        <div className="mt-5" role="status" aria-live="polite">
          <p className="tnum text-[15px]">{job!.note ?? "Working"}{job!.total > 0 && <span className="text-mute"> · {job!.done} of {job!.total} batches done</span>}</p>
          <p className="tnum mt-1 text-[15px] text-mute">{left !== null ? `${duration(left).replace("about", "About")} left at this pace.` : "Working out how long this will take."}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-faint">The conversation is read in order, {s.parallel > 1 ? `${s.parallel} batches at a time, ` : ""}each with notes from the stretch before it. You can leave this page; results appear on the Overview as batches finish.</p>
          <Button className="mt-4" size="sm" onClick={() => act(() => api("/api/analysis", { method: "DELETE", json: {} }))} busy={busy}>Stop</Button>
        </div>
      ) : complete ? (
        <div className="mt-5">
          <p className="text-[15px] text-mute">Everything imported has been analysed{s.model ? ` with ${s.model}` : ""}.</p>
          {s.auto?.on && <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-mute">New messages saved by the Telegram bot are read by themselves every day after {String(s.auto.hour).padStart(2, "0")}:00{s.auto.lastDay ? `, last on ${s.auto.lastDay}` : ""}. To read them sooner, use "Read new messages now" on the Overview.</p>}
          {!s.isDemo && s.aiConfigured && s.consent && (
            <>
              {!!s.declined && (
                <div className="mt-4 rounded-2xl bg-ink px-4 py-3.5">
                  <p className="max-w-[64ch] text-sm leading-relaxed">The AI declined to read {s.declined} {s.declined === 1 ? "day" : "days"}, so {s.declined === 1 ? "it does" : "they do"} not count toward the scores. It is now told that you are both confirmed adults, which is the usual reason for this.</p>
                  <Button className="mt-3" size="sm" variant="primary" onClick={() => setAsking("declined")}>Read {s.declined === 1 ? "that day" : "those days"} again</Button>
                </div>
              )}
              <p className="mt-4 max-w-[64ch] text-[13px] leading-relaxed text-faint">Changed how you two are described in Settings, or think the reading is off? Read the whole chat again. It takes as long as the first time, and the events you corrected yourself are kept.</p>
              <Button className="mt-3" size="sm" onClick={() => setAsking("all")}>Read the whole chat again</Button>
              {asking && (
                <div className="mt-4 rounded-2xl bg-ink px-4 py-4">
                  <p className="text-sm font-bold">{asking === "all" ? "Read the whole chat again" : `Read ${s.declined === 1 ? "that day" : "those days"} again`}: how carefully?</p>
                  {!s.otherModel && <div className="mt-3"><Segmented<Tier> value={chosen} onChange={setTier} options={[{ value: "fast", label: "Fast" }, { value: "balanced", label: "Balanced" }, { value: "thorough", label: "Thorough" }]} label="Model" /></div>}
                  <p className="mt-2 max-w-[64ch] text-[13px] leading-relaxed text-faint">{note(chosen)}{asking === "all" && " Current readings are replaced as it goes; events you corrected yourself are kept."}</p>
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="primary" busy={busy} onClick={() => { const redo = asking === "all" ? true : "declined"; setAsking(null); act(() => api("/api/analysis", { json: { tier: chosen, redo } })); }}>Start reading</Button>
                    <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>Cancel</Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {job?.status === "failed" && <Notice tone="error">The last run stopped: {job.error} Finished batches were kept.</Notice>}
          {job?.status === "interrupted" && <Notice tone="warn">The last run was cut off when the server restarted. Finished batches were kept; resume to continue.</Notice>}
          {pending && pending.days > 0 && (
            <p className="tnum text-[15px] leading-relaxed">
              {pending.days.toLocaleString("en")} {pending.days === 1 ? "day" : "days"} to analyse: {pending.messages.toLocaleString("en")} messages, about {pending.batches.toLocaleString("en")} AI {pending.batches === 1 ? "request" : "requests"}{s.parallel > 1 ? `, ${s.parallel} at a time` : ""}.
            </p>
          )}
          {!s.aiConfigured ? (
            <Notice tone="warn">
              This bubble has no AI access yet, so nothing can be read. Add your own key in <a href="/settings#claude" className="font-bold text-paper underline underline-offset-4">Settings, under AI access</a>. Each bubble uses its own key.
            </Notice>
          ) : (
            <>
              <div>
                <p className="mb-2 text-sm text-mute">How carefully to read</p>
                {!s.otherModel && <Segmented<Tier> value={chosen} onChange={setTier} options={[{ value: "fast", label: "Fast" }, { value: "balanced", label: "Balanced" }, { value: "thorough", label: "Thorough" }]} label="Model" />}
                <p className="mt-2 max-w-[64ch] text-[13px] leading-relaxed text-faint">{s.estimate && !s.otherModel && <span className="tnum text-paper">Should take {duration(s.estimate[chosen])}. </span>}{note(chosen)}{viaCC && " Runs through Claude Code on this computer and counts against your Claude plan's usage limits."}</p>
              </div>
              <div className="rounded-2xl bg-ink px-4 py-3.5 text-sm leading-relaxed text-mute">
                <p className="text-paper">What leaves this server when you start</p>
                <p className="mt-1.5">The text of the messages being analysed, both first names and your onboarding answers are sent to {s.company}, which runs the AI model{viaCC ? " (through Claude Code, under the account it is signed in with)" : ""}. Your email, password and chat-app account identifiers are not sent. Results are stored here, encrypted. Nothing has been sent so far{coverage.analysed > 0 ? " beyond the days already analysed" : ""}.</p>
                <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-paper">
                  <input type="checkbox" className="mt-1 size-4 accent-[var(--color-paper)]" checked={s.consent} onChange={(e) => act(() => api("/api/profile", { method: "PATCH", json: { aiConsent: e.target.checked } }))} />
                  <span>I understand, and I have the right to share this conversation for analysis.</span>
                </label>
              </div>
              <Button variant="primary" disabled={!s.consent} busy={busy} onClick={() => act(() => api("/api/analysis", { json: { tier: chosen } }))}>
                {coverage.analysed > 0 ? "Analyse the remaining days" : "Start analysis"}
              </Button>
            </>
          )}
        </div>
      )}
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
    </Card>
  );
}
