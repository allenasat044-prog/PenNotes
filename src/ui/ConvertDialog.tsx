import { useEffect, useRef, useState } from "react";
import { chatReady, getAi } from "../ai/config";
import { MATH_PROMPT, MATH_SYSTEM, OCR_CONTINUE, OCR_PROMPT, OCR_SYSTEM, cleanLatex, cleanOcr } from "../ai/prompts";
import { renderInk } from "../ai/inkImage";
import { chatOnce } from "../ai/transport";
import type { Stroke } from "../vault/types";
import { AiSettings, useAi } from "./AiSettings";
import { Tex } from "./Tex";

export type ConvertKind = "text" | "math";
/** "Handwriting to text" and "Math to LaTeX" for the strokes selected with the lasso. */
export default function ConvertDialog({ kind, strokes, onInsert, onClose }: { kind: ConvertKind; strokes: Stroke[]; onInsert: (text: string, replace: boolean) => void; onClose: () => void }) {
  const cfg = useAi(), ready = chatReady(cfg);
  const [out, setOut] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [replace, setReplace] = useState(false), [done, setDone] = useState(false);
  const ac = useRef<AbortController | null>(null), ref = useRef<HTMLDialogElement>(null);
  const go = async () => {
    ac.current?.abort(); const c = new AbortController(); ac.current = c; setBusy(true); setErr(null); setDone(false);
    try {
      const imgs = renderInk(strokes);
      if (!imgs.length) throw new Error("There is no handwriting in the selection. Use the lasso to select some writing first.");
      const math = kind === "math";
      const t = await chatOnce(getAi(), math ? MATH_SYSTEM : OCR_SYSTEM, [{ role: "user", content: math ? MATH_PROMPT : imgs.length > 1 ? OCR_CONTINUE : OCR_PROMPT, images: imgs.map((i) => ({ mime: i.mime, b64: i.b64 })) }], { maxTokens: 2048, signal: c.signal });
      setOut(math ? cleanLatex(t) : cleanOcr(t)); setDone(true);
    } catch (e) { if ((e as Error).name !== "AbortError") setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  useEffect(() => { ref.current?.showModal(); return () => ac.current?.abort(); }, []);
  useEffect(() => { if (ready && !done && !busy && !err && !out) void go(); }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const title = kind === "math" ? "Math to LaTeX" : "Handwriting to text";
  return (
    <dialog ref={ref} className="dlg convert" aria-label={title} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <h3>{title}</h3>
      {!ready ? <><p className="sp-mute">Smart Notes needs an AI service first.</p><AiSettings compact /></> : <>
        {busy && <div className="sp-busy" role="status"><span className="sp-spin" />Reading your writing…</div>}
        {err && <div className="sp-error" role="alert">{err}</div>}
        {done && <>
          <label className="ai-field col"><span>{kind === "math" ? "LaTeX (you can fix it)" : "Text (you can fix it)"}</span>
            <textarea rows={kind === "math" ? 3 : 7} value={out} onChange={(e) => setOut(e.target.value)} spellCheck={kind === "text"} /></label>
          {kind === "math" && out.trim() && <div className="conv-prev" aria-label="Preview"><Tex s={out} display /></div>}
          <label className="sp-check"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace my handwriting with it</label>
        </>}
        <div className="dlg-actions">
          {done && <button onClick={() => void navigator.clipboard?.writeText(out).catch(() => {})}>Copy</button>}
          {(err || done) && <button onClick={() => void go()} disabled={busy}>Try again</button>}
          <span className="sp-grow" />
          <button onClick={onClose}>Close</button>
          {done && <button className="primary" disabled={!out.trim()} onClick={() => onInsert(kind === "math" && !/^\$/.test(out) ? out : out, replace)}>{kind === "math" ? "Insert LaTeX as text" : "Insert as text"}</button>}
        </div>
      </>}
    </dialog>
  );
}
