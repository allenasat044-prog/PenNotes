/** App-wide preferences (this computer, not the vault): theme, touch/pen behaviour, shortcuts, default template.
 *  Stored in localStorage["pen.prefs"]. Everything read from storage is validated, so a damaged value falls back to the default. */
export type Theme = "system" | "light" | "dark";
export type Curve = "soft" | "normal" | "firm";
export type KeyAction = "pen" | "highlighter" | "eraser" | "lasso" | "text" | "listen" | "focus";
export interface Prefs {
  theme: Theme;
  fingerDraws: boolean;            // one finger writes with the Pen / Highlighter (two fingers still pan and zoom)
  pressureCurve: Curve;
  pressureMax: number;             // the hardest pressure this pen really reports (0.3..1); calibrated on the pen test pad
  stabilizer: number;              // hand-shake smoothing 0 (off) .. 0.9
  predictInk: boolean;             // draw the line a few samples ahead of the pen while writing (less lag)
  tiltShading: boolean;
  autoAddPage: boolean;            // scrolling on past the last page adds a page (template notes)            // the pencil writes wider when the pen is held flat
  palmMs: number;                  // fingers are ignored this long after the pen was near (0 = off)
  holdMs: number;                  // hold still this long at the end of a stroke to snap it
  defaultTemplate: string;         // "ask" = pick for each new note, "" = blank canvas, otherwise a template id
  autoUpdateCheck: boolean;        // desktop app: look for a newer version when PenNotes starts (about once a day)
  keys: Record<KeyAction, string>; // KeyboardEvent.code per action
}
export const KEY_ACTIONS: { id: KeyAction; label: string }[] = [
  { id: "pen", label: "Pen" }, { id: "highlighter", label: "Highlighter" }, { id: "eraser", label: "Eraser" }, { id: "lasso", label: "Select" },
  { id: "text", label: "Text" }, { id: "listen", label: "Listen" }, { id: "focus", label: "Full-screen writing" },
];
export const DEFAULT_KEYS: Record<KeyAction, string> = { pen: "KeyP", highlighter: "KeyH", eraser: "KeyE", lasso: "KeyL", text: "KeyT", listen: "KeyA", focus: "KeyF" };
export const DEFAULT_PREFS: Prefs = { theme: "dark", fingerDraws: false, pressureCurve: "normal", pressureMax: 1, stabilizer: 0, predictInk: true, tiltShading: true, autoAddPage: true, palmMs: 600, holdMs: 600, defaultTemplate: "ask", autoUpdateCheck: true, keys: DEFAULT_KEYS };
export const PALM_CHOICES = [{ v: 0, l: "Off" }, { v: 300, l: "Short" }, { v: 600, l: "Normal" }, { v: 1000, l: "Long" }];
export const STABILIZER_CHOICES = [{ v: 0, l: "Off" }, { v: 0.3, l: "Low" }, { v: 0.6, l: "Medium" }, { v: 0.9, l: "High" }];
export const HOLD_CHOICES = [{ v: 400, l: "Quick" }, { v: 600, l: "Normal" }, { v: 900, l: "Slow" }];
const KEY_OK = /^(Key[A-Z]|Digit[0-9])$/;

/** Pressure 0..1 -> 0..1. Soft = light touch gives thicker lines, firm = you must press harder. */
export const applyPressure = (p: number, c: Curve) => Math.pow(Math.min(1, Math.max(0, p)), c === "soft" ? 0.6 : c === "firm" ? 1.7 : 1);
export const keyLabel = (code: string) => code.replace(/^Key|^Digit/, "");

