import type { ImageItem, Item, PdfPageItem, TextItem } from "../vault/types";
import { intersects, type Rect } from "./bounds";

export const LINE = 1.3;
export const FONT = (size: number) => `${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
export type Measure = (text: string, size: number) => number;

/** Greedy word wrap; words wider than the box are broken by character. Pure, so it is unit-testable. */
export function wrapText(text: string, w: number, size: number, measure: Measure): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    if (!para) { out.push(""); continue; }
    let line = "";
    for (const word of para.split(" ")) {
      const trial = line ? line + " " + word : word;
      if (measure(trial, size) <= w) { line = trial; continue; }
      if (line) { out.push(line); line = ""; }
      if (measure(word, size) <= w) { line = word; continue; }
      let chunk = "";
      for (const ch of word) { if (chunk && measure(chunk + ch, size) > w) { out.push(chunk); chunk = ch; } else chunk += ch; }
      line = chunk;
    }
    out.push(line);
  }
  return out;
}

let mctx: CanvasRenderingContext2D | null = null;
const realMeasure: Measure = (t, size) => { mctx ??= document.createElement("canvas").getContext("2d")!; mctx.font = FONT(size); return mctx.measureText(t).width; };
const layouts = new WeakMap<TextItem, { lines: string[]; h: number }>(); // items are immutable, so layout is cached per object
export function layoutText(t: TextItem, measure: Measure = realMeasure) {
  if (measure === realMeasure) { const c = layouts.get(t); if (c) return c; }
  const lines = wrapText(t.text, t.w, t.size, measure);
  const l = { lines, h: Math.max(1, lines.length) * t.size * LINE };
  if (measure === realMeasure) layouts.set(t, l);
  return l;
}

export function itemBounds(i: Item, measure?: Measure): Rect {
  const h = i.k === "text" ? layoutText(i, measure).h : i.h;
  return { minX: i.x, minY: i.y, maxX: i.x + i.w, maxY: i.y + h };
}
/** Topmost item under (x,y) (later = on top). PDF pages are locked background: only found when asked for by kind. */
export function hitItem(items: Iterable<Item>, x: number, y: number, kind?: Item["k"], measure?: Measure): Item | null {
  let hit: Item | null = null;
  for (const i of items) {
    if (kind ? i.k !== kind : i.k === "pdf") continue;
    const b = itemBounds(i, measure);
    if (x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) hit = i;
  }
  return hit;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
/** p' = anchor + k * (p - anchor) + (dx, dy); text size and image height scale with k. Same id (replace semantics). */
export function transformItem(i: Item, ax: number, ay: number, k: number, dx: number, dy: number): Item {
  const x = r2(ax + (i.x - ax) * k + dx), y = r2(ay + (i.y - ay) * k + dy);
  return i.k === "text" ? { ...i, x, y, w: r2(i.w * k), size: Math.max(4, r2(i.size * k)) } : { ...i, x, y, w: r2(i.w * k), h: r2(i.h * k) };
}

export interface ItemLayer { items: Iterable<Item>; hidden: Set<Item> | null; image(src: string): ImageBitmap | null; pdf(item: PdfPageItem, pxWidth: number): ImageBitmap | null }

export function paintItem(ctx: CanvasRenderingContext2D, i: Item, layer: Pick<ItemLayer, "image" | "pdf">) {
  if (i.k === "text") {
    const { lines } = layoutText(i), lh = i.size * LINE;
    ctx.fillStyle = i.color; ctx.font = FONT(i.size); ctx.textBaseline = "top";
    lines.forEach((ln, n) => ln && ctx.fillText(ln, i.x, i.y + n * lh + (lh - i.size) / 2));
  } else if (i.k === "pdf") {
    const a = ctx.getTransform().a; // device pixels per world unit: pick a render resolution that matches the zoom
    const bmp = layer.pdf(i, i.w * a);
    ctx.fillStyle = "#fff"; ctx.fillRect(i.x, i.y, i.w, i.h);
    if (bmp) ctx.drawImage(bmp, i.x, i.y, i.w, i.h);
    ctx.strokeStyle = "rgba(60,70,80,.3)"; ctx.lineWidth = 1 / a; ctx.strokeRect(i.x, i.y, i.w, i.h);
  } else {
    const bmp = layer.image((i as ImageItem).src);
    if (bmp) ctx.drawImage(bmp, i.x, i.y, i.w, i.h);
    else { ctx.fillStyle = "rgba(120,135,150,.15)"; ctx.fillRect(i.x, i.y, i.w, i.h); } // loading / missing
  }
}
export function paintItems(ctx: CanvasRenderingContext2D, layer: ItemLayer, view: Rect) {
  const list = [...layer.items]; // materialise: the layer may hand us a one-shot iterator and we loop twice
  for (const pass of [0, 1]) { // pass 0: PDF pages (background), pass 1: images and text
    for (const i of list) {
      if ((i.k === "pdf") !== (pass === 0) || layer.hidden?.has(i) || !intersects(itemBounds(i), view)) continue;
      paintItem(ctx, i, layer);
    }
  }
}
