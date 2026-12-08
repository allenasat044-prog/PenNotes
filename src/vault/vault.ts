import type { VaultAdapter } from "./adapter";
import type { NoteFileV2, PageSetup, TreeNode } from "./types";
import { NOTE_EXT, journalPath } from "./paths";
import { NoteSession } from "./noteStore";

export { NOTE_EXT };
const HIDDEN_ROOT = new Set(["attachments"]); // reserved for Stage 6

export const cleanName = (s: string) => s.replace(/[\\/:*?"<>|]/g, "").trim().slice(0, 120);
const parentOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const join = (a: string, b: string) => (a ? `${a}/${b}` : b);
const uid = () => crypto.randomUUID();

export function newNote(setup?: PageSetup | null): NoteFileV2 {
  const now = Date.now();
  return { version: 2, id: uid(), createdAt: now, updatedAt: now, seq: 0, pages: [{ id: uid(), strokes: [], ...(setup ? { setup } : {}) }] };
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

  async createNote(dir: string, title = "Untitled", setup?: PageSetup | null) {
    const path = await this.unique(dir, title, NOTE_EXT);
    await this.fs.write(path, JSON.stringify(newNote(setup)));
    return path;
  }
  async createFolder(dir: string, name = "New folder") {
    const path = await this.unique(dir, name, "");
    await this.fs.mkdir(path);
    return path;
  }
  /** Move a note/folder; a note's journal travels with it. */
  private async relocate(path: string, to: string) {
    if (to === path) return;
    await NoteSession.settleAll(); // never move a note while its close/compaction is still writing
    await this.fs.move(path, to);
    if (path.endsWith(NOTE_EXT) && (await this.fs.exists(journalPath(path)))) await this.fs.move(journalPath(path), journalPath(to));
  }
  async rename(path: string, newName: string, kind: "folder" | "note") {
    const name = cleanName(newName);
    if (!name) throw new Error("Name can't be empty.");
    const to = join(parentOf(path), name + (kind === "note" ? NOTE_EXT : ""));
    await this.relocate(path, to);
    return to;
  }
  async moveTo(path: string, destDir: string) {
    if (destDir === path || destDir.startsWith(path + "/")) throw new Error("Can't move a folder into itself.");
    const to = join(destDir, path.slice(path.lastIndexOf("/") + 1));
    await this.relocate(path, to);
    return to;
  }
  async remove(path: string) {
    await NoteSession.settleAll();
    await this.fs.remove(path);
    if (path.endsWith(NOTE_EXT) && (await this.fs.exists(journalPath(path)))) await this.fs.remove(journalPath(path));
  }
}
