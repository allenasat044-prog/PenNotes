import type { Stroke, StrokePoint, StrokeRec } from "./types";
import { setBounds, strokeBounds } from "../ink/bounds";

export const codecStats = { decoded: 0 }; // how many strokes have had their points decoded (lazy-load proof)

// --- zig-zag varint deltas (arithmetic, so no 32-bit overflow) ---
const putVar = (out: number[], v: number) => {
  let z = v >= 0 ? v * 2 : -v * 2 - 1;
  while (z >= 128) { out.push((z % 128) | 128); z = Math.floor(z / 128); }
  out.push(z);
};
function toB64(bytes: number[]): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.slice(i, i + 8192));
  return btoa(s);
}
function fromB64(b64: string): Uint8Array {
  const s = atob(b64), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

export function encodePoints(pts: StrokePoint[]): { n: number; p: string } {
  const out: number[] = [];
  let px = 0, py = 0, pp = 0, pt = 0;
  for (const q of pts) {
    const x = Math.round(q[0] * 100), y = Math.round(q[1] * 100), p = Math.round(q[2] * 1000), t = Math.round(q[3]);
    putVar(out, x - px); putVar(out, y - py); putVar(out, p - pp); putVar(out, t - pt);
    px = x; py = y; pp = p; pt = t;
  }
  return { n: pts.length, p: toB64(out) };
}
export function decodePoints(b64: string, n: number): StrokePoint[] {
  codecStats.decoded++;
  const b = fromB64(b64), pts: StrokePoint[] = [];
  let i = 0, x = 0, y = 0, p = 0, t = 0;
  const rd = () => { let r = 0, m = 1, c: number; do { c = b[i++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r % 2 ? -(r + 1) / 2 : r / 2; };
  for (let k = 0; k < n; k++) { x += rd(); y += rd(); p += rd(); t += rd(); pts.push([x / 100, y / 100, p / 1000, t]); }
  return pts;
}

const encCache = new WeakMap<Stroke, StrokeRec>(); // strokes are immutable: encode once, reuse for every snapshot/journal line
const r2 = (n: number) => Math.round(n * 100) / 100;

export function encodeStroke(s: Stroke): StrokeRec {
  let rec = encCache.get(s);
  if (!rec) {
    const b = strokeBounds(s), { n, p } = encodePoints(s.points);
    rec = { id: s.id, t: s.tool === "highlighter" ? "h" : "p", c: s.color, w: s.width, t0: s.t0, ...(s.simulatePressure ? { s: 1 as const } : {}), ...(s.style ? { k: s.style } : {}), n, b: [r2(b.minX), r2(b.minY), r2(b.maxX), r2(b.maxY)], p };
    encCache.set(s, rec);
  }
  return rec;
}

/** Stroke whose `points` are decoded on first access. Bounds come from the record, so indexing never decodes. */
export function lazyStroke(rec: StrokeRec): Stroke {
  const s = { id: rec.id, tool: rec.t === "h" ? "highlighter" : "pen", color: rec.c, width: rec.w, t0: rec.t0 } as Stroke;
  if (rec.s) s.simulatePressure = true;
  if (rec.k) s.style = rec.k;
  let pts: StrokePoint[] | undefined;
  Object.defineProperty(s, "points", {
    enumerable: true, configurable: true,
    get: () => (pts ??= decodePoints(rec.p, rec.n)),
    set: (v: StrokePoint[]) => { pts = v; encCache.delete(s); },
  });
  encCache.set(s, rec);
  setBounds(s, { minX: rec.b[0], minY: rec.b[1], maxX: rec.b[2], maxY: rec.b[3] });
  return s;
}
