import { useEffect, useRef, useState } from "react";
import { getPrefs, setPrefs } from "../prefs";
import { UPDATE_KEY, finishSteps, fmtBytes, isNewer, type UpdateInfo } from "../update";

type Status = "idle" | "checking" | "uptodate" | "available" | "downloading" | "downloaded" | "error";
const platform = (): "mac" | "win" | "linux" => (/Mac/i.test(navigator.userAgent) ? "mac" : /Win/i.test(navigator.userAgent) ? "win" : "linux");

/** "About and updates" on the Settings page: shows the version, looks for a newer release, downloads the installer and opens it. */
export default function UpdateSection({ checkNow, onInfo }: { checkNow: number; onInfo: (i: UpdateInfo | null) => void }) {
  const api = window.pen?.update;
  const [version, setVersion] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [msg, setMsg] = useState(""), [prog, setProg] = useState({ received: 0, total: 0 });
  const [file, setFile] = useState<{ path: string; verified: boolean } | null>(null);
  const [, bump] = useState(0);
  const last = useRef(0);

  const check = async () => {
    if (!api) return;
    setStatus("checking"); setMsg(""); setFile(null);
    try {
      const i = await api.check();
      setInfo(i); setVersion(i.current);
      try { localStorage.setItem(UPDATE_KEY, JSON.stringify({ t: Date.now(), info: i })); } catch { /* ignore */ }
      onInfo(i.newer ? i : null);
      setStatus(i.newer ? "available" : "uptodate");
    } catch (e) { setStatus("error"); setMsg(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e)); }
  };
  useEffect(() => { void api?.version().then(setVersion).catch(() => {}); }, [api]);
  useEffect(() => { if (checkNow > last.current) { last.current = checkNow; void check(); } }, [checkNow]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => api?.onProgress((p) => setProg(p)), [api]);

  const download = async () => {
    if (!api || !info?.asset) return;
    setStatus("downloading"); setProg({ received: 0, total: info.asset.size }); setMsg("");
    try {
      const r = await api.download(info.asset, info.sumsUrl ?? null);
      setFile({ path: r.path, verified: r.verified });
      await api.open(r.path);
      setStatus("downloaded");
    } catch (e) { setStatus("error"); setMsg(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e)); }
  };
  const pct = prog.total ? Math.min(100, Math.round((prog.received / prog.total) * 100)) : 0;
  const p = getPrefs();

  if (!api) return (
    <section aria-labelledby="s-upd"><h3 id="s-upd">About and updates</h3><p className="lead">Updates are checked and downloaded in the desktop app. Get the latest version from the Releases page of the project on GitHub.</p></section>
  );
  return (
    <section aria-labelledby="s-upd">
      <h3 id="s-upd">About and updates</h3>
      <div className="set-row"><div className="lbl">PenNotes {version && <b>{version}</b>}<small>Your notes stay in your notes folder; updating never touches them.</small></div>
        <button disabled={status === "checking" || status === "downloading"} onClick={check}>{status === "checking" ? "Checking…" : "Check for updates"}</button></div>
      <div className="set-row"><div className="lbl">Check when PenNotes starts<small>About once a day, PenNotes asks GitHub whether a newer version exists. Nothing else is sent.</small></div>
        <div className="seg" role="group" aria-label="Check when PenNotes starts">
          <button aria-pressed={!p.autoUpdateCheck} onClick={() => { setPrefs({ autoUpdateCheck: false }); bump((n) => n + 1); }}>Off</button>
          <button aria-pressed={p.autoUpdateCheck} onClick={() => { setPrefs({ autoUpdateCheck: true }); bump((n) => n + 1); }}>On</button>
        </div></div>
      {status === "uptodate" && <p className="notice" role="status">{info?.none ? "No release has been published yet." : `You have the latest version (${info?.current}).`}</p>}
      {status === "error" && <p className="error" role="alert">{msg || "Something went wrong."}</p>}
      {(status === "available" || status === "downloading" || status === "downloaded") && info && (
        <div className="upd-card">
          <div className="upd-head"><b>Version {info.latest} is available</b>{info.published && <small> · {new Date(info.published).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</small>}</div>
          {info.notes && <pre className="upd-notes">{info.notes}</pre>}
          {status === "available" && (
            <div className="upd-acts">
              {info.asset ? <button className="primary" onClick={download}>Download and open installer ({fmtBytes(info.asset.size)})</button> : <span className="hint">There is no installer for this system in that release.</span>}
              {info.page && <button onClick={() => void api.page(info.page!)}>View on GitHub</button>}
            </div>
          )}
          {status === "downloading" && (<div className="upd-prog"><progress value={prog.received} max={prog.total || undefined} aria-label="Download progress" /> <span>{prog.total ? `${pct}% of ${fmtBytes(prog.total)}` : fmtBytes(prog.received)}</span></div>)}
          {status === "downloaded" && file && (
            <>
              <p className="notice" role="status">Downloaded{file.verified ? " and checked (SHA-256 matches)" : " (the checksum could not be checked)"}. {finishSteps(platform())}</p>
              <div className="upd-acts"><button onClick={() => void api.open(file.path)}>Open installer again</button></div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
