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

interface ThumbFs { readBytes(p: string): Promise<Uint8Array>; writeBytes(p: string, d: Uint8Array): Promise<void>; remove(p: string): Promise<void>; mkdir(p: string): Promise<void> }
/** Give a copied note the preview picture of the original (best effort). */
export async function copyThumb(fs: ThumbFs, from: string, to: string) { try { const b = await fs.readBytes(thumbPath(from)); await fs.mkdir(THUMB_DIR); await fs.writeBytes(thumbPath(to), b); } catch { /* no preview yet */ } }
/** A moved or renamed note keeps its preview picture (the picture is named after the path). */
export async function moveThumb(fs: ThumbFs, from: string, to: string) { await copyThumb(fs, from, to); try { await fs.remove(thumbPath(from)); } catch { /* ignore */ } }
