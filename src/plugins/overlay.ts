import type { Shape } from "./types";

export const MAX_SHAPES = 500, MAX_POINTS = 400;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

/** Accept only plain, well-formed shapes: a plugin can never hand the canvas anything that is not a number or a #rrggbb colour. */
export function cleanShapes(raw: unknown): Shape[] {
  if (!Array.isArray(raw)) return [];
  const out: Shape[] = [];
  for (const s of raw.slice(0, MAX_SHAPES)) {
    if (!s || typeof s !== "object") continue;
    const o = s as Record<string, unknown>, color = typeof o.color === "string" && COLOR.test(o.color) ? o.color : "#d92d20", alpha = num(o.alpha ?? 1, 0, 1) ?? 1;
    if (o.type === "circle") {
      const x = num(o.x, -1e7, 1e7), y = num(o.y, -1e7, 1e7), r = num(o.r, 0, 1e5);
      if (x !== null && y !== null && r !== null) out.push({ type: "circle", x, y, r, color, alpha });
    } else if (o.type === "path" && Array.isArray(o.points)) {
      const pts: [number, number][] = [];
      for (const p of o.points.slice(0, MAX_POINTS)) { if (!Array.isArray(p)) continue; const x = num(p[0], -1e7, 1e7), y = num(p[1], -1e7, 1e7); if (x !== null && y !== null) pts.push([x, y]); }
      const width = num(o.width ?? 4, 0.1, 1000) ?? 4;
      if (pts.length) out.push({ type: "path", points: pts, width, color, alpha });
    }
  }
  return out;
}

/** Draw plugin overlays on the live canvas (world coordinates; the camera transform is already applied). */
export function drawOverlay(ctx: CanvasRenderingContext2D, shapes: Shape[]) {
  ctx.save();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const s of shapes) {
    ctx.globalAlpha = s.alpha;
    if (s.type === "circle") { ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill(); }
    else {
      ctx.strokeStyle = s.color; ctx.lineWidth = s.width; ctx.beginPath();
      s.points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      if (s.points.length === 1) ctx.lineTo(s.points[0][0] + 0.01, s.points[0][1]);
      ctx.stroke();
    }
  }
  ctx.restore();
}
