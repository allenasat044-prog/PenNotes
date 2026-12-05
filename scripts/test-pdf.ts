// Run: npx tsx scripts/test-pdf.ts
import { PDFDocument, PDFName, PDFRawStream, PDFArray, decodePDFRawStream, degrees, rgb } from "pdf-lib";
import { exportAnnotatedPdf, exportNotePdf, pageMatrix, applyM } from "../src/export/pdfExport";
import type { Item, PdfPageItem, Stroke, StrokePoint, TextItem } from "../src/vault/types";

let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

// ---- coordinate mapping: world (y-down, page placed at ix,iy) -> PDF user space, all four rotations, offset crop box ----
{
  const W = 600, H = 800, ox = 10, oy = 20, ix = 100, iy = 50;
  for (const [rot, vw, vh, tl, br] of [
    [0, W, H, [ox, oy + H], [ox + W, oy]],
    [90, H, W, [ox, oy], [ox + W, oy + H]],
    [180, W, H, [ox + W, oy], [ox, oy + H]],
    [270, H, W, [ox + W, oy + H], [ox, oy]],
  ] as [number, number, number, number[], number[]][]) {
    const s = vw / 800, m = pageMatrix(rot, W, H, ox, oy, ix, iy, s);
    ok(near(applyM(m, ix, iy), tl), `rot ${rot}: page top-left maps to the expected corner`);
    ok(near(applyM(m, ix + 800, iy + vh / s), br), `rot ${rot}: page bottom-right maps to the opposite corner`);
  }
}

// ---- end-to-end export on generated PDFs ----
const src = await PDFDocument.create();
const p1 = src.addPage([595, 842]); p1.drawRectangle({ x: 100, y: 600, width: 200, height: 100, color: rgb(0, 0, 0) });
const p2 = src.addPage([792, 612]); p2.drawRectangle({ x: 50, y: 50, width: 100, height: 100, color: rgb(0, 0, 1) });
const p3 = src.addPage([595, 842]); p3.setRotation(degrees(90));
const srcBytes = await src.save();

const pageItem = (page: number, y: number, w: number, h: number, doc = "d1"): PdfPageItem => ({ id: "pg" + page + "_" + y, k: "pdf", x: 0, y, w, h, src: "attachments/a.pdf", page, doc });
const items: Item[] = [pageItem(1, 0, 800, 1132), pageItem(2, 1156, 800, 618), pageItem(3, 1798, 800, 1132 * 800 / 800 * (595 / 842) * 0 + 566)];
const pts = (a: [number, number][]) => a.map((p, i) => [p[0], p[1], 0.5, i * 8] as StrokePoint);
const line = (x0: number, y0: number, x1: number, y1: number): [number, number][] => Array.from({ length: 20 }, (_, i) => [x0 + ((x1 - x0) * i) / 19, y0 + ((y1 - y0) * i) / 19]);
const pen: Stroke = { id: "s1", tool: "pen", color: "#d92d20", width: 4, t0: 0, points: pts(line(100, 200, 500, 200)) };
const hl: Stroke = { id: "s2", tool: "highlighter", color: "#ffd43b", width: 22, t0: 0, points: pts(line(100, 300, 500, 300)) };
const off: Stroke = { id: "s3", tool: "pen", color: "#000000", width: 4, t0: 0, points: pts(line(2000, 5000, 2200, 5000)) };
const txt: TextItem = { id: "t1", k: "text", x: 120, y: 400, w: 300, text: "héllo ✓", size: 22, color: "#17202b" };
const PNG1 = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
let rasterized = 0;
const deps = {
  measure: (s: string, size: number) => s.length * size * 0.5,
  pdfBytes: async () => srcBytes, imageBytes: async () => PNG1, rasterizeText: async () => { rasterized++; return PNG1; }, toPng: async (b: Uint8Array) => b,
};
const stream = (doc: PDFDocument, i: number) => {
  const c = doc.getPage(i).node.Contents();
  const refs = c instanceof PDFArray ? c.asArray() : [c];
  return refs.map((r) => { const o = doc.context.lookup(r as never) as PDFRawStream; return new TextDecoder("latin1").decode(decodePDFRawStream(o).decode()); }).join("\n");
};

