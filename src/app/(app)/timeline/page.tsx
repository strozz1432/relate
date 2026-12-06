import { redirect } from "next/navigation";
import { requireUserPage } from "@/lib/auth";
import { listMoments } from "@/lib/moments";
import { getConversation, listEvents } from "@/lib/store";
import { PageHeader } from "@/components/app-shell";
import { Timeline } from "@/components/timeline";

export const metadata = { title: "Timeline" };

export default async function Page({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const user = await requireUserPage();
  const conv = getConversation(user.id);
  if (!conv) redirect("/import");
  const { filter } = await searchParams;
  return (
    <>
      <PageHeader title="Timeline" lead="What the analysis found and what the two of you added yourselves, newest first. Open a detected event to read the messages behind it, correct it, or dismiss it." />
      <Timeline events={listEvents(conv.id)} moments={listMoments(user.id)} canEdit={user.role !== "read"} initialFilter={filter === "review" ? "review" : filter === "ours" ? "ours" : "all"} />
    </>
  );
}
