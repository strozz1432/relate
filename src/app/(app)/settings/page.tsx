import { redirect } from "next/navigation";
import { requireUserPage } from "@/lib/auth";
import { aiBackend, aiCompany } from "@/lib/analysis/llm";
import { withAi } from "@/lib/analysis/credentials";
import { listShares } from "@/lib/sharing";
import { getConversation, getProfile } from "@/lib/store";
import { PageHeader } from "@/components/app-shell";
import { Settings } from "@/components/settings";
import { SharedAccess, Sharing } from "@/components/sharing";
import { TelegramBot } from "@/components/telegram-bot";
import { AiAccess } from "@/components/ai-access";
import { keyInfo, mayUseServer } from "@/lib/analysis/credentials";
import { aiConfigured, withCredential } from "@/lib/analysis/llm";

export const metadata = { title: "Settings" };

export default async function Page() {
  const user = await requireUserPage();
  const state = getProfile(user.id);
  if (!state?.onboardedAt) redirect("/bubbles");
  const conv = getConversation(user.id);
  if (user.role !== "owner") {
    return (
      <>
        <PageHeader title="Settings" />
        <SharedAccess ownerName={state.profile.name} role={user.role} email={user.email} />
      </>
    );
  }
  return (
    <>
      <PageHeader title="Settings" />
      <div className="mb-5 max-w-[720px] space-y-5">
        <Sharing initial={listShares(user.id)} partnerName={state.profile.partnerName} />
        <AiAccess initial={{ key: keyInfo(user.id), server: mayUseServer(user.id), serverReady: mayUseServer(user.id) && withCredential("server", aiConfigured) }} />
        <TelegramBot partnerName={state.profile.partnerName} hasRealConversation={!!conv && !conv.isDemo} />
      </div>
      <Settings key={withAi(user.id, aiCompany)} initial={state.profile} email={user.email} consent={!!state.aiConsentAt} hasConversation={!!conv} isDemo={!!conv?.isDemo} viaClaudeCode={withAi(user.id, aiBackend) === "claude-code"} company={withAi(user.id, aiCompany)} />
    </>
  );
}