/** Sanitise whatever was stored. */
export function normalizePrefs(raw: unknown, knownTemplate: (id: string) => boolean = () => true): Prefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, d = DEFAULT_PREFS;
  const pick = <T,>(v: unknown, ok: T[], dflt: T): T => (ok.includes(v as T) ? (v as T) : dflt);
  const keys = { ...DEFAULT_KEYS }, rk = (r.keys && typeof r.keys === "object" ? r.keys : {}) as Record<string, unknown>, used = new Set<string>();
  for (const a of KEY_ACTIONS) { const v = rk[a.id]; if (typeof v === "string" && KEY_OK.test(v) && !used.has(v)) { keys[a.id] = v; used.add(v); } else keys[a.id] = "";}
  for (const a of KEY_ACTIONS) if (!keys[a.id]) { // an action without a valid unique key gets its default back, unless another action took it
    const dk = DEFAULT_KEYS[a.id]; keys[a.id] = used.has(dk) ? "" : dk; if (keys[a.id]) used.add(dk);
  }
  const dt = r.defaultTemplate;
  return {
    theme: pick(r.theme, ["system", "light", "dark"] as Theme[], d.theme),
    fingerDraws: r.fingerDraws === true,
    pressureCurve: pick(r.pressureCurve, ["soft", "normal", "firm"] as Curve[], d.pressureCurve),
    pressureMax: typeof r.pressureMax === "number" && isFinite(r.pressureMax) ? Math.round(Math.min(1, Math.max(0.3, r.pressureMax)) * 100) / 100 : d.pressureMax,
    stabilizer: pick(r.stabilizer, STABILIZER_CHOICES.map((c) => c.v), d.stabilizer),
    predictInk: r.predictInk !== false,
    tiltShading: r.tiltShading !== false,
    autoAddPage: r.autoAddPage !== false,
    palmMs: pick(r.palmMs, PALM_CHOICES.map((c) => c.v), d.palmMs),
    holdMs: pick(r.holdMs, HOLD_CHOICES.map((c) => c.v), d.holdMs),
    defaultTemplate: dt === "ask" || dt === "" || (typeof dt === "string" && knownTemplate(dt)) ? (dt as string) : d.defaultTemplate,
    autoUpdateCheck: r.autoUpdateCheck !== false,
    keys,
  };
}

/** Give `action` the key `code`. Refuses keys that are not a letter/digit or that another action already uses. */
export function rebind(keys: Record<KeyAction, string>, action: KeyAction, code: string): { ok: true; keys: Record<KeyAction, string> } | { ok: false; error: string } {
  if (!KEY_OK.test(code)) return { ok: false, error: "Use a letter or a number key." };
  const other = KEY_ACTIONS.find((a) => a.id !== action && keys[a.id] === code);
  if (other) return { ok: false, error: `${keyLabel(code)} is already used for ${other.label}.` };
  return { ok: true, keys: { ...keys, [action]: code } };
}

// ---- store ----
const KEY = "pen.prefs";
let cache: Prefs | null = null;
const subs = new Set<() => void>();
const store = (): Storage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };
export function getPrefs(known?: (id: string) => boolean): Prefs {
  if (cache) return cache;
  let raw: unknown = null;
  try { raw = JSON.parse(store()?.getItem(KEY) || "null"); } catch { /* damaged: defaults */ }
  return (cache = normalizePrefs(raw, known));
}
export function setPrefs(p: Partial<Prefs>) {
  cache = normalizePrefs({ ...getPrefs(), ...p });
  try { store()?.setItem(KEY, JSON.stringify(cache)); } catch { /* ignore */ }
  applyTheme(); subs.forEach((f) => f());
}
export const resetPrefs = () => setPrefs({ ...DEFAULT_PREFS, keys: { ...DEFAULT_KEYS } });
export const subscribePrefs = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const _clearCache = () => { cache = null; };

/** Dark when the user chose dark, or chose System and the OS is dark. */
export const isDarkTheme = () => { const t = getPrefs().theme; return t === "dark" || (t === "system" && typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches); };
export function applyTheme() {
  if (typeof document === "undefined") return;
  const t = getPrefs().theme, el = document.documentElement;
  if (t === "system") delete el.dataset.theme; else el.dataset.theme = t;
}
