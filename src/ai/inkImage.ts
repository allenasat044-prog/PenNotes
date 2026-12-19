import { strokeBounds } from "../ink/bounds";
import { paintStroke } from "../ink/render";
import type { Stroke } from "../vault/types";

export interface Band { minY: number; maxY: number }
/** Cut handwriting into horizontal bands no taller than `maxH`, cutting in the gaps between lines where possible (so a line is never split). */
export function planBands(iv: Band[], maxH: number): Band[] {
  if (!iv.length) return [];
  const s = iv.slice().sort((a, b) => a.minY - b.minY);
  const rows: Band[] = []; let cur = { ...s[0] };
  for (const r of s.slice(1)) { if (r.minY <= cur.maxY) cur.maxY = Math.max(cur.maxY, r.maxY); else { rows.push(cur); cur = { ...r }; } }
  rows.push(cur);
  const bands: Band[] = []; let b: Band | null = null;
  const flush = () => { if (b) { bands.push(b); b = null; } };
  for (const r of rows) {
    if (r.maxY - r.minY > maxH) { // lines that touch each other make one tall block: cut it into equal parts
      flush();
      const n = Math.ceil((r.maxY - r.minY) / maxH), h = (r.maxY - r.minY) / n;
      for (let i = 0; i < n; i++) bands.push({ minY: r.minY + i * h, maxY: r.minY + (i + 1) * h });
    } else if (b && r.maxY - (b as Band).minY <= maxH) (b as Band).maxY = r.maxY;
    else { flush(); b = { ...r }; }
  }
  flush();
  return bands;
}
const lum = (hex: string) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim()); if (!m) return 0; const n = parseInt(m[1], 16); return (0.2126 * (n >> 16 & 255) + 0.7152 * (n >> 8 & 255) + 0.0722 * (n & 255)) / 255; };
/** Light ink (made for a dark page) is drawn on black, dark ink on white, so the AI always sees clear writing. */
export const pickBackground = (strokes: Stroke[]): "#ffffff" | "#111111" => {
  const ink = strokes.filter((s) => s.tool === "pen");
  if (!ink.length) return "#ffffff";
  return ink.reduce((a, s) => a + lum(s.color), 0) / ink.length > 0.6 ? "#111111" : "#ffffff";
};

export interface InkImage { mime: "image/png"; b64: string; w: number; h: number }
export const MAX_BANDS = 10;
/** Pictures of the given handwriting for a vision model, one per band, top to bottom. */
export function renderInk(strokes: Stroke[], o: { maxSide?: number; pad?: number } = {}): InkImage[] {
  const ink = strokes.filter((s) => s.tool === "pen" && s.points.length);
  if (!ink.length) return [];
  const pad = o.pad ?? 24, side = o.maxSide ?? 1400;
  const bs = ink.map(strokeBounds);
  const minX = Math.min(...bs.map((b) => b.minX)) - pad, maxX = Math.max(...bs.map((b) => b.maxX)) + pad;
  const W = Math.max(60, maxX - minX), scale = Math.min(3, side / W);
  const bands = planBands(bs.map((b) => ({ minY: b.minY, maxY: b.maxY })), side / scale - 2 * pad);
  if (bands.length > MAX_BANDS) throw new Error(`That is a lot of writing (${bands.length} parts). Select a smaller area, or work on one page at a time.`);
  const bg = pickBackground(ink), out: InkImage[] = [];
  for (const band of bands) {
    const mine = ink.filter((s, i) => { const cy = (bs[i].minY + bs[i].maxY) / 2; return cy >= band.minY - 0.001 && cy <= band.maxY + 0.001; });
    if (!mine.length) continue;
    const w = Math.ceil(W * scale), h = Math.ceil((band.maxY - band.minY + 2 * pad) * scale);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d");
    if (!ctx) throw new Error("Couldn't prepare the picture of your writing.");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.setTransform(scale, 0, 0, scale, -minX * scale, -(band.minY - pad) * scale);
    for (const s of mine) paintStroke(ctx, s, true);
    out.push({ mime: "image/png", b64: cv.toDataURL("image/png").split(",")[1], w, h });
  }
  return out;
}
