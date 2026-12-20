import type { VaultAdapter } from "./adapter";
import type { Item, JournalLine, NoteDoc, NoteFileV2, PageSetup, Recording, Stroke, StrokeRec, View } from "./types";
import { normalizeSetup } from "../templates/pages";
import { encodeStroke, lazyStroke } from "./codec";
import { journalPath } from "./paths";

export type SaveStatus = "saved" | "saving" | "unsaved";
export interface SessionHooks { onStatus?(s: SaveStatus): void; onError?(msg: string): void }
export interface SessionOpts { flushMs?: number; compactLines?: number; compactBytes?: number }
const isStamp = (it: unknown) => (it as { k?: string }).k === "stamp"; // the removed brush-stamp item kind
export interface OpenInfo { strokes: Stroke[]; items: Item[]; recordings: Recording[]; view?: View; setup: PageSetup | null }
/** One undoable edit. Strokes and items are immutable: an edit removes old objects and adds new ones (an item may keep its id). */
/** One edit. The page fields are only used in the undo history (a page operation also changes the pages of the note); they are not written to the journal. */
export type Op = { removed: Stroke[]; added: Stroke[]; removedItems?: Item[]; addedItems?: Item[]; setupFrom?: PageSetup | null; setupTo?: PageSetup | null };

const closing = new Map<string, Promise<void>>();
const uid = () => crypto.randomUUID();
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** One open note. Snapshot (`X.note.json`, atomic) + append-only journal (`X.note.journal`).
 *  - every edit is appended to the journal within ~flushMs (durable, a few hundred bytes)
 *  - on open, journal lines newer than the snapshot's `seq` are replayed (= crash recovery)
 *  - the journal is folded into a fresh snapshot when it grows, and on close
 *  Every step is crash-safe: snapshot is replaced atomically and carries `seq`, so replay skips anything it already contains. */
export class NoteSession {
  private strokes = new Map<string, Stroke>(); // insertion order = paint order
  private items = new Map<string, Item>();
  private recs = new Map<string, Recording>();
  private meta: { id: string; createdAt: number; pageId: string } = { id: uid(), createdAt: Date.now(), pageId: uid() };
  private seq = 0;
  private snapSeq = 0;
  private view?: View;
  private setup: PageSetup | null = null;
  private pending: JournalLine[] = [];
  private pendingView?: View;
  private jLines = 0;
  private jBytes = 0;
  private chain: Promise<void> = Promise.resolve();
  private timer?: ReturnType<typeof setTimeout>;
  private timerAt = 0;
  private opened?: Promise<OpenInfo>;
  private closePromise?: Promise<void>;
  private closed = false;
  private o: Required<SessionOpts>;

  constructor(private fs: VaultAdapter, private path: string, private hooks: SessionHooks = {}, opts: SessionOpts = {}) {
    this.o = { flushMs: 150, compactLines: 400, compactBytes: 2_000_000, ...opts };
  }
  private get jpath() { return journalPath(this.path); }
  /** Wait for every note that is still finishing its close (compaction). Call before rename/move/delete. */
  static async settleAll() { await Promise.allSettled([...closing.values()]); }

  open(): Promise<OpenInfo> { return (this.opened ??= this.doOpen()); }

  private async doOpen(): Promise<OpenInfo> {
    await closing.get(this.path)?.catch(() => {});
    const raw = JSON.parse(await this.fs.read(this.path)) as NoteFileV2 | NoteDoc;
    if (raw.version === 2) {
      const pg = raw.pages[0];
      this.meta = { id: raw.id, createdAt: raw.createdAt, pageId: pg?.id ?? uid() };
      this.snapSeq = this.seq = raw.seq ?? 0;
      for (const rec of pg?.strokes ?? []) { const s = lazyStroke(rec); this.strokes.set(s.id, s); }
      for (const it of pg?.items ?? []) if (!isStamp(it)) this.items.set(it.id, it); // brush stamps no longer exist: old ones are dropped on the next save
      for (const r of pg?.recordings ?? []) this.recs.set(r.id, r);
      this.setup = normalizeSetup(pg?.setup);
    } else if (raw.version === 1) {
      const pg = raw.pages?.[0];
      this.meta = { id: raw.id, createdAt: raw.createdAt, pageId: pg?.id ?? uid() };
      for (const s of Array.isArray(pg?.strokes) ? pg.strokes : []) this.strokes.set(s.id, s);
    } else throw new Error(`Unsupported note version ${(raw as { version: unknown }).version}`);
    this.view = raw.view;

    if (await this.fs.exists(this.jpath)) { // crash recovery / unfinished close
      let replayed = 0, torn = false;
      const text = await this.fs.read(this.jpath);
      for (const ln of text.split("\n")) {
        if (!ln) continue;
        let j: JournalLine;
        try { j = JSON.parse(ln); } catch { torn = true; break; } // half-written last line from a crash
        if (typeof j.q !== "number") { torn = true; break; }
        if (j.q <= this.snapSeq) continue; // already inside the snapshot
        this.apply(j); this.seq = Math.max(this.seq, j.q); replayed++;
      }
      if (replayed || torn) await this.compactNow(); // fold recovered edits into a clean snapshot, then drop the journal
      else await this.fs.remove(this.jpath).catch(() => {});
    }
    return { strokes: [...this.strokes.values()], items: [...this.items.values()], recordings: [...this.recs.values()], view: this.view, setup: this.setup };
  }

  private apply(j: JournalLine) {
    for (const id of j.r ?? []) this.strokes.delete(id);
    for (const rec of j.a ?? []) { const s = lazyStroke(rec); this.strokes.set(s.id, s); }
    for (const id of j.ir ?? []) this.items.delete(id);
    for (const it of j.ia ?? []) if (!isStamp(it)) this.items.set(it.id, it);
    for (const id of j.rr ?? []) this.recs.delete(id);
    for (const r of j.ra ?? []) this.recs.set(r.id, r);
    if (j.v) this.view = j.v;
    if (j.pg !== undefined) this.setup = normalizeSetup(j.pg);
  }

