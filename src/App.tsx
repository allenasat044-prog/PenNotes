import { useCallback, useEffect, useRef, useState } from "react";
import { NOTE_EXT, Vault } from "./vault/vault";
import { FsaAdapter } from "./vault/fsaAdapter";
import { ElectronAdapter } from "./vault/electronAdapter";
import { loadHandle, saveHandle } from "./vault/handleStore";
import { LibraryIndex, findOrphans, type NoteMeta } from "./vault/library";
import { NoteSession } from "./vault/noteStore";
import { PluginHost } from "./plugins/host";
import { createIframeTransport } from "./plugins/iframeTransport";
import PluginsView from "./ui/PluginsView";
import { search } from "./vault/search";
import type { TreeNode } from "./vault/types";
import NoteView from "./NoteView";
import { useDialogs } from "./ui/Dialogs";
import { DEFAULT_TEMPLATE, TEMPLATES } from "./templates/catalog";
import SettingsView from "./ui/SettingsView";
import { getPrefs } from "./prefs";
import { COLORS, Segs, Star, TagChips, dirOf, timeAgo } from "./ui/LibraryView";
import { flushAll, runEditor } from "./flushRegistry";

const webSupported = "showDirectoryPicker" in window;
const mb = (n: number) => `${(n / 1e6).toFixed(n < 1e7 ? 2 : 1)} MB`;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

type View = { k: "folder" } | { k: "all" } | { k: "fav" } | { k: "tag"; tag: string } | { k: "plugins" } | { k: "settings" };

function Tree({ nodes, current, colors, onFolder, onNote }: { nodes: TreeNode[]; current: string; colors: Record<string, { color?: string }>; onFolder: (p: string) => void; onNote: (n: TreeNode) => void }) {
  return (
    <ul className="tree">
      {nodes.map((n) => (
        <li key={n.path}>
          <button className={n.path === current ? "on" : ""} onClick={() => (n.kind === "folder" ? onFolder(n.path) : onNote(n))}>
            {n.kind === "folder" ? <i className="fdot" style={{ background: colors[n.path]?.color ?? "var(--line)" }} aria-hidden /> : <span aria-hidden>·</span>} {n.name}
          </button>
          {n.children && n.children.length > 0 && <Tree nodes={n.children} current={current} colors={colors} onFolder={onFolder} onNote={onNote} />}
        </li>
      ))}
    </ul>
  );
}
const find = (nodes: TreeNode[], path: string): TreeNode[] | undefined => {
  if (!path) return nodes;
  for (const n of nodes) {
    if (n.path === path) return n.children;
    const r = n.children && find(n.children, path);
    if (r) return r;
  }
};
const folderPaths = (nodes: TreeNode[], out: string[] = []) => {
  for (const n of nodes) if (n.kind === "folder") { out.push(n.path); folderPaths(n.children ?? [], out); }
  return out;
};
const notePaths = (nodes: TreeNode[], out: string[] = []) => {
  for (const n of nodes) { if (n.kind === "note") out.push(n.path); else notePaths(n.children ?? [], out); }
  return out;
};
const countNotes = (n: TreeNode): number => (n.children ?? []).reduce((a, c) => a + (c.kind === "note" ? 1 : countNotes(c)), 0);

