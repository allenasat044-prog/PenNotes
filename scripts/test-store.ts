// Run: npx tsx scripts/test-store.ts   (in-memory vault, failure injection, crash windows)
import type { VaultAdapter } from "../src/vault/adapter";
import type { DirEntry, Stroke, StrokePoint, NoteDoc } from "../src/vault/types";
import { encodePoints, decodePoints, encodeStroke, lazyStroke, codecStats } from "../src/vault/codec";
import { NoteSession } from "../src/vault/noteStore";
import { Vault } from "../src/vault/vault";
import { StrokeIndex } from "../src/ink/spatial";

class Mem implements VaultAdapter {
  files = new Map<string, string>(); failWrite = 0; failRemove = 0; delay = 0; log: string[] = [];
  private d = () => (this.delay ? new Promise((r) => setTimeout(r, this.delay)) : Promise.resolve());
  async list(dir: string): Promise<DirEntry[]> { const out = new Map<string, DirEntry>(); for (const k of this.files.keys()) if (dir === "" ? true : k.startsWith(dir + "/")) { const rest = dir ? k.slice(dir.length + 1) : k; const [h, ...t] = rest.split("/"); out.set(h, { name: h, kind: t.length ? "directory" : "file" }); } return [...out.values()]; }
  async read(p: string) { await this.d(); const v = this.files.get(p); if (v === undefined) throw new Error("ENOENT " + p); return v; }
  async write(p: string, data: string) { await this.d(); if (this.failWrite-- > 0) throw new Error("injected write failure"); this.log.push("write " + p); this.files.set(p, data); }
  async append(p: string, data: string) { await this.d(); this.log.push("append " + p); this.files.set(p, (this.files.get(p) ?? "") + data); }
  async exists(p: string) { return this.files.has(p); }
  async mkdir() {}
  async remove(p: string) { if (this.failRemove-- > 0) throw new Error("injected remove failure"); this.log.push("remove " + p); this.files.delete(p); }
  async move(a: string, b: string) { if (this.files.has(b)) throw new Error("exists"); this.files.set(b, this.files.get(a)!); this.files.delete(a); }
}
let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
let n = 0;
const mk = (len = 60, off = 0): Stroke => ({ id: "s" + ++n, tool: "pen", color: "#17202b", width: 4, t0: 1000 + n, points: Array.from({ length: len }, (_, i) => [Math.round((off + i * 3.37 + Math.sin(i) * 5) * 100) / 100, Math.round((off + Math.cos(i / 4) * 40) * 100) / 100, Math.round((0.2 + 0.6 * Math.abs(Math.sin(i / 9))) * 1000) / 1000, i * 8] as StrokePoint) });
const ids = (s: Stroke[]) => s.map((x) => x.id).join(",");
const empty = (): string => JSON.stringify({ version: 2, id: "n1", createdAt: 1, updatedAt: 1, seq: 0, pages: [{ id: "p1", strokes: [] }] });
const P = "N.note.json", J = "N.note.journal";

// ---- codec ----
{
  const pts: StrokePoint[] = [[-123456.78, 987654.32, 0, 0], [0, 0, 1, 5], [0.01, -0.01, 0.001, 9], [21000000.5, -21000000.5, 0.5, 100000]];
  const back = decodePoints(encodePoints(pts).p, pts.length);
  ok(JSON.stringify(back) === JSON.stringify(pts), "codec round-trips exactly (negatives, 0.01 steps, huge coords)");
  const s = mk(80); const rec = encodeStroke(s); const lazy = lazyStroke(rec);
  ok(JSON.stringify(lazy.points) === JSON.stringify(s.points), "decoded points identical to original");
  const json1 = JSON.stringify(s).length, json2 = JSON.stringify(rec).length;
  console.log(`     size per 80-pt stroke: v1 ${json1} B -> v2 ${json2} B (${(json1 / json2).toFixed(1)}x smaller)`);
  ok(json2 < json1 / 2.5, "v2 is at least 2.5x smaller");
  const before = codecStats.decoded; const l2 = lazyStroke(rec); const idx = new StrokeIndex(); idx.add(l2);
  ok(codecStats.decoded === before && idx.query({ minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 }).length === 1, "indexing/querying a lazy stroke does NOT decode points");
  void l2.points; ok(codecStats.decoded === before + 1, "points decode on first access only");
  void l2.points; ok(codecStats.decoded === before + 1, "...and are cached");
  const copy = { ...l2, id: "x" }; ok(copy.points.length === 80, "object spread (eraser/transform) works on lazy strokes");
}

