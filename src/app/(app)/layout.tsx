import { redirect } from "next/navigation";
import { requireUserPage } from "@/lib/auth";
import { conversationSpan, getConversation, getProfile } from "@/lib/store";
import { today } from "@/lib/dates";
import { AppShell } from "@/components/app-shell";
import { EvidenceProvider } from "@/components/evidence";
import { coffeeUrl } from "@/lib/coffee";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUserPage();
  const state = getProfile(user.id);
  if (!state?.onboardedAt) redirect("/bubbles");
  const conv = getConversation(user.id);
  const names = { self: state.profile.name, partner: state.profile.partnerName };
  const lastDay = (conv && conversationSpan(conv.id).lastDay) || today();
  return (
    <AppShell names={names} isDemo={!!conv?.isDemo} role={user.role} coffee={coffeeUrl()}>
      <EvidenceProvider names={names} lastDay={lastDay}>{children}</EvidenceProvider>
    </AppShell>
  );
}
