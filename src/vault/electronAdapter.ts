import type { VaultAdapter } from "./adapter";
/** Desktop backend: Node fs in Electron's main process, reached through the preload bridge (window.pen). */
export class ElectronAdapter implements VaultAdapter {
  private get fs() { return window.pen!.fs; }
  list = (dir: string) => this.fs.list(dir);
  read = (p: string) => this.fs.read(p);
  write = (p: string, data: string) => this.fs.write(p, data);
  exists = (p: string) => this.fs.exists(p);
  mkdir = (p: string) => this.fs.mkdir(p);
  remove = (p: string) => this.fs.remove(p);
  move = (a: string, b: string) => this.fs.move(a, b);
}
