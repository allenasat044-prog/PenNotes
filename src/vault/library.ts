import type { VaultAdapter } from "./adapter";
import type { Item } from "./types";
import { NOTE_EXT, journalPath } from "./paths";

const INDEX = ".pennotes/index.json"; // hidden (the tree skips dot-names); rebuilt from the notes if lost, except tags/favorites/colours
const MAX_TEXT = 100_000;

export interface NoteMeta { id: string; path: string; title: string; tags: string[]; favorite: boolean; updatedAt: number; text: string; sig: string; refs?: string[] }
export interface FolderMeta { color?: string }
interface IndexFile { version: 1; notes: NoteMeta[]; folders: Record<string, FolderMeta> }

const titleOf = (p: string) => p.slice(p.lastIndexOf("/") + 1, -NOTE_EXT.length);
const yieldUI = () => new Promise<void>((r) => setTimeout(r, 0));

/** Attachment files in `attachments/` that no note refers to (the leftovers of deleted images, PDFs, recordings and notes). */
export function findOrphans(used: Set<string>, files: string[]): string[] {
  return files.filter((f) => !f.endsWith(".tmp") && !used.has("attachments/" + f));
}

/** The note's id, all of its typed text and every attachment it uses (snapshot + un-compacted journal). Strokes are not decoded. */
export async function readSummary(fs: VaultAdapter, path: string): Promise<{ id: string; text: string; refs: string[] } | null> {
  try {
    const raw = JSON.parse(await fs.read(path));
    const items = new Map<string, Item>();
    const recs = new Map<string, string>(); // recording id -> file
    for (const it of raw.pages?.[0]?.items ?? []) items.set(it.id, it);
    for (const r of raw.pages?.[0]?.recordings ?? []) recs.set(r.id, r.src);
    const jp = journalPath(path);
    if (await fs.exists(jp)) {
      for (const ln of (await fs.read(jp)).split("\n")) {
        if (!ln) continue;
        let j: { q?: number; ia?: Item[]; ir?: string[]; ra?: { id: string; src: string }[]; rr?: string[] };
        try { j = JSON.parse(ln); } catch { break; } // torn tail
        if (typeof j.q !== "number" || j.q <= (raw.seq ?? 0)) continue;
        for (const id of j.ir ?? []) items.delete(id);
        for (const it of j.ia ?? []) items.set(it.id, it);
        for (const id of j.rr ?? []) recs.delete(id);
        for (const r of j.ra ?? []) recs.set(r.id, r.src);
      }
    }
    const text = [...items.values()].filter((i) => i.k === "text").map((i) => (i as { text: string }).text).join("\n").slice(0, MAX_TEXT);
    const refs = new Set<string>(recs.values());
    for (const i of items.values()) if (i.k === "image" || i.k === "pdf") refs.add(i.src);
    return typeof raw.id === "string" ? { id: raw.id, text, refs: [...refs] } : null;
  } catch { return null; }
}

/** Vault-level library: tags, favourites, folder colours, and a search index of every note's title + typed text. */
export class LibraryIndex {
  notes = new Map<string, NoteMeta>(); // by path
  folders: Record<string, FolderMeta> = {};
  syncing: { done: number; total: number } | null = null;
  unreadable = new Set<string>(); // notes whose content could not be read in the last sync (cleanup refuses to run while any exist)
  private subs = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private dirty = false;
  constructor(private fs: VaultAdapter) {}

