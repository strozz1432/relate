import { redirect } from "next/navigation";
import { requireUserPage } from "@/lib/auth";
import { conversationSpan, getConversation, getProfile, scores } from "@/lib/store";
import { CLOTH_IDS, growPet, type ClothId } from "@/lib/pet";
import { HeartFriend } from "@/components/heart-pet";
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
      <HeartFriend
        pet={conv ? growPet(scores(conv.id)) : null}
        initial={{ pos: state.profile.pet?.pos ?? null, rev: state.profile.pet?.rev ?? 0, name: state.profile.pet?.name ?? "", wearing: (state.profile.pet?.wearing ?? []).filter((w): w is ClothId => (CLOTH_IDS as string[]).includes(w)) }}
        canEdit={user.role !== "read"}
        isDemo={!!conv?.isDemo}
      />
    </AppShell>
  );
}
