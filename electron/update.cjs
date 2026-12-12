// In-app updates: look at the latest GitHub release, download the installer for this system, check its SHA-256 and open it.
// Nothing is installed silently: the builds are not code-signed yet, so you finish the install yourself (drag to Applications / run the installer).
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const REPO = "allenasat044-prog/PenNotes";
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;
const NAME_RE = /^PenNotes-[A-Za-z0-9._-]+\.(dmg|exe|AppImage|zip|tar\.gz)$/;
const MAX_BYTES = 600 * 1024 * 1024;

/** "v0.1.12" / "0.1.12" -> [0,1,12]; null if it is not a plain version. */
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(String(v).trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
/** 1 if a is newer than b, -1 if older, 0 if equal or not comparable. */
function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}
/** The installer for this system from a release's asset list (names as built by the release workflow). */
function pickAsset(assets, platform, arch) {
  const want = platform === "darwin" ? (arch === "arm64" ? /-mac-arm64\.dmg$/ : /-mac-x64\.dmg$/)
    : platform === "win32" ? /-win-x64\.exe$/
    : platform === "linux" ? /-linux-x86_64\.AppImage$/ : null;
  if (!want || !Array.isArray(assets)) return null;
  const a = assets.find((x) => x && typeof x.name === "string" && want.test(x.name) && NAME_RE.test(x.name) && typeof x.browser_download_url === "string" && x.browser_download_url.startsWith(DOWNLOAD_PREFIX));
  return a ? { name: a.name, url: a.browser_download_url, size: Number(a.size) || 0 } : null;
}
/** sha256sum format: "<64 hex>  <file name>" per line. */
function parseSums(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) { const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line); if (m) out[m[2]] = m[1].toLowerCase(); }
  return out;
}
const safeAsset = (a) => !!a && typeof a.name === "string" && NAME_RE.test(a.name) && typeof a.url === "string" && a.url.startsWith(DOWNLOAD_PREFIX) && !a.url.includes("..");

const LATEST_PAGE = `https://github.com/${REPO}/releases/latest`;
/** File name of the installer for a version, exactly as the release workflow names it. */
function assetNameFor(version, platform, arch) {
  return platform === "darwin" ? `PenNotes-${version}-mac-${arch === "arm64" ? "arm64" : "x64"}.dmg`
    : platform === "win32" ? `PenNotes-${version}-win-x64.exe`
    : platform === "linux" ? `PenNotes-${version}-linux-x86_64.AppImage` : null;
}
/** The GitHub API only allows 60 anonymous calls an hour per network, so a shared network can be locked out.
 *  The public release page has no such limit: /releases/latest redirects to /releases/tag/<tag>, which names the newest release. */
async function checkViaPage({ current, platform, arch, fetchImpl, page, resolveImpl }) {
  // where does /releases/latest lead? (Electron's fetch does not report the final address, so the app passes its own resolver)
  const res = resolveImpl ? await resolveImpl(page) : await fetchImpl(page, { method: "HEAD", headers: { "User-Agent": "PenNotes-updater" } });
  let pathname = "";
  try { pathname = new URL(res.url).pathname; } catch { /* unknown address: treated as "no release" below */ }
  const m = /\/releases\/tag\/(v?\d+\.\d+\.\d+[A-Za-z0-9._-]*)$/.exec(pathname);
  if (!m) { // the address is not a release page: nothing published yet (GitHub then shows the plain releases list or a 404)
    if (res.status === 404 || (res.status >= 200 && res.status < 400)) return { current, latest: null, newer: false, none: true };
    throw new Error(`GitHub answered ${res.status}. Try again later.`);
  }
  const tag = m[1], latest = tag.replace(/^v/, ""), name = assetNameFor(latest, platform, arch);
  return {
    current, latest, tag, newer: compareVersions(latest, current) > 0, name: `PenNotes ${latest}`, notes: "", page: `https://github.com/${REPO}/releases/tag/${tag}`, published: "",
    asset: name ? { name, url: `${DOWNLOAD_PREFIX}${tag}/${name}`, size: 0 } : null, sumsUrl: `${DOWNLOAD_PREFIX}${tag}/SHA256SUMS.txt`,
  };
}

