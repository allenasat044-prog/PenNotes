export interface Page { id: string; strokes: unknown[] } // strokes filled in Stage 2/5
export interface NoteDoc {
  version: 1;
  id: string;
  createdAt: number;
  updatedAt: number;
  pages: Page[];
  scratch: string; // TEMP dev field to prove autosave; removed in Stage 2
}
export interface TreeNode { name: string; path: string; kind: "folder" | "note"; children?: TreeNode[] }
export interface DirEntry { name: string; kind: "file" | "directory" }
