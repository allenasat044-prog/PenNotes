import { chatRequest, chatText, deltaOf, errorMessage, SseParser, transcribeRequest, transcriptText, type ChatMsg, type ChatOpts, type ReqSpec } from "./providers";
import type { AiConfig } from "./config";

export interface Reply { status: number; ok: boolean; text: string }
export interface SendOpts { stream?: boolean; signal?: AbortSignal; onText?: (t: string) => void }

let seq = 0;
const abortError = () => Object.assign(new Error("Cancelled."), { name: "AbortError" });

/** Sends a request: through the app's main process when running as the desktop app (no browser cross-origin limits, the key stays out of the page's network), else straight from the page. */
export async function send(spec: ReqSpec, o: SendOpts = {}): Promise<Reply> {
  const api = typeof window !== "undefined" ? window.pen?.ai : undefined;
  if (o.signal?.aborted) throw abortError();
  if (!api) return viaFetch(spec, o);
  const id = `ai${++seq}-${Date.now()}`;
  const off = o.stream ? api.onChunk((cid, text) => { if (cid === id) o.onText?.(text); }) : () => {};
  const onAbort = () => void api.abort(id);
  o.signal?.addEventListener("abort", onAbort);
  try {
    const r = await api.fetch(id, spec, !!o.stream);
    if (o.signal?.aborted || (r.status === 0 && r.text === "cancelled")) throw abortError();
    if (r.status === 0) throw new Error(r.text || "The request could not be sent."); // blocked address, or no connection
    return r;
  } finally { off(); o.signal?.removeEventListener("abort", onAbort); }
}

async function viaFetch(spec: ReqSpec, o: SendOpts): Promise<Reply> {
  const headers = { ...spec.headers };
  const init: RequestInit = { method: spec.method, headers, signal: o.signal };
  if (spec.form) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(spec.form.fields)) fd.append(k, v);
    fd.append(spec.form.file.field, new Blob([spec.form.file.bytes as unknown as BlobPart], { type: spec.form.file.type }), spec.form.file.name);
    init.body = fd;
  } else if (spec.body !== undefined) init.body = spec.body;
  let res: Response;
  try { res = await fetch(spec.url, init); }
  catch (e) { if (o.signal?.aborted) throw abortError(); throw new Error(`Couldn't reach ${new URL(spec.url).host}. Check your internet connection and the address in Settings > Smart Notes. (${e instanceof Error ? e.message : String(e)})`); }
  if (o.stream && res.ok && res.body) {
    const reader = res.body.getReader(), dec = new TextDecoder();
    for (;;) { const { done, value } = await reader.read(); if (done) break; o.onText?.(dec.decode(value, { stream: true })); }
    return { status: res.status, ok: true, text: "" };
  }
  return { status: res.status, ok: res.ok, text: await res.text() };
}

/** One question, one complete answer. */
export async function chatOnce(c: AiConfig, system: string, msgs: ChatMsg[], o: ChatOpts & { signal?: AbortSignal } = {}): Promise<string> {
  const r = await send(chatRequest(c, system, msgs, { ...o, stream: false }), { signal: o.signal });
  if (!r.ok) throw new Error(errorMessage(r.status, r.text));
  const t = chatText(c, r.text).trim();
  if (!t) throw new Error("The AI service sent an empty answer.");
  return t;
}

/** The answer as it is written: `onDelta` gets each new piece and the text so far. Resolves to the full text. */
export async function chatStream(c: AiConfig, system: string, msgs: ChatMsg[], o: ChatOpts & { signal?: AbortSignal; onDelta?: (d: string, full: string) => void } = {}): Promise<string> {
  const parser = new SseParser(), inner = new AbortController();
  const link = () => inner.abort();
  o.signal?.addEventListener("abort", link);
  let full = "", fail: Error | null = null;
  try {
    const r = await send(chatRequest(c, system, msgs, { ...o, stream: true }), {
      stream: true, signal: inner.signal,
      onText: (chunk) => {
        if (fail) return;
        try { for (const ev of parser.push(chunk)) { const d = deltaOf(c.provider, ev); if (d) { full += d; o.onDelta?.(d, full); } } }
        catch (e) { fail = e instanceof Error ? e : new Error(String(e)); inner.abort(); }
      },
    }).catch((e) => { if (fail) return null; throw e; });
    if (fail) throw fail;
    if (r && !r.ok) throw new Error(errorMessage(r.status, r.text));
    return full.trim();
  } finally { o.signal?.removeEventListener("abort", link); }
}

/** Speech to text for one audio file. */
export async function transcribeAudio(c: AiConfig, bytes: Uint8Array, mime: string, name: string, o: { signal?: AbortSignal; prompt?: string } = {}): Promise<string> {
  const r = await send(transcribeRequest(c, { bytes, name, type: mime }, { prompt: o.prompt }), { signal: o.signal });
  if (!r.ok) throw new Error(errorMessage(r.status, r.text, "The speech-to-text service"));
  return transcriptText(r.text).trim();
}

/** A tiny call to check the address, key and model. Returns a friendly message. */
export async function testChat(c: AiConfig): Promise<string> {
  const t = await chatOnce(c, "", [{ role: "user", content: "Reply with the single word OK." }], { maxTokens: 16 });
  return `Connected. The service answered: “${t.slice(0, 40)}”.`;
}
