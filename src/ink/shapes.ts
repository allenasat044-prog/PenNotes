import type { StrokePoint } from "../vault/types";
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Hold-to-snap. Returns clean replacement points for a line or ellipse/circle, or null (keep as drawn).
 *  `zoom` converts world units to screen pixels for size thresholds. */
export function recognize(pts: StrokePoint[], zoom: number): StrokePoint[] | null {
  if (pts.length < 8) return null;
  const f = pts[0], l = pts[pts.length - 1];
  let len = 0, avgP = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    avgP += p[2];
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
    if (i) len += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
  }
  avgP = Math.round((avgP / pts.length) * 1000) / 1000;
  const t0 = f[3], t1 = l[3];
  const mk = (x: number, y: number, k: number, n: number): StrokePoint => [r2(x), r2(y), avgP, Math.round(t0 + ((t1 - t0) * k) / n)];
  const chord = Math.hypot(l[0] - f[0], l[1] - f[1]);

  // straight line
  if (chord * zoom > 24 && len / chord < 1.3) {
    let dev = 0;
    for (const p of pts) dev = Math.max(dev, Math.abs((l[0] - f[0]) * (f[1] - p[1]) - (f[0] - p[0]) * (l[1] - f[1])) / chord);
    if (dev / chord < 0.06) {
      let ex = l[0], ey = l[1];
      const ang = Math.atan2(ey - f[1], ex - f[0]), near = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
      if (Math.abs(ang - near) < 0.07) { ex = f[0] + Math.cos(near) * chord; ey = f[1] + Math.sin(near) * chord; } // snap to 0/45/90 deg
      return Array.from({ length: 17 }, (_, k) => mk(f[0] + ((ex - f[0]) * k) / 16, f[1] + ((ey - f[1]) * k) / 16, k, 16));
    }
  }

  // closed loop -> ellipse / circle
  const w = maxX - minX, h = maxY - minY;
  if (w * zoom > 30 && h * zoom > 30 && chord < 0.35 * Math.max(w, h)) {
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    let a = w / 2, b = h / 2, err = 0;
    for (const p of pts) err += Math.abs(Math.sqrt(((p[0] - cx) / a) ** 2 + ((p[1] - cy) / b) ** 2) - 1);
    err /= pts.length;
    const perim = 2 * Math.PI * Math.sqrt((a * a + b * b) / 2);
    if (err < 0.14 && len > 0.8 * perim) {
      if (Math.abs(a - b) / Math.max(a, b) < 0.18) a = b = (a + b) / 2; // circle
      return Array.from({ length: 65 }, (_, k) => mk(cx + a * Math.cos((k / 64) * 2 * Math.PI), cy + b * Math.sin((k / 64) * 2 * Math.PI), k, 64));
    }
  }
  return null;
}
