import { useEffect, useState } from "react";
import { CHAT_PRESETS, STT_PRESETS, active, chatReady, cleanUrl, getAi, setAi, sttReady, subscribeAi, urlProblem, type AiConfig, type Endpoint } from "../ai/config";
import { testChat } from "../ai/transport";

export const useAi = (): AiConfig => {
  const [c, setC] = useState(getAi());
  useEffect(() => subscribeAi(() => setC(getAi())), []);
  return c;
};
const Seg = <T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; label: string }) => (
  <div className="seg" role="group" aria-label={label}>{options.map((o) => <button key={o.v} aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.l}</button>)}</div>
);
/** A text box that saves when you leave it (typing a web address must not be tidied while you type). */
function Field({ label, value, onCommit, type = "text", placeholder }: { label: string; value: string; onCommit: (v: string) => void; type?: "text" | "password"; placeholder?: string }) {
  const [v, setV] = useState(value), [show, setShow] = useState(false);
  useEffect(() => setV(value), [value]);
  return (
    <label className="ai-field"><span>{label}</span>
      <input type={type === "password" && !show ? "password" : "text"} value={v} placeholder={placeholder} spellCheck={false} autoComplete="off" onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
      {type === "password" && <button type="button" className="ai-show" onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>}
    </label>
  );
}

/** Smart Notes setup: which AI service to use and its key. Shown in Settings and, the first time, inside the Smart Notes panel. */
export function AiSettings({ compact = false }: { compact?: boolean }) {
  const c = useAi(), e = active(c);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null), [busy, setBusy] = useState(false);
  const setEp = (k: "anthropic" | "openai", p: Partial<Endpoint>) => { setAi({ ...c, [k]: { ...c[k], ...p } }); setMsg(null); };
  const test = async () => {
    setBusy(true); setMsg(null);
    try { setMsg({ ok: true, t: await testChat(getAi()) }); } catch (err) { setMsg({ ok: false, t: err instanceof Error ? err.message : String(err) }); }
    setBusy(false);
  };
  const prob = urlProblem(e.baseUrl);
  return (
    <div className={`ai-set${compact ? " compact" : ""}`}>
      <div className="ai-group">
        <div className="ai-h">AI service for summaries, quizzes, chat and reading handwriting</div>
        <Seg<"anthropic" | "openai"> label="AI service" value={c.provider} onChange={(provider) => { setAi({ ...c, provider }); setMsg(null); }} options={[{ v: "anthropic", l: "Claude (Anthropic)" }, { v: "openai", l: "OpenAI-style (OpenAI, Groq, Ollama…)" }]} />
        {c.provider === "openai" && (
          <label className="ai-field"><span>Quick fill</span>
            <select value="" onChange={(ev) => { const p = CHAT_PRESETS[Number(ev.target.value)]; if (p) setEp("openai", { baseUrl: p.baseUrl, model: p.model }); }}>
              <option value="">Choose a service…</option>{CHAT_PRESETS.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}
            </select></label>
        )}
        <Field label="Address" value={e.baseUrl} onCommit={(baseUrl) => setEp(c.provider, { baseUrl: cleanUrl(baseUrl) })} />
        {prob && <div className="ai-warn">{prob}</div>}
        <Field label="API key" type="password" value={e.apiKey} placeholder={c.provider === "openai" ? "Not needed for a service on this computer" : "sk-ant-…"} onCommit={(apiKey) => setEp(c.provider, { apiKey })} />
        <Field label="Model" value={e.model} onCommit={(model) => setEp(c.provider, { model })} />
        <div className="ai-row"><button disabled={busy || !chatReady(c)} onClick={() => void test()}>{busy ? "Testing…" : "Test connection"}</button>
          {msg && <span className={msg.ok ? "ai-ok" : "ai-bad"} role="status">{msg.t}</span>}</div>
        {!compact && <small className="ai-note">Reading handwriting needs a model that can look at pictures (Claude can; with an OpenAI-style service pick a vision model such as gpt-4o-mini or a local llama3.2-vision).</small>}
      </div>
      {!compact && (
        <div className="ai-group">
          <div className="ai-h">Speech to text for audio transcription</div>
          <small className="ai-note">Claude cannot turn audio into text, so transcription uses a Whisper-style service. It works with OpenAI, Groq, or a Whisper server running on this computer.</small>
          <label className="ai-field"><span>Quick fill</span>
            <select value="" onChange={(ev) => { const p = STT_PRESETS[Number(ev.target.value)]; if (p) setAi({ ...c, stt: { ...c.stt, baseUrl: p.baseUrl, model: p.model } }); }}>
              <option value="">Choose a service…</option>{STT_PRESETS.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}
            </select></label>
          <Field label="Address" value={c.stt.baseUrl} onCommit={(baseUrl) => setAi({ ...c, stt: { ...c.stt, baseUrl: cleanUrl(baseUrl) } })} />
          {urlProblem(c.stt.baseUrl) && <div className="ai-warn">{urlProblem(c.stt.baseUrl)}</div>}
          <Field label="API key" type="password" value={c.stt.apiKey} placeholder="Not needed for a service on this computer" onCommit={(apiKey) => setAi({ ...c, stt: { ...c.stt, apiKey } })} />
          <Field label="Model" value={c.stt.model} onCommit={(model) => setAi({ ...c, stt: { ...c.stt, model } })} />
          <Field label="Language (optional)" value={c.stt.language} placeholder="e.g. en, hi, es: blank = detect" onCommit={(language) => setAi({ ...c, stt: { ...c.stt, language } })} />
          <div className="ai-row">{c.provider === "openai" && <button onClick={() => setAi({ ...c, stt: { ...c.stt, apiKey: c.openai.apiKey } })}>Use the same key as the AI service</button>}
            <span className={sttReady(c) ? "ai-ok" : "ai-note"}>{sttReady(c) ? "Ready for transcription." : "Add a key (or a local address) to turn on transcription."}</span></div>
        </div>
      )}
      <small className="ai-note">Nothing is sent anywhere until you press a Smart Notes button. Then your note’s text, a picture of the selected handwriting, or an audio clip goes to the service you chose here. Keys are kept on this computer only, not in your notes or backups.</small>
    </div>
  );
}
