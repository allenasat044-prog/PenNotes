export const API_VERSION = 1;
/** What a plugin may ask for. Shown to the user before it is enabled; every API call is checked against the granted list. */
export const PERMISSIONS = {
  commands: "Add commands you can run from the Commands… menu",
  toolbar: "Add buttons to the toolbar",
  tools: "Add pen tools and draw temporary overlays (like a laser pointer) on the canvas",
  export: "Add export formats to Export…",
  "note:read": "Read the open note: its typed text and the shape of your strokes",
  "note:write": "Add strokes to the open note (undoable)",
} as const;
export type Permission = keyof typeof PERMISSIONS;

export interface Manifest { id: string; name: string; version: string; description: string; apiVersion: number; main: string; permissions: Permission[] }
export type PluginStatus = "disabled" | "starting" | "running" | "error" | "needs-approval";
export interface PluginInfo { manifest: Manifest; dir: string; status: PluginStatus; error?: string; log: string[] }

export type Shape =
  | { type: "path"; points: [number, number][]; width: number; color: string; alpha: number }
  | { type: "circle"; x: number; y: number; r: number; color: string; alpha: number };

export interface CommandSpec { id: string; name: string }
export interface ButtonSpec { id: string; label: string; title?: string }
export interface ToolSpec { id: string; label: string }
export interface ExportSpec { id: string; label: string; ext: string }

/** The way the host talks to ONE plugin. Real implementation: a sandboxed iframe. Tests use an in-memory fake. */
export interface Transport { ready: Promise<void>; post(msg: unknown): void; onMessage(cb: (msg: unknown) => void): void; dispose(): void }

/** What the canvas offers plugins about the open note. */
export interface NoteApi {
  info(): { title: string; strokes: number; items: number; text: string; bounds: [number, number, number, number] | null };
  strokes(opts: { points: boolean; limit: number }): unknown[];
  addStrokes(list: { points: [number, number, number, number][]; color: string; width: number; tool: "pen" | "highlighter"; simulatePressure: boolean }[]): number;
}
export interface PointerEvt { x: number; y: number; pressure: number; t: number; zoom: number; down: boolean }
