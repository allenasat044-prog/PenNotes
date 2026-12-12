// Run: npx tsx scripts/test-templates.ts   (template catalog, page geometry, saving the template in notes, template PDF export)
import * as nodeFs from "node:fs";
const existsSync = nodeFs.existsSync;
(globalThis as unknown as { __fs: typeof nodeFs }).__fs = nodeFs;
import { PDFDocument } from "pdf-lib";
import type { VaultAdapter } from "../src/vault/adapter";
import type { DirEntry, Stroke, StrokePoint } from "../src/vault/types";
import { NoteSession } from "../src/vault/noteStore";
import { Vault } from "../src/vault/vault";
import { DEFAULT_TEMPLATE, TEMPLATES, allTemplates, customTemplates, groupNames, setCustomTemplates, templateOf } from "../src/templates/catalog";
import { ID_RE, MAX_CUSTOM, analyze, cleanName, newId, normalizeMeta, pageHeightFor, toInfo } from "../src/templates/customPure";
import { THUMBS } from "../src/templates/thumbs";
import { THUMBS_PACK } from "../src/templates/thumbs-pack";
import { PACK } from "../src/templates/pack";
import { MAX_PAGES, PAGE_GAP, PAGE_H, PAGE_W, clampCamera, clampPoints, clampTo, fitPageCamera, inside, nearestPage, normalizeSetup, pageAt, pageRect, pagesBounds, placeInPages, shiftInto } from "../src/templates/pages";
import { exportTemplatePdf } from "../src/export/pdfExport";
import { thumbKey, thumbPath } from "../src/vault/thumbs";

