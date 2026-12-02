import type { NoteMeta } from "./library";

/** Lower-case and strip accents so "cafe" finds "Café". */
export const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export type Seg = { t: string; hit?: boolean };
export interface Hit { note: NoteMeta; score: number; where: ("title" | "tag" | "folder" | "text")[]; title: Seg[]; snippet: Seg[] }

/** Split `text` into segments, marking every occurrence of any token. (Accent-insensitive; positions assume normalisation keeps the length.) */
export function highlight(text: string, tokens: string[]): Seg[] {
  if (!tokens.length) return [{ t: text }];
  const n = norm(text);
  if (n.length !== text.length) return [{ t: text }];
  const marks = new Uint8Array(text.length);
  for (const tok of tokens) for (let i = n.indexOf(tok); i >= 0; i = n.indexOf(tok, i + tok.length)) marks.fill(1, i, i + tok.length);
  const out: Seg[] = [];
  for (let i = 0; i < text.length;) { let j = i; while (j < text.length && marks[j] === marks[i]) j++; out.push({ t: text.slice(i, j), hit: !!marks[i] }); i = j; }
  return out;
}

const SNIP = 70;
function snippet(text: string, tokens: string[]): Seg[] {
  const n = norm(text);
  if (n.length !== text.length) return [{ t: text.slice(0, SNIP * 2) }];
  let at = -1;
  for (const tok of tokens) { const i = n.indexOf(tok); if (i >= 0 && (at < 0 || i < at)) at = i; }
  if (at < 0) return [];
  const a = Math.max(0, at - SNIP / 2), b = Math.min(text.length, at + SNIP * 1.5);
  const raw = text.slice(a, b).replace(/\s+/g, " ");
  const segs = highlight(raw, tokens);
  if (a > 0) segs.unshift({ t: "…" });
  if (b < text.length) segs.push({ t: "…" });
  return segs;
}

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

/** Every word of the query must appear somewhere in title / folder / tags / typed text. Title > tag > folder > text. */
export function search(notes: Iterable<NoteMeta>, query: string, limit = 200): Hit[] {
  const tokens = norm(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const hits: Hit[] = [];
  for (const note of notes) {
    const title = norm(note.title), folder = norm(dirOf(note.path)), tags = note.tags.map(norm), text = norm(note.text);
    let score = 0; const where = new Set<Hit["where"][number]>(); let ok = true;
    for (const t of tokens) {
      let s = 0;
      if (title.includes(t)) { s += title.startsWith(t) || title.includes(" " + t) ? 15 : 10; where.add("title"); }
      const tg = tags.find((x) => x === t) ? 8 : tags.some((x) => x.includes(t)) ? 4 : 0;
      if (tg) { s += tg; where.add("tag"); }
      if (folder.includes(t)) { s += 3; where.add("folder"); }
      const ti = text.indexOf(t);
      if (ti >= 0) { let c = 1; for (let i = text.indexOf(t, ti + t.length); i >= 0 && c < 6; i = text.indexOf(t, i + t.length)) c++; s += 1 + c * 0.2; where.add("text"); }
      if (!s) { ok = false; break; }
      score += s;
    }
    if (!ok) continue;
    if (note.favorite) score += 0.5;
    hits.push({ note, score, where: [...where], title: highlight(note.title, tokens), snippet: where.has("text") ? snippet(note.text, tokens) : [] });
  }
  hits.sort((a, b) => b.score - a.score || b.note.updatedAt - a.note.updatedAt);
  return hits.slice(0, limit);
}
