// Run: npx tsx scripts/test-library.ts
import type { VaultAdapter } from "../src/vault/adapter";
import type { DirEntry } from "../src/vault/types";
import { LibraryIndex, readSummary, type NoteMeta } from "../src/vault/library";
import { search, norm } from "../src/vault/search";

class Mem implements VaultAdapter {
  files = new Map<string, string>(); mt = new Map<string, number>(); reads = 0; clock = 1000;
  private put(p: string, d: string) { this.files.set(p, d); this.mt.set(p, ++this.clock); }
  async list(): Promise<DirEntry[]> { return []; } async read(p: string) { this.reads++; const v = this.files.get(p); if (v === undefined) throw new Error("ENOENT " + p); return v; }
  async write(p: string, d: string) { this.put(p, d); } async append(p: string, d: string) { this.put(p, (this.files.get(p) ?? "") + d); }
  async stat(p: string) { const v = this.files.get(p); return v === undefined ? null : { size: v.length, mtimeMs: this.mt.get(p)! }; }
  async readBytes(): Promise<Uint8Array> { return new Uint8Array(); } async writeBytes() {} async appendBytes() {}
  async exists(p: string) { return this.files.has(p); } async mkdir() {} async remove(p: string) { this.files.delete(p); } async move(a: string, b: string) { this.put(b, this.files.get(a)!); this.files.delete(a); }
  note(path: string, id: string, texts: string[], extra: object = {}) { this.put(path, JSON.stringify({ version: 2, id, createdAt: 1, updatedAt: 1, seq: 0, pages: [{ id: "p", strokes: [], items: texts.map((t, i) => ({ id: id + i, k: "text", x: 0, y: i * 40, w: 300, text: t, size: 22, color: "#000" })) }], ...extra })); }
}
let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const M = (o: Partial<NoteMeta> & { path: string; title: string }): NoteMeta => ({ id: o.path, tags: [], favorite: false, updatedAt: 1, text: "", sig: "", ...o });