  subscribe(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  private emit() { this.subs.forEach((f) => f()); }

  async load() {
    try {
      const j = JSON.parse(await this.fs.read(INDEX)) as IndexFile;
      if (j.version === 1) { for (const n of j.notes) { if (!n.refs) n.sig = ""; this.notes.set(n.path, n); } this.folders = j.folders ?? {}; } // older index without refs: re-read once
    } catch { /* first run or unreadable: rebuilt by sync() */ }
    this.emit();
  }
  private touch() { this.dirty = true; clearTimeout(this.timer); this.timer = setTimeout(() => { this.flush().catch(() => {}); }, 600); this.emit(); }
  async flush() {
    clearTimeout(this.timer);
    if (!this.dirty) return;
    this.dirty = false;
    const j: IndexFile = { version: 1, notes: [...this.notes.values()], folders: this.folders };
    await this.fs.write(INDEX, JSON.stringify(j));
  }

  private async sig(path: string) {
    const [s, j] = await Promise.all([this.fs.stat(path), this.fs.stat(journalPath(path))]);
    return { sig: `${s?.size}:${Math.round(s?.mtimeMs ?? 0)}:${j?.size ?? 0}:${Math.round(j?.mtimeMs ?? 0)}`, at: Math.max(s?.mtimeMs ?? 0, j?.mtimeMs ?? 0) };
  }
  private async index(path: string, prev?: NoteMeta, force = false): Promise<boolean> {
    const { sig, at } = await this.sig(path);
    if (!force && prev && prev.sig === sig) return false;
    const sum = await readSummary(this.fs, path);
    if (!sum) { this.unreadable.add(path); return false; }
    this.unreadable.delete(path);
    this.notes.set(path, { id: sum.id, path, title: titleOf(path), tags: prev?.tags ?? [], favorite: prev?.favorite ?? false, updatedAt: at, text: sum.text, sig, refs: sum.refs });
    return true;
  }

  /** Bring the index in line with the notes on disk (incremental: unchanged notes are skipped by size+mtime). */
  async sync(paths: string[]) {
    const current = new Set(paths);
    this.unreadable.clear();
    const orphans = [...this.notes.values()].filter((n) => !current.has(n.path)); // moved/deleted outside the app?
    const byId = new Map(orphans.map((n) => [n.id, n]));
    this.syncing = { done: 0, total: paths.length }; this.emit();
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      let prev = this.notes.get(p);
      if (!prev) { // new path: is it a known note that was moved?
        const raw = await readSummary(this.fs, p);
        const moved = raw && byId.get(raw.id);
        if (moved) { prev = { ...moved, path: p, title: titleOf(p), sig: "" }; byId.delete(moved.id); this.notes.delete(moved.path); this.notes.set(p, prev); }
      }
      await this.index(p, prev);
      if (i % 8 === 7) { this.syncing = { done: i + 1, total: paths.length }; this.emit(); await yieldUI(); }
    }
    for (const n of [...this.notes.values()]) if (!current.has(n.path)) this.notes.delete(n.path);
    this.syncing = null; this.touch();
  }
  /** Re-read one note (after creating it or closing it). */
  async refreshPath(path: string) { await this.index(path, this.notes.get(path), true); this.touch(); }

  // --- edits ---
  moved(from: string, to: string) {
    for (const [p, n] of [...this.notes]) {
      if (p === from || p.startsWith(from + "/")) { const np = to + p.slice(from.length); this.notes.delete(p); this.notes.set(np, { ...n, path: np, title: titleOf(np) }); }
    }
    for (const p of Object.keys(this.folders)) if (p === from || p.startsWith(from + "/")) { this.folders[to + p.slice(from.length)] = this.folders[p]; delete this.folders[p]; }
    this.touch();
  }
  removed(path: string) {
    for (const p of [...this.notes.keys()]) if (p === path || p.startsWith(path + "/")) this.notes.delete(p);
    for (const p of Object.keys(this.folders)) if (p === path || p.startsWith(path + "/")) delete this.folders[p];
    this.touch();
  }
  setTags(path: string, raw: string[]) {
    const n = this.notes.get(path); if (!n) return;
    const seen = new Set<string>(); const tags: string[] = [];
    for (const t of raw.map((x) => x.trim().replace(/^#/, "").slice(0, 30)).filter(Boolean)) { const k = t.toLowerCase(); if (!seen.has(k)) { seen.add(k); tags.push(t); } }
    n.tags = tags; this.touch();
  }
  toggleFavorite(path: string) { const n = this.notes.get(path); if (n) { n.favorite = !n.favorite; this.touch(); } }
  setFolderColor(path: string, color: string | null) { if (color) this.folders[path] = { ...this.folders[path], color }; else delete this.folders[path]; this.touch(); }
  allTags(): [string, number][] {
    const m = new Map<string, { label: string; n: number }>();
    for (const n of this.notes.values()) for (const t of n.tags) { const k = t.toLowerCase(), e = m.get(k); if (e) e.n++; else m.set(k, { label: t, n: 1 }); }
    return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).map((e) => [e.label, e.n]);
  }
}
