import { applyPressure, type Curve } from "../prefs";

/**
 * Turns what the tablet reports into what the stroke stores.
 *  - pressure: calibrated to the pen's real maximum (a tablet that never reaches 1.0 still gets full-width lines), shaped by the
 *    Soft / Normal / Firm curve, and smoothed a little so driver noise does not make the line width flicker
 *  - position: optional stabilizer (a One Euro filter: heavy smoothing while you move slowly, almost none while you move fast,
 *    so hand shake is damped without the pen feeling like it drags behind)
 *  - tilt: how flat the pen is held, for pencil shading
 */

/** 1-D One Euro filter (Casiez et al. 2012). `minCutoff` (Hz) sets the smoothing at rest, `beta` how fast it opens up when you move. */
export class OneEuro {
  private x = 0; private dx = 0; private t = 0; private started = false;
  constructor(private minCutoff: number, private beta: number, private dCutoff = 1) {}
  private static alpha(cutoff: number, dt: number) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  filter(v: number, tMs: number): number {
    if (!this.started) { this.started = true; this.x = v; this.dx = 0; this.t = tMs; return v; }
    const dt = Math.max(0.001, (tMs - this.t) / 1000);   // same-timestamp samples count as 1 ms apart
    this.t = tMs;
    const rate = (v - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (rate - this.dx);
    const a = OneEuro.alpha(this.minCutoff + this.beta * Math.abs(this.dx), dt);
    this.x += a * (v - this.x);
    return this.x;
  }
}

/** Stabilizer strength 0..1 -> One Euro settings for positions measured in screen pixels. */
export function stabilizerParams(level: number): { minCutoff: number; beta: number } {
  const k = 1 - Math.min(1, Math.max(0, level));
  return { minCutoff: 0.6 + 14 * k * k, beta: 0.004 + 0.06 * k * k };
}

/** Raw pressure -> 0..1 stroke pressure: calibrate to the pen's maximum, then apply the feel curve. */
export function mapPressure(raw: number, curve: Curve, max = 1): number {
  const m = Math.min(1, Math.max(0.3, max));
  return applyPressure(Math.min(1, Math.max(0, raw) / m), curve);
}

/** How flat the pen is held, 0 (upright, or no tilt sensor) .. 1 (nearly flat). tiltX / tiltY are in degrees, as in PointerEvent. */
export function tiltAngle(tiltX = 0, tiltY = 0): number { // degrees from upright
  const lim = (d: number) => Math.min(89, Math.max(-89, d)) * Math.PI / 180;
  return Math.atan(Math.hypot(Math.tan(lim(tiltX)), Math.tan(lim(tiltY)))) * 180 / Math.PI;
}
export const tiltFactor = (tiltX = 0, tiltY = 0): number => Math.min(1, Math.max(0, (tiltAngle(tiltX, tiltY) - 25) / 40));

export interface PenFeel { pen: boolean; curve: Curve; max: number; stabilizer: number }
/** One per stroke. Feed it every sample (screen pixels); it hands back the point to store. */
export class StrokeInput {
  private fx: OneEuro | null = null; private fy: OneEuro | null = null; private fp: OneEuro;
  private last = { x: 0, y: 0 }; private held = 0;
  constructor(private o: PenFeel) {
    if (o.stabilizer > 0) { const s = stabilizerParams(o.stabilizer); this.fx = new OneEuro(s.minCutoff, s.beta); this.fy = new OneEuro(s.minCutoff, s.beta); }
    this.fp = new OneEuro(8, 0.03);
  }
  add(x: number, y: number, rawPressure: number, tMs: number): [number, number, number] {
    this.last = { x, y };
    let p = 0.5;                                              // mouse / finger: no real pressure (the line widens with speed instead)
    if (this.o.pen) {
      if (rawPressure > 0) this.held = rawPressure;           // some drivers report 0 on the first samples: keep the last real value
      p = this.fp.filter(mapPressure(this.held || 0.5, this.o.curve, this.o.max), tMs);
    }
    return this.fx && this.fy ? [this.fx.filter(x, tMs), this.fy.filter(y, tMs), p] : [x, y, p];
  }
  /** Where the pen really lifted, when the stabilizer made the stored line lag behind it (null: nothing to add). */
  finish(): { x: number; y: number } | null { return this.fx ? this.last : null; }
}
