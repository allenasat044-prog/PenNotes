// Run: node scripts/test-backup.cjs
const fs = require("fs"), fsp = fs.promises, path = require("path"), os = require("os"), crypto = require("crypto");
const { zipSync, strToU8 } = require("fflate");
const { createBackup, restoreBackup, safeJoin, MANIFEST } = require("../electron/backup.cjs");
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pn-bk-"));
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const tree = (root, base = "") => fs.readdirSync(path.join(root, base), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? tree(root, path.join(base, e.name)) : [path.join(base, e.name)]).sort();
const rejects = async (p) => { try { await p; return null; } catch (e) { return e.message; } };

const watchdog = setTimeout(() => { console.log("FAIL timeout: a backup/restore step never finished"); process.exit(1); }, 90_000);
(async () => {
  // a vault with everything the app produces
  const v = path.join(tmp, "vault"); const w = (rel, data) => { const f = path.join(v, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
  w("Math/Algebra.note.json", JSON.stringify({ version: 2, id: "a", pages: [{ strokes: [] }] }));
  w("Math/Algebra.note.journal", '{"q":1}\n{"q":2,"ia":[{"id":"x"');           // un-compacted journal with a torn tail: must be copied verbatim
  w("Café ✓/Unicode — naïve.note.json", "{}");
  w("History/Rome.note.json", "x".repeat(50_000));
  w("attachments/abc.png", crypto.randomBytes(300_000));
  w("attachments/rec-1.webm", crypto.randomBytes(2_000_000));
  w("attachments/empty.bin", Buffer.alloc(0));
  w(".pennotes/index.json", '{"version":1,"notes":[],"folders":{}}');
  w("Math/Algebra.note.json.4242.tmp", "half written");                           // must NOT be backed up
  w("Deep/a/b/c/d/e/f.note.json", "{}");
  const big = path.join(v, "attachments/big.pdf"); fs.writeFileSync(big, crypto.randomBytes(1)); const fd = fs.openSync(big, "w"); for (let i = 0; i < 60; i++) fs.writeSync(fd, crypto.randomBytes(1_000_000)); fs.closeSync(fd);

  const zip = path.join(tmp, "backup.zip"); const prog = [];
  const t0 = Date.now(); const r = await createBackup(v, zip, (p) => prog.push(p));
  const expectFiles = tree(v).filter((f) => !f.endsWith(".tmp"));
  ok(r.files === expectFiles.length && fs.existsSync(zip) && !fs.existsSync(zip + ".part"), `backup wrote ${r.files} files into one zip (${(r.size / 1e6).toFixed(1)} MB from ${(r.bytes / 1e6).toFixed(1)} MB, ${Date.now() - t0} ms), no temp file left`);
  ok(prog.length === r.files && prog.at(-1).done === prog.at(-1).total, "progress is reported for every file");
  const dest = path.join(tmp, "restored");
  const rr = await restoreBackup(zip, dest);
  const got = tree(dest);
  ok(JSON.stringify(got) === JSON.stringify(expectFiles) && rr.files === expectFiles.length, `restore recreates exactly the same ${rr.files} files (no manifest, no .tmp)`);
  ok(expectFiles.every((f) => sha(path.join(v, f)) === sha(path.join(dest, f))), "every file is byte-identical (incl. Unicode names, the torn journal, 60 MB PDF, empty file)");
  ok(!got.some((f) => f.endsWith(".tmp")) && got.includes(".pennotes/index.json"), "half-written .tmp files are skipped; the hidden library index is included");

  // ---- refusals ----
  ok(/empty folder/.test((await rejects(restoreBackup(zip, dest))) || ""), "restoring into a non-empty folder is refused (nothing is overwritten)");
  const evil = path.join(tmp, "evil.zip");
  fs.writeFileSync(evil, Buffer.from(zipSync({ [MANIFEST]: strToU8(JSON.stringify({ app: "PenNotes", format: 1, files: 1 })), "../escaped.txt": strToU8("pwned") }, { level: 0 })));
  const d2 = path.join(tmp, "d2");
  ok(/Unsafe path/.test((await rejects(restoreBackup(evil, d2))) || "") && !fs.existsSync(path.join(tmp, "escaped.txt")) && fs.readdirSync(d2).length === 0, "zip-slip (\"../escaped.txt\") is rejected, nothing written outside, destination left empty");
  for (const bad of ["/etc/x", "C:\\x", "a\\..\\b", "a/\0b", ""]) if (safeJoin("/r", bad) !== null) ok(false, "safeJoin accepted " + JSON.stringify(bad));
  ok(safeJoin("/r", "a/../../x") === null && safeJoin("/r", "a/b.txt") === "/r/a/b.txt", "safeJoin: traversal refused, normal paths resolved");
  const foreign = path.join(tmp, "foreign.zip"); fs.writeFileSync(foreign, Buffer.from(zipSync({ "hello.txt": strToU8("hi") })));
  const d3 = path.join(tmp, "d3"); ok(/not a PenNotes backup/.test((await rejects(restoreBackup(foreign, d3))) || "") && fs.readdirSync(d3).length === 0, "an ordinary zip is rejected before anything is extracted");
  const cut = path.join(tmp, "cut.zip"); fs.writeFileSync(cut, fs.readFileSync(zip).subarray(0, Math.floor(fs.statSync(zip).size * 0.6)));
  const d4 = path.join(tmp, "d4"); const e4 = await rejects(restoreBackup(cut, d4));
  ok(!!e4 && fs.readdirSync(d4).length === 0, `a truncated backup fails (${(e4 || "").slice(0, 60)}) and leaves the destination empty`);
  const junk = path.join(tmp, "junk.zip"); fs.writeFileSync(junk, crypto.randomBytes(5000)); const d5 = path.join(tmp, "d5");
  ok(!!(await rejects(restoreBackup(junk, d5))) && fs.readdirSync(d5).length === 0, "random bytes are rejected cleanly");
  // a backup taken while the app is writing: a file vanishing mid-backup is skipped, not fatal
  const v2 = path.join(tmp, "v2"); fs.mkdirSync(v2); fs.writeFileSync(path.join(v2, "a.note.json"), "{}"); fs.writeFileSync(path.join(v2, "b.note.json"), "{}");
  const origStat = fsp.stat; fsp.stat = async (p) => { if (p.endsWith("b.note.json")) { const e = new Error("gone"); e.code = "ENOENT"; throw e; } return origStat(p); };
  const r2 = await createBackup(v2, path.join(tmp, "v2.zip")); fsp.stat = origStat;
  ok(r2.files === 1 && r2.skipped === 1, "a file that vanishes mid-backup is skipped and counted, not fatal");
  // empty vault
  const v3 = path.join(tmp, "v3"); fs.mkdirSync(v3); const r3 = await createBackup(v3, path.join(tmp, "v3.zip")); const d6 = path.join(tmp, "d6"); const rr3 = await restoreBackup(path.join(tmp, "v3.zip"), d6);
  ok(r3.files === 0 && rr3.files === 0 && fs.readdirSync(d6).length === 0, "an empty vault backs up and restores");
  // restore must also report incomplete manifests
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); clearTimeout(watchdog); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
