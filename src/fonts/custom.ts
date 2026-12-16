import type { VaultAdapter } from "../vault/adapter";
import type { FontInfo } from "./pack";
import { setCustomFonts } from "./registry";

export const DIR = ".pennotes/fonts", META = ".pennotes/fonts.json", MAX_FONTS = 40, MAX_BYTES = 8_000_000;
export const ID_RE = /^font-[a-f0-9]{12}$/;
export const EXTS = ["ttf", "otf", "woff", "woff2"];
interface Meta { id: string; name: string; ext: string }
export const newId = () => "font-" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
export const fontName = (file: string) => file.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim().slice(0, 60) || "My font";
/** The list as read from disk: anything unusable is dropped. */
export function normalizeFontMeta(raw: unknown): Meta[] {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  const out: Meta[] = [], seen = new Set<string>();
  for (const it of items) {
    const m = it as Record<string, unknown> | null;
    if (!m || typeof m.id !== "string" || !ID_RE.test(m.id) || seen.has(m.id) || typeof m.ext !== "string" || !EXTS.includes(m.ext)) continue;
    seen.add(m.id); out.push({ id: m.id, ext: m.ext, name: typeof m.name === "string" && m.name.trim() ? m.name.trim().slice(0, 60) : "My font" });
    if (out.length >= MAX_FONTS) break;
  }
  return out;
}

let fs: VaultAdapter | null = null;
let metas: Meta[] = [];
const publish = () => setCustomFonts(metas.map((m): FontInfo => ({ id: m.id, name: m.name, custom: true })), async (id) => {
  const m = metas.find((x) => x.id === id);
  if (!fs || !m) return null;
  try { return { bytes: await fs.readBytes(`${DIR}/${m.id}.${m.ext}`) }; } catch { return null; }
});
const save = () => fs!.write(META, JSON.stringify({ version: 1, items: metas }));

export function setFontVault(adapter: VaultAdapter | null) { fs = adapter; metas = []; publish(); if (adapter) void loadCustomFonts(); }
export async function loadCustomFonts() {
  const a = fs;
  if (!a) return;
  let list: Meta[] = [];
  try { list = normalizeFontMeta(JSON.parse(await a.read(META))); } catch { /* none yet */ }
  if (fs === a) { metas = list; publish(); }
}
/** Add a font file (.ttf .otf .woff .woff2). The file is checked by loading it as a font. */
export async function addCustomFont(file: File): Promise<FontInfo> {
  const a = fs;
  if (!a) throw new Error("Open a notes folder first.");
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  if (!EXTS.includes(ext)) throw new Error("Use a .ttf, .otf, .woff or .woff2 font file.");
  if (metas.length >= MAX_FONTS) throw new Error(`You can keep up to ${MAX_FONTS} added fonts. Delete one first.`);
  if (file.size > MAX_BYTES) throw new Error("That font file is larger than 8 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  try { await new FontFace("pn-check", bytes.buffer.slice(0) as ArrayBuffer).load(); } catch { throw new Error("That file is not a font this app can read."); }
  const meta: Meta = { id: newId(), name: fontName(file.name), ext };
  await a.mkdir(DIR); await a.writeBytes(`${DIR}/${meta.id}.${ext}`, bytes);
  metas = [...metas, meta]; await save(); publish();
  return { id: meta.id, name: meta.name, custom: true };
}
export async function renameCustomFont(id: string, name: string) { const n = name.trim().slice(0, 60); if (!fs || !n) return; metas = metas.map((m) => (m.id === id ? { ...m, name: n } : m)); await save(); publish(); }
/** Text that used it falls back to the normal font. */
export async function removeCustomFont(id: string) {
  const m = metas.find((x) => x.id === id);
  if (!fs || !m) return;
  metas = metas.filter((x) => x.id !== id); await save(); publish();
  try { await fs.remove(`${DIR}/${m.id}.${m.ext}`); } catch { /* gone */ }
}
