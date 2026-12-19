import katex from "katex";
import "katex/dist/katex.min.css";

/** A formula drawn with KaTeX. The input is LaTeX; the output is KaTeX's own markup (it never passes through raw HTML from the AI). */
export function Tex({ s, display = false }: { s: string; display?: boolean }) {
  let html = "";
  try { html = katex.renderToString(s, { displayMode: display, throwOnError: false, trust: false, strict: "ignore", output: "html" }); }
  catch { html = ""; }
  if (!html) return <code>{s}</code>;
  return <span className={display ? "tex block" : "tex"} dangerouslySetInnerHTML={{ __html: html }} />;
}
