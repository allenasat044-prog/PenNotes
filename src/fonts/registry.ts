import { FONTS, FONT_LOADERS, type FontInfo } from "./pack";

/** Fonts for text boxes: three built-in handwriting fonts plus the ones you add (stored in the notes folder). A text box remembers the font id; unknown ids fall back to the normal font. */
export const SYSTEM_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
let custom: FontInfo[] = [];
let epoch = 0;
const subs = new Set<() => void>();
const loading = new Map<string, Promise<void>>();
let customLoader: ((id: string) => Promise<{ bytes: Uint8Array } | null>) | null = null;

export const allFonts = (): FontInfo[] => [...FONTS, ...custom];
export const customFonts = () => custom;
export const fontInfo = (id?: string) => (id ? allFonts().find((f) => f.id === id) : undefined);
export const familyName = (id: string) => `pnfont-${id}`;
/** CSS font-family for a font id ("" / unknown = the normal font). */
export const familyFor = (id?: string) => (fontInfo(id) ? `"${familyName(id!)}", ${SYSTEM_FONT}` : SYSTEM_FONT);
/** Changes whenever a font finishes loading or the list changes, so cached text layouts know to measure again. */
export const fontEpoch = () => epoch;
export const subscribeFonts = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const changed = () => { epoch++; subs.forEach((f) => f()); };

export function setCustomFonts(list: FontInfo[], loader: typeof customLoader) { custom = list; customLoader = loader; for (const k of [...loading.keys()]) if (k.startsWith("font-")) loading.delete(k); changed(); }

/** Start loading a font (once). Resolves when it can be used; never rejects. */
export function loadFont(id: string): Promise<void> {
  if (typeof document === "undefined" || !fontInfo(id)) return Promise.resolve();
  let p = loading.get(id);
  if (!p) {
    p = (async () => {
      try {
        const builtin = FONT_LOADERS[id];
        const source: string | ArrayBuffer | null = builtin ? `url(${(await builtin()).default})` : await (async () => { const f = await customLoader?.(id); return f ? (f.bytes.buffer.slice(f.bytes.byteOffset, f.bytes.byteOffset + f.bytes.byteLength) as ArrayBuffer) : null; })();
        if (!source) return;
        const face = new FontFace(familyName(id), source);
        await face.load(); document.fonts.add(face);
        changed();
      } catch { /* the normal font is used */ }
    })();
    loading.set(id, p);
  }
  return p;
}
export const ensureFonts = (ids: Iterable<string | undefined>) => Promise.all([...new Set([...ids].filter((x): x is string => !!x))].map(loadFont)).then(() => undefined);
