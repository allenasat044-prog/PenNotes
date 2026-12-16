import { PDFDocument, pushGraphicsState, popGraphicsState, concatTransformationMatrix, rectangle, clip, endPath, moveTo, lineTo, appendBezierCurve, closePath, fill, setFillingRgbColor, setGraphicsState, drawObject, type PDFOperator, type PDFPage } from "pdf-lib";
import type { ImageItem, Item, PdfPageItem, ShapeItem, Stroke, TextItem } from "../vault/types";
import { strokeBounds, intersects, type Rect } from "../ink/bounds";
import { HL_ALPHA } from "../ink/render";
import { penStyle, strokeShape } from "../ink/penStyles";
import { itemBounds, rasterBounds, type Measure } from "../ink/items";
import { sniffImage } from "../vault/media";
import { PAGE_H, PAGE_W, pageRect } from "../templates/pages";

export interface ExportDeps {
  strokes: Stroke[]; items: Item[];
  pdfBytes(src: string): Promise<Uint8Array>;
  imageBytes(src: string): Promise<Uint8Array>;
  /** Text boxes are rasterised (keeps any Unicode and looks identical to the screen). */
  rasterizeText(item: TextItem | ShapeItem): Promise<Uint8Array>; // text and sketch shapes are drawn to a picture
  /** Convert gif/webp (unsupported by PDF) to PNG. */
  toPng(bytes: Uint8Array): Promise<Uint8Array>;
  /** Text metrics; defaults to the browser canvas (tests inject a fake). */
  measure?: Measure;
}
type M6 = [number, number, number, number, number, number];

