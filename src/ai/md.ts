/** A small, safe Markdown reader for what the AI writes: headings, lists, bold, italic, code and $maths$. It produces data, never HTML. */
export type Inline = { t: "text" | "b" | "i" | "code" | "math"; s: string };
export type Block =
  | { t: "h"; level: number; inline: Inline[] }
  | { t: "p"; inline: Inline[] }
  | { t: "ul"; items: Inline[][] }
  | { t: "ol"; items: Inline[][] }
  | { t: "math"; s: string }
  | { t: "code"; s: string };

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\$([^$\n]+?)\$|\*\*([^*\n]+?)\*\*|`([^`\n]+?)`|(?<![*\w])\*([^*\n]+?)\*(?![*\w])/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ t: "text", s: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: "math", s: m[1] });
    else if (m[2] !== undefined) out.push({ t: "b", s: m[2] });
    else if (m[3] !== undefined) out.push({ t: "code", s: m[3] });
    else out.push({ t: "i", s: m[4] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: "text", s: text.slice(last) });
  return out;
}
export function parseMd(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n"), out: Block[] = [];
  let para: string[] = [], list: (Block & { items: Inline[][] }) | null = null;
  const flushP = () => { if (para.length) { out.push({ t: "p", inline: parseInline(para.join(" ")) }); para = []; } };
  const flushL = () => { if (list) { out.push(list); list = null; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], t = line.trim();
    if (t.startsWith("```")) { flushP(); flushL(); const body: string[] = []; for (i++; i < lines.length && !lines[i].trim().startsWith("```"); i++) body.push(lines[i]); out.push({ t: "code", s: body.join("\n") }); continue; }
    if (t === "$$" || /^\$\$[^$]+\$\$$/.test(t)) { flushP(); flushL(); if (t === "$$") { const body: string[] = []; for (i++; i < lines.length && lines[i].trim() !== "$$"; i++) body.push(lines[i]); out.push({ t: "math", s: body.join("\n").trim() }); } else out.push({ t: "math", s: t.slice(2, -2).trim() }); continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(t);
    if (h) { flushP(); flushL(); out.push({ t: "h", level: h[1].length, inline: parseInline(h[2]) }); continue; }
    const ul = /^[-*•]\s+(.*)$/.exec(t), ol = /^\d+[.)]\s+(.*)$/.exec(t);
    if (ul || ol) { flushP(); const kind = ul ? "ul" : "ol"; if (!list || list.t !== kind) { flushL(); list = { t: kind, items: [] } as Block & { items: Inline[][] }; } list.items.push(parseInline((ul ?? ol)![1])); continue; }
    if (!t) { flushP(); flushL(); continue; }
    flushL(); para.push(t);
  }
  flushP(); flushL();
  return out;
}
