import type { Stroke } from "../vault/types";
import { intersects, strokeBounds, type Rect } from "./bounds";

const CELL = 256;   // world units per grid cell
const BIG = 64;     // strokes covering more cells than this go in a side list
const key = (cx: number, cy: number) => Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663); // collisions only add false candidates; query re-checks bounds

/** Uniform-grid spatial hash over stroke bounding boxes. Unlimited extent in every direction. */
export class StrokeIndex {
  private cells = new Map<number, Stroke[]>();
  private big: Stroke[] = [];
  private order = new Map<Stroke, number>(); // insertion order = paint order (z-order)
  private all: Rect | null = null;
  get size() { return this.order.size; }

  add(s: Stroke) {
    this.order.set(s, this.order.size);
    const b = strokeBounds(s);
    this.all = this.all
      ? { minX: Math.min(this.all.minX, b.minX), minY: Math.min(this.all.minY, b.minY), maxX: Math.max(this.all.maxX, b.maxX), maxY: Math.max(this.all.maxY, b.maxY) }
      : { ...b };
    const x0 = Math.floor(b.minX / CELL), x1 = Math.floor(b.maxX / CELL), y0 = Math.floor(b.minY / CELL), y1 = Math.floor(b.maxY / CELL);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > BIG) { this.big.push(s); return; }
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = key(x, y);
      const c = this.cells.get(k);
      if (c) c.push(s); else this.cells.set(k, [s]);
    }
  }

  /** Strokes whose bounds intersect `r`, in paint order. */
  query(r: Rect): Stroke[] {
    const hit = new Set<Stroke>();
    const x0 = Math.floor(r.minX / CELL), x1 = Math.floor(r.maxX / CELL), y0 = Math.floor(r.minY / CELL), y1 = Math.floor(r.maxY / CELL);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > this.cells.size) {
      for (const s of this.order.keys()) hit.add(s); // zoomed far out: cheaper to scan everything
    } else {
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) this.cells.get(key(x, y))?.forEach((s) => hit.add(s));
      for (const s of this.big) hit.add(s);
    }
    const out: Stroke[] = [];
    for (const s of hit) if (intersects(strokeBounds(s), r)) out.push(s);
    return out.sort((a, b) => this.order.get(a)! - this.order.get(b)!);
  }

  /** Bounds of all ink, or null if empty. */
  bounds(): Rect | null { return this.all; }
}