export default function App() {
  const [vault, setVault] = useState<Vault | null>(null);
  const [vaultName, setVaultName] = useState("");
  const [saved, setSaved] = useState<FileSystemDirectoryHandle>();
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [dir, setDir] = useState("");
  const [open, setOpen] = useState<TreeNode | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lib, setLib] = useState<LibraryIndex | null>(null);
  const [, setVer] = useState(0);
  const [view, setView] = useState<View>({ k: "folder" });
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"recent" | "name">("recent");
  const [active, setActive] = useState(0);
  const dlg = useDialogs();
  const searchEl = useRef<HTMLInputElement>(null);
  const [plugins, setPlugins] = useState<PluginHost | null>(null);
  const pluginsRef = useRef<PluginHost | null>(null); pluginsRef.current = plugins;
  const libRef = useRef<LibraryIndex | null>(null); libRef.current = lib;
  const opRef = useRef(false); // a backup/restore is running: progress messages may still arrive just AFTER the final result, so ignore them once it is over
  const finish = (m: string) => { opRef.current = false; setNotice(m); };
  const openRef = useRef<TreeNode | null>(null); openRef.current = open;

  useEffect(() => lib?.subscribe(() => setVer((n) => n + 1)), [lib]);
  useEffect(() => plugins?.subscribe(() => setVer((n) => n + 1)), [plugins]);
  const refresh = useCallback(async () => { if (vault) setTree(await vault.tree()); }, [vault]);
  const run = async (fn: () => Promise<unknown>) => {
    try { setError(""); await fn(); await refresh(); } catch (e) { setError(msg(e)); }
  };
  const mount = async (v: Vault, name: string, key = name) => {
    await flushAll(); await libRef.current?.flush(); await pluginsRef.current?.flush(); pluginsRef.current?.dispose();
    const storeKey = `pennotes.plugin-approvals:${key}`;
    const ph = new PluginHost(v.fs, createIframeTransport, { approvals: { // approvals stay on this computer, outside the vault and its backups
      load: () => { try { return JSON.parse(localStorage.getItem(storeKey) || "{}"); } catch { return {}; } },
      save: (a) => { try { localStorage.setItem(storeKey, JSON.stringify(a)); } catch { /* ignore */ } },
    } });
    setPlugins(ph);
    ph.load().catch((e) => setError(msg(e))); // enabled plugins start in the background; the library never waits for them
    const l = new LibraryIndex(v.fs);
    await l.load();
    setLib(l); setVault(v); setVaultName(name); setDir(""); setOpen(null); setView({ k: "folder" }); setQuery("");
    const t = await v.tree();
    setTree(t);
    l.sync(notePaths(t)).catch((e) => setError(msg(e))); // incremental, in the background
  };

  // --- desktop (Electron) vs browser fallback ---
  const mountNative = async (info: { root: string; name: string }) => mount(new Vault(new ElectronAdapter(info.root)), info.name, info.root);
  const pickWeb = async () => {
    const h: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({ mode: "readwrite" });
    await saveHandle(h); setSaved(h); await mount(new Vault(new FsaAdapter(h)), h.name);
  };
  const reopenWeb = async () => {
    if (saved && (await (saved as any).requestPermission({ mode: "readwrite" })) === "granted") await mount(new Vault(new FsaAdapter(saved)), saved.name);
  };
  const changeVault = async () => {
    if (window.pen) { const info = await window.pen.vault.choose(); if (info) await mountNative(info); }
    else await pickWeb();
  };
  const openNote = (path: string) => {
    setDir(dirOf(path));
    setOpen({ name: path.slice(path.lastIndexOf("/") + 1, -NOTE_EXT.length), path, kind: "note" });
  };
  const newNote = async () => {
    if (!vault) return;
    let last: string | null = null;
    try { last = localStorage.getItem("pen.lastTemplate"); } catch { /* ignore */ }
    const pref = getPrefs((id) => TEMPLATES.some((x) => x.id === id)).defaultTemplate; // Settings: "ask", "" (blank) or a template id
    let t: string | null;
    if (pref === "ask") {
      t = await dlg.pickTemplate("New note: choose a page", last ?? DEFAULT_TEMPLATE, "Create note", true); // "" = unlimited blank canvas, null = cancelled
      if (t === null) return;
      try { localStorage.setItem("pen.lastTemplate", t); } catch { /* ignore */ }
    } else t = pref;
    run(async () => { const p = await vault.createNote(dir, "Untitled", t ? { t, n: 1 } : null); await lib?.refreshPath(p); openNote(p); });
  };
  /** Whole-vault operations must not race with a note that is still saving: close the open note and wait for its final save. */
  const quiet = async () => {
    if (openRef.current) { await flushAll(); setOpen(null); await new Promise((r) => setTimeout(r, 80)); }
    await NoteSession.settleAll();
    await libRef.current?.flush();
  };
  const backup = async () => {
    if (!window.pen) return setError("Backups are available in the desktop app.");
    try {
      setError(""); await quiet(); opRef.current = true; setNotice("Backing up…");
      const r = await window.pen.backup.create();
      finish(r ? `Backup saved to ${r.path} (${r.files} files, ${mb(r.size)}). Copy it to another computer and use “Restore from backup…”.` : "");
    } catch (e) { finish(""); setError(msg(e)); }
  };
  const restore = async () => {
    if (!window.pen) return setError("Restoring is available in the desktop app.");
    try {
      setError(""); await quiet(); opRef.current = true; setNotice("Choose a backup, then an empty folder…");
      const info = await window.pen.backup.restore();
      if (!info) return finish("");
      await mountNative(info);
      finish(`Restored. Now showing the vault in ${info.root}.`);
    } catch (e) { finish(""); setError(msg(e)); }
  };
  /** Delete files in attachments/ that no note uses any more (left behind by deleted images, PDFs, recordings and notes). */
  const cleanup = async () => {
    if (!vault || !lib) return;
    try {
      setError(""); await quiet(); setNotice("Checking which files are in use…");
      await lib.sync(notePaths(await vault.tree()));
      if (lib.unreadable.size) { setNotice(""); return setError(`${lib.unreadable.size} note${lib.unreadable.size > 1 ? "s" : ""} couldn't be read, so nothing was deleted to be safe: ${[...lib.unreadable].slice(0, 3).join(", ")}`); }
      const used = new Set<string>();
      for (const n of lib.notes.values()) for (const r of n.refs ?? []) used.add(r);
      const files = (await vault.fs.list("attachments").catch(() => [])).filter((e) => e.kind === "file").map((e) => e.name);
      const orphans = findOrphans(used, files);
      if (!orphans.length) return setNotice(`No unused files: all ${files.length} attachment${files.length === 1 ? "" : "s"} are in use.`);
      let total = 0;
      for (const f of orphans) total += (await vault.fs.stat("attachments/" + f))?.size ?? 0;
      if (!(await dlg.confirm(`Delete ${orphans.length} unused file${orphans.length > 1 ? "s" : ""}?`, `They take ${mb(total)} and no note uses them (leftovers of deleted images, PDFs and recordings). This can't be undone.`, "Delete files"))) return setNotice("");
      for (const f of orphans) await vault.fs.remove("attachments/" + f);
      setNotice(`Deleted ${orphans.length} unused file${orphans.length > 1 ? "s" : ""} and freed ${mb(total)}.`);
    } catch (e) { setNotice(""); setError(msg(e)); }
  };
  const focusSearch = () => { searchEl.current?.focus(); searchEl.current?.select(); };

  useEffect(() => {
    if (window.pen) window.pen.vault.get().then(mountNative).catch((e) => setError(msg(e)));
    else loadHandle().then(setSaved).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => window.pen?.backup.onProgress((p) => opRef.current && setNotice(`${p.phase === "backup" ? "Backing up" : "Restoring"}… ${p.done}${p.total ? ` of ${p.total}` : ""} files (${mb(p.bytes)})`)), []);
  // main process asks us to save before the window closes
  useEffect(() => window.pen?.onMenu(async (cmd) => { if (cmd === "flush") { await flushAll(); await libRef.current?.flush(); await pluginsRef.current?.flush(); window.pen!.flushed(); } }), []);
  useEffect(() => window.pen?.onMenu((cmd) => {
    if (cmd === "undo" || cmd === "redo" || cmd === "cut" || cmd === "copy" || cmd === "select-all") {
      const a = document.activeElement, field = a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement; // typing somewhere: the normal text behaviour
      if (cmd === "select-all") { if (field) a.select(); else runEditor("selectAll"); }
      else if (field) document.execCommand(cmd); else runEditor(cmd);
    }
    if (cmd === "new-note") newNote();
    if (cmd === "change-vault") changeVault().catch((e) => setError(msg(e)));
    if (cmd === "backup") backup();
    if (cmd === "restore") restore();
    if (cmd === "find") { if (openRef.current) flushAll().finally(() => { setOpen(null); setTimeout(focusSearch, 60); }); else focusSearch(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [vault, dir, lib]);
  useEffect(() => { // Ctrl/Cmd+K: jump to search from anywhere (leaves the open note, saving it first)
    const h = (e: KeyboardEvent) => {
      if (!((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) return;
      e.preventDefault();
      if (openRef.current) flushAll().finally(() => { setOpen(null); setTimeout(focusSearch, 60); }); else focusSearch();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  if (!vault) {
    return (
      <main className="welcome">
        {window.pen ? (
          <><h1>Opening your notes…</h1>{error && <p className="error">{error}</p>}</>
        ) : (
          <>
            <h1>Your notes stay on this device.</h1>
            <p>Choose a folder to hold your notes. Nothing is uploaded and no account is needed.</p>
            {!webSupported && <p className="error">This browser can't open local folders. Use Chrome or Edge, or the desktop app.</p>}
            <div className="row">
              <button className="primary" disabled={!webSupported} onClick={() => pickWeb().catch(() => {})}>Choose notes folder</button>
              {saved && <button disabled={!webSupported} onClick={() => reopenWeb().catch(() => {})}>Reopen “{saved.name}”</button>}
            </div>
          </>
        )}
      </main>
    );
  }

  const searching = query.trim().length > 0;
  const hits = lib && searching ? search(lib.notes.values(), query) : null;
  const sel = Math.min(active, Math.max(0, (hits?.length ?? 1) - 1));
  const byName = (a: NoteMeta, b: NoteMeta) => a.title.localeCompare(b.title);
  const byRecent = (a: NoteMeta, b: NoteMeta) => b.updatedAt - a.updatedAt;
  const flat: NoteMeta[] = lib && (view.k === "all" || view.k === "fav" || view.k === "tag")
    ? [...lib.notes.values()].filter((n) => view.k === "all" || (view.k === "fav" ? n.favorite : n.tags.some((t) => t.toLowerCase() === (view as { tag: string }).tag.toLowerCase()))).sort(sort === "name" ? byName : byRecent)
    : [];
  const hereRaw = find(tree, dir) ?? [];
  const here = [...hereRaw.filter((n) => n.kind === "folder"), ...hereRaw.filter((n) => n.kind === "note").sort((a, b) => {
    const A = lib?.notes.get(a.path), B = lib?.notes.get(b.path);
    return sort === "name" || !A || !B ? a.name.localeCompare(b.name) : byRecent(A, B);
  })];
  const crumbs = dir ? dir.split("/") : [];
  const tags = lib?.allTags() ?? [];
  const goDir = (p: string) => { setDir(p); setOpen(null); setView({ k: "folder" }); setQuery(""); };
  const goView = (v: View) => { setView(v); setOpen(null); setQuery(""); };

  const rename = async (n: { name: string; path: string; kind: "folder" | "note" }) => { const v = await dlg.ask(`Rename ${n.kind}`, n.name, "Rename"); if (v) run(async () => { const to = await vault.rename(n.path, v, n.kind); lib?.moved(n.path, to); }); };
  const move = async (n: { name: string; path: string }) => {
    const opts = [{ value: "", label: "Top level" }, ...folderPaths(tree).filter((p) => p !== n.path && !p.startsWith(n.path + "/")).map((p) => ({ value: p, label: p }))];
    const v = await dlg.choose(`Move “${n.name}” to`, opts);
    if (v !== null) run(async () => { const to = await vault.moveTo(n.path, v); lib?.moved(n.path, to); });
  };
  const del = async (n: { name: string; path: string }) => { if (await dlg.confirm(`Delete “${n.name}”?`, "This can't be undone.", "Delete")) run(async () => { await vault.remove(n.path); lib?.removed(n.path); }); };
  const newFolder = async () => { const v = await dlg.ask("New folder", "New folder", "Create"); if (v) run(() => vault.createFolder(dir, v)); };
  const editTags = async (path: string, current: string[]) => { const v = await dlg.ask("Tags (comma-separated)", current.join(", "), "Save"); if (v !== null) lib?.setTags(path, v.split(",")); };
  const pickColor = async (path: string) => { const v = await dlg.choose("Folder color", COLORS, "Set color"); if (v !== null) lib?.setFolderColor(path, v || null); };

  const noteCard = (n: { name: string; path: string }, meta?: NoteMeta) => (
    <li key={n.path} className="card note">
      <button className="face" onClick={() => openNote(n.path)}>
        <span className="kind">Note{meta && dirOf(n.path) && view.k !== "folder" ? ` · ${dirOf(n.path)}` : ""}</span>
        <span className="name">{n.name}</span>
        <span className="cmeta">{meta ? <TagChips tags={meta.tags} onTag={(t) => goView({ k: "tag", tag: t })} /> : null}{meta && <span className="ago">Edited {timeAgo(meta.updatedAt)}</span>}</span>
      </button>
      <span className="cstar">{meta && <Star on={meta.favorite} onClick={() => lib!.toggleFavorite(n.path)} />}</span>
      <div className="acts">
        <button onClick={() => rename({ ...n, kind: "note" })}>Rename</button>
        <button onClick={() => move(n)}>Move</button>
        <button onClick={() => editTags(n.path, meta?.tags ?? [])}>Tags</button>
        <button onClick={() => del(n)}>Delete</button>
      </div>
    </li>
  );

  return (
    <div className="app">
      <aside className="side">
        <h1>{vaultName}</h1>
        <button className={!open && view.k === "all" ? "on root" : "root"} onClick={() => goView({ k: "all" })}>All notes</button>
        <button className={!open && view.k === "fav" ? "on root" : "root"} onClick={() => goView({ k: "fav" })}>★ Favorites</button>
        <div className="tree-wrap">
          <h2 className="sec">Folders</h2>
          <button className={!open && view.k === "folder" && dir === "" ? "on root" : "root"} onClick={() => goDir("")}>Library</button>
          <Tree nodes={tree} current={view.k === "folder" ? dir : "\0"} colors={lib?.folders ?? {}} onFolder={goDir} onNote={(n) => openNote(n.path)} />
          {tags.length > 0 && (
            <>
              <h2 className="sec">Tags</h2>
              <div className="chips side-tags">
                {tags.map(([t, c]) => <button key={t} className={`chip${view.k === "tag" && view.tag.toLowerCase() === t.toLowerCase() && !open ? " on" : ""}`} onClick={() => goView({ k: "tag", tag: t })}>#{t} <small>{c}</small></button>)}
              </div>
            </>
          )}
        </div>
        <div className="foot">
          {window.pen && <button onClick={() => window.pen!.vault.reveal()}>Show folder in Files</button>}
          {window.pen && <button onClick={backup}>Back up vault to zip…</button>}
          {window.pen && <button onClick={restore}>Restore from backup…</button>}
          <button onClick={cleanup}>Clean up unused files…</button>
          <button className={!open && view.k === "plugins" ? "on" : ""} onClick={() => goView({ k: "plugins" })}>Plugins…</button>
          <button className={!open && view.k === "settings" ? "on" : ""} onClick={() => goView({ k: "settings" })}>Settings…</button>
          <button onClick={() => changeVault().catch((e) => setError(msg(e)))}>Change notes folder…</button>
        </div>
      </aside>
      <main className="main">
        {open ? (
          <NoteView key={open.path} vault={vault} path={open.path} title={open.name} onClose={() => setOpen(null)} onSaved={(p) => { lib?.refreshPath(p); }} choose={dlg.choose} confirm={dlg.confirm} pickTemplate={dlg.pickTemplate} plugins={plugins!} />
        ) : view.k === "settings" ? (
          <SettingsView confirm={dlg.confirm} />
        ) : view.k === "plugins" && plugins ? (
          <>
            {notice && <p className="notice" role="status">{notice}</p>}
            {error && <p className="error" role="alert">{error}</p>}
            <PluginsView host={plugins} confirm={dlg.confirm} onError={setError} onNotice={setNotice} />
          </>
        ) : (
          <>
            <header className="bar">
              <nav className="crumbs">
                {view.k === "folder" ? (
                  <>
                    <button onClick={() => goDir("")}>{vaultName}</button>
                    {crumbs.map((c, i) => <button key={i} onClick={() => goDir(crumbs.slice(0, i + 1).join("/"))}>/ {c}</button>)}
                  </>
                ) : <strong className="vtitle">{view.k === "all" ? "All notes" : view.k === "fav" ? "★ Favorites" : view.k === "tag" ? `#${view.tag}` : ""}</strong>}
              </nav>
              <div className="row">
                <input ref={searchEl} className="search" type="search" placeholder="Search notes, tags and text…  (Ctrl/Cmd+K)" aria-label="Search notes" value={query}
                  onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") { setQuery(""); (e.target as HTMLInputElement).blur(); }
                    else if (hits && e.key === "ArrowDown") { e.preventDefault(); setActive(Math.min(sel + 1, hits.length - 1)); }
                    else if (hits && e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(sel - 1, 0)); }
                    else if (hits && e.key === "Enter" && hits[sel]) openNote(hits[sel].note.path);
                  }} />
                <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as "recent" | "name")}><option value="recent">Recent</option><option value="name">Name</option></select>
                <button onClick={newFolder}>New folder</button>
                <button className="primary" onClick={newNote}>New note</button>
              </div>
            </header>
            {notice && <p className="notice" role="status">{notice}</p>}
            {lib?.syncing && <p className="notice">Indexing notes… {lib.syncing.done}/{lib.syncing.total}</p>}
            {error && <p className="error" role="alert">{error}</p>}
            {hits ? (
              <>
                <p className="notice" role="status">{hits.length ? `${hits.length} note${hits.length > 1 ? "s" : ""} found` : "No notes match."}</p>
                <ul className="results">
                  {hits.map((h, i) => (
                    <li key={h.note.path} className={`result${i === sel ? " on" : ""}`} onClick={() => openNote(h.note.path)} onMouseMove={() => i !== sel && setActive(i)}>
                      <Star on={h.note.favorite} onClick={() => lib!.toggleFavorite(h.note.path)} />
                      <div className="r-main">
                        <div className="r-title"><Segs segs={h.title} />{dirOf(h.note.path) && <span className="r-path"> · {dirOf(h.note.path)}</span>}</div>
                        {h.snippet.length > 0 && <div className="r-snip"><Segs segs={h.snippet} /></div>}
                        <div className="r-meta"><TagChips tags={h.note.tags} /><span className="ago">Edited {timeAgo(h.note.updatedAt)}</span></div>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : view.k === "folder" ? (
              <>
                {here.length === 0 && <p className="empty">This folder is empty. Create a note to start writing.</p>}
                <ul className="grid">
                  {here.map((n) => n.kind === "folder" ? (
                    <li key={n.path} className="card folder" style={lib?.folders[n.path]?.color ? { borderLeft: `4px solid ${lib.folders[n.path].color}` } : undefined}>
                      <button className="face" onClick={() => goDir(n.path)}>
                        <span className="kind">Folder · {countNotes(n)} note{countNotes(n) === 1 ? "" : "s"}</span>
                        <span className="name">{n.name}</span>
                      </button>
                      <div className="acts">
                        <button onClick={() => rename({ ...n, kind: "folder" })}>Rename</button>
                        <button onClick={() => move(n)}>Move</button>
                        <button onClick={() => pickColor(n.path)}>Color</button>
                        <button onClick={() => del(n)}>Delete</button>
                      </div>
                    </li>
                  ) : noteCard(n, lib?.notes.get(n.path)))}
                </ul>
              </>
            ) : (
              <>
                {flat.length === 0 && <p className="empty">{view.k === "fav" ? "No favorites yet. Tap ☆ on a note." : view.k === "tag" ? "No notes have this tag." : lib?.syncing ? "" : "No notes yet."}</p>}
                <ul className="grid">{flat.map((m) => noteCard({ name: m.title, path: m.path }, m))}</ul>
              </>
            )}
          </>
        )}
      </main>
      {dlg.node}
    </div>
  );
}
