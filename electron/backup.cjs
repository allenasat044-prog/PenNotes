// Whole-vault backup / restore as a single .zip. Pure Node (no Electron), streaming, so audio/PDF-heavy vaults never sit in memory.
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const { once } = require("events");
const { Zip, ZipDeflate, Unzip, UnzipInflate, UnzipPassThrough } = require("fflate");

/** Resolve when the stream can take more data (or is closed). Unlike events.once() in a race, it leaves no listeners behind. */
const waitDrain = (w) => new Promise((res, rej) => {
  const done = () => { w.off("drain", done); w.off("close", done); w.off("error", fail); res(); };
  const fail = (e) => { w.off("drain", done); w.off("close", done); w.off("error", fail); rej(e); };
  w.on("drain", done); w.on("close", done); w.on("error", fail);
});
const MANIFEST = "pennotes-backup.json"; // always the FIRST entry, so restore can reject foreign zips before writing anything
const STORED = /\.(webm|png|jpe?g|gif|webp|pdf|zip|mp3|m4a)$/i; // already compressed: store as-is

async function* walk(dir, base = "") {
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) yield* walk(path.join(dir, e.name), rel);
    else if (e.isFile() && !e.name.endsWith(".tmp")) yield rel; // *.tmp = half-written atomic saves
  }
}

async function createBackup(root, outFile, onProgress = () => {}) {
  const files = [];
  for await (const f of walk(root)) files.push(f);
  const tmp = outFile + ".part";
  const out = fs.createWriteStream(tmp);
  let failed = null, needDrain = false;
  const finished = new Promise((res, rej) => { out.on("finish", res); out.on("error", rej); });
  const zip = new Zip((err, chunk, final) => { if (err) { failed = err; return; } if (!out.write(chunk)) needDrain = true; if (final) out.end(); });
  const drain = async () => { if (needDrain) { needDrain = false; await once(out, "drain"); } };
  try {
    const head = new ZipDeflate(MANIFEST, { level: 6 });
    zip.add(head);
    head.push(Buffer.from(JSON.stringify({ app: "PenNotes", format: 1, createdAt: new Date().toISOString(), files: files.length })), true);
    let bytes = 0, done = 0, skipped = 0;
    for (const rel of files) {
      const abs = path.join(root, rel);
      let st;
      try { st = await fsp.stat(abs); } catch { skipped++; continue; } // vanished since listing (e.g. a journal folded into its snapshot)
      // level 0 = "stored" deflate blocks: no CPU spent on already-compressed media, and (unlike a raw pass-through entry) a streaming reader can find where it ends
      const entry = new ZipDeflate(rel, { level: STORED.test(rel) ? 0 : 6 });
      entry.mtime = st.mtimeMs;
      zip.add(entry);
      try {
        for await (const chunk of fs.createReadStream(abs, { highWaterMark: 256 * 1024 })) { entry.push(chunk, false); bytes += chunk.length; await drain(); if (failed) throw failed; }
      } catch (e) { if (e && e.code === "ENOENT") { skipped++; } else throw e; }
      entry.push(new Uint8Array(0), true);
      await drain();
      onProgress({ done: ++done, total: files.length, bytes });
    }
    zip.end();
    await finished;
    if (failed) throw failed;
    await fsp.rename(tmp, outFile);
    return { files: done, skipped, bytes, size: (await fsp.stat(outFile)).size };
  } catch (e) {
    out.destroy();
    await fsp.rm(tmp, { force: true });
    throw e;
  }
}

/** Resolve an archive entry name inside `root`, or null if it would escape (zip-slip) or is not a plain relative path. */
function safeJoin(root, name) {
  if (!name || name.includes("\0") || name.includes("\\") || path.isAbsolute(name) || /^[a-zA-Z]:/.test(name)) return null;
  const p = path.resolve(root, name);
  return p.startsWith(root + path.sep) ? p : null;
}

async function restoreBackup(zipFile, destDir, onProgress = () => {}) {
  await fsp.mkdir(destDir, { recursive: true });
  if ((await fsp.readdir(destDir)).length) throw new Error("Choose an empty folder to restore into.");
  const root = path.resolve(destDir);
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.register(UnzipPassThrough);
  let failed = null, first = true, manifest = null, count = 0, bytes = 0, needDrain = null;
  const closing = [], open = new Set(); // open = output files not yet completed
  unzip.onfile = (file) => {
    if (failed) return;
    if (first) {
      first = false;
      if (file.name !== MANIFEST) { failed = new Error("This zip file is not a PenNotes backup."); return; }
      const parts = [];
      file.ondata = (err, data, final) => { if (err) { failed = err; return; } parts.push(Buffer.from(data)); if (final) { try { manifest = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { failed = new Error("The backup's manifest is damaged."); } } };
      file.start();
      return;
    }
    if (file.name.endsWith("/")) return; // directory entry
    const target = safeJoin(root, file.name);
    if (!target) { failed = new Error(`Unsafe path in backup: ${file.name}`); return; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const ws = fs.createWriteStream(target);
    open.add(ws);
    const closed = new Promise((res, rej) => { ws.on("close", res); ws.on("error", rej); });
    closed.catch(() => {}); // surfaced through Promise.all below; avoid a stray unhandled-rejection warning meanwhile
    closing.push(closed);
    file.ondata = (err, data, final) => {
      if (err) { failed = err; return; }
      bytes += data.length;
      if (!ws.write(data)) needDrain = ws;
      if (final) { open.delete(ws); ws.end(); count++; onProgress({ done: count, total: manifest ? manifest.files : 0, bytes }); }
    };
    file.start();
  };
  try {
    for await (const chunk of fs.createReadStream(zipFile, { highWaterMark: 256 * 1024 })) {
      unzip.push(chunk, false);
      if (failed) throw failed;
      if (needDrain) { // backpressure from the disk; a stream we already end()ed never emits "drain", so also wake on "close"
        const w = needDrain; needDrain = null;
        if (!w.destroyed && (w.writableNeedDrain || (w.writableEnded && !w.writableFinished))) await waitDrain(w);
      }
    }
    unzip.push(new Uint8Array(0), true);
    for (const w of open) w.end(); // a cut-short zip leaves files unfinished: close them so we can report "incomplete" instead of hanging
    if (failed) throw failed;
    await Promise.all(closing);
    if (!manifest) throw new Error("This zip file is not a PenNotes backup.");
    if (count !== manifest.files) throw new Error(`The backup is incomplete (${count} of ${manifest.files} files). It may have been cut short while copying.`);
    return { files: count, bytes };
  } catch (e) {
    for (const w of open) w.destroy();
    await Promise.allSettled(closing);
    for (const n of await fsp.readdir(destDir)) await fsp.rm(path.join(destDir, n), { recursive: true, force: true }); // dest was empty: leave it empty
    throw e;
  }
}

module.exports = { createBackup, restoreBackup, safeJoin, MANIFEST };
