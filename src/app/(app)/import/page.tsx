import { redirect } from "next/navigation";
import { requireUserPage } from "@/lib/auth";
import { conversationSpan, getConversation, getProfile, listSources } from "@/lib/store";
import { db } from "@/lib/db";
import { ConnectedApps } from "@/components/connected-apps";
import { formatDay } from "@/lib/dates";
import { PageHeader } from "@/components/app-shell";
import { AnalysisPanel } from "@/components/analysis-panel";
import { DemoLoader } from "@/components/demo-loader";
import { ImportFlow } from "@/components/import-flow";

export const metadata = { title: "Import" };

export default async function Page() {
  const user = await requireUserPage();
  if (user.role !== "owner") redirect("/dashboard");
  const conv = getConversation(user.id);
  const state = getProfile(user.id);
  if (!state?.onboardedAt) redirect("/bubbles");
  const { profile } = state;
  const span = conv ? conversationSpan(conv.id) : null;
  const sources = conv && !conv.isDemo ? listSources(conv.id) : [];
  const telegramLive = !!db().prepare("SELECT 1 FROM telegram_links WHERE user_id = ? AND watched_chat_id IS NOT NULL AND enabled = 1").get(user.id);
  return (
    <>
      <PageHeader
        title="Import and analysis"
        lead={
          span?.firstDay
            ? <>{conv!.isDemo ? "Demo conversation" : sources.length > 1 ? `${sources.length} apps together` : conv!.title}: <span className="tnum">{span.messages.toLocaleString("en")}</span> messages from {formatDay(span.firstDay)} to {formatDay(span.lastDay!)}{span.removed > 0 ? `, ${span.removed} later deleted` : ""}.</>
            : "Bring in your conversation, then let the AI read it."
        }
      />
      <div className="max-w-[820px] space-y-5">
        {conv && <AnalysisPanel key={`${conv.id}-${span?.messages}`} />}
        {sources.length > 0 && <ConnectedApps sources={sources} telegramLive={telegramLive} names={{ self: profile.name, partner: profile.partnerName }} />}
        <ImportFlow hasConversation={!!conv} isDemo={!!conv?.isDemo} selfName={profile.name} />
        {!conv && <DemoLoader />}
      </div>
    </>
  );
}
