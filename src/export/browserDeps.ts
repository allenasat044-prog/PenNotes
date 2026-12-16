import type { ShapeItem, StampItem, TextItem } from "../vault/types";
import { paintItem, rasterBounds } from "../ink/items";
import { ensureTip, tipCanvas } from "../brushes/registry";
import { loadFont } from "../fonts/registry";

const blobBytes = async (cv: HTMLCanvasElement) => new Uint8Array(await (await new Promise<Blob>((r) => cv.toBlob((b) => r(b!), "image/png"))).arrayBuffer());

export const browserDeps = {
  /** Text, brush stamps and sketch shapes as a picture (the PDF export draws them as images). */
  async rasterizeText(t: TextItem | StampItem | ShapeItem): Promise<Uint8Array> {
    if (t.k === "stamp") await ensureTip(t.brush);
    if (t.k === "text" && t.font) await loadFont(t.font);
    const b = rasterBounds(t), K = 3, cv = document.createElement("canvas");
    cv.width = Math.ceil((b.maxX - b.minX) * K); cv.height = Math.ceil((b.maxY - b.minY) * K);
    const ctx = cv.getContext("2d")!;
    ctx.scale(K, K); ctx.translate(-b.minX, -b.minY);
    paintItem(ctx, t, { image: () => null, pdf: () => null, stamp: (id, c) => tipCanvas(id, c) });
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
