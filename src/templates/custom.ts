import type { VaultAdapter } from "../vault/adapter";
import { setCustomTemplates, type TemplateInfo } from "./catalog";
import { setCustomArtLoader } from "./artwork";
import { THUMBS } from "./thumbs";
import { THUMBS_PACK } from "./thumbs-pack";
import { ART_W, DIR, MAX_CUSTOM, MAX_FILE, META, THUMB_W, analyze, cleanName, newId, normalizeMeta, pageHeightFor, toInfo, type CustomMeta } from "./customPure";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

let fs: VaultAdapter | null = null;
let metas: CustomMeta[] = [];
const thumbs = new Map<string, string>();
let pdfLib: Promise<typeof import("pdfjs-dist")> | null = null;
const loadPdf = () => (pdfLib ??= import("pdfjs-dist").then((m) => { m.GlobalWorkerOptions.workerSrc = workerUrl; return m; }));

/** Thumbnail of any template (built in or yours) as a data URL; "" if there is none. */
export const thumbOf = (id: string) => THUMBS[id] ?? THUMBS_PACK[id] ?? thumbs.get(id) ?? "";

const b64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const publish = () => setCustomTemplates(metas.map(toInfo));
const save = () => fs!.write(META, JSON.stringify({ version: 1, items: metas }));

/** Call with the vault's adapter when a vault is opened (null when it closes). */
export function setCustomVault(adapter: VaultAdapter | null) {
  fs = adapter; metas = []; thumbs.clear(); publish();
  setCustomArtLoader(adapter ? async (id) => { try { return await adapter.readBytes(`${DIR}/${id}.png`); } catch { return null; } } : null);
  if (adapter) void loadCustomTemplates();
}
export async function loadCustomTemplates() {
  const a = fs;
  if (!a) return;
  let list: CustomMeta[] = [];
  try { list = normalizeMeta(JSON.parse(await a.read(META))); } catch { /* no templates yet, or a damaged list: start empty */ }
  const t = new Map<string, string>();
  for (const m of list) { try { t.set(m.id, `data:image/png;base64,${b64(await a.readBytes(`${DIR}/${m.id}.thumb.png`))}`); } catch { /* picture shows on plain paper colour */ } }
  if (fs !== a) return; // the vault changed meanwhile
  metas = list; thumbs.clear(); t.forEach((v, k) => thumbs.set(k, v)); publish();
}

const canvasBytes = (cv: HTMLCanvasElement) => new Promise<Uint8Array>((res, rej) => cv.toBlob((b) => (b ? b.arrayBuffer().then((x) => res(new Uint8Array(x))) : rej(new Error("Could not make the picture."))), "image/png"));

/** Add a template from a PDF (first page) or a picture (PNG, JPEG, WebP...). The page takes the proportions of the file. */
export async function addCustomTemplate(file: File): Promise<TemplateInfo> {
  const a = fs;
  if (!a) throw new Error("Open a notes folder first.");
  if (metas.length >= MAX_CUSTOM) throw new Error(`You can keep up to ${MAX_CUSTOM} templates. Delete one first.`);
  if (file.size > MAX_FILE) throw new Error("That file is larger than 40 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isPdf = new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
  let src: CanvasImageSource, sw: number, sh: number, close = () => {};
  if (isPdf) {
    const lib = await loadPdf(), task = lib.getDocument({ data: bytes.slice() }), doc = await task.promise, page = await doc.getPage(1);
    const v0 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: ART_W / v0.width });
    const cv = document.createElement("canvas"); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    await page.render({ canvas: cv, canvasContext: cv.getContext("2d")!, viewport: vp, background: "rgb(255,255,255)" }).promise;
    page.cleanup(); void task.destroy();
    src = cv; sw = cv.width; sh = cv.height;
  } else {
    let bmp: ImageBitmap;
    try { bmp = await createImageBitmap(new Blob([bytes as BlobPart])); } catch { throw new Error("That file is not a PDF or a picture this app can read."); }
    src = bmp; sw = bmp.width; sh = bmp.height; close = () => bmp.close();
  }
  try {
    const h = pageHeightFor(sw, sh);
    if (h === null) throw new Error("The proportions of that page are too extreme to use as a template.");
    const cv = document.createElement("canvas"); cv.width = ART_W; cv.height = Math.round(ART_W * sh / sw);
    const ctx = cv.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height); ctx.imageSmoothingQuality = "high"; ctx.drawImage(src, 0, 0, cv.width, cv.height);
    const small = document.createElement("canvas"); small.width = 160; small.height = Math.max(1, Math.round(160 * sh / sw));
    const sctx = small.getContext("2d", { willReadFrequently: true })!; sctx.drawImage(cv, 0, 0, small.width, small.height);
    const { paper, dark } = analyze(sctx.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
    const th = document.createElement("canvas"); th.width = THUMB_W; th.height = Math.max(1, Math.round(THUMB_W * sh / sw));
    const tctx = th.getContext("2d")!; tctx.imageSmoothingQuality = "high"; tctx.drawImage(cv, 0, 0, th.width, th.height);
    const id = newId(), meta: CustomMeta = { id, name: cleanName(file.name), h, dark, paper };
    await a.mkdir(DIR);
    await a.writeBytes(`${DIR}/${id}.png`, await canvasBytes(cv));
    await a.writeBytes(`${DIR}/${id}.thumb.png`, await canvasBytes(th));
    metas = [...metas, meta]; await save();
    thumbs.set(id, th.toDataURL("image/png")); publish();
    return toInfo(meta);
  } finally { close(); }
}
export async function renameCustomTemplate(id: string, name: string) {
  const n = name.trim().slice(0, 60);
  if (!fs || !n) return;
  metas = metas.map((m) => (m.id === id ? { ...m, name: n } : m)); await save(); publish();
}
/** Notes that used it keep their page size and show a plain page. */
export async function removeCustomTemplate(id: string) {
  if (!fs) return;
  metas = metas.filter((m) => m.id !== id); thumbs.delete(id); await save(); publish();
  for (const f of [`${DIR}/${id}.png`, `${DIR}/${id}.thumb.png`]) { try { await fs.remove(f); } catch { /* already gone */ } }
}
