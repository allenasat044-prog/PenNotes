# Stage 5 Handoff (Persistence of Ink) -> paste into Stage 6

**Completed**
- **Compact format (v2).** `<Title>.note.json` is now `NoteFileV2 {version:2,id,createdAt,updatedAt,seq,view?,pages:[{id,strokes:StrokeRec[]}]}`. A `StrokeRec` = `{id,t:"p"|"h",c,w,t0,s?,n,b:[minX,minY,maxX,maxY],p}` where `p` is base64 of zig-zag-varint deltas of x*100, y*100, pressure*1000, t (`src/vault/codec.ts`). Lossless for our rounded values. ~3x smaller (26.0 MB stress note -> 8.6 MB).
- **Lazy decode.** `lazyStroke(rec)` returns a Stroke whose `points` decode on first access; bounds come from `rec.b`, so building the index never decodes. Verified by test (`codecStats.decoded`).
- **Journal + snapshot** (`src/vault/noteStore.ts`, class `NoteSession`). Every edit (`record(op)`) is appended to `<Title>.note.journal` within 150 ms (first pending edit sets the deadline; later edits never postpone it). The snapshot is NOT rewritten while editing. View changes (pan/zoom) are journaled too (500 ms), fixing the Stage 3 gap.
- **Crash recovery.** On open, journal lines with `q > snapshot.seq` are replayed; a torn last line is ignored; the result is folded into a fresh snapshot and the journal deleted. Snapshot writes are atomic (temp+fsync+rename) and carry `seq`, so a crash between "snapshot written" and "journal deleted" never duplicates edits. Journal appends are fsynced.
- **Compaction** when the journal reaches 400 lines or 2 MB, and on close (Back / leaving the note). Opening+closing a note with no edits writes nothing.
- **v1 notes** (Stages 1-4) still open; they are upgraded to v2 on first edit+close. (Older app versions cannot read v2.)
- **Vault ops** (`vault.ts`): rename/move/delete carry the journal; they wait for in-flight closes (`NoteSession.settleAll()`); a re-open waits for the previous close of the same note.
- **Per-vault IPC.** Electron fs calls now carry the vault root and main only accepts roots the user opened (`roots` set), so a note closing after "Change notes folder" still writes to its own vault. `VaultAdapter.append` added (Electron: fsync'd append; browser fallback: seek+write).
- **Canvas API change.** `InkCanvas` props are now `{initial, view, onOp, onView}`; `onOp({removed,added})` replaces `onChange(strokes)`; the canvas no longer keeps a strokes array (the session holds the id->Stroke map).

**Tested**
- `npx tsx scripts/test-store.ts` (28 checks, in-memory vault with failure injection): codec round-trip incl. extreme values, lazy decode, journal replay, torn tail, snapshot-write failure, journal-delete failure (no duplicates), 40 edits through 10 compactions on slow IO, v1->v2 upgrade, rename/delete with journal, open during in-flight close, append failure + retry. It found a real bug (flush starvation under continuous edits) that is fixed.
- `npx tsx scripts/test-ink.ts` (24 checks) still passes.
- Real Electron (headless) with `kill -9`: 3 strokes drawn -> killed -> reopened, all 3 present; 4th stroke killed 450 ms after pen-up -> present after next launch.
- 10,000-stroke note (headless, software rendering, so absolute times are indicative): v1 open 387 ms; one new stroke = 485 B journal append (instead of rewriting 26 MB); close/compact to v2 179 ms; v2 file 8.6 MB; v2 reopen 89 ms; all 10,001 strokes present; Fit-all paint 11.3 ms including first-time decode.

**Key decisions**
- Journal ops are "remove ids + add records", matching the canvas Op model. Strokes stay immutable; ids are stable across undo/redo.
- Paint order after reload = snapshot order then replay order (same as live insertion order).
- Journal applies to `pages[0]` only (one infinite page per note) until Stage 7 adds PDF pages.
- Undo history is not persisted.

**Exact outputs Stage 6 needs**
- Add non-stroke objects (text boxes, images) as new "items" in the same model: extend `JournalLine` (e.g. `ia`/`ir`/`iu` for item add/remove/update) and `NoteFileV2.pages[].items`; images go to `attachments/` via `VaultAdapter` (`write` handles strings only today: add `writeBytes`/`readBytes` for binary, IPC + adapter + FSA).
- `NoteSession` is the single save path: `record(op)`, `setView`, `flush()`, `close()`, `open(): {strokes, view}`.
- `src/vault/paths.ts`: `NOTE_EXT`, `JOURNAL_EXT`, `journalPath`.
- The canvas draws strokes from `StrokeIndex`; text/images will need their own index or generalising `StrokeIndex` to items with bounds.
- `attachments/` is already hidden from the tree.

**Not done / known gaps**
- "Lazy loading" = lazy *decoding*; the whole file is still read and JSON-parsed (fast: 89 ms for 10k strokes). Region/chunk loading is not needed yet; revisit at 100k+ strokes.
- Not tested against a real power cut / OS crash (kill -9 covers app crashes; fsync is used but disks can lie). Not tested on Windows/macOS file systems.
- Leftover `*.tmp` files from a kill during snapshot write are not cleaned up (they are invisible to the app).
- Browser (File System Access) `append` copies the whole journal each time (small, but O(journal)).
- Stage 4 gaps still apply (no real pen test, no finger-draw toggle, etc.).

**Run it:** `npm install && npm run app:dev`. Tests: `npx tsx scripts/test-ink.ts`, `npx tsx scripts/test-store.ts`.
