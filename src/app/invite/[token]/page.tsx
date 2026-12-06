import Link from "next/link";
import { realUser } from "@/lib/auth";
import { findInvite } from "@/lib/sharing";
import { AcceptInvite } from "@/components/sharing";
import { Wordmark } from "@/components/wordmark";

export const metadata = { title: "Invitation", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = findInvite(token);
  const me = await realUser();
  const next = `?next=${encodeURIComponent(`/invite/${token}`)}`;
  const pill = "inline-flex h-12 w-full items-center justify-center rounded-full text-[15px] font-bold";

  return (
    <main className="grid min-h-dvh place-items-center px-5 py-12">
      <div className="w-full max-w-[440px]">
        <Wordmark className="mb-8" />
        <section className="rounded-card bg-panel p-7">
          {!invite || invite.state !== "open" ? (
            <>
              <h1 className="page-title">This link no longer works</h1>
              <p className="mt-3 leading-relaxed text-mute">{!invite ? "It is not a valid invite, or it was cancelled." : "It has already been used. If you were the one who used it, sign in and the bubble is on your first page."} Otherwise ask the person who sent it for a new one.</p>
              <Link href="/" className={`${pill} mt-6 bg-raised text-paper`}>Sign in</Link>
            </>
          ) : (
            <>
              <h1 className="page-title">{invite.ownerName} invited you</h1>
              <p className="mt-3 leading-relaxed text-mute">
                You will be able to {invite.role === "edit" ? "see and edit" : "see"} the dashboard {invite.ownerName} keeps about {invite.partnerName ? `${invite.ownerName} and ${invite.partnerName}` : "your relationship"}: the scores, the timeline and the messages behind them.
              </p>
              <div className="mt-6">
                {me ? (
                  me.id === invite.ownerId ? <p className="rounded-2xl bg-you/10 px-4 py-3.5 text-sm leading-relaxed">This is your own invite. Send this link to your partner rather than opening it yourself.</p> : (
                    <>
                      <p className="mb-4 text-sm text-mute">Signed in as {me.email}. It will stay among your love bubbles until {invite.ownerName} removes your access.</p>
                      {me.adult ? <AcceptInvite token={token} /> : <Link href="/confirm-age" className={`${pill} bg-paper text-ink`}>Confirm you are 18 or older first</Link>}
                    </>
                  )
                ) : (
                  <div className="space-y-3">
                    <Link href={`/signup${next}`} className={`${pill} bg-paper text-ink`}>Create an account</Link>
                    <Link href={`/login${next}`} className={`${pill} bg-raised text-paper`}>I already have one</Link>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
