import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUserPage } from "@/lib/auth";
import { formatDay, formatMonth } from "@/lib/dates";
import { getConversation } from "@/lib/store";
import { getReport } from "@/lib/reports/generate";
import { PageHeader } from "@/components/app-shell";
import { ReportView } from "@/components/report-view";

export const metadata = { title: "Report" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUserPage();
  const conv = getConversation(user.id);
  if (!conv) redirect("/import");
  const report = getReport(conv, (await params).id);
  if (!report) notFound();
  return (
    <>
      <Link href="/reports" className="mb-4 inline-block text-[13px] text-mute underline decoration-line-strong underline-offset-4 hover:text-paper">All reports</Link>
      <PageHeader
        title={report.kind === "monthly" ? formatMonth(report.periodStart) : `Week of ${formatDay(report.periodStart)}`}
        lead={<span className="tnum">{formatDay(report.periodStart)} to {formatDay(report.periodEnd)}</span>}
      />
      <ReportView report={report} />
    </>
  );
}
