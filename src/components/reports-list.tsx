"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDay, formatMonth } from "@/lib/dates";
import type { ReportPeriod } from "@/lib/reports/generate";
import { api, Button, Notice, Segmented } from "./ui";

export function ReportsList({ periods }: { periods: ReportPeriod[] }) {
  const router = useRouter();
  const [kind, setKind] = useState<"weekly" | "monthly">("monthly");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = periods.filter((p) => p.kind === kind);

  async function generate(p: ReportPeriod) {
    setBusy(p.start);
    setError(null);
    try {
      const { id } = await api<{ id: string }>("/api/reports", { json: { kind: p.kind, start: p.start } });
      router.push(`/reports/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  return (
    <div className="max-w-[760px]">
      <Segmented label="Report length" value={kind} onChange={setKind} options={[{ value: "monthly", label: "Monthly" }, { value: "weekly", label: "Weekly" }]} />
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      {shown.length === 0 ? (
        <p className="mt-6 text-[15px] leading-relaxed text-mute">Reports cover periods that have been analysed. There are none yet.</p>
      ) : (
        <ul className="mt-5 divide-y divide-line border-y border-line">
          {shown.map((p) => (
            <li key={p.start} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
              <div>
                <p className="text-[16px]">{p.kind === "monthly" ? formatMonth(p.start) : `Week of ${formatDay(p.start)}`}</p>
                <p className="tnum text-[13px] text-faint">{formatDay(p.start)} to {formatDay(p.end)}</p>
              </div>
              <div className="flex items-center gap-2">
                {p.reportId && <Link href={`/reports/${p.reportId}`} className="inline-flex h-8 items-center rounded-full bg-paper px-3.5 text-[13px] font-bold text-ink hover:bg-white">Open report</Link>}
                <Button size="sm" variant={p.reportId ? "ghost" : "secondary"} busy={busy === p.start} disabled={!!busy && busy !== p.start} onClick={() => generate(p)}>{p.reportId ? "Write again" : "Write report"}</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
