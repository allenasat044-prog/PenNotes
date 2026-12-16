import rough from "roughjs";
import type { Drawable, Options } from "roughjs/bin/core";
import type { RoughCanvas } from "roughjs/bin/canvas";
import type { ShapeItem, ShapeKind } from "../vault/types";

export const SHAPES: { id: ShapeKind; label: string }[] = [
  { id: "rect", label: "Rectangle" }, { id: "ellipse", label: "Ellipse" }, { id: "line", label: "Line" }, { id: "arrow", label: "Arrow" },
  { id: "diamond", label: "Diamond" }, { id: "triangle", label: "Triangle" }, { id: "star", label: "Star" },
];
export const ROUGHNESS = [{ v: 0.4, l: "Neat" }, { v: 1.2, l: "Sketchy" }, { v: 2.4, l: "Messy" }];

const gen = rough.generator();
const cache = new WeakMap<ShapeItem, Drawable[]>(); // items are immutable: one set of drawables per item object

/** Corner points of a polygon-like shape inside the box (x, y, w, h). */
export function polygon(shape: ShapeKind, x: number, y: number, w: number, h: number): [number, number][] {
  const cx = x + w / 2, cy = y + h / 2;
  if (shape === "diamond") return [[cx, y], [x + w, cy], [cx, y + h], [x, cy]];
  if (shape === "triangle") return [[cx, y], [x + w, y + h], [x, y + h]];
  const pts: [number, number][] = []; // star: 5 points, outer radius fits the box
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.4 : 1; pts.push([cx + Math.cos(a) * r * (w / 2), cy + Math.sin(a) * r * (h / 2)]); }
  return pts;
}
/** The two ends of a line or arrow. */
export function lineEnds(s: ShapeItem): [number, number, number, number] {
  return [s.fx ? s.x + s.w : s.x, s.fy ? s.y + s.h : s.y, s.fx ? s.x : s.x + s.w, s.fy ? s.y : s.y + s.h];
}
export function drawables(s: ShapeItem): Drawable[] {
  const hit = cache.get(s);
  if (hit) return hit;
  const o: Options = { roughness: s.rough, seed: s.seed, stroke: s.color, strokeWidth: s.sw, bowing: 1, ...(s.fill !== "none" && s.shape !== "line" && s.shape !== "arrow" ? { fill: s.color, fillStyle: s.fill, fillWeight: Math.max(1, s.sw * 0.7), hachureGap: Math.max(4, s.sw * 3.2) } : {}) };
  const out: Drawable[] = [];
  if (s.shape === "rect") out.push(gen.rectangle(s.x, s.y, s.w, s.h, o));
  else if (s.shape === "ellipse") out.push(gen.ellipse(s.x + s.w / 2, s.y + s.h / 2, s.w, s.h, o));
  else if (s.shape === "line" || s.shape === "arrow") {
    const [x1, y1, x2, y2] = lineEnds(s);
    out.push(gen.line(x1, y1, x2, y2, o));
    if (s.shape === "arrow") { // arrow head: two short lines back from the tip
      const ang = Math.atan2(y2 - y1, x2 - x1), len = Math.min(36, Math.max(10, Math.hypot(x2 - x1, y2 - y1) * 0.25 + s.sw * 2));
      for (const d of [-0.5, 0.5]) out.push(gen.line(x2, y2, x2 - Math.cos(ang + d) * len, y2 - Math.sin(ang + d) * len, { ...o, seed: s.seed + 7 }));
    }
  } else out.push(gen.polygon(polygon(s.shape, s.x, s.y, s.w, s.h), o));
  cache.set(s, out);
  return out;
}
const canvases = new WeakMap<HTMLCanvasElement, RoughCanvas>();
/** Draw a shape with the canvas' current transform. */
export function paintShape(ctx: CanvasRenderingContext2D, s: ShapeItem) {
  let rc = canvases.get(ctx.canvas);
  if (!rc) { rc = rough.canvas(ctx.canvas); canvases.set(ctx.canvas, rc); }
  for (const d of drawables(s)) rc.draw(d);
}
