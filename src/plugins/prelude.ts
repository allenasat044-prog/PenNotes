/** Runs INSIDE the sandboxed iframe, before the plugin. It is the entire API surface a plugin sees (window.pennotes). */
export const PRELUDE = `
(function () {
  var pending = {}, seq = 0, handlers = { command: {}, button: {}, export: {}, tool: {} };
  function post(m) { parent.postMessage(m, "*"); }
  function rpc(method) {
    var args = Array.prototype.slice.call(arguments, 1);
    return new Promise(function (res, rej) { var id = ++seq; pending[id] = { res: res, rej: rej }; post({ t: "rpc", id: id, method: method, args: args }); });
  }
  function reg(kind, spec, fn) {
    if (!spec || typeof spec.id !== "string") throw new Error("A registration needs an id.");
    handlers[kind][spec.id] = fn;
    var clean = {}; for (var k in spec) if (typeof spec[k] !== "function") clean[k] = spec[k];
    post({ t: "register", kind: kind, spec: clean });
  }
  window.pennotes = {
    apiVersion: 1,
    log: function () { post({ t: "log", text: Array.prototype.slice.call(arguments).map(String).join(" ") }); },
    addCommand: function (s) { reg("command", { id: s.id, name: s.name }, s.run); },
    addToolbarButton: function (s) { reg("button", { id: s.id, label: s.label, title: s.title }, s.run); },
    registerPenTool: function (s) { reg("tool", { id: s.id, label: s.label }, { down: s.onDown, move: s.onMove, up: s.onUp }); },
    registerExportFormat: function (s) { reg("export", { id: s.id, label: s.label, ext: s.ext }, s.run); },
    overlay: { set: function (shapes) { post({ t: "overlay", shapes: shapes }); }, clear: function () { post({ t: "overlay", shapes: [] }); } },
    note: { info: function () { return rpc("note.info"); }, strokes: function (o) { return rpc("note.strokes", o || {}); }, addStrokes: function (l) { return rpc("note.addStrokes", l); } },
    settings: { get: function (k) { return rpc("settings.get", k); }, set: function (k, v) { return rpc("settings.set", k, v); } }
  };
  window.addEventListener("message", function (e) {
    if (e.source !== parent) return;
    var m = e.data; if (!m || typeof m.t !== "string") return;
    if (m.t === "init") {
      try { (0, eval)(m.code); post({ t: "ready" }); }
      catch (err) { post({ t: "error", text: String(err && err.message || err) }); }
    } else if (m.t === "rpc-result") {
      var p = pending[m.id]; if (!p) return; delete pending[m.id];
      if (m.ok) p.res(m.value); else p.rej(new Error(m.error));
    } else if (m.t === "invoke") {
      var fn = handlers[m.kind] && handlers[m.kind][m.target];
      Promise.resolve().then(function () { if (!fn) throw new Error("Not registered: " + m.target); return fn(m.arg); })
        .then(function (v) { post({ t: "result", id: m.id, ok: true, value: v }); },
              function (err) { post({ t: "result", id: m.id, ok: false, error: String(err && err.message || err) }); });
    } else if (m.t === "tool") {
      var h = handlers.tool[m.tool], f = h && h[m.phase];
      if (typeof f === "function") { try { f(m.e); } catch (err) { post({ t: "log", text: "tool error: " + String(err && err.message || err) }); } }
    }
  });
  window.addEventListener("error", function (e) { post({ t: "log", text: "error: " + e.message }); });
})();
`;
