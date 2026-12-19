import type { DirEntry } from "./vault/types";
import type { UpdateInfo } from "./update";
import type { ReqSpec } from "./ai/providers";
export interface PenApi {
  vault: { get(): Promise<{ root: string; name: string }>; choose(): Promise<{ root: string; name: string } | null>; reveal(sub?: string): Promise<string> };
  fs: {
    list(root: string, dir: string): Promise<DirEntry[]>; read(root: string, p: string): Promise<string>; write(root: string, p: string, data: string): Promise<void>;
    append(root: string, p: string, data: string): Promise<void>;
    stat(root: string, p: string): Promise<{ size: number; mtimeMs: number } | null>; appendBytes(root: string, p: string, data: Uint8Array): Promise<void>; readBytes(root: string, p: string): Promise<Uint8Array>; writeBytes(root: string, p: string, data: Uint8Array): Promise<void>; exists(root: string, p: string): Promise<boolean>; mkdir(root: string, p: string): Promise<void>;
    remove(root: string, p: string): Promise<void>; move(root: string, a: string, b: string): Promise<void>;
  };
  ensureMic(): Promise<boolean>;
  update: {
    version(): Promise<string>; check(): Promise<UpdateInfo>;
    download(asset: { name: string; url: string; size: number }, sumsUrl: string | null): Promise<{ path: string; verified: boolean; sha256: string; bytes: number }>;
    open(file: string): Promise<"opened" | "folder">; page(url: string): Promise<void>;
    onProgress(cb: (p: { received: number; total: number }) => void): () => void;
  };
  /** Smart Notes: sends a request to the AI service from the main process. Streaming replies arrive through onChunk. */
  ai: { fetch(id: string, spec: ReqSpec, stream: boolean): Promise<{ status: number; ok: boolean; text: string }>; abort(id: string): Promise<void>; onChunk(cb: (id: string, text: string) => void): () => void };
  clipboardWrite(text: string): Promise<void>;
  backup: {
    create(): Promise<{ path: string; files: number; skipped: number; bytes: number; size: number } | null>;
    restore(): Promise<{ root: string; name: string } | null>;
    onProgress(cb: (p: { phase: "backup" | "restore"; done: number; total: number; bytes: number }) => void): () => void;
  };
  saveFile(name: string, bytes: Uint8Array): Promise<string | null>;
  onMenu(cb: (cmd: string) => void): () => void;
  flushed(): void;
}
declare global { interface Window { pen?: PenApi } }
