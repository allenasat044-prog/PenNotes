import type { VaultAdapter } from "../vault/adapter";
import { API_VERSION, type ButtonSpec, type CommandSpec, type ExportSpec, type Manifest, type NoteApi, type Permission, type PluginInfo, type PointerEvt, type Shape, type ToolSpec, type Transport } from "./types";
import { MAX_CODE, grantSignature, parseManifest } from "./manifest";
import { cleanShapes } from "./overlay";
import { SAMPLES } from "./samples";

export const PLUGIN_DIR = ".pennotes/plugins";
const STATE_FILE = ".pennotes/plugins.json";
const SPEC_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/, EXT = /^[a-z0-9]{1,8}$/;
const MAX_REGISTRATIONS = 50, MAX_LOG = 30, MAX_SETTINGS_BYTES = 50_000, MAX_EXPORT_BYTES = 50_000_000;
const KIND_PERMISSION = { command: "commands", button: "toolbar", tool: "tools", export: "export" } as const;
type Kind = keyof typeof KIND_PERMISSION;
interface Persisted { version: 1; plugins: Record<string, { enabled: boolean; grant: string; settings: Record<string, unknown> }> }
interface Entry {
  info: PluginInfo; code: string;
  transport?: Transport; onReady?: () => void; onFail?: (m: string) => void;
  reg: { command: Map<string, CommandSpec>; button: Map<string, ButtonSpec>; tool: Map<string, ToolSpec>; export: Map<string, ExportSpec> };
  overlay: Shape[]; calls: Map<number, { res: (v: unknown) => void; rej: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>; seq: number;
}
/** Where "the user turned this plugin on, approving exactly these permissions" is remembered. The app keeps it on THIS computer (not in the vault),
 *  so a backup or shared vault can never switch plugins on by itself. Without a store (tests) it lives in the vault file. */
export interface ApprovalStore { load(): Record<string, { enabled: boolean; grant: string }>; save(v: Record<string, { enabled: boolean; grant: string }>): void }
const emptyReg = () => ({ command: new Map(), button: new Map(), tool: new Map(), export: new Map() });

export class PluginHost {
  private entries = new Map<string, Entry>();
  private state: Persisted = { version: 1, plugins: {} };
  private subs = new Set<() => void>();
  private overlaySubs = new Set<() => void>();
  private note: NoteApi | null = null;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private dirty = false;
  constructor(private fs: VaultAdapter, private makeTransport: () => Transport, private o: { initTimeoutMs?: number; callTimeoutMs?: number; approvals?: ApprovalStore } = {}) {}

