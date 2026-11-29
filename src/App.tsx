import { useCallback, useEffect, useState } from "react";
import { NOTE_EXT, Vault } from "./vault/vault";
import { FsaAdapter } from "./vault/fsaAdapter";
import { ElectronAdapter } from "./vault/electronAdapter";
import { loadHandle, saveHandle } from "./vault/handleStore";
import type { TreeNode } from "./vault/types";
import NoteView from "./NoteView";
import { useDialogs } from "./ui/Dialogs";
import { flushAll, runEditor } from "./flushRegistry";

const webSupported = "showDirectoryPicker" in window;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

function Tree({ nodes, current, onFolder, onNote }: { nodes: TreeNode[]; current: string; onFolder: (p: string) => void; onNote: (n: TreeNode) => void }) {
  return (
    <ul className="tree">
      {nodes.map((n) => (
        <li key={n.path}>
          <button className={n.path === current ? "on" : ""} onClick={() => (n.kind === "folder" ? onFolder(n.path) : onNote(n))}>
            <span aria-hidden>{n.kind === "folder" ? "▸" : "·"}</span> {n.name}
          </button>
          {n.children && n.children.length > 0 && <Tree nodes={n.children} current={current} onFolder={onFolder} onNote={onNote} />}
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

export default function App() {
  const [vault, setVault] = useState<Vault | null>(null);
  const [vaultName, setVaultName] = useState("");
  const [saved, setSaved] = useState<FileSystemDirectoryHandle>();
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [dir, setDir] = useState("");
  const [open, setOpen] = useState<TreeNode | null>(null);
  const [error, setError] = useState("");
  const dlg = useDialogs();

  const refresh = useCallback(async () => { if (vault) setTree(await vault.tree()); }, [vault]);
  const run = async (fn: () => Promise<unknown>) => {
    try { setError(""); await fn(); await refresh(); } catch (e) { setError(msg(e)); }
  };
  const mount = async (v: Vault, name: string) => {
    await flushAll();
    setVault(v); setVaultName(name); setDir(""); setOpen(null);
    setTree(await v.tree());
  };

  // --- desktop (Electron) vs browser fallback ---
  const mountNative = async (info: { root: string; name: string }) => mount(new Vault(new ElectronAdapter(info.root)), info.name);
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
  const newNote = () => {
    if (!vault) return;
    run(async () => {
      const p = await vault.createNote(dir);
      setOpen({ name: p.split("/").pop()!.slice(0, -NOTE_EXT.length), path: p, kind: "note" });
    });
  };

  useEffect(() => {
    if (window.pen) window.pen.vault.get().then(mountNative).catch((e) => setError(msg(e)));
    else loadHandle().then(setSaved).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // main process asks us to save before the window closes
  useEffect(() => window.pen?.onMenu(async (cmd) => { if (cmd === "flush") { await flushAll(); window.pen!.flushed(); } }), []);
  useEffect(() => window.pen?.onMenu((cmd) => {
    if (cmd === "undo" || cmd === "redo") {
      const a = document.activeElement;
      if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) document.execCommand(cmd); else runEditor(cmd);
    }
    if (cmd === "new-note") newNote();
    if (cmd === "change-vault") changeVault().catch((e) => setError(msg(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [vault, dir]);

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

  const here = find(tree, dir) ?? [];
  const crumbs = dir ? dir.split("/") : [];
  const rename = async (n: TreeNode) => { const v = await dlg.ask(`Rename ${n.kind}`, n.name, "Rename"); if (v) run(() => vault.rename(n.path, v, n.kind)); };
  const move = async (n: TreeNode) => {
    const opts = [{ value: "", label: "Top level" }, ...folderPaths(tree).filter((p) => p !== n.path && !p.startsWith(n.path + "/")).map((p) => ({ value: p, label: p }))];
    const v = await dlg.choose(`Move “${n.name}” to`, opts);
    if (v !== null) run(() => vault.moveTo(n.path, v));
  };
  const del = async (n: TreeNode) => { if (await dlg.confirm(`Delete “${n.name}”?`, "This can't be undone.", "Delete")) run(() => vault.remove(n.path)); };
  const newFolder = async () => { const v = await dlg.ask("New folder", "New folder", "Create"); if (v) run(() => vault.createFolder(dir, v)); };
  const goDir = (p: string) => { setDir(p); setOpen(null); };

  return (
    <div className="app">
      <aside className="side">
        <h1>{vaultName}</h1>
        <button className={dir === "" ? "on root" : "root"} onClick={() => goDir("")}>All notes</button>
        <div className="tree-wrap">
          <Tree nodes={tree} current={dir} onFolder={goDir} onNote={(n) => { setDir(n.path.includes("/") ? n.path.slice(0, n.path.lastIndexOf("/")) : ""); setOpen(n); }} />
        </div>
        <div className="foot">
          {window.pen && <button onClick={() => window.pen!.vault.reveal()}>Show folder in Files</button>}
          <button onClick={() => changeVault().catch((e) => setError(msg(e)))}>Change notes folder…</button>
        </div>
      </aside>
      <main className="main">
        {open ? (
          <NoteView key={open.path} vault={vault} path={open.path} title={open.name} onClose={() => setOpen(null)} />
        ) : (
          <>
            <header className="bar">
              <nav className="crumbs">
                <button onClick={() => goDir("")}>{vaultName}</button>
                {crumbs.map((c, i) => <button key={i} onClick={() => goDir(crumbs.slice(0, i + 1).join("/"))}>/ {c}</button>)}
              </nav>
              <div className="row">
                <button onClick={newFolder}>New folder</button>
                <button className="primary" onClick={newNote}>New note</button>
              </div>
            </header>
            {error && <p className="error" role="alert">{error}</p>}
            {here.length === 0 && <p className="empty">This folder is empty. Create a note to start writing.</p>}
            <ul className="grid">
              {here.map((n) => (
                <li key={n.path} className={`card ${n.kind}`}>
                  <button className="face" onClick={() => (n.kind === "folder" ? goDir(n.path) : setOpen(n))}>
                    <span className="kind">{n.kind === "folder" ? "Folder" : "Note"}</span>
                    <span className="name">{n.name}</span>
                  </button>
                  <div className="acts">
                    <button onClick={() => rename(n)}>Rename</button>
                    <button onClick={() => move(n)}>Move</button>
                    <button onClick={() => del(n)}>Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
      {dlg.node}
    </div>
  );
}
