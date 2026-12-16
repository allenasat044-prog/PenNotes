import { useEffect, useRef, useState } from "react";
import { allTemplates, groupNames, subscribeTemplates } from "../templates/catalog";
import { addCustomTemplate, removeCustomTemplate, thumbOf } from "../templates/custom";
import { BRUSH_PACKS } from "../brushes/pack";
import { allBrushes, brushPacks, packUrls, subscribeBrushes, tipUrl, type BrushInfo } from "../brushes/registry";
import { addBrushes, removeCustomBrush } from "../brushes/custom";
import { addCustomFont, removeCustomFont } from "../fonts/custom";
import { allFonts, familyFor, loadFont, subscribeFonts } from "../fonts/registry";

export type LibraryTab = "brushes" | "fonts" | "templates";
const TABS: { id: LibraryTab; label: string }[] = [{ id: "brushes", label: "Brushes" }, { id: "fonts", label: "Fonts" }, { id: "templates", label: "Templates" }];

/** Shows its children only once they scroll into view (the arrow pack has 500+ pictures). */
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

function CustomTip({ id }: { id: string }) {
  const [u, setU] = useState<string | null>(null);
  useEffect(() => { let dead = false; void tipUrl(id).then((x) => { if (!dead) setU(x); }); return () => { dead = true; }; }, [id]);
  return u ? <img src={u} alt="" draggable={false} /> : <span className="lib-wait" />;
}

/** The library: brushes, fonts and templates in one place. Pick one to use it; add your own with the "+ Add" button of each tab. */
export default function LibraryDialog({ tab, onTab, onClose, brush, font, template, onBrush, onFont, onTemplate }: {
  tab: LibraryTab; onTab: (t: LibraryTab) => void; onClose: () => void;
  brush: string; font: string; template: string | null; onBrush: (id: string) => void; onFont: (id: string) => void; onTemplate: (id: string) => void;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [, bump] = useState(0), [busy, setBusy] = useState(false), [msg, setMsg] = useState(""), [q, setQ] = useState("");
  const [urls, setUrls] = useState<Record<string, Record<string, string>>>({});
  useEffect(() => { dlg.current?.showModal(); }, []);
  useEffect(() => { const a = subscribeBrushes(() => bump((n) => n + 1)), b = subscribeFonts(() => bump((n) => n + 1)), c = subscribeTemplates(() => bump((n) => n + 1)); return () => { a(); b(); c(); }; }, []);
  useEffect(() => { // built-in brush pictures, one pack after the other
    if (tab !== "brushes") return;
    let dead = false;
    void (async () => { for (const p of BRUSH_PACKS) { const m = await packUrls(p.id); if (dead) return; setUrls((u) => (u[p.id] ? u : { ...u, [p.id]: m })); } })();
    return () => { dead = true; };
  }, [tab]);
  useEffect(() => { if (tab === "fonts") allFonts().forEach((f) => void loadFont(f.id)); }, [tab]);
  useEffect(() => { setMsg(""); setQ(""); }, [tab]);

  const run = async (f: () => Promise<string>) => { setBusy(true); setMsg(""); try { setMsg(await f()); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } setBusy(false); };
  const onFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files];
    void run(async () => {
      if (tab === "brushes") { let added = 0, skipped = 0; for (const f of list) { const r = await addBrushes(f, (n) => setMsg(`Adding brushes… ${added + n} so far`)); added += r.added; skipped += r.skipped; } return `Added ${added} brush${added === 1 ? "" : "es"}${skipped ? ` (${skipped} could not be used)` : ""}. They are under “My brushes”.`; }
      if (tab === "fonts") { const names: string[] = []; for (const f of list) { names.push((await addCustomFont(f)).name); } return `Added ${names.join(", ")}.`; }
      const t = await addCustomTemplate(list[0]); return `Added “${t.name}” under My templates.`;
    });
  };
  const accept = tab === "brushes" ? ".abr,image/*" : tab === "fonts" ? ".ttf,.otf,.woff,.woff2" : "application/pdf,image/*";
  const addLabel = tab === "brushes" ? "+ Add brushes…" : tab === "fonts" ? "+ Add font…" : "+ Add template…";
  const needle = q.trim().toLowerCase();

  const brushTile = (b: BrushInfo) => (
    <div key={b.id} className={`lib-tile${brush === b.id ? " on" : ""}`}>
      <button className="lib-pick" title={b.name} aria-label={`Brush ${b.name}`} aria-pressed={brush === b.id} onClick={() => onBrush(b.id)}>
        <Lazy h={64}>{b.custom ? <CustomTip id={b.id} /> : urls[b.pack]?.[b.id] ? <img src={urls[b.pack][b.id]} alt="" draggable={false} /> : <span className="lib-wait" />}</Lazy>
      </button>
      {b.custom && <button className="lib-del" aria-label={`Delete brush ${b.name}`} title="Delete this brush" onClick={() => void removeCustomBrush(b.id)}>×</button>}
    </div>
  );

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
        {tab === "brushes" && (
          <>
            <p className="hint">Pick a brush, then tap the page to stamp it or drag to set its size. Stamps are tinted with the pen colour. Add Photoshop brush files (.abr) or pictures with “+ Add brushes”.</p>
            <input className="lib-search" type="search" placeholder="Search brushes" aria-label="Search brushes" value={q} onChange={(e) => setQ(e.target.value)} />
            {!allBrushes().length && <p className="hint">No brushes yet. Use “+ Add brushes…” (top right) to add Photoshop .abr files or pictures.</p>}
            {brushPacks().map((p) => {
              const list = allBrushes().filter((b) => b.pack === p.id && (!needle || `${b.name} ${p.label}`.toLowerCase().includes(needle)));
              return list.length ? (<section key={p.id}><h4>{p.label} <small>{list.length}</small></h4><div className="lib-grid">{list.map(brushTile)}</div></section>) : null;
            })}
          </>
        )}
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
