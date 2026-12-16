// The app ships with no built-in brushes. Add your own with "+ Add brushes" in the Library (Photoshop .abr files or pictures).
// scripts/make-brushes.py can regenerate this file (and src/brushes/tips/<pack>.ts) if you ever want built-in packs again.
export interface BrushInfo { id: string; name: string; pack: string; w: number; h: number; custom?: boolean }
export const BRUSH_PACKS: { id: string; label: string }[] = [];
export const BRUSHES: BrushInfo[] = [];
export const PACK_LOADERS: Record<string, () => Promise<{ default: Record<string, string> }>> = {};