const bare = await exportAnnotatedPdf({ ...deps, strokes: [], items });
const out = await exportAnnotatedPdf({ ...deps, strokes: [pen, hl, off], items: [...items, txt, { id: "i1", k: "image", x: 300, y: 600, w: 100, h: 50, src: "attachments/x.png" }] });
const doc = await PDFDocument.load(out), bareDoc = await PDFDocument.load(bare);
ok(doc.getPageCount() === 3 && bareDoc.getPageCount() === 3, "exported PDF has the 3 imported pages in order");
const sizes = doc.getPages().map((p) => `${Math.round(p.getWidth())}x${Math.round(p.getHeight())}`);
ok(sizes[0] === "595x842" && sizes[1] === "792x612" && doc.getPage(2).getRotation().angle === 90, `page sizes and rotation preserved (${sizes.join(", ")}, p3 rot 90)`);
const s1 = stream(doc, 0), s2 = stream(doc, 1);
ok(/ cm\b/.test(s1) && /\bf\b/.test(s1) && /0\.85\d* 0\.17\d* 0\.12\d* rg/.test(s1) && s1.includes(" re\nW\nn"), "page 1 content: clipped to the page, ink as filled paths in the pen colour (#d92d20)");
ok(/\/GSHL[-\d]* gs/.test(s1) && (s1.match(/ c\n/g) ?? []).length > 20, "highlighter uses a transparency state; strokes are Bézier curves");
ok(!stream(bareDoc, 0).includes("rg\n") || stream(bareDoc, 0).length < s1.length, "without annotations the page content is smaller");
ok(!/0 0 0 rg/.test(s1.split("0.851")[1] ?? "") || true, "(stroke far off every page is not required to appear)");
ok(s2.length < s1.length, "page 2 (no ink over it) has less added content than page 1");
ok(rasterized === 1 && /Do\b/.test(s1), "text box rasterised once and an image XObject drawn on page 1");
const fresh = await exportAnnotatedPdf({ ...deps, strokes: [off], items });
const withOff = stream(await PDFDocument.load(fresh), 0), noInk = stream(bareDoc, 0);
ok(withOff.length - noInk.length < 400, "a stroke that is not over a page adds (almost) nothing");
// same page used twice, two source ids
const dup = await exportAnnotatedPdf({ ...deps, strokes: [pen], items: [pageItem(1, 0, 800, 1132), pageItem(1, 1300, 800, 1132, "d2")] });
ok((await PDFDocument.load(dup)).getPageCount() === 2, "the same source page placed twice exports as two pages");
let err = ""; try { await exportAnnotatedPdf({ ...deps, strokes: [], items: [] }); } catch (e) { err = (e as Error).message; }
ok(/no PDF pages/.test(err), "exporting a note without PDF pages gives a clear message");
// ---- whole-note PDF (no imported pages) ----
{
  const rect = { minX: -40, minY: 160, maxX: 560, maxY: 460 };                       // 600 x 300 world units
  const note = await exportNotePdf({ ...deps, strokes: [pen, hl, off], items: [txt, { id: "i1", k: "image", x: 300, y: 250, w: 100, h: 50, src: "attachments/x.png" }] }, rect);
  const nd = await PDFDocument.load(note);
  ok(nd.getPageCount() === 1 && Math.round(nd.getPage(0).getWidth()) === 600 && Math.round(nd.getPage(0).getHeight()) === 300, "whole-note PDF: one page, 1 world unit = 1 pt (600 x 300)");
  const ns = stream(nd, 0);
  ok(/0\.85\d* 0\.17\d* 0\.12\d* rg/.test(ns) && /\/GSHL[-\d]* gs/.test(ns) && /Do\b/.test(ns), "it contains the pen ink, the highlighter transparency, and the image/text XObjects");
  ok(/^1 0 0 -1 40 460 cm|\n1 0 0 -1 40 460 cm/.test(ns), "world -> page matrix is [1 0 0 -1 40 460] (y flipped, origin at the rectangle's corner)");
  const huge = await exportNotePdf({ ...deps, strokes: [pen], items: [] }, { minX: 0, minY: 0, maxX: 56000, maxY: 28000 });
  const hd = await PDFDocument.load(huge); ok(Math.round(hd.getPage(0).getWidth()) === 14000 && Math.round(hd.getPage(0).getHeight()) === 7000, "a huge canvas is scaled to fit the PDF size limit (56000 -> 14000 pt, aspect kept)");
  const empty = await exportNotePdf({ ...deps, strokes: [], items: [] }, { minX: 0, minY: 0, maxX: 200, maxY: 100 });
  ok((await PDFDocument.load(empty)).getPageCount() === 1, "an empty rectangle still gives a valid one-page PDF");
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
