import { active, cleanUrl, type AiConfig } from "./config";

export interface ChatMsg { role: "user" | "assistant"; content: string; images?: { mime: string; b64: string }[] }
export interface FormSpec { fields: Record<string, string>; file: { field: string; name: string; type: string; bytes: Uint8Array } }
/** A request in plain data, so it can be sent from the page or from the app's main process, and tested. */
export interface ReqSpec { url: string; method: "POST" | "GET"; headers: Record<string, string>; body?: string; form?: FormSpec }
export interface ChatOpts { stream?: boolean; maxTokens?: number; temperature?: number }

/** Anthropic addresses are entered with or without /v1; both work. */
const anthropicBase = (u: string) => cleanUrl(u).replace(/\/v1$/, "");

export function chatRequest(c: AiConfig, system: string, msgs: ChatMsg[], o: ChatOpts = {}): ReqSpec {
  const e = active(c);
  if (c.provider === "anthropic") {
    return {
      url: `${anthropicBase(e.baseUrl)}/v1/messages`, method: "POST",
      headers: { "content-type": "application/json", "x-api-key": e.apiKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify({
        model: e.model, max_tokens: o.maxTokens ?? 4096, ...(system ? { system } : {}), ...(o.temperature !== undefined ? { temperature: o.temperature } : {}), ...(o.stream ? { stream: true } : {}),
        messages: msgs.map((m) => ({
          role: m.role,
          content: m.images?.length ? [...m.images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.mime, data: im.b64 } })), { type: "text", text: m.content }] : m.content,
        })),
      }),
    };
  }
  return {
    url: `${cleanUrl(e.baseUrl)}/chat/completions`, method: "POST",
    headers: { "content-type": "application/json", ...(e.apiKey ? { authorization: `Bearer ${e.apiKey}` } : {}) },
    body: JSON.stringify({
      model: e.model, ...(o.maxTokens ? { max_tokens: o.maxTokens } : {}), ...(o.temperature !== undefined ? { temperature: o.temperature } : {}), ...(o.stream ? { stream: true } : {}),
      messages: [
        ...(system ? [{ role: "system", content: system }] : []),
        ...msgs.map((m) => ({
          role: m.role,
          content: m.images?.length ? [{ type: "text", text: m.content }, ...m.images.map((im) => ({ type: "image_url", image_url: { url: `data:${im.mime};base64,${im.b64}` } }))] : m.content,
        })),
      ],
    }),
  };
}

export function transcribeRequest(c: AiConfig, file: { bytes: Uint8Array; name: string; type: string }, o: { prompt?: string } = {}): ReqSpec {
  const s = c.stt, fields: Record<string, string> = { model: s.model, response_format: "json" };
  if (s.language) fields.language = s.language;
  if (o.prompt) fields.prompt = o.prompt.slice(0, 600);
  return { url: `${cleanUrl(s.baseUrl)}/audio/transcriptions`, method: "POST", headers: { ...(s.apiKey ? { authorization: `Bearer ${s.apiKey}` } : {}) }, form: { fields, file: { field: "file", ...file } } };
}

const jsonOf = (t: string): unknown => { try { return JSON.parse(t); } catch { return null; } };
/** The reply text of a finished (non-streaming) chat response. */
export function chatText(c: AiConfig, body: string): string {
  const j = jsonOf(body) as Record<string, unknown> | null;
  if (!j) return "";
  if (c.provider === "anthropic") return (Array.isArray(j.content) ? (j.content as { type?: string; text?: string }[]) : []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  const m = (j.choices as { message?: { content?: unknown } }[] | undefined)?.[0]?.message?.content;
  return typeof m === "string" ? m : Array.isArray(m) ? m.map((p: { text?: string }) => p.text ?? "").join("") : "";
}
export const transcriptText = (body: string): string => { const j = jsonOf(body) as { text?: unknown } | null; return typeof j?.text === "string" ? j.text : body.trim().startsWith("{") ? "" : body.trim(); };

/** A readable message for a failed call. */
export function errorMessage(status: number, body: string, what = "The AI service"): string {
  const j = jsonOf(body) as { error?: { message?: string } | string; message?: string } | null;
  const detail = typeof j?.error === "string" ? j.error : j?.error?.message ?? j?.message ?? "";
  const hint = status === 401 || status === 403 ? " Check the API key in Settings > Smart Notes." : status === 404 ? " Check the address and model name in Settings > Smart Notes." : status === 429 ? " Too many requests, or the usage limit is reached." : status === 413 ? " The file or text was too large." : "";
  return `${what} answered ${status}${detail ? `: ${detail.slice(0, 300)}` : ""}.${hint}`;
}

// ---- streaming (server-sent events) ----
export interface SseEvent { event: string; data: string }
/** Incremental parser: feed it text as it arrives, get complete events back. */
export class SseParser {
  private buf = "";
  push(chunk: string): SseEvent[] {
    this.buf += chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const out: SseEvent[] = [];
    let i: number;
    while ((i = this.buf.indexOf("\n\n")) >= 0) {
      const block = this.buf.slice(0, i); this.buf = this.buf.slice(i + 2);
      let event = "message"; const data: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith(":")) continue;
        const k = line.indexOf(":"), f = k < 0 ? line : line.slice(0, k), v = k < 0 ? "" : line.slice(k + 1).replace(/^ /, "");
        if (f === "event") event = v; else if (f === "data") data.push(v);
      }
      if (data.length) out.push({ event, data: data.join("\n") });
    }
    return out;
  }
}
/** The new text in one streaming event (empty for events that carry none). Throws the service's own message for error events. */
export function deltaOf(provider: AiConfig["provider"], ev: SseEvent): string {
  if (ev.data === "[DONE]") return "";
  const j = jsonOf(ev.data) as Record<string, unknown> | null;
  if (!j) return "";
  const err = (j.error as { message?: string } | undefined)?.message;
  if (ev.event === "error" || (err && provider === "anthropic")) throw new Error(err ?? "The AI service reported an error.");
  if (provider === "anthropic") { const d = j.delta as { type?: string; text?: string } | undefined; return ev.event === "content_block_delta" && d?.type === "text_delta" ? d.text ?? "" : ""; }
  if (err) throw new Error(err);
  const d = (j.choices as { delta?: { content?: unknown } }[] | undefined)?.[0]?.delta?.content;
  return typeof d === "string" ? d : "";
}
