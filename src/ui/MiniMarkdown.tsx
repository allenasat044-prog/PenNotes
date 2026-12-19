import { parseMd, type Inline } from "../ai/md";
import { Tex } from "./Tex";

const Inl = ({ parts }: { parts: Inline[] }) => (
  <>{parts.map((p, i) => p.t === "b" ? <strong key={i}>{p.s}</strong> : p.t === "i" ? <em key={i}>{p.s}</em> : p.t === "code" ? <code key={i}>{p.s}</code> : p.t === "math" ? <Tex key={i} s={p.s} /> : <span key={i}>{p.s}</span>)}</>
);
/** The AI's Markdown (headings, lists, bold, code, maths) as React elements. */
export default function MiniMarkdown({ text }: { text: string }) {
  return (
    <div className="md">
      {parseMd(text).map((b, i) =>
        b.t === "h" ? <div key={i} className={`md-h md-h${b.level}`}><Inl parts={b.inline} /></div>
        : b.t === "p" ? <p key={i}><Inl parts={b.inline} /></p>
        : b.t === "ul" || b.t === "ol" ? (b.t === "ul" ? <ul key={i}>{b.items.map((it, j) => <li key={j}><Inl parts={it} /></li>)}</ul> : <ol key={i}>{b.items.map((it, j) => <li key={j}><Inl parts={it} /></li>)}</ol>)
        : b.t === "math" ? <div key={i} className="md-math"><Tex s={b.s} display /></div>
        : <pre key={i}><code>{b.s}</code></pre>)}
    </div>
  );
}
