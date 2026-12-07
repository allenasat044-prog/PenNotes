// Run: npx tsx scripts/test-plugins.ts
import vm from "node:vm";
import type { VaultAdapter } from "../src/vault/adapter";
import type { DirEntry } from "../src/vault/types";
import { PluginHost, PLUGIN_DIR } from "../src/plugins/host";
import { parseManifest, grantSignature } from "../src/plugins/manifest";
import { cleanShapes, drawOverlay, MAX_SHAPES } from "../src/plugins/overlay";
import { PRELUDE } from "../src/plugins/prelude";
import { SAMPLES } from "../src/plugins/samples";
import type { NoteApi, Transport } from "../src/plugins/types";

class Mem implements VaultAdapter {
  files = new Map<string, string>();
  async list(dir: string): Promise<DirEntry[]> { const out = new Map<string, DirEntry>(); for (const k of this.files.keys()) if (k.startsWith(dir + "/")) { const [h, ...t] = k.slice(dir.length + 1).split("/"); out.set(h, { name: h, kind: t.length ? "directory" : "file" }); } return [...out.values()]; }
  async read(p: string) { const v = this.files.get(p); if (v === undefined) throw new Error("ENOENT " + p); return v; }
  async write(p: string, d: string) { this.files.set(p, d); } async append() {} async appendBytes() {} async readBytes(): Promise<Uint8Array> { return new Uint8Array(); } async writeBytes() {}
  async stat() { return null; } async exists(p: string) { return this.files.has(p); } async mkdir() {} async remove(p: string) { this.files.delete(p); } async move() {}
}
class Fake implements Transport {
  posts: any[] = []; cb: (m: unknown) => void = () => {}; ready = Promise.resolve(); autoReady = true; disposed = false; reply?: (m: any) => void;
  post(m: any) { this.posts.push(m); if (m.t === "init" && this.autoReady) queueMicrotask(() => this.cb({ t: "ready" })); this.reply?.(m); }
  onMessage(c: (m: unknown) => void) { this.cb = c; } dispose() { this.disposed = true; } send(m: unknown) { this.cb(m); }
}
let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const tick = () => new Promise((r) => setTimeout(r, 5));
const mkPlugin = (fs: Mem, id: string, perms: string[], extra: object = {}) => { fs.files.set(`${PLUGIN_DIR}/${id}/manifest.json`, JSON.stringify({ id, name: id.toUpperCase(), version: "1", apiVersion: 1, permissions: perms, ...extra })); fs.files.set(`${PLUGIN_DIR}/${id}/main.js`, "/* code */"); };
const setup = async (fs: Mem, opts = {}) => { const ts: Fake[] = []; const h = new PluginHost(fs, () => { const t = new Fake(); ts.push(t); return t; }, opts); await h.load(); return { h, ts }; };
const note = (): NoteApi & { added: any[] } => ({ added: [], info() { return { title: "T", strokes: 3, items: 1, text: "hello", bounds: [0, 0, 10, 10] }; }, strokes(o) { return [{ id: "s", points: o.points }]; }, addStrokes(l) { (this as any).added.push(...l); return l.length; } });

