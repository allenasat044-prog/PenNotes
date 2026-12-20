import { useEffect, useRef, useState } from "react";
import { MAX_PAGES } from "../templates/pages";
import Icon, { hasIcon, type IconName } from "../ui/icons";
import { getPrefs, keyLabel } from "../prefs";
import type { ShapeFill, ShapeKind } from "../vault/types";
import { SHAPES, ROUGHNESS } from "./sketch";
import { allFonts, subscribeFonts } from "../fonts/registry";
import { PEN_STYLES, stylePreview } from "./penStyles";
export type ToolName = "pen" | "highlighter" | "eraser" | "lasso" | "text" | "listen" | "shape" | (string & {}); // plugin tools are "<plugin>:<tool>"
export interface Settings {
  tool: ToolName; penColor: string; penWidth: number; hlColor: string; hlWidth: number;
  eraserMode: "stroke" | "pixel"; eraserSize: number; snap: boolean; textSize: number; textColor: string;
  textFont: string;                      // font id from the library ("" = normal font)
  penStyle: string;                      // pen style for the pen tool ("" = fine pen; see penStyles.ts)
  shape: ShapeKind; shapeFill: ShapeFill; shapeRough: number; // the sketch shape tool (Rough.js)
}
export const DEFAULTS: Settings = { tool: "pen", penColor: "#17202b", penWidth: 4, hlColor: "#ffd43b", hlWidth: 22, eraserMode: "pixel", eraserSize: 14, snap: true, textSize: 22, textColor: "#17202b", textFont: "", penStyle: "", shape: "rect", shapeFill: "none", shapeRough: 1.2 };
export const loadSettings = (): Settings => {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem("pen.settings") || "{}"), tool: "pen" }; } catch { return DEFAULTS; }
};
export const saveSettings = (s: Settings) => { try { localStorage.setItem("pen.settings", JSON.stringify(s)); } catch { /* ignore */ } };

export const PEN_COLORS = ["#17202b", "#2554d6", "#d92d20", "#1f9d55", "#f08c00", "#8a3ffc"];
/** Same six slots for dark paper (dark templates): switching template keeps your pen's slot and swaps the shade. */
export const PEN_COLORS_DARK = ["#f1f3f5", "#74c0fc", "#ff8787", "#8ce99a", "#ffc078", "#d0bfff"];
export function fitPalette(s: Settings, dark: boolean): Settings {
  const from = dark ? PEN_COLORS : PEN_COLORS_DARK, to = dark ? PEN_COLORS_DARK : PEN_COLORS;
  const map = (c: string) => { const i = from.indexOf(c); return i >= 0 ? to[i] : c; };
  const penColor = map(s.penColor), textColor = map(s.textColor);
  return penColor === s.penColor && textColor === s.textColor ? s : { ...s, penColor, textColor };
}
const HL_COLORS = ["#ffd43b", "#69db7c", "#ff8787", "#74c0fc", "#da77f2"];
const PEN_W = [2, 4, 8], HL_W = [14, 22, 34], ER_SIZES = [8, 14, 28], TEXT_SIZES = [16, 22, 32, 48];
const TOOLS: { id: ToolName; label: string; key: string }[] = [
  { id: "pen", label: "Pen", key: "P" }, { id: "highlighter", label: "Highlighter", key: "H" },
  { id: "eraser", label: "Eraser", key: "E" }, { id: "lasso", label: "Select", key: "L" }, { id: "text", label: "Text", key: "T" }, { id: "listen", label: "Listen", key: "A" },
  { id: "shape", label: "Shapes", key: "" },
];

interface Props { s: Settings; patch: (p: Partial<Settings>) => void; canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void; selCount: number; del: () => void; onImage: () => void; hasPdf: boolean; onExport: () => void; dark: boolean; focus: { on: boolean; toggle: () => void };
  rec: { recording: boolean; busy: boolean; toggle: () => void };
  lib: { open: () => void }; onFont: (id: string) => void;
  pagesBtn: { on: boolean; toggle: () => void };                    // page sidebar
  smart: { on: boolean; toggle: () => void };                       // Smart Notes side panel
  convert: { can: boolean; run: (kind: "text" | "math") => void };  // lasso: handwriting to text / math to LaTeX
  tpl: { pages: number; canRemove: boolean; onPick: () => void; onAdd: () => void; onRemove: () => void };
  plugin?: { tools: { id: string; label: string; pluginName: string }[]; buttons: { plugin: string; id: string; label: string; title?: string; pluginName: string }[]; hasCommands: boolean; onButton: (plugin: string, id: string) => void; onCommands: () => void } }

