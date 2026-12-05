import { getStroke } from "perfect-freehand";
import type { Stroke } from "../vault/types";
import { strokeBounds, type Rect } from "./bounds";
import type { StrokeIndex } from "./spatial";
import { paintItems, type ItemLayer } from "./items";
import { replayState, type Replay } from "./replay";

/** x,y = WORLD point at the viewport's top-left. screen = (world - cam) * zoom */
export interface Camera { x: number; y: number; zoom: number }
export const MIN_ZOOM = 0.02, MAX_ZOOM = 8;
export const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
export const toWorld = (c: Camera, sx: number, sy: number) => ({ x: sx / c.zoom + c.x, y: sy / c.zoom + c.y });

/** Camera that shows `b` centred with padding (never zooms in past 100%). */
export function fitCamera(b: Rect, w: number, h: number, pad = 48): Camera {
  const rw = Math.max(b.maxX - b.minX, 1), rh = Math.max(b.maxY - b.minY, 1);
  const zoom = clampZoom(Math.min((w - 2 * pad) / rw, (h - 2 * pad) / rh, 1));
  return { zoom, x: (b.minX + b.maxX) / 2 - w / (2 * zoom), y: (b.minY + b.maxY) / 2 - h / (2 * zoom) };
}

const avg = (a: number, b: number) => (a + b) / 2;
function outlineToSvg(p: number[][]): string {
  if (p.length < 4) return "";
  let a = p[0], b = p[1];
  const c = p[2];
  let d = `M${a[0].toFixed(2)},${a[1].toFixed(2)} Q${b[0].toFixed(2)},${b[1].toFixed(2)} ${avg(b[0], c[0]).toFixed(2)},${avg(b[1], c[1]).toFixed(2)} T`;
  for (let i = 2; i < p.length - 1; i++) {
    a = p[i]; b = p[i + 1];
    d += `${avg(a[0], b[0]).toFixed(2)},${avg(a[1], b[1]).toFixed(2)} `;
  }
  return d + "Z";
}

/** Outline polygon of a stroke (also used by the PDF exporter so print matches screen). */
export function strokeOutline(s: Stroke, final: boolean): number[][] {
  const hl = s.tool === "highlighter"; // highlighter: constant width, no pressure
  return getStroke(s.points, {
    size: s.width, thinning: hl ? 0 : 0.6, smoothing: 0.5, streamline: 0.5,
    simulatePressure: hl ? false : !!s.simulatePressure, last: final,
  });
}
export function buildPath(s: Stroke, final: boolean): Path2D {
  return new Path2D(outlineToSvg(strokeOutline(s, final)));
}

// Both caches are filled lazily, only for strokes that actually get drawn.
const fullCache = new WeakMap<Stroke, Path2D>();
const lowCache = new WeakMap<Stroke, Path2D>();
const committedPath = (s: Stroke) => { let p = fullCache.get(s); if (!p) fullCache.set(s, (p = buildPath(s, true))); return p; };
/** Cheap polyline (every 3rd point) used when zoomed far out. */
function lowPath(s: Stroke): Path2D {
  let p = lowCache.get(s);
  if (p) return p;
  p = new Path2D();
  const pts = s.points, last = pts.length - 1;
  p.moveTo(pts[0][0], pts[0][1]);
  for (let i = 3; i < last; i += 3) p.lineTo(pts[i][0], pts[i][1]);
  p.lineTo(pts[last][0], pts[last][1]);
  lowCache.set(s, p);
  return p;
}

export function applyCamera(ctx: CanvasRenderingContext2D, c: Camera, dpr: number) {
  const s = c.zoom * dpr;
  ctx.setTransform(s, 0, 0, s, -c.x * s, -c.y * s);
}
export const HL_ALPHA = 0.38;
export function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke, final = true) {
  ctx.globalAlpha = s.tool === "highlighter" ? HL_ALPHA : 1;
  ctx.fillStyle = s.color;
  ctx.fill(final ? committedPath(s) : buildPath(s, false));
  ctx.globalAlpha = 1;
}
export function clear(ctx: CanvasRenderingContext2D) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

const GRID = 32, LOD_ZOOM = 0.35, MIN_PX = 0.7;
export interface PaintStats { drawn: number; total: number; candidates: number }

/** Full redraw of what is visible: dot grid + strokes found through the spatial index. */
export function paintBase(ctx: CanvasRenderingContext2D, index: StrokeIndex, c: Camera, dpr: number, hidden?: Set<Stroke> | null, layer?: ItemLayer, replay?: Replay | null, opts?: { grid?: boolean; lod?: boolean }): PaintStats {
  clear(ctx);
  applyCamera(ctx, c, dpr);
  const vw = ctx.canvas.width / dpr / c.zoom, vh = ctx.canvas.height / dpr / c.zoom;
  if (opts?.grid !== false && GRID * c.zoom >= 10) {
    ctx.fillStyle = "rgba(120,135,150,.4)";
    const r = 1.5 / c.zoom;
    for (let x = Math.floor(c.x / GRID) * GRID; x < c.x + vw; x += GRID)
      for (let y = Math.floor(c.y / GRID) * GRID; y < c.y + vh; y += GRID) ctx.fillRect(x - r / 2, y - r / 2, r, r);
  }
  if (layer) paintItems(ctx, layer, { minX: c.x, minY: c.y, maxX: c.x + vw, maxY: c.y + vh }); // images/text sit under ink
  const visible = index.query({ minX: c.x, minY: c.y, maxX: c.x + vw, maxY: c.y + vh });
  const lod = opts?.lod === false ? false : c.zoom < LOD_ZOOM;
  if (lod) { ctx.lineCap = "round"; ctx.lineJoin = "round"; }
  let drawn = 0;
  for (const pass of [0, 1]) { // pass 0: highlighters (under), pass 1: pens
    for (const s of visible) {
      if ((s.tool === "highlighter") !== (pass === 0) || hidden?.has(s)) continue;
      const b = strokeBounds(s);
      if ((b.maxX - b.minX) * c.zoom < MIN_PX && (b.maxY - b.minY) * c.zoom < MIN_PX) continue; // sub-pixel: invisible
      let draw = s, partial = false;
      if (replay) { const r = replayState(s, replay); if (r === "hidden") continue; if (r !== "full") { draw = r; partial = true; } }
      drawn++;
      if (lod) {
        if (partial) continue; // far zoomed-out: a half-written stroke just appears when finished
        ctx.globalAlpha = s.tool === "highlighter" ? HL_ALPHA : 1;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = Math.max(s.width * 0.8, 1 / c.zoom);
        ctx.stroke(lowPath(s));
        ctx.globalAlpha = 1;
      } else paintStroke(ctx, draw, !partial);
    }
  }
  return { drawn, total: index.size, candidates: visible.length };
}