async function checkLatest({ current, platform, arch, fetchImpl = fetch, api = API, page = LATEST_PAGE, resolveImpl }) {
  let res;
  try { res = await fetchImpl(api, { headers: { Accept: "application/vnd.github+json", "User-Agent": "PenNotes-updater" } }); } catch { res = null; }
  if (!res || res.status === 403 || res.status === 429) { // rate limited or API unreachable: use the release page instead
    try { return await checkViaPage({ current, platform, arch, fetchImpl, page, resolveImpl }); }
    catch (e) { throw new Error(res ? "GitHub is limiting requests from this network. Try again in a while, or download the new version from the project's Releases page." : (e && e.message) || "Could not reach GitHub. Check your internet connection."); }
  }
  if (res.status === 404) return { current, latest: null, newer: false, none: true };
  if (!res.ok) throw new Error(`GitHub answered ${res.status}. Try again later.`);
  const rel = await res.json();
  const latest = String(rel.tag_name || "").replace(/^v/, "");
  const sums = (rel.assets || []).find((a) => a && a.name === "SHA256SUMS.txt" && typeof a.browser_download_url === "string" && a.browser_download_url.startsWith(DOWNLOAD_PREFIX));
  return {
    current, latest, tag: rel.tag_name, newer: compareVersions(latest, current) > 0, name: rel.name || "", notes: String(rel.body || "").slice(0, 4000),
    page: typeof rel.html_url === "string" && rel.html_url.startsWith(`https://github.com/${REPO}/`) ? rel.html_url : `https://github.com/${REPO}/releases/latest`,
    published: rel.published_at || "", asset: pickAsset(rel.assets, platform, arch), sumsUrl: sums ? sums.browser_download_url : null,
  };
}

/** Download to `dir` (as <name>.part, renamed when complete) and check the SHA-256 against SHA256SUMS.txt when the release has one. */
async function download({ asset, sumsUrl, dir, onProgress = () => {}, fetchImpl = fetch }) {
  if (!safeAsset(asset)) throw new Error("That file is not an official PenNotes download.");
  fs.mkdirSync(dir, { recursive: true });
  const finalPath = path.join(dir, asset.name), part = finalPath + ".part";
  const res = await fetchImpl(asset.url, { headers: { "User-Agent": "PenNotes-updater" } });
  if (!res.ok || !res.body) throw new Error(`The download failed (${res.status}).`);
  const total = Number(res.headers.get("content-length")) || asset.size || 0;
  if (total > MAX_BYTES) throw new Error("The file is unexpectedly large.");
  const hash = crypto.createHash("sha256"), out = fs.createWriteStream(part);
  let received = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.length;
      if (received > MAX_BYTES) throw new Error("The file is unexpectedly large.");
      hash.update(value);
      if (!out.write(value)) await new Promise((r) => out.once("drain", r));
      onProgress({ received, total });
    }
    await new Promise((resolve, reject) => { out.end((e) => (e ? reject(e) : resolve())); });
  } catch (e) { out.destroy(); try { fs.unlinkSync(part); } catch {} throw e; }
  const digest = hash.digest("hex");
  let verified = false;
  if (sumsUrl) {
    try {
      const r = await fetchImpl(sumsUrl, { headers: { "User-Agent": "PenNotes-updater" } });
      const want = r.ok ? parseSums(await r.text())[asset.name] : null;
      if (want) {
        if (want !== digest) { try { fs.unlinkSync(part); } catch {} throw new Error("The downloaded file does not match its checksum, so it was deleted. Try again."); }
        verified = true;
      }
    } catch (e) { if (/checksum/.test(String(e.message))) throw e; /* checksum file unreachable: continue unverified */ }
  }
  fs.renameSync(part, finalPath);
  return { path: finalPath, verified, sha256: digest, bytes: received };
}

/** Only files this updater put in the download folder may be opened. */
function openable(file, dir) { return path.dirname(path.resolve(file)) === path.resolve(dir) && NAME_RE.test(path.basename(file)) && fs.existsSync(file); }

module.exports = { REPO, API, LATEST_PAGE, assetNameFor, DOWNLOAD_PREFIX, NAME_RE, parseVersion, compareVersions, pickAsset, parseSums, safeAsset, checkLatest, download, openable };
