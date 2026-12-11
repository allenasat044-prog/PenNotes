/** Small preview pictures of notes for the note list: .pennotes/thumbs/<key>.png, made while you write and when you leave a note. */
export const THUMB_DIR = ".pennotes/thumbs";
export const THUMB_W = 360; // pixels; shown at about 56 px wide (crisp on retina)
/** Short, stable file name for a note path (FNV-1a), so odd characters in note names never matter. */
export function thumbKey(path: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < path.length; i++) { h ^= path.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
export const thumbPath = (notePath: string) => `${THUMB_DIR}/${thumbKey(notePath)}.png`;
