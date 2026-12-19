import { useEffect, useMemo, useRef, useState } from "react";
import type { Vault } from "./vault/vault";
import type { Stroke, View } from "./vault/types";
import { MediaStore } from "./vault/media";
import { PdfStore } from "./vault/pdf";
import { AudioService } from "./vault/audio";
import { NoteSession, type OpenInfo, type Op, type SaveStatus } from "./vault/noteStore";
import InkCanvas from "./ink/InkCanvas";
import type { PluginHost } from "./plugins/host";
import { registerFlush } from "./flushRegistry";
import { THUMB_DIR, thumbPath } from "./vault/thumbs";

// Back: flushAll() commits typed text, finishes any recording, then saves the journal
const label: Record<SaveStatus, string> = { saved: "Saved", saving: "Saving…", unsaved: "Unsaved changes" };

export default function NoteView({ vault, path, title, onSaved, onThumb, choose, confirm, pickTemplate, plugins }: { vault: Vault; path: string; title: string; onClose: () => void; onSaved?: (path: string) => void; onThumb?: (path: string) => void; choose: (title: string, options: { value: string; label: string }[], ok?: string) => Promise<string | null>; confirm: (title: string, body: string, ok?: string) => Promise<boolean>; pickTemplate: (title: string, current: string, ok?: string, blank?: boolean) => Promise<string | null>; plugins: PluginHost }) {
  const savedRef = useRef(onSaved); savedRef.current = onSaved;
  const [info, setInfo] = useState<OpenInfo | null>(null);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [error, setError] = useState("");
  const sess = useRef<NoteSession | null>(null);
  const media = useMemo(() => new MediaStore(vault.fs), [vault]);
  useEffect(() => () => media.dispose(), [media]);
  const pdfs = useMemo(() => new PdfStore(vault.fs), [vault]);
  useEffect(() => () => pdfs.dispose(), [pdfs]);
  const audio = useMemo(() => new AudioService(vault.fs), [vault]);
  useEffect(() => () => audio.dispose(), [audio]); // releases the microphone if the note is left mid-recording
  const [notice, setNotice] = useState("");
  const saveThumb = async (png: Uint8Array) => { try { await vault.fs.mkdir(THUMB_DIR); await vault.fs.writeBytes(thumbPath(path), png); onThumb?.(path); } catch { /* previews are optional */ } };

  useEffect(() => {
    let alive = true;
    const s = new NoteSession(vault.fs, path, { onStatus: (st) => alive && setStatus(st), onError: (m) => alive && setError(m) });
    sess.current = s;
    s.open().then((i) => alive && setInfo(i)).catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    const unreg = registerFlush(() => s.flush().catch(() => {}));
    return () => { alive = false; unreg(); s.close().then(() => savedRef.current?.(path)); }; // after the final save: refresh this note in the search index // flushes the journal and folds it into the snapshot
  }, [vault, path]);

  return (
    <section className="note">
      <span className={`nb-status status ${status}`} role="status" title={title}>{label[status]}</span>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {info && <InkCanvas fs={vault.fs} notePath={path} initial={info.strokes} initialItems={info.items} recordings={info.recordings} audio={audio} onRec={(c) => sess.current?.recordMeta(c)} media={media} pdfs={pdfs} exportName={title} choose={choose} confirm={confirm} pickTemplate={pickTemplate} setup={info.setup} onSetup={(st) => sess.current?.setPageSetup(st)} plugins={plugins} onThumb={saveThumb} onNotice={setNotice} onError={setError} view={info.view} onOp={(op: Op) => sess.current?.record(op)} onView={(v: View) => sess.current?.setView(v)} />}
    </section>
  );
}
export type { Stroke };
