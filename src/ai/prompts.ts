/** What we ask the AI, and how we read the answers. Kept in one place so the wording is easy to tune. */
export type SummaryStyle = "brief" | "key" | "study";
export const SUMMARY_STYLES: { id: SummaryStyle; label: string }[] = [{ id: "brief", label: "Brief" }, { id: "key", label: "Key points" }, { id: "study", label: "Study guide" }];

const LANG = "Write in the same language as the notes.";
const MATH = "Write maths in LaTeX between single dollar signs, for example $x^2 + y^2 = r^2$.";

export const SUMMARY_SYSTEM = "You are a careful study assistant. You summarise a student's notes. Use only what is in the notes; never invent facts. " + LANG + " " + MATH + " Use plain Markdown: short headings (## ), bullet lists (- ), **bold** for key terms.";
export function summaryPrompt(note: string, style: SummaryStyle): string {
  const how = style === "brief" ? "Write a brief summary: 5 to 8 bullet points that capture the main ideas."
    : style === "key" ? "Write the key points grouped under short headings, then a section “Key terms” with one line per term."
    : "Write a study guide: headings for each topic, bullet points, definitions of key terms, formulas, and at the end 3 review questions (questions only).";
  return `${how}\n\n<notes>\n${note}\n</notes>`;
}

export const CARDS_SYSTEM = "You make flashcards from a student's notes. Use only what is in the notes. " + LANG + " " + MATH + " Reply with JSON only, no other text.";
export function cardsPrompt(note: string, n: number): string {
  return `Make up to ${n} flashcards that test the most important facts, definitions and ideas. Each card has a short question "q" and a short, complete answer "a". Reply with exactly this JSON shape:\n{"cards":[{"q":"...","a":"..."}]}\n\n<notes>\n${note}\n</notes>`;
}

export const QUIZ_SYSTEM = "You write multiple-choice quizzes from a student's notes. Use only what is in the notes. Exactly one option is correct; the wrong options must be plausible. " + LANG + " " + MATH + " Reply with JSON only, no other text.";
export function quizPrompt(note: string, n: number): string {
  return `Write ${n} multiple-choice questions (4 options each). "answer" is the zero-based index of the correct option. "explain" is one or two sentences saying why. Reply with exactly this JSON shape:\n{"questions":[{"q":"...","options":["...","...","...","..."],"answer":0,"explain":"..."}]}\n\n<notes>\n${note}\n</notes>`;
}

export function chatSystem(note: string): string {
  return "You are a friendly tutor helping a student understand their own notes. Answer using the notes below. If the answer is not in the notes, say so, then help from general knowledge and make clear which part is not from the notes. Keep answers clear and not too long. " + LANG + " " + MATH + " Use plain Markdown.\n\n<notes>\n" + (note || "(The notes are empty so far.)") + "\n</notes>";
}

export const OCR_SYSTEM = "You read handwriting from pictures. You reply with the text only: no comments, no code fences.";
export const OCR_PROMPT = "Transcribe the handwriting in this picture exactly. Keep line breaks. Write maths in LaTeX between single dollar signs. If a word is unreadable write [?]. If there is no writing, reply with nothing.";
export const OCR_CONTINUE = "These pictures are consecutive parts of one page, top to bottom. Transcribe all of them in order as one text, without repeating anything.";
export const MATH_SYSTEM = "You convert handwritten mathematics into LaTeX. You reply with the LaTeX only: no dollar signs, no code fences, no explanation.";
export const MATH_PROMPT = "Convert the handwritten mathematics in this picture to LaTeX. If there are several lines, separate them with \\\\ and use the aligned environment only if they are clearly aligned. Reply with the LaTeX only.";

// ---- reading the answers ----
/** The JSON object or array inside a reply, even if it is wrapped in a code fence or has chatter around it. */
export function extractJson(text: string): unknown {
  const t = text.replace(/```(?:json)?/gi, "").trim();
  const starts = [t.indexOf("{"), t.indexOf("[")].filter((i) => i >= 0);
  if (!starts.length) throw new Error("The AI did not answer in the expected format. Try again.");
  const a = Math.min(...starts), open = t[a], close = open === "{" ? "}" : "]", b = t.lastIndexOf(close);
  if (b <= a) throw new Error("The AI's answer was cut off. Try again.");
  try { return JSON.parse(t.slice(a, b + 1)); } catch { throw new Error("The AI's answer could not be read. Try again."); }
}
const s = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
export interface Card { q: string; a: string }
export function parseCards(text: string): Card[] {
  const j = extractJson(text) as { cards?: unknown } | unknown[];
  const list = Array.isArray(j) ? j : Array.isArray((j as { cards?: unknown }).cards) ? ((j as { cards: unknown[] }).cards) : [];
  const out = list.map((c) => { const o = c as Record<string, unknown>; return { q: s(o.q ?? o.question ?? o.front), a: s(o.a ?? o.answer ?? o.back) }; }).filter((c) => c.q && c.a);
  if (!out.length) throw new Error("No flashcards came back. Try again, or add more to your notes first.");
  return out;
}
export interface Question { q: string; options: string[]; answer: number; explain: string }
export function parseQuiz(text: string): Question[] {
  const j = extractJson(text) as { questions?: unknown } | unknown[];
  const list = Array.isArray(j) ? j : Array.isArray((j as { questions?: unknown }).questions) ? ((j as { questions: unknown[] }).questions) : [];
  const out: Question[] = [];
  for (const it of list) {
    const o = it as Record<string, unknown>, options = Array.isArray(o.options) ? o.options.map(s).filter(Boolean) : [];
    if (options.length < 2 || options.length > 6) continue;
    let ans = o.answer; // a number, a letter (B), or the text of the right option
    let idx = typeof ans === "number" ? ans : typeof ans === "string" && /^[A-Fa-f]$/.test(ans.trim()) ? ans.trim().toUpperCase().charCodeAt(0) - 65 : options.findIndex((x) => x === s(ans));
    if (typeof ans === "string" && /^\d+$/.test(ans.trim())) idx = Number(ans.trim());
    if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) continue;
    const q = s(o.q ?? o.question);
    if (q) out.push({ q, options, answer: idx, explain: s(o.explain ?? o.explanation) });
  }
  if (!out.length) throw new Error("No quiz questions came back. Try again, or add more to your notes first.");
  return out;
}
/** LaTeX from a reply: no code fences, no $ or \[ \] around it. */
export function cleanLatex(text: string): string {
  let t = text.trim().replace(/^```(?:latex|tex)?\s*/i, "").replace(/\s*```$/, "").trim();
  t = t.replace(/^\$\$([\s\S]*)\$\$$/, "$1").replace(/^\$([\s\S]*)\$$/, "$1").replace(/^\\\[([\s\S]*)\\\]$/, "$1").replace(/^\\\(([\s\S]*)\\\)$/, "$1");
  return t.trim();
}
/** Handwriting text from a reply: no code fences, no "Here is the transcription:" lead-in. */
export function cleanOcr(text: string): string {
  return text.trim().replace(/^```[a-z]*\s*/i, "").replace(/\s*```$/, "").replace(/^(here(?:'s| is)[^\n:]*:)\s*\n?/i, "").trim();
}
