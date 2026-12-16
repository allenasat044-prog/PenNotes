import type { VaultAdapter } from "../vault/adapter";
import { setCustomBrushes, CUSTOM_PACK, type BrushInfo } from "./registry";
import { openAbr } from "./abr";
import { MAX_CUSTOM, MAX_SIDE, cropMask, downscaleMask, fitSize, imageToMask, maskBounds, newId, normalizeBrushMeta, type BrushMeta } from "./tipPure";

const DIR = ".pennotes/brushes", META = ".pennotes/brushes.json", MAX_FILE = 400_000_000;
let fs: VaultAdapter | null = null;
let metas: BrushMeta[] = [];
const toInfo = (m: BrushMeta): BrushInfo => ({ id: m.id, name: m.name, pack: CUSTOM_PACK, w: m.w, h: m.h, custom: true });
const publish = () => setCustomBrushes(metas.map(toInfo), async (id) => { if (!fs) return null; try { return await fs.readBytes(`${DIR}/${id}.png`); } catch { return null; } });
const save = () => fs!.write(META, JSON.stringify({ version: 1, items: metas }));

export function setBrushVault(adapter: VaultAdapter | null) { fs = adapter; metas = []; publish(); if (adapter) void loadCustomBrushes(); }
export async function loadCustomBrushes() {
  const a = fs;
  if (!a) return;
  let list: BrushMeta[] = [];
  try { list = normalizeBrushMeta(JSON.parse(await a.read(META))); } catch { /* none yet */ }
  if (fs === a) { metas = list; publish(); }
}

/** mask (1 byte per pixel) -> black PNG with that transparency, at most MAX_SIDE pixels on the long side (shrunk before it is drawn, so even a 5000 px tip is cheap). */
async function maskToPng(mask: Uint8Array, w: number, h: number): Promise<{ png: Uint8Array; w: number; h: number }> {
  const t = fitSize(w, h, MAX_SIDE), small = downscaleMask(mask, w, h, t.w, t.h);
  const cv = document.createElement("canvas"); cv.width = t.w; cv.height = t.h;
  const img = new ImageData(t.w, t.h); for (let i = 0; i < small.length; i++) img.data[i * 4 + 3] = small[i];
  cv.getContext("2d")!.putImageData(img, 0, 0);
  const blob = await new Promise<Blob>((res, rej) => cv.toBlob((x) => (x ? res(x) : rej(new Error("Could not make the brush picture."))), "image/png"));
  return { png: new Uint8Array(await blob.arrayBuffer()), w: t.w, h: t.h };
}
async function addTip(mask: Uint8Array, w: number, h: number, name: string): Promise<boolean> {
  const b = maskBounds(mask, w, h);
  if (!b || !fs) return false;
  const c = cropMask(mask, w, b), p = await maskToPng(c.mask, c.w, c.h), id = newId();
  await fs.mkdir(DIR); await fs.writeBytes(`${DIR}/${id}.png`, p.png);
  metas.push({ id, name: name.slice(0, 60), w: p.w, h: p.h });
  return true;
}
const looksLikeAbr = (b: Uint8Array) => b.length > 12 && b[4] === 0x38 && b[5] === 0x42 && b[6] === 0x49 && b[7] === 0x4d;

/** Add brushes from a Photoshop brush file (.abr, every tip in it) or from a picture (PNG, JPG, WebP...). Returns how many were added. */
export async function addBrushes(file: File, onProgress: (done: number) => void = () => {}): Promise<{ added: number; skipped: number }> {
  if (!fs) throw new Error("Open a notes folder first.");
  if (file.size > MAX_FILE) throw new Error("That file is larger than 400 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer()), base = file.name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_]+/g, " ").trim() || "Brush";
  let added = 0, skipped = 0;
  const room = MAX_CUSTOM - metas.length;
  if (room <= 0) throw new Error(`You can keep up to ${MAX_CUSTOM} added brushes. Delete some first.`);
  try {
    if (looksLikeAbr(bytes) || /\.abr$/i.test(file.name)) {
      const r = openAbr(bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? (bytes.buffer as ArrayBuffer) : (bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)); // no second copy of a 300 MB file
      for (const t of r.tips) { // one tip at a time: a big pack has hundreds of huge pictures
        if (added >= room) { skipped++; continue; }
        if (await addTip(t.mask, t.w, t.h, t.name.startsWith("Brush ") ? `${base} ${added + 1}` : t.name)) added++; else skipped++;
        onProgress(added);
        if (added % 20 === 0) await new Promise((res) => setTimeout(res, 0)); // let the page breathe
      }
      skipped += r.skipped();
    } else {
      let bmp: ImageBitmap;
      try { bmp = await createImageBitmap(new Blob([bytes as BlobPart])); } catch { throw new Error("That file is not a brush file (.abr) or a picture this app can read."); }
      const f = fitSize(bmp.width, bmp.height, MAX_SIDE), cv = document.createElement("canvas"); cv.width = f.w; cv.height = f.h;
      const c = cv.getContext("2d", { willReadFrequently: true })!; c.drawImage(bmp, 0, 0, f.w, f.h); bmp.close();
      if (await addTip(imageToMask(c.getImageData(0, 0, f.w, f.h).data, f.w, f.h), f.w, f.h, base)) added++; else skipped++;
    }
  } finally { if (added) { await save(); publish(); } }
  if (!added) throw new Error("No usable brush was found in that file.");
  return { added, skipped };
}
export async function renameCustomBrush(id: string, name: string) { const n = name.trim().slice(0, 60); if (!fs || !n) return; metas = metas.map((m) => (m.id === id ? { ...m, name: n } : m)); await save(); publish(); }
export async function removeCustomBrush(id: string) { if (!fs) return; metas = metas.filter((m) => m.id !== id); await save(); publish(); try { await fs.remove(`${DIR}/${id}.png`); } catch { /* gone */ } }
