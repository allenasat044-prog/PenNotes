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
import { usePopupMenu, type MenuItem } from "./ui/PopupMenu";
import { DEFAULT_TEMPLATE, allTemplates, templateOf } from "./templates/catalog";
import { PAGE_H } from "./templates/pages";
import { setLibraryVault } from "./library";
import SettingsView from "./ui/SettingsView";
import FolderGallery from "./ui/FolderGallery";
import NoteThumb from "./ui/NoteThumb";
import { copyThumb, moveThumb, thumbPath } from "./vault/thumbs";
import { aiPath, copyAi, moveAi } from "./ai/store";
import Icon from "./ui/icons";
import { getPrefs } from "./prefs";
import { UPDATE_KEY, isNewer, shouldAutoCheck, type UpdateInfo } from "./update";
import { COLORS, Segs, Star, TagChips, dirOf, timeAgo } from "./ui/LibraryView";
import { flushAll, runEditor } from "./flushRegistry";

const webSupported = "showDirectoryPicker" in window;
const mb = (n: number) => `${(n / 1e6).toFixed(n < 1e7 ? 2 : 1)} MB`;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

type View = { k: "folder" } | { k: "all" } | { k: "fav" } | { k: "tag"; tag: string } | { k: "plugins" } | { k: "settings" } | { k: "gallery" } | { k: "recent" };

