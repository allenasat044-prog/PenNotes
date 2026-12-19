import type { Item, Recording, Stroke, TextItem } from "../vault/types";

/** Typed text of a note in reading order (top to bottom, then left to right). */
export function collectTyped(items: Item[]): string {
  const t = items.filter((i): i is TextItem => i.k === "text" && !!i.text.trim());
  t.sort((a, b) => (Math.abs(a.y - b.y) < 12 ? a.x - b.x : a.y - b.y));
  return t.map((i) => i.text.trim()).join("\n\n");
}
/** Changes whenever the handwriting changes (a stroke added, erased or replaced), so a saved reading of it can be told apart from a stale one. */
export function inkSignature(strokes: Stroke[]): string {
  let h = 0x811c9dc5, n = 0;
  for (const s of strokes) {
    if (s.tool !== "pen") continue;
    n++;
    for (let i = 0; i < s.id.length; i++) { h ^= s.id.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    h ^= s.points.length; h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${n}-${h.toString(16)}`;
}
/** Short fingerprint of any text (to notice that a saved summary is out of date). */
export function textSig(t: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${t.length}-${h.toString(16)}`;
}

export const MAX_NOTE_CHARS = 60_000;
/** Keep the start and the end when a note is longer than the AI can read at once. */
export function clipText(t: string, max = MAX_NOTE_CHARS): string {
  if (t.length <= max) return t;
  const gap = "\n\n[... the middle of the notes is left out because they are very long ...]\n\n", keep = Math.floor((max - gap.length) / 2);
  return t.slice(0, keep) + gap + t.slice(t.length - keep);
}

export interface NoteSources { typed: string; handwriting: string; transcripts: { rec: Recording; text: string }[] }
const mmss = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
/** Everything the AI is allowed to know about a note, as one labelled text. */
export function buildNoteText(src: NoteSources): string {
  const parts: string[] = [];
  if (src.typed.trim()) parts.push(`## Typed notes\n${src.typed.trim()}`);
  if (src.handwriting.trim()) parts.push(`## Handwritten notes (read from the page)\n${src.handwriting.trim()}`);
  for (const t of src.transcripts) if (t.text.trim()) parts.push(`## Audio transcript (${mmss(t.rec.durationMs)})\n${t.text.trim()}`);
  return clipText(parts.join("\n\n"));
}
export const isEmptyNote = (src: NoteSources, hasInk: boolean) => !src.typed.trim() && !hasInk && !src.transcripts.some((t) => t.text.trim());
