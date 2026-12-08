# Writing a PenNotes plugin

A plugin is a folder inside your vault: `<vault>/.pennotes/plugins/<id>/` containing

- `manifest.json`
- `main.js` (plain JavaScript, up to 500 KB)

Open **Plugins…** in the sidebar, press **Reload plugins**, then **Turn on**. Nothing runs until you do, and you are shown what the plugin may do first.

## manifest.json
```json
{ "id": "my-plugin", "name": "My plugin", "version": "1.0.0", "description": "What it does.",
  "apiVersion": 1, "main": "main.js", "permissions": ["tools", "note:write"] }
```
`id`: 2-40 chars, lower-case letters, digits, dashes; **must equal the folder name**. `main` defaults to `main.js` (a plain file name). If an update asks for more permissions than you approved, the plugin stops until you approve again.

## Permissions
| permission | allows |
|---|---|
| `commands` | `addCommand` (appear in the note's **Commands…** menu) |
| `toolbar` | `addToolbarButton` |
| `tools` | `registerPenTool` and `overlay.*` (temporary drawings on the canvas) |
| `export` | `registerExportFormat` (appear in **Export…**) |
| `note:read` | `note.info()` and `note.strokes()` |
| `note:write` | `note.addStrokes()` (undoable) |

`log()` and `settings.*` are always available. Calling something you did not request is refused (the plugin's log shows `Denied: …`).

## The sandbox
Your code runs in a sandboxed iframe: no access to the app, the DOM outside the frame, `localStorage`, Node, files, or the network (`fetch`, images, WebSocket, XHR, navigation are all blocked). The only way out is the `pennotes` object below. Calls that return a promise reject with a readable error.

## API (`window.pennotes`)
```js
pennotes.log(...args)                                        // shown on the Plugins page
pennotes.addCommand({ id, name, run() })                     // run may return a string (shown as a notice) or a promise
pennotes.addToolbarButton({ id, label, title, run() })
pennotes.registerPenTool({ id, label, onDown(e), onMove(e), onUp(e) })
//   e = { x, y, pressure, t, zoom, down }   x,y in note coordinates; onMove also fires while hovering (down=false)
pennotes.overlay.set(shapes) / pennotes.overlay.clear()      // never saved. shapes:
//   { type:"path", points:[[x,y],…], width, color:"#rrggbb", alpha }   { type:"circle", x, y, r, color, alpha }   (max 500)
pennotes.registerExportFormat({ id, label, ext, run() })     // return { text: "…" } or { base64: "…" }
pennotes.note.info()                                         // { title, strokes, items, text, bounds }          (note:read)
pennotes.note.strokes({ points:true, limit })                // [{ id, tool, color, width, t0, bounds, pointCount, points? }]  (note:read)
pennotes.note.addStrokes([{ points:[[x,y,pressure?],…], color, width, tool:"pen"|"highlighter" }])  // (note:write)
pennotes.settings.get(key) / pennotes.settings.set(key, value)   // per plugin, stored in the vault, 50 KB max
```
Pen tools you register appear in the toolbar; they receive pointer events but draw nothing by themselves: preview with `overlay`, then commit with `note.addStrokes`.

## Examples
`Install the example plugins` writes three into your vault: **Laser pointer** (overlay only), **Straight line tool** (overlay preview + `addStrokes`), **SVG export** (export format + command + `note.strokes`). Read their `main.js` as templates.

## Notes
- On a note that uses a page template, `note.addStrokes` pulls every stroke onto the page its first point is on (points outside that page are clamped to its edge).
- Plugin approvals are stored on this computer, not in the vault: a backup restored on another computer asks again.
- Plugins travel with the vault and its backups; their files are visible to anyone with the vault.
- A command or export that takes more than 15 seconds is cancelled.
