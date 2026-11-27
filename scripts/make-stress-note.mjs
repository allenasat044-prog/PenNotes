// Usage: node scripts/make-stress-note.mjs "<vault folder>" [count=10000]
// Writes "Stress <count>.note.json" with handwriting-like strokes spread over a large area.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
const [dir, n = "10000"] = process.argv.slice(2);
if (!dir) { console.error('Usage: node scripts/make-stress-note.mjs "<vault folder>" [count]'); process.exit(1); }
const count = Number(n);
let seed = 42; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const strokes = [];
for (let i = 0; i < count; i++) {
  const x0 = rnd() * 12000 - 2000, y0 = rnd() * 16000 - 3000, len = 60 + Math.floor(rnd() * 60), pts = [];
  const ph = rnd() * 6, amp = 4 + rnd() * 14, step = 1.5 + rnd() * 2.5;
  for (let k = 0; k < len; k++) {
    const pr = 0.25 + 0.6 * Math.abs(Math.sin(k / 9 + ph));
    pts.push([+(x0 + k * step).toFixed(2), +(y0 + Math.sin(k / 5 + ph) * amp).toFixed(2), +pr.toFixed(3), k * 8]);
  }
  strokes.push({ id: crypto.randomUUID(), tool: "pen", color: "#17202b", width: 4, t0: Date.now(), points: pts });
}
const now = Date.now();
const doc = { version: 1, id: crypto.randomUUID(), createdAt: now, updatedAt: now, pages: [{ id: crypto.randomUUID(), strokes }] };
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `Stress ${count}.note.json`);
fs.writeFileSync(file, JSON.stringify(doc));
console.log(`Wrote ${file} (${(fs.statSync(file).size / 1e6).toFixed(1)} MB, ${count} strokes)`);
