# Stage 7 Handoff (PDF Import and Annotation) -> paste into Stage 8

**Completed**
- **PDF as items.** New item kind `PdfPageItem {id,k:"pdf",x,y,w,h,src,page(1-based),doc}` (`src/vault/types.ts`). Importing a PDF creates one item per page, stacked top-to-bottom (800 world units wide, 24 gap, aspect kept, `doc` = import id) in ONE undo step, then zooms to page 1 at full width. Same journal/crash-recovery path as every other item. The PDF file is stored once in `attachments/<sha256-16>.pdf` (written before the journal line that references it; `%PDF-` check; 150 MB / 500 page caps; clear errors for non-PDF and password-protected files).
- **Import**: toolbar "Insert…" (images and PDFs), drag & drop, paste of a PDF file.
- **Rendering** (`src/vault/pdf.ts`, `PdfStore`): pdf.js (v6, worker via Vite `?url`, loaded lazily) renders only visible pages, at a power-of-two resolution that follows zoom (256-2560 px wide), 3 concurrent renders, LRU bitmap cache with a 320 MB budget; shows the best bitmap available while a sharper one renders. Pages draw as locked background under images/text, ink on top. Page content and ink are separate layers.
- **Interaction**: pages are never hit by single-item taps/lasso. Tapping bare page with Select selects the whole document (move, scale, Delete, all undoable); lasso over a page selects only the ink. All tools work on top of pages.
- **Export annotated PDF** (`src/export/pdfExport.ts`, pdf-lib, loaded lazily): toolbar "Export PDF" appears when the note has PDF pages. Output = the note's PDF pages in order (copied from the originals, so original content/fonts stay vector) with, per page and clipped to it: images, text boxes (rasterised at 3x so any Unicode works), then ink as filled Bézier paths (same outline as on screen; highlighter via a transparency state, drawn under pens). Handles page rotation (0/90/180/270), crop boxes and the same source page placed twice; strokes not over a page are not exported. Desktop: native Save dialog (`export:save` in main); browser: download. `PENNOTES_EXPORT_DIR` skips the dialog (tests only).
- **Bug fixed while testing:** `paintItems` looped twice over a one-shot iterator, so text/images vanished once PDF pages existed.

**Tested**
- `npx tsx scripts/test-pdf.ts` (19 checks): world->PDF mapping for all 4 rotations with an offset crop box, page order/sizes/rotation preserved, content stream has clip + pen colour + transparency + Béziers, text rasterised once + image drawn, off-page ink adds nothing, duplicate pages, empty note error. `test-items`, `test-store`, `test-ink` still pass.
- Real Electron (headless), 28 checks across a `kill -9`: drop a 3-page PDF (portrait + landscape + portrait) -> 3 items, stacking and aspect, notice shown; pdf.js renders it (black rectangle at the right place, white page); red pen over the black rectangle, yellow highlighter, typed text; tap selects all 3 pages, lasso doesn't, Delete + Undo; kill -9, reopen: pages, ink and text all back; Export PDF writes a file; **re-importing the exported file shows the black rectangle, red ink, yellow highlighter and text on the pages**; alignment measured against the original: highlighter centre off 0.26 px, pen vertical centre off 0.15 px, ends 0/0 px.

**Key decisions**
- PDF pages are items (not a separate page model): one infinite canvas, so ink can cross page gaps; `NoteSession` still journals `pages[0]` only.
- Export is vector ink over the original pages (not a screenshot); text boxes are the only rasterised element.
- Pages are locked; only the whole imported document moves/scales/deletes.

**Exact outputs Stage 8 needs**
- Timing data already exists: every `Stroke` has `t0` (Date.now() at pen-down) and per-point `t` (ms since `t0`), enough to replay writing in sync with audio.
- Audio files: store via `VaultAdapter.writeBytes` in `attachments/` (same pattern as `MediaStore.save` / `PdfStore.save`: hash name, written before journaling).
- Suggested model: `NoteFileV2.pages[0].recordings?: {id, src, startedAt (epoch ms), durationMs}[]` + journal fields (like `ia/ir`), so a stroke's offset into a recording = `stroke.t0 + point.t - recording.startedAt`.
- Electron needs microphone permission (`session.setPermissionRequestHandler` in `electron/main.cjs`) and, for packaged macOS builds, `NSMicrophoneUsageDescription` via electron-builder `mac.extendInfo`.
- Toolbar/HUD: add record/play controls in `src/ink/Toolbar.tsx` or a separate bar in `InkCanvas.tsx`; strokes are drawn from `StrokeIndex` so "tap a stroke -> seek" needs hit-testing (`strokeHit` in `src/ink/edit.ts` already exists).

**Not done / known gaps**
- Tested only with generated PDFs (rotation/crop verified by unit tests of the math, not rendered end-to-end) and a headless sandbox; not tried with real textbooks, scanned PDFs, huge files, forms, or on a Mac (native Save dialog untested; the test hook bypasses it).
- Pages above ~3x zoom get soft (render cap 2560 px wide; no tiled re-render yet).
- No per-page move/delete/reorder, no blank pages, no inserting pages from another PDF into the middle.
- Source-PDF form fields/links/annotations are not guaranteed to survive export (pdf-lib `copyPages`); password-protected PDFs can't be imported.
- Text boxes in the export are images (not selectable). No searchable text layer for imported PDFs (Stage 9 could add pdf.js text search).
- Export covers PDF pages only; notes without PDFs get no Export button (general export is Stage 10).
- Stage 4-6 gaps still apply (no real-pen test, etc.).

**Run it:** `npm install && npm run app:dev` (new deps: pdfjs-dist, pdf-lib). Tests: `npx tsx scripts/test-ink.ts`, `test-store.ts`, `test-items.ts`, `test-pdf.ts`.
