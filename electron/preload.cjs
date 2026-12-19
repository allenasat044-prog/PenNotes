const { contextBridge, ipcRenderer } = require("electron");
const inv = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld("pen", {
  vault: { get: () => inv("vault:get"), choose: () => inv("vault:choose"), reveal: (sub) => inv("vault:reveal", sub) },
  fs: {
    list: (r, d) => inv("fs:list", r, d), read: (r, p) => inv("fs:read", r, p), write: (r, p, data) => inv("fs:write", r, p, data),
    append: (r, p, data) => inv("fs:append", r, p, data),
    stat: (r, p) => inv("fs:stat", r, p),
    appendBytes: (r, p, data) => inv("fs:appendBytes", r, p, data),
    readBytes: (r, p) => inv("fs:readBytes", r, p), writeBytes: (r, p, data) => inv("fs:writeBytes", r, p, data), exists: (r, p) => inv("fs:exists", r, p), mkdir: (r, p) => inv("fs:mkdir", r, p),
    remove: (r, p) => inv("fs:remove", r, p), move: (r, a, b) => inv("fs:move", r, a, b),
  },
  ensureMic: () => inv("mic:ensure"),
  update: { version: () => inv("update:version"), check: () => inv("update:check"), download: (asset, sumsUrl) => inv("update:download", asset, sumsUrl), open: (file) => inv("update:open", file), page: (url) => inv("update:page", url),
    onProgress: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on("update:progress", h); return () => ipcRenderer.removeListener("update:progress", h); } },
  ai: { fetch: (id, spec, stream) => inv("ai:fetch", id, spec, stream), abort: (id) => inv("ai:abort", id),
    onChunk: (cb) => { const h = (_e, id, text) => cb(id, text); ipcRenderer.on("ai:chunk", h); return () => ipcRenderer.removeListener("ai:chunk", h); } },
  clipboardWrite: (text) => inv("clip:write", text),
  backup: { create: () => inv("backup:create"), restore: () => inv("backup:restore"),
    onProgress: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on("backup:progress", h); return () => ipcRenderer.removeListener("backup:progress", h); } },
  saveFile: (name, bytes) => inv("export:save", name, bytes),
  onMenu: (cb) => { const h = (_e, cmd) => cb(cmd); ipcRenderer.on("menu", h); return () => ipcRenderer.removeListener("menu", h); },
  flushed: () => ipcRenderer.send("flushed"),
});
