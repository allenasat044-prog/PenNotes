// Run: npx tsx scripts/test-pen-input.ts   (pressure calibration, stabilizer, tilt, pen settings)
import { OneEuro, StrokeInput, mapPressure, stabilizerParams, tiltAngle, tiltFactor } from "../src/ink/penInput";
import { DEFAULT_PREFS, STABILIZER_CHOICES, normalizePrefs } from "../src/prefs";
let fails = 0; const ok = (c: unknown, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5); // deterministic noise

// ---- pressure ----
ok(mapPressure(0, "normal") === 0 && mapPressure(1, "normal") === 1 && Math.abs(mapPressure(0.5, "normal") - 0.5) < 1e-9, "normal curve: 0 -> 0, 1 -> 1, linear in between");
ok(mapPressure(0.5, "soft") > 0.5 && mapPressure(0.5, "firm") < 0.5, "soft curve gives more width than firm for the same press");
ok(mapPressure(0.8, "normal", 0.8) === 1 && mapPressure(0.4, "normal", 0.8) === 0.5, "a pen whose hardest press is 0.8 still reaches full pressure (calibration)");
ok(mapPressure(0.9, "normal", 0.8) === 1 && mapPressure(5, "normal") === 1 && mapPressure(-1, "normal") === 0, "pressure is always clamped to 0..1");
ok(mapPressure(0.15, "normal", 0.01) === mapPressure(0.15, "normal", 0.3), "a broken calibration (tiny maximum) cannot blow the pressure up");

// ---- stroke input: pressure ----
{
  const si = new StrokeInput({ pen: true, curve: "normal", max: 1, stabilizer: 0 });
  const a = si.add(10, 10, 0, 0), b = si.add(12, 10, 0.6, 5), c = si.add(14, 10, 0, 10);
  ok(a[2] === 0.5 && b[2] > 0.5 && c[2] > 0.5, "pressure 0 samples (some drivers) are replaced by the last real value, never 0 width");
  ok(a[0] === 10 && a[1] === 10 && c[0] === 14, "stabilizer off: positions pass through untouched");
  const noisy = new StrokeInput({ pen: true, curve: "normal", max: 1, stabilizer: 0 }); let prev = 0.5, jump = 0, rawJump = 0, rawPrev = 0.5;
  for (let i = 0; i < 200; i++) { const raw = Math.min(1, Math.max(0.05, 0.5 + rnd() * 0.12)); const p = noisy.add(i, 0, raw, i * 4)[2]; jump += Math.abs(p - prev); rawJump += Math.abs(raw - rawPrev); prev = p; rawPrev = raw; }
  ok(jump < rawJump * 0.7, `driver pressure noise is smoothed (${rawJump.toFixed(2)} -> ${jump.toFixed(2)} total wobble)`);
  const ramp = new StrokeInput({ pen: true, curve: "normal", max: 1, stabilizer: 0 }); let last = 0;
  for (let i = 0; i < 60; i++) last = ramp.add(i, 0, i < 30 ? 0.1 : 0.9, i * 4)[2];
  ok(last > 0.85, "a real press (0.1 -> 0.9) is followed, not flattened");
  const mouse = new StrokeInput({ pen: false, curve: "firm", max: 0.5, stabilizer: 0 });
  ok(mouse.add(1, 1, 0.9, 0)[2] === 0.5, "mouse / finger: constant 0.5 (the line width follows speed instead)");
}

// ---- stabilizer ----
{
  const run = (level: number) => {
    const si = new StrokeInput({ pen: false, curve: "normal", max: 1, stabilizer: level }); const out: number[] = [];
    for (let i = 0; i <= 300; i++) out.push(si.add(i * 2, 100 + rnd() * 1.6, 0.5, i * 4)[1]); // a straight line at y=100 with +-0.8px hand shake, 250 samples/s
    const dev = (a: number[]) => Math.sqrt(a.reduce((s, y) => s + (y - 100) ** 2, 0) / a.length);
    return { dev: dev(out.slice(40)), fin: si.finish() };
  };
  const off = run(0), low = run(0.3), high = run(0.9);
  ok(off.fin === null && high.fin !== null, "finish(): only a stabilized stroke needs a final point");
  ok(low.dev < off.dev * 0.85 && high.dev < low.dev && high.dev < off.dev * 0.3, `stabilizer damps shake: off ${off.dev.toFixed(2)}px, low ${low.dev.toFixed(2)}, high ${high.dev.toFixed(2)}`);
  // lag when moving fast must stay small
  for (const level of [0.3, 0.6, 0.9]) {
    const si = new StrokeInput({ pen: false, curve: "normal", max: 1, stabilizer: level }); let x = 0, fx = 0;
    for (let i = 0; i <= 250; i++) { x = i * 6; fx = si.add(x, 50, 0.5, i * 4)[0]; } // 1500 px/s
    ok(x - fx < 40, `stabilizer ${level}: fast stroke (1500 px/s) lags only ${(x - fx).toFixed(1)}px`);
  }
  ok(stabilizerParams(0.9).minCutoff < stabilizerParams(0.3).minCutoff && stabilizerParams(5).minCutoff === stabilizerParams(1).minCutoff, "stabilizer strength maps monotonically and is clamped");
  const f = new OneEuro(1, 0); ok(f.filter(5, 0) === 5 && f.filter(5, 0) === 5, "One Euro: first sample passes through; same timestamp cannot divide by zero");
}

// ---- tilt ----
ok(tiltAngle(0, 0) === 0 && Math.abs(tiltAngle(45, 0) - 45) < 1e-6 && tiltAngle(90, 90) < 90, "tilt angle: upright 0, 45 degrees on one axis, never past 90");
ok(tiltFactor(0, 0) === 0 && tiltFactor(20, 0) === 0 && tiltFactor(70, 0) === 1 && tiltFactor(45, 0) > 0 && tiltFactor(45, 0) < 1 && tiltFactor(undefined, undefined) === 0, "tilt shading: nothing for an upright pen or no tilt sensor, full when flat");
ok(Math.abs(tiltFactor(40, 40) - tiltFactor(0, 0)) > 0 && tiltFactor(40, 40) > tiltFactor(40, 0), "tilting on both axes counts as tilting further");

// ---- settings ----
{
  const d = normalizePrefs({});
  ok(d.pressureMax === 1 && d.stabilizer === 0 && d.predictInk === true && d.tiltShading === true, "pen settings have sensible defaults");
  const n = normalizePrefs({ pressureMax: 0.834, stabilizer: 0.6, predictInk: false, tiltShading: false });
  ok(n.pressureMax === 0.83 && n.stabilizer === 0.6 && n.predictInk === false && n.tiltShading === false, "pen settings are kept (maximum rounded to 2 places)");
  const bad = normalizePrefs({ pressureMax: 9, stabilizer: 0.4, predictInk: "x" });
  ok(bad.pressureMax === 1 && bad.stabilizer === DEFAULT_PREFS.stabilizer && bad.predictInk === true, "garbage values are cleaned up");
  ok(normalizePrefs({ pressureMax: -3 }).pressureMax === 0.3 && normalizePrefs({ pressureMax: "a" }).pressureMax === 1 && STABILIZER_CHOICES.some((c) => c.v === 0.3), "a too-low maximum is clamped to 0.3; non-numbers are ignored");
}
ok(normalizePrefs({}).autoAddPage === true && normalizePrefs({ autoAddPage: false }).autoAddPage === false && normalizePrefs({ autoAddPage: "no" }).autoAddPage === true, "scroll-to-add-page setting: on by default, can be switched off");
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
