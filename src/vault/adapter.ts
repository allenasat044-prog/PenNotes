import type { DirEntry } from "./types";
/** Storage backend. Paths are POSIX-style, relative to the vault root ("" = root). */
export interface VaultAdapter {
  list(dir: string): Promise<DirEntry[]>;
  read(path: string): Promise<string>;
  /** Must be atomic: a crash mid-write may never corrupt the existing file. */
  write(path: string, data: string): Promise<void>;
  /** Size and modified time, or null if missing. Lets the library index skip notes that have not changed. */
  stat(path: string): Promise<{ size: number; mtimeMs: number } | null>;
  /** Binary files (images in attachments/). writeBytes must be atomic like write. */
  readBytes(path: string): Promise<Uint8Array>;
  writeBytes(path: string, data: Uint8Array): Promise<void>;
  /** Append raw bytes (audio chunks while recording). */
  appendBytes(path: string, data: Uint8Array): Promise<void>;
  /** Append to a file (creating it). Used for the journal. */
  append(path: string, data: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  mkdir(path: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** Works for files and folders (recursive). Fails if `to` exists. */
  move(from: string, to: string): Promise<void>;
}
