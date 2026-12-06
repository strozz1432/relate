import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUserPage } from "@/lib/auth";
import { addDays, formatDuration } from "@/lib/dates";
import { behaviourCounts } from "@/lib/insights";
import { sumStats } from "@/lib/stats";
import { analysisCoverage, dailyStats, dayAnalyses, factorsBetween, getConversation, getProfile, listEvents, listStages, scores, stagesTried } from "@/lib/store";
import { METRICS, STAGE_KINDS, STATUS_LABEL, type Metric } from "@/lib/types";
import { hasVault, thoughtMarks, withThoughts } from "@/lib/thoughts";
import { PageHeader } from "@/components/app-shell";
import { Dashboard, type DashboardData } from "@/components/dashboard/dashboard";
import { Card } from "@/components/ui";

export const metadata = { title: "Overview" };

const MOOD_PHRASE: Record<string, string> = { warm: "Warm", playful: "Playful", neutral: "Even", mixed: "Mixed", tense: "Tense", cold: "Cool", hostile: "Hostile" };

export default async function Page() {
  const user = await requireUserPage();
  // A page renders alongside its layout, so the layout's redirect does not protect it.
  const state = getProfile(user.id);
  if (!state?.onboardedAt) redirect("/bubbles");
  const conv = getConversation(user.id);
  if (!conv) redirect("/import");
  const { profile } = state;
  // Private thoughts lower the score for everyone in the bubble; only their author is told where.
  const rows = withThoughts(conv.id, scores(conv.id));

  if (rows.length === 0) {
    return (
      <>
        <PageHeader title="Overview" />
        <Card className="p-8">
          <h2 className="page-title">Your conversation is imported but not analysed yet</h2>
          <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-mute">Scores, events and the graph appear once the AI has read the messages. Nothing is shown until then, because nothing here is estimated or made up.</p>
          <Link href="/import" className="mt-5 inline-flex h-10 items-center rounded-lg bg-paper px-4 text-sm font-medium text-ink hover:bg-white">Go to analysis</Link>
        </Card>
      </>
    );
  }

  const last = rows.at(-1)!.day;
  const d30 = addDays(last, -29);
  const avg = (from: string, to: string) => {
    const xs = rows.filter((r) => r.day >= from && r.day <= to);
    return xs.length >= 7 ? xs.reduce((s, r) => s + r.overall, 0) / xs.length : null;
  };
  const cur = avg(d30, last);
  const prev = avg(addDays(d30, -30), addDays(d30, -1));

  // The biggest single reason each metric moved in the last 30 days, in the AI's own words.
  const metricNotes = Object.fromEntries(METRICS.map((m) => [m, null])) as Record<Metric, string | null>;
  const best = {} as Record<Metric, number>;
  for (const { factors } of factorsBetween(conv.id, d30, last)) {
    for (const f of factors) {
      if (f.kind === "quiet" && metricNotes[f.metric]) continue;
      if (Math.abs(f.delta) > (best[f.metric] ?? 0)) { best[f.metric] = Math.abs(f.delta); metricNotes[f.metric] = f.label; }
    }
  }

  const moods = dayAnalyses(conv.id, addDays(last, -13), last).map((d) => d.data.mood).filter((m) => m !== "neutral");
  const tally = new Map<string, number>();
  for (const m of moods) tally.set(m, (tally.get(m) ?? 0) + 1);
  const topMood = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "neutral";

  const duetDays = Math.min(90, rows.length);
  const from90 = addDays(last, -duetDays + 1);
  const stats = sumStats([...dailyStats(conv.id, from90, last).values()]);
  const beh = behaviourCounts(conv.id, from90, last);

  // Stages saved before they meant "status changes" have other kinds: hide them and look again.
  const stages = listStages(conv.id);
  const known = (k: string) => (STAGE_KINDS as readonly string[]).includes(k);
  const data: DashboardData = {
    rows,
    events: listEvents(conv.id).filter((e) => e.day <= last),
    duration: profile.startedOn ? formatDuration(profile.startedOn, last) : null,
    status: STATUS_LABEL[profile.status],
    mood: MOOD_PHRASE[topMood],
    monthChange: rows.length > 30 ? rows.at(-1)!.overall - rows.at(-31)!.overall : null,
    monthAvgChange: cur != null && prev != null ? cur - prev : null,
    metricNotes,
    duet: [
      { label: "Messages sent", ...stats.messages },
      { label: "Conversations started", ...stats.initiations },
      { label: "Started affection", ...beh.initiated_affection },
      { label: "Apologised", ...beh.apologised },
      { label: "Tried to resolve", ...beh.attempted_resolution },
      { label: "Avoided a hard topic", ...beh.avoided_topic },
    ],
    duetDays,
    stages: stages.filter((s) => known(s.kind)),
    autoDetectStages: !conv.isDemo && user.role !== "read" && rows.length >= 14 && !!getProfile(user.id)?.aiConsentAt && (!stagesTried(conv.id) || stages.some((s) => !known(s.kind))),
    canEdit: user.role !== "read",
    thoughts: { hasVault: hasVault(user.actorId), marks: thoughtMarks(conv.id, user.actorId) },
    isDemo: conv.isDemo,
    pendingDays: (() => { const c = analysisCoverage(conv.id); return c.days - c.analysed; })(),
  };

  return <Dashboard data={data} />;
}
