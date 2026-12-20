import { useEffect, useMemo, useRef, useState } from "react";
import type { PageAction } from "../ink/pageOps";
import type { PageSetup } from "../vault/types";
import Icon from "./icons";
import { usePopupMenu, type MenuItem } from "./PopupMenu";

export interface PageInfo { sig: string; text: string }
export interface PagesProps {
  su: PageSetup | null;
  current: number;                      // the page in the middle of the view
  pages: PageInfo[];
  clipPages: number;                    // pages on the page clipboard (0 = nothing to paste)
  renderThumb: (i: number) => Promise<Uint8Array | null>;
  onGo: (i: number) => void;
  onAction: (a: PageAction, pages: number[]) => void;
  onBookmark: (i: number) => void;
  onPickTemplate: () => void;
  onClose: () => void;
}

/** The page sidebar: a preview of every page, with a menu of page operations (add, cut, copy, paste, duplicate, move, clear, delete), bookmarks, search and a Select mode. */
export default function PagesPanel(p: PagesProps) {
  const menu = usePopupMenu();
  const [q, setQ] = useState(""), [mark, setMark] = useState(false), [big, setBig] = useState(true), [sel, setSel] = useState<Set<number> | null>(null);
  const urls = useRef(new Map<string, string>()), [, tick] = useState(0);
  const n = p.su?.n ?? 0, bm = useMemo(() => new Set(p.su?.bm ?? []), [p.su]);

  // previews are drawn one after another (the current page first), and again when a page changes
  const sigs = p.pages.map((x) => x.sig).join("|");
  useEffect(() => {
    let dead = false;
    (async () => {
      const order = [...Array(p.pages.length).keys()].sort((a, b) => Math.abs(a - p.current) - Math.abs(b - p.current));
      for (const i of order) {
        const key = `${i}:${p.pages[i]?.sig}`;
        if (urls.current.has(key)) continue;
        const bytes = await p.renderThumb(i).catch(() => null);
        if (dead) return;
        if (!bytes) continue;
        for (const k of [...urls.current.keys()]) if (k.startsWith(`${i}:`)) { URL.revokeObjectURL(urls.current.get(k)!); urls.current.delete(k); }
        urls.current.set(key, URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: "image/png" })));
        tick((t) => t + 1);
        await new Promise((r) => setTimeout(r, 0));
      }
    })();
    return () => { dead = true; };
  }, [sigs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { for (const u of urls.current.values()) URL.revokeObjectURL(u); urls.current.clear(); }, []);
  useEffect(() => { if (sel) setSel(new Set([...sel].filter((i) => i < n))); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps

  const needle = q.trim().toLowerCase();
  const shown = [...Array(n).keys()].filter((i) => (!mark || bm.has(i)) && (!needle || (p.pages[i]?.text ?? "").includes(needle)));

  const pageMenu = async (i: number, at?: { x: number; y: number }) => {
    const targets = sel && sel.has(i) && sel.size > 1 ? [...sel].sort((a, b) => a - b) : [i], many = targets.length > 1, w = many ? `${targets.length} pages` : "page";
    const items: MenuItem[] = [
      { id: "add", label: "Add page", icon: "pageAdd" },
      { id: "cut", label: `Cut ${w}`, icon: "scissors" },
      { id: "copy", label: `Copy ${w}`, icon: "copy" },
      { id: "paste", label: p.clipPages ? `Paste ${p.clipPages === 1 ? "page" : `${p.clipPages} pages`}` : "Paste", icon: "paste", disabled: !p.clipPages },
      { id: "duplicate", label: `Duplicate ${w}`, icon: "copy" },
      { id: "up", label: "Move up", icon: "chevUp", disabled: targets[0] === 0, sepBefore: true },
      { id: "down", label: "Move down", icon: "chevDown", disabled: targets[targets.length - 1] === n - 1 },
      { id: "clear", label: `Clear ${w}`, icon: "eraser", sepBefore: true },
      { id: "delete", label: `Delete ${w}`, icon: "trash", danger: true },
    ];
    const v = await menu.show(items, at);
    if (v) p.onAction(v as PageAction, targets);
  };
  const filterMenu = async () => {
    const v = await menu.show([{ id: "all", label: "All Pages", icon: "pages", checked: !mark }, { id: "mark", label: "Bookmarked Pages", icon: "bookmark", checked: mark }]);
    if (v) setMark(v === "mark");
  };
  const toggle = (i: number) => setSel((s) => { const x = new Set(s ?? []); if (x.has(i)) x.delete(i); else x.add(i); return x; });
  const picked = sel ? [...sel].sort((a, b) => a - b) : [];
  const batch = (a: PageAction) => { if (picked.length) { p.onAction(a, picked); if (a === "delete" || a === "cut") setSel(new Set()); } };

  return (
    <aside className="pgpanel" aria-label="Pages">
      <header><Icon name="pages" size={18} /><strong>Pages</strong><span className="sp-grow" /><button className="ico" aria-label="Close pages" onClick={p.onClose}><Icon name="close" size={18} /></button></header>
      {!p.su ? (
        <div className="pg-empty"><p>This note is one big free canvas, so it has no pages yet.</p><button className="sp-go" onClick={p.onPickTemplate}>Choose a page template</button></div>
      ) : (<>
        <div className="pg-tools">
          <label className="pg-search"><Icon name="search" size={16} /><input type="search" placeholder="Search typed text" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search pages" /></label>
          <button className="pg-filter" onClick={() => void filterMenu()} aria-haspopup="menu">{mark ? "Bookmarked Pages" : "All Pages"}<Icon name="chevDown" size={16} /></button>
        </div>
        <div className={`pg-list${big ? "" : " small"}`} role="list">
          {shown.length === 0 && <p className="sp-mute pg-none">{mark && !needle ? "No bookmarked pages yet. Press the bookmark on a page." : "No page matches."}</p>}
          {shown.map((i) => {
            const url = urls.current.get(`${i}:${p.pages[i]?.sig}`) ?? [...urls.current.entries()].find(([k]) => k.startsWith(`${i}:`))?.[1];
            const on = sel?.has(i), cur = i === p.current;
            return (
              <div key={i} role="listitem" className={`pg${cur ? " cur" : ""}${on ? " picked" : ""}`} onContextMenu={(e) => { e.preventDefault(); void pageMenu(i, { x: e.clientX, y: e.clientY }); }}>
                <button className="pg-thumb" aria-label={`Page ${i + 1} of ${n}${bm.has(i) ? ", bookmarked" : ""}${on ? ", selected" : ""}`} aria-current={cur ? "page" : undefined} onClick={() => (sel ? toggle(i) : p.onGo(i))}>
                  {url ? <img src={url} alt="" draggable={false} /> : <span className="pg-wait" aria-hidden />}
                  {sel && <span className={`pg-check${on ? " on" : ""}`} aria-hidden>{on && <Icon name="check" size={16} />}</span>}
                </button>
                <button className={`pg-bm${bm.has(i) ? " on" : ""}`} aria-label={bm.has(i) ? `Remove bookmark from page ${i + 1}` : `Bookmark page ${i + 1}`} aria-pressed={bm.has(i)} onClick={() => p.onBookmark(i)}><Icon name={bm.has(i) ? "bookmarkFill" : "bookmark"} size={22} /></button>
                {!sel && <button className="pg-more" aria-label={`Page ${i + 1} options`} aria-haspopup="menu" onClick={() => void pageMenu(i)}><Icon name="more" size={18} /></button>}
                <div className="pg-num">{i + 1}</div>
              </div>);
          })}
        </div>
        <footer>
          {sel ? (<>
            <div className="pg-batch"><span>{picked.length ? `${picked.length} selected` : "Choose pages"}</span><span className="sp-grow" />
              <button disabled={!picked.length} aria-label="Duplicate selected pages" title="Duplicate" onClick={() => batch("duplicate")}><Icon name="copy" size={18} /></button>
              <button disabled={!picked.length} aria-label="Copy selected pages" title="Copy" onClick={() => batch("copy")}><Icon name="paste" size={18} /></button>
              <button disabled={!picked.length} aria-label="Cut selected pages" title="Cut" onClick={() => batch("cut")}><Icon name="scissors" size={18} /></button>
              <button disabled={!picked.length} aria-label="Delete selected pages" title="Delete" onClick={() => batch("delete")}><Icon name="trash" size={18} /></button></div>
            <button className="pg-select on" onClick={() => setSel(null)}>Done</button>
          </>) : (<>
            <button className="pg-select" onClick={() => setSel(new Set())}>Select</button>
            <button className="pg-size" aria-label={big ? "Smaller previews" : "Larger previews"} aria-pressed={!big} onClick={() => setBig(!big)}><Icon name="expand" size={18} /></button>
          </>)}
        </footer>
      </>)}
      {menu.node}
    </aside>
  );
}
