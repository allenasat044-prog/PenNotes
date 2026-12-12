import { MAX_PAGE_H, MIN_PAGE_H, PAGE_H, PAGE_W } from "./pages";
import { CUSTOM_GROUP, type TemplateInfo } from "./catalog";

/** Templates the user adds live in the vault: .pennotes/templates.json (the list) and .pennotes/templates/<id>.png (+ .thumb.png). */
export interface CustomMeta { id: string; name: string; h: number; dark: boolean; paper: string }
export const DIR = ".pennotes/templates", META = ".pennotes/templates.json";
export const MAX_CUSTOM = 30, ART_W = 2382, THUMB_W = 240, MAX_FILE = 40_000_000;
export const ID_RE = /^custom-[a-f0-9]{12}$/;

export const newId = () => "custom-" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
export const cleanName = (file: string) => file.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "My template";

/** Read the list back from disk: anything unusable is dropped, never trusted. */
export function normalizeMeta(raw: unknown): CustomMeta[] {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  const out: CustomMeta[] = [], seen = new Set<string>();
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const m = it as Record<string, unknown>;
    if (typeof m.id !== "string" || !ID_RE.test(m.id) || seen.has(m.id)) continue;
    if (typeof m.h !== "number" || !Number.isFinite(m.h) || m.h < MIN_PAGE_H || m.h > MAX_PAGE_H) continue;
    seen.add(m.id);
    out.push({
      id: m.id, h: Math.round(m.h), dark: m.dark === true,
      name: typeof m.name === "string" && m.name.trim() ? m.name.trim().slice(0, 60) : "My template",
      paper: typeof m.paper === "string" && /^#[0-9a-f]{6}$/i.test(m.paper) ? m.paper.toLowerCase() : "#ffffff",
    });
    if (out.length >= MAX_CUSTOM) break;
  }
  return out;
}
export const toInfo = (m: CustomMeta): TemplateInfo => ({ id: m.id, name: m.name, group: CUSTOM_GROUP, dark: m.dark, paper: m.paper, h: m.h, custom: true });

/** Page height for a picture of w x h pixels (the page is 794 wide). null = the proportions are not usable for a page. */
export function pageHeightFor(w: number, h: number): number | null {
  if (!(w > 0) || !(h > 0)) return null;
  const ratio = h / w;
  if (ratio < MIN_PAGE_H / PAGE_W || ratio > MAX_PAGE_H / PAGE_W) return null;
  const ph = Math.round(PAGE_W * ratio);
  return Math.abs(ph - PAGE_H) <= 8 ? PAGE_H : Math.abs(ph - 1028) <= 16 ? 1028 : ph; // close to A4 = A4, close to US Letter = Letter (so templates of one paper size can be exchanged)
}

/** Paper colour (the most common colour) and whether the paper is dark, from RGBA pixels. */
export function analyze(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): { paper: string; dark: boolean } {
  const step = Math.max(1, Math.floor(Math.min(w, h) / 80)), buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  let lum = 0, count = 0;
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const i = (y * w + x) * 4, a = rgba[i + 3] / 255;
    const r = Math.round(rgba[i] * a + 255 * (1 - a)), g = Math.round(rgba[i + 1] * a + 255 * (1 - a)), b = Math.round(rgba[i + 2] * a + 255 * (1 - a));
    lum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; count++;
    const k = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4), e = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += r; e.g += g; e.b += b; buckets.set(k, e);
  }
  let best = { n: 0, r: 255, g: 255, b: 255 };
  for (const e of buckets.values()) if (e.n > best.n) best = e;
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, "0");
  const paper = best.n ? `#${hex(best.r / best.n)}${hex(best.g / best.n)}${hex(best.b / best.n)}` : "#ffffff";
  return { paper, dark: count > 0 && lum / count < 0.42 };
}
