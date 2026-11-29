# Stage 6 Handoff (Text, Images and Media) -> paste into Stage 7

**Completed**
- **Items model.** Non-ink objects live beside strokes: `TextItem {id,k:"text",x,y,w,text,size,color}` and `ImageItem {id,k:"image",x,y,w,h,src}` (`src/vault/types.ts`, world units). Items are immutable; an edit removes the old object and adds a new one that may keep the same id. Stored in `NoteFileV2.pages[0].items` and journaled as `JournalLine.ia` (add) / `ir` (remove ids); removes apply before adds. Same crash recovery/compaction as strokes. `OpenInfo` now returns `{strokes, items, view}`; `Op` has optional `removedItems`/`addedItems`.
- **Text tool (T).** Click empty canvas -> text box (300 wide) opens in a focused `<textarea>` overlay glued to the canvas while panning/zooming; Escape, Ctrl/Cmd+Enter, clicking elsewhere, a toolbar click, or closing the window commits (`registerPreFlush`). Click existing text with the Text tool (or double-click it) to edit. Empty text deletes/discards. Sizes 16/22/32/48, 6 colors, remembered.
- **Canvas text** is drawn with `fillText` (word wrap in `wrapText`, line height 1.3) so it zooms with ink; cached layout per item.
- **Images.** Toolbar "Image…", paste (Ctrl/Cmd+V with an image on the clipboard), or drag & drop. Stored once per content as `attachments/<sha256-16>.<png|jpg|gif|webp>` (identical images deduplicated; written BEFORE the journal line that references it; type detected by magic bytes; 25 MB cap; clear error otherwise). Placed at view centre / drop point, up to 60% of view width. Pasted plain text becomes a text box.
- **Select tool now handles items + ink together:** lasso selects ink (>=50% inside) and items (centre inside); a tap selects the topmost ink under the pointer, else the item; drag inside to move; corner handle scales uniformly (text size and image height scale too); Delete; undo/redo for everything.
- **Draw order:** images/text under highlighter under pen ink.
- **Plumbing.** `VaultAdapter.readBytes/writeBytes` (atomic, Electron IPC + browser fallback); `MediaStore` (`src/vault/media.ts`) caches decoded `ImageBitmap`s; Electron main blocks all navigation so a dropped file can't replace the UI; renderer cancels window dragover/drop.
- **Fixes found while testing:** tap-select cleared the selection (null vs []), opening a note wrote a view line (auto-fit no longer persists), toolbar wrapped to 2 rows and shifted the canvas (now one non-wrapping row that scrolls horizontally, scrollbar hidden).

**Tested**
- `npx tsx scripts/test-items.ts` (19 checks): wrapping, bounds, hit-testing, transform, magic-byte sniffing, MediaStore save/dedupe/reject/load, items through journal replay, replace, delete, undo-swap. `test-store.ts` and `test-ink.ts` still pass.
- Real Electron (headless) end-to-end with synthetic input, 21 checks, incl. `kill -9` then reopen: text tool open/type/commit, text actually drawn (pixel count), pasted image saved + drawn at view centre, dropped image under the pointer, move, undo/redo, corner-scale keeping aspect, tap-select, Delete, undo, edit existing text, pen ink on top, then after the kill: 3 items + 1 stroke recovered, red/blue images and text drawn again. (E2E scripts are not in the repo; they use sandbox paths.)

**Key decisions**
- Items are an array scanned linearly each paint (visible-rect test); no spatial index yet (fine for hundreds-low thousands).
- Attachment paths are vault-root-relative, so notes can be renamed/moved freely.
- Undo history still not persisted.

**Exact outputs Stage 7 needs**
- PDF pages should reuse this machinery: suggested model is a third item kind `PdfPageItem {id,k:"pdf",x,y,w,h,src:"attachments/<hash>.pdf",page:number}` placed top-to-bottom in world space at the bottom of the z-order, rendered by pdf.js into an `ImageBitmap` cache (like `MediaStore.get`), at a resolution that follows zoom. Ink stays in the existing stroke layer, so annotations are separate from the PDF (needed for export).
- `MediaStore.save` is image-only; add a PDF path (`writeBytes` already exists; accept `%PDF` magic).
- `paintItems`/`ItemLayer` (`src/ink/items.ts`) is where new item kinds get drawn; `itemBounds`, `hitItem`, `transformItem` need a case for each kind. `InkCanvas.tsx` `insertImage` is the template for an "Import PDF" action.
- `NoteSession` journals only `pages[0]`; a PDF as stacked items needs no multi-page change.
- Export (Stage 10) must iterate items + strokes in draw order.

**Not done / known gaps**
- Not verified on a real Mac: Cmd+V paste via the menu role and dragging a real file from Finder were tested only with synthetic ClipboardEvent/DragEvent. Not tested with a real pen or IME text input.
- Text: no bold/italic/fonts/alignment, no width-only resize (scaling changes font size), editor wrap can differ slightly from canvas wrap for very long words.
- Images: no crop/rotate/flip; SVG unsupported; animated GIFs show first frame; no alt text.
- Eraser ignores items (use Select + Delete). Deleting items/notes leaves their files in `attachments/` (no garbage collection yet; Stage 10).
- Toolbar scrollbar is hidden: on very narrow windows the right-hand controls (Image…, Undo, Redo) need a horizontal swipe/scroll.
- Stage 4/5 gaps still apply.

**Run it:** `npm install && npm run app:dev`. Tests: `npx tsx scripts/test-ink.ts`, `test-store.ts`, `test-items.ts`.
