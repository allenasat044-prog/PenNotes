import { BRUSHES, BRUSH_PACKS, PACK_LOADERS, type BrushInfo } from "./pack";
export type { BrushInfo };

/** The brush library: 600+ built-in brush pictures (loaded one pack at a time) plus the ones you add. A brush is a picture used as a stamp, tinted with the pen colour. */
export const CUSTOM_PACK = "mine";
let custom: BrushInfo[] = [];
let customLoader: ((id: string) => Promise<Uint8Array | null>) | null = null;
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());
export const subscribeBrushes = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const allBrushes = (): BrushInfo[] => [...BRUSHES, ...custom];
export const brushInfo = (id: string) => allBrushes().find((b) => b.id === id);
export const brushPacks = () => (custom.length ? [...BRUSH_PACKS, { id: CUSTOM_PACK, label: "My brushes" }] : BRUSH_PACKS);
export function setCustomBrushes(list: BrushInfo[], loader: typeof customLoader) { custom = list; customLoader = loader; customBytes.clear(); for (const k of [...ready.keys()]) if (k.startsWith("brush-")) ready.delete(k); tints.clear(); urls.clear(); notify(); }

const packMaps = new Map<string, Promise<Record<string, string>>>();
const packMap = (pack: string) => { let p = packMaps.get(pack); if (!p) { p = PACK_LOADERS[pack]().then((m) => m.default); p.catch(() => packMaps.delete(pack)); packMaps.set(pack, p); } return p; };
const customBytes = new Map<string, Promise<Uint8Array | null>>();
const bytesOf = (id: string) => { let p = customBytes.get(id); if (!p) { p = customLoader ? customLoader(id) : Promise.resolve(null); customBytes.set(id, p); } return p; };

const urls = new Map<string, string>();
/** A picture address for showing the tip in the library (black on transparent). */
export async function tipUrl(id: string): Promise<string | null> {
  const known = urls.get(id); if (known) return known;
  const info = brushInfo(id); if (!info) return null;
  let u: string | null = null;
  if (info.custom) { const b = await bytesOf(id); if (b) u = URL.createObjectURL(new Blob([b as BlobPart], { type: "image/png" })); }
  else u = (await packMap(info.pack))[id] ?? null;
  if (u) urls.set(id, u);
  return u;
}
/** All pictures of a built-in pack at once (for the library grid). */
export const packUrls = (pack: string) => packMap(pack);

const ready = new Map<string, ImageBitmap>();
const loadingTips = new Map<string, Promise<void>>();
export function ensureTip(id: string): Promise<void> {
  if (ready.has(id) || typeof document === "undefined") return Promise.resolve();
  let p = loadingTips.get(id);
  if (!p) {
    p = (async () => {
      try {
        const u = await tipUrl(id); if (!u) return;
        const img = new Image(); img.src = u; await img.decode();
        ready.set(id, await createImageBitmap(img)); notify();
      } catch { /* the stamp shows a plain placeholder */ } finally { loadingTips.delete(id); }
    })();
    loadingTips.set(id, p);
  }
  return p;
}
export const ensureTips = (ids: Iterable<string>) => Promise.all([...new Set(ids)].map(ensureTip)).then(() => undefined);

const tints = new Map<string, HTMLCanvasElement>();
/** The brush picture painted in `color` (null while it is still loading; it repaints when ready). */
export function tipCanvas(id: string, color: string): HTMLCanvasElement | null {
  const bmp = ready.get(id);
  if (!bmp) { void ensureTip(id); return null; }
  const key = id + "|" + color;
  let cv = tints.get(key);
  if (!cv) {
    cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
    const c = cv.getContext("2d")!; c.drawImage(bmp, 0, 0); c.globalCompositeOperation = "source-in"; c.fillStyle = color; c.fillRect(0, 0, cv.width, cv.height);
    tints.set(key, cv);
    if (tints.size > 150) tints.delete(tints.keys().next().value as string);
  }
  return cv;
}
