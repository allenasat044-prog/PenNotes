# Stage 4 Handoff (Tools) -> paste into Stage 5

**Completed**
- Tools (toolbar above canvas; keys P / H / E / L): Pen, Highlighter, Eraser, Select (lasso).
- Presets: 6 pen colors x 3 widths (2/4/8), 5 highlighter colors x 3 widths (14/22/34), 3 eraser sizes (screen px). Settings persist in `localStorage["pen.settings"]` (tool always starts as Pen).
- Highlighter: constant width, 38% alpha, always painted UNDER pens (two-pass `paintBase`).
- Eraser: "Part of stroke" (vector split: densify, drop points in radius, keep runs of >=2 points as new strokes) and "Whole stroke". Pen eraser end (button 5) acts as eraser. Ring cursor shows eraser size.
- Lasso select (stroke selected if >=50% of its points are inside the loop), drag inside to move, drag a corner handle to scale (uniform, anchored at opposite corner, stroke width scales). Live preview uses canvas transforms, no data rewrite until release. Delete key or toolbar "Delete (n)". Esc clears selection.
- Undo/redo: every edit is an `Op {removed: Stroke[], added: Stroke[]}`; history capped at 300, per open note, not saved. Undo/redo clear the selection.
- Hold-to-snap: rest the pen/mouse ~600 ms (<5 px) mid-stroke to snap to a straight line (snaps to 0/45/90 degrees when within ~4 deg) or a circle/ellipse; handwriting/squiggles are left alone. Toggle: "Snap shapes".
- Desktop menu Edit > Undo/Redo (Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z) route to the canvas via `runEditor`; in text inputs they fall back to `document.execCommand`. Ctrl+Y also redoes.

**Tested**
- `npx tsx scripts/test-ink.ts`: 24 unit checks (erase split, index add/remove/query/order, transform, point-in-polygon, shape recognition incl. negatives) - all pass.
- Headless Electron e2e with synthetic mouse/keyboard (not committed): draw, pixel erase, whole-stroke erase, undo/redo, highlighter, color/width, lasso select, move, undo move, corner-scale, Delete, snap, no-snap, with results verified in the saved .note.json - all pass.
- 10k-stroke benchmark re-run after the change: Fit-all avg 10.1 ms (was 5.1), open 827 ms (was 407); the sandbox looked slower overall (load time doubled with unchanged code), so likely noise, but not proven.

**Key decisions**
- Strokes stay immutable. Every edit replaces strokes with new objects; `StrokeIndex` now has `remove`, `has`, lazy `bounds()`.
- Highlighter overlap order is by tool (under pens), then insertion order. Re-added strokes (undo) go on top of their layer.
- `Stroke.tool` = `"pen" | "highlighter"`. No schema version bump; old notes load unchanged.
- Eraser/selection work in world units (eraser radius = screen px / zoom).

**Exact outputs Stage 5 needs**
- Save hook: `onChange(strokes: Stroke[])` is called after EVERY edit (draw, erase, move, undo, redo) with the whole array; `NoteView.onStrokes` stores it and debounces `vault.saveNote` (800 ms), which rewrites the entire JSON. Stage 5 should replace this with incremental/compact persistence (e.g. append-only log or per-chunk files + periodic compaction) and crash recovery.
- Stroke point format: `[x, y, pressure, t]` (x,y 2 decimals; t = ms since `t0`). Pieces created by the eraser keep original points, so t is not zero-based for later pieces.
- `NoteDoc.view` is only saved with the next ink save (still true).
- Undo history is in memory (`hist` ref in `InkCanvas.tsx`); decide whether Stage 5 persists it (probably not).
- Lazy-load idea: `StrokeIndex` + `strokeBounds` already allow loading strokes by region.

**Not done / known gaps**
- Not tested with a real pen, pressure, tilt, or palm rejection; synthetic mouse only. Barrel button/eraser-end behaviour is untested on hardware.
- No finger-draws toggle (fingers only pan/zoom). No rectangle/triangle snapping. No copy/paste/duplicate of selection. No non-uniform scale or rotate.
- Selection is lost on undo/redo. History is lost when you leave the note.
- Highlighter drawn live sits above pens until you lift (then it moves under). Cosmetic.

**Run it:** `npm install && npm run app:dev`. Tests: `npx tsx scripts/test-ink.ts`.
