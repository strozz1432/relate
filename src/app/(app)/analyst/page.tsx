import { redirect } from "next/navigation";
import { requireUserPage } from "@/lib/auth";
import { getConversation, scores } from "@/lib/store";
import { PageHeader } from "@/components/app-shell";
import { Analyst } from "@/components/analyst";

export const metadata = { title: "AI Analyst" };

export default async function Page() {
  const user = await requireUserPage();
  const conv = getConversation(user.id);
  if (!conv) redirect("/import");
  return (
    <>
      <PageHeader title="AI Analyst" />
      <Analyst hasScores={scores(conv.id).length > 0} />
    </>
  );
}
