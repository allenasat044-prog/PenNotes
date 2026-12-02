import type { VaultAdapter } from "./adapter";
/** Desktop backend: Node fs in Electron's main process via the preload bridge (window.pen).
 *  Bound to ONE vault root, so a session keeps writing to its own folder even if the user switches vaults. */
export class ElectronAdapter implements VaultAdapter {
  constructor(private root: string) {}
  private get fs() { return window.pen!.fs; }
  list = (dir: string) => this.fs.list(this.root, dir);
  read = (p: string) => this.fs.read(this.root, p);
  write = (p: string, data: string) => this.fs.write(this.root, p, data);
  stat = (p: string) => this.fs.stat(this.root, p);
  readBytes = (p: string) => this.fs.readBytes(this.root, p);
  writeBytes = (p: string, data: Uint8Array) => this.fs.writeBytes(this.root, p, data);
  appendBytes = (p: string, data: Uint8Array) => this.fs.appendBytes(this.root, p, data);
  append = (p: string, data: string) => this.fs.append(this.root, p, data);
  exists = (p: string) => this.fs.exists(this.root, p);
  mkdir = (p: string) => this.fs.mkdir(this.root, p);
  remove = (p: string) => this.fs.remove(this.root, p);
  move = (a: string, b: string) => this.fs.move(this.root, a, b);
}
