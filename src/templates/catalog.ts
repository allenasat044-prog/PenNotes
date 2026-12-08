/** The note templates (Flexcil A4 pages). Pure data: the pictures live in artwork.ts and thumbs.ts. */
export interface TemplateInfo {
  id: string;
  name: string;
  group: string;
  /** Dark paper: the pen/text palettes switch to light colours. */
  dark: boolean;
  /** Paper colour, shown until the page picture has loaded. */
  paper: string;
}

export const TEMPLATES: TemplateInfo[] = [
  { id: "lined-white", name: "Lined, white", group: "Lined", dark: false, paper: "#ffffff" },
  { id: "lined-yellow", name: "Lined, yellow", group: "Lined", dark: false, paper: "#fef4c3" },
  { id: "lined-dark", name: "Lined, dark", group: "Lined", dark: true, paper: "#2d2d2f" },
  { id: "grid-white", name: "Grid, white", group: "Grid", dark: false, paper: "#ffffff" },
  { id: "grid-yellow", name: "Grid, yellow", group: "Grid", dark: false, paper: "#fef4c3" },
  { id: "grid-dark", name: "Grid, dark", group: "Grid", dark: true, paper: "#2d2d2f" },
  { id: "legal-white", name: "Legal pad, white", group: "Legal pad", dark: false, paper: "#ffffff" },
  { id: "legal-yellow", name: "Legal pad, yellow", group: "Legal pad", dark: false, paper: "#fef4c3" },
  { id: "legal-dark", name: "Legal pad, dark", group: "Legal pad", dark: true, paper: "#2d2d2f" },
  { id: "halloween-house", name: "Haunted house", group: "October theme", dark: true, paper: "#6f5182" },
  { id: "halloween-ghosts", name: "Friendly ghosts", group: "October theme", dark: true, paper: "#6f5182" },
];
export const DEFAULT_TEMPLATE = "lined-white";
export const GROUPS = [...new Set(TEMPLATES.map((t) => t.group))];

/** Unknown ids (a note made by a newer version) fall back to the first template instead of failing. */
export const templateOf = (id: string): TemplateInfo => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];
