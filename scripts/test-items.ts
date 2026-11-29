// Run: npx tsx scripts/test-items.ts
import type { VaultAdapter } from "../src/vault/adapter";
import type { DirEntry, ImageItem, Item, TextItem } from "../src/vault/types";
import { wrapText, transformItem, hitItem, itemBounds, layoutText } from "../src/ink/items";
import { MediaStore, sniffImage } from "../src/vault/media";
import { NoteSession } from "../src/vault/noteStore";

class Mem implements VaultAdapter {
  files = new Map<string, string>(); bytes = new Map<string, Uint8Array>(); writes = 0;
  async list(): Promise<DirEntry[]> { return []; }
  async read(p: string) { const v = this.files.get(p); if (v === undefined) throw new Error("ENOENT " + p); return v; }
  async write(p: string, d: string) { this.files.set(p, d); }
  async append(p: string, d: string) { this.files.set(p, (this.files.get(p) ?? "") + d); }
  async readBytes(p: string) { const v = this.bytes.get(p); if (!v) throw new Error("ENOENT " + p); return v; }
  async writeBytes(p: string, d: Uint8Array) { this.writes++; this.bytes.set(p, d); }
  async exists(p: string) { return this.files.has(p) || this.bytes.has(p); }
  async mkdir() {} async remove(p: string) { this.files.delete(p); this.bytes.delete(p); } async move() {}
}
let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const m = (t: string, size: number) => t.length * size * 0.5; // fake metrics: every char = 0.5em

// ---- wrapping / layout ----
ok(JSON.stringify(wrapText("hello world foo", 100, 20, m)) === '["hello","world foo"]', "words wrap at the box width");
ok(JSON.stringify(wrapText("a\n\nb", 500, 20, m)) === '["a","","b"]', "newlines and blank lines are preserved");
ok(JSON.stringify(wrapText("abcdefghij", 50, 20, m)) === '["abcde","fghij"]', "a word wider than the box is broken by character");
ok(wrapText("", 100, 20, m).length === 1, "empty text is one empty line");
const t: TextItem = { id: "t1", k: "text", x: 100, y: 50, w: 110, text: "hello world foo", size: 20, color: "#000" };
const b = itemBounds(t, m); ok(b.minX === 100 && b.maxX === 210 && Math.abs(b.maxY - (50 + 2 * 20 * 1.3)) < 1e-9, "text bounds = box width x (lines * size * 1.3)");
const img: ImageItem = { id: "i1", k: "image", x: 0, y: 0, w: 200, h: 100, src: "attachments/a.png" };
ok(hitItem([img, t], 150, 60, undefined, m) === t, "topmost (last) item wins a hit");
ok(hitItem([img, t], 10, 10, undefined, m) === img && hitItem([img, t], 10, 10, "text", m) === null && hitItem([img], 999, 999) === null, "hit by kind / miss");
// ---- transform ----
const tt = transformItem(t, 100, 50, 2, 10, 5) as TextItem;
ok(tt.x === 110 && tt.y === 55 && tt.w === 220 && tt.size === 40 && tt.id === t.id, "text scale x2 about anchor: box and font size double, id kept");
const ti = transformItem(img, 0, 0, 0.5, 20, 0) as ImageItem;
ok(ti.x === 20 && ti.w === 100 && ti.h === 50, "image scale 0.5 keeps aspect ratio");

// ---- media ----
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9, 9, 9, 9, 9, 9]);
const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
ok(sniffImage(PNG) === "png" && sniffImage(JPG) === "jpg" && sniffImage(WEBP) === "webp" && sniffImage(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])) === null, "magic-byte sniffing (png/jpg/webp, unknown -> null)");
{
  const fs = new Mem(); let decoded = 0;
  const store = new MediaStore(fs, async () => { decoded++; return { width: 640, height: 480, close() {} } as unknown as ImageBitmap; });
  const a = await store.save(new Blob([PNG as unknown as BlobPart]));
  ok(/^attachments\/[0-9a-f]{16}\.png$/.test(a.src) && a.w === 640 && a.h === 480 && fs.bytes.has(a.src), `saved to ${a.src} with decoded size`);
  const a2 = await store.save(new Blob([PNG as unknown as BlobPart]));
  ok(a2.src === a.src && fs.writes === 1, "identical image is stored once (deduplicated)");
  const j = await store.save(new Blob([JPG as unknown as BlobPart])); ok(j.src.endsWith(".jpg") && fs.writes === 2, "different image gets its own file");
  let err = ""; try { await store.save(new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) as unknown as BlobPart])); } catch (e) { err = (e as Error).message; }
  ok(/Unsupported/.test(err), "non-image bytes are rejected with a clear message");
  const fresh = new MediaStore(fs, async () => ({ width: 1, height: 1, close() {} } as unknown as ImageBitmap));
  ok((await fresh.get(a.src))?.width === 1 && (await fresh.get("attachments/missing.png")) === null, "get() loads from disk; missing file -> null (no throw)");
}

// ---- items through the journal ----
{
  const fs = new Mem(); fs.files.set("N.note.json", JSON.stringify({ version: 2, id: "n", createdAt: 1, updatedAt: 1, seq: 0, pages: [{ id: "p", strokes: [] }] }));
  const a = new NoteSession(fs, "N.note.json"); await a.open();
  const i2 = { ...t, id: "t2", text: "second" } as Item;
  a.record({ removed: [], added: [], addedItems: [t, img, i2] });
  const moved = transformItem(t, 0, 0, 1, 40, 0);
  a.record({ removed: [], added: [], removedItems: [t], addedItems: [moved] });      // replace, same id
  a.record({ removed: [], added: [], removedItems: [i2] });                           // delete
  await a.flush();
  const info = await new NoteSession(fs, "N.note.json").open();                      // crash recovery path (journal replay)
  const ids = info.items.map((x) => x.id).join(",");
  ok(ids === "i1,t1" && (info.items[1] as TextItem).x === 140, `journal replay restores items (${ids}), replaced item has the new position, deleted one is gone`);
  ok(fs.files.has("N.note.json") && JSON.parse(fs.files.get("N.note.json")!).pages[0].items.length === 2 && !fs.files.has("N.note.journal"), "recovery wrote items into the snapshot and dropped the journal");
  const b2 = new NoteSession(fs, "N.note.json"); const again = await b2.open(); await b2.close();
  ok(again.items.length === 2, "items survive a clean reopen");
  // undo-style op: removing the new version and re-adding the old one (same id)
  const c = new NoteSession(fs, "N.note.json"); await c.open();
  c.record({ removed: [], added: [], removedItems: [moved], addedItems: [t] }); await c.flush();
  const back = await new NoteSession(fs, "N.note.json").open();
  ok((back.items.find((x) => x.id === "t1") as TextItem).x === 100, "swapping an item back (undo) restores the old version");
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
