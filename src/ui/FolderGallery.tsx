import type { NoteMeta } from "../vault/library";
import type { VaultAdapter } from "../vault/adapter";
import type { TreeNode } from "../vault/types";
import Icon from "./icons";
import NoteThumb from "./NoteThumb";

const dirOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const allFolders = (nodes: TreeNode[], out: TreeNode[] = []) => { for (const n of nodes) if (n.kind === "folder") { out.push(n); allFolders(n.children ?? [], out); } return out; };
const countNotes = (n: TreeNode): number => (n.children ?? []).reduce((a, c) => a + (c.kind === "note" ? 1 : countNotes(c)), 0);

/** Gallery: the folders you made, as cards with the first notes of each as small previews. */
export default function FolderGallery({ fs, tree, notes, colors, thumbV, onOpen, onNew, onCopy, onMove, onRename, onDelete }: {
  fs: VaultAdapter; tree: TreeNode[]; notes: Map<string, NoteMeta>; colors: Record<string, { color?: string }>; thumbV: Record<string, number>;
  onOpen: (path: string) => void; onNew: () => void; onCopy: (n: TreeNode) => void; onMove: (n: TreeNode) => void; onRename: (n: TreeNode) => void; onDelete: (n: TreeNode) => void;
}) {
  const folders = allFolders(tree);
  const rootNotes = tree.filter((n) => n.kind === "note").length;
  const previews = (path: string) => [...notes.values()].filter((n) => dirOf(n.path) === path).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 4);
  const card = (name: string, path: string, count: number, node?: TreeNode) => (
    <li key={path || "(root)"} className="fg-card" style={colors[path]?.color ? { borderTopColor: colors[path].color } : undefined}>
      <button className="fg-open" onClick={() => onOpen(path)} aria-label={`Open ${name}`}>
        <span className="fg-prev">{previews(path).map((n) => <NoteThumb key={n.path} fs={fs} path={n.path} v={thumbV[n.path] ?? 0} />)}{count === 0 && <Icon name="folderPlus" size={34} />}</span>
        <span className="fg-name" title={path || name}>{name}</span>
        <span className="fg-sub">{path.includes("/") ? dirOf(path) + " · " : ""}{count} note{count === 1 ? "" : "s"}</span>
      </button>
      {node && (
        <span className="fg-acts">
          <button className="ico" aria-label={`Copy ${name}`} title="Copy this folder and its notes" onClick={() => onCopy(node)}><Icon name="copy" size={17} /></button>
          <button className="ico" aria-label={`Move ${name}`} title="Move this folder" onClick={() => onMove(node)}><Icon name="move" size={17} /></button>
          <button className="ico" aria-label={`Rename ${name}`} title="Rename, color" onClick={() => onRename(node)}><Icon name="more" size={17} /></button>
          <button className="ico danger" aria-label={`Delete folder ${name}`} title="Delete this folder and its notes" onClick={() => onDelete(node)}><Icon name="trash" size={17} /></button>
        </span>
      )}
    </li>
  );
  return (
    <div className="gallery">
      <header className="gal-head">
        <div><h2>Gallery</h2><p className="lead">The folders you have created. Open one to see its notes.</p></div>
        <button className="primary" onClick={onNew}>+ New folder</button>
      </header>
      <ul className="fg-grid">
        {card("Library", "", rootNotes)}
        {folders.map((f) => card(f.name, f.path, countNotes(f), f))}
      </ul>
      {folders.length === 0 && <p className="empty">No folders yet. Press + New folder to make one, then move or copy notes into it.</p>}
    </div>
  );
}
