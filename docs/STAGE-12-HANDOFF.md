# Stage 12 Handoff, part 1 (Note templates) -> paste into the next Stage 12 chat

**Completed**
- **Templates = finite pages.** A note can now sit on stacked A4 pages (794 x 1123 world units each, 48 gap) with a template picture. Ink, text and pictures exist only on the pages: the pen cannot start on the desk and is held inside the page it started on; everything is clipped to the pages; text boxes start fully inside a page; pasted/dropped images are placed (and shrunk to at most 90 %) inside a page; selections cannot be moved or scaled off the pages; plugin `note.addStrokes` is clamped onto the page of its first point. Camera cannot leave the pages (80 units of desk). PDF import is refused on template notes (notice); notes that already have imported PDF pages cannot get a template.
- **11 templates** from the Flexcil PDFs: Lined / Grid / Legal pad x white, yellow, dark; October theme "Haunted house" and "Friendly ghosts" (the two identical October 2 PDFs are one template). Dark paper (dark ones + October) switches the pen/text palette to six light colours (same slot, `fitPalette`), the text editor background, and the eraser cursor has a light halo.
- **Picker:** "New note" asks for a template first (dialog with thumbnails, last choice remembered in `localStorage["pen.lastTemplate"]`, "Blank, unlimited canvas" is the first tile). In a note: toolbar **Template…** (change template, or back to Blank; asks first if ink would be hidden or the paper turns light/dark), **+ Page** (max 50), **- Page** (only while the last page is empty). Blank notes work exactly as before.
- **Saved in the note file:** `pages[0].setup = { t: <template id>, n: <page count> }` in the snapshot, journal line `pg` (also for crash recovery); absent = unlimited canvas, so old notes and old app versions are unaffected. Template/page changes are not part of undo. Unknown template ids fall back to "Lined, white"; damaged setup opens as a blank note.
- **Export:** PNG (whole note = all pages, or what is on screen) draws the template; PDF = one A4 sheet per page with the template as background and vector ink on top.

