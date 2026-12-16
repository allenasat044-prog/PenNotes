/** Pure helpers for brush tips (a tip = one byte per pixel, 255 = fully painted). */
export interface BrushMeta { id: string; name: string; w: number; h: number }
export const ID_RE = /^brush-[a-f0-9]{12}$/;
export const MAX_CUSTOM = 800, MAX_SIDE = 1024;
export const newId = () => "brush-" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);

/** Box around every pixel that is painted more than `thr`; null when the tip is empty. */
export function maskBounds(mask: Uint8Array, w: number, h: number, thr = 6): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > thr) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}
export function cropMask(mask: Uint8Array, w: number, b: { x0: number; y0: number; x1: number; y1: number }): { mask: Uint8Array; w: number; h: number } {
  const cw = b.x1 - b.x0, ch = b.y1 - b.y0, out = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) out.set(mask.subarray((b.y0 + y) * w + b.x0, (b.y0 + y) * w + b.x0 + cw), y * cw);
  return { mask: out, w: cw, h: ch };
}
/** Shrink a tip to tw x th pixels, averaging the covered pixels (so a 5000 px tip never has to be drawn on a canvas at full size). */
export function downscaleMask(mask: Uint8Array, w: number, h: number, tw: number, th: number): Uint8Array {
  if (tw >= w && th >= h) return mask;
  const out = new Uint8Array(tw * th), sx = w / tw, sy = h / th;
  for (let y = 0; y < th; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.min(h, Math.ceil((y + 1) * sy)));
    for (let x = 0; x < tw; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.min(w, Math.ceil((x + 1) * sx)));
      let sum = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) sum += mask[yy * w + xx];
      out[y * tw + x] = Math.round(sum / ((y1 - y0) * (x1 - x0)));
    }
  }
  return out;
}
/** A picture as a brush tip: pictures with transparency use their transparency, others use darkness (black ink on white paper becomes the brush). */
export function imageToMask(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const n = w * h, mask = new Uint8Array(n); let transparent = false;
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3] < 250) { transparent = true; break; }
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3];
    mask[i] = transparent ? a : Math.round(((255 - (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2])) * a) / 255);
  }
  return mask;
}
export const fitSize = (w: number, h: number, max = MAX_SIDE): { w: number; h: number } => { const k = Math.min(1, max / Math.max(w, h)); return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }; };
/** Stamp size on the page for a tip of aspect w/h dragged from (x0,y0) to (x1,y1): grows from the start point in the drag direction. */
export function stampRect(aspect: number, x0: number, y0: number, x1: number, y1: number, tapSize = 160): { x: number; y: number; w: number; h: number } {
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  if (dx < 8 && dy < 8) { const w = aspect >= 1 ? tapSize : tapSize * aspect, h = aspect >= 1 ? tapSize / aspect : tapSize; return { x: x0 - w / 2, y: y0 - h / 2, w, h }; } // a tap: centred, default size
  let w: number, h: number;
  if (aspect >= 1) { w = Math.max(dx, dy * aspect, 12); h = w / aspect; } else { h = Math.max(dy, dx / aspect, 12); w = h * aspect; }
  let x = x1 < x0 ? x0 - w : x0, y = y1 < y0 ? y0 - h : y0;
  if (aspect >= 3) y = (y0 + y1) / 2 - h / 2; // wide stamps (underlines) sit on the line you drag
  else if (aspect <= 1 / 3) x = (x0 + x1) / 2 - w / 2;
  return { x, y, w, h };
}
export function normalizeBrushMeta(raw: unknown): BrushMeta[] {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  const out: BrushMeta[] = [], seen = new Set<string>();
  for (const it of items) {
    const m = it as Record<string, unknown> | null;
    if (!m || typeof m.id !== "string" || !ID_RE.test(m.id) || seen.has(m.id) || typeof m.w !== "number" || typeof m.h !== "number" || !(m.w >= 1 && m.w <= 4096 && m.h >= 1 && m.h <= 4096)) continue;
    seen.add(m.id); out.push({ id: m.id, w: Math.round(m.w), h: Math.round(m.h), name: typeof m.name === "string" && m.name.trim() ? m.name.trim().slice(0, 60) : "My brush" });
    if (out.length >= MAX_CUSTOM) break;
  }
  return out;
}
