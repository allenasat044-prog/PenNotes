import type { DirEntry } from "./vault/types";
export interface PenApi {
  vault: { get(): Promise<{ root: string; name: string }>; choose(): Promise<{ root: string; name: string } | null>; reveal(): Promise<string> };
  fs: {
    list(dir: string): Promise<DirEntry[]>; read(p: string): Promise<string>; write(p: string, data: string): Promise<void>;
    exists(p: string): Promise<boolean>; mkdir(p: string): Promise<void>; remove(p: string): Promise<void>; move(a: string, b: string): Promise<void>;
  };
  onMenu(cb: (cmd: string) => void): () => void;
  flushed(): void;
}
declare global { interface Window { pen?: PenApi } }
