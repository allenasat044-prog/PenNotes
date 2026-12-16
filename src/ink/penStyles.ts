import { getStroke, type StrokeOptions } from "perfect-freehand";
import type { Stroke, StrokePoint } from "../vault/types";

/** A closed outline: a list of [x, y] corners. */
export type Poly = number[][];

/**
 * The pen styles. Every style reacts to pen pressure (a mouse or finger gets speed-based pressure instead):
 * press harder = thicker line, lift off = thinner, and the ends of a stroke taper like a real brush.
 * `scale` turns the size you pick (the 3 width buttons) into the real stroke width, which is what gets saved.
 */
export interface PenStyle {
  id: string; label: string; hint: string;
  kind: "freehand" | "nib";
  scale: number;                               // stroke width = chosen size * scale
  thinning: number;                            // 0 = ignores pressure, ~1 = pressure decides almost everything
  smoothing: number; streamline: number;       // 0..1
  taperStart: number; taperEnd: number;        // taper length in stroke widths (0 = round cap)
  alpha: number;                               // ink opacity
  grain?: boolean;                             // pencil texture
  angle?: number;                              // nib angle in degrees (calligraphy)
}

/** id "" is the original pen: strokes saved before pen styles existed use it, drawn exactly as before. */
export const PEN_STYLES: PenStyle[] = [
  { id: "", label: "Fine pen", hint: "Everyday pen", kind: "freehand", scale: 1, thinning: 0.6, smoothing: 0.5, streamline: 0.5, taperStart: 0, taperEnd: 0, alpha: 1 },
  { id: "fountain", label: "Fountain pen", hint: "Smooth ink, thins when you lift", kind: "freehand", scale: 1.5, thinning: 0.75, smoothing: 0.6, streamline: 0.55, taperStart: 0.6, taperEnd: 3.5, alpha: 1 },
  { id: "brush", label: "Brush pen", hint: "Press for thick, lift for thin", kind: "freehand", scale: 3.2, thinning: 0.92, smoothing: 0.65, streamline: 0.6, taperStart: 1.4, taperEnd: 5, alpha: 1 },
  { id: "marker", label: "Marker", hint: "Bold, even line", kind: "freehand", scale: 3, thinning: 0.08, smoothing: 0.55, streamline: 0.5, taperStart: 0, taperEnd: 0, alpha: 0.92 },
  { id: "calligraphy", label: "Calligraphy", hint: "Flat nib: thick and thin by direction", kind: "nib", scale: 3.4, thinning: 0, smoothing: 0, streamline: 0, taperStart: 0, taperEnd: 0, alpha: 1, angle: 40 },
  { id: "pencil", label: "Pencil", hint: "Grainy, soft taper", kind: "freehand", scale: 2.3, thinning: 0.4, smoothing: 0.5, streamline: 0.45, taperStart: 0.3, taperEnd: 1.2, alpha: 0.95, grain: true },
];
const BY_ID = new Map(PEN_STYLES.map((p) => [p.id, p]));
export const penStyle = (id?: string): PenStyle => BY_ID.get(id ?? "") ?? PEN_STYLES[0];
/** The saved width of a stroke drawn with this style at the chosen size. */
export const styledWidth = (id: string | undefined, size: number) => Math.max(0.5, Math.round(size * penStyle(id).scale * 100) / 100);

const avg = (a: number, b: number) => (a + b) / 2;
/** Smooth outline (midpoint quadratic curves), as an SVG path. Used for the canvas and for the pen previews. */
export function outlineToSvg(p: number[][]): string {
  if (p.length < 4) return "";
  let a = p[0], b = p[1];
  const c = p[2];
  let d = `M${a[0].toFixed(2)},${a[1].toFixed(2)} Q${b[0].toFixed(2)},${b[1].toFixed(2)} ${avg(b[0], c[0]).toFixed(2)},${avg(b[1], c[1]).toFixed(2)} T`;
  for (let i = 2; i < p.length - 1; i++) {
    a = p[i]; b = p[i + 1];
    d += `${avg(a[0], b[0]).toFixed(2)},${avg(a[1], b[1]).toFixed(2)} `;
  }
  return d + "Z";
}
/** Straight-edged polygons as an SVG path. */
export function polysToSvg(polys: Poly[]): string {
  let d = "";
  for (const p of polys) { if (p.length < 3) continue; d += `M${p[0][0].toFixed(2)},${p[0][1].toFixed(2)}`; for (let i = 1; i < p.length; i++) d += `L${p[i][0].toFixed(2)},${p[i][1].toFixed(2)}`; d += "Z"; }
  return d;
}

