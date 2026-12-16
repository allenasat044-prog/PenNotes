// Run: npx tsx scripts/test-brushes.ts   (pen styles: pressure, taper, flat nib, saving; fonts; sketch shapes)
import * as fsn from "node:fs";
import { getStroke } from "perfect-freehand";
import { PEN_STYLES, penStyle, strokeShape, styledWidth, stylePreview } from "../src/ink/penStyles";
import { encodeStroke, lazyStroke } from "../src/vault/codec";
import { FONTS, FONT_LOADERS } from "../src/fonts/pack";
import { EXTS, fontName, normalizeFontMeta } from "../src/fonts/custom";
import { familyFor, familyName, SYSTEM_FONT, setCustomFonts, allFonts, fontEpoch } from "../src/fonts/registry";
import { drawables, lineEnds, polygon } from "../src/ink/sketch";
import { hitItem, itemBounds, transformItem } from "../src/ink/items";
import type { ImageItem, ShapeItem, Stroke, StrokePoint, TextItem } from "../src/vault/types";
let fails = 0; const ok = (c: unknown, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// ---- pen styles ----
{
  const ids = PEN_STYLES.map((p) => p.id);
  ok(new Set(ids).size === ids.length && ids[0] === "" && ["fountain", "brush", "marker", "calligraphy", "pencil"].every((i) => ids.includes(i)), "6 pen styles, unique ids, the fine pen first");
  ok(penStyle(undefined) === PEN_STYLES[0] && penStyle("nope") === PEN_STYLES[0] && penStyle("brush").id === "brush", "no / unknown style -> the fine pen");
  ok(styledWidth("", 4) === 4 && styledWidth("brush", 4) === 12.8 && styledWidth("marker", 0.1) >= 0.5, "chosen size x style scale = the saved width");
  const line = (n: number, f: (t: number) => [number, number, number]): StrokePoint[] => Array.from({ length: n }, (_, i) => { const [x, y, p] = f(i / (n - 1)); return [x, y, p, i * 10] as StrokePoint; });
  const mk = (style: string | undefined, pts: StrokePoint[], extra: Partial<Stroke> = {}): Stroke => ({ id: "s", tool: "pen", color: "#000", width: styledWidth(style, 4), t0: 0, ...(style ? { style } : {}), points: pts, ...extra });
  const ys = (poly: number[][], x0: number, x1: number) => { const v = poly.filter((q) => q[0] >= x0 && q[0] <= x1).map((q) => q[1]); return v.length ? Math.max(...v) - Math.min(...v) : 0; };
  // pressure: light at the left, hard in the middle
  const press = line(60, (t) => [t * 300, 50, 0.1 + 0.9 * Math.sin(t * Math.PI)]);
  const step = line(60, (t) => [t * 300, 50, t < 0.5 ? 0.15 : 1]), brush = strokeShape(mk("brush", step), true).polys[0];
  const light = ys(brush, 50, 100), hard = ys(brush, 200, 250);
  ok(hard > light * 2.5, `brush pen: light pressure = thin, hard pressure = much thicker (${light.toFixed(1)} -> ${hard.toFixed(1)})`);
  const flat = strokeShape(mk("marker", step), true).polys[0], fl = ys(flat, 50, 100), fh = ys(flat, 200, 250);
  ok(fh < fl * 1.6, `marker: stays bold and even (${fl.toFixed(1)} -> ${fh.toFixed(1)})`);
  const ends = strokeShape(mk("brush", line(60, (t) => [t * 300, 50, 0.6])), true).polys[0];
  ok(ys(ends, 0, 6) < ys(ends, 140, 160) * 0.7 && ys(ends, 294, 300) < ys(ends, 140, 160) * 0.5, "brush pen: both ends taper to a point");
  // the original pen is drawn exactly as before
  const fine = mk(undefined, press), before = getStroke(fine.points, { size: fine.width, thinning: 0.6, smoothing: 0.5, streamline: 0.5, simulatePressure: false, last: true });
  ok(JSON.stringify(strokeShape(fine, true).polys[0]) === JSON.stringify(before), "fine pen / old strokes: identical outline to before pen styles existed");
  const hl = mk("brush", press, { tool: "highlighter", width: 22 });
  ok(JSON.stringify(strokeShape(hl, true).polys[0]) === JSON.stringify(getStroke(hl.points, { size: 22, thinning: 0, smoothing: 0.5, streamline: 0.5, simulatePressure: false, last: true })), "highlighter ignores pen styles");
  // flat nib: thin when moving along the nib, thick across it
  const ang = (40 * Math.PI) / 180, along = [Math.cos(ang), -Math.sin(ang)], across = [Math.sin(ang), Math.cos(ang)];
  const thick = (dir: number[]) => { const sh = strokeShape(mk("calligraphy", line(40, (t) => [200 + dir[0] * t * 200, 200 + dir[1] * t * 200, 0.5])), true); const pe = [-dir[1], dir[0]]; const v = sh.polys.flat().map((q) => q[0] * pe[0] + q[1] * pe[1]); return Math.max(...v) - Math.min(...v); };
  const tAlong = thick(along), tAcross = thick(across);
  ok(tAcross > tAlong * 3, `calligraphy: thick across the nib, thin along it (${tAlong.toFixed(1)} vs ${tAcross.toFixed(1)})`);
  const nib = strokeShape(mk("calligraphy", press), true), area = (p: number[][]) => p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + (q[0] * r[1] - r[0] * q[1]) / 2; }, 0);
  ok(!nib.smooth && nib.polys.length === 59 && nib.polys.every((p) => area(p) > 0), "calligraphy: one same-direction piece per step (they merge into one solid line)");
  ok(strokeShape(mk("calligraphy", [[5, 5, 0.5, 0]]), true).polys.length === 1, "calligraphy: a single tap makes a dot");
  ok(PEN_STYLES.every((p) => /^M/.test(stylePreview(p.id)) && stylePreview(p.id).length > 40), "every pen has a preview picture");
  // saving
  const saved = mk("brush", press), rec = encodeStroke(saved), back = lazyStroke(JSON.parse(JSON.stringify(rec)));
  ok(rec.k === "brush" && back.style === "brush" && back.width === saved.width, "the pen style is saved with the stroke and comes back");
  ok(encodeStroke(mk(undefined, press)).k === undefined && lazyStroke(JSON.parse(JSON.stringify(encodeStroke(mk(undefined, press))))).style === undefined, "old strokes (no style) stay as they are");
  ok(strokeShape(mk("fountain", [[0, 0, 0.5, 0], [1, 1, 0.5, 10]]), true).polys[0].length > 0 && strokeShape(mk("pencil", [[0, 0, 0.5, 0]]), true).polys[0].length > 0, "very short strokes still draw");
}
// ---- fonts ----
{
  ok(FONTS.length === 3 && FONTS.every((f) => FONT_LOADERS[f.id]), "3 built-in fonts");
  for (const f of FONTS) {
    const m = /data:font\/ttf;base64,([A-Za-z0-9+/=]+)/.exec(fsn.readFileSync(`src/fonts/data/${f.id}.ts`, "utf8"))!, b = Buffer.from(m[1], "base64");
    ok(b.length > 10000 && (b.readUInt32BE(0) === 0x00010000 || b.subarray(0, 4).toString() === "OTTO" || b.subarray(0, 4).toString() === "true"), `font "${f.name}" is a real font file (${Math.round(b.length / 1024)} KB)`);
  }
  ok(familyFor() === SYSTEM_FONT && familyFor("") === SYSTEM_FONT && familyFor("nope") === SYSTEM_FONT, "no / unknown font -> the normal font");
  ok(familyFor("just-another-hand") === `"${familyName("just-another-hand")}", ${SYSTEM_FONT}`, "a known font gets its own family with the normal font as fallback");
  const e0 = fontEpoch(); setCustomFonts([{ id: "font-0123456789ab", name: "Mine", custom: true }], async () => null);
  ok(allFonts().length === 4 && familyFor("font-0123456789ab").includes("pnfont-font-0123456789ab") && fontEpoch() > e0, "added fonts join the list and change the layout epoch");
  setCustomFonts([], null); ok(familyFor("font-0123456789ab") === SYSTEM_FONT, "a deleted font falls back to the normal font");
  const fm = normalizeFontMeta({ items: [{ id: "font-0123456789ab", ext: "ttf", name: "X" }, { id: "font-0123456789ab", ext: "ttf" }, { id: "font-aaaaaaaaaaaa", ext: "exe" }, { id: "bad", ext: "ttf" }, null, { id: "font-bbbbbbbbbbbb", ext: "woff2", name: 5 }] });
  ok(fm.length === 2 && fm[1].name === "My font" && EXTS.includes(fm[1].ext), "font list from disk: valid, unique, known file types only");
  ok(fontName("Annie_UseYourTelescope-Regular.ttf") === "Annie Use Your Telescope-Regular" && fontName(".ttf") === "My font", "font names from file names");
}
// ---- sketch shapes & items ----
{
  const s: ShapeItem = { id: "s", k: "shape", shape: "rect", x: 10, y: 20, w: 100, h: 50, color: "#d92d20", sw: 4, fill: "none", rough: 1.2, seed: 7 };
  ok(drawables(s).length === 1 && drawables(s) === drawables(s), "a shape is generated once per item (cached)");
  ok(drawables({ ...s, shape: "arrow" }).length === 3 && drawables({ ...s, shape: "line" }).length === 1 && drawables({ ...s, shape: "star" }).length === 1, "arrow = line + 2 head strokes; others one drawable");
  const again = JSON.stringify(drawables({ ...s, id: "t" })[0].sets), same = JSON.stringify(drawables({ ...s })[0].sets);
  ok(again === same, "the same seed always gives the same wobble");
  ok(JSON.stringify(drawables({ ...s, seed: 8 })[0].sets) !== same && JSON.stringify(drawables({ ...s, rough: 0.4 })[0].sets) !== same, "another seed / roughness gives another drawing");
  ok(lineEnds({ ...s, shape: "line" }).join() === "10,20,110,70" && lineEnds({ ...s, shape: "line", fx: true }).join() === "110,20,10,70" && lineEnds({ ...s, shape: "line", fx: true, fy: true }).join() === "110,70,10,20", "lines run from the start corner to the dragged corner");
  ok(polygon("diamond", 0, 0, 10, 10).length === 4 && polygon("triangle", 0, 0, 10, 10).length === 3 && polygon("star", 0, 0, 10, 10).length === 10, "polygon shapes: corners");
  const filled = drawables({ ...s, fill: "hachure" })[0], plain = drawables(s)[0];
  ok(filled.sets.length > plain.sets.length && drawables({ ...s, shape: "line", fill: "solid" })[0].sets.length === 1, "fill adds hatching; a line never gets a fill");
  const st: ImageItem = { id: "p", k: "image", x: 0, y: 0, w: 100, h: 20, src: "attachments/a.png" };
  const t = transformItem(st, 0, 0, 2, 10, 5) as ImageItem, t2 = transformItem(s, 0, 0, 0.5, 0, 0) as ShapeItem;
  ok(t.w === 200 && t.h === 40 && t.x === 10 && t.y === 5 && t.src === st.src && t.id === "p", "pictures scale and move");
  ok(t2.w === 50 && t2.h === 25 && t2.shape === "rect" && t2.seed === 7 && t2.sw === 4, "shapes scale and keep their look");
  ok(itemBounds(st).maxY === 20 && itemBounds(s).maxX === 110, "bounds of pictures and shapes");
  const items = [s, st];
  ok(hitItem(items, 60, 24)?.id === "s" && hitItem(items, 60, 200) === null && hitItem(items, 50, 10)?.id === "p", "hit test finds the shape or the picture under the pointer");
  ok(hitItem([s], 60, 14)?.id === "s" && hitItem([s], 60, 8) === null && hitItem([st], 50, 25) === null, "shapes get a few units of margin (thin lines are easy to miss), pictures do not");
  const txt: TextItem = { id: "x", k: "text", x: 0, y: 0, w: 100, text: "hi", size: 20, color: "#000", font: "just-another-hand" };
  ok(itemBounds(txt, (t, size) => t.length * size * 0.5).maxY > 0, "text with a font still lays out with an injected measure");
}

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
