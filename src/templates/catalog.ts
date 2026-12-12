/** The note templates (Flexcil A4 pages). Pure data: the pictures live in artwork.ts and thumbs.ts. */
export interface TemplateInfo {
  id: string;
  name: string;
  group: string;
  /** Dark paper: the pen/text palettes switch to light colours. */
  dark: boolean;
  /** Paper colour, shown until the page picture has loaded. */
  paper: string;
  /** Page height in world units (the page is 794 wide): 1123 = A4, 1028 = US Letter. */
  h: number;
  /** Added by the user (stored in the vault), not built in. */
  custom?: boolean;
}

import { PACK } from "./pack";

const BASE: TemplateInfo[] = [
  { id: "lined-white", name: "Lined, white", group: "Lined", dark: false, paper: "#ffffff", h: 1123 },
  { id: "college-blue", name: "College ruled, blue (Letter)", group: "Lined", dark: false, paper: "#ffffff", h: 1028 },
  { id: "lined-yellow", name: "Lined, yellow", group: "Lined", dark: false, paper: "#fef4c3", h: 1123 },
  { id: "lined-dark", name: "Lined, dark", group: "Lined", dark: true, paper: "#2d2d2f", h: 1123 },
  { id: "grid-white", name: "Grid, white", group: "Grid", dark: false, paper: "#ffffff", h: 1123 },
  { id: "grid-yellow", name: "Grid, yellow", group: "Grid", dark: false, paper: "#fef4c3", h: 1123 },
  { id: "grid-dark", name: "Grid, dark", group: "Grid", dark: true, paper: "#2d2d2f", h: 1123 },
  { id: "legal-white", name: "Legal pad, white", group: "Legal pad", dark: false, paper: "#ffffff", h: 1123 },
  { id: "legal-yellow", name: "Legal pad, yellow", group: "Legal pad", dark: false, paper: "#fef4c3", h: 1123 },
  { id: "legal-dark", name: "Legal pad, dark", group: "Legal pad", dark: true, paper: "#2d2d2f", h: 1123 },
  { id: "halloween-house", name: "Haunted house", group: "October theme", dark: true, paper: "#6f5182", h: 1123 },
  { id: "halloween-ghosts", name: "Friendly ghosts", group: "October theme", dark: true, paper: "#6f5182", h: 1123 },
];
/** Built in: the first twelve above plus the extra pack (see scripts/make-pack.py). */
export const TEMPLATES: TemplateInfo[] = [...BASE, ...PACK];
export const DEFAULT_TEMPLATE = "lined-white";
export const CUSTOM_GROUP = "My templates";

// templates the user added (they live in the vault, see custom.ts)
let custom: TemplateInfo[] = [];
const subs = new Set<() => void>();
export const setCustomTemplates = (list: TemplateInfo[]) => { custom = list; subs.forEach((f) => f()); };
export const customTemplates = () => custom;
export const subscribeTemplates = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const allTemplates = (): TemplateInfo[] => [...TEMPLATES, ...custom];
/** Group names in picker order; "My templates" last, and only when there are some. */
export const groupNames = () => [...new Set(allTemplates().map((t) => t.group))];

/** Unknown ids (a note made by a newer version, or a template that was deleted) fall back to the first template instead of failing. */
export const templateOf = (id: string): TemplateInfo => allTemplates().find((t) => t.id === id) ?? TEMPLATES[0];
