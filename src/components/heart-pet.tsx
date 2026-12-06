"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { formatDay } from "@/lib/dates";
import { CLOTHES, FULL_SIZE_AT, SLOT, STAGES, type ClothId, type Mood, type PetState } from "@/lib/pet";
import { api, cx, Notice } from "./ui";

const HEART = "M60 104 C22 78 12 56 12 40 C12 24 24 14 37 14 C47 14 55 19 60 28 C65 19 73 14 83 14 C96 14 108 24 108 40 C108 56 98 78 60 104 Z";

/** A small beating heart, shown beside any score above 100. */
export function OverHeart({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" className={cx("over-heart", className)} role="img" aria-label="Above 100">
      <path d={HEART} fill="#ff5c7a" />
      <path d="M30 34 Q33 24 43 23" stroke="#fff" strokeWidth="7" strokeLinecap="round" fill="none" opacity="0.7" />
    </svg>
  );
}

// The drawings in /public/heart, one set per stage: width of the 360-tall picture, and where
// the head, eyes and chest are in it, so clothes land in the right place.
const ART = [
  { id: "baby", w: 488, head: [165, 44], eyes: [180, 328, 170, 44], neck: [252, 312] },
  { id: "toddler", w: 454, head: [145, 22], eyes: [154, 300, 143, 40], neck: [227, 262] },
  { id: "kid", w: 396, head: [125, 46], eyes: [133, 260, 148, 36], neck: [197, 256] },
] as const;
type Face = "calm" | "laugh" | "sad";

function Clothes({ art, wearing }: { art: (typeof ART)[number]; wearing: ClothId[] }) {
  const has = (id: ClothId) => wearing.includes(id);
  const [hx, hy] = art.head, [lx, rx, ey, er] = art.eyes, [nx, ny] = art.neck;
  return (
    <svg viewBox={`0 -70 ${art.w} 430`} className="pointer-events-none absolute left-0 w-full" style={{ top: `${(-70 / 360) * 100}%`, height: `${(430 / 360) * 100}%` }} aria-hidden>
      {has("glasses") && <g fill="rgba(255,255,255,0.18)" stroke="#2b1a22" strokeWidth="7"><circle cx={lx} cy={ey} r={er + 8} /><circle cx={rx} cy={ey} r={er + 8} /><path d={`M${lx + er + 8} ${ey} H${rx - er - 8}`} fill="none" /></g>}
      {has("shades") && <g fill="#17131f"><rect x={lx - er - 12} y={ey - er * 0.7} width={er * 2 + 24} height={er * 1.5} rx={er * 0.5} /><rect x={rx - er - 12} y={ey - er * 0.7} width={er * 2 + 24} height={er * 1.5} rx={er * 0.5} /><rect x={lx} y={ey - er * 0.5} width={rx - lx} height="9" /></g>}
      {has("bowtie") && <g transform={`translate(${nx} ${ny})`} fill="#7cc4ff"><path d="M0 0 L-44 -26 V26 Z M0 0 L44 -26 V26 Z" /><circle r="13" fill="#4f9fe0" /></g>}
      <g transform={`translate(${hx} ${hy}) rotate(-14)`}>
        {has("bow") && <g fill="#ffd166"><path d="M0 -6 L-42 -32 V20 Z M0 -6 L42 -32 V20 Z" /><circle cy="-6" r="13" fill="#f0b030" /></g>}
        {has("party") && <g><path d="M0 -100 L-46 6 H46 Z" fill="#b48cff" /><path d="M-22 -46 H22 M-36 -16 H36" stroke="#ffd166" strokeWidth="9" /><circle cy="-102" r="13" fill="#ffd166" /></g>}
        {has("crown") && <path d="M-54 6 L-62 -52 L-28 -22 L0 -66 L28 -22 L62 -52 L54 6 Z" fill="#ffd166" stroke="#f0b030" strokeWidth="5" strokeLinejoin="round" />}
      </g>
    </svg>
  );
}