/** Tools in the order of the pill (like Notability): text, select, insert, pen, highlighter, eraser. */
const PILL: (ToolName | "@insert" | "@library")[] = ["text", "lasso", "@library", "@insert", "pen", "highlighter", "eraser", "shape"];
const LABEL: Record<string, string> = Object.fromEntries(TOOLS.map((t) => [t.id, t.label]));

export default function Toolbar({ s, patch, canUndo, canRedo, undo, redo, selCount, del, onImage, onExport, dark, focus, rec, lib, onFont, tpl, plugin, smart, pagesBtn, convert }: Props) {
  const [, bump] = useState(0);
  useEffect(() => subscribeFonts(() => bump((n) => n + 1)), []);
  const hl = s.tool === "highlighter", drawing = s.tool === "pen" || hl;
  const pal = dark ? PEN_COLORS_DARK : PEN_COLORS, colors = hl ? HL_COLORS : pal, color = hl ? s.hlColor : s.penColor;
  const widths = hl ? HL_W : PEN_W, width = hl ? s.hlWidth : s.penWidth;
  const keyOf = (id: string) => { const k = getPrefs().keys[id as "pen"]; return k ? ` (${keyLabel(k)})` : ""; };
  const [menu, setMenu] = useState(false);
  const menuEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const h = (e: PointerEvent) => { if (!menuEl.current?.contains(e.target as Node)) setMenu(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("pointerdown", h, true); window.addEventListener("keydown", k);
    return () => { window.removeEventListener("pointerdown", h, true); window.removeEventListener("keydown", k); };
  }, [menu]);
  const pick = (f: () => void) => () => { setMenu(false); f(); };
  const tool = (id: string) => (
    <button key={id} className="ico" aria-label={LABEL[id]} aria-pressed={s.tool === id} title={`${LABEL[id]}${keyOf(id)}`} onClick={() => patch({ tool: id })}><Icon name={id as IconName} /></button>
  );
  const isLaser = (id: string) => /(^|:)laser/.test(id);
  return (
    <div className="nb-top" role="toolbar" aria-label="Note tools">
      <div className="nb-left">
        <button className="ico" aria-pressed={focus.on} aria-label={focus.on ? "Show the sidebar" : "Hide the sidebar"} title={`${focus.on ? "Show the sidebar and note list again" : "Hide the sidebar and note list so the page fills the window"} (${keyLabel(getPrefs().keys.focus)})`} onClick={focus.toggle}><Icon name="sidebar" /></button>
      </div>
      <div className="nb-center">
        <div className="nb-pill">
          {PILL.map((id) => id === "@insert"
            ? <button key={id} className="ico" aria-label="Insert" title="Insert…: add an image or a PDF (or paste / drag one in)" onClick={onImage}><Icon name="insert" /></button>
            : id === "@library"
              ? <button key={id} className="ico" aria-label="Library" title="Library: fonts and templates (and add your own)" onClick={lib.open}><Icon name="plus" /></button>
              : tool(id))}
          {plugin?.tools.map((t) => (
            <button key={t.id} className={isLaser(t.id) ? "ico" : undefined} aria-label={t.label} aria-pressed={s.tool === t.id} title={`${t.label} (plugin: ${t.pluginName})`} onClick={() => patch({ tool: t.id })}>{isLaser(t.id) ? <Icon name="laser" /> : t.label}</button>
          ))}
          <i className="sep" aria-hidden />
          <button className={`ico${rec.recording ? " rec-on" : ""}`} disabled={rec.busy} aria-pressed={rec.recording} aria-label={rec.recording ? "Stop recording" : "Record audio"} title={rec.recording ? "Stop recording" : "Record audio; your writing is time-stamped so it can be replayed with the sound"} onClick={rec.toggle}><Icon name="mic" /></button>
          {tool("listen")}
          <i className="sep" aria-hidden />
          <button className="ico" disabled={!canUndo} onClick={undo} aria-label="Undo" title="Undo (Ctrl/Cmd+Z)"><Icon name="undo" /></button>
          <button className="ico" disabled={!canRedo} onClick={redo} aria-label="Redo" title="Redo (Ctrl/Cmd+Shift+Z)"><Icon name="redo" /></button>
        </div>
        <div className="nb-sub">
          {drawing && (
            <>
              {!hl && (
                <div className="seg pens" role="group" aria-label="Pen style">
                  {PEN_STYLES.map((p) => (
                    <button key={p.id || "fine"} className="pst" aria-label={p.label} aria-pressed={s.penStyle === p.id} title={`${p.label}: ${p.hint}`} onClick={() => patch({ penStyle: p.id })}>
                      <svg viewBox="0 0 72 24" width="54" height="18" aria-hidden><path d={stylePreview(p.id)} fill="currentColor" /></svg>
                    </button>
                  ))}
                </div>
              )}
              <div className="seg">
                {colors.map((c) => (
                  <button key={c} className="sw" style={{ background: c }} aria-label={`Color ${c}`} aria-pressed={color === c} onClick={() => patch(hl ? { hlColor: c } : { penColor: c })} />
                ))}
              </div>
              <div className="seg">
                {widths.map((w) => (
                  <button key={w} className="wd" aria-label={`Width ${w}`} aria-pressed={width === w} onClick={() => patch(hl ? { hlWidth: w } : { penWidth: w })}>
                    <i style={{ width: Math.max(3, Math.min(20, w * (hl ? 0.55 : 1.8))), height: Math.max(3, Math.min(20, w * (hl ? 0.55 : 1.8))) }} />
                  </button>
                ))}
              </div>
              <button aria-pressed={s.snap} className="toggle" title="Hold still at the end of a stroke to snap it to a straight line or circle" onClick={() => patch({ snap: !s.snap })}>Snap shapes</button>
            </>
          )}
          {s.tool === "eraser" && (
            <>
              <div className="seg">
                <button aria-pressed={s.eraserMode === "pixel"} onClick={() => patch({ eraserMode: "pixel" })}>Part of stroke</button>
                <button aria-pressed={s.eraserMode === "stroke"} onClick={() => patch({ eraserMode: "stroke" })}>Whole stroke</button>
              </div>
              <div className="seg">
                {ER_SIZES.map((z) => (
                  <button key={z} className="wd" aria-label={`Eraser size ${z}`} aria-pressed={s.eraserSize === z} onClick={() => patch({ eraserSize: z })}>
                    <i style={{ width: z * 0.7, height: z * 0.7, background: "transparent", border: "2px solid currentColor" }} />
                  </button>
                ))}
              </div>
            </>
          )}
          {s.tool === "shape" && (
            <>
              <div className="seg" role="group" aria-label="Shape">
                {SHAPES.map((sh) => (<button key={sh.id} className="ico" aria-label={sh.label} title={sh.label} aria-pressed={s.shape === sh.id} onClick={() => patch({ shape: sh.id })}><Icon name={`sh-${sh.id}` as IconName} size={18} /></button>))}
              </div>
              <div className="seg" role="group" aria-label="Fill">
                {([["none", "No fill"], ["hachure", "Hatch"], ["cross-hatch", "Cross"], ["solid", "Solid"]] as [ShapeFill, string][]).map(([v, l]) => (<button key={v} aria-pressed={s.shapeFill === v} onClick={() => patch({ shapeFill: v })}>{l}</button>))}
              </div>
              <div className="seg" role="group" aria-label="Look">
                {ROUGHNESS.map((r) => (<button key={r.v} aria-pressed={s.shapeRough === r.v} onClick={() => patch({ shapeRough: r.v })}>{r.l}</button>))}
              </div>
              <div className="seg">
                {pal.map((c) => (<button key={c} className="sw" style={{ background: c }} aria-label={`Color ${c}`} aria-pressed={s.penColor === c} onClick={() => patch({ penColor: c })} />))}
              </div>
              <div className="seg">
                {PEN_W.map((w) => (<button key={w} className="wd" aria-label={`Width ${w}`} aria-pressed={s.penWidth === w} onClick={() => patch({ penWidth: w })}><i style={{ width: Math.max(3, w * 1.8), height: Math.max(3, w * 1.8) }} /></button>))}
              </div>
            </>
          )}
          {s.tool === "text" && (
            <>
              <select className="font-pick" aria-label="Font" title="Font (add more in the Library)" value={s.textFont} onChange={(e) => onFont(e.target.value)}>
                <option value="">Normal font</option>
                {allFonts().map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              <div className="seg">
                {pal.map((c) => (
                  <button key={c} className="sw" style={{ background: c }} aria-label={`Text color ${c}`} aria-pressed={s.textColor === c} onClick={() => patch({ textColor: c })} />
                ))}
              </div>
              <div className="seg">
                {TEXT_SIZES.map((z) => (
                  <button key={z} aria-label={`Text size ${z}`} aria-pressed={s.textSize === z} onClick={() => patch({ textSize: z })}>{z}</button>
                ))}
              </div>
            </>
          )}
          {s.tool === "listen" && <span className="hint">Tap your writing to hear what was said when you wrote it</span>}
          {s.tool === "lasso" && <button className="ico" disabled={!selCount} onClick={del} aria-label="Delete selection" title="Delete the selection (Delete, Backspace or Cmd/Ctrl+X)"><Icon name="trash" />{selCount ? <span className="ico-count">{selCount}</span> : null}</button>}
          {s.tool === "lasso" && <button className="ico" disabled={!convert.can} onClick={() => convert.run("text")} aria-label="Handwriting to text" title="Turn the selected handwriting into typed text (AI)"><Icon name="convertText" /></button>}
          {s.tool === "lasso" && <button className="ico" disabled={!convert.can} onClick={() => convert.run("math")} aria-label="Math to LaTeX" title="Turn the selected handwritten maths into LaTeX (AI)"><Icon name="mathSigma" /></button>}
        </div>
      </div>
      <div className="nb-right">
        {tpl.pages > 0 && <button className="ico" onClick={tpl.onAdd} disabled={tpl.pages >= MAX_PAGES} aria-label="Add page" title="Add another page at the end"><Icon name="pageAdd" /></button>}
        <button className="ico" onClick={tpl.onPick} aria-label="Template" title="Template…: choose the page for this note (lined, grid, legal pad, your own) or go back to the unlimited canvas"><Icon name="template" /></button>
        <button className={`ico${pagesBtn.on ? " on" : ""}`} aria-pressed={pagesBtn.on} onClick={pagesBtn.toggle} aria-label="Pages" title="Pages: previews of every page, with add, copy, cut, duplicate, clear, delete, move and bookmarks"><Icon name="pages" /></button>
        <button className={`ico${smart.on ? " on" : ""}`} aria-pressed={smart.on} onClick={smart.toggle} aria-label="Smart Notes" title="Smart Notes: summary, flashcards, quiz, chat with your notes, audio transcripts"><Icon name="sparkle" /></button>
        <button className="ico" onClick={onExport} aria-label="Export" title="Export…: save this note as a PNG image or a PDF"><Icon name="export" /></button>
        <div className="nb-menu" ref={menuEl}>
          <button className="ico" aria-haspopup="menu" aria-expanded={menu} aria-label="More" title="More" onClick={() => setMenu((m) => !m)}><Icon name="more" /></button>
          {menu && (
            <div className="nb-menu-pop" role="menu">
              <button role="menuitem" onClick={pick(focus.toggle)}><Icon name="sidebar" size={18} />{focus.on ? "Show sidebar" : "Hide sidebar"}</button>
              {tpl.pages > 0 && <button role="menuitem" disabled={tpl.pages >= MAX_PAGES} onClick={pick(tpl.onAdd)}><Icon name="pageAdd" size={18} />Add page</button>}
              {tpl.canRemove && <button role="menuitem" onClick={pick(tpl.onRemove)}><Icon name="pageRemove" size={18} />Remove last page</button>}
              {plugin?.buttons.map((b) => <button role="menuitem" key={b.plugin + b.id} title={b.title ?? `${b.label} (plugin: ${b.pluginName})`} onClick={pick(() => plugin.onButton(b.plugin, b.id))}><Icon name="plus" size={18} />{b.label}</button>)}
              {plugin?.hasCommands && <button role="menuitem" onClick={pick(plugin.onCommands)}><Icon name="gear" size={18} />Commands…</button>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
