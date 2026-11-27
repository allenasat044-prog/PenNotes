# Stage 2 Handoff (Canvas and Pressure Ink) -> paste into Stage 3

**Completed**
- `InkCanvas` component: two stacked canvases (committed strokes + live stroke), Pointer Events, DPR-aware, ResizeObserver.
- Pressure ink: `perfect-freehand` turns [x,y,pressure] into variable-width outlines drawn as cached `Path2D`. Real pressure for pen; simulated (speed-based) for mouse.
- Palm rejection: touch is ignored while a pen is hovering/touching (600 ms window); a pen landing cancels any active touches.
- Camera over world coordinates: finger drag = pan, two-finger pinch = zoom around the fingers, wheel = pan, Ctrl/Cmd+wheel or trackpad pinch = zoom, Space+drag / middle mouse = pan. Zoom 10%-800%, HUD with -, +, Reset view.
- Strokes persist: each finished stroke calls `onChange(strokes)` -> NoteView autosave (800 ms). Dot grid gives pan feedback.
- Stage 1 `scratch` field removed (old notes load fine; field is dropped on load).

**Key decisions**
- Pen and mouse draw; fingers only navigate (pen-only writing). A "finger draws" toggle can come in Stage 4.
- Camera = `{x,y,zoom}`, x/y is the world point at the viewport's top-left; `screen = (world - cam) * zoom`. Not persisted yet (resets to 0,0,1).
- Stroke width is in world units (ink scales with zoom). Default ink `#17202b`, width 4, on an always-light canvas (ignores dark theme on purpose).
- One infinite page per note; `pages` kept as an array for PDF import (Stage 7). Code uses `pages[0]`.
- Points stored rounded: x,y 2 decimals, pressure 3 decimals, t = integer ms since stroke start; `t0` = absolute start time (for Stage 8 audio sync).
- Pen eraser/barrel buttons (`e.button !== 0`) are ignored until Stage 4.

**Exact outputs Stage 3 needs**
- `src/vault/types.ts`: `StrokePoint=[x,y,pressure,t]`, `Stroke{id,tool:"pen",color,width,t0,simulatePressure?,points}`, `Page{id,strokes:Stroke[]}`.
- `src/ink/render.ts`: `Camera`, `toWorld`, `clampZoom`, `applyCamera`, `buildPath`, `paintStroke`, `clear`, and `paintBase(ctx, strokes, cam, dpr)` which currently loops over ALL strokes. Stage 3 should replace that loop with a spatial index (grid/R-tree) + visible-bounds culling and cached tiles/bitmaps.
- `src/ink/InkCanvas.tsx`: props `{initial: Stroke[]; onChange(strokes)}`; holds `strokes` ref (mutated in place), `cam` ref, `scheduleBase()` redraw. Add each new stroke to the spatial index where `strokes.current.push(stroke)` happens in `onUp`.
- Needs a per-stroke bounding box (compute from points + width, cache in a WeakMap).

**Not done / known gaps**
- Only type-check + build verified. NOT tested on real pen hardware or in a browser. First thing to do: `npm run dev`, draw with a pen/mouse, reload, confirm strokes persist and pressure varies.
- Whole-note JSON rewrite on every save (fine for now; Stage 5 makes it incremental).
- No undo/redo, eraser, colors, widths (Stage 4). Camera not saved. No pen-prediction/latency tuning yet.
- Full redraw on every pan/zoom frame is O(all strokes): that is exactly the Stage 3 problem.

**Run it:** `npm install && npm run dev` (Chrome/Edge).
