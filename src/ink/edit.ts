import type { Stroke, StrokePoint } from "../vault/types";
const r2 = (n: number) => Math.round(n * 100) / 100;

export function distPtSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Insert interpolated points so no gap is longer than maxGap. */
export function densify(p: StrokePoint[], maxGap: number): StrokePoint[] {
  const out: StrokePoint[] = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / maxGap);
    for (let k = 1; k < n; k++) {
      const t = k / n;
      out.push([r2(a[0] + (b[0] - a[0]) * t), r2(a[1] + (b[1] - a[1]) * t), a[2] + (b[2] - a[2]) * t, Math.round(a[3] + (b[3] - a[3]) * t)]);
    }
    out.push(b);
  }
  return out;
}

/** Erase everything within radius r of the segment A->B. Returns null if the stroke is untouched,
 *  otherwise the surviving pieces (possibly none). New objects: committed strokes are immutable. */
export function eraseSplit(s: Stroke, ax: number, ay: number, bx: number, by: number, r: number): Stroke[] | null {
  const pts = densify(s.points, Math.max(r * 0.5, 1));
  const reach = r + s.width * 0.4;
  const keep = pts.map((p) => distPtSeg(p[0], p[1], ax, ay, bx, by) > reach);
  if (keep.every(Boolean)) return null;
  const out: Stroke[] = [];
  let run: StrokePoint[] = [];
  const flush = () => { if (run.length >= 2) out.push({ ...s, id: crypto.randomUUID(), points: run }); run = []; };
  pts.forEach((p, i) => (keep[i] ? run.push(p) : flush()));
  flush();
  return out;
}

/** Is (x,y) within r of the stroke's centre line (plus half its width)? */
export function strokeHit(s: Stroke, x: number, y: number, r: number): boolean {
  const p = s.points, reach = r + s.width * 0.5;
  if (p.length === 1) return Math.hypot(p[0][0] - x, p[0][1] - y) <= reach;
  for (let i = 1; i < p.length; i++) if (distPtSeg(x, y, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]) <= reach) return true;
  return false;
}

export function pointInPoly(x: number, y: number, poly: { x: number; y: number }[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** p' = anchor + k * (p - anchor) + (dx, dy); width scales with k. */
export function transformStroke(s: Stroke, ax: number, ay: number, k: number, dx: number, dy: number): Stroke {
  return {
    ...s, id: crypto.randomUUID(), width: Math.max(0.5, r2(s.width * k)),
    points: s.points.map((p) => [r2(ax + (p[0] - ax) * k + dx), r2(ay + (p[1] - ay) * k + dy), p[2], p[3]] as StrokePoint),
  };
}
