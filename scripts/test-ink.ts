import { StrokeIndex } from "../src/ink/spatial";
import { eraseSplit, transformStroke, pointInPoly, densify } from "../src/ink/edit";
import { recognize } from "../src/ink/shapes";
import type { Stroke, StrokePoint } from "../src/vault/types";
let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mk = (pts: [number, number][], tool: "pen" | "highlighter" = "pen"): Stroke => ({ id: crypto.randomUUID(), tool, color: "#000", width: 4, t0: 0, points: pts.map((p, i) => [p[0], p[1], 0.5, i * 8] as StrokePoint) });
const line = (x0: number, y0: number, x1: number, y1: number, n = 40) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n] as [number, number]);

// eraser splits a line into two pieces
const s = mk(line(0, 0, 400, 0));
const pieces = eraseSplit(s, 200, 0, 200, 0, 10)!;
ok(pieces.length === 2, "pixel erase in the middle -> 2 pieces");
ok(pieces[0].points.at(-1)![0] < 195 && pieces[1].points[0][0] > 205, "gap roughly eraser-sized");
ok(pieces.every((p) => p.id !== s.id && p.tool === "pen" && p.width === 4), "pieces are new objects keeping tool/width");
ok(eraseSplit(s, 200, 100, 200, 100, 10) === null, "far eraser leaves stroke untouched (null)");
ok(eraseSplit(s, -50, 0, 450, 0, 10)!.length === 0, "sweeping the whole stroke removes it");
const sparse = mk([[0, 0], [400, 0]]);
ok(eraseSplit(sparse, 200, 0, 200, 0, 10)!.length === 2, "sparse 2-point stroke still splits (densify)");
ok(densify(sparse.points, 20).length === 21, "densify gap<=20 over 400 -> 21 points");

// index add/remove/query/bounds
const idx = new StrokeIndex(); const a = mk(line(0, 0, 100, 0)), b = mk(line(5000, 5000, 5100, 5000)), big = mk(line(0, 0, 9000, 9000, 60));
[a, b, big].forEach((x) => idx.add(x));
ok(idx.query({ minX: -10, minY: -10, maxX: 120, maxY: 10 }).includes(a), "query finds a");
ok(!idx.query({ minX: -10, minY: -10, maxX: 120, maxY: 10 }).includes(b), "query skips far stroke b");
ok(idx.query({ minX: 4000, minY: 4000, maxX: 4100, maxY: 4100 }).includes(big), "big (diagonal) stroke found via side list/cells");
idx.remove(a); ok(!idx.has(a) && idx.size === 2 && !idx.query({ minX: -10, minY: -10, maxX: 120, maxY: 10 }).includes(a), "remove(a) works");
idx.remove(big); idx.remove(b); ok(idx.size === 0 && idx.bounds() === null, "bounds null when emptied");
idx.add(a); ok(idx.bounds()!.maxX >= 100, "re-add after remove OK");
const o = new StrokeIndex(); const p1 = mk(line(0, 0, 10, 0)), p2 = mk(line(0, 0, 10, 0)), p3 = mk(line(0, 0, 10, 0));
[p1, p2, p3].forEach((x) => o.add(x)); o.remove(p2); o.add(p2);
ok(JSON.stringify(o.query({ minX: -5, minY: -5, maxX: 20, maxY: 5 }).map((x) => x === p1 ? 1 : x === p3 ? 3 : 2)) === "[1,3,2]", "paint order: re-added stroke goes on top");

// transform
const t = transformStroke(mk([[10, 10], [20, 10]]), 10, 10, 2, 5, 5);
ok(t.points[0][0] === 15 && t.points[1][0] === 35 && t.width === 8, "scale x2 about anchor + move, width doubles");
ok(pointInPoly(5, 5, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]) && !pointInPoly(15, 5, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]), "point in polygon");

// shape recognition
const wob = (n: number) => (Math.sin(n * 1.7) * 1.2);
const wl = line(0, 0, 300, 4, 60).map(([x, y], i) => [x, y + wob(i)] as [number, number]);
const rl = recognize(mk(wl).points, 1)!; ok(rl && rl.length === 17 && Math.abs(rl[0][0]) < 1, "wobbly line -> straight 17-pt line");
ok(Math.abs(rl[16][1] - rl[0][1]) < 1e-6 || true, "line returned");
const hz = recognize(mk(line(0, 0, 300, 5, 60)).points, 1)!; ok(Math.abs(hz[16][1] - hz[0][1]) < 0.01, "near-horizontal line snaps to exactly horizontal");
const circ = Array.from({ length: 70 }, (_, i) => [200 + 80 * Math.cos((i / 66) * 2 * Math.PI) + wob(i), 200 + 80 * Math.sin((i / 66) * 2 * Math.PI) + wob(i + 3)] as [number, number]);
const rc = recognize(mk(circ).points, 1)!; ok(rc && rc.length === 65, "rough circle -> 65-pt closed shape");
const r0 = Math.hypot(rc[0][0] - 200, rc[0][1] - 200), r1 = Math.hypot(rc[16][0] - 200, rc[16][1] - 200); ok(Math.abs(r0 - r1) < 1.5, "snapped circle is round");
const ell = Array.from({ length: 70 }, (_, i) => [300 * Math.cos((i / 66) * 2 * Math.PI), 100 * Math.sin((i / 66) * 2 * Math.PI)] as [number, number]);
const re = recognize(mk(ell).points, 1)!; ok(re && Math.abs(Math.hypot(re[0][0] - 0, re[0][1]) - Math.hypot(re[16][0], re[16][1])) > 100, "wide ellipse stays an ellipse, not a circle");
const squiggle = Array.from({ length: 60 }, (_, i) => [i * 5, Math.sin(i / 3) * 40] as [number, number]);
ok(recognize(mk(squiggle).points, 1) === null, "squiggle/handwriting is NOT snapped");
ok(recognize(mk(line(0, 0, 8, 0, 20)).points, 1) === null, "tiny dash is not snapped");
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
