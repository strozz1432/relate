import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { Wordmark } from "@/components/wordmark";
import { LoveWake } from "@/components/background-love-wake";

// The line on the left is an illustration of the product's main graph, not data.
const PATH = "M0 150 C40 140 70 120 110 112 S180 96 215 92 S262 86 280 150 S300 196 322 188 S352 120 384 108 S452 84 490 78 S560 60 600 54";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  if (await currentUser()) redirect("/");
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <section className="wash relative m-4 hidden flex-col justify-between overflow-hidden rounded-[36px] p-12 text-[#09090a] lg:flex">
        <Wordmark size="lg" dark />
        <div>
          <svg viewBox="0 0 600 240" className="w-full max-w-[600px] overflow-visible" role="img" aria-label="Illustration: a line that rises, dips sharply, and recovers">
            <path d={PATH} fill="none" stroke="#09090a" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="2400" style={{ animation: "draw 2.4s var(--ease-out-soft) 0.2s both" }} />
            <g className="anim-fade" style={{ animationDelay: "1.5s" }}>
              <circle cx="280" cy="150" r="6" fill="#09090a" stroke="#fff" strokeWidth="2" />
              <text x="296" y="216" fill="#09090a" fontSize="14" fontWeight="700">Argument, 23 Sep</text>
              <circle cx="384" cy="108" r="6" fill="#fff" stroke="#09090a" strokeWidth="2" />
              <text x="400" y="136" fill="#09090a" fontSize="14" fontWeight="700">Made up, 28 Sep</text>
            </g>
          </svg>
          <h1 className="mt-12 max-w-[16ch] text-[46px] font-extrabold leading-[1.02] tracking-[-0.04em]">How the two of you have changed, in your own words.</h1>
          <p className="mt-5 max-w-[46ch] text-[16px] font-semibold leading-relaxed opacity-80">
            Import your chat history from Telegram, WhatsApp, Instagram or TikTok. The analysis reads Russian and English in context, marks what happened and when, and shows the evidence behind every point on the graph.
          </p>
        </div>
        <p className="text-[13px] font-bold opacity-70">Your messages are stored encrypted on this server and are never shown to another account.</p>
      </section>
      <section className="relative flex flex-col justify-center overflow-hidden px-6 py-12 sm:px-12">
        {/* A field of <3, :) and hearts that follows the pointer; faded out behind the form so it stays easy to read. */}
        <LoveWake className="absolute inset-0 [mask-image:radial-gradient(ellipse_250px_290px_at_center,transparent_0,transparent_70%,black_130%)]" />
        <div className="relative mx-auto w-full max-w-[360px]">
          <Wordmark className="mb-10 lg:hidden" />
          {children}
        </div>
      </section>
    </main>
  );
}
