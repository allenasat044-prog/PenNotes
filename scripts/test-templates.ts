// Run: npx tsx scripts/test-templates.ts   (template catalog, page geometry, saving the template in notes, template PDF export)
import * as nodeFs from "node:fs";
const existsSync = nodeFs.existsSync;
(globalThis as unknown as { __fs: typeof nodeFs }).__fs = nodeFs;
import { PDFDocument } from "pdf-lib";
import type { VaultAdapter } from "../src/vault/adapter";
import type { DirEntry, Stroke, StrokePoint } from "../src/vault/types";
import { NoteSession } from "../src/vault/noteStore";
import { Vault } from "../src/vault/vault";
import { DEFAULT_TEMPLATE, GROUPS, TEMPLATES, templateOf } from "../src/templates/catalog";
import { THUMBS } from "../src/templates/thumbs";
import { MAX_PAGES, PAGE_GAP, PAGE_H, PAGE_W, clampCamera, clampPoints, clampTo, fitPageCamera, inside, nearestPage, normalizeSetup, pageAt, pageRect, pagesBounds, placeInPages, shiftInto } from "../src/templates/pages";
import { exportTemplatePdf } from "../src/export/pdfExport";

let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// ---- catalog: every template has a page picture and a thumbnail; the pictures really are A4 ----
{
  ok(TEMPLATES.length === 11 && new Set(TEMPLATES.map((t) => t.id)).size === 11, "11 templates with unique ids");
  ok(GROUPS.join("|") === "Lined|Grid|Legal pad|October theme", "groups in picker order");
  ok(TEMPLATES.every((t) => existsSync(`src/templates/art/${t.id}.ts`)), "every template has a page picture module");
  ok(TEMPLATES.every((t) => THUMBS[t.id]?.startsWith("data:image/png;base64,")), "every template has a thumbnail");
  ok(TEMPLATES.every((t) => /^#[0-9a-f]{6}$/.test(t.paper)), "paper colours are #rrggbb");
  ok(TEMPLATES.filter((t) => t.dark).map((t) => t.id).sort().join() === "grid-dark,halloween-ghosts,halloween-house,legal-dark,lined-dark", "dark templates are the dark and October ones");
  ok(templateOf("no-such-template").id === TEMPLATES[0].id && templateOf(DEFAULT_TEMPLATE).id === DEFAULT_TEMPLATE, "unknown template ids fall back instead of failing");
  const png = (id: string) => { const m = /base64,(.*)"/.exec(require_text(`src/templates/art/${id}.ts`))!; const b = Buffer.from(m[1], "base64"); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), sig: b.subarray(1, 4).toString() }; };
  const sizes = TEMPLATES.map((t) => png(t.id));
  ok(sizes.every((s) => s.sig === "PNG" && s.w === 2382 && Math.abs(s.h / s.w - PAGE_H / PAGE_W) < 0.003), "page pictures are PNGs, 3x the page width, A4 proportions");
}
function require_text(p: string) { return (globalThis as unknown as { __fs: typeof import("node:fs") }).__fs.readFileSync(p, "utf8"); }

// ---- geometry ----
{
  const r0 = pageRect(0), r1 = pageRect(1);
  ok(r0.minY === 0 && r0.maxY === PAGE_H && r1.minY === PAGE_H + PAGE_GAP && r1.maxY === 2 * PAGE_H + PAGE_GAP, "pages stack top to bottom with a gap");
  ok(pagesBounds(3).maxY === pageRect(2).maxY && pagesBounds(1).maxX === PAGE_W, "bounds cover all pages");
  ok(pageAt(2, 10, 10) === 0 && pageAt(2, 10, PAGE_H + PAGE_GAP + 5) === 1, "pageAt finds the page");
  ok(pageAt(2, -1, 10) === -1 && pageAt(2, PAGE_W + 1, 10) === -1 && pageAt(2, 10, -1) === -1, "left/right/top of the pages is outside");
  ok(pageAt(2, 10, PAGE_H + 10) === -1 && pageAt(2, 10, 2 * PAGE_H + PAGE_GAP + 10) === -1, "the gap between pages and below the last page is outside");
  ok(pageAt(1, 10, PAGE_H + PAGE_GAP + 5) === -1, "a page that does not exist is outside");
  ok(pageAt(1, 0, 0) === 0 && pageAt(1, PAGE_W, PAGE_H) === 0, "page edges count as inside");
  ok(nearestPage(3, 10, PAGE_H + 10) === 0 && nearestPage(3, 10, PAGE_H + PAGE_GAP - 5) === 1 && nearestPage(3, 10, 99999) === 2 && nearestPage(3, 10, -500) === 0, "nearestPage never returns -1");
  const c = clampTo(r0, -50, 5000);
  ok(c[0] === 0 && c[1] === PAGE_H, "clampTo pulls a point onto the page");
  const pts = [[-5, 10, 0.5, 7], [100, 2000, 0.9, 9], [50, 50, 1, 0]] as StrokePoint[];
  const cp = clampPoints(pts, r0);
  ok(cp[0][0] === 0 && cp[0][2] === 0.5 && cp[0][3] === 7 && cp[1][1] === PAGE_H && cp[1][3] === 9 && cp[2] === pts[2], "clampPoints keeps pressure and time, leaves inside points untouched");
  ok(inside({ minX: 10, minY: 10, maxX: 20, maxY: 20 }, r0) && !inside({ minX: -1, minY: 10, maxX: 20, maxY: 20 }, r0), "inside()");
  const sh = shiftInto({ minX: -30, minY: 1000, maxX: 70, maxY: PAGE_H + 40 }, r0);
  ok(sh.dx === 30 && sh.dy === -40, "shiftInto gives the smallest shift back onto the page");
  const big = shiftInto({ minX: 0, minY: 0, maxX: 2000, maxY: 10 }, r0);
  ok(Math.abs(big.dx - (PAGE_W / 2 - 1000)) < 1e-9 && big.dy === 0, "a box wider than the page is centred");
  const pl = placeInPages(2, 700, PAGE_H - 10, 300, 60);
  ok(pl.x === PAGE_W - 300 && pl.y === PAGE_H - 60, "placeInPages keeps a dropped box fully on its page");
  const pl2 = placeInPages(2, 10, PAGE_H + 20, 100, 50);
  ok(pl2.y >= PAGE_H + PAGE_GAP, "a box dropped in the gap moves onto the nearer page");
}

// ---- setup validation ----
{
  ok(JSON.stringify(normalizeSetup({ t: "grid-white", n: 3 })) === '{"t":"grid-white","n":3}', "valid setup is kept");
  ok(normalizeSetup({ t: "x", n: 999 })!.n === MAX_PAGES && normalizeSetup({ t: "x", n: 0 })!.n === 1 && normalizeSetup({ t: "x", n: 2.9 })!.n === 2, "page count is clamped to 1..50 and floored");
  ok([null, undefined, 5, "x", [], {}, { t: "", n: 1 }, { t: "x" }, { t: "x", n: NaN }, { t: "x", n: "2" }, { t: 4, n: 1 }, { t: "x".repeat(61), n: 1 }].every((v) => normalizeSetup(v) === null), "anything unusable means no template");
}

// ---- camera ----
{
  const a = clampCamera(-5000, -5000, 1, 1, 1000, 800), b = clampCamera(9999, 9999, 1, 1, 1000, 800);
  ok(a.x === PAGE_W / 2 - 500 && b.x === a.x, "view wider than the page: the page is centred horizontally");
  ok(a.y === -80 && b.y === PAGE_H + 80 - 800, "can't scroll further than a little desk above the first / below the last page");
  const z = clampCamera(0, 0, 4, 1, 1000, 800), far = clampCamera(99999, 0, 4, 1, 1000, 800);
  ok(z.x >= -80 && far.x === PAGE_W + 80 - 250, "zoomed in: pan limited to the page plus margin");
  const f = fitPageCamera(1000, 900);
  ok(f.zoom <= 2 && Math.abs(f.x + 1000 / (2 * f.zoom) - PAGE_W / 2) < 1e-9, "fit page shows the page centred");
  const narrow = fitPageCamera(400, 900);
  ok(narrow.zoom < 0.5 && narrow.zoom >= 0.1, "fit page on a narrow window zooms out to the width");
}

// ---- saved with the note ----
class Mem implements VaultAdapter {
  files = new Map<string, string>();
  async list(dir: string): Promise<DirEntry[]> { const out = new Map<string, DirEntry>(); for (const k of this.files.keys()) if (dir === "" ? true : k.startsWith(dir + "/")) { const rest = dir ? k.slice(dir.length + 1) : k; const [h, ...t] = rest.split("/"); out.set(h, { name: h, kind: t.length ? "directory" : "file" }); } return [...out.values()]; }
  async read(p: string) { const v = this.files.get(p); if (v === undefined) throw new Error("ENOENT " + p); return v; }
  async write(p: string, d: string) { this.files.set(p, d); }
  async append(p: string, d: string) { this.files.set(p, (this.files.get(p) ?? "") + d); }
  async exists(p: string) { return this.files.has(p); }
  async mkdir() {}
  async remove(p: string) { this.files.delete(p); }
  async move(a: string, b: string) { this.files.set(b, this.files.get(a)!); this.files.delete(a); }
}
{
  const fs = new Mem(), v = new Vault(fs);
  const blank = await v.createNote("", "Blank");
  const tpl = await v.createNote("", "Lined", { t: "lined-yellow", n: 2 });
  ok(JSON.parse(fs.files.get(blank)!).pages[0].setup === undefined, "a blank note has no setup (unlimited canvas, same file format as before)");
  ok(JSON.stringify(JSON.parse(fs.files.get(tpl)!).pages[0].setup) === '{"t":"lined-yellow","n":2}', "a template note stores its template and page count");

  let s = new NoteSession(fs, blank); let info = await s.open();
  ok(info.setup === null, "blank note opens without setup");
  s.setPageSetup({ t: "grid-dark", n: 1 }); await s.flush();
  ok(fs.files.get("Blank.note.journal")!.includes('"pg":{"t":"grid-dark","n":1}'), "choosing a template is journaled");
  await s.close();
  s = new NoteSession(fs, blank); info = await s.open();
  ok(JSON.stringify(info.setup) === '{"t":"grid-dark","n":1}' && JSON.parse(fs.files.get(blank)!).pages[0].setup.t === "grid-dark", "template survives close + reopen (folded into the snapshot)");

  s.setPageSetup({ t: "grid-dark", n: 4 }); await s.flush(); // crash: no close, the journal stays
  const crashed = new NoteSession(fs, blank); info = await crashed.open();
  ok(info.setup?.n === 4, "template/page count recovered from the journal after a crash");
  s.setPageSetup(null); await s.flush(); await s.close();
  s = new NoteSession(fs, blank); info = await s.open();
  ok(info.setup === null && JSON.parse(fs.files.get(blank)!).pages[0].setup === undefined, "going back to Blank removes the setup again");
  await s.close();

  const stroke: Stroke = { id: "a", tool: "pen", color: "#17202b", width: 4, t0: 1, points: [[10, 10, 0.5, 0], [20, 20, 0.5, 8]] };
  s = new NoteSession(fs, tpl); await s.open(); s.record({ removed: [], added: [stroke] }); await s.flush(); await s.close();
  s = new NoteSession(fs, tpl); info = await s.open();
  ok(info.strokes.length === 1 && info.setup?.t === "lined-yellow" && info.setup.n === 2, "ink and template are saved together");
  await s.close();

  fs.files.set("Odd.note.json", JSON.stringify({ version: 2, id: "o", createdAt: 1, updatedAt: 1, seq: 0, pages: [{ id: "p", strokes: [], setup: { t: "from-the-future", n: 999 } }] }));
  const odd = await new NoteSession(fs, "Odd.note.json").open();
  ok(odd.setup?.t === "from-the-future" && odd.setup.n === MAX_PAGES && templateOf(odd.setup.t).id === TEMPLATES[0].id, "an unknown template is kept in the file and drawn with the fallback");
  fs.files.set("Junk.note.json", JSON.stringify({ version: 2, id: "j", createdAt: 1, updatedAt: 1, seq: 0, pages: [{ id: "p", strokes: [], setup: "nonsense" }] }));
  ok((await new NoteSession(fs, "Junk.note.json").open()).setup === null, "a damaged setup opens as a blank note");
  fs.files.set("Old.note.json", JSON.stringify({ version: 1, id: "v1", createdAt: 1, updatedAt: 1, pages: [{ id: "p", strokes: [] }] }));
  ok((await new NoteSession(fs, "Old.note.json").open()).setup === null, "old v1 notes open as blank notes");
}

// ---- PDF export of a template note ----
{
  const PNG1 = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  const line = (y: number): Stroke => ({ id: "s" + y, tool: "pen", color: "#d92d20", width: 4, t0: 0, points: Array.from({ length: 20 }, (_, i) => [100 + i * 20, y, 0.5, i * 8] as StrokePoint) });
  const deps = { strokes: [line(200), line(PAGE_H + PAGE_GAP + 300)], items: [], pdfBytes: async () => new Uint8Array(), imageBytes: async () => PNG1, rasterizeText: async () => PNG1, toPng: async (b: Uint8Array) => b };
  const bytes = await exportTemplatePdf(deps, 2, PNG1);
  const doc = await PDFDocument.load(bytes);
  const [p1, p2] = doc.getPages();
  ok(doc.getPageCount() === 2, "one PDF page per template page");
  ok(Math.abs(p1.getWidth() - 595.276) < 0.01 && Math.abs(p1.getHeight() - 841.89) < 0.1, "PDF pages are A4");
  const text = Buffer.from(bytes).toString("latin1");
  ok(/\/Subtype\s*\/Image/.test(text), "the template picture is embedded");
  ok(p1.node.Contents() !== undefined && p2.node.Contents() !== undefined, "both pages have content");
  const one = await PDFDocument.load(await exportTemplatePdf({ ...deps, strokes: [] }, 1, PNG1));
  ok(one.getPageCount() === 1, "a blank one-page note exports one page");
}

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