  /** Record one edit (the canvas calls this after every draw/erase/move/undo/redo). */
  record(op: Op) {
    const ri = op.removedItems ?? [], ai = op.addedItems ?? [];
    if (this.closed || (!op.removed.length && !op.added.length && !ri.length && !ai.length)) return;
    const line: JournalLine = { q: ++this.seq };
    if (ri.length) line.ir = ri.map((i) => i.id);
    if (ai.length) line.ia = ai;
    if (op.removed.length) line.r = op.removed.map((s) => s.id);
    if (op.added.length) line.a = op.added.map(encodeStroke);
    for (const s of op.removed) this.strokes.delete(s.id);
    for (const s of op.added) this.strokes.set(s.id, s);
    for (const i of ri) this.items.delete(i.id); // remove first, then add: a replaced item keeps its id
    for (const i of ai) this.items.set(i.id, i);
    this.pending.push(line);
    this.hooks.onStatus?.("unsaved");
    this.schedule(this.o.flushMs); // deadline from the FIRST pending edit; later edits never push it back
  }
  /** Add/replace/remove audio recordings (not part of undo). Replace = remove + add with the same id. */
  recordMeta(c: { add?: Recording[]; remove?: string[] }) {
    if (this.closed || (!c.add?.length && !c.remove?.length)) return;
    const line: JournalLine = { q: ++this.seq };
    if (c.remove?.length) { line.rr = c.remove; for (const id of c.remove) this.recs.delete(id); }
    if (c.add?.length) { line.ra = c.add; for (const r of c.add) this.recs.set(r.id, r); }
    this.pending.push(line);
    this.hooks.onStatus?.("unsaved");
    this.schedule(this.o.flushMs);
  }
  /** Choose the template / page count (null = unlimited canvas). Not part of undo, like recordings. */
  setPageSetup(s: PageSetup | null) {
    if (this.closed) return;
    this.setup = normalizeSetup(s);
    this.pending.push({ q: ++this.seq, pg: this.setup });
    this.hooks.onStatus?.("unsaved");
    this.schedule(this.o.flushMs);
  }
  setView(v: View) {
    if (this.closed) return;
    this.view = v; this.pendingView = v;
    this.schedule(500);
  }
  /** Fire a flush in `ms`, unless one is already due sooner. */
  private schedule(ms: number) {
    const at = Date.now() + ms;
    if (this.timer && this.timerAt <= at) return;
    clearTimeout(this.timer);
    this.timerAt = at;
    this.timer = setTimeout(() => { this.timer = undefined; this.flush().catch(() => {}); }, ms);
  }

  /** Make everything recorded so far durable (journal append). */
  flush(): Promise<void> {
    clearTimeout(this.timer); this.timer = undefined;
    const p = this.chain.then(() => this.doFlush());
    this.chain = p.catch(() => {});
    return p;
  }
  private async doFlush() {
    if (this.pendingView) { this.pending.push({ q: ++this.seq, v: this.pendingView }); this.pendingView = undefined; }
    if (!this.pending.length) { this.hooks.onStatus?.("saved"); return; }
    const batch = this.pending; this.pending = [];
    const text = batch.map((l) => JSON.stringify(l)).join("\n") + "\n";
    this.hooks.onStatus?.("saving");
    try { await this.fs.append(this.jpath, text); }
    catch (e) {
      this.pending = batch.concat(this.pending); // keep for retry
      this.hooks.onStatus?.("unsaved"); this.hooks.onError?.(msg(e));
      if (!this.closed) this.schedule(2000);
      throw e;
    }
    this.jLines += batch.length; this.jBytes += text.length;
    this.hooks.onStatus?.(this.pending.length ? "unsaved" : "saved");
    if (this.jLines >= this.o.compactLines || this.jBytes >= this.o.compactBytes) await this.compactNow();
  }

  /** Fold everything into a fresh snapshot (atomic), then delete the journal. Only call from the chain or open. */
  private async compactNow() {
    const strokes: StrokeRec[] = [...this.strokes.values()].map(encodeStroke);
    const seq = this.seq;
    const file: NoteFileV2 = { version: 2, id: this.meta.id, createdAt: this.meta.createdAt, updatedAt: Date.now(), seq, ...(this.view ? { view: this.view } : {}), pages: [{ id: this.meta.pageId, strokes, ...(this.items.size ? { items: [...this.items.values()] } : {}), ...(this.recs.size ? { recordings: [...this.recs.values()] } : {}), ...(this.setup ? { setup: this.setup } : {}) }] };
    await this.fs.write(this.path, JSON.stringify(file));
    this.snapSeq = seq;
    await this.fs.remove(this.jpath).catch(() => {}); // if this fails the journal is harmless: replay skips q <= seq
    this.jLines = 0; this.jBytes = 0;
  }

  /** Flush, then compact if there is a journal. Safe to call without awaiting; new opens of the same path wait for it. */
  close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.closed = true;
    clearTimeout(this.timer); this.timer = undefined;
    const p = (async () => {
      try { await this.opened; } catch { return; }
      const run = this.chain.then(async () => { await this.doFlush(); if (this.jLines > 0) await this.compactNow(); });
      this.chain = run.catch(() => {});
      try { await run; } catch (e) { this.hooks.onError?.(msg(e)); }
    })();
    this.closePromise = p;
    closing.set(this.path, p);
    p.finally(() => { if (closing.get(this.path) === p) closing.delete(this.path); });
    return p;
  }
}
