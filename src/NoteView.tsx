import { useEffect, useMemo, useRef, useState } from "react";
import type { Vault } from "./vault/vault";
import type { Stroke, View } from "./vault/types";
import { MediaStore } from "./vault/media";
import { PdfStore } from "./vault/pdf";
import { NoteSession, type OpenInfo, type Op, type SaveStatus } from "./vault/noteStore";
import InkCanvas from "./ink/InkCanvas";
import { registerFlush } from "./flushRegistry";

const label: Record<SaveStatus, string> = { saved: "Saved", saving: "Saving…", unsaved: "Unsaved changes" };

export default function NoteView({ vault, path, title, onClose }: { vault: Vault; path: string; title: string; onClose: () => void }) {
  const [info, setInfo] = useState<OpenInfo | null>(null);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [error, setError] = useState("");
  const sess = useRef<NoteSession | null>(null);
  const media = useMemo(() => new MediaStore(vault.fs), [vault]);
  useEffect(() => () => media.dispose(), [media]);
  const pdfs = useMemo(() => new PdfStore(vault.fs), [vault]);
  useEffect(() => () => pdfs.dispose(), [pdfs]);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let alive = true;
    const s = new NoteSession(vault.fs, path, { onStatus: (st) => alive && setStatus(st), onError: (m) => alive && setError(m) });
    sess.current = s;
    s.open().then((i) => alive && setInfo(i)).catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    const unreg = registerFlush(() => s.flush().catch(() => {}));
    return () => { alive = false; unreg(); s.close(); }; // flushes the journal and folds it into the snapshot
  }, [vault, path]);

  return (
    <section className="note">
      <header className="note-bar">
        <button onClick={async () => { await sess.current?.flush().catch(() => {}); onClose(); }}>Back to library</button>
        <h2>{title}</h2>
        <span className={`status ${status}`} role="status">{label[status]}</span>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {info && <InkCanvas initial={info.strokes} initialItems={info.items} media={media} pdfs={pdfs} exportName={title} onNotice={setNotice} onError={setError} view={info.view} onOp={(op: Op) => sess.current?.record(op)} onView={(v: View) => sess.current?.setView(v)} />}
    </section>
  );
}
export type { Stroke };
