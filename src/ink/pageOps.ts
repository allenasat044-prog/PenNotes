import type { Item, PageSetup, Stroke } from "../vault/types";
import { MAX_PAGES, PAGE_GAP, PAGE_H, nearestPage, type Geo } from "../templates/pages";
import { strokeBounds } from "./bounds";
import { transformStroke } from "./edit";
import { transformItem } from "./items";
import type { Op } from "./lassoSplit";

/**
 * Page operations. The pages of a note are rectangles stacked on one canvas, so every page operation is
 * "move or copy what is inside some rectangles": a new layout says what each page of the result is made of.
 */
export interface Bucket { strokes: Stroke[]; items: Item[] }
/** The contents of a copied page, with y measured from the top of the page. */
export type ClipPage = Bucket;
export type PageAction = "add" | "cut" | "copy" | "paste" | "duplicate" | "clear" | "delete" | "up" | "down";

/** Which page each stroke and item belongs to: a stroke by the middle of its box, an item by its top-left corner. */
export function assignToPages(g: Geo, strokes: Stroke[], items: Item[]): Bucket[] {
  const out: Bucket[] = Array.from({ length: g.n }, () => ({ strokes: [], items: [] }));
  for (const s of strokes) { if (!s.points.length) continue; const b = strokeBounds(s); out[nearestPage(g, (b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2)].strokes.push(s); }
  for (const i of items) out[nearestPage(g, i.x + 1, i.y + 1)].items.push(i);
  return out;
}
/** A short fingerprint of what is on one page (changes when anything on it changes), to know when its preview is out of date. */
export function pageSig(b: Bucket): string {
  let h = 0x811c9dc5;
  const mix = (t: string) => { for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } };
  for (const s of b.strokes) mix(`${s.id}:${s.points.length}`);
  for (const i of b.items) mix(JSON.stringify(i));
  return `${b.strokes.length}.${b.items.length}.${h.toString(16)}`;
}
/** The typed text on a page, lower case (for searching). */
export const pageText = (b: Bucket): string => b.items.map((i) => (i.k === "text" ? i.text : "")).join(" ").toLowerCase();

export type Src = { t: "keep"; from: number } | { t: "copy"; from: number } | { t: "blank" } | { t: "clip"; page: ClipPage };
const identity = (n: number): Src[] => Array.from({ length: n }, (_, i) => ({ t: "keep", from: i }));
const uniq = (pages: number[]) => [...new Set(pages)].sort((a, b) => a - b);
export const layoutAdd = (n: number, after: number): Src[] => { const l = identity(n); l.splice(Math.min(n, Math.max(0, after + 1)), 0, { t: "blank" }); return l; };
export function layoutDelete(n: number, pages: number[]): Src[] { const d = new Set(pages), l = identity(n).filter((s) => s.t === "keep" && !d.has(s.from)); return l.length ? l : [{ t: "blank" }]; } // a note always keeps at least one page
export const layoutClear = (n: number, pages: number[]): Src[] => { const d = new Set(pages); return identity(n).map((s, i) => (d.has(i) ? ({ t: "blank" } as Src) : s)); };
export function layoutDuplicate(n: number, pages: number[]): Src[] { const ps = uniq(pages), l = identity(n); if (ps.length) l.splice(ps[ps.length - 1] + 1, 0, ...ps.map((p) => ({ t: "copy", from: p }) as Src)); return l; }
export const layoutPaste = (n: number, after: number, clip: ClipPage[]): Src[] => { const l = identity(n); l.splice(Math.min(n, Math.max(0, after + 1)), 0, ...clip.map((page) => ({ t: "clip", page }) as Src)); return l; };
/** The chosen pages one step up (-1) or down (+1), keeping their order; null when they are already at the edge. */
export function layoutMove(n: number, pages: number[], dir: -1 | 1): Src[] | null {
  const sel = new Set(pages), l = identity(n);
  if (dir < 0) { if (sel.has(0)) return null; for (let i = 1; i < n; i++) if (sel.has(i)) [l[i - 1], l[i]] = [l[i], l[i - 1]]; }
  else { if (sel.has(n - 1)) return null; for (let i = n - 2; i >= 0; i--) if (sel.has(i)) [l[i], l[i + 1]] = [l[i + 1], l[i]]; }
  return l;
}

/** The copy of some pages for the page clipboard. */
export const toClip = (g: Geo, buckets: Bucket[], pages: number[]): ClipPage[] => {
  const stride = (g.h ?? PAGE_H) + PAGE_GAP;
  return uniq(pages).map((p) => ({ strokes: buckets[p].strokes.map((s) => transformStroke(s, 0, 0, 1, 0, -p * stride)), items: buckets[p].items.map((i) => transformItem(i, 0, 0, 1, 0, -p * stride)) }));
};

/** What happens when the pages become `layout`: the new page setup, and the one undo step that moves/copies/removes the ink and items. */
export function relayout(su: PageSetup, buckets: Bucket[], layout: Src[]): { setup: PageSetup; op: Op } {
  const n = layout.length;
  if (n > MAX_PAGES) throw new Error(`A note can have up to ${MAX_PAGES} pages.`);
  const stride = (su.h ?? PAGE_H) + PAGE_GAP;
  const kept = new Set<number>();
  for (const s of layout) if (s.t === "keep") kept.add(s.from);
  const removed: Stroke[] = [], added: Stroke[] = [], removedItems: Item[] = [], addedItems: Item[] = [];
  buckets.forEach((b, i) => { if (!kept.has(i)) { removed.push(...b.strokes); removedItems.push(...b.items); } });
  layout.forEach((src, j) => {
    if (src.t === "blank") return;
    if (src.t === "keep") {
      const dy = (j - src.from) * stride, b = buckets[src.from];
      if (!dy || !b) return;
      for (const s of b.strokes) { removed.push(s); added.push(transformStroke(s, 0, 0, 1, 0, dy)); }
      for (const i of b.items) { removedItems.push(i); addedItems.push(transformItem(i, 0, 0, 1, 0, dy)); }
      return;
    }
    const base: Bucket | undefined = src.t === "copy" ? buckets[src.from] : src.page;
    if (!base) return;
    const dy = j * stride - (src.t === "copy" ? src.from * stride : 0); // a clip page is already measured from its own top
    for (const s of base.strokes) added.push(transformStroke(s, 0, 0, 1, 0, dy));
    for (const i of base.items) addedItems.push({ ...transformItem(i, 0, 0, 1, 0, dy), id: crypto.randomUUID() } as Item);
  });
  const old = new Set(su.bm ?? []), bm = layout.flatMap((s, j) => (s.t === "keep" && old.has(s.from) ? [j] : []));
  const setup: PageSetup = { t: su.t, n, ...(su.h ? { h: su.h } : {}), ...(bm.length ? { bm } : {}) };
  return { setup, op: { removed, added, removedItems, addedItems, setupFrom: su, setupTo: setup } };
}
export const toggleBookmark = (su: PageSetup, page: number): PageSetup => {
  const set = new Set(su.bm ?? []);
  if (set.has(page)) set.delete(page); else set.add(page);
  const { bm: _old, ...rest } = su; void _old;
  return set.size ? { ...rest, bm: [...set].sort((a, b) => a - b) } : rest;
};
