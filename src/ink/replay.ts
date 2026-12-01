import type { Recording, Stroke } from "../vault/types";

/** While a recording is being replayed: strokes written DURING it (t0 in [from,to]) appear as the audio reaches them. Everything else stays visible. */
export interface Replay { from: number; to: number; at: number }
export type ReplayState = "hidden" | "full" | Stroke;

export function replayState(s: Stroke, rp: Replay): ReplayState {
  if (s.t0 < rp.from || s.t0 > rp.to) return "full";            // written before/after the recording: not part of the replay
  if (s.t0 > rp.at) return "hidden";                            // not written yet
  if (rp.at - s.t0 > 120_000) return "full";                    // cheap shortcut: no stroke takes 2 minutes (avoids decoding)
  const pts = s.points;
  if (s.t0 + pts[pts.length - 1][3] <= rp.at) return "full";    // finished
  const cut = rp.at - s.t0;                                      // in progress: draw the part written so far
  let n = 0;
  while (n < pts.length && pts[n][3] <= cut) n++;
  return n < 2 ? "hidden" : { ...s, points: pts.slice(0, n) };
}

/** Absolute time (epoch ms) of the point of `s` closest to (x,y). */
export function nearestPointTime(s: Stroke, x: number, y: number): number {
  let best = Infinity, t = s.t0;
  for (const p of s.points) { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < best) { best = d; t = s.t0 + p[3]; } }
  return t;
}
/** The recording that was running at absolute time t (small slack for start-up latency), or null. */
export function recordingAt(recs: Recording[], t: number): Recording | null {
  for (let i = recs.length - 1; i >= 0; i--) { const r = recs[i]; if (t >= r.startedAt - 500 && t <= r.startedAt + r.durationMs + 500) return r; }
  return null;
}
export const offsetMs = (r: Recording, t: number) => Math.max(0, t - r.startedAt);
