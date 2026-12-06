"use client";

import { useEffect, useRef } from "react";
import { createNoise2D } from "simplex-noise";

// A field of thin vertical lines that sway like water and part around hearts.
//
// The hearts are not drawn. Each one is the classic heart curve
//   (x² + y² − 1)³ − x²·y³ = 0
// used as a force: where that expression is negative a point is inside a heart, and the lines
// there are pushed sideways out of it. They bunch up along the outline and leave the inside
// open, so the heart shows up as a gap in the lines. The hearts sit on a staggered grid, drift
// slowly upward, and each one beats a little at its own pace.

type Point = { x: number; y: number; cx: number; cy: number; vx: number; vy: number };

const X_GAP = 7;
const Y_GAP = 8;
/** Distance between hearts, in pixels. */
const CELL = 170;
/** Half-width of a heart, in pixels. */
const SIZE = 44;

/** Negative inside the heart, positive outside. u and v are in heart units, v pointing up. */
function heart(u: number, v: number) {
  const a = u * u + v * v - 1;
  return a * a * a - u * u * v * v * v;
}

export function Waves({ className = "", strokeColor = "#ff8fb1", strokeOpacity = 0.34 }: { className?: string; strokeColor?: string; strokeOpacity?: number }) {
  const container = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const box = container.current, el = svg.current;
    if (!box || !el) return;
    const noise = createNoise2D();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lines: Point[][] = [];
    let paths: SVGPathElement[] = [];
    let width = 0, height = 0;
    let frame = 0;
    const mouse = { x: -1000, y: -1000, sx: -1000, sy: -1000, lx: 0, ly: 0, speed: 0, angle: 0, set: false };

    function build() {
      const r = box!.getBoundingClientRect();
      width = r.width;
      height = r.height;
      for (const p of paths) p.remove();
      paths = [];
      lines = [];
      const columns = Math.ceil((width + 120) / X_GAP), rows = Math.ceil((height + 40) / Y_GAP);
      const x0 = (width - X_GAP * columns) / 2, y0 = (height - Y_GAP * rows) / 2;
      for (let i = 0; i < columns; i++) {
        const points: Point[] = [];
        for (let j = 0; j < rows; j++) points.push({ x: x0 + X_GAP * i, y: y0 + Y_GAP * j, cx: 0, cy: 0, vx: 0, vy: 0 });
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", strokeColor);
        path.setAttribute("stroke-opacity", String(strokeOpacity));
        path.setAttribute("stroke-width", "1");
        el!.appendChild(path);
        paths.push(path);
        lines.push(points);
      }
    }

    /** How far the hearts push a point sideways, and the gentle water sway on top. */
    function shape(p: Point, time: number): [number, number] {
      const sway = noise((p.x + time * 0.008) * 0.003, (p.y + time * 0.003) * 0.002) * 8;
      let dx = Math.cos(sway) * 3, dy = Math.sin(sway) * 2;

      // Which heart is nearest: rows are staggered and the whole grid drifts upward.
      const gy = p.y + time * 0.014;
      const row = Math.round(gy / CELL);
      const gx = p.x + (row % 2 ? CELL / 2 : 0);
      const col = Math.round(gx / CELL);
      const beat = 1 + 0.07 * Math.sin(time * 0.0022 + col * 1.7 + row * 2.3) + 0.05 * noise(col * 0.9, row * 0.9 + time * 0.0001);
      const size = SIZE * beat;
      const u = (gx - col * CELL) / size;
      const v = -(gy - row * CELL) / size + 0.15;
      if (Math.abs(u) < 2.2 && Math.abs(v) < 2.2) {
        const f = heart(u, v);
        // 1 inside the heart, fading quickly just outside it.
        const inside = f <= 0 ? 1 : Math.exp(-f * 6);
        // Push outwards from the heart's middle line; nothing at the very centre so lines don't tear.
        dx += (u / (Math.abs(u) + 0.12)) * inside * size * 0.8;
        dy += inside * -size * 0.06;
      }
      return [dx, dy];
    }

    function draw(time: number) {
      // The pointer pushes the lines like a hand through water.
      mouse.sx += (mouse.x - mouse.sx) * 0.1;
      mouse.sy += (mouse.y - mouse.sy) * 0.1;
      const mdx = mouse.x - mouse.lx, mdy = mouse.y - mouse.ly;
      mouse.speed = Math.min(100, mouse.speed + (Math.hypot(mdx, mdy) - mouse.speed) * 0.1);
      mouse.angle = Math.atan2(mdy, mdx);
      mouse.lx = mouse.x;
      mouse.ly = mouse.y;
      const reach = Math.max(175, mouse.speed);

      lines.forEach((points, i) => {
        let d = "";
        for (let j = 0; j < points.length; j++) {
          const p = points[j];
          const dist = Math.hypot(p.x - mouse.sx, p.y - mouse.sy);
          if (dist < reach) {
            const f = (1 - dist / reach) * reach * mouse.speed * 0.00035;
            p.vx += Math.cos(mouse.angle) * f;
            p.vy += Math.sin(mouse.angle) * f;
          }
          p.vx = (p.vx - p.cx * 0.01) * 0.95;
          p.vy = (p.vy - p.cy * 0.01) * 0.95;
          p.cx = Math.max(-50, Math.min(50, p.cx + p.vx));
          p.cy = Math.max(-50, Math.min(50, p.cy + p.vy));
          const [dx, dy] = shape(p, time);
          d += `${j ? "L" : "M"}${(p.x + dx + p.cx).toFixed(1)} ${(p.y + dy + p.cy).toFixed(1)}`;
        }
        paths[i].setAttribute("d", d);
      });
    }

    function tick(time: number) {
      if (!document.hidden) draw(time);
      frame = requestAnimationFrame(tick);
    }
    function onMove(e: PointerEvent) {
      const r = box!.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
      if (!mouse.set) { mouse.sx = mouse.lx = mouse.x; mouse.sy = mouse.ly = mouse.y; mouse.set = true; }
    }
    function onResize() {
      build();
      if (still) draw(0);
    }

    build();
    if (still) draw(0);
    else frame = requestAnimationFrame(tick);
    window.addEventListener("resize", onResize);
    if (!still) window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      for (const p of paths) p.remove();
    };
  }, [strokeColor, strokeOpacity]);

  return (
    <div ref={container} aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <svg ref={svg} className="block h-full w-full" xmlns="http://www.w3.org/2000/svg" />
    </div>
  );
}