  subscribe(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  subscribeOverlay(f: () => void) { this.overlaySubs.add(f); return () => { this.overlaySubs.delete(f); }; }
  private emit() { this.subs.forEach((f) => f()); }
  attachNote(api: NoteApi) { this.note = api; }
  detachNote() { this.note = null; }

  // ---------- discovery + state ----------
  async load() {
    try { const j = JSON.parse(await this.fs.read(STATE_FILE)); if (j?.version === 1 && j.plugins) this.state = j; } catch { /* first run */ }
    if (this.o.approvals) { // the vault file may say "enabled" (it could have come from someone else's backup): only this computer's own approvals count
      for (const st of Object.values(this.state.plugins)) { st.enabled = false; st.grant = ""; }
      for (const [id, v] of Object.entries(this.o.approvals.load())) { const st = (this.state.plugins[id] ??= { enabled: false, grant: "", settings: {} }); st.enabled = !!v.enabled; st.grant = String(v.grant ?? ""); }
    }
    await this.discover();
    await Promise.all([...this.entries.values()].map((e) => this.maybeStart(e)));
    this.emit();
  }
  private async discover() {
    for (const e of this.entries.values()) this.stop(e, false);
    this.entries.clear();
    let dirs: string[] = [];
    try { dirs = (await this.fs.list(PLUGIN_DIR)).filter((d) => d.kind === "directory").map((d) => d.name).sort(); } catch { /* no plugins folder yet */ }
    for (const dir of dirs) {
      const base = `${PLUGIN_DIR}/${dir}`;
      const bad = (error: string): Entry => ({ info: { manifest: { id: dir, name: dir, version: "?", description: "", apiVersion: API_VERSION, main: "main.js", permissions: [] }, dir, status: "error", error, log: [] }, code: "", reg: emptyReg(), overlay: [], calls: new Map(), seq: 0 });
      let e: Entry;
      try {
        const parsed = parseManifest(JSON.parse(await this.fs.read(`${base}/manifest.json`)));
        if (!parsed.ok) e = bad(parsed.error);
        else if (parsed.manifest.id !== dir) e = bad(`The folder name must match the plugin id (“${parsed.manifest.id}”).`);
        else {
          const code = await this.fs.read(`${base}/${parsed.manifest.main}`);
          e = code.length > MAX_CODE ? bad("main.js is larger than 500 KB.") : { info: { manifest: parsed.manifest, dir, status: "disabled", log: [] }, code, reg: emptyReg(), overlay: [], calls: new Map(), seq: 0 };
        }
      } catch (err) { e = bad(err instanceof SyntaxError ? "manifest.json is not valid JSON." : "Missing manifest.json or main.js."); }
      if (!this.entries.has(e.info.manifest.id)) this.entries.set(e.info.manifest.id, e);
    }
  }
  /** Write the bundled example plugins into the vault (never overwrites an existing folder). */
  async installSamples(): Promise<number> {
    let n = 0;
    for (const s of SAMPLES) {
      if (await this.fs.exists(`${PLUGIN_DIR}/${s.id}/manifest.json`)) continue;
      await this.fs.write(`${PLUGIN_DIR}/${s.id}/manifest.json`, JSON.stringify(s.manifest, null, 2));
      await this.fs.write(`${PLUGIN_DIR}/${s.id}/main.js`, s.code); n++;
    }
    await this.reload();
    return n;
  }
  async reload() { await this.flush(); await this.discover(); await Promise.all([...this.entries.values()].map((e) => this.maybeStart(e))); this.emit(); }
  list(): PluginInfo[] { return [...this.entries.values()].map((e) => e.info); }
  private save() {
    this.o.approvals?.save(Object.fromEntries(Object.entries(this.state.plugins).filter(([, v]) => v.enabled).map(([id, v]) => [id, { enabled: true, grant: v.grant }])));
    this.dirty = true; clearTimeout(this.saveTimer); this.saveTimer = setTimeout(() => { this.flush().catch(() => {}); }, 400);
  }
  async flush() { clearTimeout(this.saveTimer); if (!this.dirty) return; this.dirty = false; await this.fs.write(STATE_FILE, JSON.stringify(this.state)); }

  // ---------- enable / disable ----------
  private async maybeStart(e: Entry) {
    if (e.info.status === "error") return;
    const st = this.state.plugins[e.info.manifest.id];
    if (!st?.enabled) { e.info.status = "disabled"; return; }
    if (st.grant !== grantSignature(e.info.manifest)) { e.info.status = "needs-approval"; return; } // it now asks for something you did not approve
    await this.start(e);
  }
  /** The UI shows the permission list and asks first; calling this records that the user approved exactly these permissions. */
  async enable(id: string) {
    const e = this.entries.get(id); if (!e || e.info.status === "error") return;
    const st = (this.state.plugins[id] ??= { enabled: false, grant: "", settings: {} });
    st.enabled = true; st.grant = grantSignature(e.info.manifest); this.save();
    if (e.info.status !== "running") await this.start(e);
    this.emit();
  }
  disable(id: string) {
    const e = this.entries.get(id), st = this.state.plugins[id];
    if (st) { st.enabled = false; this.save(); }
    if (e) { this.stop(e, true); e.info.status = e.info.status === "error" ? "error" : "disabled"; }
    this.emit();
  }
  private async start(e: Entry) {
    this.stop(e, false);
    e.info.status = "starting"; e.info.error = undefined; this.emit();
    const t = (e.transport = this.makeTransport());
    t.onMessage((m) => this.handle(e, m));
    const started = new Promise<void>((res, rej) => { e.onReady = res; e.onFail = (msg) => rej(new Error(msg)); });
    try {
      await t.ready;
      t.post({ t: "init", code: e.code, pluginId: e.info.manifest.id, apiVersion: API_VERSION });
      await Promise.race([started, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("The plugin did not start within a few seconds.")), this.o.initTimeoutMs ?? 4000))]);
      e.info.status = "running";
    } catch (err) { this.fail(e, err instanceof Error ? err.message : String(err)); }
    this.emit();
  }
  private fail(e: Entry, message: string) { this.stop(e, false); e.info.status = "error"; e.info.error = message; }
  private stop(e: Entry, clearLog: boolean) {
    e.transport?.dispose(); e.transport = undefined;
    for (const c of e.calls.values()) { clearTimeout(c.timer); c.rej(new Error("The plugin was stopped.")); }
    e.calls.clear();
    e.reg = emptyReg();
    if (e.overlay.length) { e.overlay = []; this.overlaySubs.forEach((f) => f()); }
    if (clearLog) e.info.log = [];
  }
  dispose() { for (const e of this.entries.values()) this.stop(e, false); this.entries.clear(); this.subs.clear(); this.overlaySubs.clear(); }

  // ---------- what the UI shows ----------
  private running() { return [...this.entries.values()].filter((e) => e.info.status === "running"); }
  commands() { return this.running().flatMap((e) => [...e.reg.command.values()].map((s) => ({ plugin: e.info.manifest.id, pluginName: e.info.manifest.name, ...s }))); }
  buttons() { return this.running().flatMap((e) => [...e.reg.button.values()].map((s) => ({ plugin: e.info.manifest.id, pluginName: e.info.manifest.name, ...s }))); }
  /** id = "<plugin>:<tool>", the string stored as the active tool. */
  tools() { return this.running().flatMap((e) => [...e.reg.tool.values()].map((s) => ({ id: `${e.info.manifest.id}:${s.id}`, label: s.label, pluginName: e.info.manifest.name }))); }
  exportFormats() { return this.running().flatMap((e) => [...e.reg.export.values()].map((s) => ({ plugin: e.info.manifest.id, pluginName: e.info.manifest.name, ...s }))); }
  overlayShapes(): Shape[] { return this.running().flatMap((e) => e.overlay); }

  // ---------- host -> plugin ----------
  toolEvent(toolId: string, phase: "down" | "move" | "up", ev: PointerEvt) {
    const i = toolId.indexOf(":"); if (i < 0) return;
    const e = this.entries.get(toolId.slice(0, i)); if (!e || e.info.status !== "running" || !e.reg.tool.has(toolId.slice(i + 1))) return;
    const n = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : 0);
    e.transport?.post({ t: "tool", tool: toolId.slice(i + 1), phase, e: { x: n(ev.x), y: n(ev.y), pressure: n(ev.pressure), t: n(ev.t), zoom: n(ev.zoom), down: !!ev.down } });
  }
  private call(e: Entry, kind: Kind, target: string, arg?: unknown): Promise<unknown> {
    if (!e.transport || e.info.status !== "running") return Promise.reject(new Error("The plugin is not running."));
    return new Promise((res, rej) => {
      const id = ++e.seq;
      const timer = setTimeout(() => { e.calls.delete(id); rej(new Error(`“${e.info.manifest.name}” took too long to answer.`)); }, this.o.callTimeoutMs ?? 15000);
      e.calls.set(id, { res, rej, timer });
      e.transport!.post({ t: "invoke", id, kind, target, arg });
    });
  }
  async runCommand(plugin: string, id: string): Promise<string> {
    const e = this.entries.get(plugin); if (!e?.reg.command.has(id)) throw new Error("That command is no longer available.");
    const v = await this.call(e, "command", id);
    return typeof v === "string" ? v.slice(0, 500) : "";
  }
  async clickButton(plugin: string, id: string): Promise<string> {
    const e = this.entries.get(plugin); if (!e?.reg.button.has(id)) throw new Error("That button is no longer available.");
    const v = await this.call(e, "button", id);
    return typeof v === "string" ? v.slice(0, 500) : "";
  }
  /** Ask an export plugin to convert the open note; returns the bytes and a file name. */
  async runExport(plugin: string, id: string, baseName: string): Promise<{ bytes: Uint8Array; name: string }> {
    const e = this.entries.get(plugin), spec = e?.reg.export.get(id);
    if (!e || !spec) throw new Error("That export format is no longer available.");
    const v = (await this.call(e, "export", id)) as { text?: unknown; base64?: unknown } | null;
    let bytes: Uint8Array;
    if (v && typeof v.text === "string") bytes = new TextEncoder().encode(v.text);
    else if (v && typeof v.base64 === "string") { try { const b = atob(v.base64); bytes = Uint8Array.from(b, (c) => c.charCodeAt(0)); } catch { throw new Error("The plugin returned data that is not valid base64."); } }
    else throw new Error("The export plugin must return {text: …} or {base64: …}.");
    if (bytes.length > MAX_EXPORT_BYTES) throw new Error("The export is larger than 50 MB.");
    return { bytes, name: `${baseName}.${spec.ext}` };
  }

  // ---------- plugin -> host (every call is checked against what the user approved) ----------
  private granted(e: Entry, p: Permission) { return this.state.plugins[e.info.manifest.id]?.grant.split(",").includes(p) ?? false; }
  private log(e: Entry, text: string) { e.info.log.push(String(text).slice(0, 300)); if (e.info.log.length > MAX_LOG) e.info.log.shift(); this.emit(); }
  private handle(e: Entry, raw: unknown) {
    if (!raw || typeof raw !== "object" || typeof (raw as { t?: unknown }).t !== "string") return;
    const m = raw as Record<string, unknown> & { t: string };
    switch (m.t) {
      case "ready": e.onReady?.(); break;
      case "error": e.onFail?.(String(m.text ?? "The plugin failed to start.").slice(0, 300)); break;
      case "log": this.log(e, String(m.text)); break;
      case "register": this.register(e, m.kind as Kind, m.spec); break;
      case "overlay":
        if (!this.granted(e, "tools")) return this.log(e, "Denied: drawing overlays needs the “tools” permission.");
        e.overlay = cleanShapes(m.shapes); this.overlaySubs.forEach((f) => f()); break;
      case "result": { const c = e.calls.get(Number(m.id)); if (!c) return; e.calls.delete(Number(m.id)); clearTimeout(c.timer); if (m.ok) c.res(m.value); else c.rej(new Error(String(m.error))); break; }
      case "rpc": this.rpc(e, Number(m.id), String(m.method), Array.isArray(m.args) ? m.args : []); break;
    }
  }
  private register(e: Entry, kind: Kind, spec: unknown) {
    const perm = KIND_PERMISSION[kind];
    if (!perm) return;
    if (!this.granted(e, perm)) return this.log(e, `Denied: registering a ${kind} needs the “${perm}” permission.`);
    const s = spec as Record<string, unknown> | null;
    const label = String((kind === "command" ? s?.name : s?.label) ?? "").trim().slice(0, 60);
    if (!s || typeof s.id !== "string" || !SPEC_ID.test(s.id) || !label) return this.log(e, `Ignored a ${kind} with an invalid id or name.`);
    const total = e.reg.command.size + e.reg.button.size + e.reg.tool.size + e.reg.export.size;
    if (total >= MAX_REGISTRATIONS) return this.log(e, "Too many registrations.");
    if (kind === "command") e.reg.command.set(s.id, { id: s.id, name: label });
    else if (kind === "button") e.reg.button.set(s.id, { id: s.id, label, title: typeof s.title === "string" ? s.title.slice(0, 120) : undefined });
    else if (kind === "tool") e.reg.tool.set(s.id, { id: s.id, label });
    else { if (typeof s.ext !== "string" || !EXT.test(s.ext)) return this.log(e, "Ignored an export format with an invalid file extension."); e.reg.export.set(s.id, { id: s.id, label, ext: s.ext }); }
    this.emit();
  }
  private rpc(e: Entry, id: number, method: string, args: unknown[]) {
    const reply = (ok: boolean, v: unknown) => e.transport?.post(ok ? { t: "rpc-result", id, ok, value: v } : { t: "rpc-result", id, ok, error: String(v) });
    try {
      const need = (p: Permission) => { if (!this.granted(e, p)) throw new Error(`Permission denied: this needs “${p}”, which you did not approve.`); };
      const note = () => { if (!this.note) throw new Error("No note is open."); return this.note; };
      const id0 = e.info.manifest.id;
      if (method === "note.info") { need("note:read"); reply(true, note().info()); }
      else if (method === "note.strokes") { need("note:read"); const o = (args[0] ?? {}) as { points?: unknown; limit?: unknown }; reply(true, note().strokes({ points: !!o.points, limit: Math.min(20000, Math.max(1, Number(o.limit) || 20000)) })); }
      else if (method === "note.addStrokes") { need("note:write"); reply(true, note().addStrokes(this.cleanStrokes(args[0]))); }
      else if (method === "settings.get") { reply(true, this.state.plugins[id0]?.settings[String(args[0]).slice(0, 100)] ?? null); }
      else if (method === "settings.set") {
        const st = (this.state.plugins[id0] ??= { enabled: false, grant: "", settings: {} });
        const next = { ...st.settings, [String(args[0]).slice(0, 100)]: args[1] };
        if (JSON.stringify(next).length > MAX_SETTINGS_BYTES) throw new Error("Plugin settings are limited to 50 KB.");
        st.settings = next; this.save(); reply(true, true);
      } else throw new Error(`Unknown method ${method}.`);
    } catch (err) { reply(false, err instanceof Error ? err.message : String(err)); }
  }
  private cleanStrokes(raw: unknown) {
    if (!Array.isArray(raw) || raw.length > 200) throw new Error("addStrokes takes a list of at most 200 strokes.");
    const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
    return raw.map((s, k) => {
      const o = (s ?? {}) as Record<string, unknown>, pts = Array.isArray(o.points) ? o.points : [];
      if (pts.length < 1 || pts.length > 5000) throw new Error(`Stroke ${k}: it needs between 1 and 5000 points.`);
      let hasPressure = false;
      const points = pts.map((p, i) => {
        const a = Array.isArray(p) ? p : [], x = num(a[0], -1e7, 1e7), y = num(a[1], -1e7, 1e7);
        if (x === null || y === null) throw new Error(`Stroke ${k}: point ${i} must be [x, y] or [x, y, pressure].`);
        const pr = num(a[2], 0, 1); if (pr !== null) hasPressure = true;
        return [Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round((pr ?? 0.5) * 1000) / 1000, i * 8] as [number, number, number, number];
      });
      return { points, color: typeof o.color === "string" && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : "#17202b", width: num(o.width, 0.5, 200) ?? 4, tool: (o.tool === "highlighter" ? "highlighter" : "pen") as "pen" | "highlighter", simulatePressure: !hasPressure };
    });
  }
}
