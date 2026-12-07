import type { Manifest } from "./types";

/** Example plugins, written to <vault>/.pennotes/plugins/ by "Install the example plugins". Plain JavaScript: what a plugin author writes. */
export const SAMPLES: { id: string; manifest: Manifest; code: string }[] = [
  {
    id: "laser-pointer",
    manifest: { id: "laser-pointer", name: "Laser pointer", version: "1.0.0", description: "A red laser dot with a fading trail, for presenting. Draws nothing into your note.", apiVersion: 1, main: "main.js", permissions: ["tools"] },
    code: `// Laser pointer: a pen tool that only draws a temporary overlay.
var trail = [], zoom = 1, shown = false, LIFE = 900;
function add(e) { zoom = e.zoom || 1; trail.push({ x: e.x, y: e.y, t: Date.now() }); }
pennotes.registerPenTool({ id: "laser", label: "Laser", onDown: add, onMove: add, onUp: function () {} });
setInterval(function () {
  var now = Date.now();
  while (trail.length && now - trail[0].t > LIFE) trail.shift();
  if (!trail.length) { if (shown) { pennotes.overlay.clear(); shown = false; } return; }
  var shapes = [];
  for (var i = 1; i < trail.length; i++) {
    var age = (now - trail[i].t) / LIFE;
    shapes.push({ type: "path", points: [[trail[i - 1].x, trail[i - 1].y], [trail[i].x, trail[i].y]], width: 7 / zoom, color: "#ff2d2d", alpha: Math.max(0, 0.85 * (1 - age)) });
  }
  var head = trail[trail.length - 1];
  shapes.push({ type: "circle", x: head.x, y: head.y, r: 9 / zoom, color: "#ff2d2d", alpha: Math.max(0, 1 - (now - head.t) / LIFE) });
  pennotes.overlay.set(shapes); shown = true;
}, 30);
`,
  },
  {
    id: "straight-line",
    manifest: { id: "straight-line", name: "Straight line tool", version: "1.0.0", description: "Drag to draw a perfectly straight line. Shows a preview while you drag and adds the line to the note (undoable).", apiVersion: 1, main: "main.js", permissions: ["tools", "note:write"] },
    code: `// Straight line: preview with an overlay, then add one stroke to the note.
var start = null, last = null;
pennotes.registerPenTool({
  id: "line", label: "Line",
  onDown: function (e) { start = last = e; },
  onMove: function (e) {
    if (!start || !e.down) return;
    last = e;
    pennotes.overlay.set([{ type: "path", points: [[start.x, start.y], [e.x, e.y]], width: 4, color: "#2554d6", alpha: 0.6 }]);
  },
  onUp: function (e) {
    pennotes.overlay.clear();
    if (!start) return;
    var a = start, b = e || last; start = null;
    var n = 16, pts = [];
    for (var i = 0; i <= n; i++) pts.push([a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n, 0.5]);
    if (Math.hypot(b.x - a.x, b.y - a.y) < 3) return;
    pennotes.note.addStrokes([{ points: pts, color: "#2554d6", width: 4, tool: "pen" }]);
  }
});
`,
  },
  {
    id: "svg-export",
    manifest: { id: "svg-export", name: "SVG export", version: "1.0.0", description: "Adds “SVG drawing” to Export… and a command that counts your strokes.", apiVersion: 1, main: "main.js", permissions: ["export", "commands", "note:read"] },
    code: `// SVG export: reads the strokes and returns an .svg file.
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
pennotes.registerExportFormat({
  id: "svg", label: "SVG drawing", ext: "svg",
  run: function () {
    return pennotes.note.strokes({ points: true }).then(function (strokes) {
      var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      strokes.forEach(function (s) { minX = Math.min(minX, s.bounds[0]); minY = Math.min(minY, s.bounds[1]); maxX = Math.max(maxX, s.bounds[2]); maxY = Math.max(maxY, s.bounds[3]); });
      if (!strokes.length) throw new Error("There is no ink to export.");
      var body = strokes.map(function (s) {
        var d = s.points.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ");
        return '<path d="' + d + '" fill="none" stroke="' + esc(s.color) + '" stroke-width="' + s.width + '" stroke-linecap="round" stroke-linejoin="round"' + (s.tool === "highlighter" ? ' stroke-opacity="0.38"' : "") + "/>";
      }).join("\\n");
      var w = maxX - minX, h = maxY - minY;
      return { text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + minX + " " + minY + " " + w + " " + h + '" width="' + w + '" height="' + h + '">\\n' + body + "\\n</svg>\\n" };
    });
  }
});
pennotes.addCommand({ id: "count", name: "Count strokes", run: function () { return pennotes.note.info().then(function (i) { return i.strokes + " strokes, " + i.items + " other items in this note"; }); } });
`,
  },
];
