import { useEffect, useState } from "react";
import { DEFAULT_KEYS, HOLD_CHOICES, KEY_ACTIONS, PALM_CHOICES, STABILIZER_CHOICES, getPrefs, keyLabel, rebind, resetPrefs, setPrefs, subscribePrefs, type Curve, type KeyAction, type Theme } from "../prefs";
import { allTemplates, groupNames, subscribeTemplates } from "../templates/catalog";
import UpdateSection from "./UpdateSection";
import { PenPad } from "./PenPad";
import { AiSettings } from "./AiSettings";
import TemplatesSection from "./TemplatesSection";
import type { UpdateInfo } from "../update";

const Seg = <T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; label: string }) => (
  <div className="seg" role="group" aria-label={label}>{options.map((o) => <button key={String(o.v)} aria-pressed={value === o.v} onClick={() => onChange(o.v)}>{o.l}</button>)}</div>
);

/** Settings page (sidebar > Settings…). Everything here is saved on this computer and applies immediately. */
export default function SettingsView({ confirm, ask, checkNow = 0, onUpdateInfo = () => {} }: { confirm: (title: string, body: string, ok?: string) => Promise<boolean>; ask: (title: string, value?: string, ok?: string) => Promise<string | null>; checkNow?: number; onUpdateInfo?: (i: UpdateInfo | null) => void }) {
  const [, tick] = useState(0);
  useEffect(() => subscribePrefs(() => tick((n) => n + 1)), []);
  useEffect(() => subscribeTemplates(() => tick((n) => n + 1)), []);
  const [capturing, setCapturing] = useState<KeyAction | null>(null);
  const [keyMsg, setKeyMsg] = useState("");
  const p = getPrefs();

  useEffect(() => {
    if (!capturing) return;
    const h = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.code === "Escape") { setCapturing(null); setKeyMsg(""); return; }
      const r = rebind(getPrefs().keys, capturing, e.code);
      if (!r.ok) { setKeyMsg(r.error); return; }
      setPrefs({ keys: r.keys }); setCapturing(null); setKeyMsg("");
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [capturing]);

  return (
    <div className="settings">
      <h2>Settings</h2>
      <p className="lead">Saved on this computer. Changes apply straight away.</p>

      <section aria-labelledby="s-look">
        <h3 id="s-look">Appearance</h3>
        <div className="set-row"><div className="lbl">Theme<small>The page paper keeps its own colour; this changes the app around it.</small></div>
          <Seg<Theme> label="Theme" value={p.theme} onChange={(theme) => setPrefs({ theme })} options={[{ v: "system", l: "System" }, { v: "light", l: "Light" }, { v: "dark", l: "Dark" }]} /></div>
      </section>

      <section aria-labelledby="s-ai">
        <h3 id="s-ai">Smart Notes (AI)</h3>
        <AiSettings />
      </section>
      <section aria-labelledby="s-pen">
        <h3 id="s-pen">Pen and touch</h3>
        <div className="set-row"><div className="lbl">Pressure feel<small>Soft: a light touch already writes thick. Firm: you press harder for thick lines. Pen only.</small></div>
          <Seg<Curve> label="Pressure feel" value={p.pressureCurve} onChange={(pressureCurve) => setPrefs({ pressureCurve })} options={[{ v: "soft", l: "Soft" }, { v: "normal", l: "Normal" }, { v: "firm", l: "Firm" }]} /></div>
        <div className="set-row col"><div className="lbl">Pen test pad<small>Scribble here, pressing lightly and then as hard as you can. “Use as my hardest press” teaches the app your pen's real maximum, so one firm press gives the thickest line.</small></div>
          <PenPad p={p} /></div>
        <div className="set-row"><div className="lbl">Stabilizer<small>Smooths hand shake while keeping fast strokes responsive. Higher = smoother but a little slower to follow the pen.</small></div>
          <Seg<number> label="Stabilizer" value={p.stabilizer} onChange={(stabilizer) => setPrefs({ stabilizer })} options={STABILIZER_CHOICES} /></div>
        <div className="set-row"><div className="lbl">Less lag<small>Draws the line a few samples ahead of the pen while you write (only with the stabilizer off). Pen only.</small></div>
          <Seg<string> label="Less lag" value={p.predictInk ? "on" : "off"} onChange={(v) => setPrefs({ predictInk: v === "on" })} options={[{ v: "off", l: "Off" }, { v: "on", l: "On" }]} /></div>
        <div className="set-row"><div className="lbl">Scroll to add pages<small>On a page-template note, scrolling on past the last page (once it has writing on it) adds a new page.</small></div>
          <Seg<string> label="Scroll to add pages" value={p.autoAddPage ? "on" : "off"} onChange={(v) => setPrefs({ autoAddPage: v === "on" })} options={[{ v: "off", l: "Off" }, { v: "on", l: "On" }]} /></div>
        <div className="set-row"><div className="lbl">Pencil tilt shading<small>The Pencil writes wider when you hold the pen flat, like shading with the side of a pencil. Needs a pen that reports tilt.</small></div>
          <Seg<string> label="Pencil tilt shading" value={p.tiltShading ? "on" : "off"} onChange={(v) => setPrefs({ tiltShading: v === "on" })} options={[{ v: "off", l: "Off" }, { v: "on", l: "On" }]} /></div>
        <div className="set-row"><div className="lbl">Finger writes<small>One finger writes with the Pen or Highlighter; two fingers still move and zoom the page. Off: fingers only move and zoom.</small></div>
          <Seg<string> label="Finger writes" value={p.fingerDraws ? "on" : "off"} onChange={(v) => setPrefs({ fingerDraws: v === "on" })} options={[{ v: "off", l: "Off" }, { v: "on", l: "On" }]} /></div>
        <div className="set-row"><div className="lbl">Palm rejection<small>How long touch is ignored after the pen was near the screen.</small></div>
          <Seg<number> label="Palm rejection" value={p.palmMs} onChange={(palmMs) => setPrefs({ palmMs })} options={PALM_CHOICES} /></div>
        <div className="set-row"><div className="lbl">Hold to snap<small>How long to hold still at the end of a stroke to straighten it into a line or circle (when Snap shapes is on).</small></div>
          <Seg<number> label="Hold to snap" value={p.holdMs} onChange={(holdMs) => setPrefs({ holdMs })} options={HOLD_CHOICES} /></div>
      </section>

      <section aria-labelledby="s-new">
        <h3 id="s-new">New notes</h3>
        <div className="set-row"><div className="lbl">Page for a new note<small>“Ask each time” shows the template picker when you press New note.</small></div>
          <select aria-label="Page for a new note" value={p.defaultTemplate} onChange={(e) => setPrefs({ defaultTemplate: e.target.value })}>
            <option value="ask">Ask each time</option>
            <option value="">Blank, unlimited canvas</option>
            {groupNames().map((g) => <optgroup key={g} label={g}>{allTemplates().filter((t) => t.group === g).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}
          </select></div>
      </section>

      <section aria-labelledby="s-keys">
        <h3 id="s-keys">Keyboard shortcuts</h3>
        {KEY_ACTIONS.map((a) => (
          <div className="set-row" key={a.id}>
            <div className="lbl">{a.label}</div>
            <span className={`keycap${capturing === a.id ? " wait" : ""}`}>{capturing === a.id ? "press a key…" : p.keys[a.id] ? keyLabel(p.keys[a.id]) : "none"}</span>
            <button onClick={() => { setKeyMsg(""); setCapturing(capturing === a.id ? null : a.id); }}>{capturing === a.id ? "Cancel" : "Change"}</button>
          </div>
        ))}
        {keyMsg && <p className="error" role="alert">{keyMsg}</p>}
        <p className="notice">Letters and numbers only. Fixed keys: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y redo, Delete removes the selection, Esc clears it, Space+drag pans, Ctrl/Cmd+K search.</p>
        <button onClick={() => setPrefs({ keys: { ...DEFAULT_KEYS } })}>Reset shortcuts</button>
      </section>

      <TemplatesSection confirm={confirm} ask={ask} />

      <UpdateSection checkNow={checkNow} onInfo={onUpdateInfo} />

      <section>
        <h3>Reset</h3>
        <button onClick={async () => { if (await confirm("Reset all settings?", "Theme, pen and touch options, the new-note page and shortcuts go back to their defaults. Your notes are not touched.", "Reset")) resetPrefs(); }}>Reset all settings…</button>
      </section>
    </div>
  );
}
