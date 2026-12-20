import type { Item, PageSetup, Stroke, StrokePoint } from "../vault/types";
import type { Rect } from "./bounds";
import { densify, pointInPoly } from "./edit";

export type Poly = { x: number; y: number }[];
export const polyBounds = (poly: Poly): Rect => {
  const r = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of poly) { r.minX = Math.min(r.minX, p.x); r.maxX = Math.max(r.maxX, p.x); r.minY = Math.min(r.minY, p.y); r.maxY = Math.max(r.maxY, p.y); }
  return r;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface Split { inside: Stroke[]; outside: Stroke[] }
/** Cut a stroke exactly along the lasso: the parts inside the loop and the parts outside it become separate strokes
 *  (a stroke that enters the loop twice gives two inside pieces). `null` = the stroke does not touch the loop at all.
 *  If it is completely inside, `inside` holds the original stroke itself and `outside` is empty (nothing to cut).
 *  New pieces share the same colour/width/time stamps; the cut position is accurate to about 0.1 world units. */
export function splitByLasso(s: Stroke, poly: Poly, box: Rect = polyBounds(poly)): Split | null {
  if (s.points.length === 0) return null;
  const inBox = (x: number, y: number) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
  const inside = (x: number, y: number) => inBox(x, y) && pointInPoly(x, y, poly);
  const pts = s.points.length > 1 ? densify(s.points, 3) : s.points;
  const flag = pts.map((p) => inside(p[0], p[1]));
  if (flag.every((f) => !f)) return null;
  if (flag.every(Boolean)) return { inside: [s], outside: [] };

  // where a segment goes from one side to the other, find the crossing point by bisection and add it to both sides
  const out: { p: StrokePoint; in: boolean }[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (i && flag[i] !== flag[i - 1]) {
      let a = pts[i - 1], b = pts[i], fa = flag[i - 1];
      let lo = 0, hi = 1;
      for (let k = 0; k < 10; k++) { const m = (lo + hi) / 2; if (inside(a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m) === fa) lo = m; else hi = m; }
      const t = (lo + hi) / 2;
      const c: StrokePoint = [r2(a[0] + (b[0] - a[0]) * t), r2(a[1] + (b[1] - a[1]) * t), a[2] + (b[2] - a[2]) * t, Math.round(a[3] + (b[3] - a[3]) * t)];
      out.push({ p: c, in: fa }, { p: c, in: flag[i] }); // the crossing belongs to the run before it and to the run after it
    }
    out.push({ p: pts[i], in: flag[i] });
  }
  const res: Split = { inside: [], outside: [] };
  let run: StrokePoint[] = [], cur = out[0].in;
  const flush = () => { if (run.length >= 2) (cur ? res.inside : res.outside).push({ ...s, id: crypto.randomUUID(), points: run }); run = []; };
  for (const o of out) { if (o.in !== cur) { flush(); cur = o.in; } run.push(o.p); }
  flush();
  return res;
}

/** An item (text box, picture) is picked when at least half of its box lies inside the loop. */
export function itemMostlyInside(b: Rect, poly: Poly, box: Rect = polyBounds(poly)): boolean {
  if (b.maxX < box.minX || b.minX > box.maxX || b.maxY < box.minY || b.minY > box.maxY) return false;
  const N = 8; let n = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = b.minX + ((i + 0.5) / N) * (b.maxX - b.minX), y = b.minY + ((j + 0.5) / N) * (b.maxY - b.minY);
    if (x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY && pointInPoly(x, y, poly)) n++;
  }
  return n >= (N * N) / 2;
}

/** One undo step. `setupFrom` / `setupTo` are set when the step also changes the pages of the note (a page was added, deleted, moved...). */
export interface Op { removed: Stroke[]; added: Stroke[]; removedItems?: Item[]; addedItems?: Item[]; setupFrom?: PageSetup | null; setupTo?: PageSetup | null }
/** One history step that does `first` and then `second` (undo restores the state before `first`). */
export function composeOps(first: Op, second: Op): Op {
  const firstAdded = new Set(first.added), secondRemoved = new Set(second.removed);
  return {
    removed: [...first.removed, ...second.removed.filter((s) => !firstAdded.has(s))],
    added: [...first.added.filter((s) => !secondRemoved.has(s)), ...second.added],
    removedItems: second.removedItems, addedItems: second.addedItems,
  };
}
