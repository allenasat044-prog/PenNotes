import { useEffect, useRef, useState } from "react";
import { allTemplates, groupNames, subscribeTemplates } from "../templates/catalog";
import { addCustomTemplate, removeCustomTemplate, thumbOf } from "../templates/custom";
import { addCustomFont, removeCustomFont } from "../fonts/custom";
import { allFonts, familyFor, loadFont, subscribeFonts } from "../fonts/registry";

export type LibraryTab = "fonts" | "templates";
const TABS: { id: LibraryTab; label: string }[] = [{ id: "fonts", label: "Fonts" }, { id: "templates", label: "Templates" }];

/** Shows its children only once they scroll into view (long lists of pictures). */
function Lazy({ children, h }: { children: React.ReactNode; h: number }) {
  const el = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!el.current || on) return;
    const o = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setOn(true); o.disconnect(); } }, { rootMargin: "200px" });
    o.observe(el.current);
    return () => o.disconnect();
  }, [on]);
  return <div ref={el} style={{ minHeight: on ? undefined : h }}>{on ? children : null}</div>;
}

/** The library: fonts and templates in one place. Pick one to use it; add your own with the "+ Add" button of each tab. */
export default function LibraryDialog({ tab, onTab, onClose, font, template, onFont, onTemplate }: {
  tab: LibraryTab; onTab: (t: LibraryTab) => void; onClose: () => void;
  font: string; template: string | null; onFont: (id: string) => void; onTemplate: (id: string) => void;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [, bump] = useState(0), [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
  useEffect(() => { dlg.current?.showModal(); }, []);
  useEffect(() => { const b = subscribeFonts(() => bump((n) => n + 1)), c = subscribeTemplates(() => bump((n) => n + 1)); return () => { b(); c(); }; }, []);
  useEffect(() => { if (tab === "fonts") allFonts().forEach((f) => void loadFont(f.id)); }, [tab]);
  useEffect(() => { setMsg(""); }, [tab]);

  const run = async (f: () => Promise<string>) => { setBusy(true); setMsg(""); try { setMsg(await f()); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } setBusy(false); };
  const onFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files];
    void run(async () => {
      if (tab === "fonts") { const names: string[] = []; for (const f of list) { names.push((await addCustomFont(f)).name); } return `Added ${names.join(", ")}.`; }
      const t = await addCustomTemplate(list[0]); return `Added “${t.name}” under My templates.`;
    });
  };
  const accept = tab === "fonts" ? ".ttf,.otf,.woff,.woff2" : "application/pdf,image/*";
  const addLabel = tab === "fonts" ? "+ Add font…" : "+ Add template…";
  return (
    <dialog ref={dlg} className="dlg wide lib" onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label="Library">
      <div className="lib-head">
        <h3>Library</h3>
        <div className="seg" role="tablist" aria-label="Library">{TABS.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} aria-pressed={tab === t.id} onClick={() => onTab(t.id)}>{t.label}</button>)}</div>
        <button className="lib-add" disabled={busy} onClick={() => file.current?.click()}>{busy ? "Adding…" : addLabel}</button>
        <input ref={file} type="file" hidden multiple={tab !== "templates"} accept={accept} onChange={(e) => { const f = e.target.files; onFiles(f); e.target.value = ""; }} />
      </div>
      {msg && <p className="notice" role="status">{msg}</p>}
      <div className="lib-body">
        {tab === "fonts" && (
          <>
            <p className="hint">Pick the font for new text boxes (select the Text tool). Add your own .ttf, .otf or .woff files with “+ Add font”.</p>
            <ul className="lib-fonts">
              {[{ id: "", name: "Normal font", custom: false }, ...allFonts()].map((f) => (
                <li key={f.id || "normal"} className={font === f.id ? "on" : ""}>
                  <button className="lib-font" aria-pressed={font === f.id} onClick={() => onFont(f.id)}>
                    <span className="lib-font-name">{f.name}</span>
                    <span className="lib-font-sample" style={{ fontFamily: familyFor(f.id) }}>The quick brown fox 0123 Hello world</span>
                  </button>
                  {f.custom && <button className="lib-del" aria-label={`Delete font ${f.name}`} title="Delete this font" onClick={() => void removeCustomFont(f.id)}>×</button>}
                </li>
              ))}
            </ul>
          </>
        )}
        {tab === "templates" && (
          <>
            <p className="hint">Click a template to use it for this note (a note that already has writing can only switch to a page of the same size).</p>
            {groupNames().map((g) => (
              <section key={g}>
                <h4>{g}</h4>
                <div className="tpl-grid">
                  {allTemplates().filter((t) => t.group === g).map((t) => (
                    <div key={t.id} className={`lib-tile tpl-tile${template === t.id ? " on" : ""}`}>
                      <button className="lib-pick" title={t.name} aria-label={`Template ${t.name}`} aria-pressed={template === t.id} onClick={() => onTemplate(t.id)}>
                        <Lazy h={120}>{thumbOf(t.id) ? <img src={thumbOf(t.id)} alt="" draggable={false} /> : <span className="lib-wait" style={{ background: t.paper, aspectRatio: `794/${t.h}` }} />}</Lazy>
                        <span className="lib-cap">{t.name}</span>
                      </button>
                      {t.custom && <button className="lib-del" aria-label={`Delete template ${t.name}`} title="Delete this template" onClick={() => void removeCustomTemplate(t.id)}>×</button>}
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </>
        )}
      </div>
      <div className="lib-foot"><button className="primary" onClick={onClose}>Done</button></div>
    </dialog>
  );
}
