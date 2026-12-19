const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session, systemPreferences, clipboard, net } = require("electron");
const path = require("path");
const fs = require("fs/promises");
const fsSync = require("fs");
const { createBackup, restoreBackup } = require("./backup.cjs");
const updater = require("./update.cjs");

if (!app.requestSingleInstanceLock()) app.quit();

// ---------- config (window size + chosen vault), stored in the OS app-data folder ----------
let cfg = { vault: null, bounds: { width: 1280, height: 800 } };
const cfgFile = () => path.join(app.getPath("userData"), "config.json");
const loadCfg = () => { try { cfg = { ...cfg, ...JSON.parse(fsSync.readFileSync(cfgFile(), "utf8")) }; } catch {} };
const saveCfg = () => { try { fsSync.mkdirSync(path.dirname(cfgFile()), { recursive: true }); fsSync.writeFileSync(cfgFile(), JSON.stringify(cfg)); } catch (e) { console.error(e); } };

// ---------- vault root: all file access is confined to this folder ----------
let root = "";            // currently selected vault (menu actions)
const roots = new Set();   // every vault the user has opened/chosen this run; the renderer may only touch these
async function ensureRoot() {
  root = cfg.vault || path.join(app.getPath("documents"), "PenNotes Vault");
  await fs.mkdir(root, { recursive: true });
  roots.add(root);
  return { root, name: path.basename(root) };
}
function safe(r, rel = "") {
  if (!roots.has(r)) throw new Error("Unknown notes folder.");
  const p = path.resolve(r, ...String(rel).split("/").filter(Boolean));
  if (p !== r && !p.startsWith(r + path.sep)) throw new Error("Path is outside the notes folder.");
  return p;
}
const exists = (p) => fs.access(p).then(() => true, () => false);

let win = null;

ipcMain.handle("vault:get", () => ensureRoot());
ipcMain.handle("vault:choose", async () => {
  const r = await dialog.showOpenDialog(win, { title: "Choose notes folder", properties: ["openDirectory", "createDirectory"] });
  if (r.canceled || !r.filePaths[0]) return null;
  cfg.vault = r.filePaths[0];
  saveCfg();
  return ensureRoot();
});
ipcMain.handle("vault:reveal", async (_e, sub) => { const p = sub ? safe(root, sub) : root; await fs.mkdir(p, { recursive: true }); return shell.openPath(p); });