// ---- manifest ----
{
  const good = { id: "my-plugin", name: "X", version: "1.0", apiVersion: 1, permissions: ["tools", "tools", "note:read"] };
  const r = parseManifest(good); ok(r.ok && r.manifest.permissions.join() === "note:read,tools" && r.manifest.main === "main.js", "valid manifest: defaults filled, permissions de-duplicated and sorted");
  for (const [bad, why] of [[{ ...good, id: "Bad Id" }, "id"], [{ ...good, apiVersion: 2 }, "API version"], [{ ...good, main: "../x.js" }, "main"], [{ ...good, main: "sub/x.js" }, "main"], [{ ...good, permissions: ["root"] }, "permission"], [{ ...good, name: "" }, "name"], [null, "object"]] as [unknown, string][])
    ok(!parseManifest(bad).ok, `rejected: bad ${why}`);
  ok(grantSignature({ ...(r as any).manifest, permissions: ["a"] as any }) !== grantSignature({ ...(r as any).manifest, permissions: ["a", "b"] as any }), "the approval signature changes when permissions change");
}
// ---- overlay ----
{
  const s = cleanShapes([{ type: "circle", x: 1, y: 2, r: 5, color: "red; evil", alpha: 9 }, { type: "circle", x: NaN, y: 0, r: 1 }, { type: "path", points: [[0, 0], [1, "x"], [2, 2]], width: 1e9 }, { type: "bogus" }, "str", null]);
  ok(s.length === 2 && s[0].type === "circle" && (s[0] as any).color === "#d92d20" && s[0].alpha === 1, "overlay: bad colours replaced, NaN shapes and unknown types dropped, alpha clamped");
  ok((s[1] as any).points.length === 2 && (s[1] as any).width === 1000, "overlay: invalid points dropped, width clamped");
  ok(cleanShapes(Array.from({ length: 5000 }, () => ({ type: "circle", x: 0, y: 0, r: 1 }))).length === MAX_SHAPES, `overlay is capped at ${MAX_SHAPES} shapes`);
  const calls: string[] = []; const ctx: any = new Proxy({}, { get: (_t, k) => (typeof k === "string" && /^(save|restore|beginPath|arc|moveTo|lineTo|stroke|fill)$/.test(k) ? () => calls.push(k as string) : undefined), set: () => true });
  drawOverlay(ctx, s); ok(calls.includes("arc") && calls.includes("stroke") && calls[0] === "save" && calls.at(-1) === "restore", "drawOverlay draws circles and paths and restores the canvas state");
}
// ---- the plugin-side API (the real PRELUDE, run in a Node VM like the iframe would) ----
{
  const sent: any[] = []; const listeners: ((e: any) => void)[] = []; const parent = { postMessage: (m: any) => sent.push(m) };
  const g: any = vm.createContext({ parent, Promise, setTimeout, console }); g.window = g; g.addEventListener = (t: string, f: any) => { if (t === "message") listeners.push(f); };
  vm.runInContext(PRELUDE, g);
  const deliver = (m: any) => listeners.forEach((f) => f({ source: parent, data: m }));
  deliver({ t: "init", code: `pennotes.addCommand({id:"hi",name:"Say hi",run:function(){return "hello"}});
    pennotes.registerPenTool({id:"t",label:"T",onDown:function(e){pennotes.overlay.set([{type:"circle",x:e.x,y:e.y,r:1}])}});
    pennotes.registerExportFormat({id:"x",label:"X",ext:"txt",run:function(){return pennotes.note.info().then(function(i){return {text:"n="+i.strokes}})}});
    pennotes.settings.get("k").then(function(v){pennotes.log("got "+v)});` });
  ok(sent[0].t === "register" && sent[0].kind === "command" && sent[0].spec.name === "Say hi" && !("run" in sent[0].spec), "plugin API: addCommand posts a registration without the function");
  ok(sent.some((m) => m.t === "register" && m.kind === "tool") && sent.some((m) => m.t === "register" && m.kind === "export" && m.spec.ext === "txt") && sent.at(-2)?.t === "ready" || sent.some((m) => m.t === "ready"), "tool and export registrations, then \"ready\"");
  const rpc = sent.find((m) => m.t === "rpc" && m.method === "settings.get"); ok(!!rpc && rpc.args[0] === "k", "settings.get becomes an rpc message");
  deliver({ t: "rpc-result", id: rpc.id, ok: true, value: 42 }); await tick(); ok(sent.some((m) => m.t === "log" && m.text === "got 42"), "rpc results resolve the plugin's promise");
  deliver({ t: "invoke", id: 7, kind: "command", target: "hi" }); await tick(); ok(sent.some((m) => m.t === "result" && m.id === 7 && m.ok && m.value === "hello"), "invoke runs the command and posts its result");
  deliver({ t: "invoke", id: 8, kind: "command", target: "nope" }); await tick(); ok(sent.some((m) => m.t === "result" && m.id === 8 && !m.ok && /Not registered/.test(m.error)), "invoking something unregistered reports an error instead of hanging");
  deliver({ t: "tool", tool: "t", phase: "down", e: { x: 3, y: 4 } }); ok(sent.some((m) => m.t === "overlay" && m.shapes[0].x === 3), "tool events reach the plugin's handler");
  listeners.forEach((f) => f({ source: {}, data: { t: "init", code: "throw 1" } })); ok(!sent.some((m) => m.t === "error"), "messages from any other window are ignored");
  deliver({ t: "init", code: "throw new Error('boom')" }); ok(sent.some((m) => m.t === "error" && m.text === "boom"), "an exception while loading is reported to the host");
  for (const s of SAMPLES) { try { new Function(s.code); ok(parseManifest(s.manifest).ok && s.manifest.id === s.id, `sample “${s.id}”: valid manifest and syntactically valid code`); } catch (e) { ok(false, `sample ${s.id}: ${e}`); } }
}
// ---- host ----
{
  const fs = new Mem(); const { h } = await setup(fs);
  ok((await h.installSamples()) === 3 && h.list().length === 3 && h.list().every((p) => p.status === "disabled"), "installing the examples writes 3 plugins, all disabled until approved");
  ok((await h.installSamples()) === 0, "installing again never overwrites");
  fs.files.set(`${PLUGIN_DIR}/broken/manifest.json`, "{nope"); fs.files.set(`${PLUGIN_DIR}/wrongname/manifest.json`, JSON.stringify({ id: "other", name: "X", version: "1", apiVersion: 1 })); fs.files.set(`${PLUGIN_DIR}/wrongname/main.js`, "");
  fs.files.set(`${PLUGIN_DIR}/huge/manifest.json`, JSON.stringify({ id: "huge", name: "H", version: "1", apiVersion: 1 })); fs.files.set(`${PLUGIN_DIR}/huge/main.js`, "x".repeat(600_000));
  await h.reload(); const st = Object.fromEntries(h.list().map((p) => [p.manifest.id, p]));
  ok(st.broken.status === "error" && /not valid JSON/.test(st.broken.error!) && st.wrongname.status === "error" && /folder name/.test(st.wrongname.error!) && st.huge.status === "error" && /500 KB/.test(st.huge.error!), "broken, mislabelled and oversized plugins are listed with a clear error and never run");
}
{
  const fs = new Mem(); mkPlugin(fs, "p1", ["tools"]); const { h, ts } = await setup(fs); const t = () => ts.at(-1)!;
  ok(h.list()[0].status === "disabled" && ts.length === 0, "an installed plugin does not start until the user enables it");
  await h.enable("p1"); ok(h.list()[0].status === "running" && ts.length === 1 && t().posts[0].t === "init", "enable starts the sandbox and sends the code");
  t().send({ t: "register", kind: "tool", spec: { id: "laser", label: "Laser" } }); t().send({ t: "register", kind: "command", spec: { id: "c", name: "C" } });
  ok(h.tools().map((x) => x.id).join() === "p1:laser" && h.commands().length === 0 && /Denied.*commands/.test(h.list()[0].log.join()), "a tool is registered; a command is DENIED (permission not requested) and the denial is logged");
  t().send({ t: "register", kind: "tool", spec: { id: "Bad Id!", label: "x" } }); t().send({ t: "register", kind: "tool", spec: { id: "ok", label: "   " } }); ok(h.tools().length === 1, "registrations with invalid ids or empty labels are ignored");
  let n = 0; h.subscribeOverlay(() => n++);
  t().send({ t: "overlay", shapes: [{ type: "circle", x: 1, y: 1, r: 3, color: "#00ff00", alpha: 0.5 }, { type: "circle", x: "evil", y: 0, r: 1 }] });
  ok(h.overlayShapes().length === 1 && n === 1, "overlay shapes are validated and listeners notified");
  h.toolEvent("p1:laser", "down", { x: 5, y: 6, pressure: NaN as any, t: 1, zoom: 2, down: true }); const te = t().posts.at(-1);
  ok(te.t === "tool" && te.tool === "laser" && te.phase === "down" && te.e.x === 5 && te.e.pressure === 0 && te.e.down === true, "tool events are forwarded with numbers sanitised");
  const before = t().posts.length; h.toolEvent("p1:other", "move", { x: 0, y: 0, pressure: 0, t: 0, zoom: 1, down: false }); h.toolEvent("nope:laser", "move", { x: 0, y: 0, pressure: 0, t: 0, zoom: 1, down: false }); ok(t().posts.length === before, "events for tools that are not registered go nowhere");
  h.disable("p1"); ok(t().disposed && h.tools().length === 0 && h.overlayShapes().length === 0 && h.list()[0].status === "disabled", "disable stops the sandbox and removes its tools and overlay immediately");
  await h.flush(); const h2 = (await setup(fs)).h; ok(h2.list()[0].status === "disabled", "disabled state persists");
  await h2.enable("p1"); await h2.flush(); const s3 = await setup(fs); ok(s3.h.list()[0].status === "running", "an enabled plugin starts automatically next time");
  mkPlugin(fs, "p1", ["tools", "note:write"]); const s4 = await setup(fs);
  ok(s4.h.list()[0].status === "needs-approval" && s4.ts.length === 0, "if an update asks for MORE permissions it does not run until the user approves again");
}
{
  const fs = new Mem(); mkPlugin(fs, "reader", ["note:read"]); mkPlugin(fs, "writer", ["note:write", "commands", "export"]); mkPlugin(fs, "none", []);
  const { h, ts } = await setup(fs); for (const id of ["reader", "writer", "none"]) await h.enable(id);
  const T = Object.fromEntries(["none", "reader", "writer"].map((id, i) => [id, ts[i]])); // load() order is alphabetical but start order = enable order
  const byId = (id: string) => ts.find((t) => t.posts.some((p) => p.t === "init" && p.pluginId === id))!;
  const n = note(); h.attachNote(n);
  const rpc = (id: string, method: string, ...args: unknown[]) => { const t = byId(id); const k = Math.floor(Math.random() * 1e6); t.send({ t: "rpc", id: k, method, args }); return t.posts.findLast((p) => p.t === "rpc-result" && p.id === k); };
  ok(rpc("reader", "note.info").ok === true && rpc("reader", "note.info").value.text === "hello", "note:read lets a plugin read note info");
  ok(rpc("none", "note.info").ok === false && /Permission denied/.test(rpc("none", "note.info").error), "without note:read the same call is denied");
  ok(rpc("reader", "note.addStrokes", [{ points: [[0, 0], [1, 1]] }]).ok === false, "note:read does NOT allow writing");
  const w = rpc("writer", "note.addStrokes", [{ points: [[0, 0], [10.126, 5, 0.9]], color: "#112233", width: 3, tool: "highlighter" }, { points: [[1, 1]], color: "javascript:x" }]);
  ok(w.ok && w.value === 2 && n.added[0].tool === "highlighter" && n.added[0].points[1][0] === 10.13 && n.added[0].simulatePressure === false && n.added[1].color === "#17202b" && n.added[1].simulatePressure === true && n.added[1].points[0][2] === 0.5, "note:write: strokes are validated and normalised (rounding, default colour/pressure)");
  for (const bad of [[{ points: [] }], [{ points: [["a", 1]] }], "nope", Array.from({ length: 201 }, () => ({ points: [[0, 0]] }))]) ok(rpc("writer", "note.addStrokes", bad).ok === false, "bad addStrokes input is rejected: " + JSON.stringify(bad).slice(0, 30));
  h.detachNote(); ok(/No note is open/.test(rpc("reader", "note.info").error), "calls fail cleanly when no note is open");
  ok(rpc("none", "settings.set", "k", { a: 1 }).ok && rpc("none", "settings.get", "k").value.a === 1 && rpc("none", "settings.set", "big", "x".repeat(60000)).ok === false, "settings are always available, per plugin, and size-limited");
  ok(rpc("none", "fs.readFile", "/etc/passwd").ok === false, "unknown methods are refused");
  // commands + export through the host
  const wt = byId("writer");
  wt.send({ t: "register", kind: "command", spec: { id: "go", name: "Go" } }); wt.send({ t: "register", kind: "export", spec: { id: "svg", label: "SVG", ext: "svg" } }); wt.send({ t: "register", kind: "export", spec: { id: "evil", label: "E", ext: "../../x" } });
  ok(h.commands().length === 1 && h.exportFormats().length === 1, "command and export registered; an export with an unsafe extension is refused");
  wt.reply = (m) => { if (m.t === "invoke") queueMicrotask(() => wt.send({ t: "result", id: m.id, ok: true, value: m.kind === "export" ? { text: "<svg/>" } : "done" })); };
  ok((await h.runCommand("writer", "go")) === "done", "runCommand returns the plugin's message");
  const ex = await h.runExport("writer", "svg", "My note"); ok(new TextDecoder().decode(ex.bytes) === "<svg/>" && ex.name === "My note.svg", "runExport turns {text} into bytes and names the file from the format");
  wt.reply = (m) => { if (m.t === "invoke") queueMicrotask(() => wt.send({ t: "result", id: m.id, ok: true, value: { base64: btoa("PNG!") } })); };
  ok(new TextDecoder().decode((await h.runExport("writer", "svg", "x")).bytes) === "PNG!", "runExport also accepts {base64}");
  wt.reply = (m) => { if (m.t === "invoke") queueMicrotask(() => wt.send({ t: "result", id: m.id, ok: true, value: 12345 })); };
  let e1 = ""; try { await h.runExport("writer", "svg", "x"); } catch (e) { e1 = (e as Error).message; } ok(/must return/.test(e1), "an export that returns the wrong thing is reported");
  wt.reply = (m) => { if (m.t === "invoke") queueMicrotask(() => wt.send({ t: "result", id: m.id, ok: false, error: "kaboom" })); };
  let e2 = ""; try { await h.runCommand("writer", "go"); } catch (e) { e2 = (e as Error).message; } ok(e2 === "kaboom", "a plugin's own error message is passed on");
}
{
  const fs = new Mem(); mkPlugin(fs, "slow", ["commands"]); const ts: Fake[] = []; const h = new PluginHost(fs, () => { const t = new Fake(); ts.push(t); return t; }, { callTimeoutMs: 40, initTimeoutMs: 40 }); await h.load(); await h.enable("slow");
  ts[0].send({ t: "register", kind: "command", spec: { id: "c", name: "C" } }); let e = ""; try { await h.runCommand("slow", "c"); } catch (x) { e = (x as Error).message; } ok(/too long/.test(e), "a plugin that never answers cannot hang the app (call timeout)");
  const fs2 = new Mem(); mkPlugin(fs2, "dead", []); const ts2: Fake[] = []; const h2 = new PluginHost(fs2, () => { const t = new Fake(); t.autoReady = false; ts2.push(t); return t; }, { initTimeoutMs: 40 }); await h2.load(); await h2.enable("dead");
  ok(h2.list()[0].status === "error" && /did not start/.test(h2.list()[0].error!) && ts2[0].disposed, "a plugin that never reports ready is marked as failed and torn down");
  const fs3 = new Mem(); mkPlugin(fs3, "throws", []); const h3 = new PluginHost(fs3, () => { const t = new Fake(); t.autoReady = false; t.reply = (m) => { if (m.t === "init") queueMicrotask(() => t.send({ t: "error", text: "SyntaxError: x" })); }; return t; }); await h3.load(); await h3.enable("throws");
  ok(h3.list()[0].status === "error" && /SyntaxError/.test(h3.list()[0].error!), "an exception while loading shows up as the plugin's error");
}
// ---- approvals stay on this computer ----
{
  const fs = new Mem(); mkPlugin(fs, "p1", ["tools"]); let store: Record<string, any> = {};
  const approvals = { load: () => JSON.parse(JSON.stringify(store)), save: (v: any) => { store = JSON.parse(JSON.stringify(v)); } };
  const mk = async () => { const ts: Fake[] = []; const h = new PluginHost(fs, () => { const t = new Fake(); ts.push(t); return t; }, { approvals }); await h.load(); return { h, ts }; };
  const a = await mk(); await a.h.enable("p1"); await a.h.flush();
  ok(store.p1?.enabled === true && store.p1.grant === "tools", "enabling records the approval in this computer's store");
  const b = await mk(); ok(b.h.list()[0].status === "running", "...and it is honoured on the next start");
  // someone else's backup: the vault file says enabled + approved, but this computer never approved it
  fs.files.set(".pennotes/plugins.json", JSON.stringify({ version: 1, plugins: { p1: { enabled: true, grant: "tools", settings: { keep: 1 } } } })); store = {};
  const c = await mk(); ok(c.h.list()[0].status === "disabled" && c.ts.length === 0, "a vault that says \"enabled\" does NOT start the plugin on a computer that never approved it");
  const rpc = async () => { await c.h.enable("p1"); const t = c.ts[0]; t.send({ t: "rpc", id: 1, method: "settings.get", args: ["keep"] }); return t.posts.findLast((p: any) => p.t === "rpc-result"); };
  ok((await rpc()).value === 1, "plugin settings still travel with the vault");
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