**Added after part 1**
- Toolbar tool buttons are icons (`src/ui/icons.tsx`, original line icons that follow the theme; Laser plugin tool uses the laser icon). Swap artwork by editing that file.
- Full-screen writing: toolbar button or F key toggles `body.focus-mode` (hides sidebar and title bar; template pages are re-fitted to the new width).
- **Settings page** (sidebar > Settings…, `src/ui/SettingsView.tsx`, options in `src/prefs.ts`, stored in `localStorage["pen.prefs"]`, validated on read): theme System/Light/Dark (`data-theme` on `<html>`, CSS variables), pressure feel (soft/normal/firm applied to pen pressure), finger writes (one finger writes with Pen/Highlighter, two fingers pinch; a second finger cancels the stroke), palm-rejection time, hold-to-snap time, default page for new notes ("ask"/blank/template id), rebindable letter/digit shortcuts for the 6 tools + full-screen (conflicts refused; Space/Esc/Delete/Ctrl-combos stay fixed), reset. Tests: `npx tsx scripts/test-prefs.ts`.
- **Release pipeline:** `build/icon.png` (1024 px, original artwork) and `build/entitlements.mac.plist`; `package.json` build config (mac dmg+zip x64/arm64 unsigned, win nsis+zip x64, linux AppImage+tar.gz x64, `artifactName` pattern, only `dist`, `electron` and `fflate` are packed: 64 MB -> 3.6 MB asar); scripts `dist:mac|win|linux`. `.github/workflows/release.yml`: on push to `main` (not md/docs-only) test job (tsc + 9 suites) -> 3-OS build matrix -> one GitHub Release `v<major.minor>.<run number>` with SHA256SUMS. Verified here: YAML parses, Linux AppImage + tar.gz built, packaged app starts under a virtual display. NOT verified: the macOS and Windows jobs, and the Actions run itself (first push will show).
- **Precise lasso** (`src/ink/lassoSplit.ts`, tests `scripts/test-lasso.ts`): `splitByLasso` cuts each crossing stroke along the loop (densify to 3 units, bisection for the exact crossing, pieces share the crossing point, same colour/width/t0, new ids); fully-inside strokes are selected untouched; items are picked when >= half of their box is inside (`itemMostlyInside`). The cut is applied at once and journaled (`splitOp` in InkCanvas) but is NOT a history step: dropping the selection (Esc, tool change, tap elsewhere, undo/redo, closing) reverts it exactly; any action on the pieces (move/scale/delete/cut) composes cut + action into ONE undo step (`composeOps`).
- **Clipboard for selections:** Copy/Cut/Paste/Select all. Desktop app: Edit menu items Cut/Copy/Select All send IPC commands (`main.cjs` -> `App.tsx` -> `runEditor`), Copy writes a marker `pennotes-clip:<id>` to the system clipboard via IPC `clip:write`, Paste is the normal `paste` role + the existing paste handler, which recognises the marker; in a browser the DOM copy/cut events are used. Paste offsets 24 units per paste and stays on template pages. Typing in a field keeps normal text cut/copy/select-all. Ctrl/Cmd+Backspace deletes the selection.
- **Resizable text boxes:** drag grip on the right edge of the text box being edited (width saved in the item's `w`, limited to the page on templates).
- **Icon toolbar:** undo, redo, trash, template, add/remove page, insert, export icons in `src/ui/icons.tsx`.
- `README.md` with usage, formats, status and a gap list.

**Key decisions**
- Page pictures are PNGs (2382 px wide = 3x the page, 128-colour palette, 13-45 KB each) stored as **data-URL TypeScript modules** in `src/templates/art/<id>.ts`, loaded lazily (one chunk each). Reason: the app loads from `file://`, where a normal image would taint the export canvas and cannot be read back for the PDF.
- The pictures are the Flexcil artwork including its small footer text; replace the module contents to change that.
- Pure logic lives in `src/templates/pages.ts` and `catalog.ts` (no DOM) so it is unit-tested; drawing is `paintBase(..., { pages })` in `src/ink/render.ts`.

**Exact outputs the next part needs**
- `src/templates/catalog.ts` (`TEMPLATES`, `templateOf`, `DEFAULT_TEMPLATE`), `pages.ts` (`PAGE_W/H`, `pageAt`, `clampCamera`, `normalizeSetup`, ...), `artwork.ts` (`artBitmap`, `artBytes`), `thumbs.ts` (generated).
- `PageSetup { t: string; n: number }` in `src/vault/types.ts`; `NoteSession.setPageSetup()`, `OpenInfo.setup`; `Vault.createNote(dir, title, setup?)`.
- `useDialogs().pickTemplate(title, currentId, okLabel, allowBlank)` -> id, `""` for blank, `null` if cancelled.
- Regenerate pictures: `python3 scripts/make-templates.py <folder with the Flexcil PDFs>` (needs poppler + Pillow; not needed to run the app).
- Tests: `npx tsx scripts/test-templates.ts` (catalog, geometry, setup saved/recovered, template PDF); all 8 earlier suites still pass.

**Tested**
- Unit tests above, `tsc --noEmit`, `vite build`.
- In headless Chromium with the real `NoteView` on an in-memory vault (25 checks): pen on page / refused on desk / clamped at the page edge, picker (12 tiles, preselected), template saved, palette switch, + Page / - Page rules incl. undo, text tool only on pages, camera limits, template PDF (1 A4 page) and PNG (1588 x 2246) downloads, Blank restores the unlimited canvas, no console errors.

**Not done / known gaps**
- Not tried in the real Electron window, with a real pen, or on a real Mac (the sandbox has no Electron/pen): please test drawing, the picker and export there first.
- Ink written on one paper stays in its colour when the template changes (a dark pen on dark paper is hard to see; the app warns before such a switch). No "recolour ink" command.
- A template note has no per-page template (all pages share one), no page reorder/delete-in-the-middle, no A5/Letter sizes, no landscape.
- Pages are not shown in the library thumbnails (the library has none yet). Search is unchanged.
- Remaining Stage 12 list: more gestures (double-tap, scribble, tilt), plugin CPU limits, app icon, signing/notarisation, entitlements, auto-update, CSP for the main window, performance profiling, installers, publishing.

**Run it:** `npm run app:dev` (no new packages). New note > pick a template.
