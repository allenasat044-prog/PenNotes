/** Smart Notes settings: which AI service to talk to. Kept on this computer only (localStorage), never inside the vault or a backup. */
export type ChatProvider = "anthropic" | "openai";
export interface Endpoint { baseUrl: string; apiKey: string; model: string }
export interface AiConfig {
  provider: ChatProvider;
  anthropic: Endpoint;
  openai: Endpoint;                 // anything that speaks the OpenAI chat format: OpenAI, Groq, OpenRouter, Ollama, LM Studio...
  stt: Endpoint & { language: string }; // speech to text, OpenAI "audio/transcriptions" format (OpenAI, Groq, a local whisper server)
}
export const DEFAULT_AI: AiConfig = {
  provider: "anthropic",
  anthropic: { baseUrl: "https://api.anthropic.com", apiKey: "", model: "claude-sonnet-5-5" },
  openai: { baseUrl: "https://api.openai.com/v1", apiKey: "", model: "gpt-4o-mini" },
  stt: { baseUrl: "https://api.openai.com/v1", apiKey: "", model: "whisper-1", language: "" },
};
export interface Preset { label: string; baseUrl: string; model: string }
export const CHAT_PRESETS: Preset[] = [
  { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  { label: "Ollama (on this computer)", baseUrl: "http://localhost:11434/v1", model: "llama3.2-vision" },
  { label: "LM Studio (on this computer)", baseUrl: "http://localhost:1234/v1", model: "local-model" },
];
export const STT_PRESETS: Preset[] = [
  { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "whisper-1" },
  { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "whisper-large-v3-turbo" },
  { label: "Local whisper server (on this computer)", baseUrl: "http://localhost:8000/v1", model: "whisper-1" },
];

const KEY = "pennotes.ai.v1";
const str = (v: unknown, d: string, max = 400) => (typeof v === "string" ? v.trim().slice(0, max) : d);
/** Addresses are tidied: no trailing slash. */
export const cleanUrl = (u: string) => u.trim().replace(/\/+$/, "");
const endpoint = (r: unknown, d: Endpoint): Endpoint => {
  const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
  return { baseUrl: cleanUrl(str(o.baseUrl, d.baseUrl)) || d.baseUrl, apiKey: str(o.apiKey, "", 300), model: str(o.model, d.model, 120) || d.model };
};
export function normalizeAi(raw: unknown): AiConfig {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const stt = endpoint(o.stt, DEFAULT_AI.stt);
  return {
    provider: o.provider === "openai" ? "openai" : "anthropic",
    anthropic: endpoint(o.anthropic, DEFAULT_AI.anthropic),
    openai: endpoint(o.openai, DEFAULT_AI.openai),
    stt: { ...stt, language: str((o.stt as Record<string, unknown> | undefined)?.language, "", 12) },
  };
}

/** http is only allowed for services on this computer or the local network. */
export function isLocalUrl(u: string): boolean {
  try {
    const h = new URL(u).hostname.replace(/^\[|\]$/g, "");
    return h === "localhost" || h === "::1" || /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h.endsWith(".local");
  } catch { return false; }
}
export function urlProblem(u: string): string | null {
  try { const p = new URL(u); if (p.protocol === "https:" || (p.protocol === "http:" && isLocalUrl(u))) return null; return "Use an https:// address (http:// is only allowed for services on this computer or your local network)."; }
  catch { return "That is not a valid web address."; }
}
export const active = (c: AiConfig): Endpoint => (c.provider === "anthropic" ? c.anthropic : c.openai);
/** Ready to use: a key is present, or the service runs on this computer (Ollama and friends need no key). */
export const chatReady = (c: AiConfig) => { const e = active(c); return !!e.model && (!!e.apiKey || (c.provider === "openai" && isLocalUrl(e.baseUrl))) && !urlProblem(e.baseUrl); };
export const sttReady = (c: AiConfig) => !!c.stt.model && (!!c.stt.apiKey || isLocalUrl(c.stt.baseUrl)) && !urlProblem(c.stt.baseUrl);

let cache: AiConfig | null = null;
const subs = new Set<() => void>();
export function getAi(): AiConfig {
  if (cache) return cache;
  try { cache = normalizeAi(JSON.parse(localStorage.getItem(KEY) ?? "null")); } catch { cache = normalizeAi(null); }
  return cache;
}
export function setAi(next: AiConfig) {
  cache = normalizeAi(next);
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* storage full or blocked: keep it for this session */ }
  subs.forEach((f) => f());
}
export function subscribeAi(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
