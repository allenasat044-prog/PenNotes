import type { Stroke } from "../vault/types";
import { intersects, strokeBounds, type Rect } from "./bounds";
import type { StrokeIndex } from "./spatial";
import { paintItems, type ItemLayer } from "./items";
import { replayState, type Replay } from "./replay";
import { penStyle, shapeToSvg, strokeShape } from "./penStyles";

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

/** Outline polygon of a stroke (kept for callers that want one outline; pen styles can be several pieces, see strokeShape). */
export function strokeOutline(s: Stroke, final: boolean): number[][] {
  return strokeShape(s, final).polys[0] ?? [];
}
export function buildPath(s: Stroke, final: boolean): Path2D {
  return new Path2D(shapeToSvg(strokeShape(s, final)));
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
/** Pencil texture: a small tile of speckled ink in the stroke colour, repeated over the stroke. */
const grainPatterns = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();
const grainTiles = new Map<string, HTMLCanvasElement>();
function grainFill(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | string {
  let per = grainPatterns.get(ctx);
  if (!per) grainPatterns.set(ctx, (per = new Map()));
  let pat = per.get(color);
  if (pat) return pat;
  let tile = grainTiles.get(color);
  if (!tile) {
    const N = 96;
    tile = document.createElement("canvas"); tile.width = tile.height = N;
    const c = tile.getContext("2d");
    if (!c) return color;
    c.fillStyle = color; c.fillRect(0, 0, N, N);
    const img = c.getImageData(0, 0, N, N);
    let seed = 1337; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); // same grain every time
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = rnd() < 0.18 ? 0 : Math.round(140 + 115 * rnd());
    c.putImageData(img, 0, 0);
    grainTiles.set(color, tile);
  }
  const made = ctx.createPattern(tile, "repeat");
  if (!made) return color;
  if (typeof DOMMatrix !== "undefined") made.setTransform(new DOMMatrix().scale(0.5)); // 1 tile pixel = half a world unit
  per.set(color, made);
  return made;
}
export function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke, final = true) {
  const hl = s.tool === "highlighter", st = penStyle(s.style);
  ctx.globalAlpha = hl ? HL_ALPHA : st.alpha;
  ctx.fillStyle = !hl && st.grain ? grainFill(ctx, s.color) : s.color;
  ctx.fill(final ? committedPath(s) : buildPath(s, false));
  ctx.globalAlpha = 1;
}
export function clear(ctx: CanvasRenderingContext2D) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

const GRID = 32, LOD_ZOOM = 0.35, MIN_PX = 0.7;
/** Template pages: where they are, what is printed on them and the desk colour around them. Ink and items are clipped to the pages. */
export interface PagesDraw { rects: Rect[]; art(i: number): ImageBitmap | null; paper: string; desk: string }
function paintPages(ctx: CanvasRenderingContext2D, pg: PagesDraw, c: Camera, vw: number, vh: number) {
  const view = { minX: c.x, minY: c.y, maxX: c.x + vw, maxY: c.y + vh };
  ctx.fillStyle = pg.desk; ctx.fillRect(c.x, c.y, vw, vh);
  const a = ctx.getTransform().a; // device pixels per world unit
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  for (let i = 0; i < pg.rects.length; i++) {
    const r = pg.rects[i];
    if (!intersects(r, view)) continue;
    if (a > 0.1) { ctx.save(); ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 2; ctx.fillStyle = pg.paper; ctx.fillRect(r.minX, r.minY, r.maxX - r.minX, r.maxY - r.minY); ctx.restore(); }
    else { ctx.fillStyle = pg.paper; ctx.fillRect(r.minX, r.minY, r.maxX - r.minX, r.maxY - r.minY); }
    const bmp = pg.art(i);
    if (bmp) ctx.drawImage(bmp, r.minX, r.minY, r.maxX - r.minX, r.maxY - r.minY);
  }
  ctx.save(); ctx.beginPath(); // from here on only the pages themselves can be drawn on
  for (const r of pg.rects) if (intersects(r, view)) ctx.rect(r.minX, r.minY, r.maxX - r.minX, r.maxY - r.minY);
  ctx.clip();
}
export interface PaintStats { drawn: number; total: number; candidates: number }

/** Full redraw of what is visible: dot grid + strokes found through the spatial index. */
export function paintBase(ctx: CanvasRenderingContext2D, index: StrokeIndex, c: Camera, dpr: number, hidden?: Set<Stroke> | null, layer?: ItemLayer, replay?: Replay | null, opts?: { grid?: boolean; lod?: boolean; pages?: PagesDraw | null }): PaintStats {
  clear(ctx);
  applyCamera(ctx, c, dpr);
  const vw = ctx.canvas.width / dpr / c.zoom, vh = ctx.canvas.height / dpr / c.zoom;
  const pg = opts?.pages ?? null;
  if (pg) paintPages(ctx, pg, c, vw, vh); // leaves a clip on the context: restored before returning
  if (!pg && opts?.grid !== false && GRID * c.zoom >= 10) {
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
  if (pg) ctx.restore();
  return { drawn, total: index.size, candidates: visible.length };
}
