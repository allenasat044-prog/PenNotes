// Run: npx tsx scripts/test-update.ts   (version compare, installer choice, checksum file, download + verification with a local server)
import { createRequire } from "node:module";
import http from "node:http"; import os from "node:os"; import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
const U = createRequire(import.meta.url)("../electron/update.cjs");
let fails = 0; const ok = (c: unknown, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const P = U.DOWNLOAD_PREFIX + "v0.1.7/";
const asset = (n: string) => ({ name: n, browser_download_url: P + n, size: 10 });
const names = ["PenNotes-0.1.7-mac-arm64.dmg", "PenNotes-0.1.7-mac-arm64.zip", "PenNotes-0.1.7-mac-x64.dmg", "PenNotes-0.1.7-mac-x64.zip", "PenNotes-0.1.7-win-x64.exe", "PenNotes-0.1.7-win-x64.zip", "PenNotes-0.1.7-linux-x86_64.AppImage", "PenNotes-0.1.7-linux-x64.tar.gz", "SHA256SUMS.txt"];
const assets = names.map(asset);

(async () => {
  ok(U.compareVersions("0.1.10", "0.1.9") === 1 && U.compareVersions("0.1.9", "0.1.10") === -1 && U.compareVersions("0.1.7", "0.1.7") === 0, "versions compare number by number (0.1.10 is newer than 0.1.9)");
  ok(U.compareVersions("v1.0.0", "0.99.99") === 1 && U.compareVersions("0.2.0", "0.1.99") === 1, "major and minor beat patch");
  ok(U.compareVersions("banana", "0.1.0") === 0 && U.compareVersions("0.1", "0.1.0") === 0, "unreadable versions never count as an update");
  ok(U.parseVersion("v0.1.12")?.join() === "0,1,12" && U.parseVersion("0.1.12-beta.1")?.join() === "0,1,12", "tags with a v prefix are read");
  ok(U.pickAsset(assets, "darwin", "arm64").name.endsWith("mac-arm64.dmg") && U.pickAsset(assets, "darwin", "x64").name.endsWith("mac-x64.dmg"), "macOS gets the dmg for its chip");
  ok(U.pickAsset(assets, "win32", "x64").name.endsWith("win-x64.exe") && U.pickAsset(assets, "linux", "x64").name.endsWith("linux-x86_64.AppImage"), "Windows gets the installer, Linux the AppImage");
  ok(U.pickAsset(assets, "freebsd", "x64") === null && U.pickAsset([], "win32", "x64") === null && U.pickAsset(null, "win32", "x64") === null, "no installer for this system -> null");
  ok(U.pickAsset([{ name: "PenNotes-0.1.7-win-x64.exe", browser_download_url: "https://evil.example/PenNotes-0.1.7-win-x64.exe" }], "win32", "x64") === null, "an asset from another host is ignored");
  ok(U.pickAsset([{ name: "../evil-win-x64.exe", browser_download_url: P + "x" }], "win32", "x64") === null, "odd file names are ignored");
  const sums = U.parseSums("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  PenNotes-0.1.7-win-x64.exe\r\nBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB *PenNotes-0.1.7-mac-x64.dmg\nnot a line");
  ok(sums["PenNotes-0.1.7-win-x64.exe"] === "a".repeat(64) && sums["PenNotes-0.1.7-mac-x64.dmg"] === "b".repeat(64) && Object.keys(sums).length === 2, "SHA256SUMS lines are parsed (also the * binary marker, upper case)");

  // a fake GitHub
  const body = crypto.randomBytes(300000), hex = crypto.createHash("sha256").update(body).digest("hex"), NAME = "PenNotes-0.1.7-win-x64.exe";
  let sumsLine = `${hex}  ${NAME}\n`;
  const srv = http.createServer((req, res) => {
    if (req.url === "/api") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ tag_name: "v0.1.7", name: "PenNotes 0.1.7", body: "Notes", html_url: `https://github.com/${U.REPO}/releases/tag/v0.1.7`, published_at: "2026-12-12T00:00:00Z", assets })); }
    else if (req.url === "/api403") { res.statusCode = 403; res.end("{}"); }
    else if (req.url === "/latest") { res.statusCode = 302; res.setHeader("location", "/releases/tag/v0.1.7"); res.end(); }
    else if (req.url === "/releases/tag/v0.1.7") res.end("<html></html>");
    else if (req.url === "/latest-none") { res.statusCode = 404; res.end(); }
    else if (req.url === "/api404") { res.statusCode = 404; res.end("{}"); }
    else if (req.url === "/api500") { res.statusCode = 500; res.end("{}"); }
    else if (req.url === "/file") { res.setHeader("content-length", body.length); res.end(body); }
    else if (req.url === "/sums") res.end(sumsLine);
    else if (req.url === "/nosums") { res.statusCode = 404; res.end(); }
    else { res.statusCode = 404; res.end(); }
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), "pn-upd-"));

  let err = "";
  const info = await U.checkLatest({ current: "0.1.5", platform: "win32", arch: "x64", api: base + "/api" });
  ok(info.newer && info.latest === "0.1.7" && info.asset.name === NAME && info.notes === "Notes" && info.page.includes(U.REPO), "check: newer release found with this system's installer");
  ok((await U.checkLatest({ current: "0.1.7", platform: "win32", arch: "x64", api: base + "/api" })).newer === false, "check: same version -> no update");
  ok((await U.checkLatest({ current: "0.2.0", platform: "win32", arch: "x64", api: base + "/api" })).newer === false, "check: a newer local build is not 'downgraded'");
  ok((await U.checkLatest({ current: "0.1.5", platform: "win32", arch: "x64", api: base + "/api404" })).none === true, "check: no release yet is fine");
  err = ""; try { await U.checkLatest({ current: "0.1.5", platform: "win32", arch: "x64", api: base + "/api500" }); } catch (e) { err = e.message; }
  ok(/500/.test(err), "check: a server error becomes a readable message");

  // GitHub's API is rate limited (60 calls an hour per network): fall back to the public release page
  const fb = await U.checkLatest({ current: "0.1.5", platform: "darwin", arch: "arm64", api: base + "/api403", page: base + "/latest" });
  ok(fb.newer && fb.latest === "0.1.7" && fb.tag === "v0.1.7" && fb.asset.name === "PenNotes-0.1.7-mac-arm64.dmg" && fb.asset.url === P + "PenNotes-0.1.7-mac-arm64.dmg" && fb.sumsUrl === P + "SHA256SUMS.txt", "rate limited (403): the newest release is read from the release page instead");
  ok(U.assetNameFor("0.1.7", "darwin", "x64") === "PenNotes-0.1.7-mac-x64.dmg" && U.assetNameFor("0.1.7", "win32", "x64") === "PenNotes-0.1.7-win-x64.exe" && U.assetNameFor("0.1.7", "linux", "x64") === "PenNotes-0.1.7-linux-x86_64.AppImage" && U.assetNameFor("1", "aix", "x64") === null, "installer names match what the release workflow produces");
  ok(Object.values(["darwin|arm64", "darwin|x64", "win32|x64", "linux|x64"]).every((k) => { const [pl, ar] = k.split("|"); return U.pickAsset([{ name: U.assetNameFor("0.1.7", pl, ar), browser_download_url: P + U.assetNameFor("0.1.7", pl, ar), size: 1 }], pl, ar) !== null; }), "the names built for the fallback are accepted by the same checks as real assets");
  ok((await U.checkLatest({ current: "0.1.7", platform: "darwin", arch: "arm64", api: base + "/api403", page: base + "/latest" })).newer === false, "fallback: same version -> no update");
  ok((await U.checkLatest({ current: "0.1.5", platform: "darwin", arch: "arm64", api: base + "/api403", page: base + "/latest-none" })).none === true, "fallback: no release yet");
  err = ""; try { await U.checkLatest({ current: "0.1.5", platform: "darwin", arch: "arm64", api: base + "/api403", page: "http://127.0.0.1:1/x" }); } catch (e) { err = e.message; }
  ok(/limiting/.test(err), "both ways failing gives a clear message about the limit");
  err = ""; try { await U.checkLatest({ current: "0.1.5", platform: "darwin", arch: "arm64", api: "http://127.0.0.1:1/x", page: "http://127.0.0.1:1/y" }); } catch (e) { err = e.message; }
  ok(err.length > 0, "offline: an error, never a crash");
  const fr = await U.checkLatest({ current: "0.1.5", platform: "win32", arch: "x64", api: base + "/api403", page: "x", resolveImpl: async () => ({ url: "https://github.com/" + U.REPO + "/releases/tag/v0.2.0", status: 302 }) });
  ok(fr.newer && fr.tag === "v0.2.0" && fr.asset.name === "PenNotes-0.2.0-win-x64.exe", "the app can supply its own redirect resolver (Electron's fetch hides redirects)");
  ok((await U.checkLatest({ current: "0.1.5", platform: "win32", arch: "x64", api: base + "/api403", page: "x", resolveImpl: async () => ({ url: "", status: 200 }) })).none === true && (await U.checkLatest({ current: "0.1.5", platform: "win32", arch: "x64", api: base + "/api403", page: "x", resolveImpl: async () => ({ url: "https://github.com/" + U.REPO + "/releases", status: 302 }) })).none === true, "an empty or non-release address means: no release yet");
  const a = { name: NAME, url: P + NAME, size: body.length }, local = (u) => u.replace(P, base + "/").replace(NAME, "file");
  const fetchLocal = (u, o) => fetch(u.startsWith(P) ? base + "/file" : u, o);
  let last = 0; const r = await U.download({ asset: a, sumsUrl: base + "/sums", dir, fetchImpl: fetchLocal, onProgress: (p) => (last = p.received) });
  ok(r.verified && fs.readFileSync(r.path).equals(body) && r.sha256 === hex && last === body.length && !fs.existsSync(r.path + ".part"), "download: file saved, checksum verified, progress reported, no .part left");
  ok(U.openable(r.path, dir) && !U.openable(r.path, os.tmpdir()) && !U.openable(path.join(dir, "evil.exe"), dir), "only a file this updater saved can be opened");
  fs.unlinkSync(r.path);
  sumsLine = `${"0".repeat(64)}  ${NAME}\n`; err = "";
  try { await U.download({ asset: a, sumsUrl: base + "/sums", dir, fetchImpl: (u, o) => fetch(u.startsWith(P) ? base + "/file" : u, o) }); } catch (e) { err = e.message; }
  ok(/checksum/.test(err) && !fs.existsSync(path.join(dir, NAME)) && !fs.existsSync(path.join(dir, NAME + ".part")), "download: a wrong checksum deletes the file and refuses");
  const r2 = await U.download({ asset: a, sumsUrl: base + "/nosums", dir, fetchImpl: fetchLocal });
  ok(r2.verified === false && fs.existsSync(r2.path), "download: no checksum file reachable -> saved but marked unverified");
  err = ""; try { await U.download({ asset: { name: NAME, url: "https://evil.example/x/" + NAME, size: 1 }, dir, fetchImpl: fetchLocal }); } catch (e) { err = e.message; }
  ok(/official/.test(err), "download: refuses a file from another host");
  err = ""; try { await U.download({ asset: { name: "evil.sh", url: P + "evil.sh", size: 1 }, dir, fetchImpl: fetchLocal }); } catch (e) { err = e.message; }
  ok(/official/.test(err), "download: refuses unexpected file types");
  err = ""; try { await U.download({ asset: a, dir, fetchImpl: async () => ({ ok: false, status: 503, headers: new Map(), body: null }) }); } catch (e) { err = e.message; }
  ok(/503/.test(err), "download: a failed request gives a readable error");
  srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
