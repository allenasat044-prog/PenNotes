import type { VaultAdapter } from "./adapter";

type Decode = (b: Blob) => Promise<ImageBitmap>;
const MAX_BYTES = 25_000_000;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** Identify by magic bytes (clipboard/drop MIME types are unreliable). */
export function sniffImage(b: Uint8Array): keyof typeof MIME | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  return null;
}
export async function sha16(b: Uint8Array) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", b as unknown as BufferSource));
  return [...d.slice(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Images live in <vault>/attachments/<hash>.<ext>. Identical images are stored once. Paths are vault-relative, so notes can move freely. */
export class MediaStore {
  private cache = new Map<string, Promise<ImageBitmap | null>>();
  constructor(private fs: VaultAdapter, private decode: Decode = (b) => createImageBitmap(b)) {}

  async save(blob: Blob): Promise<{ src: string; w: number; h: number }> {
    if (blob.size > MAX_BYTES) throw new Error("That image is larger than 25 MB.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const ext = sniffImage(bytes);
    if (!ext) throw new Error("Unsupported image. Use PNG, JPEG, GIF or WebP.");
    const bmp = await this.decode(new Blob([bytes as unknown as BlobPart], { type: MIME[ext] }));
    const src = `attachments/${await sha16(bytes)}.${ext}`;
    if (!(await this.fs.exists(src))) await this.fs.writeBytes(src, bytes); // written BEFORE any journal line references it
    this.cache.set(src, Promise.resolve(bmp));
    return { src, w: bmp.width, h: bmp.height };
  }
  get(src: string): Promise<ImageBitmap | null> {
    let p = this.cache.get(src);
    if (!p) {
      p = this.fs.readBytes(src).then((b) => { const ext = sniffImage(b); return ext ? this.decode(new Blob([b as unknown as BlobPart], { type: MIME[ext] })) : null; }).catch(() => null);
      this.cache.set(src, p);
    }
    return p;
  }
  bytesOf(src: string) { return this.fs.readBytes(src); }
  dispose() { for (const p of this.cache.values()) p.then((b) => b?.close?.()); this.cache.clear(); }
}
