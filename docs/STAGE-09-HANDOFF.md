# Stage 9 Handoff (Organization and Search) -> paste into Stage 10

**Completed**
- **Library index** (`src/vault/library.ts`, class `LibraryIndex`), stored in the vault as hidden `.pennotes/index.json` (atomic write, debounced 600 ms, flushed on window close): per note `{id, path, title, tags[], favorite, updatedAt, text, sig}` plus `folders: {path: {color}}`. `text` = all typed text of the note (snapshot + un-compacted journal, via `readSummary`, strokes never decoded, capped at 100k chars).
- **Incremental sync**: on opening a vault, notes whose size+mtime (note and journal) are unchanged are NOT re-read; changed/new ones are re-read in the background with an "Indexing notes… n/N" notice. A note moved outside the app (Finder) is recognised by its `NoteFileV2.id` and keeps its tags; deleted ones drop out. `refreshPath(path)` re-reads one note (called after creating a note and after a note's final save when it is closed). In-app rename/move/delete update the index immediately (`moved`, `removed`), including whole folders.
- **Search** (`src/vault/search.ts`): every word must match (AND) in title, folder path, tags or typed text; accent- and case-insensitive; ranking title > tag > folder > text (+ small boost for favorites, recency as tie-break); highlighted title and text snippet. Ctrl/Cmd+K (menu "Find in Library…" + window shortcut) works from anywhere, saving and leaving an open note; Up/Down/Enter/Esc in the search box; query is kept when you come back.
- **Organization**: favorites (★ on cards and results; "Favorites" view), tags (Tags dialog, comma-separated; cleaned: trim, `#`, case-insensitive de-dupe, 30 chars; chips on cards; sidebar tag list with counts; click a tag to filter), subjects = folders with a color (Color dialog; shown as a card edge and sidebar dot; colors follow folder moves), "All notes" view (flat, every folder), sort by Recent/Name, edited-time on cards ("Edited 3 min ago"), folder cards show note counts.
- **Plumbing**: `VaultAdapter.stat` (Electron `fs:stat`, browser fallback); `Dialogs.choose(title, options, ok)` takes a button label (the color picker says "Set color"); `App.tsx` rewritten around views `{folder|all|fav|tag}`; `ui/LibraryView.tsx` (chips, stars, highlighting, `timeAgo`).

**Tested**
- `npx tsx scripts/test-library.ts` (25 checks): normalisation, ranking, AND semantics, folders/tags searchable, snippets/highlight, 5,000 notes x 2.4 KB searched in 68 ms; `readSummary` (journal replay, torn tail, corrupt files); index sync/persistence, tag cleaning, second sync reads zero files, only the changed note re-read, rename/move/delete (incl. folders and colors), note moved outside the app keeps tags. All 5 earlier suites still pass.
- Real Electron (headless) on a generated 404-note vault (`node scripts/make-library.mjs <vault> 400`), 26 checks across a `kill -9`: all 404 notes indexed on first launch; typed text found in 1-6 ms ("schrodinger" finds "Schrödinger"; a word in ONE note of 404); accent-insensitive titles; multi-word AND; folder names; no-match message; highlight + snippet; Enter opens the top result; Ctrl+K from inside a note returns to search; Tags dialog -> chips + sidebar tag + tag filter + tag search; favorites view; folder color; index.json contents; text typed in a note is searchable right after leaving it; rename keeps tags/favorite; after `kill -9` + restart: favorite, tags, color and search all intact.
- Test-harness notes (not app bugs): synthetic Enter needed a character event to submit forms; generated notes have search words in their titles so title hits outrank tag hits (by design).

**Key decisions**
- Tags/favorites/colors live in the vault-level index, not inside each note file: instant, no rewriting big notes, survive renames; the cost is below.
- Title = file name (unchanged from Stage 1); search ranks titles highest.
- Folders are the subjects; nested folders cover "dividers".
- Index writes go through `VaultAdapter.write` (atomic); notes themselves are never touched by library operations.

**Exact outputs Stage 10 needs**
- Export today is PDF-pages-only (`src/export/pdfExport.ts`, `exportAnnotatedPdf`; `browserDeps.ts` has `saveFile`, `rasterizeText`, `toPng`; Electron `export:save` in main with native dialog and `PENNOTES_EXPORT_DIR` test hook). General export needs: (a) PNG of a note (render everything inside `StrokeIndex.bounds()` + items using `paintBase(ctx, index, camera, dpr, hidden, layer, replay)` into an offscreen canvas at a chosen scale), (b) PDF of a note without PDF pages (paginate the content bounds, or one page per fit).
- Vault backup/restore as a zip: walk the vault via `VaultAdapter.list/readBytes` (skip `*.tmp`), include `attachments/`, `.pennotes/index.json`, journals (or compact first); restore = unzip into a chosen empty folder then open it. A zip library is needed (e.g. `fflate`); write via `saveFile`.
- Orphan cleanup: attachments referenced by notes = `ImageItem.src`, `PdfPageItem.src`, `Recording.src` (snapshot `pages[0].items/recordings` + journal `ia`/`ra`); anything else in `attachments/` is garbage left by deleted items/notes/recordings. `readSummary` in `library.ts` already walks snapshot+journal and can be extended to return referenced paths.
- `NoteSession.settleAll()` before any whole-vault operation; call `flushAll()` first.

**Not done / known gaps**
- Handwriting OCR/search is NOT included (no on-device handwriting model ships with Electron; it would need a large bundled model). PDF text is not indexed (pdf.js `getTextContent` could feed `text`).
- Search is substring + AND only: no typo tolerance, quoted phrases or `tag:` operators. Text per note capped at 100k chars; results capped at 200.
- The index is synced when a vault is opened, not live: notes changed by other programs while the app runs appear after restart (no file watcher). If `.pennotes/` is deleted, notes are re-indexed but tags/favorites/colors are lost; copying one note into another vault loses its tags.
- No virtualisation: "All notes" with several thousand notes will render slowly (search is fine). No drag-and-drop to file notes into folders, no bulk actions, no thumbnails, no separate "dividers".
- Not tested on a Mac keyboard (Cmd+K is a menu accelerator plus a window listener) or with a real pen. Stage 4-8 gaps still apply.

**Run it:** `npm run app:dev` (no new packages). Stress library: `node scripts/make-library.mjs <vault> 400`. Tests: `npx tsx scripts/test-ink.ts`, `test-store.ts`, `test-items.ts`, `test-pdf.ts`, `test-audio.ts`, `test-library.ts`.
