// Run: npx tsx scripts/test-copy.ts   (copying notes and folders, preview pictures that follow their notes)
import type { VaultAdapter } from "../src/vault/adapter";
import type { DirEntry, Stroke, StrokePoint } from "../src/vault/types";
import { NoteSession } from "../src/vault/noteStore";
import { Vault } from "../src/vault/vault";
import { copyThumb, moveThumb, thumbPath } from "../src/vault/thumbs";
let fails = 0; const ok = (c: unknown, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
class Mem implements VaultAdapter {
  files = new Map<string, string>(); bin = new Map<string, Uint8Array>();
  async list(dir: string): Promise<DirEntry[]> { const out = new Map<string, DirEntry>(); for (const k of [...this.files.keys(), ...this.bin.keys()]) if (dir === "" ? true : k.startsWith(dir + "/")) { const rest = dir ? k.slice(dir.length + 1) : k; const [h, ...t] = rest.split("/"); out.set(h, { name: h, kind: t.length ? "directory" : "file" }); } for (const d of this.dirs) if (d.startsWith(dir ? dir + "/" : "") && d !== dir) { const rest = dir ? d.slice(dir.length + 1) : d; const [h, ...t] = rest.split("/"); if (!out.has(h)) out.set(h, { name: h, kind: "directory" }); } return [...out.values()]; }
  dirs = new Set<string>();
  async read(p: string) { const v = this.files.get(p); if (v === undefined) throw new Error("ENOENT " + p); return v; }
  async write(p: string, d: string) { this.files.set(p, d); }
  async stat(p: string) { const v = this.files.get(p); return v === undefined ? null : { size: v.length, mtimeMs: 1 }; }
  async readBytes(p: string) { const v = this.bin.get(p); if (!v) throw new Error("ENOENT " + p); return v; }
  async writeBytes(p: string, d: Uint8Array) { this.bin.set(p, d); }
  async appendBytes() {}
  async append(p: string, d: string) { this.files.set(p, (this.files.get(p) ?? "") + d); }
  async exists(p: string) { return this.files.has(p) || this.bin.has(p) || this.dirs.has(p); }
  async mkdir(p: string) { this.dirs.add(p); }
  async remove(p: string) { this.files.delete(p); this.bin.delete(p); this.dirs.delete(p); }
  async move(a: string, b: string) { if (this.files.has(a)) { this.files.set(b, this.files.get(a)!); this.files.delete(a); } }
}
const stroke = (id: string, x: number): Stroke => ({ id, tool: "pen", color: "#000000", width: 4, t0: 1, points: [[x, 10, 0.5, 0], [x + 50, 30, 0.5, 10]] as StrokePoint[] });
(async () => {
  const fs = new Mem(), v = new Vault(fs);
  const a = await v.createNote("", "Physics");
  const s = new NoteSession(fs, a); await s.open(); s.record({ removed: [], added: [stroke("s1", 5), stroke("s2", 80)] }); await s.flush(); // writing that sits in the journal (not folded into the snapshot)
  ok(fs.files.has("Physics.note.journal"), "the test note has unsaved-to-snapshot writing in its journal");
  const idOf = (p: string) => JSON.parse(fs.files.get(p)!).id;

  const c1 = await v.copyTo(a, "");
  ok(c1.path === "Physics copy.note.json" && c1.pairs.length === 1 && c1.pairs[0][0] === a, "copying next to the original adds 'copy' to the name");
  ok(idOf(c1.path) !== idOf(a) && typeof idOf(c1.path) === "string", "the copy gets its own note id (the library tells notes apart by id)");
  ok(fs.files.get("Physics copy.note.journal") === fs.files.get("Physics.note.journal"), "the journal (recent writing) is copied too");
  const t = new NoteSession(fs, c1.path); const info = await t.open();
  ok(info.strokes.length === 2 && info.strokes.map((x) => x.id).sort().join() === "s1,s2", "the copy opens with the same strokes as the original");
  await t.close(); await s.close();
  const c2 = await v.copyTo(a, "");
  ok(c2.path === "Physics copy 2.note.json", "the second duplicate is 'copy 2'");

  await v.createFolder("", "Lab"); await v.createFolder("Lab", "Optics");
  const b = await v.createNote("Lab", "Lenses"), c = await v.createNote("Lab/Optics", "Mirrors");
  fs.files.set("Lab/.hidden.note.json", "{}"); fs.files.set("Lab/readme.txt", "x");
  const cf = await v.copyTo("Lab", "");
  ok(cf.path === "Lab copy" && cf.pairs.length === 2, "copying a folder next to itself: 'Lab copy', 2 notes inside (also in subfolders)");
  ok(fs.files.has("Lab copy/Lenses.note.json") && fs.files.has("Lab copy/Optics/Mirrors.note.json"), "subfolders and notes are copied with their names");
  ok(!fs.files.has("Lab copy/.hidden.note.json") && !fs.files.has("Lab copy/readme.txt"), "hidden files and other file types are left out");
  ok(idOf("Lab copy/Lenses.note.json") !== idOf(b) && idOf("Lab copy/Optics/Mirrors.note.json") !== idOf(c), "every copied note has a new id");
  ok(fs.files.has(b) && fs.files.has(c), "the originals are untouched");
  await v.createFolder("", "Archive");
  const into = await v.copyTo(b, "Archive");
  ok(into.path === "Archive/Lenses.note.json", "copying into another folder keeps the name");
  const into2 = await v.copyTo(b, "Archive");
  ok(into2.path === "Archive/Lenses 2.note.json", "...and numbers it when the name is taken");
  let err = ""; try { await v.copyTo("Lab", "Lab"); } catch (e) { err = (e as Error).message; }
  ok(/itself/.test(err), "a folder cannot be copied into itself");
  err = ""; try { await v.copyTo("Lab", "Lab/Optics"); } catch (e) { err = (e as Error).message; }
  ok(/itself/.test(err), "...nor into one of its own subfolders");
  const up = await v.copyTo("Lab/Optics", "");
  ok(up.path === "Optics" && up.pairs.length === 1, "a subfolder can be copied to the top level");

  // previews
  fs.bin.set(thumbPath(b), new Uint8Array([1, 2, 3]));
  await copyThumb(fs, b, "Archive/Lenses.note.json");
  ok(fs.bin.get(thumbPath("Archive/Lenses.note.json"))?.length === 3 && fs.bin.has(thumbPath(b)), "a copy gets the preview picture of the original");
  await moveThumb(fs, b, "Lab/Renamed.note.json");
  ok(fs.bin.has(thumbPath("Lab/Renamed.note.json")) && !fs.bin.has(thumbPath(b)), "a moved note keeps its preview (the picture follows the path)");
  await copyThumb(fs, "nothing.note.json", "x.note.json"); await moveThumb(fs, "nothing.note.json", "y.note.json");
  ok(!fs.bin.has(thumbPath("x.note.json")), "no preview yet: nothing happens, no error");
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
