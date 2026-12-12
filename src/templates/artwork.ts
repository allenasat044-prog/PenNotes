/** Page pictures, loaded on first use (each one becomes its own chunk). They are data URLs on purpose: a picture loaded from file:// would taint the export canvas, and the PDF export needs the PNG bytes. */
import { PACK_LOADERS } from "./pack";
const LOADERS: Record<string, () => Promise<{ default: string }>> = {
  ...PACK_LOADERS,
  "lined-white": () => import("./art/lined-white"),
  "college-blue": () => import("./art/college-blue"),
  "lined-yellow": () => import("./art/lined-yellow"),
  "lined-dark": () => import("./art/lined-dark"),
  "grid-white": () => import("./art/grid-white"),
  "grid-yellow": () => import("./art/grid-yellow"),
  "grid-dark": () => import("./art/grid-dark"),
  "legal-white": () => import("./art/legal-white"),
  "legal-yellow": () => import("./art/legal-yellow"),
  "legal-dark": () => import("./art/legal-dark"),
  "halloween-house": () => import("./art/halloween-house"),
  "halloween-ghosts": () => import("./art/halloween-ghosts"),
};
const FALLBACK = "lined-white";
/** Pictures of templates the user added come from the vault (set by custom.ts). */
let customLoader: ((id: string) => Promise<Uint8Array | null>) | null = null;
export const setCustomArtLoader = (f: typeof customLoader) => { customLoader = f; bitmaps.clear(); };
const isCustom = (id: string) => !LOADERS[id] && id.startsWith("custom-") && !!customLoader;
const urls = new Map<string, Promise<string>>();
const bitmaps = new Map<string, Promise<ImageBitmap>>();

const load = (id: string) => LOADERS[id] ?? LOADERS[FALLBACK];
const key = (id: string) => (LOADERS[id] ? id : FALLBACK);
export const artUrl = (id: string): Promise<string> => { const k = key(id); let p = urls.get(k); if (!p) { p = load(k)().then((m) => m.default); p.catch(() => urls.delete(k)); urls.set(k, p); } return p; };

/** Decoded page picture. At most 3 stay cached (each is about 32 MB); evicted ones are left to the garbage collector because a canvas may still be drawing with one. */
export function artBitmap(id: string): Promise<ImageBitmap> {
  if (isCustom(id)) {
    let q = bitmaps.get(id);
    if (!q) {
      q = (async () => { const b = await customLoader!(id); if (!b) throw new Error("template picture missing"); return createImageBitmap(new Blob([b as BlobPart], { type: "image/png" })); })();
      q.catch(() => bitmaps.delete(id)); bitmaps.set(id, q);
      while (bitmaps.size > 3) bitmaps.delete(bitmaps.keys().next().value as string);
    }
    return q;
  }
  const k = key(id);
  let p = bitmaps.get(k);
  if (p) { bitmaps.delete(k); bitmaps.set(k, p); return p; } // most recently used last
  p = (async () => {
    const img = new Image();
    img.src = await artUrl(k);
    await img.decode();
    return createImageBitmap(img);
  })();
  p.catch(() => bitmaps.delete(k));
  bitmaps.set(k, p);
  while (bitmaps.size > 3) bitmaps.delete(bitmaps.keys().next().value as string);
  return p;
}
/** The file bytes of a page picture, PNG or JPEG (for the PDF export). */
export async function artBytes(id: string): Promise<Uint8Array> {
  if (isCustom(id)) { const b = await customLoader!(id); if (b) return b; }
  const url = await artUrl(id), b64 = url.slice(url.indexOf(",") + 1), bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
