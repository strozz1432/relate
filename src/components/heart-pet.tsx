"use client";

import { useState } from "react";
import { formatDay } from "@/lib/dates";
import { CLOTHES, SLOT, STAGES, type ClothId, type Mood, type PetState } from "@/lib/pet";
import { api, cx, Notice } from "./ui";

const HEART = "M60 104 C22 78 12 56 12 40 C12 24 24 14 37 14 C47 14 55 19 60 28 C65 19 73 14 83 14 C96 14 108 24 108 40 C108 56 98 78 60 104 Z";
// How big the character is drawn at each stage, out of the full frame.
const SCALE = [0.5, 0.6, 0.7, 0.8, 0.88, 0.95, 1];

/** The heart character. Purely a drawing: stage sets its size, mood its face, wearing its clothes. */
export function HeartBuddy({ stage, mood, wearing = [], className }: { stage: number; mood: Mood; wearing?: ClothId[]; className?: string }) {
  const s = SCALE[Math.min(stage, SCALE.length - 1)];
  const has = (id: ClothId) => wearing.includes(id);
  const down = mood === "sad" || mood === "worried";
  const up = mood === "happy" || mood === "glowing";
  const baby = stage <= 1;
  return (
    <svg viewBox="0 0 160 170" className={className} role="img" aria-label={`A ${STAGES[stage].name.toLowerCase()} heart, ${mood}`}>
      <defs>
        <linearGradient id="pet-body" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#ffb3c0" />
          <stop offset="100%" stopColor="#f0728a" />
        </linearGradient>
      </defs>
      <ellipse cx="80" cy="160" rx={34 * s} ry={5 * s} fill="#000" opacity="0.25" />
      {/* Feet stay on the ground while the body grows up from them; a sad heart sinks a little. */}
      <g transform={`translate(80 158) scale(${s}) translate(-60 ${down ? -122 : -128})`}>
        <g className={down ? undefined : "pet-bob"}>
          {mood === "glowing" && <path d={HEART} fill="none" stroke="#ffd166" strokeWidth="5" opacity="0.9" transform="translate(60 60) scale(1.13) translate(-60 -60)" />}
          {/* legs and shoes */}
          <path d="M48 96 V118 M72 96 V118" stroke="#d95a75" strokeWidth="6" strokeLinecap="round" />
          <ellipse cx="45" cy="121" rx="9" ry="5" fill="#7a3346" />
          <ellipse cx="75" cy="121" rx="9" ry="5" fill="#7a3346" />
          {/* arms: up when happy, hanging when not */}
          <path d={up ? "M16 52 Q2 44 4 30 M104 52 Q118 44 116 30" : "M15 54 Q4 62 6 76 M105 54 Q116 62 114 76"} stroke="#d95a75" strokeWidth="6" strokeLinecap="round" fill="none" />
          <path d={HEART} fill="url(#pet-body)" transform={down ? "translate(60 104) scale(1.03 0.96) translate(-60 -104)" : undefined} />
          <path d="M30 34 Q33 24 43 23" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" opacity="0.55" />
          {/* cheeks */}
          <ellipse cx="36" cy="62" rx="7" ry="4.5" fill="#ff5c7a" opacity={down ? 0.2 : 0.45} />
          <ellipse cx="84" cy="62" rx="7" ry="4.5" fill="#ff5c7a" opacity={down ? 0.2 : 0.45} />
          {/* eyes */}
          {has("shades") ? (
            <g><rect x="30" y="42" width="26" height="15" rx="6" fill="#17131f" /><rect x="64" y="42" width="26" height="15" rx="6" fill="#17131f" /><path d="M56 47 H64" stroke="#17131f" strokeWidth="3" /></g>
          ) : up ? (
            <path d="M37 53 Q44 44 51 53 M69 53 Q76 44 83 53" stroke="#3a1622" strokeWidth="4" strokeLinecap="round" fill="none" />
          ) : (
            <g fill="#3a1622">
              <circle cx="44" cy="51" r={baby ? 5.5 : 4.5} /><circle cx="76" cy="51" r={baby ? 5.5 : 4.5} />
              <circle cx="45.5" cy="49.5" r="1.6" fill="#fff" /><circle cx="77.500" cy="49.5" r="1.6" fill="#fff" />
              {down && <path d="M35 42 L50 46 M85 42 L70 46" stroke="#3a1622" strokeWidth="3" strokeLinecap="round" />}
            </g>
          )}
          {mood === "sad" && <path d="M86 58 q-4 8 0 11 q4 -3 0 -11z" fill="#7cc4ff" />}
          {has("glasses") && !has("shades") && <g fill="none" stroke="#3a1622" strokeWidth="2.5"><circle cx="44" cy="51" r="10" /><circle cx="76" cy="51" r="10" /><path d="M54 51 H66" /></g>}
          {/* mouth */}
          {mood === "sad" ? <path d="M51 76 Q60 67 69 76" stroke="#3a1622" strokeWidth="3.500" strokeLinecap="round" fill="none" />
            : mood === "worried" ? <path d="M52 72 Q56 69 60 72 T68 72" stroke="#3a1622" strokeWidth="3" strokeLinecap="round" fill="none" />
            : mood === "okay" ? <path d="M52 70 Q60 75 68 70" stroke="#3a1622" strokeWidth="3.500" strokeLinecap="round" fill="none" />
            : <path d="M49 66 Q60 84 71 66 Z" fill="#3a1622" />}
          {/* a newborn keeps its dummy unless it is crying */}
          {stage === 0 && !down && <g><circle cx="60" cy="71" r="7" fill="#7cc4ff" /><circle cx="60" cy="71" r="3" fill="#dff1ff" /></g>}
          {/* clothes */}
          {(has("scarf")) && <g><path d="M30 84 Q60 100 90 84 L87 93 Q60 108 33 93 Z" fill="#7cc4ff" /><path d="M74 96 l4 20 l9 -3 l-5 -19z" fill="#5aa9ea" /></g>}
          {has("bowtie") && <g fill="#b48cff"><path d="M60 88 L46 80 V96 Z M60 88 L74 80 V96 Z" /><circle cx="60" cy="88" r="4" fill="#8f63e6" /></g>}
          {has("bow") && <g fill="#ffd166"><path d="M82 18 L68 8 V28 Z M82 18 L96 8 V28 Z" /><circle cx="82" cy="18" r="4.5" fill="#f0b030" /></g>}
          {has("flower") && <g transform="translate(86 20)">{[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx="0" cy="-7" rx="4.5" ry="6.5" fill="#fff" transform={`rotate(${a})`} />)}<circle r="4" fill="#ffd166" /></g>}
          {has("cap") && <g><path d="M30 24 Q60 -6 90 24 Z" fill="#7cc4ff" /><path d="M84 22 Q104 20 110 28 Q96 30 84 26 Z" fill="#5aa9ea" /><circle cx="60" cy="8" r="3" fill="#5aa9ea" /></g>}
          {has("party") && <g><path d="M60 -16 L42 22 H78 Z" fill="#b48cff" /><path d="M51 3 L69 3 M46.500 13 L73.500 13" stroke="#ffd166" strokeWidth="3" /><circle cx="60" cy="-17" r="5" fill="#ffd166" /></g>}
          {has("crown") && <path d="M36 22 L32 0 L47 12 L60 -6 L73 12 L88 0 L84 22 Z" fill="#ffd166" stroke="#f0b030" strokeWidth="2" strokeLinejoin="round" />}
        </g>
      </g>
    </svg>
  );
}

