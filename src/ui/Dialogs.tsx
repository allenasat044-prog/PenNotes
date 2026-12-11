import { useEffect, useRef, useState } from "react";
import type React from "react";
import { allTemplates, groupNames, subscribeTemplates } from "../templates/catalog";
import { addCustomTemplate, thumbOf } from "../templates/custom";

export interface Opt { value: string; label: string }
type Req =
  | { kind: "text"; title: string; value: string; ok: string; res: (v: string | null) => void }
  | { kind: "choice"; title: string; options: Opt[]; ok: string; res: (v: string | null) => void }
  | { kind: "confirm"; title: string; body: string; ok: string; res: (v: boolean) => void }
  | { kind: "template"; title: string; current: string; blank: boolean; ok: string; res: (v: string | null) => void };

/** In-app dialogs. (Electron has no window.prompt, and these look the same on every platform.) */
export function useDialogs() {
  const [req, setReq] = useState<Req | null>(null);
  const ask = (title: string, value = "", ok = "Save") => new Promise<string | null>((res) => setReq({ kind: "text", title, value, ok, res }));
  const choose = (title: string, options: Opt[], ok = "Move") => new Promise<string | null>((res) => setReq({ kind: "choice", title, options, ok, res }));
  const confirm = (title: string, body: string, ok = "OK") => new Promise<boolean>((res) => setReq({ kind: "confirm", title, body, ok, res }));
  /** Template picker: resolves to a template id, "" for the unlimited blank canvas, or null if cancelled. */
  const pickTemplate = (title: string, current: string, ok = "Use this template", blank = true) => new Promise<string | null>((res) => setReq({ kind: "template", title, current, blank, ok, res }));
  const node = req && <DialogView req={req} done={(v) => { (req.res as (x: unknown) => void)(v); setReq(null); }} />;
  return { ask, choose, confirm, pickTemplate, node };
}

function DialogView({ req, done }: { req: Req; done: (v: unknown) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [val, setVal] = useState(req.kind === "text" ? req.value : req.kind === "choice" ? req.options[0]?.value ?? "" : req.kind === "template" ? req.current : "");
  useEffect(() => { ref.current?.showModal(); }, []);
  const [, bump] = useState(0), [busy, setBusy] = useState(false), [tplMsg, setTplMsg] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => subscribeTemplates(() => bump((n) => n + 1)), []);
  const addOwn = async (f: File | undefined) => { // "Add my own template": a PDF or a picture becomes a page
    if (!f) return;
    setBusy(true); setTplMsg("");
    try { const t = await addCustomTemplate(f); setVal(t.id); } catch (e) { setTplMsg(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const cancel = () => done(req.kind === "confirm" ? false : null);
  const submit = (e: React.FormEvent) => { e.preventDefault(); done(req.kind === "confirm" ? true : req.kind === "text" ? val.trim() : val); };
  return (
    <dialog ref={ref} className={req.kind === "template" ? "dlg wide" : "dlg"} onCancel={(e) => { e.preventDefault(); cancel(); }}>
      <form onSubmit={submit}>
        <h3>{req.title}</h3>
        {req.kind === "text" && <input autoFocus aria-label={req.title} value={val} onChange={(e) => setVal(e.target.value)} onFocus={(e) => e.currentTarget.select()} />}
        {req.kind === "choice" && (
          <select autoFocus aria-label={req.title} value={val} onChange={(e) => setVal(e.target.value)}>
            {req.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        )}
        {req.kind === "confirm" && <p>{req.body}</p>}
        {req.kind === "template" && (
          <div className="tpl-scroll" role="radiogroup" aria-label="Page template">
            {req.blank && (
              <section>
                <h4>Free</h4>
                <div className="tpl-grid">
                  <label className={`tpl${val === "" ? " on" : ""}`}>
                    <input type="radio" name="tpl" value="" checked={val === ""} onChange={() => setVal("")} />
                    <span className="tpl-img tpl-blank" />
                    <span className="tpl-name">Blank, unlimited canvas</span>
                  </label>
                </div>
              </section>
            )}
            {groupNames().map((g) => (
              <section key={g}>
                <h4>{g}</h4>
                <div className="tpl-grid">
                  {allTemplates().filter((t) => t.group === g).map((t) => (
                    <label key={t.id} className={`tpl${val === t.id ? " on" : ""}`}>
                      <input type="radio" name="tpl" value={t.id} checked={val === t.id} onChange={() => setVal(t.id)} />
                      {thumbOf(t.id) ? <img className="tpl-img" src={thumbOf(t.id)} alt="" draggable={false} /> : <span className="tpl-img" style={{ background: t.paper, aspectRatio: `794/${t.h}` }} />}
                      <span className="tpl-name">{t.name}</span>
                    </label>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        {req.kind === "template" && (
          <div className="tpl-add">
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} title="Use a PDF (first page) or a picture as your own page template">{busy ? "Adding…" : "+ Add my own template…"}</button>
            <input ref={fileRef} type="file" hidden accept="application/pdf,image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void addOwn(f); }} />
            {tplMsg && <span className="error" role="alert">{tplMsg}</span>}
          </div>
        )}
        <div className="row end">
          <button type="button" onClick={cancel}>Cancel</button>
          <button className="primary" type="submit">{req.ok}</button>
        </div>
      </form>
    </dialog>
  );
}