/** The heart character as a picture: stage picks the drawing, face the expression. */
export function HeartArt({ stage, face, wearing = [], height, glow }: { stage: number; face: Face; wearing?: ClothId[]; height: number; glow?: boolean }) {
  const art = ART[Math.min(stage, ART.length - 1)];
  return (
    <span className="relative block" style={{ height, width: (height * art.w) / 360, filter: glow ? "drop-shadow(0 0 10px rgba(255, 209, 102, 0.75))" : "drop-shadow(0 6px 10px rgba(0, 0, 0, 0.35))" }}>
      {/* All three faces are kept loaded so the change on a tickle is instant. */}
      {(["calm", "laugh", "sad"] as const).map((f) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={f} src={`/heart/${art.id}-${f}.webp`} alt="" draggable={false} className={cx("absolute inset-0 h-full w-full select-none", f === face ? "opacity-100" : "opacity-0")} />
      ))}
      <Clothes art={art} wearing={wearing} />
    </span>
  );
}

const MOOD_LINE: Record<Mood, string> = {
  glowing: "Glowing. You two are above 100.",
  happy: "Happy. The last week has been good.",
  okay: "Doing fine.",
  worried: "A bit worried. The last few days were harder.",
  sad: "Sad. Something hurt lately.",
};
const POS_KEY = "relate-heart-pos";
const HIDDEN_KEY = "relate-heart-hidden";
const MENU_W = 312;