/** A small beating heart, shown beside any score above 100. */
export function OverHeart({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" className={cx("over-heart", className)} role="img" aria-label="Above 100">
      <path d={HEART} fill="#ff5c7a" />
      <path d="M30 34 Q33 24 43 23" stroke="#fff" strokeWidth="7" strokeLinecap="round" fill="none" opacity="0.7" />
    </svg>
  );
}

const MOOD_LINE: Record<Mood, string> = {
  glowing: "Glowing. You two are above 100.",
  happy: "Happy. The last week has been good.",
  okay: "Doing fine.",
  worried: "A bit worried. The last few days were harder.",
  sad: "Sad. Something hurt lately.",
};

export function PetCard({ pet, initial, canEdit, isDemo }: { pet: PetState; initial: { name: string; wearing: ClothId[] }; canEdit: boolean; isDemo: boolean }) {
  const [name, setName] = useState(initial.name);
  const [wearing, setWearing] = useState<ClothId[]>(initial.wearing);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stage = STAGES[pet.stage];
  const next = STAGES[pet.stage + 1];
  // Something chosen earlier that it has since shrunk out of is simply not drawn.
  const worn = wearing.filter((id) => CLOTHES.find((c) => c.id === id)!.stage <= pet.stage);

  async function save(nextName: string, nextWearing: ClothId[]) {
    setError(null);
    try {
      await api("/api/pet", { method: "PUT", json: { name: nextName.trim(), wearing: nextWearing } });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function toggle(id: ClothId) {
    const on = wearing.includes(id);
    const nextWearing = on ? wearing.filter((x) => x !== id) : [...wearing.filter((x) => SLOT[x] !== SLOT[id]), id];
    setWearing(nextWearing);
    save(name, nextWearing);
  }
  const shrunk = pet.peak - pet.points > 3;

  return (
    <section className="rounded-card bg-panel p-6 sm:p-7" aria-label="Your heart">
      <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-end">
        <HeartBuddy stage={pet.stage} mood={pet.mood} wearing={worn} className="h-[190px] w-[180px] shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {canEdit ? (
              <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => save(name, wearing)} maxLength={30} placeholder="Name your heart" aria-label="Your heart's name" className="panel-title w-[11ch] min-w-0 flex-1 rounded-lg bg-transparent outline-none placeholder:text-faint focus:bg-ink focus:px-2 sm:flex-none sm:w-[14ch]" />
            ) : (
              <h2 className="panel-title">{name || "Your heart"}</h2>
            )}
            <span className="rounded-full bg-rose/15 px-3 py-1 text-xs font-extrabold text-rose">{stage.name}</span>
            {isDemo && <span className="rounded-full bg-you/15 px-3 py-1 text-xs font-extrabold text-you">Demo data</span>}
          </div>
          <p className="mt-1.5 text-[15px] leading-relaxed text-mute">{MOOD_LINE[pet.mood]}</p>

          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-ink" role="progressbar" aria-label={next ? `Growth towards ${next.name}` : "Fully grown"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pet.progress * 100)}>
            <div className="h-full rounded-full bg-rose transition-[width] duration-500" style={{ width: `${Math.max(3, pet.progress * 100)}%` }} />
          </div>
          <p className="tnum mt-2 text-[13px] leading-relaxed text-faint">
            {next ? <>About <span className="text-paper">{Math.ceil(pet.toNext!)} good days</span> to become a {next.name}. </> : <>As big as a heart gets. </>}
            <span className={pet.weekChange > 0.05 ? "text-up" : pet.weekChange < -0.05 ? "text-down" : undefined}>{pet.weekChange > 0.05 ? `Grew ${pet.weekChange.toFixed(1)} this week.` : pet.weekChange < -0.05 ? `Shrank ${Math.abs(pet.weekChange).toFixed(1)} this week.` : "No change this week."}</span>
            {shrunk && " It has been bigger than this before."}
          </p>
          <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-faint">Born {formatDay(pet.bornOn)}, the first day of your imported history, and grown through all {pet.days.toLocaleString("en")} days since. Good days make it grow, hard days make it shrink.</p>

          {canEdit && (
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mt-3 cursor-pointer text-sm font-bold text-paper underline underline-offset-4">{open ? "Close the wardrobe" : "Dress it up"}</button>
          )}
        </div>
      </div>

      {open && canEdit && (
        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Wardrobe">
          {CLOTHES.map((c) => {
            const locked = c.stage > pet.stage;
            const on = wearing.includes(c.id) && !locked;
            return (
              <button key={c.id} type="button" disabled={locked} aria-pressed={on} onClick={() => toggle(c.id)}
                className={cx("rounded-full px-4 py-2 text-sm font-bold transition-colors", locked ? "cursor-not-allowed bg-ink text-faint" : on ? "cursor-pointer bg-rose text-ink" : "cursor-pointer bg-ink text-mute hover:text-paper")}>
                {c.label}{locked && <span className="ml-1.5 text-xs font-semibold">at {STAGES[c.stage].name}</span>}
              </button>
            );
          })}
        </div>
      )}
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
    </section>
  );
}
