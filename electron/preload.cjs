const { contextBridge, ipcRenderer } = require("electron");
const inv = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld("pen", {
  vault: { get: () => inv("vault:get"), choose: () => inv("vault:choose"), reveal: () => inv("vault:reveal") },
  fs: {
    list: (d) => inv("fs:list", d), read: (p) => inv("fs:read", p), write: (p, data) => inv("fs:write", p, data),
    exists: (p) => inv("fs:exists", p), mkdir: (p) => inv("fs:mkdir", p), remove: (p) => inv("fs:remove", p),
    move: (a, b) => inv("fs:move", a, b),
  },
  onMenu: (cb) => { const h = (_e, cmd) => cb(cmd); ipcRenderer.on("menu", h); return () => ipcRenderer.removeListener("menu", h); },
  flushed: () => ipcRenderer.send("flushed"),
});
