import { redirect } from "next/navigation";
import { realUser } from "@/lib/auth";
import { listBubbles } from "@/lib/bubbles";
import { Bubbles } from "@/components/bubbles";
import { coffeeUrl } from "@/lib/coffee";

export const metadata = { title: "Love bubbles" };

export default async function Page() {
  const me = await realUser();
  if (!me) redirect("/login");
  if (!me.adult) redirect("/confirm-age");
  const bubbles = listBubbles(me.id);
  if (bubbles.length === 0) redirect("/onboarding"); // brand new: set up the first bubble
  return <Bubbles bubbles={bubbles} hasOwn={bubbles.some((b) => b.role === "owner")} email={me.email} coffee={coffeeUrl()} />;
}
