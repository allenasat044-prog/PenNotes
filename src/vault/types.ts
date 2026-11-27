/** [x, y, pressure 0..1, ms since stroke start]; x/y are WORLD coordinates. */
export type StrokePoint = [x: number, y: number, pressure: number, t: number];
export interface Stroke {
  id: string;
  tool: "pen"; // highlighter/eraser arrive in Stage 4
  color: string;
  width: number; // world units (scales with zoom)
  t0: number; // Date.now() at stroke start (used for audio sync in Stage 8)
  simulatePressure?: boolean; // true for mouse input (no real pressure)
  points: StrokePoint[];
}
export interface View { x: number; y: number; zoom: number }
/** A note is one infinite page; `pages` stays an array for PDF import (Stage 7). */
export interface Page { id: string; strokes: Stroke[] }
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
