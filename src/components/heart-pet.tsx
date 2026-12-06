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
/**
 * The part of the page that is actually on screen. On a phone a page that is slightly too wide
 * makes the window report more room than the screen shows, which would park the heart out of sight.
 */
function view() {
  const v = window.visualViewport;
  const root = document.documentElement;
  return { w: Math.min(window.innerWidth, v?.width ?? Infinity, root.clientWidth || Infinity, window.screen?.width || Infinity), h: Math.min(window.innerHeight, v?.height ?? Infinity) };
}
const POS_KEY = "relate-heart-pos";
const HIDDEN_KEY = "relate-heart-hidden";
const MENU_W = 312;
// How it slides when thrown: friction per second (lower is more slippery), how much speed a
// bounce keeps, and the fastest it can go, in pixels per second.
const SLIP = 3.2;
const BOUNCE = 0.5;
const MAX_SPEED = 2400;
/** How often it checks what the other person in the bubble did with it. */
const SYNC_MS = 2500;

/** The heart that lives on every page: it floats, can be dragged anywhere, and laughs when tickled. */
export function HeartFriend({ pet, initial, canEdit, isDemo }: { pet: PetState | null; initial: { name: string; wearing: ClothId[]; pos: { fx: number; fy: number } | null; rev: number }; canEdit: boolean; isDemo: boolean }) {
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
  const drag = useRef<{ dx: number; dy: number; sx: number; sy: number; moved: boolean; trail: { t: number; x: number; y: number }[] } | null>(null);
  const at = useRef<{ x: number; y: number } | null>(null);
  const slide = useRef(0);
  const [gliding, setGliding] = useState(false);
  const rev = useRef(initial.rev);
  const shared = useRef(initial.pos);
  const busy = useRef(false);
  const editing = useRef(false);
  const laughTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const clamp = useCallback((x: number, y: number) => ({
    x: Math.max(4, Math.min(view().w - width - 4, x)),
    y: Math.max(4, Math.min(view().h - height - 4, y)),
  }), [width, height]);

  // Where it was left last time, kept as a share of the window so it survives a resize.
  useEffect(() => {
    const place = () => {
      let fx = shared.current?.fx ?? 0.97, fy = shared.current?.fy ?? 0.86;
      try {
        const saved = shared.current ? null : JSON.parse(localStorage.getItem(POS_KEY) ?? "null");
        if (saved && typeof saved.fx === "number" && typeof saved.fy === "number") { fx = saved.fx; fy = saved.fy; }
        setHidden(localStorage.getItem(HIDDEN_KEY) === "1");
      } catch { /* private mode: it just starts in the corner */ }
      setPos(clamp(fx * (view().w - width), fy * (view().h - height)));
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
  useEffect(() => () => { if (laughTimer.current) clearTimeout(laughTimer.current); cancelAnimationFrame(slide.current); }, []);
  useEffect(() => { at.current = pos; }, [pos]);

  /** Sends a change to the bubble, so the other person sees it too. */
  async function send(change: { name?: string; wearing?: ClothId[]; pos?: { fx: number; fy: number }; tickle?: true }) {
    const res = await api<{ rev: number }>("/api/pet", { method: "PUT", json: change });
    rev.current = Math.max(rev.current, res.rev);
  }
  function remember(p: { x: number; y: number }) {
    busy.current = false;
    const spot = { fx: Math.min(1, Math.max(0, p.x / Math.max(1, view().w - width))), fy: Math.min(1, Math.max(0, p.y / Math.max(1, view().h - height))) };
    shared.current = spot;
    try { localStorage.setItem(POS_KEY, JSON.stringify(spot)); } catch { /* not saved, nothing lost */ }
    if (canEdit) send({ pos: spot }).catch(() => { /* it stays where it is here; the next move tries again */ });
  }

  // What the other person did: a new name, new clothes, a move or a tickle shows up here within
  // a few seconds. Nothing is applied while this person is holding it or typing its name.
  useEffect(() => {
    let stop = false;
    const check = async () => {
      if (document.hidden || busy.current) return;
      try {
        const now = await api<{ name: string; wearing: ClothId[]; pos: { fx: number; fy: number } | null; tickledAt: number; rev: number }>("/api/pet");
        if (stop || busy.current || now.rev <= rev.current) return;
        const fresh = now.tickledAt > rev.current;
        rev.current = now.rev;
        if (!editing.current) setName(now.name);
        setWearing(now.wearing.filter((w) => CLOTHES.some((c) => c.id === w)));
        if (now.pos && (now.pos.fx !== shared.current?.fx || now.pos.fy !== shared.current?.fy)) {
          shared.current = now.pos;
          setGliding(true);
          setPos(clamp(now.pos.fx * (view().w - width), now.pos.fy * (view().h - height)));
          setTimeout(() => setGliding(false), 800);
        }
        if (fresh) laugh();
      } catch { /* offline or signed out: try again next time */ }
    };
    const timer = setInterval(check, SYNC_MS);
    return () => { stop = true; clearInterval(timer); };
  }, [clamp, width, height]);

  /**
   * Let go while moving and it keeps sliding: little friction, bouncing off the edges of the
   * window and off the solid things on the page (anything marked data-bump). It only bounces
   * off something it runs into, so one that scrolls underneath it never traps it.
   */
  function slideFrom(vx: number, vy: number) {
    cancelAnimationFrame(slide.current);
    const solids = [...document.querySelectorAll<HTMLElement>("[data-bump]")];
    const pad = Math.min(width, height) * 0.14;
    const hits = (x: number, y: number, b: DOMRect) => x + width - pad > b.left && x + pad < b.right && y + height - pad > b.top && y + pad < b.bottom;
    let last = performance.now();
    const step = (now: number) => {
      const p = at.current;
      if (!p) return;
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      const boxes = solids.map((el) => el.getBoundingClientRect()).filter((b) => b.width > 0 && b.bottom > 0 && b.top < view().h);
      const free = boxes.filter((b) => !hits(p.x, p.y, b));
      let x = p.x + vx * dt, y = p.y;
      for (const b of free) if (hits(x, y, b)) { x = vx > 0 ? b.left - width + pad : b.right - pad; vx = -vx * BOUNCE; }
      const maxX = view().w - width - 4, maxY = view().h - height - 4;
      if (x < 4) { x = 4; vx = Math.abs(vx) * BOUNCE; } else if (x > maxX) { x = maxX; vx = -Math.abs(vx) * BOUNCE; }
      y += vy * dt;
      for (const b of free) if (hits(x, y, b)) { y = vy > 0 ? b.top - height + pad : b.bottom - pad; vy = -vy * BOUNCE; }
      if (y < 4) { y = 4; vy = Math.abs(vy) * BOUNCE; } else if (y > maxY) { y = maxY; vy = -Math.abs(vy) * BOUNCE; }
      const slow = Math.exp(-dt * SLIP);
      vx *= slow; vy *= slow;
      at.current = { x, y };
      setPos(at.current);
      if (Math.hypot(vx, vy) > 14) slide.current = requestAnimationFrame(step);
      else remember(at.current);
    };
    slide.current = requestAnimationFrame(step);
  }

  function laugh() {
    setTickles((n) => n + 1);
    setLaughing(true);
    if (laughTimer.current) clearTimeout(laughTimer.current);
    laughTimer.current = setTimeout(() => setLaughing(false), 1500);
  }
  const lastTickleSent = useRef(0);
  function tickle() {
    laugh();
    // The other person sees it laugh too, but not more than once every couple of seconds.
    if (canEdit && Date.now() - lastTickleSent.current > 2000) {
      lastTickleSent.current = Date.now();
      send({ tickle: true }).catch(() => {});
    }
  }
  function onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    if (!pos || e.button > 0) return;
    cancelAnimationFrame(slide.current);
    busy.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, sx: e.clientX, sy: e.clientY, moved: false, trail: [] };
  }
  function onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    if (!d.moved) { d.moved = true; setDragging(true); setOpen(false); }
    d.trail.push({ t: performance.now(), x: e.clientX, y: e.clientY });
    if (d.trail.length > 8) d.trail.shift();
    setPos(clamp(e.clientX - d.dx, e.clientY - d.dy));
  }
  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) { busy.current = false; return tickle(); }
    setDragging(false);
    if (!pos) return;
    // How fast it was moving over the last tenth of a second decides how far it slides.
    const now = performance.now();
    const recent = d.trail.filter((p) => now - p.t < 110);
    const first = recent[0], end = recent[recent.length - 1];
    const dt = first && end ? (end.t - first.t) / 1000 : 0;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (dt < 0.012 || still) return remember(pos);
    const cap = (v: number) => Math.max(-MAX_SPEED, Math.min(MAX_SPEED, v));
    slideFrom(cap((end.x - first.x) / dt), cap((end.y - first.y) / dt));
  }
  function hide(value: boolean) {
    setHidden(value);
    setOpen(false);
    try { localStorage.setItem(HIDDEN_KEY, value ? "1" : "0"); } catch { /* fine */ }
  }
  async function save(nextName: string, nextWearing: ClothId[]) {
    setError(null);
    try {
      await send({ name: nextName.trim(), wearing: nextWearing });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  // The name is saved shortly after typing stops, not when the field is left: closing the menu
  // removes the field without it ever being "left". Until it is saved, what the other person's
  // screen says does not replace what is being typed here.
  const nameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function rename(value: string) {
    setName(value);
    editing.current = true;
    if (nameTimer.current) clearTimeout(nameTimer.current);
    nameTimer.current = setTimeout(async () => {
      setError(null);
      try { await send({ name: value.trim() }); } catch (e) { setError((e as Error).message); }
      editing.current = false;
    }, 500);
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
  const above = pos.y > view().h / 2;
  const menuLeft = Math.max(8 - pos.x, Math.min(view().w - MENU_W - 8 - pos.x, width / 2 - MENU_W / 2));
  const shrunk = pet ? pet.peak - pet.points > 3 : false;

  return (
    <div ref={root} className={cx("group fixed z-40", gliding && "transition-[left,top] duration-700 ease-out")} style={{ left: pos.x, top: pos.y, width, height }}>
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
              <input value={name} onChange={(e) => rename(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} maxLength={30} placeholder="Give it a name" aria-label="Name" className="h-10 min-w-0 flex-1 rounded-xl bg-ink px-3 text-base font-bold text-paper outline-none placeholder:text-faint focus:ring-2 focus:ring-rose" />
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
            <span>{canEdit ? "Shared with everyone in this bubble." : "Drag to move. Press to tickle."}</span>
            <button type="button" onClick={() => hide(true)} className="cursor-pointer font-bold text-mute underline underline-offset-4 hover:text-paper">Hide</button>
          </div>
        </div>
      )}
    </div>
  );
}
