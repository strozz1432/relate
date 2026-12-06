import { redirect } from "next/navigation";
import { requireUserPage } from "@/lib/auth";
import { getProfile } from "@/lib/store";
import { Onboarding } from "@/components/onboarding";

export const metadata = { title: "Set up" };

export default async function Page() {
  const user = await requireUserPage();
  // Setting up is for your own bubble; while viewing someone else's, go back to the list.
  if (user.role !== "owner" || getProfile(user.id)?.onboardedAt) redirect("/bubbles");
  return <Onboarding />;
}