/** Convex hull (monotone chain), counter-clockwise on screen axes. Every hull has the same winding, so overlapping pieces add up under a non-zero fill. */
function hull(pts: number[][]): Poly {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: number[][] = [], up: number[][] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  lo.pop(); up.pop();
  return lo.concat(up);
}

/** Light smoothing so a flat nib does not follow every pixel of hand shake. Ends stay where they are. */
function smooth(pts: StrokePoint[], passes: number): StrokePoint[] {
  let a = pts;
  for (let k = 0; k < passes && a.length > 2; k++) {
    const b = a.slice();
    for (let i = 1; i < a.length - 1; i++) b[i] = [(a[i - 1][0] + 2 * a[i][0] + a[i + 1][0]) / 4, (a[i - 1][1] + 2 * a[i][1] + a[i + 1][1]) / 4, (a[i - 1][2] + 2 * a[i][2] + a[i + 1][2]) / 4, a[i][3]];
    a = b;
  }
  return a;
}

/** Flat nib: the pen is a short slanted bar; the ink is everything the bar sweeps over. Press harder = a longer bar. */
function nibPolys(s: Stroke, st: PenStyle): Poly[] {
  const pts = smooth(s.points, 2);
  if (!pts.length) return [];
  const ang = ((st.angle ?? 40) * Math.PI) / 180, dx = Math.cos(ang), dy = -Math.sin(ang), nx = -dy, ny = dx;
  const corners = (p: StrokePoint) => {
    const half = (s.width * (0.45 + 0.9 * Math.min(1, Math.max(0, p[2])))) / 2, th = s.width * 0.07;
    return [[p[0] + dx * half + nx * th, p[1] + dy * half + ny * th], [p[0] + dx * half - nx * th, p[1] + dy * half - ny * th], [p[0] - dx * half - nx * th, p[1] - dy * half - ny * th], [p[0] - dx * half + nx * th, p[1] - dy * half + ny * th]];
  };
  if (pts.length === 1) return [hull(corners(pts[0]))];
  const out: Poly[] = [];
  let prev = corners(pts[0]);
  for (let i = 1; i < pts.length; i++) {
    const cur = corners(pts[i]);
    out.push(hull(prev.concat(cur)));
    prev = cur;
  }
  return out;
}

export interface StrokeShape { polys: Poly[]; smooth: boolean }
/** The filled shape(s) of a stroke. `smooth` = curved outline (canvas quadratic chain); otherwise straight-edged polygons. */
export function strokeShape(s: Stroke, final: boolean): StrokeShape {
  const hl = s.tool === "highlighter";                 // highlighter: constant width, no pressure, no style
  const st = hl ? PEN_STYLES[0] : penStyle(s.style);
  if (st.kind === "nib") return { polys: nibPolys(s, st), smooth: false };
  const o: StrokeOptions = { size: s.width, thinning: hl ? 0 : st.thinning, smoothing: st.smoothing, streamline: st.streamline, simulatePressure: hl ? false : !!s.simulatePressure, last: final };
  if (st.taperStart || st.taperEnd) { o.start = { taper: st.taperStart * s.width }; o.end = { taper: st.taperEnd * s.width }; }
  return { polys: [getStroke(s.points, o)], smooth: true };
}
export const shapeToSvg = (sh: StrokeShape) => (sh.smooth ? sh.polys.map(outlineToSvg).join("") : polysToSvg(sh.polys));

/** A small sample line for the pen picker: pressure rises and falls, so each pen shows how it reacts. SVG path in a 72 x 24 box. */
const previews = new Map<string, string>();
export function stylePreview(id: string): string {
  let d = previews.get(id);
  if (d !== undefined) return d;
  const pts: StrokePoint[] = [];
  for (let i = 0; i <= 28; i++) { const t = i / 28; pts.push([6 + t * 60, 12 + Math.sin(t * Math.PI * 2) * 5.5, 0.12 + 0.88 * Math.sin(t * Math.PI), i * 16]); }
  d = shapeToSvg(strokeShape({ id: "preview", tool: "pen", color: "#000", width: styledWidth(id, 2.6), t0: 0, style: id || undefined, points: pts }, true));
  previews.set(id, d);
  return d;
}
