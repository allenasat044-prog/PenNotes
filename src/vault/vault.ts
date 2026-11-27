import type { VaultAdapter } from "./adapter";
import type { NoteDoc, TreeNode } from "./types";

export const NOTE_EXT = ".note.json";
const HIDDEN_ROOT = new Set(["attachments"]); // reserved for Stage 6

export const cleanName = (s: string) => s.replace(/[\\/:*?"<>|]/g, "").trim().slice(0, 120);
const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const join = (a: string, b: string) => (a ? `${a}/${b}` : b);
const uid = () => crypto.randomUUID();

export function newNote(): NoteDoc {
  const now = Date.now();
  return { version: 1, id: uid(), createdAt: now, updatedAt: now, pages: [{ id: uid(), strokes: [] }] };
}

/** Note title = file name (without .note.json). One file per note. */
export class Vault {
  constructor(public fs: VaultAdapter) {}

  async tree(dir = ""): Promise<TreeNode[]> {
    const nodes: TreeNode[] = [];
    for (const e of await this.fs.list(dir)) {
      if (e.name.startsWith(".") || (!dir && HIDDEN_ROOT.has(e.name))) continue;
      const path = join(dir, e.name);
      if (e.kind === "directory") nodes.push({ name: e.name, path, kind: "folder", children: await this.tree(path) });
      else if (e.name.endsWith(NOTE_EXT)) nodes.push({ name: e.name.slice(0, -NOTE_EXT.length), path, kind: "note" });
    }
    return nodes.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1));
  }

  private async unique(dir: string, base: string, ext: string) {
    let name = cleanName(base) || "Untitled", n = 1, path = join(dir, name + ext);
    while (await this.fs.exists(path)) path = join(dir, `${name} ${++n}${ext}`);
    return path;
  }

  async createNote(dir: string, title = "Untitled") {
    const path = await this.unique(dir, title, NOTE_EXT);
    await this.fs.write(path, JSON.stringify(newNote()));
    return path;
  }
  async createFolder(dir: string, name = "New folder") {
    const path = await this.unique(dir, name, "");
    await this.fs.mkdir(path);
    return path;
  }
  async rename(path: string, newName: string, kind: "folder" | "note") {
    const name = cleanName(newName);
    if (!name) throw new Error("Name can't be empty.");
    const to = join(parentOf(path), name + (kind === "note" ? NOTE_EXT : ""));
    if (to !== path) await this.fs.move(path, to);
    return to;
  }
  async moveTo(path: string, destDir: string) {
    if (destDir === path || destDir.startsWith(path + "/")) throw new Error("Can't move a folder into itself.");
    const to = join(destDir, path.slice(path.lastIndexOf("/") + 1));
    if (to !== path) await this.fs.move(path, to);
    return to;
  }
  remove(path: string) { return this.fs.remove(path); }

  async loadNote(path: string): Promise<NoteDoc> {
    const doc = JSON.parse(await this.fs.read(path)) as NoteDoc;
    if (doc.version !== 1) throw new Error(`Unsupported note version ${doc.version}`);
    delete (doc as unknown as Record<string, unknown>).scratch; // Stage 1 leftover
    if (!doc.pages?.length) doc.pages = [{ id: uid(), strokes: [] }];
    doc.pages.forEach((p) => { if (!Array.isArray(p.strokes)) p.strokes = []; });
    return doc;
  }
  saveNote(path: string, doc: NoteDoc) { return this.fs.write(path, JSON.stringify(doc)); }
}
