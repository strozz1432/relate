"use client";

import { useEffect, useRef } from "react";

// A quiet field of the little things people type to say they care: <3, :), xo, ♡.
// A few sit faintly at rest. Moving the pointer leaves a wake of them behind it: each cell the
// pointer passes is given "heat", which fades at a rate fixed when it was stamped. A fast pass
// stamps many cells lightly (a long thin trail that fades quickly); a slow pass stamps fewer,
// hotter cells (a fat blob that lingers). The warmer a cell, the fonder the thing it shows.

/** Coolest to warmest. Each cell keeps one choice from each tier for the whole session. */
const TIERS: string[][] = [
  ["·", ".", "'", "~", "(", ")", "*"],
  [":)", ";)", "xo", ":*", "c:", "^^", ":3", "(:", "<3"],
  ["<3", "♡", "xoxo", ":D", "☺︎", "♪", "✿", "<33"],
  ["♥︎", "❤︎", "♡", "<3", "❥", "☻︎"],
];

// The same scatter every time for a given window size.
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function LoveWake({ cellSize = 26, className = "" }: { /** grid cell size in px */ cellSize?: number; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ink = getComputedStyle(canvas).color;
    // Symbol fonts first, so hearts and faces are drawn as plain one-colour glyphs, not colour emoji.
    const font = `ui-monospace, "SF Mono", Menlo, Consolas, "Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2", monospace`;

    let cols = 0, rows = 0;
    let heat = new Float32Array(0), rate = new Float32Array(0), ambient = new Float32Array(0);
    let pick = new Uint8Array(0);
    let raf = 0, last = 0;
    const pointer = { x: -1, y: -1, t: 0, has: false };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      cols = Math.max(1, Math.ceil(width / cellSize));
      rows = Math.max(1, Math.ceil(height / cellSize));
      const n = cols * rows;
      heat = new Float32Array(n);
      rate = new Float32Array(n).fill(1.4);
      ambient = new Float32Array(n);
      pick = new Uint8Array(n);
      const rand = mulberry32(0xa53f9c1 ^ (cols * 71 + rows));
      for (let i = 0; i < n; i++) {
        pick[i] = Math.floor(rand() * 256);
        // A sparse, near-silent ground state.
        if (rand() < 0.05) ambient[i] = 0.1 + rand() * 0.3;
      }
    };

    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = ink;
      for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
          const idx = gy * cols + gx;
          const lum = Math.max(ambient[idx], heat[idx]);
          if (lum <= 0.03) continue;
          const tier = TIERS[Math.min(TIERS.length - 1, Math.floor(lum * TIERS.length))];
          const glyph = tier[pick[idx] % tier.length];
          // Longer ones are set a little smaller so they stay inside their cell.
          ctx.font = `${Math.round(cellSize * (glyph.length > 3 ? 0.36 : glyph.length > 2 ? 0.44 : 0.56))}px ${font}`;
          ctx.globalAlpha = Math.min(1, 0.12 + lum * 0.8);
          ctx.fillText(glyph, gx * cellSize + cellSize / 2, gy * cellSize + cellSize / 2);
        }
      }
      ctx.globalAlpha = 1;
    };

    // A soft round blot of heat around a point, remembering how fast this pass should fade.
    const stamp = (px: number, py: number, radiusCells: number, decayRate: number) => {
      const cx = px / cellSize, cy = py / cellSize;
      const r = Math.max(0.6, radiusCells);
      for (let gy = Math.max(0, Math.floor(cy - r)); gy <= Math.min(rows - 1, Math.ceil(cy + r)); gy++) {
        for (let gx = Math.max(0, Math.floor(cx - r)); gx <= Math.min(cols - 1, Math.ceil(cx + r)); gx++) {
          const d = Math.hypot(gx + 0.5 - cx, gy + 0.5 - cy);
          if (d > r) continue;
          const idx = gy * cols + gx;
          const falloff = 1 - d / r;
          if (falloff > heat[idx]) { heat[idx] = falloff; rate[idx] = decayRate; }
        }
      }
    };

    // Listened for on the window: the canvas sits behind the page and never takes the pointer itself.
    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      const inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height;
      const now = performance.now();
      if (!inside) { pointer.has = false; return; }
      if (pointer.has) {
        const dx = x - pointer.x, dy = y - pointer.y;
        const dist = Math.hypot(dx, dy);
        const speed = dist / Math.max(1, now - pointer.t); // px per ms
        const radiusCells = Math.max(0.7, Math.min(2.2, 2.0 / (1 + speed * 1.6)));
        const decayRate = Math.max(0.6, Math.min(3.5, 0.8 + speed * 2.4));
        const steps = Math.max(1, Math.ceil(dist / (cellSize * 0.5)));
        for (let s = 1; s <= steps; s++) stamp(pointer.x + (dx * s) / steps, pointer.y + (dy * s) / steps, radiusCells, decayRate);
      } else stamp(x, y, 1.4, 1.2);
      pointer.x = x;
      pointer.y = y;
      pointer.t = now;
      pointer.has = true;
    };

    const loop = (now: number) => {
      const dt = last ? Math.min(64, now - last) / 1000 : 1 / 60;
      last = now;
      let warm = false;
      for (let i = 0; i < heat.length; i++) {
        if (heat[i] > 0) { heat[i] = Math.max(0, heat[i] - rate[i] * dt); warm = true; }
      }
      // Nothing to redraw while the field is at rest.
      if (warm || now - lastDraw > 1000) { draw(); lastDraw = now; }
      raf = requestAnimationFrame(loop);
    };
    let lastDraw = 0;

    resize();
    draw();
    if (!reduced) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      raf = requestAnimationFrame(loop);
    }
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { resize(); draw(); }, 150);
    };
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(raf);
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
    };
  }, [cellSize]);

  return <canvas ref={canvasRef} aria-hidden className={`pointer-events-none block h-full w-full text-rose ${className}`} />;
}