/** The heart that lives on every page: it floats, can be dragged anywhere, and laughs when tickled. */
export function HeartFriend({ pet, initial, canEdit, isDemo }: { pet: PetState | null; initial: { name: string; wearing: ClothId[] }; canEdit: boolean; isDemo: boolean }) {
  const stageIndex = pet?.stage ?? 0;
  const stage = STAGES[stageIndex];
  const next = STAGES[stageIndex + 1];
  const art = ART[stageIndex];
  const height = Math.round(74 + 44 * Math.min(1, (pet?.points ?? 0) / FULL_SIZE_AT));
  const width = (height * art.w) / 360;

  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [hidden, setHidden] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [tickles, setTickles] = useState(0);
  const [laughing, setLaughing] = useState(false);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initial.name);
  const [wearing, setWearing] = useState<ClothId[]>(initial.wearing);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ dx: number; dy: number; sx: number; sy: number; moved: boolean } | null>(null);
  const laughTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const clamp = useCallback((x: number, y: number) => ({
    x: Math.max(4, Math.min(window.innerWidth - width - 4, x)),
    y: Math.max(4, Math.min(window.innerHeight - height - 4, y)),
  }), [width, height]);

  // Where it was left last time, kept as a share of the window so it survives a resize.
  useEffect(() => {
    const place = () => {
      let fx = 0.97, fy = 0.86;
      try {
        const saved = JSON.parse(localStorage.getItem(POS_KEY) ?? "null");
        if (saved && typeof saved.fx === "number" && typeof saved.fy === "number") { fx = saved.fx; fy = saved.fy; }
        setHidden(localStorage.getItem(HIDDEN_KEY) === "1");
      } catch { /* private mode: it just starts in the corner */ }
      setPos(clamp(fx * (window.innerWidth - width), fy * (window.innerHeight - height)));
    };
    const frame = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", place); };
  }, [clamp, width, height]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, [open]);
  useEffect(() => () => { if (laughTimer.current) clearTimeout(laughTimer.current); }, []);

  function tickle() {
    setTickles((n) => n + 1);
    setLaughing(true);
    if (laughTimer.current) clearTimeout(laughTimer.current);
    laughTimer.current = setTimeout(() => setLaughing(false), 1500);
  }
  function onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    if (!pos || e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, sx: e.clientX, sy: e.clientY, moved: false };
  }
  function onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    if (!d.moved) { d.moved = true; setDragging(true); setOpen(false); }
    setPos(clamp(e.clientX - d.dx, e.clientY - d.dy));
  }
  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) return tickle();
    setDragging(false);
    if (pos) {
      try {
        localStorage.setItem(POS_KEY, JSON.stringify({ fx: pos.x / Math.max(1, window.innerWidth - width), fy: pos.y / Math.max(1, window.innerHeight - height) }));
      } catch { /* not saved, nothing lost */ }
    }
  }
  function hide(value: boolean) {
    setHidden(value);
    setOpen(false);
    try { localStorage.setItem(HIDDEN_KEY, value ? "1" : "0"); } catch { /* fine */ }
  }
  async function save(nextName: string, nextWearing: ClothId[]) {
    setError(null);
    try {
      await api("/api/pet", { method: "PUT", json: { name: nextName.trim(), wearing: nextWearing } });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function toggle(id: ClothId) {
    const nextWearing = wearing.includes(id) ? wearing.filter((x) => x !== id) : [...wearing.filter((x) => SLOT[x] !== SLOT[id]), id];
    setWearing(nextWearing);
    save(name, nextWearing);
  }

  if (!pos) return null;
  if (hidden) {
    return (
      <button type="button" onClick={() => hide(false)} className="fixed bottom-4 right-4 z-40 flex h-11 cursor-pointer items-center gap-2 rounded-full bg-panel px-4 text-sm font-bold text-mute shadow-lg hover:text-paper" aria-label={`Bring ${name || "your heart"} back`}>
        <OverHeart className="size-4 [animation:none]" /> Show {name || "heart"}
      </button>
    );
  }

  const mood = pet?.mood ?? "okay";
  const down = mood === "sad" || mood === "worried";
  const face: Face = laughing ? "laugh" : down ? "sad" : "calm";
  // Something chosen earlier that it has since shrunk out of is simply not drawn.
  const worn = wearing.filter((id) => CLOTHES.find((c) => c.id === id)!.stage <= stageIndex);
  const above = pos.y > window.innerHeight / 2;
  const menuLeft = Math.max(8 - pos.x, Math.min(window.innerWidth - MENU_W - 8 - pos.x, width / 2 - MENU_W / 2));
  const shrunk = pet ? pet.peak - pet.points > 3 : false;

  return (
    <div ref={root} className="group fixed z-40" style={{ left: pos.x, top: pos.y, width, height }}>
      <div className={cx(dragging ? "pet-held" : down ? "pet-float pet-float-low" : "pet-float")}>
        <button
          type="button"
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tickle(); } }}
          aria-label={`${name || "Your heart"}, a ${stage.name.toLowerCase()}. Press to tickle, drag to move.`}
          className={cx("block touch-none rounded-[40%] outline-offset-4", dragging ? "cursor-grabbing" : "cursor-grab")}
        >
          <span key={tickles} className={cx("block", laughing && "pet-tickle")}>
            <HeartArt stage={stageIndex} face={face} wearing={worn} height={height} glow={mood === "glowing"} />
          </span>
        </button>
        {laughing && (
          <span key={`h${tickles}`} className="pointer-events-none absolute inset-x-0 top-0" aria-hidden>
            {[0, 1, 2].map((i) => <span key={i} className="pet-pop absolute top-1" style={{ left: `${20 + i * 28}%`, animationDelay: `${i * 90}ms` }}><OverHeart className="block size-4 [animation:none] [filter:none]" /></span>)}
          </span>
        )}
      </div>

      <button
        type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${name || "Heart"} settings`}
        className={cx("absolute -right-3 -top-3 grid size-9 cursor-pointer place-items-center rounded-full bg-panel text-paper shadow-lg ring-1 ring-line-strong transition-opacity duration-150 hover:bg-raised focus-visible:opacity-100 [@media(hover:none)]:opacity-100", open ? "opacity-100" : "opacity-0 group-hover:opacity-100", dragging && "!opacity-0")}
      >
        <MoreHorizontal className="size-5" aria-hidden />
      </button>

      {open && (
        <div role="dialog" aria-label={`About ${name || "your heart"}`} className="anim-fade absolute rounded-3xl bg-panel p-5 text-left shadow-2xl ring-1 ring-line-strong" style={{ width: MENU_W, maxWidth: "calc(100vw - 16px)", left: menuLeft, ...(above ? { bottom: height + 14 } : { top: height + 14 }) }}>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit ? (
              <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => save(name, wearing)} maxLength={30} placeholder="Give it a name" aria-label="Name" className="h-10 min-w-0 flex-1 rounded-xl bg-ink px-3 text-base font-bold text-paper outline-none placeholder:text-faint focus:ring-2 focus:ring-rose" />
            ) : (
              <p className="flex-1 text-base font-bold text-paper">{name || "Your heart"}</p>
            )}
            <span className="rounded-full bg-rose/15 px-3 py-1 text-xs font-extrabold text-rose">{stage.name}</span>
            {isDemo && <span className="rounded-full bg-you/15 px-3 py-1 text-xs font-extrabold text-you">Demo data</span>}
          </div>

          {pet ? (
            <>
              <p className="mt-3 text-sm leading-relaxed text-mute">{MOOD_LINE[pet.mood]}</p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink" role="progressbar" aria-label={next ? `Growth towards ${next.name}` : "Growth"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pet.progress * 100)}>
                <div className="h-full rounded-full bg-rose" style={{ width: `${Math.max(3, pet.progress * 100)}%` }} />
              </div>
              <p className="tnum mt-2 text-[13px] leading-relaxed text-faint">
                {next ? <>About <span className="text-paper">{Math.ceil(pet.toNext!)} good days</span> until it is a {next.name.toLowerCase()}. </> : pet.progress < 1 ? <>Still getting bigger. </> : <>As big as it gets. </>}
                <span className={pet.weekChange > 0.05 ? "text-up" : pet.weekChange < -0.05 ? "text-down" : undefined}>{pet.weekChange > 0.05 ? `Grew ${pet.weekChange.toFixed(1)} this week.` : pet.weekChange < -0.05 ? `Shrank ${Math.abs(pet.weekChange).toFixed(1)} this week.` : "No change this week."}</span>
                {shrunk && " It has been bigger before."}
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-faint">Born {formatDay(pet.bornOn)} and grown through {pet.days.toLocaleString("en")} days of your history. Good days make it grow, hard days make it shrink.</p>
            </>
          ) : (
            <p className="mt-3 text-sm leading-relaxed text-mute">Just born. It starts growing once your messages have been read.</p>
          )}

          {canEdit && (
            <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Clothes">
              {CLOTHES.map((c) => {
                const locked = c.stage > stageIndex;
                const on = wearing.includes(c.id) && !locked;
                return (
                  <button key={c.id} type="button" disabled={locked} aria-pressed={on} onClick={() => toggle(c.id)} title={locked ? `Unlocks when it is a ${STAGES[c.stage].name.toLowerCase()}` : undefined}
                    className={cx("h-9 rounded-full px-3.5 text-[13px] font-bold transition-colors", locked ? "cursor-not-allowed bg-ink text-faint/60" : on ? "cursor-pointer bg-rose text-ink" : "cursor-pointer bg-ink text-mute hover:text-paper")}>
                    {c.label}
                  </button>
                );
              })}
            </div>
          )}
          {error && <Notice tone="error" className="mt-3">{error}</Notice>}
          <div className="mt-4 flex items-center justify-between gap-3 text-[13px] text-faint">
            <span>Drag to move. Press to tickle.</span>
            <button type="button" onClick={() => hide(true)} className="cursor-pointer font-bold text-mute underline underline-offset-4 hover:text-paper">Hide</button>
          </div>
        </div>
      )}
    </div>
  );
}