// ---- search ----
{
  ok(norm("Café ÉCOLE") === "cafe ecole", "normalisation strips accents and case");
  const notes = [
    M({ path: "Physics/Quantum notes.note.json", title: "Quantum notes", text: "wave function collapse and the schrodinger equation", tags: ["exam"] }),
    M({ path: "History/Rome.note.json", title: "Rome", text: "The quantum of evidence in Caesar's trial", updatedAt: 5 }),
    M({ path: "Café ideas.note.json", title: "Café ideas", text: "menu pricing", tags: ["quantum"] }),
    M({ path: "Math/Algebra.note.json", title: "Algebra", text: "groups rings fields", favorite: true }),
  ];
  const h = search(notes, "quantum");
  ok(h.length === 3 && h[0].note.title === "Quantum notes", "title match ranks first; text and tag matches are also found");
  ok(h.map((x) => x.note.title).join() === "Quantum notes,Café ideas,Rome", "tag match outranks a plain text match");
  ok(search(notes, "cafe").length === 1 && search(notes, "CAFÉ")[0].note.title === "Café ideas", "accent- and case-insensitive");
  ok(search(notes, "wave equation").length === 1 && search(notes, "wave caesar").length === 0, "every word must match (AND), words may be anywhere in the text");
  ok(search(notes, "physics").length === 1 && search(notes, "physics")[0].where.includes("folder"), "folder names are searchable");
  ok(search(notes, "   ").length === 0 && search(notes, "zzzz").length === 0, "empty / no-match queries return nothing");
  const sn = h[0].snippet.map((s) => (s.hit ? `[${s.t}]` : s.t)).join("");
  ok(h.find((x) => x.note.title === "Rome")!.snippet.some((s) => s.hit && norm(s.t) === "quantum"), "text hits come with a highlighted snippet");
  ok(h[0].title.some((s) => s.hit) && sn !== undefined, "titles are highlighted too");
  ok(search(notes, "group")[0].note.title === "Algebra", "substring match inside a word");
  const many = Array.from({ length: 5000 }, (_, i) => M({ path: `n${i}.note.json`, title: "Note " + i, text: "lorem ipsum ".repeat(200) + (i === 4321 ? " needle" : "") }));
  const t0 = performance.now(); const r = search(many, "needle"); const dt = performance.now() - t0;
  ok(r.length === 1 && r[0].note.title === "Note 4321" && dt < 400, `5,000 notes x 2.4 KB of text searched in ${dt.toFixed(0)} ms`);
}
// ---- summary + index ----
{
  const fs = new Mem();
  fs.note("A.note.json", "idA", ["alpha text", "beta"]);
  fs.files.set("A.note.journal", JSON.stringify({ q: 1, ia: [{ id: "n9", k: "text", x: 0, y: 0, w: 300, text: "from the journal", size: 22, color: "#000" }], ir: ["idA0"] }) + "\n" + '{"q":2,"ia":[{"id":"x"');
  const s = await readSummary(fs, "A.note.json");
  ok(s?.id === "idA" && s.text === "beta\nfrom the journal", "summary = snapshot text + journal edits (replace/remove applied, torn tail ignored)");
  ok((await readSummary(fs, "missing.note.json")) === null && (await (async () => { fs.files.set("bad.note.json", "{nope"); return readSummary(fs, "bad.note.json"); })()) === null, "missing or corrupt notes are skipped, not fatal");

  const lib = new LibraryIndex(fs);
  fs.note("Physics/Wave.note.json", "idW", ["interference pattern"]); fs.note("Math/Sets.note.json", "idS", ["union and intersection"]);
  await lib.load(); await lib.sync(["A.note.json", "Physics/Wave.note.json", "Math/Sets.note.json"]);
  ok(lib.notes.size === 3 && lib.notes.get("Physics/Wave.note.json")!.text === "interference pattern", "first sync indexes every note");
  lib.setTags("Physics/Wave.note.json", ["Exam", "#physics", "exam", " ", "x".repeat(50)]); lib.toggleFavorite("Math/Sets.note.json"); lib.setFolderColor("Physics", "#2554d6");
  ok(lib.notes.get("Physics/Wave.note.json")!.tags.join() === "Exam,physics,xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", "tags are cleaned (trim, #, case-insensitive de-dupe, 30 chars)");
  ok(lib.allTags().map((t) => t.join(":")).join() === "Exam:1,physics:1,xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx:1", "tag list with counts");
  await lib.flush();
  const lib2 = new LibraryIndex(fs); await lib2.load();
  ok(lib2.notes.get("Physics/Wave.note.json")!.tags.length === 3 && lib2.notes.get("Math/Sets.note.json")!.favorite && lib2.folders["Physics"].color === "#2554d6", "tags, favourites and folder colours persist across restarts");
  fs.reads = 0; await lib2.sync(["A.note.json", "Physics/Wave.note.json", "Math/Sets.note.json"]);
  ok(fs.reads === 0, "second sync reads NO note files (size+mtime unchanged)");
  fs.note("Math/Sets.note.json", "idS", ["union and intersection", "complement"]); fs.reads = 0; await lib2.sync(["A.note.json", "Physics/Wave.note.json", "Math/Sets.note.json"]);
  ok(fs.reads >= 1 && fs.reads <= 2 && lib2.notes.get("Math/Sets.note.json")!.text.includes("complement") && lib2.notes.get("Math/Sets.note.json")!.favorite, "only the changed note is re-read; its favourite flag is kept");
  // rename / move / delete inside the app
  lib2.moved("Physics/Wave.note.json", "Physics/Waves.note.json");
  ok(lib2.notes.get("Physics/Waves.note.json")?.title === "Waves" && lib2.notes.get("Physics/Waves.note.json")!.tags.length === 3, "rename keeps tags");
  lib2.moved("Physics", "Science/Physics");
  ok(lib2.notes.has("Science/Physics/Waves.note.json") && lib2.folders["Science/Physics"]?.color === "#2554d6" && !lib2.folders["Physics"], "moving a folder moves its notes and its colour");
  lib2.removed("Science/Physics"); ok(![...lib2.notes.keys()].some((p) => p.startsWith("Science")) && !lib2.folders["Science/Physics"], "deleting a folder drops its notes from the index");
  // a note moved OUTSIDE the app (Finder) keeps its tags via its id
  const lib3 = new LibraryIndex(fs); await lib3.load(); lib3.setTags("Math/Sets.note.json", ["keepme"]); await lib3.flush();
  fs.files.set("Archive/Sets.note.json", fs.files.get("Math/Sets.note.json")!); fs.files.delete("Math/Sets.note.json"); fs.mt.set("Archive/Sets.note.json", 5);
  await lib3.sync(["A.note.json", "Archive/Sets.note.json"]);
  ok(lib3.notes.get("Archive/Sets.note.json")?.tags.join() === "keepme" && !lib3.notes.has("Math/Sets.note.json"), "a note moved outside the app is recognised by its id and keeps its tags");
  fs.files.delete("A.note.json"); await lib3.sync(["Archive/Sets.note.json"]); ok(lib3.notes.size === 1, "notes deleted outside the app disappear from the index");
  await lib3.refreshPath("Archive/Sets.note.json"); ok(lib3.notes.get("Archive/Sets.note.json")!.text.includes("complement"), "refreshPath re-reads one note");
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