ipcMain.handle("fs:list", async (_e, r, dir) => {
  const ents = await fs.readdir(safe(r, dir), { withFileTypes: true });
  return ents.filter((d) => d.isFile() || d.isDirectory()).map((d) => ({ name: d.name, kind: d.isDirectory() ? "directory" : "file" }));
});
ipcMain.handle("fs:read", (_e, r, p) => fs.readFile(safe(r, p), "utf8"));
// Atomic write: temp file in the same folder -> fsync -> rename over the target.
ipcMain.handle("fs:write", async (_e, r, p, data) => {
  const file = safe(r, p);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const h = await fs.open(tmp, "w");
  try { await h.writeFile(data, "utf8"); await h.sync(); } finally { await h.close(); }
  await fs.rename(tmp, file);
});
// Durable append (journal): write + fsync so a force-quit right after loses nothing that was acknowledged.
ipcMain.handle("fs:append", async (_e, r, p, data) => {
  const file = safe(r, p);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const h = await fs.open(file, "a");
  try { await h.writeFile(data, "utf8"); await h.sync(); } finally { await h.close(); }
});
// Audio is appended in ~1 s chunks while recording, so a crash loses at most the last second.
ipcMain.handle("fs:appendBytes", async (_e, r, p, data) => {
  const file = safe(r, p);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const h = await fs.open(file, "a");
  try { await h.writeFile(Buffer.from(data)); await h.sync(); } finally { await h.close(); }
});
// Microphone: only our own window may use it; macOS asks the user the first time.
// the canvas puts a short marker on the system clipboard when you copy a selection, so paste knows it is ours
// ---- Smart Notes: requests to the AI service, sent from here so the page is not limited by browser cross-origin rules ----
const aiAborts = new Map();
const aiUrlOk = (u) => {
  try {
    const p = new URL(u);
    if (p.protocol === "https:") return true;
    if (p.protocol !== "http:") return false;
    const h = p.hostname.replace(/^\[|\]$/g, "");
    return h === "localhost" || h === "::1" || /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h.endsWith(".local"); // http only for this computer / local network
  } catch { return false; }
};
const AI_MAX_REPLY = 8 * 1024 * 1024;
ipcMain.handle("ai:fetch", async (e, id, spec, stream) => {
  if (typeof id !== "string" || !spec || typeof spec.url !== "string" || !aiUrlOk(spec.url)) return { status: 0, ok: false, text: "Blocked: the address must be https:// (or http:// for a service on this computer)." };
  const ac = new AbortController();
  aiAborts.set(id, ac);
  try {
    let body = spec.body;
    const headers = { ...(spec.headers || {}) };
    if (spec.form) {
      const fd = new FormData();
      for (const [k, v] of Object.entries(spec.form.fields || {})) fd.append(k, String(v));
      fd.append(spec.form.file.field, new Blob([spec.form.file.bytes], { type: spec.form.file.type }), spec.form.file.name);
      body = fd;
      for (const k of Object.keys(headers)) if (k.toLowerCase() === "content-type") delete headers[k];
    }
    const res = await net.fetch(spec.url, { method: spec.method === "GET" ? "GET" : "POST", headers, body, signal: ac.signal });
    if (stream && res.ok && res.body) {
      const reader = res.body.getReader(), dec = new TextDecoder();
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > AI_MAX_REPLY) { ac.abort(); break; }
        if (!e.sender.isDestroyed()) e.sender.send("ai:chunk", id, dec.decode(value, { stream: true }));
      }
      return { status: res.status, ok: true, text: "" };
    }
    const text = await res.text();
    return { status: res.status, ok: res.ok, text: text.length > AI_MAX_REPLY ? text.slice(0, AI_MAX_REPLY) : text };
  } catch (err) {
    if (ac.signal.aborted) return { status: 0, ok: false, text: "cancelled" };
    return { status: 0, ok: false, text: `Couldn't reach ${(() => { try { return new URL(spec.url).host; } catch { return "the service"; } })()}: ${err && err.message ? err.message : String(err)}` };
  } finally { aiAborts.delete(id); }
});
ipcMain.handle("ai:abort", (_e, id) => { const a = aiAborts.get(id); if (a) a.abort(); });
ipcMain.handle("clip:write", (_e, text) => { if (typeof text === "string" && text.length < 200) clipboard.writeText(text); });
// ---------- updates: look at the latest GitHub release, download the installer for this system, check its checksum ----------
ipcMain.handle("update:version", () => app.getVersion());
/** Electron's fetch hides where a redirect leads, so ask with net.request and read the redirect address itself. */
const resolveRedirect = (url) => new Promise((resolve, reject) => {
  const req = net.request({ url, method: "HEAD", redirect: "manual" });
  req.on("redirect", (status, _method, redirectUrl) => { req.abort(); resolve({ url: redirectUrl, status }); });
  req.on("response", (res) => { res.on("data", () => {}); res.on("end", () => resolve({ url, status: res.statusCode })); });
  req.on("error", reject);
  req.end();
});
ipcMain.handle("update:check", () => updater.checkLatest({ current: app.getVersion(), platform: process.platform, arch: process.arch, fetchImpl: net.fetch.bind(net), resolveImpl: resolveRedirect }));
ipcMain.handle("update:download", (e, asset, sumsUrl) => {
  let sent = 0;
  return updater.download({
    asset, sumsUrl: typeof sumsUrl === "string" && sumsUrl.startsWith(updater.DOWNLOAD_PREFIX) ? sumsUrl : null,
    dir: app.getPath("downloads"), fetchImpl: net.fetch.bind(net),
    onProgress: (p) => { const now = Date.now(); if (now - sent > 120 || p.received === p.total) { sent = now; if (!e.sender.isDestroyed()) e.sender.send("update:progress", p); } },
  });
});
ipcMain.handle("update:open", async (_e, file) => {
  const dir = app.getPath("downloads");
  if (typeof file !== "string" || !updater.openable(file, dir)) throw new Error("That is not a file PenNotes downloaded.");
  if (file.endsWith(".AppImage")) { fsSync.chmodSync(file, 0o755); shell.showItemInFolder(file); return "folder"; }
  const err = await shell.openPath(file);
  if (err) throw new Error(err);
  return "opened";
});
ipcMain.handle("update:page", (_e, url) => { if (typeof url === "string" && url.startsWith(`https://github.com/${updater.REPO}/`)) return shell.openExternal(url); });
ipcMain.handle("mic:ensure", async () => {
  if (process.platform !== "darwin") return true;
  const st = systemPreferences.getMediaAccessStatus("microphone");
  if (st === "granted") return true;
  if (st === "not-determined") return systemPreferences.askForMediaAccess("microphone");
  return false; // denied/restricted: the renderer shows how to fix it
});
ipcMain.handle("fs:stat", async (_e, r, p) => { try { const s = await fs.stat(safe(r, p)); return { size: s.size, mtimeMs: s.mtimeMs }; } catch { return null; } });
ipcMain.handle("fs:readBytes", (_e, r, p) => fs.readFile(safe(r, p))); // Buffer arrives in the renderer as Uint8Array
ipcMain.handle("fs:writeBytes", async (_e, r, p, data) => {
  const file = safe(r, p);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const h = await fs.open(tmp, "w");
  try { await h.writeFile(Buffer.from(data)); await h.sync(); } finally { await h.close(); }
  await fs.rename(tmp, file);
});
// Whole-vault backup / restore. PENNOTES_EXPORT_DIR / PENNOTES_RESTORE_ZIP / PENNOTES_RESTORE_DEST skip the dialogs (automated tests only).
ipcMain.handle("backup:create", async () => {
  const stamp = new Date().toISOString().slice(0, 10);
  const name = `${path.basename(root)} backup ${stamp}.zip`;
  let out;
  if (process.env.PENNOTES_EXPORT_DIR) out = path.join(process.env.PENNOTES_EXPORT_DIR, name);
  else {
    const r = await dialog.showSaveDialog(win, { title: "Back up this vault", defaultPath: path.join(app.getPath("documents"), name), filters: [{ name: "Zip archive", extensions: ["zip"] }] });
    if (r.canceled || !r.filePath) return null;
    out = r.filePath;
  }
  if (path.resolve(out).startsWith(root + path.sep)) throw new Error("Save the backup outside the notes folder it is backing up.");
  const res = await createBackup(root, out, (p) => win && win.webContents.send("backup:progress", { phase: "backup", ...p }));
  return { path: out, ...res };
});
ipcMain.handle("backup:restore", async () => {
  let zip = process.env.PENNOTES_RESTORE_ZIP, dest = process.env.PENNOTES_RESTORE_DEST;
  if (!zip) {
    const r = await dialog.showOpenDialog(win, { title: "Choose a PenNotes backup", properties: ["openFile"], filters: [{ name: "Zip archive", extensions: ["zip"] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    zip = r.filePaths[0];
  }
  if (!dest) {
    const r = await dialog.showOpenDialog(win, { title: "Choose an empty folder to restore into", properties: ["openDirectory", "createDirectory"] });
    if (r.canceled || !r.filePaths[0]) return null;
    dest = r.filePaths[0];
  }
  await restoreBackup(zip, dest, (p) => win && win.webContents.send("backup:progress", { phase: "restore", ...p }));
  cfg.vault = dest; saveCfg();   // the restored vault becomes the active one; the old one is untouched
  return ensureRoot();
});
// Export: the user picks where to save (native dialog). PENNOTES_EXPORT_DIR skips the dialog (automated tests only).
ipcMain.handle("export:save", async (_e, name, data) => {
  const safeName = path.basename(String(name)).replace(/[\\/:*?"<>|]/g, "_") || "export";
  const ext = path.extname(safeName).slice(1).toLowerCase() || "pdf";
  let file;
  if (process.env.PENNOTES_EXPORT_DIR) file = path.join(process.env.PENNOTES_EXPORT_DIR, safeName);
  else {
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath("documents"), safeName), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (r.canceled || !r.filePath) return null;
    file = r.filePath;
  }
  await fs.writeFile(file, Buffer.from(data));
  return file;
});
ipcMain.handle("fs:exists", (_e, r, p) => exists(safe(r, p)));
ipcMain.handle("fs:mkdir", (_e, r, p) => fs.mkdir(safe(r, p), { recursive: true }));
ipcMain.handle("fs:remove", (_e, r, p) => {
  const f = safe(r, p);
  if (f === r) throw new Error("Can't delete the notes folder itself.");
  return fs.rm(f, { recursive: true, force: true });
});
ipcMain.handle("fs:move", async (_e, r, from, to) => {
  const a = safe(r, from), b = safe(r, to);
  if (b.startsWith(a + path.sep)) throw new Error("Can't move a folder into itself.");
  if (await exists(b)) throw new Error("A file or folder with that name already exists.");
  await fs.mkdir(path.dirname(b), { recursive: true });
  await fs.rename(a, b);
});

// ---------- window ----------
function createWindow() {
  win = new BrowserWindow({
    ...cfg.bounds, minWidth: 800, minHeight: 560, title: "PenNotes", backgroundColor: "#e9edf1",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e) => e.preventDefault()); // the app never navigates; also stops a dropped file from replacing the UI

  // Data safety: before closing, ask the renderer to flush any pending autosave (max 2 s).
  let closing = false;
  win.on("close", (e) => {
    cfg.bounds = win.getBounds();
    saveCfg();
    if (closing) return;
    e.preventDefault();
    closing = true;
    const done = () => { clearTimeout(t); ipcMain.removeListener("flushed", done); if (win && !win.isDestroyed()) win.close(); };
    const t = setTimeout(done, 2000);
    ipcMain.once("flushed", done);
    win.webContents.send("menu", "flush");
  });
  win.on("closed", () => { win = null; });

  if (process.env.VITE_DEV_URL) win.loadURL(process.env.VITE_DEV_URL);
  else win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
}

function buildMenu() {
  const send = (cmd) => () => win && win.webContents.send("menu", cmd);
  const mac = process.platform === "darwin";
  const template = [
    ...(mac ? [{ role: "appMenu" }] : []),
    { label: "File", submenu: [
      { label: "New Note", accelerator: "CmdOrCtrl+N", click: send("new-note") },
      { type: "separator" },
      { label: "Find in Library…", accelerator: "CmdOrCtrl+K", click: send("find") },
      { label: "Change Notes Folder…", click: send("change-vault") },
      { label: "Back Up Vault to Zip…", click: send("backup") },
      { label: "Restore Vault from Backup…", click: send("restore") },
      { label: "Show Notes Folder in Files", click: () => root && shell.openPath(root) },
      { type: "separator" },
      mac ? { role: "close" } : { role: "quit" },
    ] },
    { label: "Edit", submenu: [
      { label: "Undo", accelerator: "CmdOrCtrl+Z", click: send("undo") },
      { label: "Redo", accelerator: "Shift+CmdOrCtrl+Z", click: send("redo") },
      { type: "separator" },
      { label: "Cut", accelerator: "CmdOrCtrl+X", click: send("cut") }, { label: "Copy", accelerator: "CmdOrCtrl+C", click: send("copy") }, { role: "paste" },
      { label: "Select All", accelerator: "CmdOrCtrl+A", click: send("select-all") },
    ] },
    { label: "View", submenu: [{ role: "togglefullscreen" }, ...(app.isPackaged ? [] : [{ role: "reload" }, { role: "toggleDevTools" }])] },
    { role: "windowMenu" },
    { label: "Help", submenu: [
      { label: "Check for Updates…", click: send("check-updates") },
      { label: "PenNotes on GitHub", click: () => shell.openExternal(`https://github.com/${updater.REPO}`) },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(async () => {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(permission === "media" && !!win && wc === win.webContents));
  ses.setPermissionCheckHandler((wc, permission) => permission === "media" && !!win && wc === win.webContents);
  loadCfg();
  await ensureRoot();
  buildMenu();
  createWindow();
  app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
