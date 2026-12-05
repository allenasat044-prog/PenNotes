import type { VaultAdapter } from "./adapter";
import type { PdfPageItem } from "./types";
import { sha16 } from "./media";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

type PdfLib = typeof import("pdfjs-dist");
type PdfDoc = import("pdfjs-dist").PDFDocumentProxy;
let lib: Promise<PdfLib> | null = null;
const loadLib = () => (lib ??= import("pdfjs-dist").then((m) => { m.GlobalWorkerOptions.workerSrc = workerUrl; return m; })); // loaded on first use only

const MAX_BYTES = 150_000_000, MAX_PX = 2560, MIN_PX = 256, BUDGET = 320_000_000, CONCURRENCY = 3;
const bucket = (px: number) => Math.min(MAX_PX, Math.max(MIN_PX, 2 ** Math.ceil(Math.log2(Math.max(px, 1)))));

/** PDF files live in attachments/<hash>.pdf. Pages are rendered by pdf.js on demand (visible pages only),
 *  at a power-of-two resolution that follows zoom, into an LRU bitmap cache. */
export class PdfStore {
  onUpdate: () => void = () => {};   // set by the canvas: repaint when a page finishes rendering
  onError: (m: string) => void = () => {};
  private docs = new Map<string, Promise<PdfDoc>>();
  private cache = new Map<string, { bmp: ImageBitmap; px: number; used: number; bytes: number }>();
  private pending = new Set<string>();
  private failed = new Set<string>();
  private queue: (() => Promise<void>)[] = [];
  private running = 0;
  private total = 0;
  private tick = 0;
  constructor(private fs: VaultAdapter) {}

  /** Validate and store; identical PDFs are stored once. Returns the vault-relative path. */
  async save(bytes: Uint8Array): Promise<string> {
    if (bytes.length > MAX_BYTES) throw new Error("That PDF is larger than 150 MB.");
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
    if (!head.includes("%PDF-")) throw new Error("That file isn't a PDF.");
    const src = `attachments/${await sha16(bytes)}.pdf`;
    if (!(await this.fs.exists(src))) await this.fs.writeBytes(src, bytes); // written before any journal line references it
    return src;
  }
  bytesOf(src: string) { return this.fs.readBytes(src); }

  private doc(src: string): Promise<PdfDoc> {
    let p = this.docs.get(src);
    if (!p) {
      p = (async () => {
        const [pdfjs, bytes] = await Promise.all([loadLib(), this.fs.readBytes(src)]);
        return pdfjs.getDocument({ data: bytes.slice() }).promise; // pdf.js takes ownership of the buffer, so give it a copy
      })();
      p.catch(() => this.docs.delete(src));
      this.docs.set(src, p);
    }
    return p;
  }
  /** Visual size (rotation applied) of every page at scale 1, in PDF points. */
  async layout(src: string): Promise<{ w: number; h: number }[]> {
    let doc: PdfDoc;
    try { doc = await this.doc(src); } catch (e) { throw new Error(/password/i.test(String(e)) ? "This PDF is password-protected." : "Couldn't open this PDF."); }
    const out: { w: number; h: number }[] = [];
    for (let n = 1; n <= doc.numPages; n++) { const v = (await doc.getPage(n)).getViewport({ scale: 1 }); out.push({ w: v.width, h: v.height }); }
    return out;
  }

  /** Best bitmap available right now (maybe lower resolution); starts a sharper render if needed. */
  bitmap(item: PdfPageItem, pxWidth: number): ImageBitmap | null {
    const key = `${item.src}#${item.page}`, want = bucket(pxWidth), e = this.cache.get(key);
    if (e) e.used = ++this.tick;
    const job = `${key}@${want}`;
    if ((!e || e.px < want) && !this.pending.has(job) && !this.failed.has(key)) {
      this.pending.add(job);
      this.queue.push(async () => {
        try { await this.render(item, want, key); }
        catch (err) { this.failed.add(key); this.onError("Couldn't draw a PDF page: " + (err instanceof Error ? err.message : String(err))); }
        finally { this.pending.delete(job); }
      });
      this.pump();
    }
    return e?.bmp ?? null;
  }
  private pump() {
    while (this.running < CONCURRENCY && this.queue.length) {
      const job = this.queue.shift()!;
      this.running++;
      job().finally(() => { this.running--; this.pump(); });
    }
  }
  /** Render one page right now at `px` wide (for export). The caller owns, and must close(), the bitmap. */
  async renderPage(item: PdfPageItem, px: number): Promise<ImageBitmap> { return this.drawPage(item, Math.min(Math.max(px, MIN_PX), 4096)); }
  private async drawPage(item: PdfPageItem, px: number): Promise<ImageBitmap> {
    const doc = await this.doc(item.src), page = await doc.getPage(item.page);
    const scale = px / page.getViewport({ scale: 1 }).width, vp = page.getViewport({ scale });
    const cv = document.createElement("canvas");
    cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    await page.render({ canvas: cv, canvasContext: cv.getContext("2d")!, viewport: vp, background: "rgb(255,255,255)" }).promise;
    const bmp = await createImageBitmap(cv);
    page.cleanup();
    return bmp;
  }
  private async render(item: PdfPageItem, px: number, key: string) {
    const bmp = await this.drawPage(item, px);
    const old = this.cache.get(key);
    if (old) { this.total -= old.bytes; old.bmp.close(); }
    const bytes = bmp.width * bmp.height * 4;
    this.cache.set(key, { bmp, px, used: ++this.tick, bytes });
    this.total += bytes;
    while (this.total > BUDGET && this.cache.size > 1) { // evict least recently drawn
      let k = "", u = Infinity;
      for (const [kk, v] of this.cache) if (kk !== key && v.used < u) { u = v.used; k = kk; }
      if (!k) break;
      const v = this.cache.get(k)!; v.bmp.close(); this.total -= v.bytes; this.cache.delete(k);
    }
    this.onUpdate();
  }
  dispose() {
    for (const v of this.cache.values()) v.bmp.close();
    this.cache.clear(); this.queue.length = 0;
    for (const d of this.docs.values()) d.then((x) => x.loadingTask.destroy()).catch(() => {});
    this.docs.clear();
  }
}
