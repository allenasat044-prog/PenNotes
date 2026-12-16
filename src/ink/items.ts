import type { ImageItem, Item, PdfPageItem, TextItem } from "../vault/types";
import { paintShape } from "./sketch";
import { fontEpoch, familyFor, loadFont } from "../fonts/registry";
import { intersects, type Rect } from "./bounds";

export const LINE = 1.3;
export const FONT = (size: number, font?: string) => `${size}px ${familyFor(font)}`;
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
const layouts = new WeakMap<TextItem, { lines: string[]; h: number; epoch: number }>(); // items are immutable, so layout is cached per object (until a font finishes loading)
export function layoutText(t: TextItem, measure?: Measure) {
  if (!measure) { const c = layouts.get(t); if (c && c.epoch === fontEpoch()) return c; }
  if (t.font) loadFont(t.font); // not loaded yet: start loading, the page repaints and re-measures when it is ready
  const m: Measure = measure ?? ((txt, size) => { mctx ??= document.createElement("canvas").getContext("2d")!; mctx.font = FONT(size, t.font); return mctx.measureText(txt).width; });
  const lines = wrapText(t.text, t.w, t.size, m);
  const l = { lines, h: Math.max(1, lines.length) * t.size * LINE, epoch: fontEpoch() };
  if (!measure) layouts.set(t, l);
  return l;
}

/** The box a rasterized copy of the item needs: sketch shapes wobble a little outside their box. */
export function rasterBounds(i: Item, measure?: Measure) {
  const b = itemBounds(i, measure);
  if (i.k !== "shape") return b;
  const p = 10 + i.sw * 1.5;
  return { minX: b.minX - p, minY: b.minY - p, maxX: b.maxX + p, maxY: b.maxY + p };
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
    const b = itemBounds(i, measure), pad = i.k === "shape" ? 8 : 0; // thin lines are easy to miss: a little margin
    b.minX -= pad; b.minY -= pad; b.maxX += pad; b.maxY += pad;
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

export interface ItemLayer { items: Iterable<Item>; hidden: Set<Item> | null; image(src: string): ImageBitmap | null; pdf(item: PdfPageItem, pxWidth: number): ImageBitmap | null; /** A brush picture tinted with a colour (null while it is still loading). */ stamp?(brush: string, color: string): CanvasImageSource | null }

export function paintItem(ctx: CanvasRenderingContext2D, i: Item, layer: Pick<ItemLayer, "image" | "pdf" | "stamp">) {
  if (i.k === "text") {
    const { lines } = layoutText(i), lh = i.size * LINE;
    ctx.fillStyle = i.color; ctx.font = FONT(i.size, i.font); ctx.textBaseline = "top";
    lines.forEach((ln, n) => ln && ctx.fillText(ln, i.x, i.y + n * lh + (lh - i.size) / 2));
  } else if (i.k === "pdf") {
    const a = ctx.getTransform().a; // device pixels per world unit: pick a render resolution that matches the zoom
    const bmp = layer.pdf(i, i.w * a);
    ctx.fillStyle = "#fff"; ctx.fillRect(i.x, i.y, i.w, i.h);
    if (bmp) ctx.drawImage(bmp, i.x, i.y, i.w, i.h);
    ctx.strokeStyle = "rgba(60,70,80,.3)"; ctx.lineWidth = 1 / a; ctx.strokeRect(i.x, i.y, i.w, i.h);
  } else if (i.k === "stamp") {
    const tip = layer.stamp?.(i.brush, i.color);
    if (tip) ctx.drawImage(tip, i.x, i.y, i.w, i.h);
    else { ctx.fillStyle = "rgba(120,135,150,.15)"; ctx.fillRect(i.x, i.y, i.w, i.h); } // loading
  } else if (i.k === "shape") {
    paintShape(ctx, i);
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
