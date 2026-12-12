/** The answer of "Check for updates" (see electron/update.cjs). */
export interface UpdateInfo {
  current: string; latest: string | null; tag?: string; newer: boolean; none?: boolean;
  name?: string; notes?: string; page?: string; published?: string;
  asset?: { name: string; url: string; size: number } | null; sumsUrl?: string | null;
}
export const UPDATE_KEY = "pen.updateCheck";
const DAY = 864e5;
/** Check on start only if turned on and the last check is more than a day old. */
export const shouldAutoCheck = (now: number, last: number | null, enabled: boolean) => enabled && (last === null || !Number.isFinite(last) || now - last >= DAY || last > now);
export function parseVersion(v: string): number[] | null { const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(v.trim()); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null; }
export function isNewer(latest: string | null | undefined, current: string): boolean {
  const a = latest ? parseVersion(latest) : null, b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
export const fmtBytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
/** What to do after the installer has been downloaded, for this system. */
export function finishSteps(platform: "mac" | "win" | "linux"): string {
  return platform === "mac" ? "The disk image is open. Quit PenNotes, drag the new PenNotes onto Applications and choose Replace. If macOS says it is damaged, run this once in Terminal: xattr -cr /Applications/PenNotes.app"
    : platform === "win" ? "Close PenNotes, then run the installer that just opened; it replaces the old version. If SmartScreen warns you: More info, then Run anyway."
    : "The new AppImage is in your Downloads folder and can be started. Quit PenNotes and start that file (you can delete the old one).";
}