/** World -> PDF user space for one placed page. World is y-down; the page's visual space is y-down too (rotation applied). */
export function pageMatrix(rot: number, W: number, H: number, ox: number, oy: number, ix: number, iy: number, s: number): M6 {
  const r = ((Math.round(rot / 90) * 90) % 360 + 360) % 360;
  const [a, b, c, d, e, f]: M6 = r === 0 ? [1, 0, 0, -1, ox, oy + H] : r === 90 ? [0, 1, 1, 0, ox, oy] : r === 180 ? [-1, 0, 0, 1, ox + W, oy] : [0, -1, -1, 0, ox + W, oy + H];
  return [a * s, b * s, c * s, d * s, e - s * (a * ix + c * iy), f - s * (b * ix + d * iy)];
}
export const applyM = (m: M6, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

const rgb = (hex: string): [number, number, number] => { const n = parseInt(hex.replace("#", ""), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Same midpoint-smoothed quadratic chain the canvas draws, as cubic Béziers. */
function outlineOps(p: number[][]): PDFOperator[] {
  if (p.length < 4) return [];
  const ops: PDFOperator[] = [moveTo(p[0][0], p[0][1])];
  let cur = p[0];
  const quad = (c: number[], e: number[]) => {
    ops.push(appendBezierCurve(cur[0] + (2 / 3) * (c[0] - cur[0]), cur[1] + (2 / 3) * (c[1] - cur[1]), e[0] + (2 / 3) * (c[0] - e[0]), e[1] + (2 / 3) * (c[1] - e[1]), e[0], e[1]));
    cur = e;
  };
  quad(p[1], mid(p[1], p[2]));
  for (let i = 2; i < p.length - 1; i++) quad(p[i], mid(p[i], p[i + 1]));
  ops.push(closePath(), fill());
  return ops;
}

/** Straight-edged polygon (flat-nib pens). */
function polygonOps(p: number[][]): PDFOperator[] {
  if (p.length < 3) return [];
  return [moveTo(p[0][0], p[0][1]), ...p.slice(1).map((q) => lineTo(q[0], q[1])), closePath(), fill()];
}

interface Layer { out: PDFDocument; d: ExportDeps; strokes: Stroke[]; overlay: Item[]; embed(key: string, get: () => Promise<{ bytes: Uint8Array; kind: "png" | "jpg" }>): Promise<import("pdf-lib").PDFImage> }
function makeLayer(out: PDFDocument, d: ExportDeps): Layer {
  const embedded = new Map<string, import("pdf-lib").PDFImage>();
  return {
    out, d,
    strokes: [...d.strokes].sort((a, b) => Number(b.tool === "highlighter") - Number(a.tool === "highlighter")), // highlighters under pens (stable)
    overlay: d.items.filter((i) => i.k !== "pdf"),
    async embed(key, get) {
      let img = embedded.get(key);
      if (!img) { const { bytes, kind } = await get(); img = kind === "png" ? await out.embedPng(bytes) : await out.embedJpg(bytes); embedded.set(key, img); }
      return img;
    },
  };
}

/** Draw images, text and ink onto `target`, clipped to `view` (world rect), through the world->page matrix `m`. */
async function drawLayer(L: Layer, target: PDFPage, m: M6, view: Rect) {
  const { d, out } = L;
  const ops: PDFOperator[] = [pushGraphicsState(), concatTransformationMatrix(...m), rectangle(view.minX, view.minY, view.maxX - view.minX, view.maxY - view.minY), clip(), endPath()];
  for (const o of L.overlay) { // images and text (under the ink)
    if (!intersects(rasterBounds(o, d.measure), view)) continue;
    const img = o.k === "image"
      ? await L.embed(o.src, async () => { const b = await d.imageBytes((o as ImageItem).src); const k = sniffImage(b); return k === "png" || k === "jpg" ? { bytes: b, kind: k } : { bytes: await d.toPng(b), kind: "png" as const }; })
      : await L.embed("item:" + o.id + ":" + JSON.stringify(o), async () => ({ bytes: await d.rasterizeText(o as TextItem | ShapeItem), kind: "png" as const }));
    const name = target.node.newXObject("Img", img.ref), b = rasterBounds(o, d.measure);
    ops.push(pushGraphicsState(), concatTransformationMatrix(b.maxX - b.minX, 0, 0, -(b.maxY - b.minY), b.minX, b.maxY), drawObject(name), popGraphicsState());
  }
  const alphas = new Map<number, ReturnType<typeof target.node.newExtGState>>();
  const alphaState = (a: number) => { let n = alphas.get(a); if (!n) { n = target.node.newExtGState(a === HL_ALPHA ? "GSHL" : "GSA" + Math.round(a * 100), out.context.obj({ Type: "ExtGState", ca: a, CA: a })); alphas.set(a, n); } return n; };
  for (const st of L.strokes) { // ink
    if (!intersects(strokeBounds(st), view)) continue;
    const sh = strokeShape(st, true), poly = sh.smooth ? sh.polys.flatMap(outlineOps) : sh.polys.flatMap(polygonOps);
    if (!poly.length) continue;
    const alpha = st.tool === "highlighter" ? HL_ALPHA : penStyle(st.style).alpha; // pencil grain is screen/PNG only: the PDF gets a flat soft ink
    ops.push(pushGraphicsState());
    if (alpha < 1) ops.push(setGraphicsState(alphaState(alpha)));
    ops.push(setFillingRgbColor(...rgb(st.color)), ...poly, popGraphicsState());
  }
  ops.push(popGraphicsState());
  target.pushOperators(...ops);
}

/** A note WITHOUT imported PDF pages: everything inside `rect` on one page (1 world unit = 1 pt, scaled down only if the page would exceed the PDF size limit). Ink stays vector. */
export async function exportNotePdf(d: ExportDeps, rect: Rect): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const w = rect.maxX - rect.minX, h = rect.maxY - rect.minY, s = Math.min(1, 14000 / Math.max(w, h));
  const page = out.addPage([w * s, h * s]);
  await drawLayer(makeLayer(out, d), page, [s, 0, 0, -s, -rect.minX * s, h * s + rect.minY * s], rect);
  return out.save();
}

/** The note's PDF pages, each with its ink, images and text drawn on top. Ink stays vector. */
export async function exportAnnotatedPdf(d: ExportDeps): Promise<Uint8Array> {
  const pages = d.items.filter((i): i is PdfPageItem => i.k === "pdf");
  if (!pages.length) throw new Error("This note has no PDF pages to export.");
  // keep document order (first appearance), pages ascending within a document
  const docOrder = [...new Set(pages.map((p) => p.doc))];
  pages.sort((a, b) => docOrder.indexOf(a.doc) - docOrder.indexOf(b.doc) || a.page - b.page);

  const out = await PDFDocument.create();
  const sources = new Map<string, PDFDocument>();
  const copied = new Map<string, import("pdf-lib").PDFPage>();
  for (const src of [...new Set(pages.map((p) => p.src))]) {
    const doc = await PDFDocument.load(await d.pdfBytes(src), { ignoreEncryption: true });
    sources.set(src, doc);
    const wanted = [...new Set(pages.filter((p) => p.src === src).map((p) => p.page))].sort((a, b) => a - b);
    const cp = await out.copyPages(doc, wanted.map((n) => n - 1)); // one call per source so shared resources are not duplicated
    wanted.forEach((n, k) => copied.set(`${src}#${n}`, cp[k]));
  }

  const L = makeLayer(out, d);
  for (const it of pages) {
    const page: PDFPage = copied.get(`${it.src}#${it.page}`)!;
    // a page that appears twice in the note needs its own copy
    const target = out.getPages().includes(page) ? out.addPage(await cloneOf(out, sources.get(it.src)!, it.page)) : out.addPage(page);
    const box = target.getCropBox(), rot = target.getRotation().angle;
    const rotated = Math.round(rot / 90) % 2 !== 0;
    const sc = (rotated ? box.height : box.width) / it.w;
    await drawLayer(L, target, pageMatrix(rot, box.width, box.height, box.x, box.y, it.x, it.y, sc), { minX: it.x, minY: it.y, maxX: it.x + it.w, maxY: it.y + it.h });
  }
  return out.save();
}

async function cloneOf(out: PDFDocument, src: PDFDocument, pageNo: number) {
  return (await out.copyPages(src, [pageNo - 1]))[0];
}

/** A note on template pages: one A4 sheet per page, the template picture as background, ink/images/text on top (ink stays vector). */
export async function exportTemplatePdf(d: ExportDeps, pageCount: number, art: Uint8Array, pageH = PAGE_H): Promise<Uint8Array> {
  const out = await PDFDocument.create(), L = makeLayer(out, d), bg = art[0] === 0xff && art[1] === 0xd8 ? await out.embedJpg(art) : await out.embedPng(art); // the template picture is a PNG or a JPEG
  const s = 595.276 / PAGE_W, pw = PAGE_W * s, ph = pageH * s;
  for (let i = 0; i < pageCount; i++) {
    const r = pageRect(i, pageH), page = out.addPage([pw, ph]);
    page.drawImage(bg, { x: 0, y: 0, width: pw, height: ph });
    await drawLayer(L, page, [s, 0, 0, -s, -r.minX * s, r.maxY * s], r);
  }
  return out.save();
}
