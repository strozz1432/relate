import { redirect } from "next/navigation";
import { requireUserPage } from "@/lib/auth";
import { getProfile } from "@/lib/store";
import { Onboarding } from "@/components/onboarding";
import { keyInfo, mayUseServer } from "@/lib/analysis/credentials";
import { aiConfigured, withCredential } from "@/lib/analysis/llm";

export const metadata = { title: "Set up" };

export default async function Page() {
  const user = await requireUserPage();
  // Setting up is for your own bubble; while viewing someone else's, go back to the list.
  if (user.role !== "owner" || getProfile(user.id)?.onboardedAt) redirect("/bubbles");
  const server = mayUseServer(user.id);
  return <Onboarding ai={{ key: keyInfo(user.id), server, serverReady: server && withCredential("server", aiConfigured) }} />;
}
