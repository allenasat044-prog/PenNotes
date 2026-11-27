import { useCallback, useEffect, useRef, useState } from "react";
import type { Vault } from "./vault/vault";
import type { NoteDoc } from "./vault/types";

type Status = "saved" | "saving" | "unsaved";
const label: Record<Status, string> = { saved: "Saved", saving: "Saving…", unsaved: "Unsaved changes" };

export default function NoteView({ vault, path, title, onClose }: { vault: Vault; path: string; title: string; onClose: () => void }) {
  const [doc, setDoc] = useState<NoteDoc | null>(null);
  const [status, setStatus] = useState<Status>("saved");
  const [error, setError] = useState("");
  const latest = useRef<NoteDoc | null>(null);
  const dirty = useRef(false);
  const timer = useRef<number>();
  const chain = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current);
    if (!dirty.current || !latest.current) return chain.current;
    dirty.current = false;
    const snapshot = { ...latest.current, updatedAt: Date.now() };
    setStatus("saving");
    chain.current = chain.current
      .then(() => vault.saveNote(path, snapshot))
      .then(() => setStatus(dirty.current ? "unsaved" : "saved"))
      .catch((e) => { dirty.current = true; setStatus("unsaved"); setError(String(e)); });
    return chain.current;
  }, [vault, path]);

  useEffect(() => {
    vault.loadNote(path).then((d) => { latest.current = d; setDoc(d); }).catch((e) => setError(String(e)));
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) { flush(); e.preventDefault(); } };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); flush(); };
  }, [vault, path, flush]);

  const edit = (scratch: string) => {
    latest.current = { ...latest.current!, scratch };
    setDoc(latest.current);
    dirty.current = true;
    setStatus("unsaved");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 800);
  };

  return (
    <section className="note">
      <header className="note-bar">
        <button onClick={async () => { await flush(); onClose(); }}>Back to library</button>
        <h2>{title}</h2>
        <span className={`status ${status}`} role="status">{label[status]}</span>
      </header>
      {error && <p className="error">{error}</p>}
      {doc && (
        <div className="paper">
          <p className="hint">Ink canvas arrives in Stage 2. This box only proves that saving works.</p>
          <textarea value={doc.scratch} onChange={(e) => edit(e.target.value)} placeholder="Type anything, close the app, reopen it." />
          <p className="meta">{doc.pages.length} page · created {new Date(doc.createdAt).toLocaleString()}</p>
        </div>
      )}
    </section>
  );
}