function Tree({ nodes, current, colors, onFolder, onNote, onDelete }: { nodes: TreeNode[]; current: string; colors: Record<string, { color?: string }>; onFolder: (p: string) => void; onNote: (n: TreeNode) => void; onDelete?: (n: TreeNode) => void }) {
  return (
    <ul className="tree">
      {nodes.map((n) => (
        <li key={n.path}>
          <button className={n.path === current ? "on" : ""} onClick={() => (n.kind === "folder" ? onFolder(n.path) : onNote(n))}>
            {n.kind === "folder" ? <i className="fdot" style={{ background: colors[n.path]?.color ?? "var(--line)" }} aria-hidden /> : <span aria-hidden>·</span>} {n.name}
          </button>
          {onDelete && <button className="ico danger tree-del" aria-label={`Delete folder ${n.name}`} title={`Delete folder “${n.name}”`} onClick={() => onDelete(n)}><Icon name="trash" size={15} /></button>}
          {n.children && n.children.length > 0 && <Tree nodes={n.children} current={current} colors={colors} onFolder={onFolder} onNote={onNote} onDelete={onDelete} />}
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
/** The sidebar lists folders only; notes are in the note list next to it. */
const foldersOnly = (nodes: TreeNode[]): TreeNode[] => nodes.filter((n) => n.kind === "folder").map((n) => ({ ...n, children: foldersOnly(n.children ?? []) }));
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
  const [view, setView] = useState<View>({ k: "all" });
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null); // a newer release exists (desktop app)
  const [checkTick, setCheckTick] = useState(0);
  const [thumbV, setThumbV] = useState<Record<string, number>>({}); // bumped when a note's preview picture was renewed
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"recent" | "name">("recent");
  const [active, setActive] = useState(0);
  const dlg = useDialogs(), menu = usePopupMenu();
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
    setLibraryVault(v.fs); // templates and fonts the user added live in this vault
    setLib(l); setVault(v); setVaultName(name); setDir(""); setOpen(null); setView({ k: "all" }); setQuery("");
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
    if (!["all", "recent", "fav", "tag", "folder"].includes(view.k)) setView({ k: "all" }); // the note list stays next to the note
    setDir(dirOf(path));
    setOpen({ name: path.slice(path.lastIndexOf("/") + 1, -NOTE_EXT.length), path, kind: "note" });
  };
  const newNote = async () => {
    if (!vault) return;
    let last: string | null = null;
    try { last = localStorage.getItem("pen.lastTemplate"); } catch { /* ignore */ }
    const pref = getPrefs((id) => allTemplates().some((x) => x.id === id)).defaultTemplate; // Settings: "ask", "" (blank) or a template id
    let t: string | null;
    if (pref === "ask") {
      t = await dlg.pickTemplate("New note: choose a page", last ?? DEFAULT_TEMPLATE, "Create note", true); // "" = unlimited blank canvas, null = cancelled
      if (t === null) return;
      try { localStorage.setItem("pen.lastTemplate", t); } catch { /* ignore */ }
    } else t = pref;
    run(async () => { const p = await vault.createNote(dir, "Untitled", t ? { t, n: 1, ...(templateOf(t).h !== PAGE_H ? { h: templateOf(t).h } : {}) } : null); await lib?.refreshPath(p); openNote(p); });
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
  useEffect(() => window.pen?.onMenu((cmd) => { if (cmd === "check-updates") { setView({ k: "settings" }); setCheckTick((n) => n + 1); } }), []);
  useEffect(() => { // once a day, when PenNotes starts: is there a newer release?
    if (!window.pen) return;
    let cached: { t: number; info?: UpdateInfo } | null = null;
    try { cached = JSON.parse(localStorage.getItem(UPDATE_KEY) || "null"); } catch { /* ignore */ }
    window.pen.update.version().then((cur) => {
      if (cached?.info && isNewer(cached.info.latest, cur)) setUpdateInfo({ ...cached.info, current: cur, newer: true }); // still newer than what runs now
      if (!shouldAutoCheck(Date.now(), cached?.t ?? null, getPrefs().autoUpdateCheck)) return;
      window.pen!.update.check().then((i) => {
        try { localStorage.setItem(UPDATE_KEY, JSON.stringify({ t: Date.now(), info: i })); } catch { /* ignore */ }
        setUpdateInfo(i.newer ? i : null);
      }).catch(() => { /* offline: try again next start */ });
    }).catch(() => {});
  }, []);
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
    if (cmd === "find") focusSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [vault, dir, lib]);
  useEffect(() => { // Ctrl/Cmd+K: jump to search from anywhere (leaves the open note, saving it first)
    const h = (e: KeyboardEvent) => {
      if (!((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) return;
      e.preventDefault();
      focusSearch();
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
  const weekAgo = Date.now() - 7 * 864e5;
  const flat: NoteMeta[] = lib && (view.k === "all" || view.k === "recent" || view.k === "fav" || view.k === "tag")
    ? [...lib.notes.values()].filter((n) => view.k === "all" || (view.k === "recent" ? n.updatedAt >= weekAgo : view.k === "fav" ? n.favorite : n.tags.some((t) => t.toLowerCase() === (view as { tag: string }).tag.toLowerCase()))).sort(sort === "name" ? byName : byRecent)
    : [];
  const isLib = ["all", "recent", "fav", "tag", "folder"].includes(view.k);
  const fmtDate = (t: number) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const listTitle = view.k === "folder" ? (dir ? dir.slice(dir.lastIndexOf("/") + 1) : "Library") : view.k === "all" ? "All Notes" : view.k === "recent" ? "Recents" : view.k === "fav" ? "Favorites" : view.k === "tag" ? `#${view.tag}` : "";
  const hereRaw = find(tree, dir) ?? [];
  const here = [...hereRaw.filter((n) => n.kind === "folder"), ...hereRaw.filter((n) => n.kind === "note").sort((a, b) => {
    const A = lib?.notes.get(a.path), B = lib?.notes.get(b.path);
    return sort === "name" || !A || !B ? a.name.localeCompare(b.name) : byRecent(A, B);
  })];
  const crumbs = dir ? dir.split("/") : [];
  const tags = lib?.allTags() ?? [];
  const goDir = (p: string) => { setDir(p); setOpen(null); setView({ k: "folder" }); setQuery(""); };
  const goView = (v: View) => { setView(v); setOpen(null); setQuery(""); };

  /** Close the open note first if the thing being renamed / moved is that note (or holds it): it must not keep saving to the old place. */
  const closeIfOpen = async (path: string) => { if (open && (open.path === path || open.path.startsWith(path + "/"))) { await flushAll(); setOpen(null); await new Promise((r) => setTimeout(r, 80)); } };
  const notesUnder = (p: string, isNote: boolean) => (isNote ? [p] : [...(lib?.notes.keys() ?? [])].filter((q) => q.startsWith(p + "/")));
  const rename = async (n: { name: string; path: string; kind: "folder" | "note" }) => {
    const v = await dlg.ask(`Rename ${n.kind}`, n.name, "Rename");
    if (!v) return;
    await closeIfOpen(n.path);
    run(async () => {
      const under = notesUnder(n.path, n.kind === "note");
      const to = await vault.rename(n.path, v, n.kind);
      for (const q of under) { await moveThumb(vault.fs, q, to + q.slice(n.path.length)); await moveAi(vault.fs, q, to + q.slice(n.path.length)); } // previews and Smart Notes data follow their notes
      lib?.moved(n.path, to);
    });
  };
  const move = async (n: { name: string; path: string }) => {
    const opts = [{ value: "", label: "Top level" }, ...folderPaths(tree).filter((p) => p !== n.path && !p.startsWith(n.path + "/")).map((p) => ({ value: p, label: p }))];
    const v = await dlg.choose(`Move “${n.name}” to`, opts);
    if (v === null) return;
    await closeIfOpen(n.path);
    run(async () => {
      const under = notesUnder(n.path, n.path.endsWith(".note.json"));
      const to = await vault.moveTo(n.path, v);
      for (const q of under) { await moveThumb(vault.fs, q, to + q.slice(n.path.length)); await moveAi(vault.fs, q, to + q.slice(n.path.length)); }
      lib?.moved(n.path, to); setNotice(`Moved “${n.name}” to ${v || "the top level"}.`);
    });
  };
  /** Copy a note or a folder (with everything in it) into another folder, or next to itself (a duplicate). */
  const copy = async (n: { name: string; path: string }, kind: "note" | "folder") => {
    const opts = [{ value: "__here__", label: "Same folder (a duplicate)" }, { value: "", label: "Top level" }, ...folderPaths(tree).filter((p) => kind === "note" || (p !== n.path && !p.startsWith(n.path + "/"))).map((p) => ({ value: p, label: p }))];
    const v = await dlg.choose(`Copy “${n.name}” to`, opts, "Copy");
    if (v === null) return;
    await flushAll(); // writing that is not saved yet belongs in the copy
    run(async () => {
      const r = await vault.copyTo(n.path, v === "__here__" ? dirOf(n.path) : v);
      for (const [from, to] of r.pairs) {
        await copyThumb(vault.fs, from, to); // before the row appears, so it shows the preview at once
        await copyAi(vault.fs, from, to);
        await lib?.refreshPath(to);
        const tags = lib?.notes.get(from)?.tags; if (tags?.length) lib?.setTags(to, tags);
      }
      setNotice(`Copied “${n.name}” (${r.pairs.length} note${r.pairs.length === 1 ? "" : "s"}) to ${r.path.includes("/") ? dirOf(r.path) : "the top level"}.`);
    });
  };
  const del = async (n: { name: string; path: string }, kind: "note" | "folder" = "note") => {
    const inside = kind === "folder" ? [...(lib?.notes.keys() ?? [])].filter((p) => p.startsWith(n.path + "/")) : [];
    const body = kind === "folder" ? (inside.length ? `The folder and the ${inside.length} note${inside.length > 1 ? "s" : ""} in it will be deleted. This can't be undone.` : "The folder will be deleted. This can't be undone.") : "This can't be undone.";
    if (!(await dlg.confirm(kind === "folder" ? `Delete folder “${n.name}”?` : `Delete “${n.name}”?`, body, "Delete"))) return;
    if (open && (open.path === n.path || open.path.startsWith(n.path + "/"))) { await flushAll(); setOpen(null); await new Promise((r) => setTimeout(r, 80)); } // close it first so it is not saved again
    run(async () => {
      await vault.remove(n.path); lib?.removed(n.path);
      for (const p of kind === "folder" ? inside : [n.path]) { await vault.fs.remove(thumbPath(p)).catch(() => {}); await vault.fs.remove(aiPath(p)).catch(() => {}); } // its preview picture and Smart Notes data too
    });
  };
  const newFolder = async () => { const v = await dlg.ask("New folder", "New folder", "Create"); if (v) run(() => vault.createFolder(dir, v)); };
  const editTags = async (path: string, current: string[]) => { const v = await dlg.ask("Tags (comma-separated)", current.join(", "), "Save"); if (v !== null) lib?.setTags(path, v.split(",")); };
  const pickColor = async (path: string) => { const v = await dlg.choose("Folder color", COLORS, "Set color"); if (v !== null) lib?.setFolderColor(path, v || null); };

  const noteMenu = async (n: { name: string; path: string }, meta?: NoteMeta, at?: { x: number; y: number }) => {
    const items: MenuItem[] = [
      { id: "rename", label: "Rename", icon: "rename" },
      ...(meta ? [{ id: "fav", label: meta.favorite ? "Remove favorite" : "Favorite", icon: meta.favorite ? "starFill" : "star" } as MenuItem] : []),
      { id: "copy", label: "Duplicate or copy to…", icon: "copy" },
      { id: "move", label: "Move to…", icon: "move" },
      { id: "tags", label: "Tags…", icon: "tag" },
      { id: "del", label: "Delete", icon: "trash", danger: true, sepBefore: true },
    ];
    const v = await menu.show(items, at);
    if (v === "rename") rename({ ...n, kind: "note" }); else if (v === "fav") lib?.toggleFavorite(n.path); else if (v === "move") move(n); else if (v === "copy") copy(n, "note"); else if (v === "tags") editTags(n.path, meta?.tags ?? []); else if (v === "del") del(n, "note");
  };
  const folderMenu = async (n: { name: string; path: string }) => {
    const v = await menu.show([
      { id: "rename", label: "Rename", icon: "rename" },
      { id: "move", label: "Move to…", icon: "move" },
      { id: "copy", label: "Copy to…", icon: "copy" },
      { id: "color", label: "Color…", icon: "palette" },
      { id: "del", label: "Delete", icon: "trash", danger: true, sepBefore: true },
    ]);
    if (v === "rename") rename({ ...n, kind: "folder" }); else if (v === "move") move(n); else if (v === "copy") copy(n, "folder"); else if (v === "color") pickColor(n.path); else if (v === "del") del(n, "folder");
  };
  const libMenu = async () => {
    const v = await menu.show([
      { id: "folder", label: "New folder", icon: "folderPlus" },
      { id: "recent", label: "Sort by most recent", icon: "sort", checked: sort === "recent", sepBefore: true },
      { id: "name", label: "Sort by name", icon: "sort", checked: sort === "name" },
    ]);
    if (v === "folder") newFolder(); else if (v === "recent" || v === "name") setSort(v);
  };
  const noteRow = (n: { name: string; path: string }, meta?: NoteMeta) => (
    <li key={n.path} className={`nrow${open?.path === n.path ? " on" : ""}`} onContextMenu={(e) => { e.preventDefault(); void noteMenu(n, meta, { x: e.clientX, y: e.clientY }); }}>
      <button className="nrow-main" onClick={() => openNote(n.path)}>
        <NoteThumb fs={vault.fs} path={n.path} v={thumbV[n.path] ?? 0} />
        <span className="nrow-text">
          <span className="nrow-title">{n.name}</span>
          <span className="nrow-date">{meta ? fmtDate(meta.updatedAt) : ""}{meta && dirOf(n.path) && view.k !== "folder" ? ` · ${dirOf(n.path)}` : ""}</span>
          {meta && meta.tags.length > 0 && <TagChips tags={meta.tags} onTag={(t) => goView({ k: "tag", tag: t })} />}
        </span>
      </button>
      <span className="nrow-acts">
        {meta && <Star on={meta.favorite} onClick={() => lib!.toggleFavorite(n.path)} />}
        <button className="ico" aria-label={`Copy ${n.name}`} title="Copy to a folder, or duplicate" onClick={() => copy(n, "note")}><Icon name="copy" size={18} /></button>
        <button className="ico" aria-label={`Move ${n.name}`} title="Move to a folder" onClick={() => move(n)}><Icon name="move" size={18} /></button>
        <button className="ico" aria-label={`Options for ${n.name}`} title="Rename, tags, more" onClick={() => noteMenu(n, meta)}><Icon name="more" size={18} /></button>
        <button className="ico danger" aria-label={`Delete ${n.name}`} title="Delete this note" onClick={() => del(n, "note")}><Icon name="trash" size={18} /></button>
      </span>
    </li>
  );

  return (
    <div className={`app nb${isLib ? "" : " nb-two"}`}>
      <aside className="side nb-side">
        <div className="nb-side-top">
          <button className={`ico${view.k === "settings" ? " on" : ""}`} aria-label="Settings" title="Settings…" onClick={() => goView({ k: "settings" })}><Icon name="gear" /></button>
          <span className="nb-vault" title={vaultName}>{vaultName}</span>
        </div>
        <div className="nb-search">
          <input ref={searchEl} type="search" placeholder="Search" aria-label="Search notes (Ctrl/Cmd+K)" title="Search notes, tags and text (Ctrl/Cmd+K)" value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); if (!isLib) setView({ k: "all" }); }}
            onKeyDown={(e) => {
              if (e.key === "Escape") { setQuery(""); (e.target as HTMLInputElement).blur(); }
              else if (hits && e.key === "ArrowDown") { e.preventDefault(); setActive(Math.min(sel + 1, hits.length - 1)); }
              else if (hits && e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(sel - 1, 0)); }
              else if (hits && e.key === "Enter" && hits[sel]) openNote(hits[sel].note.path);
            }} />
        </div>
        <nav className="nb-nav">
          <button className={isLib ? "on" : ""} onClick={() => goView({ k: "all" })}><Icon name="notes" size={18} /><span>Notes</span><small>{lib?.notes.size ?? 0}</small></button>
          <button className={view.k === "gallery" ? "on" : ""} onClick={() => goView({ k: "gallery" })}><Icon name="gallery" size={18} /><span>Gallery</span></button>
        </nav>
        <div className="tree-wrap">
          <div className="nb-sec"><h2 className="sec">Folders</h2><button className="ico" aria-label="New folder" title="New folder" onClick={newFolder}><Icon name="folderPlus" size={18} /></button></div>
          <button className={view.k === "folder" && dir === "" ? "on root" : "root"} onClick={() => goDir("")}>Library</button>
          <Tree nodes={foldersOnly(tree)} current={view.k === "folder" ? dir : "\0"} colors={lib?.folders ?? {}} onFolder={goDir} onNote={(n) => openNote(n.path)} onDelete={(n) => del(n, "folder")} />
          {tags.length > 0 && (
            <>
              <h2 className="sec">Tags</h2>
              <div className="chips side-tags">
                {tags.map(([t, c]) => <button key={t} className={`chip${view.k === "tag" && view.tag.toLowerCase() === t.toLowerCase() ? " on" : ""}`} onClick={() => goView({ k: "tag", tag: t })}>#{t} <small>{c}</small></button>)}
              </div>
            </>
          )}
        </div>
        <div className="foot">
          {updateInfo?.newer && <button className="update-banner" onClick={() => goView({ k: "settings" })} title="A newer version of PenNotes is available">⬆ Update available · v{updateInfo.latest}</button>}
          <div className="foot-icons" role="toolbar" aria-label="Vault tools">
            {window.pen && <button className="ico" onClick={() => window.pen!.vault.reveal()} aria-label="Show folder in Files" title="Show folder in Files"><Icon name="folderOpen" size={22} /></button>}
            {window.pen && <button className="ico" onClick={backup} aria-label="Back up vault to zip" title="Back up vault to zip…"><Icon name="download" size={22} /></button>}
            {window.pen && <button className="ico" onClick={restore} aria-label="Restore from backup" title="Restore from backup…"><Icon name="upload" size={22} /></button>}
            <button className="ico" onClick={cleanup} aria-label="Clean up unused files" title="Clean up unused files…"><Icon name="broom" size={22} /></button>
            <button className={`ico${view.k === "plugins" ? " on" : ""}`} aria-pressed={view.k === "plugins"} onClick={() => goView({ k: "plugins" })} aria-label="Plugins" title="Plugins…"><Icon name="plug" size={22} /></button>
            <button className="ico" onClick={() => changeVault().catch((e) => setError(msg(e)))} aria-label="Change notes folder" title="Change notes folder…"><Icon name="move" size={22} /></button>
          </div>
        </div>
      </aside>

      {isLib && (
        <section className="nb-list" aria-label="Notes">
          <div className="nb-list-top">
            <button className="ico" aria-label="More" title="New folder, sort order" onClick={libMenu}><Icon name="more" /></button>
            <button className="primary nb-new" onClick={newNote}>+ New</button>
          </div>
          <div className="nb-title-row">
            {view.k === "folder" && dir !== "" && <button className="ico" aria-label="Up one folder" title="Up one folder" onClick={() => goDir(dirOf(dir))}><Icon name="chevUp" size={18} /></button>}
            <h2 className="nb-list-title">{listTitle}</h2>
          </div>
          <div className="nb-tabs" role="tablist" aria-label="Which notes">
            <button role="tab" aria-selected={view.k === "all" || view.k === "folder" || view.k === "tag"} onClick={() => goView({ k: "all" })}>All Notes</button>
            <button role="tab" aria-selected={view.k === "recent"} onClick={() => goView({ k: "recent" })}>Recents</button>
            <button role="tab" aria-selected={view.k === "fav"} onClick={() => goView({ k: "fav" })}>Favorites</button>
          </div>
          {notice && <p className="notice" role="status">{notice}</p>}
          {lib?.syncing && <p className="notice">Indexing notes… {lib.syncing.done}/{lib.syncing.total}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="nb-scroll">
            {hits ? (
              <>
                <p className="notice" role="status">{hits.length ? `${hits.length} note${hits.length > 1 ? "s" : ""} found` : "No notes match."}</p>
                <ul className="results">
                  {hits.map((h, i) => (
                    <li key={h.note.path} className={`result${i === sel ? " on" : ""}`} onClick={() => openNote(h.note.path)} onMouseMove={() => i !== sel && setActive(i)}>
                      <Star on={h.note.favorite} onClick={() => lib!.toggleFavorite(h.note.path)} />
                      <button className="ico danger r-del" aria-label={`Delete ${h.note.title}`} title="Delete this note" onClick={(e) => { e.stopPropagation(); del({ name: h.note.title, path: h.note.path }, "note"); }}><Icon name="trash" size={16} /></button>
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
                {here.length === 0 && <p className="empty">This folder is empty. Press + New to start writing.</p>}
                <ul className="nlist">
                  {here.map((n) => n.kind === "folder" ? (
                    <li key={n.path} className="nrow folder">
                      <button className="nrow-main" onClick={() => goDir(n.path)}>
                        <span className="nthumb blank" style={lib?.folders[n.path]?.color ? { color: lib.folders[n.path].color } : undefined} aria-hidden><Icon name="folderPlus" size={22} /></span>
                        <span className="nrow-text"><span className="nrow-title">{n.name}</span><span className="nrow-date">{countNotes(n)} note{countNotes(n) === 1 ? "" : "s"}</span></span>
                      </button>
                      <span className="nrow-acts">
                        <button className="ico" aria-label={`Copy folder ${n.name}`} title="Copy this folder and its notes" onClick={() => copy(n, "folder")}><Icon name="copy" size={18} /></button>
                        <button className="ico" aria-label={`Move folder ${n.name}`} title="Move this folder" onClick={() => move(n)}><Icon name="move" size={18} /></button>
                        <button className="ico" aria-label={`Options for ${n.name}`} title="Rename, color" onClick={() => folderMenu(n)}><Icon name="more" size={18} /></button>
                        <button className="ico danger" aria-label={`Delete folder ${n.name}`} title="Delete this folder and the notes in it" onClick={() => del(n, "folder")}><Icon name="trash" size={18} /></button>
                      </span>
                    </li>
                  ) : noteRow(n, lib?.notes.get(n.path)))}
                </ul>
              </>
            ) : (
              <>
                {flat.length === 0 && <p className="empty">{view.k === "fav" ? "No favorites yet. Tap ☆ on a note." : view.k === "tag" ? "No notes have this tag." : view.k === "recent" ? "Nothing edited in the last 7 days." : lib?.syncing ? "" : "No notes yet. Press + New."}</p>}
                <ul className="nlist">{flat.map((m) => noteRow({ name: m.title, path: m.path }, m))}</ul>
              </>
            )}
          </div>
        </section>
      )}

      <main className={`main nb-main${open ? " has-note" : ""}`}>
        {open ? (
          <NoteView key={open.path} vault={vault} path={open.path} title={open.name} onClose={() => setOpen(null)} onSaved={(p) => { lib?.refreshPath(p); }} onThumb={(p) => setThumbV((m) => ({ ...m, [p]: (m[p] ?? 0) + 1 }))} choose={dlg.choose} confirm={dlg.confirm} pickTemplate={dlg.pickTemplate} plugins={plugins!} />
        ) : view.k === "settings" ? (
          <SettingsView confirm={dlg.confirm} ask={dlg.ask} checkNow={checkTick} onUpdateInfo={setUpdateInfo} />
        ) : view.k === "gallery" ? (
          <FolderGallery fs={vault.fs} tree={tree} notes={lib?.notes ?? new Map()} colors={lib?.folders ?? {}} thumbV={thumbV} onOpen={goDir} onNew={async () => { const v = await dlg.ask("New folder", "New folder", "Create"); if (v) run(() => vault.createFolder("", v)); }} onCopy={(n) => copy(n, "folder")} onMove={move} onRename={folderMenu} onDelete={(n) => del(n, "folder")} />
        ) : view.k === "plugins" && plugins ? (
          <>
            {notice && <p className="notice" role="status">{notice}</p>}
            {error && <p className="error" role="alert">{error}</p>}
            <PluginsView host={plugins} confirm={dlg.confirm} onError={setError} onNotice={setNotice} />
          </>
        ) : (
          <div className="nb-empty"><Icon name="notes" size={44} /><p>Select a note, or press <b>+ New</b> to start one.</p></div>
        )}
      </main>
      {dlg.node}{menu.node}
    </div>
  );
}