// ---- session: journal, replay, compaction ----
{
  const fs = new Mem(); fs.files.set(P, empty());
  const a = new NoteSession(fs, P); await a.open();
  const s1 = mk(), s2 = mk(), s3 = mk();
  a.record({ removed: [], added: [s1] }); a.record({ removed: [], added: [s2] }); a.record({ removed: [], added: [s3] });
  a.record({ removed: [s2], added: [] });                     // erase s2
  a.setView({ x: 5, y: 6, zoom: 0.5 });
  await a.flush();
  ok(fs.files.has(J) && fs.files.get(J)!.trim().split("\n").length === 5, "5 journal lines appended (3 adds, 1 remove, 1 view)");
  ok(JSON.parse(fs.files.get(P)!).pages[0].strokes.length === 0, "snapshot untouched while editing (no full rewrite)");
  // simulate force-quit: never call close(). New session = fresh process.
  const b = new NoteSession(fs, P); const info = await b.open();
  ok(ids(info.strokes) === `${s1.id},${s3.id}`, "crash recovery: replay restores s1,s3 (s2 erased)");
  ok(info.view?.zoom === 0.5, "view recovered from journal");
  ok(!fs.files.has(J) && JSON.parse(fs.files.get(P)!).seq === 5, "recovery folded journal into snapshot (seq=5) and deleted journal");
  ok(JSON.stringify(info.strokes[0].points) === JSON.stringify(s1.points), "recovered stroke geometry identical");
  await b.close();
}
{ // torn tail
  const fs = new Mem(); fs.files.set(P, empty());
  const a = new NoteSession(fs, P); await a.open(); const s1 = mk(), s2 = mk();
  a.record({ removed: [], added: [s1] }); a.record({ removed: [], added: [s2] }); await a.flush();
  fs.files.set(J, fs.files.get(J)! + '{"q":3,"a":[{"id":"zzz","t":"p","c":"#0');   // power cut mid-append
  const info = await new NoteSession(fs, P).open();
  ok(ids(info.strokes) === `${s1.id},${s2.id}` && !fs.files.has(J), "torn last journal line ignored, earlier edits kept, journal cleaned");
}
{ // crash window A: snapshot write fails during compaction -> journal must survive
  const fs = new Mem(); fs.files.set(P, empty());
  const a = new NoteSession(fs, P); await a.open(); const s1 = mk();
  a.record({ removed: [], added: [s1] }); await a.flush();
  fs.failWrite = 1; await a.close();
  ok(fs.files.has(J), "failed snapshot write leaves journal intact");
  const info = await new NoteSession(fs, P).open(); ok(ids(info.strokes) === s1.id, "...and the edit is recovered");
}
{ // crash window B: snapshot written, journal NOT removed -> replay must not duplicate
  const fs = new Mem(); fs.files.set(P, empty());
  const a = new NoteSession(fs, P); await a.open(); const s1 = mk(), s2 = mk();
  a.record({ removed: [], added: [s1] }); a.record({ removed: [], added: [s2] }); await a.flush();
  fs.failRemove = 5; await a.close();
  ok(fs.files.has(J) && JSON.parse(fs.files.get(P)!).seq === 2, "snapshot has seq=2 while stale journal still exists");
  fs.failRemove = 0;
  const info = await new NoteSession(fs, P).open(); ok(ids(info.strokes) === `${s1.id},${s2.id}`, "stale journal lines skipped: no duplicates");
}
{ // periodic compaction under concurrent edits + slow storage: nothing lost
  const fs = new Mem(); fs.delay = 2; fs.files.set(P, empty());
  const a = new NoteSession(fs, P, {}, { flushMs: 5, compactLines: 4 }); await a.open();
  const all: Stroke[] = [];
  for (let i = 0; i < 40; i++) { const s = mk(20); all.push(s); a.record({ removed: [], added: [s] }); if (i % 7 === 3) a.record({ removed: [all[i - 2]], added: [] }); await new Promise((r) => setTimeout(r, 3)); }
  const expected = all.filter((_, i) => !(i % 7 === 3 && false)); void expected;
  const removed = new Set(all.filter((_, i) => i % 7 === 5).map((s) => s.id)); // indexes i-2 for i%7==3 -> i%7==1
  void removed;
  await a.flush();
  const live = [...new Set(all.map((s) => s.id))];
  const gone = new Set<string>(); for (let i = 0; i < 40; i++) if (i % 7 === 3) gone.add(all[i - 2].id);
  const want = live.filter((x) => !gone.has(x)).join(",");
  const info = await new NoteSession(fs, P).open();
  ok(ids(info.strokes) === want, `40 adds + ${gone.size} removes through ${fs.log.filter((l) => l.startsWith("write")).length - 0} compactions/slow IO: all present after reopen`);
  ok(fs.log.filter((l) => l.startsWith("write")).length >= 3, "periodic compaction actually ran during editing");
}
{ // legacy v1 file loads, is edited, saved as v2
  const fs = new Mem(); const v1: NoteDoc = { version: 1, id: "old", createdAt: 1, updatedAt: 1, pages: [{ id: "p", strokes: [mk(), mk()] }] };
  fs.files.set(P, JSON.stringify(v1));
  const a = new NoteSession(fs, P); const info = await a.open();
  ok(info.strokes.length === 2 && info.strokes[0].points.length === 60, "v1 note opens");
  await a.close(); ok(JSON.parse(fs.files.get(P)!).version === 1, "opening+closing a v1 note without edits writes nothing");
  const b = new NoteSession(fs, P); await b.open(); b.record({ removed: [], added: [mk()] }); await b.close();
  const f2 = JSON.parse(fs.files.get(P)!); ok(f2.version === 2 && f2.pages[0].strokes.length === 3 && !fs.files.has(J), "first edit upgrades to v2 on close");
}
{ // rename/move/delete carry the journal
  const fs = new Mem(); fs.files.set(P, empty()); const v = new Vault(fs);
  const a = new NoteSession(fs, P); await a.open(); a.record({ removed: [], added: [mk()] }); await a.flush();
  const to = await v.rename(P, "Renamed", "note");
  ok(to === "Renamed.note.json" && fs.files.has("Renamed.note.journal") && !fs.files.has(J), "rename moves the journal with the note");
  const info = await new NoteSession(fs, to).open(); ok(info.strokes.length === 1, "renamed note still has its un-compacted edit");
  const f2 = new Mem(); f2.files.set(P, empty()); f2.files.set(J, "x\n"); await new Vault(f2).remove(P); ok(f2.files.size === 0, "delete removes snapshot + journal");
}
{ // reopening right after close waits for compaction (no stale read)
  const fs = new Mem(); fs.delay = 15; fs.files.set(P, empty());
  const a = new NoteSession(fs, P); await a.open(); a.record({ removed: [], added: [mk()] });
  void a.close(); const info = await new NoteSession(fs, P).open();
  ok(info.strokes.length === 1, "open() during an in-flight close() sees the closed note's edits");
}
{ // failed append keeps edits and retries
  const fs = new Mem(); fs.files.set(P, empty()); const origAppend = fs.append.bind(fs); let fail = 1;
  fs.append = async (p, d) => { if (fail-- > 0) throw new Error("disk full"); return origAppend(p, d); };
  const errs: string[] = []; const a = new NoteSession(fs, P, { onError: (m) => errs.push(m) }, { flushMs: 5 }); await a.open();
  const s1 = mk(); a.record({ removed: [], added: [s1] });
  await new Promise((r) => setTimeout(r, 2300));
  ok(errs.length === 1 && fs.files.get(J)?.includes(s1.id) === true, "append failure is reported, edit retried and eventually journaled");
  await a.close();
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
