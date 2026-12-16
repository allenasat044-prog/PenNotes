import type { Item, PdfPageItem } from "../vault/types";
import { intersects, type Rect } from "../ink/bounds";
import { itemBounds, type ItemLayer } from "../ink/items";
import { paintBase, type PagesDraw } from "../ink/render";
import { ensureTips, tipCanvas } from "../brushes/registry";
import { ensureFonts } from "../fonts/registry";
import type { StrokeIndex } from "../ink/spatial";

export const MAX_SIDE = 8192, MAX_PIXELS = 40_000_000;

/** Everything on the canvas (ink, text, images, PDF pages) with a margin, or null if the note is empty. */
export function contentBounds(index: StrokeIndex, items: Item[], pad = 40): Rect | null {
  let r: Rect | null = index.bounds() ? { ...index.bounds()! } : null;
  for (const i of items) {
    const b = itemBounds(i);
    r = r ? { minX: Math.min(r.minX, b.minX), minY: Math.min(r.minY, b.minY), maxX: Math.max(r.maxX, b.maxX), maxY: Math.max(r.maxY, b.maxY) } : { ...b };
  }
  return r && { minX: r.minX - pad, minY: r.minY - pad, maxX: r.maxX + pad, maxY: r.maxY + pad };
}
/** Pixels per world unit: `want` (2 = crisp on retina) unless that would exceed the size limits. */
export function pngScale(rect: Rect, want = 2): number {
  const w = Math.max(1, rect.maxX - rect.minX), h = Math.max(1, rect.maxY - rect.minY);
  return Math.min(want, MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h)));
}

export interface PngInput {
  pages?: PagesDraw | null; index: StrokeIndex; items: Item[]; rect: Rect; scale: number;
  image(src: string): Promise<ImageBitmap | null>;
  pdfPage(item: PdfPageItem, px: number): Promise<ImageBitmap | null>;
}
/** Draw the rectangle on a white background with the same renderer the screen uses (no dot grid, full-quality ink at any scale). */
export async function renderPng(o: PngInput): Promise<Uint8Array> {
  const w = Math.max(1, Math.round((o.rect.maxX - o.rect.minX) * o.scale)), h = Math.max(1, Math.round((o.rect.maxY - o.rect.minY) * o.scale));
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const ctx = cv.getContext("2d")!;
  const imgs = new Map<string, ImageBitmap | null>(), pages = new Map<string, ImageBitmap>();
  try {
    for (const i of o.items) { // everything must be decoded BEFORE the synchronous paint
      if (!intersects(itemBounds(i), o.rect)) continue;
      if (i.k === "image" && !imgs.has(i.src)) imgs.set(i.src, await o.image(i.src));
      else if (i.k === "pdf") { const b = await o.pdfPage(i, i.w * o.scale); if (b) pages.set(i.id, b); }
    }
    const all = [...o.items];
    await ensureTips(all.flatMap((i) => (i.k === "stamp" ? [i.brush] : []))); await ensureFonts(all.flatMap((i) => (i.k === "text" ? [i.font] : [])));
    const layer: ItemLayer = { items: all, hidden: null, image: (s) => imgs.get(s) ?? null, pdf: (i) => pages.get(i.id) ?? null, stamp: (b, c) => tipCanvas(b, c) };
    paintBase(ctx, o.index, { x: o.rect.minX, y: o.rect.minY, zoom: o.scale }, 1, null, layer, null, { grid: false, lod: false, pages: o.pages });
    ctx.globalCompositeOperation = "destination-over"; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); // paper colour BEHIND the drawing (paintBase starts by clearing the canvas)
    const blob = await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("The image was too large to create."))), "image/png"));
    return new Uint8Array(await blob.arrayBuffer());
  } finally { for (const b of pages.values()) b.close(); }
}
