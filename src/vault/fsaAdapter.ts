import type { VaultAdapter } from "./adapter";
import type { DirEntry } from "./types";

type Dir = FileSystemDirectoryHandle;
const split = (p: string): [string, string] => {
  const i = p.lastIndexOf("/");
  return i < 0 ? ["", p] : [p.slice(0, i), p.slice(i + 1)];
};

/** File System Access API backend (Chromium). Local disk only, no network.
 *  createWritable() writes to a swap file and commits on close(), so writes are atomic.
 *  A TauriFsAdapter (write temp + rename) implements the same interface later. */
export class FsaAdapter implements VaultAdapter {
  constructor(private root: Dir) {}

  private async dir(path: string, create = false): Promise<Dir> {
    let h = this.root;
    for (const part of path.split("/").filter(Boolean)) h = await h.getDirectoryHandle(part, { create });
    return h;
  }
  async list(dir: string): Promise<DirEntry[]> {
    const d: any = await this.dir(dir);
    const out: DirEntry[] = [];
    for await (const [name, h] of d.entries()) out.push({ name, kind: h.kind === "file" ? "file" : "directory" });
    return out;
  }
  async read(path: string) {
    const [d, n] = split(path);
    return (await (await (await this.dir(d)).getFileHandle(n)).getFile()).text();
  }
  async write(path: string, data: string) {
    const [d, n] = split(path);
    const fh = await (await this.dir(d, true)).getFileHandle(n, { create: true });
    const w = await fh.createWritable();
    await w.write(data);
    await w.close();
  }
  async stat(path: string) {
    const [d, n] = split(path);
    try { const f = await (await (await this.dir(d)).getFileHandle(n)).getFile(); return { size: f.size, mtimeMs: f.lastModified }; } catch { return null; }
  }
  async readBytes(path: string) {
    const [d, n] = split(path);
    return new Uint8Array(await (await (await (await this.dir(d)).getFileHandle(n)).getFile()).arrayBuffer());
  }
  async writeBytes(path: string, data: Uint8Array) {
    const [d, n] = split(path);
    const w = await (await (await this.dir(d, true)).getFileHandle(n, { create: true })).createWritable();
    await w.write(data as unknown as BufferSource);
    await w.close();
  }
  async appendBytes(path: string, data: Uint8Array) {
    const [d, n] = split(path);
    const fh = await (await this.dir(d, true)).getFileHandle(n, { create: true });
    const size = (await fh.getFile()).size;
    const w = await fh.createWritable({ keepExistingData: true });
    await w.seek(size);
    await w.write(data as unknown as BufferSource);
    await w.close();
  }
  async append(path: string, data: string) { // browser fallback; O(file) but journals are small (compacted at ~2 MB)
    const [d, n] = split(path);
    const fh = await (await this.dir(d, true)).getFileHandle(n, { create: true });
    const size = (await fh.getFile()).size;
    const w = await fh.createWritable({ keepExistingData: true });
    await w.seek(size);
    await w.write(data);
    await w.close();
  }
  async exists(path: string) {
    const [d, n] = split(path);
    try {
      const parent = await this.dir(d);
      try { await parent.getFileHandle(n); return true; }
      catch { await parent.getDirectoryHandle(n); return true; }
    } catch { return false; }
  }
  async mkdir(path: string) { await this.dir(path, true); }
  async remove(path: string) {
    const [d, n] = split(path);
    await (await this.dir(d)).removeEntry(n, { recursive: true });
  }
  private async copy(from: string, to: string): Promise<void> {
    const [d, n] = split(from);
    const parent = await this.dir(d);
    try {
      await parent.getFileHandle(n);
      await this.write(to, await this.read(from));
    } catch {
      await this.mkdir(to);
      for (const e of await this.list(from)) await this.copy(`${from}/${e.name}`, `${to}/${e.name}`);
    }
  }
  async move(from: string, to: string) {
    if (await this.exists(to)) throw new Error("A file or folder with that name already exists.");
    await this.copy(from, to);
    await this.remove(from);
  }
}
