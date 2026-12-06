import { redirect } from "next/navigation";
import { requireUserPage } from "@/lib/auth";
import { getConversation } from "@/lib/store";
import { reportPeriods } from "@/lib/reports/generate";
import { PageHeader } from "@/components/app-shell";
import { ReportsList } from "@/components/reports-list";

export const metadata = { title: "Reports" };

export default async function Page() {
  const user = await requireUserPage();
  const conv = getConversation(user.id);
  if (!conv) redirect("/import");
  return (
    <>
      <PageHeader title="Reports" lead="A written summary of one week or one month, built from that period's messages, events and counts. Reports are written when you ask for one; none are generated in the background." />
      <ReportsList periods={reportPeriods(conv)} />
    </>
  );
}
