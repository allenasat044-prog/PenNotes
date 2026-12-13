import { useEffect, useRef, useState } from "react";
import { PAGE_H } from "../templates/pages";
import { customTemplates, subscribeTemplates } from "../templates/catalog";
import { addCustomTemplate, removeCustomTemplate, renameCustomTemplate, thumbOf } from "../templates/custom";

const sizeLabel = (h: number) => (h === PAGE_H ? "A4" : h === 1028 ? "US Letter" : h < 794 ? "Landscape" : "Your size");

/** Settings > My templates: add a PDF or a picture as a page template, rename or delete the ones you added. (The built-in pages are in the template picker.) */
export default function TemplatesSection({ confirm, ask }: { confirm: (title: string, body: string, ok?: string) => Promise<boolean>; ask: (title: string, value?: string, ok?: string) => Promise<string | null> }) {
  const [, tick] = useState(0), [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => subscribeTemplates(() => tick((n) => n + 1)), []);
  const list = customTemplates();
  const add = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setMsg("");
    try { const t = await addCustomTemplate(f); setMsg(`Added “${t.name}”. Pick it under Template when you start or change a note.`); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  return (
    <section aria-labelledby="s-tpl">
      <h3 id="s-tpl">My templates</h3>
      <div className="set-row"><div className="lbl">Add a page template<small>A PDF (its first page) or a picture. The page gets the proportions of the file.</small></div>
        <button disabled={busy} onClick={() => file.current?.click()}>{busy ? "Adding…" : "+ Add template"}</button>
        <input ref={file} type="file" hidden accept="application/pdf,image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void add(f); }} /></div>
      {msg && <p className="notice" role="status">{msg}</p>}
      {list.length === 0 && <p className="hint">You have not added any templates yet.</p>}
      {list.map((t) => (
        <div className="set-row tpl-mine" key={t.id}>
          {thumbOf(t.id) ? <img src={thumbOf(t.id)} alt="" /> : <span className="tpl-swatch" style={{ background: t.paper }} />}
          <div className="lbl">{t.name}<small>{sizeLabel(t.h)}{t.dark ? " · dark paper" : ""}</small></div>
          <button onClick={async () => { const v = await ask("Rename template", t.name, "Rename"); if (v) void renameCustomTemplate(t.id, v); }}>Rename</button>
          <button onClick={async () => { if (await confirm(`Delete “${t.name}”?`, "Notes that use it keep their page size and show a plain page. This can't be undone.", "Delete")) void removeCustomTemplate(t.id); }}>Delete</button>
        </div>
      ))}
    </section>
  );
}
