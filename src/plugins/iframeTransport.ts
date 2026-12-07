import { PRELUDE } from "./prelude";
import type { Transport } from "./types";

/** One plugin = one sandboxed iframe: opaque origin (no access to the app's DOM, storage or window.pen), scripts only,
 *  and a CSP of default-src 'none' so it cannot make network requests or load anything. It can only talk through postMessage. */
export function createIframeTransport(): Transport {
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", "allow-scripts");
  f.setAttribute("referrerpolicy", "no-referrer");
  f.setAttribute("aria-hidden", "true");
  // Not display:none: Chromium throttles timers in hidden cross-origin frames to ~1 Hz, which would break animated plugins (a laser trail). A transparent 2px frame counts as visible.
  f.style.cssText = "position:fixed;right:0;bottom:0;width:2px;height:2px;border:0;opacity:0;pointer-events:none;z-index:-1";
  f.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'"><script>${PRELUDE}<\/script>`;
  let cb: (m: unknown) => void = () => {};
  const listener = (e: MessageEvent) => { if (e.source === f.contentWindow) cb(e.data); }; // identity check: the origin of a sandboxed frame is "null", so match the window itself
  window.addEventListener("message", listener);
  const ready = new Promise<void>((res) => f.addEventListener("load", () => res(), { once: true }));
  document.body.appendChild(f);
  return {
    ready,
    post: (m) => f.contentWindow?.postMessage(m, "*"),
    onMessage: (c) => { cb = c; },
    dispose: () => { window.removeEventListener("message", listener); f.remove(); },
  };
}
