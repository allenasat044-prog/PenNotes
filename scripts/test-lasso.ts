// Run: npx tsx scripts/test-lasso.ts   (precise lasso: cutting strokes along the loop, item picking, composing history steps)
import type { Stroke, StrokePoint } from "../src/vault/types";
import { composeOps, itemMostlyInside, polyBounds, splitByLasso, type Poly } from "../src/ink/lassoSplit";
let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mk = (id: string, pts: [number, number][], extra: Partial<Stroke> = {}): Stroke => ({ id, tool: "pen", color: "#123456", width: 4, t0: 7, points: pts.map(([x, y], i) => [x, y, 0.5, i * 10] as StrokePoint), ...extra });
const rect = (x0: number, y0: number, x1: number, y1: number): Poly => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const xs = (s: Stroke) => s.points.map((p) => p[0]);
const box = (s: Stroke[]) => { const a = s.flatMap(xs); return [Math.min(...a), Math.max(...a)]; };

{ // a horizontal line crossing the loop: left outside, middle inside, right outside
  const line = mk("a", [[0, 50], [100, 50], [200, 50], [300, 50]]);
  const r = splitByLasso(line, rect(100, 0, 200, 100))!;
  ok(r.inside.length === 1 && r.outside.length === 2, "line through the loop -> 1 inside piece + 2 outside pieces");
  const [lo, hi] = box(r.inside);
  ok(Math.abs(lo - 100) < 0.2 && Math.abs(hi - 200) < 0.2, `the cut is exact (inside piece spans ${lo}..${hi})`);
  const left = r.outside.find((s) => Math.max(...xs(s)) < 150)!, right = r.outside.find((s) => Math.min(...xs(s)) > 150)!;
  ok(Math.abs(Math.max(...xs(left)) - 100) < 0.2 && Math.abs(Math.min(...xs(right)) - 200) < 0.2 && Math.min(...xs(left)) === 0 && Math.max(...xs(right)) === 300, "outside pieces end exactly at the loop and keep the stroke's own ends");
  const all = [...r.inside, ...r.outside];
  ok(all.every((s) => s.color === "#123456" && s.width === 4 && s.t0 === 7 && s.tool === "pen" && s.points.length >= 2), "pieces keep colour, width, tool and start time");
  ok(new Set([...all.map((s) => s.id), line.id]).size === 4, "every piece gets its own new id");
  ok(all.every((s) => s.points.every((p, i, a) => !i || p[3] >= a[i - 1][3])), "time stamps keep increasing inside each piece (audio replay stays in sync)");
}
{ // completely inside / completely outside
  const a = mk("a", [[110, 10], [150, 40], [190, 90]]);
  const r = splitByLasso(a, rect(100, 0, 200, 100))!;
  ok(r.inside.length === 1 && r.inside[0] === a && r.outside.length === 0, "a stroke fully inside is selected as it is (nothing is cut)");
  ok(splitByLasso(mk("b", [[300, 10], [350, 40]]), rect(100, 0, 200, 100)) === null, "a stroke fully outside is not touched");
  ok(splitByLasso(mk("c", [[0, 200], [400, 200]]), rect(100, 0, 200, 100)) === null, "a stroke passing below the loop is not touched");
}
{ // a stroke that goes through the loop twice (a "U")
  const u = mk("u", [[110, -50], [110, 50], [190, 50], [190, -50]]); // enters from the top, leaves through the top
  const r = splitByLasso(u, rect(100, 0, 200, 100))!;
  ok(r.inside.length === 1 && r.outside.length === 2, "a U that dips into the loop: 1 inside piece, the two arms outside");
  const w = mk("w", [[110, -50], [110, 50], [150, 50], [150, -50], [190, -50], [190, 50]]); // in, out, in
  const r2 = splitByLasso(w, rect(100, 0, 200, 100))!;
  ok(r2.inside.length === 2, "entering the loop twice gives two separate inside strokes (two pen lifts' worth)");
}
{ // a word written with two strokes, loop around the first stroke only
  const s1 = mk("s1", [[20, 40], [60, 40], [60, 80]]), s2 = mk("s2", [[120, 40], [160, 40], [160, 80]]);
  const loop = rect(0, 0, 90, 100), bb = polyBounds(loop);
  ok(splitByLasso(s1, loop, bb)!.inside[0] === s1 && splitByLasso(s2, loop, bb) === null, "of two strokes of one word only the one inside the loop is picked");
}
{ // a diagonal stroke across a concave (L-shaped) loop
  const L: Poly = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 100 }, { x: 0, y: 100 }];
  const diag = mk("d", [[0, 0], [100, 100]]);
  const r = splitByLasso(diag, L)!;
  ok(r.inside.length === 1 && r.outside.length === 1 && Math.abs(box(r.inside)[1] - 40) < 0.2, "concave loop: the part in the notch stays outside");
}
{ // single point and degenerate strokes
  ok(splitByLasso(mk("p", [[150, 50]]), rect(100, 0, 200, 100))!.inside.length === 1, "a dot inside is picked");
  ok(splitByLasso({ ...mk("e", []), points: [] }, rect(0, 0, 10, 10)) === null, "an empty stroke is ignored");
}
{ // many points: precision + speed
  const pts: [number, number][] = Array.from({ length: 20000 }, (_, i) => [i * 0.05, 50 + Math.sin(i / 40) * 30]);
  const big = mk("big", pts), t0 = Date.now();
  const r = splitByLasso(big, rect(300, 0, 700, 100))!;
  const [lo, hi] = box(r.inside);
  ok(Math.abs(lo - 300) < 0.2 && Math.abs(hi - 700) < 0.2 && Date.now() - t0 < 500, `20,000-point stroke cut exactly in ${Date.now() - t0} ms`);
}
{ // items: at least half inside
  const loop = rect(0, 0, 100, 100);
  ok(itemMostlyInside({ minX: 10, minY: 10, maxX: 60, maxY: 40 }, loop), "item fully inside is picked");
  ok(itemMostlyInside({ minX: 70, minY: 10, maxX: 170, maxY: 40 }, loop) === false, "item with less than half inside is not picked");
  ok(itemMostlyInside({ minX: 40, minY: 10, maxX: 120, maxY: 40 }, loop), "item with more than half inside is picked");
  ok(!itemMostlyInside({ minX: 200, minY: 200, maxX: 300, maxY: 300 }, loop), "item far away is not picked");
}
{ // history: split + move = one undo step
  const orig = mk("o", [[0, 0], [100, 0]]), inP = mk("i", [[40, 0], [60, 0]]), outP = mk("x", [[0, 0], [40, 0]]), moved = mk("m", [[40, 30], [60, 30]]);
  const split = { removed: [orig], added: [inP, outP] }, move = { removed: [inP], added: [moved] };
  const c = composeOps(split, move);
  ok(c.removed.length === 1 && c.removed[0] === orig && c.added.length === 2 && c.added.includes(outP) && c.added.includes(moved) && !c.added.includes(inP), "split + move = remove the original, add the untouched piece and the moved piece");
  const del = composeOps(split, { removed: [inP], added: [] });
  ok(del.removed[0] === orig && del.added.length === 1 && del.added[0] === outP, "split + delete = remove the original, keep the outside piece");
  const live = new Set([orig]); // apply, then undo
  c.removed.forEach((s) => live.delete(s)); c.added.forEach((s) => live.add(s));
  ok(live.size === 2 && live.has(outP) && live.has(moved), "state after applying the composed step");
  c.added.forEach((s) => live.delete(s)); c.removed.forEach((s) => live.add(s));
  ok(live.size === 1 && live.has(orig), "undoing the composed step brings the original stroke back");
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
