/** [x, y, pressure 0..1, ms since stroke start]; x/y are WORLD coordinates. */
export type StrokePoint = [x: number, y: number, pressure: number, t: number];
export interface Stroke {
  id: string;
  tool: "pen" | "highlighter";
  color: string;
  width: number; // world units (scales with zoom)
  t0: number; // Date.now() at stroke start (used for audio sync in Stage 8)
  simulatePressure?: boolean; // true for mouse input (no real pressure)
  points: StrokePoint[];
}
export interface View { x: number; y: number; zoom: number }
/** A note on template pages: template id + number of A4 pages stacked top to bottom. No setup = the unlimited canvas. */
export interface PageSetup { t: string; n: number; h?: number }
/** A note is one infinite page; `pages` stays an array for PDF import (Stage 7). */
export interface Page { id: string; strokes: Stroke[] }
/** Compact on-disk stroke (v2). `p` = base64 of zig-zag varint deltas of x*100, y*100, pressure*1000, t per point. */
export interface StrokeRec { id: string; t: "p" | "h"; c: string; w: number; t0: number; s?: 1; n: number; b: [number, number, number, number]; p: string }
/** Non-ink objects on the canvas. World units, like strokes. Immutable: an edit replaces the item (same id). */
export interface TextItem { id: string; k: "text"; x: number; y: number; w: number; text: string; size: number; color: string; font?: string } // font = id from the font library (none = the normal font)
export interface ImageItem { id: string; k: "image"; x: number; y: number; w: number; h: number; src: string } // src = vault-relative "attachments/<hash>.<ext>"
/** One page of an imported PDF, placed in world space (pages are stacked top to bottom). `doc` groups the pages of one import. `page` is 1-based. Locked background: ink is separate. */
export interface PdfPageItem { id: string; k: "pdf"; x: number; y: number; w: number; h: number; src: string; page: number; doc: string }
/** A brush picture stamped into the page (from the brush library), tinted with `color`. x, y, w, h = where it is on the page. */
export interface StampItem { id: string; k: "stamp"; x: number; y: number; w: number; h: number; brush: string; color: string }
export type ShapeKind = "rect" | "ellipse" | "line" | "arrow" | "diamond" | "triangle" | "star";
export type ShapeFill = "none" | "hachure" | "cross-hatch" | "zigzag" | "solid";
/** A hand-drawn looking shape (drawn with Rough.js). `seed` makes the wobble the same every time; fx/fy: a line or arrow runs from the right / bottom edge to the left / top. */
export interface ShapeItem { id: string; k: "shape"; shape: ShapeKind; x: number; y: number; w: number; h: number; color: string; sw: number; fill: ShapeFill; rough: number; seed: number; fx?: boolean; fy?: boolean }
export type Item = TextItem | ImageItem | PdfPageItem | StampItem | ShapeItem;
/** An audio recording. `startedAt` is epoch ms (same clock as Stroke.t0), so a stroke point's offset into the audio is
 *  stroke.t0 + point.t - startedAt. `open` = still being recorded / not finalised (set while recording, cleared on stop or recovery). */
export interface Recording { id: string; src: string; startedAt: number; durationMs: number; open?: true }
/** Snapshot file `<Title>.note.json` (v2). Journal lines in `<Title>.note.journal` with q > seq are replayed on open. */
export interface NoteFileV2 { version: 2; id: string; createdAt: number; updatedAt: number; seq: number; view?: View; pages: { id: string; strokes: StrokeRec[]; items?: Item[]; recordings?: Recording[]; setup?: PageSetup }[] }
export interface JournalLine { q: number; a?: StrokeRec[]; r?: string[]; ia?: Item[]; ir?: string[]; ra?: Recording[]; rr?: string[]; v?: View; pg?: PageSetup | null }
/** Legacy v1 file (Stages 1-4): full stroke objects. Still readable; rewritten as v2 on first save. */
export interface NoteDoc {
  version: 1;
  id: string;
  createdAt: number;
  updatedAt: number;
  pages: Page[];
  view?: View; // last camera; saved along with the next ink save
}
export interface TreeNode { name: string; path: string; kind: "folder" | "note"; children?: TreeNode[] }
export interface DirEntry { name: string; kind: "file" | "directory" }