let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// ---- catalog: every template has a page picture and a thumbnail; the pictures really are A4 ----
{
  ok(PACK.length === 33 && TEMPLATES.length === 12 + 33 && new Set(TEMPLATES.map((t) => t.id)).size === 45, "45 built-in templates (12 + the pack of 33) with unique ids");
  ok(groupNames().join("|") === "Lined|Grid|Legal pad|October theme|Journal and study|Autumn themes|Planners (landscape)", "groups in picker order");
  ok(TEMPLATES.every((t) => existsSync(`src/templates/art/${t.id}.ts`)), "every template has a page picture module");
  ok(TEMPLATES.every((t) => (THUMBS[t.id] ?? THUMBS_PACK[t.id])?.startsWith("data:image/png;base64,")), "every template has a thumbnail");
  ok(TEMPLATES.every((t) => /^#[0-9a-f]{6}$/.test(t.paper)), "paper colours are #rrggbb");
  ok(["grid-dark", "halloween-ghosts", "halloween-house", "legal-dark", "lined-dark", "starry-graph", "anatomy-heart", "oct-planner-1-monthly"].every((id) => templateOf(id).dark) && ["lined-white", "grid-yellow", "college-blue", "notebook-paper", "brain-dump", "sep-planner-1-daily"].every((id) => !templateOf(id).dark), "dark paper is detected (dark, October and planner pages, starry, anatomy); light paper is not");
  ok(TEMPLATES.every((t) => [1123, 1028, 993, 596].includes(t.h)) && templateOf("college-blue").h === 1028 && templateOf("college-letter").h === 1028 && templateOf("oct-planner-1-weekly").h === 596 && templateOf("chuseok-1").h === 1123 && templateOf("composition-page").h === 993, "page sizes: A4 1123, Letter 1028 (also the slightly different ones), composition book 993, landscape planners 596");
  ok(templateOf("no-such-template").id === TEMPLATES[0].id && templateOf(DEFAULT_TEMPLATE).id === DEFAULT_TEMPLATE, "unknown template ids fall back instead of failing");
  const dims = (id: string) => {
    const m = /data:image\/(png|jpeg);base64,(.*)"/.exec(require_text(`src/templates/art/${id}.ts`))!, b = Buffer.from(m[2], "base64");
    if (m[1] === "png") return { kind: "png", w: b.readUInt32BE(16), h: b.readUInt32BE(20), ok: b.subarray(1, 4).toString() === "PNG" };
    let p = 2; while (p < b.length) { if (b[p] !== 0xff) break; const mk = b[p + 1], len = b.readUInt16BE(p + 2); if (mk === 0xc0 || mk === 0xc2) return { kind: "jpeg", h: b.readUInt16BE(p + 5), w: b.readUInt16BE(p + 7), ok: b[0] === 0xff && b[1] === 0xd8 }; p += 2 + len; }
    return { kind: "jpeg", w: 0, h: 0, ok: false };
  };
  const sizes = TEMPLATES.map((t) => dims(t.id));
  ok(sizes.every((s, i) => s.ok && s.w === 2382 && Math.abs(s.h / s.w - TEMPLATES[i].h / PAGE_W) < 0.003), "page pictures are PNG or JPEG, 3x the page width, with the proportions of their page size");
  ok(sizes.filter((s) => s.kind === "jpeg").length >= 3 && sizes.filter((s) => s.kind === "png").length >= 30, "smooth pages are small PNGs, textured ones JPEGs");
}
function require_text(p: string) { return (globalThis as unknown as { __fs: typeof import("node:fs") }).__fs.readFileSync(p, "utf8"); }

// ---- geometry ----
{
  const r0 = pageRect(0), r1 = pageRect(1);
  ok(r0.minY === 0 && r0.maxY === PAGE_H && r1.minY === PAGE_H + PAGE_GAP && r1.maxY === 2 * PAGE_H + PAGE_GAP, "pages stack top to bottom with a gap");
  ok(pagesBounds({ n: 3 }).maxY === pageRect(2).maxY && pagesBounds({ n: 1 }).maxX === PAGE_W, "bounds cover all pages");
  ok(pageAt({ n: 2 }, 10, 10) === 0 && pageAt({ n: 2 }, 10, PAGE_H + PAGE_GAP + 5) === 1, "pageAt finds the page");
  ok(pageAt({ n: 2 }, -1, 10) === -1 && pageAt({ n: 2 }, PAGE_W + 1, 10) === -1 && pageAt({ n: 2 }, 10, -1) === -1, "left/right/top of the pages is outside");
  ok(pageAt({ n: 2 }, 10, PAGE_H + 10) === -1 && pageAt({ n: 2 }, 10, 2 * PAGE_H + PAGE_GAP + 10) === -1, "the gap between pages and below the last page is outside");
  ok(pageAt({ n: 1 }, 10, PAGE_H + PAGE_GAP + 5) === -1, "a page that does not exist is outside");
  ok(pageAt({ n: 1 }, 0, 0) === 0 && pageAt({ n: 1 }, PAGE_W, PAGE_H) === 0, "page edges count as inside");
  ok(nearestPage({ n: 3 }, 10, PAGE_H + 10) === 0 && nearestPage({ n: 3 }, 10, PAGE_H + PAGE_GAP - 5) === 1 && nearestPage({ n: 3 }, 10, 99999) === 2 && nearestPage({ n: 3 }, 10, -500) === 0, "nearestPage never returns -1");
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
  const pl = placeInPages({ n: 2 }, 700, PAGE_H - 10, 300, 60);
  ok(pl.x === PAGE_W - 300 && pl.y === PAGE_H - 60, "placeInPages keeps a dropped box fully on its page");
  const pl2 = placeInPages({ n: 2 }, 10, PAGE_H + 20, 100, 50);
  ok(pl2.y >= PAGE_H + PAGE_GAP, "a box dropped in the gap moves onto the nearer page");
}

// ---- other page sizes (US Letter, your own) ----
{
  const L = { n: 3, h: 1028 };
  ok(pageRect(1, 1028).minY === 1028 + PAGE_GAP && pageRect(1, 1028).maxY === 2 * 1028 + PAGE_GAP, "pages of another height stack with the same gap");
  ok(pagesBounds(L).maxY === 3 * 1028 + 2 * PAGE_GAP, "bounds use the page height");
  ok(pageAt(L, 10, 1030) === -1 && pageAt(L, 10, 1028 + PAGE_GAP + 5) === 1 && pageAt(L, 10, 1027) === 0, "pageAt: gap and page edges for a Letter page");
  ok(nearestPage(L, 10, 1028 + PAGE_GAP - 5) === 1 && nearestPage(L, 10, 99999) === 2, "nearestPage for Letter pages");
  const c = clampCamera(0, 99999, 1, L, 1000, 800);
  ok(c.y === 3 * 1028 + 2 * PAGE_GAP + 80 - 800, "camera limit uses the page height");
  const f = fitPageCamera(1000, 900, 24, 1028);
  ok(f.zoom <= 2 && f.zoom >= 0.1, "fit page with a Letter height");
  const p = placeInPages(L, 10, 1028 + PAGE_GAP + 1000, 100, 100);
  ok(p.y === 1028 + PAGE_GAP + 1028 - 100, "a box dropped low on page 2 stays on page 2");
  ok(JSON.stringify(normalizeSetup({ t: "college-blue", n: 2, h: 1028 })) === '{"t":"college-blue","n":2,"h":1028}', "page height is kept in the setup");
  ok(JSON.stringify(normalizeSetup({ t: "x", n: 1, h: 1123 })) === '{"t":"x","n":1}', "A4 height is not stored (old files stay identical)");
  ok(normalizeSetup({ t: "x", n: 1, h: 5 })!.h === undefined && normalizeSetup({ t: "x", n: 1, h: 99999 })!.h === undefined && normalizeSetup({ t: "x", n: 1, h: "tall" })!.h === undefined, "absurd heights are dropped");
}

// ---- templates you add ----
{
  ok(pageHeightFor(612, 792) === 1028 && pageHeightFor(210, 297) === 1123 && pageHeightFor(1000, 1414) === 1123, "page height from a picture: Letter 1028, A4 1123");
  ok(pageHeightFor(612, 803.25) === 1028 && pageHeightFor(612, 765.5) === 993, "page height: a page that is almost Letter counts as Letter, other shapes keep their own");
  ok(pageHeightFor(1000, 700) === 556 && pageHeightFor(1000, 100) === null && pageHeightFor(100, 1000) === null && pageHeightFor(0, 5) === null, "landscape works, extreme shapes are refused");
  const px = (r: number, g: number, b: number, n: number) => new Uint8ClampedArray(Array.from({ length: n }, () => [r, g, b, 255]).flat());
  ok(analyze(px(254, 244, 195, 400), 20, 20).paper === "#fef4c3" && analyze(px(254, 244, 195, 400), 20, 20).dark === false, "analyze: yellow paper is light");
  ok(analyze(px(45, 45, 47, 400), 20, 20).dark === true && analyze(px(45, 45, 47, 400), 20, 20).paper === "#2d2d2f", "analyze: dark paper is dark");
  const lined = px(255, 255, 255, 400); for (let x = 0; x < 20; x++) { const i = (5 * 20 + x) * 4; lined[i] = 0; lined[i + 1] = 0; lined[i + 2] = 0; }
  ok(analyze(lined, 20, 20).paper === "#ffffff" && !analyze(lined, 20, 20).dark, "analyze: paper colour is the most common colour, not the ruled lines");
  ok(analyze(new Uint8ClampedArray([0, 0, 0, 0]), 1, 1).paper === "#ffffff", "analyze: transparent counts as white paper");
  const id = newId(); ok(ID_RE.test(id) && id !== newId(), "new ids look like custom-<12 hex> and are unique");
  ok(cleanName("My_Planner  page.pdf") === "My Planner page" && cleanName(".png") === "My template" && cleanName("x".repeat(100)).length === 60, "file name becomes a template name");
  const good = { id: "custom-0123456789ab", name: " Planner ", h: 1100.4, dark: true, paper: "#ABCDEF" };
  const list = normalizeMeta({ items: [good, { ...good }, { ...good, id: "bad" }, { ...good, id: "custom-ffffffffffff", h: 5 }, null, 4, { ...good, id: "custom-aaaaaaaaaaaa", name: 3, paper: "red", dark: "yes" }] });
  ok(list.length === 2 && list[0].name === "Planner" && list[0].h === 1100 && list[0].paper === "#abcdef" && list[0].dark === true, "meta: valid items kept and cleaned");
  ok(list[1].name === "My template" && list[1].paper === "#ffffff" && list[1].dark === false, "meta: bad name/paper/dark fall back");
  ok(normalizeMeta(null).length === 0 && normalizeMeta({ items: "x" }).length === 0 && normalizeMeta({}).length === 0, "meta: damaged file -> empty list");
  ok(normalizeMeta({ items: Array.from({ length: 80 }, (_, i) => ({ ...good, id: "custom-" + i.toString(16).padStart(12, "0") })) }).length === MAX_CUSTOM, "meta: at most 30 templates");
  setCustomTemplates(list.map(toInfo));
  ok(allTemplates().length === TEMPLATES.length + 2 && customTemplates()[0].custom === true && groupNames().at(-1) === "My templates", "custom templates join the catalog under My templates");
  ok(templateOf("custom-0123456789ab").h === 1100 && templateOf("custom-0123456789ab").paper === "#abcdef", "templateOf finds a custom template");
  setCustomTemplates([]);
  ok(templateOf("custom-0123456789ab").id === TEMPLATES[0].id && !groupNames().includes("My templates"), "after removing it notes fall back to the first template and the group disappears");
}

// ---- note preview pictures ----
{
  const a = thumbKey("Notes/Compiler Design.note.json"), b = thumbKey("Notes/Compiler Design 2.note.json");
  ok(/^[0-9a-f]{8}$/.test(a) && a === thumbKey("Notes/Compiler Design.note.json") && a !== b, "thumbnail key: short, stable, different per note");
  ok(thumbPath("x.note.json") === `.pennotes/thumbs/${thumbKey("x.note.json")}.png` && thumbPath("ä/ü 😀.note.json").startsWith(".pennotes/thumbs/"), "thumbnail path is inside .pennotes/thumbs, whatever the note name");
}

// ---- setup validation ----
{
  ok(JSON.stringify(normalizeSetup({ t: "grid-white", n: 3 })) === '{"t":"grid-white","n":3}', "valid setup is kept");
  ok(normalizeSetup({ t: "x", n: 999 })!.n === MAX_PAGES && normalizeSetup({ t: "x", n: 0 })!.n === 1 && normalizeSetup({ t: "x", n: 2.9 })!.n === 2, "page count is clamped to 1..50 and floored");
  ok([null, undefined, 5, "x", [], {}, { t: "", n: 1 }, { t: "x" }, { t: "x", n: NaN }, { t: "x", n: "2" }, { t: 4, n: 1 }, { t: "x".repeat(61), n: 1 }].every((v) => normalizeSetup(v) === null), "anything unusable means no template");
}

// ---- camera ----
{
  const a = clampCamera(-5000, -5000, 1, { n: 1 }, 1000, 800), b = clampCamera(9999, 9999, 1, { n: 1 }, 1000, 800);
  ok(a.x === PAGE_W / 2 - 500 && b.x === a.x, "view wider than the page: the page is centred horizontally");
  ok(a.y === -80 && b.y === PAGE_H + 80 - 800, "can't scroll further than a little desk above the first / below the last page");
  const z = clampCamera(0, 0, 4, { n: 1 }, 1000, 800), far = clampCamera(99999, 0, 4, { n: 1 }, 1000, 800);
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
  const JPG1 = Uint8Array.from(atob("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA="), (c) => c.charCodeAt(0));
  const viaJpg = await PDFDocument.load(await exportTemplatePdf(deps, 1, JPG1, 596));
  ok(viaJpg.getPageCount() === 1 && Math.abs(viaJpg.getPage(0).getHeight() - 596 * (595.276 / 794)) < 0.01 && Math.abs(viaJpg.getPage(0).getWidth() - 595.276) < 0.01, "PDF export accepts a JPEG page picture and uses the template's page height (landscape planner)");
  const one = await PDFDocument.load(await exportTemplatePdf({ ...deps, strokes: [] }, 1, PNG1));
  ok(one.getPageCount() === 1, "a blank one-page note exports one page");
}

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
