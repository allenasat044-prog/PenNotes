import { thumbKey } from "../vault/thumbs";
import type { Card, Question } from "./prompts";
import type { ChatMsg } from "./providers";

/** What Smart Notes remembers about one note: .pennotes/ai/<key>.json, next to the preview pictures. It follows the note when it is renamed, moved or copied. */
export const AI_DIR = ".pennotes/ai";
export const aiPath = (notePath: string) => `${AI_DIR}/${thumbKey(notePath)}.json`;
export interface AiNoteData {
  v: 1;
  hw?: { sig: string; text: string };                       // handwriting read from the page, for this exact ink
  tr: Record<string, { text: string; at: number }>;         // audio transcripts by recording id
  summary?: { text: string; src: string; style: string; at: number };
  cards?: { items: Card[]; src: string; at: number };
  quiz?: { items: Question[]; src: string; at: number };
  chat?: { role: "user" | "assistant"; content: string }[];
}
export const emptyAi = (): AiNoteData => ({ v: 1, tr: {} });

interface Fs { read(p: string): Promise<string>; write(p: string, d: string): Promise<void>; remove(p: string): Promise<void>; mkdir(p: string): Promise<void>; exists(p: string): Promise<boolean> }
export function normalizeAiData(raw: unknown): AiNoteData {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<AiNoteData>;
  const d = emptyAi();
  if (o.hw && typeof o.hw.sig === "string" && typeof o.hw.text === "string") d.hw = { sig: o.hw.sig, text: o.hw.text };
  if (o.tr && typeof o.tr === "object") for (const [k, v] of Object.entries(o.tr)) if (v && typeof v.text === "string") d.tr[k] = { text: v.text, at: Number(v.at) || 0 };
  if (o.summary && typeof o.summary.text === "string") d.summary = { text: o.summary.text, src: String(o.summary.src ?? ""), style: String(o.summary.style ?? "brief"), at: Number(o.summary.at) || 0 };
  if (o.cards && Array.isArray(o.cards.items)) d.cards = { items: o.cards.items.filter((c) => c && typeof c.q === "string" && typeof c.a === "string"), src: String(o.cards.src ?? ""), at: Number(o.cards.at) || 0 };
  if (o.quiz && Array.isArray(o.quiz.items)) d.quiz = { items: o.quiz.items.filter((q) => q && typeof q.q === "string" && Array.isArray(q.options) && Number.isInteger(q.answer)), src: String(o.quiz.src ?? ""), at: Number(o.quiz.at) || 0 };
  if (Array.isArray(o.chat)) d.chat = o.chat.filter((m): m is ChatMsg => !!m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-60).map((m) => ({ role: m.role, content: m.content }));
  return d;
}
export async function loadAiData(fs: Fs, notePath: string): Promise<AiNoteData> {
  try { return normalizeAiData(JSON.parse(await fs.read(aiPath(notePath)))); } catch { return emptyAi(); }
}
export async function saveAiData(fs: Fs, notePath: string, d: AiNoteData): Promise<void> {
  await fs.mkdir(AI_DIR);
  await fs.write(aiPath(notePath), JSON.stringify(d));
}
export async function copyAi(fs: Fs, from: string, to: string) { try { if (await fs.exists(aiPath(from))) { await fs.mkdir(AI_DIR); await fs.write(aiPath(to), await fs.read(aiPath(from))); } } catch { /* optional */ } }
export async function moveAi(fs: Fs, from: string, to: string) { await copyAi(fs, from, to); try { await fs.remove(aiPath(from)); } catch { /* ignore */ } }
