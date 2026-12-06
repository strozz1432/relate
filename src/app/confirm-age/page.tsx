import { redirect } from "next/navigation";
import { realUser } from "@/lib/auth";
import { ConfirmAge } from "@/components/bubbles";
import { Wordmark } from "@/components/wordmark";

export const metadata = { title: "Confirm your age" };

export default async function Page() {
  const me = await realUser();
  if (!me) redirect("/login");
  if (me.adult) redirect("/");
  return (
    <main className="grid min-h-dvh place-items-center px-5 py-12">
      <div className="w-full max-w-[440px]">
        <Wordmark className="mb-8" />
        <section className="rounded-card bg-panel p-7">
          <h1 className="page-title">One thing first</h1>
          <p className="mt-3 leading-relaxed text-mute">Relationship OS is for adults. Please confirm before you continue. You are asked once.</p>
          <ConfirmAge />
        </section>
      </div>
    </main>
  );
}
