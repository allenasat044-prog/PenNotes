// Run: npx tsx scripts/test-prefs.ts   (settings validation, pressure curves, shortcut rebinding, storage)
import { DEFAULT_KEYS, DEFAULT_PREFS, KEY_ACTIONS, _clearCache, applyPressure, getPrefs, keyLabel, normalizePrefs, rebind, resetPrefs, setPrefs } from "../src/prefs";
let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: () => null, length: 0 } as Storage;

ok(JSON.stringify(normalizePrefs(null)) === JSON.stringify(DEFAULT_PREFS), "nothing stored -> defaults");
ok(JSON.stringify(normalizePrefs("junk")) === JSON.stringify(DEFAULT_PREFS) && JSON.stringify(normalizePrefs([1, 2])) === JSON.stringify(DEFAULT_PREFS), "wrong types -> defaults");
{
  const p = normalizePrefs({ theme: "purple", fingerDraws: "yes", pressureCurve: "x", palmMs: 12345, holdMs: -1, defaultTemplate: 5 });
  ok(p.theme === "system" && p.fingerDraws === false && p.pressureCurve === "normal" && p.palmMs === 600 && p.holdMs === 600 && p.defaultTemplate === "ask", "invalid values fall back one by one");
  const q = normalizePrefs({ theme: "dark", fingerDraws: true, pressureCurve: "firm", palmMs: 0, holdMs: 900, defaultTemplate: "grid-dark" }, (id) => id === "grid-dark");
  ok(q.theme === "dark" && q.fingerDraws && q.pressureCurve === "firm" && q.palmMs === 0 && q.holdMs === 900 && q.defaultTemplate === "grid-dark", "valid values are kept (palm Off = 0 is valid)");
  ok(normalizePrefs({ defaultTemplate: "gone" }, () => false).defaultTemplate === "ask" && normalizePrefs({ defaultTemplate: "" }).defaultTemplate === "", "unknown default template -> ask; blank canvas is allowed");
}
{
  const k = normalizePrefs({ keys: { pen: "KeyZ", highlighter: "KeyZ", eraser: "Space", lasso: "Escape", text: "Digit5" } }).keys;
  ok(k.pen === "KeyZ" && k.text === "Digit5", "valid keys kept");
  ok(k.highlighter === "KeyH" && k.eraser === "KeyE" && k.lasso === "KeyL", "duplicate / invalid keys get their default back");
  const all = Object.values(normalizePrefs({ keys: { pen: "KeyH" } }).keys).filter(Boolean);
  ok(new Set(all).size === all.length, "no two actions ever share a key");
  ok(normalizePrefs({ keys: { pen: "KeyH" } }).keys.highlighter === "", "an action whose default key was taken is left unassigned instead of clashing");
}
{
  const r = rebind(DEFAULT_KEYS, "pen", "KeyQ");
  ok(r.ok && r.keys.pen === "KeyQ" && DEFAULT_KEYS.pen === "KeyP", "rebind returns new keys without changing the old object");
  const c = rebind(DEFAULT_KEYS, "pen", "KeyE");
  ok(!c.ok && /Eraser/.test(c.error), "rebind refuses a key another action uses and names it");
  ok(!rebind(DEFAULT_KEYS, "pen", "Space").ok && !rebind(DEFAULT_KEYS, "pen", "Escape").ok && !rebind(DEFAULT_KEYS, "pen", "Delete").ok && !rebind(DEFAULT_KEYS, "pen", "ShiftLeft").ok, "Space, Esc, Delete and modifiers are reserved");
  ok(rebind(DEFAULT_KEYS, "pen", "KeyP").ok, "keeping the same key is fine");
  ok(keyLabel("KeyQ") === "Q" && keyLabel("Digit7") === "7", "key labels");
  ok(KEY_ACTIONS.every((a) => DEFAULT_KEYS[a.id]) && new Set(Object.values(DEFAULT_KEYS)).size === KEY_ACTIONS.length, "default keys are complete and unique");
}
{
  const f = (c: "soft" | "normal" | "firm") => [0, 0.25, 0.5, 0.75, 1].map((p) => applyPressure(p, c));
  ok(f("normal").join() === "0,0.25,0.5,0.75,1", "normal curve is the identity");
  ok(f("soft").every((v, i) => v >= f("normal")[i]) && f("firm").every((v, i) => v <= f("normal")[i]), "soft >= normal >= firm");
  ok(["soft", "normal", "firm"].every((c) => applyPressure(0, c as "soft") === 0 && applyPressure(1, c as "soft") === 1 && applyPressure(5, c as "soft") === 1 && applyPressure(-1, c as "soft") === 0), "ends fixed, input clamped");
  ok(f("firm").every((v, i, a) => !i || v >= a[i - 1]), "curves never go down");
}
{
  _clearCache(); mem.clear();
  ok(getPrefs().theme === "system", "first run: defaults");
  setPrefs({ theme: "dark", fingerDraws: true });
  ok(JSON.parse(mem.get("pen.prefs")!).theme === "dark", "changes are stored");
  _clearCache(); ok(getPrefs().theme === "dark" && getPrefs().fingerDraws === true, "and read back after a restart");
  mem.set("pen.prefs", "{broken"); _clearCache(); ok(getPrefs().theme === "system", "damaged storage -> defaults");
  setPrefs({ palmMs: 1000, keys: { ...DEFAULT_KEYS, pen: "KeyQ" } }); resetPrefs();
  ok(JSON.stringify(getPrefs()) === JSON.stringify(DEFAULT_PREFS), "reset restores every default");
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
