import { useCallback, useEffect, useState } from "react";
import { Vault } from "./vault/vault";
import { FsaAdapter } from "./vault/fsaAdapter";
import { loadHandle, saveHandle } from "./vault/handleStore";
import type { TreeNode } from "./vault/types";
import NoteView from "./NoteView";

const supported = "showDirectoryPicker" in window;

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

export default function App() {
  const [vault, setVault] = useState<Vault | null>(null);
  const [vaultName, setVaultName] = useState("");
  const [saved, setSaved] = useState<FileSystemDirectoryHandle>();
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [dir, setDir] = useState("");
  const [open, setOpen] = useState<TreeNode | null>(null);
  const [error, setError] = useState("");

  useEffect(() => { loadHandle().then(setSaved).catch(() => {}); }, []);

  const refresh = useCallback(async (v = vault) => { if (v) setTree(await v.tree()); }, [vault]);
  const run = async (fn: () => Promise<unknown>) => {
    try { setError(""); await fn(); await refresh(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const mount = async (h: FileSystemDirectoryHandle) => {
    const v = new Vault(new FsaAdapter(h));
    setVault(v); setVaultName(h.name); setDir(""); setOpen(null);
    setTree(await v.tree());
  };
  const pick = async () => {
    const h = await (window as any).showDirectoryPicker({ mode: "readwrite" });
    await saveHandle(h); setSaved(h); await mount(h);
  };
  const reopen = async () => {
    if (!saved) return;
    if ((await (saved as any).requestPermission({ mode: "readwrite" })) === "granted") await mount(saved);
  };

  if (!vault) {
    return (
      <main className="welcome">
        <h1>Your notes stay on this device.</h1>
        <p>Choose a folder to hold your notes. Nothing is uploaded and no account is needed.</p>
        {!supported && <p className="error">This browser can't open local folders. Use Chrome or Edge for now; the desktop app comes later.</p>}
        <div className="row">
          <button className="primary" disabled={!supported} onClick={() => pick().catch(() => {})}>Choose notes folder</button>
          {saved && <button disabled={!supported} onClick={() => reopen().catch(() => {})}>Reopen “{saved.name}”</button>}
        </div>
      </main>
    );
  }

  const here = find(tree, dir) ?? [];
  const crumbs = dir ? dir.split("/") : [];
  const ask = (msg: string, def = "") => window.prompt(msg, def)?.trim();

  return (
    <div className="app">
      <aside className="side">
        <h1>{vaultName}</h1>
        <button className={dir === "" ? "on root" : "root"} onClick={() => { setDir(""); setOpen(null); }}>All notes</button>
        <Tree nodes={tree} current={dir} onFolder={(p) => { setDir(p); setOpen(null); }} onNote={(n) => { setDir(n.path.includes("/") ? n.path.slice(0, n.path.lastIndexOf("/")) : ""); setOpen(n); }} />
      </aside>
      <main className="main">
        {open ? (
          <NoteView key={open.path} vault={vault} path={open.path} title={open.name} onClose={() => setOpen(null)} />
        ) : (
          <>
            <header className="bar">
              <nav className="crumbs">
                <button onClick={() => setDir("")}>{vaultName}</button>
                {crumbs.map((c, i) => <button key={i} onClick={() => setDir(crumbs.slice(0, i + 1).join("/"))}>/ {c}</button>)}
              </nav>
              <div className="row">
                <button onClick={() => run(() => vault.createFolder(dir))}>New folder</button>
                <button className="primary" onClick={() => run(async () => { const p = await vault.createNote(dir); setOpen({ name: p.split("/").pop()!.replace(".note.json", ""), path: p, kind: "note" }); })}>New note</button>
              </div>
            </header>
            {error && <p className="error" role="alert">{error}</p>}
            {here.length === 0 && <p className="empty">This folder is empty. Create a note to start writing.</p>}
            <ul className="grid">
              {here.map((n) => (
                <li key={n.path} className={`card ${n.kind}`}>
                  <button className="face" onClick={() => (n.kind === "folder" ? setDir(n.path) : setOpen(n))}>
                    <span className="kind">{n.kind === "folder" ? "Folder" : "Note"}</span>
                    <span className="name">{n.name}</span>
                  </button>
                  <div className="acts">
                    <button onClick={() => { const v = ask("Rename to:", n.name); if (v) run(() => vault.rename(n.path, v, n.kind)); }}>Rename</button>
                    <button onClick={() => { const v = ask("Move to folder path (blank = top level):", ""); if (v !== undefined) run(() => vault.moveTo(n.path, v)); }}>Move</button>
                    <button onClick={() => { if (confirm(`Delete “${n.name}”? This can't be undone.`)) run(() => vault.remove(n.path)); }}>Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}
