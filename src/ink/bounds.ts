import type { Stroke } from "../vault/types";
export interface Rect { minX: number; minY: number; maxX: number; maxY: number }
const cache = new WeakMap<Stroke, Rect>(); // strokes are immutable once committed
/** Pre-seed a stroke's bounds (used by lazily-decoded strokes so indexing never decodes points). */
export const setBounds = (s: Stroke, b: Rect) => { cache.set(s, b); };
/** World-space bounding box, padded by stroke width (pressure can widen the line up to ~0.8 * width). */
export function strokeBounds(s: Stroke): Rect {
  let b = cache.get(s);
  if (b) return b;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of s.points) {
    if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
  }
  const pad = s.width;
  b = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  cache.set(s, b);
  return b;
}
export const intersects = (a: Rect, b: Rect) => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
