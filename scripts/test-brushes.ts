// Run: npx tsx scripts/test-brushes.ts   (Photoshop brush reader, brush tips, stamp placement, built-in library, fonts, sketch shapes)
import * as fsn from "node:fs";
import { openAbr, parseAbr } from "../src/brushes/abr";
import { cropMask, downscaleMask, fitSize, imageToMask, maskBounds, normalizeBrushMeta, stampRect, ID_RE } from "../src/brushes/tipPure";
import { BRUSHES, BRUSH_PACKS, PACK_LOADERS } from "../src/brushes/pack";
import { FONTS, FONT_LOADERS } from "../src/fonts/pack";
import { EXTS, fontName, normalizeFontMeta } from "../src/fonts/custom";
import { familyFor, familyName, SYSTEM_FONT, setCustomFonts, allFonts, fontEpoch } from "../src/fonts/registry";
import { drawables, lineEnds, polygon } from "../src/ink/sketch";
import { hitItem, itemBounds, transformItem } from "../src/ink/items";
import type { ShapeItem, StampItem, TextItem } from "../src/vault/types";
let fails = 0; const ok = (c: unknown, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// ---- a tiny .abr writer, only for this test (mirrors the file layout the reader expects) ----
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], be16 = (n: number) => [(n >> 8) & 255, n & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const ustr = (s: string) => [...be32(s.length + 1), ...[...s].flatMap((c) => be16(c.charCodeAt(0))), 0, 0];
const key4 = (s: string) => (s.length === 4 ? [...be32(0), ...ascii(s)] : [...be32(s.length), ...ascii(s)]); // 4-letter keys are written with length 0, longer ones with their length
function rle(rows: number[][]) { const lens: number[] = [], data: number[] = []; for (const r of rows) { const out: number[] = []; let i = 0; while (i < r.length) { let j = i; while (j + 1 < r.length && r[j + 1] === r[i] && j - i < 127) j++; if (j > i) { out.push(257 - (j - i + 1) & 255, r[i]); i = j + 1; } else { out.push(0, r[i]); i++; } } lens.push(out.length); data.push(...out); } return { lens, data }; }
function sample(id: string, w: number, h: number, px: number[], depth: 8 | 16, compress: boolean) {
  const rows = Array.from({ length: h }, (_, y) => px.slice(y * w, y * w + w).flatMap((v) => (depth === 16 ? [v, 0] : [v])));
  let body: number[];
  if (compress) { const { lens, data } = rle(rows); body = [...lens.flatMap(be16), ...data]; } else body = rows.flat();
  const inner = [id.length, ...ascii(id), ...new Array(264).fill(0), ...be32(0), ...be32(0), ...be32(h), ...be32(w), ...be16(depth), compress ? 1 : 0, ...body];
  const pad = (4 - (inner.length % 4)) % 4;
  return [...be32(inner.length), ...inner, ...new Array(pad).fill(0)];
}
function descriptor(items: { name: string; id: string }[]) {
  const preset = (it: { name: string; id: string }) => [...ustr(""), ...key4("Brsh"), ...be32(2), ...key4("Nm  "), ...ascii("TEXT"), ...ustr(it.name), ...key4("Brsh"), ...ascii("Objc"), ...ustr(""), ...key4("Brsh"), ...be32(2), ...key4("sampledData"), ...ascii("TEXT"), ...ustr(it.id), ...key4("Spcn"), ...ascii("UntF"), ...ascii("#Prc"), ...new Array(8).fill(0)];
  return [...be32(16), ...ustr(""), ...key4("null"), ...be32(1), ...key4("Brsh"), ...ascii("VlLs"), ...be32(items.length), ...items.flatMap((it) => [...ascii("Objc"), ...preset(it)])];
}
const section = (tag: string, body: number[]) => [...ascii("8BIM"), ...ascii(tag), ...be32(body.length), ...body];
function makeAbr(): ArrayBuffer {
  const A = sample("aaaaaaaa-0000-0000-0000-000000000001", 4, 3, [0, 0, 0, 0, 0, 255, 128, 0, 0, 0, 0, 0], 8, false);
  const B = sample("bbbbbbbb-0000-0000-0000-000000000002", 5, 2, [10, 10, 10, 200, 200, 0, 0, 0, 200, 255], 8, true);
  const C = sample("cccccccc-0000-0000-0000-000000000003", 2, 2, [255, 0, 128, 64], 16, false);
  return new Uint8Array([...be16(6), ...be16(2), ...section("samp", [...A, ...B, ...C]), ...section("desc", descriptor([{ name: "Wave", id: "aaaaaaaa-0000-0000-0000-000000000001" }, { name: "Under line", id: "bbbbbbbb-0000-0000-0000-000000000002" }]))]).buffer;
}

{
  const r = parseAbr(makeAbr());
  ok(r.version === 6 && r.tips.length === 3 && r.skipped === 0, "reads version 6 files: 3 tips");
  ok(r.tips[0].w === 4 && r.tips[0].h === 3 && [...r.tips[0].mask].join() === "0,0,0,0,0,255,128,0,0,0,0,0", "tip 1: raw 8-bit pixels");
  ok(r.tips[1].w === 5 && r.tips[1].h === 2 && [...r.tips[1].mask].join() === "10,10,10,200,200,0,0,0,200,255", "tip 2: run-length compressed (PackBits) pixels");
  ok(r.tips[2].w === 2 && [...r.tips[2].mask].join() === "255,0,128,64", "tip 3: 16-bit pixels keep the high byte");
  ok(r.tips[0].name === "Wave" && r.tips[1].name === "Under line" && r.tips[2].name === "Brush 3", "names come from the descriptor, otherwise 'Brush n'");
  let err = ""; try { parseAbr(new Uint8Array([0, 2, 0, 1, 0, 0, 0, 0, 0, 0]).buffer); } catch (e) { err = (e as Error).message; }
  ok(/old Photoshop format/.test(err), "an old (version 2) file gives a helpful message");
  err = ""; try { parseAbr(new Uint8Array([1, 2]).buffer); } catch (e) { err = (e as Error).message; }
  ok(/not a Photoshop brush file/.test(err), "a tiny/damaged file is refused");
  const cut = new Uint8Array(makeAbr()).slice(0, 220).buffer; // broken in the middle of a tip
  const r2 = parseAbr(cut); ok(r2.tips.length <= 1 && r2.skipped >= 0, "a truncated file never crashes (what can be read is used)");
  const o = openAbr(makeAbr()), first = o.tips.next();
  ok(first.value && first.value.name === "Wave" && !first.done, "openAbr hands out one tip at a time (big files are not held in memory all at once)");
  ok([...o.tips].length === 2 && o.skipped() === 0, "...and the rest follow");
}

// ---- tips ----
{
  const m = new Uint8Array([0, 0, 0, 0, 0, 255, 128, 0, 0, 0, 0, 0]);
  const b = maskBounds(m, 4, 3)!;
  ok(b.x0 === 1 && b.x1 === 3 && b.y0 === 1 && b.y1 === 2, "maskBounds finds the painted part");
  const c = cropMask(m, 4, b); ok(c.w === 2 && c.h === 1 && [...c.mask].join() === "255,128", "cropMask cuts away the empty margin");
  ok(maskBounds(new Uint8Array(9), 3, 3) === null && maskBounds(new Uint8Array([3, 3, 3, 3]), 2, 2, 6) === null, "an empty / near-empty tip has no bounds");
  const rgba = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 255, 10, 20, 30, 255]);
  ok([...imageToMask(rgba, 4, 1)].join() === "255,0,127,236", "picture without transparency: dark = painted, white = nothing");
  ok([...imageToMask(new Uint8ClampedArray([200, 0, 0, 255, 0, 200, 0, 100]), 2, 1)].join() === "255,100", "picture with transparency: the transparency is the brush");
  const big = new Uint8Array(8 * 4).map((_, i) => (i % 8 < 4 ? 255 : 0));
  ok([...downscaleMask(big, 8, 4, 4, 2)].join() === "255,255,0,0,255,255,0,0".split(",").slice(0, 8).join(",") && [...downscaleMask(big, 8, 4, 2, 1)].join() === "255,0", "downscaleMask averages the covered pixels");
  ok(downscaleMask(big, 8, 4, 8, 4) === big && [...downscaleMask(new Uint8Array([0, 255, 255, 0]), 2, 2, 1, 1)].join() === "128", "no enlarging; a mixed area averages out");
  ok(JSON.stringify(fitSize(4000, 1000, 1024)) === '{"w":1024,"h":256}' && JSON.stringify(fitSize(10, 20, 1024)) === '{"w":10,"h":20}', "tips are scaled down to at most 1024 px");
  const list = normalizeBrushMeta({ items: [{ id: "brush-0123456789ab", name: "  A ", w: 10.4, h: 20 }, { id: "brush-0123456789ab", w: 1, h: 1 }, { id: "x", w: 1, h: 1 }, { id: "brush-aaaaaaaaaaaa", w: 0, h: 5 }, null, { id: "brush-bbbbbbbbbbbb", w: 9999, h: 5 }] });
  ok(list.length === 1 && list[0].name === "A" && list[0].w === 10 && ID_RE.test(list[0].id), "brush list from disk: only valid, unique entries");
  ok(normalizeBrushMeta(null).length === 0 && normalizeBrushMeta({ items: 5 }).length === 0, "damaged brush list -> empty");
}
// ---- stamp placement ----
{
  const tap = stampRect(2, 100, 100, 102, 101);
  ok(tap.w === 160 && tap.h === 80 && tap.x === 20 && tap.y === 60, "a tap places a default-sized stamp centred on the tap");
  const tall = stampRect(0.5, 100, 100, 101, 102); ok(tall.h === 160 && tall.w === 80, "tap with a tall tip");
  const u = stampRect(10, 100, 100, 400, 108);
  ok(u.w === 300 && u.h === 30 && u.x === 100 && Math.abs(u.y + u.h / 2 - 104) < 1e-9, "a wide stamp (thin line) takes the drag width and sits on the dragged line");
  const l = stampRect(10, 400, 100, 100, 100); ok(l.x === 100 && l.w === 300, "dragging leftwards works");
  const box = stampRect(1, 100, 100, 200, 250); ok(box.w === 150 && box.h === 150 && box.x === 100 && box.y === 100, "a square stamp covers the dragged box (the larger side wins)");
  const up = stampRect(1, 200, 250, 100, 100); ok(up.x === 50 && up.y === 100, "dragging up-left grows towards the pointer");
  ok(stampRect(5, 0, 0, 1, 20).w >= 12, "never smaller than 12 units");
}
// ---- built-in library ----
{
  ok(BRUSHES.length === 0 && BRUSH_PACKS.length === 0, "no built-in brushes (you add your own in the Library)");
  ok(new Set(BRUSHES.map((b) => b.id)).size === BRUSHES.length, "built-in brush ids are unique");
  ok( !BRUSH_PACKS.some((p) => p.id === "arrows") && BRUSH_PACKS.every((p) => PACK_LOADERS[p.id]) && BRUSHES.every((b) => BRUSH_PACKS.some((p) => p.id === b.pack)), "every pack has a loader");
  ok(BRUSHES.every((b) => b.w > 0 && b.h > 0 && b.name.length > 0), "every brush has a name and a size");
  for (const p of BRUSH_PACKS) {
    const txt = fsn.readFileSync(`src/brushes/tips/${p.id}.ts`, "utf8"), keys = new Set([...txt.matchAll(/^  "([a-z0-9-]+)": "data:image\/png;base64,/gm)].map((m) => m[1]));
    const want = BRUSHES.filter((b) => b.pack === p.id);
    ok(want.length > 0 && want.every((b) => keys.has(b.id)) && keys.size === want.length, `pack "${p.label}": ${want.length} tips present`);
  }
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
  const st: StampItem = { id: "p", k: "stamp", x: 0, y: 0, w: 100, h: 20, brush: "my-brush", color: "#000" };
  const t = transformItem(st, 0, 0, 2, 10, 5) as StampItem, t2 = transformItem(s, 0, 0, 0.5, 0, 0) as ShapeItem;
  ok(t.w === 200 && t.h === 40 && t.x === 10 && t.y === 5 && t.brush === st.brush && t.id === "p", "stamps scale and move");
  ok(t2.w === 50 && t2.h === 25 && t2.shape === "rect" && t2.seed === 7 && t2.sw === 4, "shapes scale and keep their look");
  ok(itemBounds(st).maxY === 20 && itemBounds(s).maxX === 110, "bounds of stamps and shapes");
  const items = [s, st];
  ok(hitItem(items, 60, 24)?.id === "s" && hitItem(items, 60, 200) === null && hitItem(items, 50, 10)?.id === "p", "hit test finds the shape or the stamp under the pointer");
  ok(hitItem([s], 60, 14)?.id === "s" && hitItem([s], 60, 8) === null && hitItem([st], 50, 25) === null, "shapes get a few units of margin (thin lines are easy to miss), stamps do not");
  const txt: TextItem = { id: "x", k: "text", x: 0, y: 0, w: 100, text: "hi", size: 20, color: "#000", font: "just-another-hand" };
  ok(itemBounds(txt, (t, size) => t.length * size * 0.5).maxY > 0, "text with a font still lays out with an injected measure");
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
