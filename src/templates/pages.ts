import type { PageSetup } from "../vault/types";
import type { Rect } from "../ink/bounds";

/** Where the pages are: how many, and how tall each is (A4 unless the template is another size). PageSetup fits this. */
export type Geo = { n: number; h?: number };
/** A4 at 96 dpi, in world units (the same units as ink and text). Pages are stacked top to bottom. */
export const PAGE_W = 794, PAGE_H = 1123, PAGE_GAP = 48, MAX_PAGES = 50, DESK_MARGIN = 80, MIN_PAGE_H = 400, MAX_PAGE_H = 3000;

export const pageRect = (i: number, h = PAGE_H): Rect => ({ minX: 0, minY: i * (h + PAGE_GAP), maxX: PAGE_W, maxY: i * (h + PAGE_GAP) + h });
export const pageRects = (g: Geo): Rect[] => Array.from({ length: g.n }, (_, i) => pageRect(i, g.h));
export const pagesBounds = (g: Geo): Rect => ({ minX: 0, minY: 0, maxX: PAGE_W, maxY: pageRect(Math.max(g.n, 1) - 1, g.h).maxY });

/** A note's page setup read from disk or a plugin: anything unusable means "no template" (the unlimited canvas). */
export function normalizeSetup(raw: unknown): PageSetup | null {
  if (!raw || typeof raw !== "object") return null;
  const { t, n, h, bm } = raw as { t?: unknown; n?: unknown; h?: unknown; bm?: unknown };
  if (typeof t !== "string" || !t || t.length > 60 || typeof n !== "number" || !Number.isFinite(n)) return null;
  const out: PageSetup = { t, n: Math.min(MAX_PAGES, Math.max(1, Math.floor(n))) };
  if (typeof h === "number" && Number.isFinite(h) && h >= MIN_PAGE_H && h <= MAX_PAGE_H && Math.round(h) !== PAGE_H) out.h = Math.round(h); // only stored when it differs from A4
  if (Array.isArray(bm)) { const ok = [...new Set(bm.filter((v): v is number => Number.isInteger(v) && v >= 0 && v < out.n))].sort((a, b) => a - b); if (ok.length) out.bm = ok; }
  return out;
}

/** Index of the page that contains the point, or -1 (outside every page, or in the gap between two). */
export function pageAt(g: Geo, x: number, y: number): number {
  if (x < 0 || x > PAGE_W || y < 0) return -1;
  const h = g.h ?? PAGE_H, i = Math.floor(y / (h + PAGE_GAP));
  return i >= 0 && i < g.n && y <= pageRect(i, h).maxY ? i : -1;
}
/** The page closest to the point (never -1). */
export function nearestPage(g: Geo, x: number, y: number): number {
  const i = Math.floor((y + PAGE_GAP / 2) / ((g.h ?? PAGE_H) + PAGE_GAP));
  return Math.min(g.n - 1, Math.max(0, i));
}
export const clampTo = (r: Rect, x: number, y: number): [number, number] => [Math.min(r.maxX, Math.max(r.minX, x)), Math.min(r.maxY, Math.max(r.minY, y))];

/** Camera position (top-left in world units) that keeps the pages in reach: a little desk around them, never lost off-screen. */
export function clampCamera(x: number, y: number, zoom: number, g: Geo, viewW: number, viewH: number): { x: number; y: number } {
  const b = pagesBounds(g), vw = viewW / zoom, vh = viewH / zoom;
  const lo = (min: number, max: number, v: number) => (max - min <= v ? (min + max) / 2 - v / 2 : 0);
  const ax = b.minX - DESK_MARGIN, bx = b.maxX + DESK_MARGIN, ay = b.minY - DESK_MARGIN, by = b.maxY + DESK_MARGIN;
  return {
    x: bx - ax <= vw ? lo(ax, bx, vw) : Math.min(bx - vw, Math.max(ax, x)),
    y: by - ay <= vh ? lo(ay, by, vh) : Math.min(by - vh, Math.max(ay, y)),
  };
}
/** Camera that shows the top of the first page at (almost) the full width of the view. */
export function fitPageCamera(viewW: number, viewH: number, pad = 24, pageH = PAGE_H): { x: number; y: number; zoom: number } {
  const portrait = pageH > PAGE_W; // tall pages: fill the width and scroll down; landscape pages (planners): show the whole page
  const zoom = Math.min(2, Math.max(0.1, Math.min((viewW - 2 * pad) / PAGE_W, ((viewH - 2 * pad) / pageH) * (portrait ? 1.6 : 1))));
  return { zoom, x: PAGE_W / 2 - viewW / (2 * zoom), y: -pad / zoom };
}

export const inside = (b: Rect, outer: Rect) => b.minX >= outer.minX - 0.01 && b.maxX <= outer.maxX + 0.01 && b.minY >= outer.minY - 0.01 && b.maxY <= outer.maxY + 0.01;
/** Smallest shift that brings `box` inside `outer` (a box larger than `outer` is centred). */
export function shiftInto(box: Rect, outer: Rect): { dx: number; dy: number } {
  const f = (lo: number, hi: number, olo: number, ohi: number) => (hi - lo > ohi - olo ? (olo + ohi) / 2 - (lo + hi) / 2 : lo < olo ? olo - lo : hi > ohi ? ohi - hi : 0);
  return { dx: f(box.minX, box.maxX, outer.minX, outer.maxX), dy: f(box.minY, box.maxY, outer.minY, outer.maxY) };
}
/** Pull every point of a stroke into one page's rectangle (a pen can't leave the page it started on). */
export function clampPoints<T extends number[]>(points: T[], r: Rect): T[] {
  return points.map((p) => { const [x, y] = clampTo(r, p[0], p[1]); return (x === p[0] && y === p[1] ? p : [x, y, ...p.slice(2)]) as T; });
}
/** Where a box of size w x h ends up when it is dropped/pasted at (x, y): inside the page nearest to its centre. */
export function placeInPages(g: Geo, x: number, y: number, w: number, h: number): { x: number; y: number } {
  const r = pageRect(nearestPage(g, x + w / 2, y + h / 2), g.h);
  return { x: Math.min(r.maxX - w, Math.max(r.minX, x)), y: Math.min(r.maxY - h, Math.max(r.minY, y)) };
}
