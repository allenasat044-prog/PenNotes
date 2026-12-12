import { useEffect, useRef, useState } from "react";
import { PAGE_H } from "../templates/pages";
import { allTemplates, groupNames, subscribeTemplates } from "../templates/catalog";
import { addCustomTemplate, removeCustomTemplate, renameCustomTemplate, thumbOf } from "../templates/custom";

const sizeLabel = (h: number, custom?: boolean) => (h === PAGE_H ? "A4" : h === 1028 ? "US Letter" : h < 794 ? "Landscape" : custom ? "Your size" : "Notebook");

/** Gallery: every page template (built in and yours). Start a note with one, add your own from a PDF or a picture, rename or delete yours. */
export default function GalleryView({ onUse, confirm, ask }: { onUse: (id: string) => void; confirm: (title: string, body: string, ok?: string) => Promise<boolean>; ask: (title: string, value?: string, ok?: string) => Promise<string | null> }) {
  const [, tick] = useState(0);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => subscribeTemplates(() => tick((n) => n + 1)), []);
  const add = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setMsg("");
    try { const t = await addCustomTemplate(f); setMsg(`Added “${t.name}”. Press Use to start a note with it.`); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  return (
    <div className="gallery">
      <header className="gal-head">
        <div><h2>Gallery</h2><p className="lead">Page templates for new notes. Add your own from a PDF (its first page) or a picture.</p></div>
        <button className="primary" disabled={busy} onClick={() => file.current?.click()}>{busy ? "Adding…" : "+ Add template"}</button>
        <input ref={file} type="file" hidden accept="application/pdf,image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void add(f); }} />
      </header>
      {msg && <p className="notice" role="status">{msg}</p>}
      {groupNames().map((g) => (
        <section key={g}>
          <h3>{g}</h3>
          <ul className="gal-grid">
            {allTemplates().filter((t) => t.group === g).map((t) => (
              <li key={t.id} className="gal-card">
                {thumbOf(t.id) ? <img src={thumbOf(t.id)} alt="" draggable={false} /> : <span className="gal-blank" style={{ background: t.paper, aspectRatio: `794/${t.h}` }} />}
                <div className="gal-name" title={t.name}>{t.name}</div>
                <div className="gal-size">{sizeLabel(t.h, t.custom)}{t.dark ? " · dark" : ""}</div>
                <div className="gal-acts">
                  <button className="primary" onClick={() => onUse(t.id)}>Use</button>
                  {t.custom && <button onClick={async () => { const v = await ask("Rename template", t.name, "Rename"); if (v) void renameCustomTemplate(t.id, v); }}>Rename</button>}
                  {t.custom && <button onClick={async () => { if (await confirm(`Delete “${t.name}”?`, "Notes that use it keep their page size and show a plain page. This can't be undone.", "Delete")) void removeCustomTemplate(t.id); }}>Delete</button>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
