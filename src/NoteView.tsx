import { useCallback, useEffect, useRef, useState } from "react";
import type { Vault } from "./vault/vault";
import type { NoteDoc, Stroke, View } from "./vault/types";
import InkCanvas from "./ink/InkCanvas";
import { registerFlush } from "./flushRegistry";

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
    if (!window.pen) window.addEventListener("beforeunload", warn); // desktop app flushes via main process instead
    const unregister = registerFlush(flush);
    return () => { window.removeEventListener("beforeunload", warn); unregister(); flush(); };
  }, [vault, path, flush]);

  const onStrokes = (strokes: Stroke[]) => {
    const d = latest.current!;
    latest.current = { ...d, pages: [{ ...d.pages[0], strokes }, ...d.pages.slice(1)] };
    dirty.current = true;
    setStatus("unsaved");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 800);
  };

  const onView = (view: View) => { if (latest.current) latest.current = { ...latest.current, view }; }; // not "dirty": rides along with the next ink save

  return (
    <section className="note">
      <header className="note-bar">
        <button onClick={async () => { await flush(); onClose(); }}>Back to library</button>
        <h2>{title}</h2>
        <span className={`status ${status}`} role="status">{label[status]}</span>
      </header>
      {error && <p className="error">{error}</p>}
      {doc && <InkCanvas initial={doc.pages[0].strokes} view={doc.view} onChange={onStrokes} onView={onView} />}
    </section>
  );
}
