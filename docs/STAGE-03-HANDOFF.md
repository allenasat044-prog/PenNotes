# Stage 3 Handoff (Unlimited Canvas and Performance) -> paste into Stage 4

**Completed**
- `src/ink/bounds.ts`: cached per-stroke world bounding box (padded by stroke width), `intersects`.
- `src/ink/spatial.ts`: `StrokeIndex`, a uniform grid hash (256-unit cells) with `add(stroke)`, `query(rect)` (returns visible strokes in paint order), `bounds()`, `size`. Huge strokes go to a side list; far-zoomed-out queries scan all strokes instead of cells.
- `paintBase(ctx, index, cam, dpr)` now draws only strokes the index returns for the viewport, skips sub-pixel strokes, and below 35% zoom draws a cheap cached polyline (every 3rd point) instead of the full pressure outline. Path2D caches are built lazily, only for strokes actually drawn.
- Infinite in every direction (camera is unbounded float; zoom 2%-800%). New HUD buttons: **Fit all** and **Origin**.
- Camera saved: `NoteDoc.view?: {x,y,zoom}`. Updated (debounced 400 ms) into the in-memory doc without marking it dirty, so it is written with the next ink save. Notes with no saved view open fitted to all ink.
- Perf readout: Ctrl+Shift+P shows `drawn/total strokes · ms` in the HUD and records frame times in `window.__penPerf`.
- `scripts/make-stress-note.mjs "<vault>" [count]` generates a stress note (default 10,000 strokes, ~26 MB).

**Measured** (headless Electron under Xvfb, software rendering, 10,000 strokes, 26 MB note; ms = time to issue draw calls per frame, not GPU raster time)
- Open + parse + index: ~410 ms.
- Fit all (9,478 strokes visible, LOD): avg 5.1 ms, p95 7.3 ms.
- ~29% zoom, 422 visible: avg 0.6 ms. 97% zoom, 48 visible: avg 0.2 ms.

**Key decisions**
- Uniform grid over R-tree: simple, fast inserts while drawing, good for roughly even handwriting density.
- Paint order = insertion order, preserved by sorting query results (matters once highlighter arrives).
- Stroke objects are immutable once committed (caches rely on it). Stage 4 erase/move must REPLACE strokes (new objects) and update the index.
- `view` is not saved on its own (avoids rewriting a 26 MB file on every pan); Stage 5 should make saves incremental.

**Exact outputs Stage 4 needs**
- `StrokeIndex` in `src/ink/spatial.ts` has `add` only. Stage 4 must add `remove(stroke)` and a hit-test query (`query(rect)` + point-to-stroke distance) for the eraser and lasso.
- `InkCanvas.tsx`: tool handling lives in `onDown/onMove/onUp`; committed strokes are in `strokes` (array, save order) and `index`. `onChange(strokes)` is the save hook. The pen eraser/barrel button (`e.button !== 0`) is currently ignored.
- `Stroke.tool` is `"pen"` only; extend to `"highlighter"`. `render.ts` `paintStroke` fills `s.color` opaque: highlighter needs multiply/alpha blending and drawing under the pen strokes.
- Camera helpers: `toWorld`, `fitCamera`, `applyCamera`, `clear` in `src/ink/render.ts`.

**Not done / known gaps**
- Not tested on a real GPU/pen. 10k was tested; 100k+ strokes would need tile/bitmap caching.
- Full-outline path was measured at 97% zoom; the 35-100% zoom band with many strokes visible was not stress-tested.
- Whole note JSON is rewritten on every save (26 MB for the stress note): Stage 5.
- No undo/redo, eraser, colors, or widths yet.

**Run it:** `npm install && npm run app:dev`. Stress note: `node scripts/make-stress-note.mjs ~/Documents/PenNotes\ Vault 10000`, then restart or reopen the folder.
