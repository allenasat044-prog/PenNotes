import type { TextItem } from "../vault/types";
import { itemBounds, paintItem } from "../ink/items";

const blobBytes = async (cv: HTMLCanvasElement) => new Uint8Array(await (await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), "image/png"))).arrayBuffer());

export const browserDeps = {
  async rasterizeText(t: TextItem): Promise<Uint8Array> {
    const b = itemBounds(t), K = 3, cv = document.createElement("canvas");
    cv.width = Math.ceil((b.maxX - b.minX) * K); cv.height = Math.ceil((b.maxY - b.minY) * K);
    const ctx = cv.getContext("2d")!;
    ctx.scale(K, K); ctx.translate(-t.x, -t.y);
    paintItem(ctx, t, { image: () => null, pdf: () => null });
    return blobBytes(cv);
  },
  async toPng(bytes: Uint8Array): Promise<Uint8Array> {
    const bmp = await createImageBitmap(new Blob([bytes as unknown as BlobPart]));
    const cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
    cv.getContext("2d")!.drawImage(bmp, 0, 0); bmp.close();
    return blobBytes(cv);
  },
};

/** Desktop: native Save dialog (main process). Browser: a normal download. Returns where it was saved (or null if cancelled). */
export async function saveFile(name: string, bytes: Uint8Array): Promise<string | null> {
  if (window.pen) return window.pen.saveFile(name, bytes);
  const a = document.createElement("a");
  const ext = name.split(".").pop()?.toLowerCase();
  a.href = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: ext === "png" ? "image/png" : ext === "zip" ? "application/zip" : "application/pdf" }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return name;
}
