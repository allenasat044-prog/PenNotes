import { useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import type { ImageItem, Item, PageSetup, PdfPageItem, Recording, Stroke, TextItem, View } from "../vault/types";
import type { AudioService } from "../vault/audio";
import type { PluginHost } from "../plugins/host";
import { drawOverlay } from "../plugins/overlay";
import type { PointerEvt } from "../plugins/types";
import AudioBar from "./AudioBar";
import { nearestPointTime, offsetMs, recordingAt, type Replay } from "./replay";
import type { PdfStore } from "../vault/pdf";
import { browserDeps, saveFile } from "../export/browserDeps";
import { contentBounds, pngScale, renderPng } from "../export/pngExport";
import type { Op } from "../vault/noteStore";
import type { MediaStore } from "../vault/media";
import { applyCamera, clampZoom, clear, fitCamera, paintBase, paintStroke, toWorld, type Camera, type PagesDraw } from "./render";
import { DEFAULT_TEMPLATE, templateOf } from "../templates/catalog";
import { artBitmap, artBytes } from "../templates/artwork";
import { MAX_PAGES, PAGE_H, PAGE_W, clampCamera, clampPoints, clampTo, fitPageCamera, inside, nearestPage, pageAt, pageRect, pageRects, pagesBounds, placeInPages, shiftInto } from "../templates/pages";
import { StrokeIndex } from "./spatial";
import { intersects, strokeBounds, type Rect } from "./bounds";
import { eraseSplit, strokeHit, transformStroke } from "./edit";
import { hitItem, itemBounds, paintItem, transformItem, type ItemLayer } from "./items";
import { composeOps, itemMostlyInside, splitByLasso } from "./lassoSplit";
import Icon from "../ui/icons";
import LibraryDialog, { type LibraryTab } from "../ui/LibraryDialog";
import { styledWidth } from "./penStyles";
import { ensureFonts, familyFor, subscribeFonts } from "../fonts/registry";
import type { ShapeItem, StrokePoint } from "../vault/types";
import { THUMB_W } from "../vault/thumbs";
import { recognize } from "./shapes";
import Toolbar, { fitPalette, loadSettings, saveSettings, type Settings, type ToolName } from "./Toolbar";
import { registerEditor, registerPreFlush } from "../flushRegistry";
import { getPrefs, isDarkTheme, KEY_ACTIONS } from "../prefs";
import { StrokeInput, tiltFactor } from "./penInput";
import { OVER_GAP_MS, newOver, pushOver } from "../ai/overscroll";
import { chatReady, getAi } from "../ai/config";
import SmartPanel from "../ui/SmartPanel";
import PagesPanel from "../ui/PagesPanel";
import { assignToPages, layoutAdd, layoutClear, layoutDelete, layoutDuplicate, layoutMove, layoutPaste, pageSig, pageText, relayout, toClip, toggleBookmark, type ClipPage, type PageAction, type Src } from "./pageOps";
import ConvertDialog, { type ConvertKind } from "../ui/ConvertDialog";
import type { VaultAdapter } from "../vault/adapter";

/** What Copy / Cut put aside (shared by all notes, so you can paste into another note). */
let clipboard: { id: string; strokes: Stroke[]; items: Item[]; n: number } | null = null;
/** Pages copied or cut in the page sidebar (kept while the app is open, so they can be pasted into another note). */
let pageClipboard: ClipPage[] | null = null;
const CLIP = "pennotes-clip:";
const MAX_HIST = 300, ACCENT = "#2554d6";
const r2 = (n: number) => Math.round(n * 100) / 100;
type Pt = { x: number; y: number };
interface Edit { id: string; x: number; y: number; w: number; size: number; color: string; text: string; font?: string; orig: TextItem | null }
type Drag = { id: number; kind: "move" | "scale"; start: Pt; ax: number; ay: number; hx: number; hy: number; dx: number; dy: number; k: number };

/** Input model: pen & mouse use the active tool. Fingers pan (1) / pinch-zoom (2), ignored while a pen is near.
 *  Space+drag or middle mouse pans. Wheel pans; Ctrl/Cmd+wheel zooms. Pen eraser end = eraser. */
export default function InkCanvas({ initial, initialItems, recordings, audio, media, pdfs, exportName, choose, confirm, pickTemplate, setup: initialSetup, onSetup, plugins, onThumb, view, onOp, onRec, onView, onError, onNotice, fs, notePath }: { initial: Stroke[]; initialItems: Item[]; recordings: Recording[]; audio: AudioService; media: MediaStore; pdfs: PdfStore; exportName: string; choose: (title: string, options: { value: string; label: string }[], ok?: string) => Promise<string | null>; confirm: (title: string, body: string, ok?: string) => Promise<boolean>; pickTemplate: (title: string, current: string, ok?: string, blank?: boolean) => Promise<string | null>; setup: PageSetup | null; onSetup: (s: PageSetup | null) => void; plugins: PluginHost; onThumb?: (png: Uint8Array) => void; view?: View; onOp: (op: Op) => void; onRec: (c: { add?: Recording[]; remove?: string[] }) => void; onView: (v: View) => void; onError: (m: string) => void; onNotice: (m: string) => void; fs: VaultAdapter; notePath: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const baseEl = useRef<HTMLCanvasElement>(null);
  const liveEl = useRef<HTMLCanvasElement>(null);
  const onOpRef = useRef(onOp); onOpRef.current = onOp;
  const onViewRef = useRef(onView); onViewRef.current = onView;
  const index = useRef<StrokeIndex>(null!);
  if (!index.current) { index.current = new StrokeIndex(); for (const st of initial) index.current.add(st); }
  const items = useRef<Map<string, Item>>(null!);
  if (!items.current) items.current = new Map(initialItems.map((i) => [i.id, i]));
  const hiddenItems = useRef<Set<Item> | null>(null);
  const imgs = useRef(new Map<string, ImageBitmap | null>());
  const [editing, setEditing] = useState<Edit | null>(null);
  const editRef = useRef<Edit | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileEl = useRef<HTMLInputElement>(null);
  const [, setTick] = useState(0);
  const [recs, setRecs] = useState<Recording[]>(recordings);
  const recsRef = useRef(recs); recsRef.current = recs;
  const loop = useRef(0);
  const plug = useRef<{ id: number; tool: string } | null>(null);   // a plugin pen tool is being dragged
  const plugMove = useRef<{ raf: number; tool: string; ev: PointerEvt | null }>({ raf: 0, tool: "", ev: null });
  const [, setPlugVer] = useState(0);
  const cam = useRef<Camera>(view ?? { x: 0, y: 0, zoom: 1 });
  const needFit = useRef(!view && (initial.length > 0 || !!initialSetup));
  const viewTimer = useRef<number>();
  const perf = useRef(false);
  const statEl = useRef<HTMLSpanElement>(null);
  const [showPerf, setShowPerf] = useState(false);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const raf = useRef({ base: 0, live: 0 });
  const [zoomPct, setZoomPct] = useState(Math.round((view?.zoom ?? 1) * 100));

  // template pages (null = the unlimited canvas)
  const [setup, setSetup] = useState<PageSetup | null>(initialSetup);
  const SU = useRef(setup); SU.current = setup;
  const [pageIdx, setPageIdx] = useState(0); // which page is in the middle of the view (page navigator)
  const [, audioTick] = useState(0);
  useEffect(() => audio.subscribe(() => audioTick((n) => n + 1)), [audio]); // the mic button follows the recorder
  const dark = !!setup && templateOf(setup.t).dark;
  const arts = useRef(new Map<string, ImageBitmap | null>());
  const getArt = (id: string): ImageBitmap | null => {
    if (arts.current.has(id)) return arts.current.get(id) ?? null;
    arts.current.set(id, null);
    artBitmap(id).then((b) => { arts.current.set(id, b); scheduleBase(); }).catch(() => { /* stays on the plain paper colour */ });
    return null;
  };
  const deskColor = () => (isDarkTheme() ? "#14181d" : "#d5dae1");
  const pagesDraw = (): PagesDraw | null => { const su = SU.current; return su ? { rects: pageRects(su), art: () => getArt(su.t), paper: templateOf(su.t).paper, desk: deskColor() } : null; };

  // full-screen writing: a body class hides the sidebar and the note title bar (see styles.css)
  const [focus, setFocus] = useState(false);
  const focusRef = useRef<() => void>(() => {});
  focusRef.current = () => setFocus((f) => !f);
  useEffect(() => {
    document.body.classList.toggle("focus-mode", focus);
    const id = window.setTimeout(() => { if (SU.current) fit(false); }, 60); // the canvas has just resized: show a template page at the new width
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  useEffect(() => () => document.body.classList.remove("focus-mode"), []);

  // tools / settings
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const S = useRef(settings); S.current = settings;
  // pointer state
  const place = useRef<{ id: number; start: Pt; cur: Pt; seed: number; rect?: Rect } | null>(null); // dragging out a sketch shape
  const cur = useRef<{ id: number; stroke: Stroke; start: number; input: StrokeInput; pred: StrokePoint[]; snapped?: boolean; rect?: Rect; finger?: boolean } | null>(null);
  const erase = useRef<{ id: number; last: Pt; r: number; mode: "stroke" | "pixel"; removed: Stroke[]; added: Set<Stroke> } | null>(null);
  const lasso = useRef<{ id: number; pts: Pt[] } | null>(null);
  const drag = useRef<Drag | null>(null);
  const hidden = useRef<Set<Stroke> | null>(null);
  const selRef = useRef<{ strokes: Stroke[]; items: Item[]; box: Rect } | null>(null);
  const splitOp = useRef<Op | null>(null); // strokes cut by the lasso, kept apart while selected; undone again if you drop the selection without doing anything
  const [selCount, setSelCount] = useState(0);
  const [pagesOpen, setPagesOpen] = useState(false), [clipN, setClipN] = useState(pageClipboard?.length ?? 0);
  const [smartOpen, setSmartOpen] = useState(false), [conv, setConv] = useState<{ kind: ConvertKind; strokes: Stroke[]; box: Rect } | null>(null);
  const over = useRef(newOver()), overTimer = useRef<number>(), [overPct, setOverPct] = useState(0);
  const hover = useRef<Pt | null>(null);
  const hold = useRef<{ ax: number; ay: number; timer: number } | null>(null);
  const touches = useRef(new Map<number, Pt>());
  const pinch = useRef<{ dist: number; mid: Pt } | null>(null);
  const pan = useRef<{ id: number; last: Pt } | null>(null);
  const lastPen = useRef(-1e9);
  const space = useRef(false);
  // history
  const hist = useRef<{ u: Op[]; r: Op[] }>({ u: [], r: [] });
  const [ver, setVer] = useState(0); // changes whenever the content changes (re-renders things that depend on it)
  const api = useRef<{ undo(): void; redo(): void; del(): void; selectAll(): void; copy(): void; cut(): void; dropSelection(): void; tool(t: ToolName): void; image(b: Blob, at?: Pt): void; file(f: File, at?: Pt): void; text(t: string): void; finish(): void; stopRec(): Promise<void>; addStrokes(l: Stroke[]): void }>(null!);

  const baseCtx = () => baseEl.current!.getContext("2d")!;
  const liveCtx = () => liveEl.current!.getContext("2d", { desynchronized: true })!;

  // ---------- painting ----------
  const getImage = (src: string): ImageBitmap | null => {
    if (imgs.current.has(src)) return imgs.current.get(src) ?? null;
    imgs.current.set(src, null);
    media.get(src).then((b) => { imgs.current.set(src, b); scheduleBase(); });
    return null;
  };
  const layer = (): ItemLayer => ({ items: items.current.values(), hidden: hiddenItems.current, image: getImage, pdf: (it, px) => pdfs.bitmap(it, px) });
  const replayInfo = (): Replay | null => { const p = audio.player; return p.active && p.rec ? { from: p.rec.startedAt, to: p.rec.startedAt + Math.max(p.rec.durationMs, 1), at: p.at } : null; };
  const doPaint = () => {
    if (!baseEl.current) return;
    const t0 = performance.now();
    const st = paintBase(baseCtx(), index.current, cam.current, size.current.dpr, hidden.current, layer(), replayInfo(), { pages: pagesDraw() });
    if (perf.current) {
      const ms = performance.now() - t0;
      const arr = ((window as unknown as { __penPerf?: number[] }).__penPerf ??= []);
      arr.push(ms); if (arr.length > 600) arr.shift();
      if (statEl.current) statEl.current.textContent = `${st.drawn}/${st.total} strokes · ${ms.toFixed(1)} ms`;
    }
  };
  const scheduleBase = () => {
    if (raf.current.base) return;
    raf.current.base = requestAnimationFrame(() => { raf.current.base = 0; doPaint(); });
  };
  const xformBox = (b: Rect, d: Drag | null): Rect => {
    if (!d) return b;
    const f = (v: number, a: number, dd: number) => a + (v - a) * d.k + dd;
    return { minX: f(b.minX, d.ax, d.dx), maxX: f(b.maxX, d.ax, d.dx), minY: f(b.minY, d.ay, d.dy), maxY: f(b.maxY, d.ay, d.dy) };
  };
  const paintLive = () => {
    if (!liveEl.current) return;
    const ctx = liveCtx(), dpr = size.current.dpr, z = cam.current.zoom;
    clear(ctx);
    applyCamera(ctx, cam.current, dpr);
    if (cur.current) paintStroke(ctx, cur.current.pred.length ? { ...cur.current.stroke, points: [...cur.current.stroke.points, ...cur.current.pred] } : cur.current.stroke, false); // pred: a few samples ahead of the pen, drawn but never saved
    const pl = place.current;
    if (pl) { const d = placeDraft(pl); if (d) { ctx.save(); ctx.globalAlpha = 0.85; paintItem(ctx, d, layer()); ctx.restore(); } }
    const L = lasso.current;
    if (L && L.pts.length > 1) {
      ctx.save(); ctx.setLineDash([6 / z, 5 / z]); ctx.lineWidth = 1.5 / z; ctx.strokeStyle = ACCENT;
      ctx.beginPath(); L.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke(); ctx.restore();
    }
    const sel = selRef.current;
    if (sel) {
      const d = drag.current;
      if (d) { // live preview of move/scale without touching stroke data
        ctx.save(); ctx.translate(d.ax + d.dx, d.ay + d.dy); ctx.scale(d.k, d.k); ctx.translate(-d.ax, -d.ay);
        for (const it of sel.items) paintItem(ctx, it, layer());
        for (const s of sel.strokes) paintStroke(ctx, s);
        ctx.restore();
      }
      const b = xformBox(sel.box, d);
      ctx.save(); ctx.setLineDash([6 / z, 4 / z]); ctx.lineWidth = 1.5 / z; ctx.strokeStyle = ACCENT;
      ctx.strokeRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY); ctx.setLineDash([]);
      const hs = 9 / z; ctx.fillStyle = "#fff";
      for (const [x, y] of [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]]) { ctx.fillRect(x - hs / 2, y - hs / 2, hs, hs); ctx.strokeRect(x - hs / 2, y - hs / 2, hs, hs); }
      ctx.restore();
    }
    drawOverlay(ctx, plugins.overlayShapes()); // temporary drawings from plugins (laser pointer, previews); never saved
    if (S.current.tool === "eraser" && hover.current) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.beginPath(); ctx.arc(hover.current.x, hover.current.y, S.current.eraserSize, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 3.5; ctx.stroke(); ctx.strokeStyle = "rgba(40,50,60,.8)"; ctx.lineWidth = 1.5; ctx.stroke(); // light halo + dark line: visible on every paper
    }
  };
  const scheduleLive = () => {
    if (raf.current.live) return;
    raf.current.live = requestAnimationFrame(() => { raf.current.live = 0; paintLive(); });
  };

  // ---------- camera ----------
  const setCam = (x: number, y: number, zoom: number, persist = true, pan = false) => {
    const su = SU.current, wantY = y;
    if (su) { const c = clampCamera(x, y, zoom, su, size.current.w, size.current.h); x = c.x; y = c.y; } // template pages: keep them in reach
    if (pan && su) overscroll((wantY - y) * zoom); // scrolling on past the last page adds a page
    cam.current = { x, y, zoom };
    if (su) setPageIdx(nearestPage(su, x + size.current.w / (2 * zoom), y + size.current.h / (2 * zoom)));
    setZoomPct(Math.round(zoom * 100));
    if (editRef.current) setTick((t) => t + 1); // keep the text editor glued to the canvas while panning/zooming
    scheduleBase(); scheduleLive();
    window.clearTimeout(viewTimer.current);
    if (!persist) return; // the automatic fit when a note opens must not write to disk
    viewTimer.current = window.setTimeout(() => onViewRef.current({ x: cam.current.x, y: cam.current.y, zoom: cam.current.zoom }), 400);
  };
  const zoomAt = (sx: number, sy: number, target: number) => {
    const w = toWorld(cam.current, sx, sy), z = clampZoom(target);
    setCam(w.x - sx / z, w.y - sy / z, z);
  };
  const fit = (persist = true) => {
    if (SU.current) { const c = fitPageCamera(size.current.w, size.current.h, 24, SU.current.h); return setCam(c.x, c.y, c.zoom, persist); }
    const b = index.current.bounds();
    if (!b) return setCam(0, 0, 1, persist);
    const c = fitCamera(b, size.current.w, size.current.h);
    setCam(c.x, c.y, c.zoom, persist);
  };

  // ---------- selection + history ----------
  const setSelection = (list: Stroke[] | null, its: Item[] = [], keepSplit = false) => {
    if (!keepSplit) revertSplit();
    list = list ?? [];
    if (!list.length && !its.length) { selRef.current = null; setSelCount(0); scheduleLive(); return; }
    const rects = [...list.map((s) => strokeBounds(s)), ...its.map((i) => itemBounds(i))];
    const box = { ...rects[0] };
    for (const b of rects) { box.minX = Math.min(box.minX, b.minX); box.minY = Math.min(box.minY, b.minY); box.maxX = Math.max(box.maxX, b.maxX); box.maxY = Math.max(box.maxY, b.maxY); }
    selRef.current = { strokes: list, items: its, box };
    setSelCount(list.length + its.length);
    scheduleLive();
  };
  const idxApply = (rem: Stroke[], add: Stroke[], remI: Item[] = [], addI: Item[] = []) => {
    rem.forEach((s) => index.current.remove(s)); add.forEach((s) => index.current.add(s));
    remI.forEach((i) => items.current.delete(i.id)); addI.forEach((i) => items.current.set(i.id, i)); // remove first: a replaced item keeps its id
  };
  const changed = () => {
    const sel = selRef.current;
    if (sel && (sel.strokes.some((s) => !index.current.has(s)) || sel.items.some((i) => items.current.get(i.id) !== i))) setSelection(null);
    doPaint(); scheduleLive(); scheduleThumb();
    setVer((v) => v + 1);
  };
  const commit = (op: Op, indexDone = false) => {
    const content = hasContent(op);
    if (!content && op.setupTo === undefined) return;
    let step = op;
    const ps = splitOp.current;
    if (ps) { // the lasso cut some strokes: if this action works on the selected pieces, cut + action are ONE undo step
      if (op.removed.some((s) => ps.added.includes(s))) { splitOp.current = null; step = composeOps(ps, op); } else revertSplit();
    }
    if (!indexDone) idxApply(op.removed, op.added, op.removedItems, op.addedItems);
    hist.current.u.push(step);
    if (hist.current.u.length > MAX_HIST) hist.current.u.shift();
    hist.current.r = [];
    if (content) onOpRef.current(plainOp(op)); // -> NoteSession journal
    if (op.setupTo !== undefined) applySetup(op.setupTo, keepView); // the step also changed the pages (page sidebar)
    changed();
  };
  const hasContent = (op: Op) => !!(op.removed.length || op.added.length || op.removedItems?.length || op.addedItems?.length);
  const plainOp = (op: Op): Op => { const { setupFrom, setupTo, ...rest } = op; void setupFrom; void setupTo; return rest; };
  const keepView = () => setCam(cam.current.x, cam.current.y, cam.current.zoom);
  const revertSplit = () => { // put the strokes the lasso cut back together (exact originals)
    const op = splitOp.current;
    if (!op) return;
    splitOp.current = null;
    idxApply(op.added, op.removed);
    onOpRef.current({ removed: op.added, added: op.removed });
    changed();
  };
  const undo = () => { if (splitOp.current) { revertSplit(); setSelection(null); } const op = hist.current.u.pop(); if (!op) return; idxApply(op.added, op.removed, op.addedItems, op.removedItems); hist.current.r.push(op); if (op.setupTo !== undefined) applySetup(op.setupFrom ?? null, keepView); if (hasContent(op)) onOpRef.current({ removed: op.added, added: op.removed, removedItems: op.addedItems, addedItems: op.removedItems }); changed(); };
  const redo = () => { if (splitOp.current) { revertSplit(); setSelection(null); } const op = hist.current.r.pop(); if (!op) return; idxApply(op.removed, op.added, op.removedItems, op.addedItems); hist.current.u.push(op); if (hasContent(op)) onOpRef.current(plainOp(op)); if (op.setupTo !== undefined) applySetup(op.setupTo, keepView); changed(); };
  const deleteSel = () => { const sel = selRef.current; if (sel) commit({ removed: sel.strokes, added: [], removedItems: sel.items, addedItems: [] }); };
  // ---------- copy / cut / paste / select all (for the selection) ----------
  const copySel = (setText?: (t: string) => void): boolean => {
    const sel = selRef.current;
    if (!sel) return false;
    const id = crypto.randomUUID(), marker = CLIP + id;
    clipboard = { id, strokes: [...sel.strokes], items: sel.items.filter((i) => i.k !== "pdf"), n: 0 };
    if (setText) setText(marker); else if (window.pen) void window.pen.clipboardWrite(marker); else void navigator.clipboard?.writeText(marker).catch(() => {});
    return true;
  };
  const cutSel = () => { if (copySel()) deleteSel(); };
  const pasteClip = (id: string): boolean => {
    const cb = clipboard;
    if (!cb || cb.id !== id) return false;
    const boxes = [...cb.strokes.map((s) => strokeBounds(s)), ...cb.items.map((i) => itemBounds(i))];
    if (!boxes.length) return false;
    cb.n++;
    let dx = 24 * cb.n, dy = 24 * cb.n; // each paste lands a bit further down and right, so you can see it
    const su = SU.current;
    if (su) {
      const b = { minX: Math.min(...boxes.map((r) => r.minX)) + dx, minY: Math.min(...boxes.map((r) => r.minY)) + dy, maxX: Math.max(...boxes.map((r) => r.maxX)) + dx, maxY: Math.max(...boxes.map((r) => r.maxY)) + dy };
      const sh = shiftInto(b, pagesBounds(su)); dx += sh.dx; dy += sh.dy; // a template note: stay on the pages
    }
    const ns = cb.strokes.map((s) => transformStroke(s, 0, 0, 1, dx, dy));
    const ni = cb.items.map((i) => ({ ...transformItem(i, 0, 0, 1, dx, dy), id: crypto.randomUUID() }) as Item);
    commit({ removed: [], added: ns, removedItems: [], addedItems: ni });
    patch({ tool: "lasso" }); setSelection(ns, ni);
    return true;
  };
  const selectAll = () => {
    if (editRef.current) return;
    const all = index.current.list(), its = [...items.current.values()].filter((i) => i.k !== "pdf");
    if (!all.length && !its.length) return;
    patch({ tool: "lasso" }); setSelection(all, its);
  };
  // ---------- text editing ----------
  const startEdit = (e: Edit) => {
    editRef.current = e;
    hiddenItems.current = e.orig ? new Set([e.orig]) : null;
    setSelection(null); setEditing(e); scheduleBase();
  };
  const finishEdit = () => {
    const e = editRef.current;
    if (!e) return;
    editRef.current = null; hiddenItems.current = null; setEditing(null);
    const text = e.text.replace(/\s+$/, "");
    if (!e.orig) { if (text) commit({ removed: [], added: [], addedItems: [{ id: e.id, k: "text", x: e.x, y: e.y, w: e.w, text, size: e.size, color: e.color, ...(e.font ? { font: e.font } : {}) }] }); }
    else if (!text) commit({ removed: [], added: [], removedItems: [e.orig] });
    else if (text !== e.orig.text || e.w !== e.orig.w || (e.font ?? "") !== (e.orig.font ?? "")) commit({ removed: [], added: [], removedItems: [e.orig], addedItems: [{ ...e.orig, text, w: e.w, font: e.font || undefined }] });
    scheduleBase();
  };
  const newText = (at: Pt, text = ""): TextItem => ({ id: crypto.randomUUID(), k: "text", x: r2(at.x), y: r2(at.y), w: 300, text, size: S.current.textSize, color: S.current.textColor, ...(S.current.textFont ? { font: S.current.textFont } : {}) });
  const insertText = (text: string) => {
    const c = cam.current, raw = newText(toWorld(c, size.current.w / 2 - 150 * c.zoom, size.current.h / 2 - 20 * c.zoom), text.trim());
    const su = SU.current, pp = su ? placeInPages(su, raw.x, raw.y, raw.w, 60) : null, it = pp ? { ...raw, x: r2(pp.x), y: r2(pp.y) } : raw;
    commit({ removed: [], added: [], addedItems: [it] });
    patch({ tool: "lasso" }); setSelection([], [it]);
  };
  const insertImage = async (blob: Blob, at?: Pt) => {
    try {
      const m = await media.save(blob), c = cam.current;
      const center = at ?? toWorld(c, size.current.w / 2, size.current.h / 2);
      let w = Math.min(m.w, (size.current.w / c.zoom) * 0.6), h = (w * m.h) / m.w;
      const su = SU.current;
      if (su) { const k = Math.min(1, (PAGE_W * 0.9) / w, ((su.h ?? PAGE_H) * 0.9) / h); w *= k; h *= k; } // never bigger than a page
      const at2 = su ? placeInPages(su, center.x - w / 2, center.y - h / 2, w, h) : { x: center.x - w / 2, y: center.y - h / 2 };
      const it: ImageItem = { id: crypto.randomUUID(), k: "image", x: r2(at2.x), y: r2(at2.y), w: r2(w), h: r2(h), src: m.src };
      imgs.current.delete(m.src); // drop any stale "missing" entry; getImage() will pick up the decoded bitmap
      commit({ removed: [], added: [], addedItems: [it] });
      patch({ tool: "lasso" }); setSelection([], [it]);
    } catch (e) { onError(e instanceof Error ? e.message : String(e)); }
  };
  // ---------- plugins ----------
  const pev = (e: { clientX: number; clientY: number; pressure?: number }, down: boolean): PointerEvt => { const w = worldOf(e); return { x: w.x, y: w.y, pressure: e.pressure || 0.5, t: Date.now(), zoom: cam.current.zoom, down }; };
  const queuePlugMove = (tool: string, ev: PointerEvt) => { // at most one move message per frame, so a 240 Hz pen cannot flood a plugin
    const m = plugMove.current; m.tool = tool; m.ev = ev;
    if (!m.raf) m.raf = requestAnimationFrame(() => { m.raf = 0; if (m.ev) { plugins.toolEvent(m.tool, "move", m.ev); m.ev = null; } });
  };
  const runPlugin = async (f: () => Promise<string>) => { try { const m = await f(); if (m) onNotice(m); } catch (e) { onError(e instanceof Error ? e.message : String(e)); } };
  const runCommands = async () => {
    const list = plugins.commands();
    const v = await choose("Run a plugin command", list.map((c) => ({ value: `${c.plugin}:${c.id}`, label: `${c.name}  (${c.pluginName})` })), "Run");
    if (v) { const i = v.indexOf(":"); runPlugin(() => plugins.runCommand(v.slice(0, i), v.slice(i + 1))); }
  };
  const addRec = (r: Recording) => { setRecs((x) => [...x, r]); onRec({ add: [r] }); };
  const replaceRec = (r: Recording) => { setRecs((x) => x.map((y) => (y.id === r.id ? r : y))); onRec({ remove: [r.id], add: [r] }); };
  const removeRec = (id: string) => { if (audio.player.rec?.id === id) audio.player.exit(); setRecs((x) => x.filter((y) => y.id !== id)); onRec({ remove: [id] }); };
  const startRecording = async () => { try { addRec(await audio.recorder.start()); } catch (e) { onError(e instanceof Error ? e.message : String(e)); } };
  const stopRecording = async () => { const fin = await audio.recorder.stop(); if (fin) replaceRec(fin); };
  /** Listen tool: tap writing -> jump the recording to the moment that stroke was written. */
  const listenAt = async (w: Pt) => {
    const tol = 10 / cam.current.zoom;
    const hit = index.current.query({ minX: w.x - tol, minY: w.y - tol, maxX: w.x + tol, maxY: w.y + tol }).reverse().find((s) => strokeHit(s, w.x, w.y, tol));
    if (!recsRef.current.length) return onNotice("Record some audio first, then tap your writing to hear it.");
    if (!hit) return onNotice("Tap on ink to hear what was said when it was written.");
    const t = nearestPointTime(hit, w.x, w.y), rec = recordingAt(recsRef.current, t);
    if (!rec) return onNotice("That writing wasn't made during a recording.");
    try { await audio.player.load(rec); audio.player.seek(Math.max(0, offsetMs(rec, t) - 300)); await audio.player.play(); onNotice(""); }
    catch (e) { onError(e instanceof Error ? e.message : String(e)); }
  };
  const insertPdf = async (file: Blob, at?: Pt) => {
    if (SU.current) return onNotice("PDF pages can't be added to a note that uses a page template. Choose Template… > Blank, or start a blank note.");
    try {
      const src = await pdfs.save(new Uint8Array(await file.arrayBuffer()));
      const sizes = await pdfs.layout(src);
      if (!sizes.length) throw new Error("This PDF has no pages.");
      if (sizes.length > 500) throw new Error("PDFs over 500 pages aren't supported yet.");
      const c = cam.current, W = 800, doc = crypto.randomUUID();
      const tl = at ? { x: at.x - W / 2, y: at.y - 40 } : toWorld(c, size.current.w / 2 - (W / 2) * c.zoom, 30);
      let y = tl.y;
      const list: PdfPageItem[] = sizes.map((s, n) => { const h = r2((W * s.h) / s.w), it: PdfPageItem = { id: crypto.randomUUID(), k: "pdf", x: r2(tl.x), y: r2(y), w: W, h, src, page: n + 1, doc }; y += h + 24; return it; });
      commit({ removed: [], added: [], addedItems: list }); // one undo step for the whole document
      const z = clampZoom((size.current.w - 60) / W); // show the first page at full width
      setCam(tl.x - 30 / z, tl.y - 20 / z, z);
      onNotice(`Imported ${sizes.length} page${sizes.length > 1 ? "s" : ""}. Draw on them with any tool; "Export PDF" saves the annotated pages.`);
    } catch (e) { onError(e instanceof Error ? e.message : String(e)); }
  };
  const addFile = (f: File, at?: Pt) => (f.type === "application/pdf" || /\.pdf$/i.test(f.name) ? insertPdf(f, at) : insertImage(f, at));
  /** Export… : PNG (whole note or what is on screen) or PDF. Everything the screen shows is included, ink stays sharp. */
  const prepareAssets = async (all: Item[]) => { // fonts used by the note must be ready before it is drawn into a file
    await ensureFonts(all.flatMap((i) => (i.k === "text" ? [i.font] : [])));
  };
  const doExport = async () => {
    if (editRef.current) finishEdit();
    const all = [...items.current.values()], hasPdf = all.some((i) => i.k === "pdf"), su = SU.current;
    await prepareAssets(all);
    const rect = su ? pagesBounds(su) : contentBounds(index.current, all); // a template note exports its whole pages, even when still blank
    if (!rect) return onNotice("Nothing to export yet: write or insert something first.");
    const kind = await choose("Export this note as…", [
      { value: "png-all", label: "PNG image: the whole note" },
      { value: "png-view", label: "PNG image: what's on screen now" },
      hasPdf ? { value: "pdf-pages", label: "PDF: the imported pages with your writing on top" } : { value: "pdf-all", label: su ? `PDF: ${su.n} A4 page${su.n > 1 ? "s" : ""} with the template` : "PDF: the whole note on one page" },
      ...plugins.exportFormats().map((f) => ({ value: `plugin:${f.plugin}:${f.id}`, label: `${f.label} (plugin: ${f.pluginName})` })),
    ], "Export");
    if (!kind) return;
    try {
      onNotice("Preparing…");
      let bytes: Uint8Array, name: string;
      if (kind.startsWith("plugin:")) { // an export format added by a plugin: it returns the file contents, the app does the saving
        const [, pid, fid] = kind.split(":");
        const r = await plugins.runExport(pid, fid, exportName);
        const where = await saveFile(r.name, r.bytes);
        return onNotice(where ? `Saved ${where}` : "");
      }
      if (kind.startsWith("png")) {
        const c = cam.current, r = kind === "png-view" ? { minX: c.x, minY: c.y, maxX: c.x + size.current.w / c.zoom, maxY: c.y + size.current.h / c.zoom } : rect;
        const bmp = su ? await artBitmap(su.t) : null;
        const pages: PagesDraw | null = su ? { rects: pageRects(su), art: () => bmp, paper: templateOf(su.t).paper, desk: "#d5dae1" } : null;
        bytes = await renderPng({ pages, index: index.current, items: all, rect: r, scale: pngScale(r, kind === "png-view" ? Math.max(c.zoom * 2, 0.05) : 2), image: (s) => media.get(s), pdfPage: (it, px) => pdfs.renderPage(it, px) });
        name = `${exportName}.png`;
      } else {
        const { exportAnnotatedPdf, exportNotePdf, exportTemplatePdf } = await import("../export/pdfExport"); // pdf-lib is only loaded when exporting
        const deps = { strokes: index.current.list(), items: all, pdfBytes: (s: string) => pdfs.bytesOf(s), imageBytes: (s: string) => media.bytesOf(s), ...browserDeps };
        bytes = kind === "pdf-pages" ? await exportAnnotatedPdf(deps) : su ? await exportTemplatePdf(deps, su.n, await artBytes(su.t), su.h) : await exportNotePdf(deps, rect);
        name = kind === "pdf-pages" ? `${exportName} (annotated).pdf` : `${exportName}.pdf`;
      }
      const where = await saveFile(name, bytes);
      onNotice(where ? `Saved ${where}` : "");
    } catch (e) { onNotice(""); onError(e instanceof Error ? e.message : String(e)); }
  };
  const patch = (p: Partial<Settings>) => {
    if (editRef.current) finishEdit();
    setSettings((s) => { const n = { ...s, ...p }; saveSettings(n); return n; });
    if (p.tool && p.tool !== "lasso") setSelection(null);
  };
  // ---------- page templates ----------
  const applySetup = (next: PageSetup | null, then?: () => void) => {
    if (editRef.current) finishEdit();
    SU.current = next; setSetup(next); onSetup(next); // saved with the note (not part of undo)
    setSelection(null);
    if (then) then(); else fit();
    scheduleBase();
  };
  /** The sketch shape that the current drag would make (null: too small). */
  const placeDraft = (p: { start: Pt; cur: Pt; seed: number }): ShapeItem | null => {
    const st = S.current;
    const w = Math.abs(p.cur.x - p.start.x), h = Math.abs(p.cur.y - p.start.y);
    if (Math.max(w, h) < 6) return null;
    return { id: crypto.randomUUID(), k: "shape", shape: st.shape, x: r2(Math.min(p.start.x, p.cur.x)), y: r2(Math.min(p.start.y, p.cur.y)), w: r2(w), h: r2(h), color: st.penColor, sw: st.penWidth, fill: st.shapeFill, rough: st.shapeRough, seed: p.seed, ...(p.cur.x < p.start.x ? { fx: true } : {}), ...(p.cur.y < p.start.y ? { fy: true } : {}) };
  };
  const [libTab, setLibTab] = useState<LibraryTab | null>(null);
  const lastLibTab = useRef<LibraryTab>("fonts");
  const chooseFont = (id: string) => { patch({ textFont: id }); const e = editRef.current; if (e) { editRef.current = { ...e, font: id || undefined }; setEditing(editRef.current); } };
  useEffect(() => subscribeFonts(() => scheduleBase()), []); // fonts that finished loading

  const pickTpl = async (chosen?: string) => {
    if (editRef.current) finishEdit();
    const cur = SU.current, all = [...items.current.values()];
    const t = chosen ?? await pickTemplate(cur ? "Change the page template" : "Choose a page template", cur ? cur.t : "", "Use this template", true);
    if (t === null || t === (cur?.t ?? "")) return;
    try { localStorage.setItem("pen.lastTemplate", t); } catch { /* ignore */ }
    if (t && all.some((i) => i.k === "pdf")) return onNotice("This note has imported PDF pages, so it can't use a page template.");
    const newH = t ? templateOf(t).h : PAGE_H;
    if (t && cur && (cur.h ?? PAGE_H) !== newH && (index.current.size > 0 || all.length > 0)) return onNotice("That template has a different page size, so your writing would not line up with it. Start a new note with it, or pick a template of the same size.");
    const rect = contentBounds(index.current, all, 0);
    const warn: string[] = [];
    if (t && !cur && rect && !inside(rect, pagesBounds({ n: 1, h: templateOf(t).h }))) warn.push("Writing or pictures outside the first page will be hidden (not deleted). Choosing Blank brings them back.");
    if (index.current.size > 0 && (cur ? templateOf(cur.t).dark : false) !== (t ? templateOf(t).dark : false)) warn.push("The paper changes between light and dark, so ink you already wrote may be hard to see. Your writing itself is not changed.");
    if (warn.length && !(await confirm(t ? "Use this template?" : "Go back to the blank canvas?", warn.join(" "), "Continue"))) return;
    if (!t) return applySetup(null);
    applySetup({ t, n: cur?.n ?? 1, ...(templateOf(t).h !== PAGE_H ? { h: templateOf(t).h } : {}) }, cur ? () => scheduleBase() : undefined); // same page count: keep the camera; first time: fit the page
  };
  const lastPageEmpty = (): boolean => {
    const su = SU.current;
    if (!su || su.n < 2) return false;
    const r = pageRect(su.n - 1, su.h);
    return !index.current.query(r).some((s) => intersects(strokeBounds(s), r)) && ![...items.current.values()].some((i) => intersects(itemBounds(i), r));
  };
  const addPage = () => {
    const su = SU.current;
    if (!su || su.n >= MAX_PAGES) return;
    const next = { ...su, n: su.n + 1 };
    applySetup(next, () => { const z = cam.current.zoom; setCam(cam.current.x, pageRect(su.n, su.h).minY - 24 / z, z); }); // scroll to the new page
  };
  const removePage = () => {
    const su = SU.current;
    if (!su || !lastPageEmpty()) return;
    applySetup({ ...su, n: su.n - 1 }, () => setCam(cam.current.x, cam.current.y, cam.current.zoom));
  };
  // ---------- page sidebar ----------
  const pageAction = (a: PageAction, pages: number[]) => {
    const su = SU.current;
    if (!su || !pages.length) return;
    if (editRef.current) finishEdit();
    const all = assignToPages(su, index.current.list(), [...items.current.values()]);
    const ps = [...new Set(pages)].filter((i) => i >= 0 && i < su.n).sort((x, y) => x - y);
    if (!ps.length) return;
    const first = ps[0], last = ps[ps.length - 1], many = ps.length > 1;
    let layout: Src[] | null = null, goto: number | null = null, say = "";
    switch (a) {
      case "add": layout = layoutAdd(su.n, last); goto = last + 1; say = "Page added."; break;
      case "duplicate": layout = layoutDuplicate(su.n, ps); goto = last + 1; say = many ? "Pages duplicated." : "Page duplicated."; break;
      case "copy": pageClipboard = toClip(su, all, ps); setClipN(pageClipboard.length); onNotice(many ? `${ps.length} pages copied.` : "Page copied."); return;
      case "cut": pageClipboard = toClip(su, all, ps); setClipN(pageClipboard.length); layout = layoutDelete(su.n, ps); goto = Math.max(0, first - (first >= su.n - ps.length ? 1 : 0)); say = (many ? "Pages cut." : "Page cut.") + " Undo brings it back."; break;
      case "paste": if (!pageClipboard?.length) return; layout = layoutPaste(su.n, last, pageClipboard); goto = last + 1; say = pageClipboard.length > 1 ? "Pages pasted." : "Page pasted."; break;
      case "clear": layout = layoutClear(su.n, ps); say = (many ? "Pages cleared." : "Page cleared.") + " Undo brings it back."; break;
      case "delete": layout = layoutDelete(su.n, ps); goto = Math.max(0, first - (first >= su.n - ps.length ? 1 : 0)); say = (many ? "Pages deleted." : "Page deleted.") + " Undo brings it back."; break;
      case "up": case "down": layout = layoutMove(su.n, ps, a === "up" ? -1 : 1); if (!layout) return; goto = first + (a === "up" ? -1 : 1); break;
    }
    if (!layout) return;
    try { commit(relayout(su, all, layout).op); } catch (e) { return onNotice(e instanceof Error ? e.message : String(e)); }
    setSelection(null);
    if (goto !== null) goPage(goto);
    if (say) onNotice(say);
  };
  const bookmarkPage = (i: number) => { const su = SU.current; if (su) applySetup(toggleBookmark(su, i), keepView); };
  /** A picture of one page (template, writing and text) for the sidebar. */
  const renderPageThumb = async (i: number): Promise<Uint8Array | null> => {
    const su = SU.current;
    if (!su || i >= su.n) return null;
    const rect = pageRect(i, su.h), near = [...items.current.values()].filter((it) => intersects(itemBounds(it), rect));
    await prepareAssets(near);
    const bmp = await artBitmap(su.t);
    const pages: PagesDraw = { rects: [rect], art: () => bmp, paper: templateOf(su.t).paper, desk: "#d5dae1" };
    return renderPng({ pages, index: index.current, items: near, rect, scale: 280 / (rect.maxX - rect.minX), image: (src) => media.get(src), pdfPage: (it, px) => pdfs.renderPage(it, px) });
  };
  const pageInfos = useMemo(() => (pagesOpen && setup ? assignToPages(setup, index.current.list(), [...items.current.values()]).map((b) => ({ sig: pageSig(b), text: pageText(b) })) : []), [pagesOpen, setup, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Scrolling on past the end of the last page (when it has something on it) adds a page. */
  const lastPageHasContent = (): boolean => {
    const su = SU.current;
    if (!su) return false;
    const r = pageRect(su.n - 1, su.h);
    return index.current.query(r).some((s) => intersects(strokeBounds(s), r)) || [...items.current.values()].some((i) => intersects(itemBounds(i), r));
  };
  const overscroll = (px: number) => {
    const su = SU.current;
    if (!su || !getPrefs().autoAddPage || su.n >= MAX_PAGES) return;
    if (px > 0 && !lastPageHasContent()) px = 0;       // an empty last page: write on it instead of adding another
    const r = pushOver(over.current, px, performance.now());
    over.current = r.s; setOverPct(r.pct);
    window.clearTimeout(overTimer.current);
    if (r.fire) { setOverPct(0); addPage(); }
    else if (r.pct > 0) overTimer.current = window.setTimeout(() => setOverPct(0), OVER_GAP_MS);
  };
  /** Handwriting to text / math to LaTeX for the lasso selection. */
  const startConvert = (kind: ConvertKind) => {
    const sel = selRef.current, st = sel?.strokes.filter((s) => s.tool === "pen" && s.points.length) ?? [];
    if (!st.length) return onNotice("Use the lasso to select some handwriting first.");
    const bs = st.map(strokeBounds);
    setConv({ kind, strokes: st, box: { minX: Math.min(...bs.map((b) => b.minX)), minY: Math.min(...bs.map((b) => b.minY)), maxX: Math.max(...bs.map((b) => b.maxX)), maxY: Math.max(...bs.map((b) => b.maxY)) } });
  };
  const insertConverted = (text: string, replace: boolean) => {
    const c = conv; if (!c || !text.trim()) return;
    const w = Math.max(160, c.box.maxX - c.box.minX), raw = { ...newText({ x: c.box.minX, y: c.box.minY }, text.trim()), w };
    const su = SU.current, pp = su ? placeInPages(su, raw.x, raw.y, raw.w, 60) : null, it = pp ? { ...raw, x: r2(pp.x), y: r2(pp.y) } : raw;
    commit({ removed: replace ? c.strokes : [], added: [], addedItems: [it] });
    patch({ tool: "lasso" }); setSelection([], [it]); setConv(null);
  };
  /** Everything the Smart Notes panel may read (it reads it fresh each time). */
  const smartStrokes = () => index.current.strokes();
  const smartItems = () => [...items.current.values()];
  useEffect(() => { setSettings((s) => { const n = fitPalette(s, dark); if (n === s) return s; saveSettings(n); return n; }); }, [dark]); // dark paper: light ink colours (same slots)

  // ---------- preview picture for the note list ----------
  const thumbTimer = useRef(0), thumbDirty = useRef(false);
  const makeThumb = async () => {
    thumbDirty.current = false;
    const su = SU.current, all = [...items.current.values()];
    if (!onThumb || (!su && !index.current.size && !all.length)) return;
    const rect = su ? pageRect(0, su.h) : contentBounds(index.current, all, 30);
    if (!rect) return;
    try {
      await prepareAssets(all);
      const bmp = su ? await artBitmap(su.t) : null;
      const pages: PagesDraw | null = su ? { rects: [rect], art: () => bmp, paper: templateOf(su.t).paper, desk: "#d5dae1" } : null;
      const w = rect.maxX - rect.minX, h = rect.maxY - rect.minY;
      onThumb(await renderPng({ pages, index: index.current, items: all, rect, scale: Math.min(THUMB_W / w, (THUMB_W * 1.5) / h), image: (s) => media.get(s), pdfPage: (it, px) => pdfs.renderPage(it, px) }));
    } catch { /* no preview is fine */ }
  };
  const scheduleThumb = () => { thumbDirty.current = true; window.clearTimeout(thumbTimer.current); thumbTimer.current = window.setTimeout(() => void makeThumb(), 2500); };
  useEffect(() => () => window.clearTimeout(thumbTimer.current), []);
  const goPage = (i: number) => { const su = SU.current; if (!su) return; const z = cam.current.zoom; setCam(cam.current.x, pageRect(Math.max(0, Math.min(su.n - 1, i)), su.h).minY - 24 / z, z); scheduleBase(); };
  const rec = { recording: audio.recorder.state === "recording" || audio.recorder.state === "stopping", busy: audio.recorder.state === "starting" || audio.recorder.state === "stopping", toggle: () => void (audio.recorder.state === "recording" ? stopRecording() : startRecording()) };

  api.current = { undo, redo, del: deleteSel, selectAll, copy: () => void copySel(), cut: cutSel, dropSelection: () => setSelection(null), tool: (t) => patch({ tool: t }), image: insertImage, file: addFile, text: insertText, finish: finishEdit, stopRec: stopRecording, addStrokes: (l) => commit({ removed: [], added: l }) };

  // ---------- setup ----------
  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      size.current = { w: r.width, h: r.height, dpr };
      for (const c of [baseEl.current!, liveEl.current!]) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
      if (needFit.current && r.width > 0) { needFit.current = false; fit(false); } else { scheduleBase(); scheduleLive(); }
    });
    ro.observe(el);
    const cv = liveEl.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect(), c = cam.current;
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX - r.left, e.clientY - r.top, c.zoom * Math.exp(-e.deltaY * 0.01));
      else setCam(c.x + e.deltaX / c.zoom, c.y + e.deltaY / c.zoom, c.zoom, true, true);
    };
    cv.addEventListener("wheel", onWheel, { passive: false });
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(t.tagName);
    const dn = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.ctrlKey && e.shiftKey && e.code === "KeyP") { perf.current = !perf.current; setShowPerf(perf.current); scheduleBase(); return; }
      if (mod && (e.code === "Backspace" || e.code === "Delete")) { e.preventDefault(); api.current.del(); return; } // Cmd/Ctrl+Delete removes the selection too
      if (mod && e.code === "KeyA") { if (!window.pen) { e.preventDefault(); api.current.selectAll(); } return; } // desktop app: handled by the menu
      if (mod && e.code === "KeyY") { e.preventDefault(); api.current.redo(); return; }
      if (mod && e.code === "KeyZ") { if (!window.pen) { e.preventDefault(); (e.shiftKey ? api.current.redo : api.current.undo)(); } return; } // desktop app: handled by the menu
      if (e.code === "Space") { space.current = true; e.preventDefault(); return; }
      if (mod || e.altKey) return;
      const km = getPrefs().keys;
      if (e.code === km.focus) { focusRef.current(); return; }
      const t: Record<string, ToolName> = {};
      for (const a of KEY_ACTIONS) if (a.id !== "focus" && km[a.id]) t[km[a.id]] = a.id as ToolName; // your shortcuts (Settings)
      if (t[e.code]) api.current.tool(t[e.code]);
      else if (e.code === "Delete" || e.code === "Backspace") api.current.del();
      else if (e.code === "Escape") setSelection(null);
    };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") space.current = false; };
    window.addEventListener("keydown", dn); window.addEventListener("keyup", up);
    const onPaste = (e: ClipboardEvent) => {
      if (typing(e.target) || !e.clipboardData) return;
      const files = [...e.clipboardData.items].filter((i) => i.kind === "file" && (i.type.startsWith("image/") || i.type === "application/pdf")).map((i) => i.getAsFile()).filter((f): f is File => !!f);
      if (files.length) { e.preventDefault(); files.forEach((f) => api.current.file(f)); return; }
      const text = e.clipboardData.getData("text/plain");
      if (text.startsWith(CLIP)) { e.preventDefault(); pasteClip(text.slice(CLIP.length)); return; } // a selection copied in PenNotes
      if (text.trim()) { e.preventDefault(); api.current.text(text); }
    };
    window.addEventListener("paste", onPaste);
    // in a normal browser the copy / cut events come from the keyboard; in the desktop app they come from the Edit menu (see App.tsx)
    const onCopy = (e: ClipboardEvent, cut: boolean) => { if (window.pen || typing(e.target) || !selRef.current) return; e.preventDefault(); copySel((t) => e.clipboardData?.setData("text/plain", t)); if (cut) deleteSel(); };
    const onCopyEv = (e: ClipboardEvent) => onCopy(e, false), onCutEv = (e: ClipboardEvent) => onCopy(e, true);
    window.addEventListener("copy", onCopyEv); window.addEventListener("cut", onCutEv);
    const stop = (e: DragEvent) => e.preventDefault(); // never let a dropped file navigate the window
    window.addEventListener("dragover", stop); window.addEventListener("drop", stop);
    pdfs.onUpdate = scheduleBase; pdfs.onError = onError;
    plugins.attachNote({ // what plugins are allowed to see/do with the open note (each call is permission-checked by the host)
      info: () => { const b = index.current.bounds(); return { title: exportName, strokes: index.current.size, items: items.current.size, text: [...items.current.values()].filter((i) => i.k === "text").map((i) => (i as TextItem).text).join("\n").slice(0, 100000), bounds: b ? [b.minX, b.minY, b.maxX, b.maxY] : null }; },
      strokes: ({ points, limit }) => index.current.list().slice(0, limit).map((s) => { const b = strokeBounds(s); return { id: s.id, tool: s.tool, color: s.color, width: s.width, t0: s.t0, bounds: [b.minX, b.minY, b.maxX, b.maxY], pointCount: s.points.length, ...(points ? { points: s.points } : {}) }; }),
      addStrokes: (list) => { const su = SU.current; // on a template, strokes from plugins are pulled onto the page they start on
        const made: Stroke[] = list.map((s) => ({ id: crypto.randomUUID(), tool: s.tool, color: s.color, width: s.width, t0: Date.now(), ...(s.simulatePressure ? { simulatePressure: true } : {}), points: su && s.points.length ? clampPoints(s.points, pageRect(nearestPage(su, s.points[0][0], s.points[0][1]), su.h)) : s.points })); api.current.addStrokes(made); return made.length; },
    });
    const unsubPlug = plugins.subscribe(() => setPlugVer((v) => v + 1));
    const unsubOv = plugins.subscribeOverlay(() => scheduleLive());
    const unreg1 = registerEditor({ undo: () => api.current.undo(), redo: () => api.current.redo(), cut: () => api.current.cut(), copy: () => api.current.copy(), selectAll: () => api.current.selectAll() });
    const unreg2 = registerPreFlush(async () => { api.current.finish(); api.current.dropSelection(); await api.current.stopRec(); if (thumbDirty.current) { window.clearTimeout(thumbTimer.current); await makeThumb(); } });
    const unsub = audio.subscribe(() => { // repaint with the audio: every frame while playing, once when paused/seeked
      if (audio.player.playing) { if (!loop.current) { const tickf = () => { scheduleBase(); loop.current = audio.player.playing ? requestAnimationFrame(tickf) : 0; }; loop.current = requestAnimationFrame(tickf); } }
      else scheduleBase();
    });
    audio.recorder.onProgress = (r) => replaceRec(r); audio.recorder.onError = onError;
    audio.player.onDuration = (id, ms) => { const r = recsRef.current.find((x) => x.id === id); if (r) { const f = { ...r, durationMs: ms }; delete f.open; replaceRec(f); } };
    audio.player.onError = onError;
    const unreg = () => { unreg1(); unreg2(); unsub(); cancelAnimationFrame(loop.current); plugins.detachNote(); unsubPlug(); unsubOv(); cancelAnimationFrame(plugMove.current.raf); };
    const rafs = raf.current;
    return () => {
      ro.disconnect(); cv.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", dn); window.removeEventListener("keyup", up); unreg();
      window.removeEventListener("paste", onPaste); window.removeEventListener("copy", onCopyEv); window.removeEventListener("cut", onCutEv); api.current.dropSelection(); window.removeEventListener("dragover", stop); window.removeEventListener("drop", stop);
      cancelAnimationFrame(rafs.base); cancelAnimationFrame(rafs.live);
      window.clearTimeout(viewTimer.current); window.clearTimeout(hold.current?.timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- pointer helpers ----------
  const local = (e: { clientX: number; clientY: number }): Pt => { const r = liveEl.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const worldOf = (e: { clientX: number; clientY: number }): Pt => { const l = local(e); return toWorld(cam.current, l.x, l.y); };
  const measure = () => { const [a, b] = [...touches.current.values()]; return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; };
  const events = (e: React.PointerEvent) => { const co = e.nativeEvent.getCoalescedEvents?.(); return co && co.length ? co : [e.nativeEvent]; };

  const addPoints = (e: React.PointerEvent) => {
    const d = cur.current!;
    if (d.snapped) return;
    const pen = e.nativeEvent.pointerType === "pen", pf = getPrefs(), c = cam.current;
    const fit = (wx: number, wy: number): [number, number] => (d.rect ? clampTo(d.rect, wx, wy) : [wx, wy]); // on a template the pen stays on its page
    for (const ev of events(e)) {
      const l = local(ev), [sx, sy, pr] = d.input.add(l.x, l.y, ev.pressure, ev.timeStamp); // calibrated + smoothed pressure, stabilized position
      const w0 = toWorld(c, sx, sy), [wx, wy] = fit(w0.x, w0.y);
      d.stroke.points.push([r2(wx), r2(wy), Math.round(pr * 1000) / 1000, Math.max(0, Math.round(ev.timeStamp - d.start))]);
    }
    d.pred = [];
    if (pen && pf.predictInk && pf.stabilizer === 0) { // the browser's guess of where the pen goes next: shown, never saved
      const last = d.stroke.points[d.stroke.points.length - 1];
      for (const ev of (e.nativeEvent.getPredictedEvents?.() ?? []).slice(0, 3)) { const w = worldOf(ev), [wx, wy] = fit(w.x, w.y); d.pred.push([r2(wx), r2(wy), last[2], last[3]]); }
    }
  };
  // hold-to-snap: if the pointer rests (<5px) for HOLD_MS, try to turn the stroke into a line/circle
  const armHold = (e: React.PointerEvent) => {
    const d = cur.current;
    if (!S.current.snap || !d || d.snapped) return;
    const l = local(e), h = hold.current;
    if (h && Math.hypot(l.x - h.ax, l.y - h.ay) < 5) return;
    window.clearTimeout(h?.timer);
    hold.current = { ax: l.x, ay: l.y, timer: window.setTimeout(() => {
      const c = cur.current;
      if (!c || c.snapped) return;
      const pts = recognize(c.stroke.points, cam.current.zoom);
      if (pts) { c.stroke.points = c.rect ? clampPoints(pts, c.rect) : pts; c.snapped = true; scheduleLive(); }
    }, getPrefs().holdMs) };
  };
  const clearHold = () => { window.clearTimeout(hold.current?.timer); hold.current = null; };

  // ---------- eraser ----------
  const eraseAt = (a: Pt, b: Pt) => {
    const ses = erase.current!, r = ses.r;
    const rect = { minX: Math.min(a.x, b.x) - r, minY: Math.min(a.y, b.y) - r, maxX: Math.max(a.x, b.x) + r, maxY: Math.max(a.y, b.y) + r };
    let any = false;
    for (const s of index.current.query(rect)) {
      const pieces = eraseSplit(s, a.x, a.y, b.x, b.y, r);
      if (!pieces) continue;
      any = true;
      index.current.remove(s);
      if (ses.added.has(s)) ses.added.delete(s); else ses.removed.push(s);
      if (ses.mode === "pixel") for (const p of pieces) { index.current.add(p); ses.added.add(p); }
    }
    if (any) scheduleBase();
  };

  // ---------- pointer events ----------
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const t = e.pointerType;
    if (t === "touch") {
      const pf = getPrefs(), fd = pf.fingerDraws && (S.current.tool === "pen" || S.current.tool === "highlighter");
      if (fd && cur.current?.finger && cur.current.id !== e.pointerId) { cur.current = null; clearHold(); clear(liveCtx()); } // a second finger: it was a pinch, not writing
      else if (cur.current || performance.now() - lastPen.current < pf.palmMs) return; // palm rejection
      touches.current.set(e.pointerId, local(e));
      e.currentTarget.setPointerCapture(e.pointerId);
      if (touches.current.size === 2) pinch.current = measure();
      if (!(fd && touches.current.size === 1)) return; // otherwise the finger writes: carry on with the tool code below
    }
    if (t === "pen") { lastPen.current = performance.now(); touches.current.clear(); pinch.current = null; }
    if (t === "mouse" && (e.button === 1 || space.current)) { pan.current = { id: e.pointerId, last: local(e) }; e.currentTarget.setPointerCapture(e.pointerId); return; }
    const eraserEnd = t === "pen" && (e.button === 5 || (e.buttons & 32) !== 0);
    if (e.button !== 0 && !eraserEnd) return;
    if (cur.current || erase.current || lasso.current || drag.current || place.current) return;
    const tool: ToolName = eraserEnd ? "eraser" : S.current.tool;
    const sp = local(e), w = toWorld(cam.current, sp.x, sp.y);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (editRef.current) finishEdit(); // clicking the canvas commits the text being typed
    if (tool.includes(":")) { plug.current = { id: e.pointerId, tool }; plugins.toolEvent(tool, "down", pev(e.nativeEvent, true)); return; } // plugin pen tool
    if (tool === "listen") { listenAt(w); return; }
    if (tool === "shape") { // drag out a sketch shape
      const su = SU.current; let rect: Rect | undefined;
      if (su) { const pi = pageAt(su, w.x, w.y); if (pi < 0) return; rect = pageRect(pi, su.h); }
      place.current = { id: e.pointerId, start: w, cur: w, seed: Math.floor(Math.random() * 2 ** 30) + 1, rect };
      scheduleLive();
      return;
    }
    if (tool === "text") {
      const hit = hitItem(items.current.values(), w.x, w.y, "text") as TextItem | null;
      const su = SU.current; let at = { x: w.x, y: w.y };
      if (!hit && su) { if (pageAt(su, w.x, w.y) < 0) return; at = placeInPages(su, w.x, w.y, 300, 40); } // new text boxes start on a page, fully inside it
      startEdit(hit ? { id: hit.id, x: hit.x, y: hit.y, w: hit.w, size: hit.size, color: hit.color, text: hit.text, font: hit.font, orig: hit }
        : { id: crypto.randomUUID(), x: r2(at.x), y: r2(at.y), w: 300, size: S.current.textSize, color: S.current.textColor, text: "", font: S.current.textFont || undefined, orig: null });
      return;
    }

    if (tool === "eraser") {
      erase.current = { id: e.pointerId, last: w, r: S.current.eraserSize / cam.current.zoom, mode: S.current.eraserMode, removed: [], added: new Set() };
      eraseAt(w, w);
      return;
    }
    if (tool === "lasso") {
      const sel = selRef.current, c = cam.current;
      if (sel) {
        const b = sel.box, corners = [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }];
        const sc = (p: Pt) => ({ x: (p.x - c.x) * c.zoom, y: (p.y - c.y) * c.zoom });
        const hi = corners.findIndex((p) => Math.hypot(sc(p).x - sp.x, sc(p).y - sp.y) <= 14);
        const inside = sp.x >= sc(corners[0]).x && sp.x <= sc(corners[2]).x && sp.y >= sc(corners[0]).y && sp.y <= sc(corners[2]).y;
        if (hi >= 0) { const h = corners[hi], a = corners[(hi + 2) % 4]; drag.current = { id: e.pointerId, kind: "scale", start: w, ax: a.x, ay: a.y, hx: h.x, hy: h.y, dx: 0, dy: 0, k: 1 }; }
        else if (inside) drag.current = { id: e.pointerId, kind: "move", start: w, ax: 0, ay: 0, hx: 0, hy: 0, dx: 0, dy: 0, k: 1 };
        if (drag.current) { hidden.current = new Set(sel.strokes); hiddenItems.current = new Set(sel.items); scheduleBase(); scheduleLive(); return; }
        setSelection(null);
      }
      lasso.current = { id: e.pointerId, pts: [w] };
      scheduleLive();
      return;
    }
    const su = SU.current; let rect: Rect | undefined;
    if (su) { const pi = pageAt(su, w.x, w.y); if (pi < 0) return; rect = pageRect(pi, su.h); } // the desk around the pages can't be written on
    const hl = tool === "highlighter", st = S.current;
    const pf = getPrefs();
    const tilt = !hl && t === "pen" && st.penStyle === "pencil" && pf.tiltShading ? tiltFactor(e.nativeEvent.tiltX, e.nativeEvent.tiltY) : 0; // pencil held flat = wide shading
    cur.current = {
      id: e.pointerId, start: e.nativeEvent.timeStamp, rect, finger: t === "touch", pred: [],
      input: new StrokeInput({ pen: t === "pen", curve: pf.pressureCurve, max: pf.pressureMax, stabilizer: pf.stabilizer }),
      stroke: { id: crypto.randomUUID(), tool: hl ? "highlighter" : "pen", color: hl ? st.hlColor : st.penColor, width: hl ? st.hlWidth : Math.round(styledWidth(st.penStyle, st.penWidth) * (1 + 2.2 * tilt) * 100) / 100, t0: Date.now(), simulatePressure: t !== "pen", ...(!hl && st.penStyle ? { style: st.penStyle } : {}), points: [] },
    };
    addPoints(e); armHold(e); scheduleLive();
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const t = e.pointerType, c = cam.current;
    if (S.current.tool.includes(":") && t !== "touch") { // plugin tool: also follows the pen while hovering
      const dragging = !!plug.current && plug.current.id === e.pointerId;
      queuePlugMove(S.current.tool, pev(e.nativeEvent, dragging));
      if (dragging) return;
    }
    if (t === "pen") {
      lastPen.current = performance.now(); // hover counts, so a palm landing before contact is rejected
      if (touches.current.size) { touches.current.clear(); pinch.current = null; }
    }
    if (S.current.tool === "eraser" && t !== "touch") { hover.current = local(e); if (!erase.current) scheduleLive(); }
    if (cur.current && e.pointerId === cur.current.id) { addPoints(e); armHold(e); scheduleLive(); return; }
    if (place.current && e.pointerId === place.current.id) { const w = worldOf(e), r = place.current.rect, [x, y] = r ? clampTo(r, w.x, w.y) : [w.x, w.y]; place.current.cur = { x, y }; scheduleLive(); return; }
    const er = erase.current;
    if (er && e.pointerId === er.id) { for (const ev of events(e)) { const w = worldOf(ev); eraseAt(er.last, w); er.last = w; } scheduleLive(); return; }
    const L = lasso.current;
    if (L && e.pointerId === L.id) {
      const w = worldOf(e), p = L.pts[L.pts.length - 1];
      if (Math.hypot(w.x - p.x, w.y - p.y) * c.zoom > 2) { L.pts.push(w); scheduleLive(); }
      return;
    }
    const d = drag.current;
    if (d && e.pointerId === d.id) {
      const w = worldOf(e);
      const su = SU.current, sel = selRef.current, prevK = d.k;
      if (d.kind === "move") { d.dx = w.x - d.start.x; d.dy = w.y - d.start.y; }
      else {
        const vx = d.hx - d.ax, vy = d.hy - d.ay, den = vx * vx + vy * vy || 1;
        d.k = Math.min(30, Math.max(0.05, ((w.x - d.ax) * vx + (w.y - d.ay) * vy) / den));
      }
      if (su && sel) { // on a template, a selection can't be moved or scaled off the pages
        const outer = pagesBounds(su), nb = xformBox(sel.box, d);
        if (!inside(nb, outer)) { if (d.kind === "move") { const sh = shiftInto(nb, outer); d.dx += sh.dx; d.dy += sh.dy; } else d.k = prevK; }
      }
      scheduleLive();
      return;
    }
    if (pan.current && e.pointerId === pan.current.id) {
      const l = local(e), p = pan.current.last;
      setCam(c.x - (l.x - p.x) / c.zoom, c.y - (l.y - p.y) / c.zoom, c.zoom, true, true);
      pan.current.last = l;
      return;
    }
    const prev = touches.current.get(e.pointerId);
    if (t === "touch" && prev) {
      const l = local(e);
      touches.current.set(e.pointerId, l);
      if (touches.current.size === 1) setCam(c.x - (l.x - prev.x) / c.zoom, c.y - (l.y - prev.y) / c.zoom, c.zoom, true, true);
      else if (pinch.current) {
        const n = measure(), p = pinch.current, w = toWorld(c, p.mid.x, p.mid.y), z = clampZoom(c.zoom * n.dist / p.dist);
        setCam(w.x - n.mid.x / z, w.y - n.mid.y / z, z);
        pinch.current = n;
      }
    }
  };

  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const id = e.pointerId;
    if (e.pointerType === "touch") { touches.current.delete(id); if (touches.current.size < 2) pinch.current = null; }
    if (plug.current?.id === id) { const tool = plug.current.tool; plug.current = null; plugins.toolEvent(tool, "up", pev(e.nativeEvent, false)); return; }
    if (place.current?.id === id) {
      const pl = place.current; place.current = null;
      const item = placeDraft(pl);
      clear(liveCtx());
      if (item) commit({ removed: [], added: [], removedItems: [], addedItems: [item] });
      scheduleLive();
      return;
    }
    if (cur.current?.id === id) {
      const { stroke, input, rect: pr, snapped } = cur.current;
      const fin = snapped ? null : input.finish(); // the stabilizer lags a little: end the line where the pen really lifted
      if (fin && stroke.points.length) {
        const w = toWorld(cam.current, fin.x, fin.y), [wx, wy] = pr ? clampTo(pr, w.x, w.y) : [w.x, w.y], lp = stroke.points[stroke.points.length - 1];
        if (Math.hypot(lp[0] - wx, lp[1] - wy) > 0.3) stroke.points.push([r2(wx), r2(wy), lp[2], lp[3] + 1]);
      }
      cur.current = null; clearHold();
      if (stroke.points.length) commit({ removed: [], added: [stroke] }); // repaints base synchronously
      clear(liveCtx());
      return;
    }
    if (erase.current?.id === id) {
      const ses = erase.current; erase.current = null;
      commit({ removed: ses.removed, added: [...ses.added] }, true); // index was already updated while erasing
      scheduleLive();
      return;
    }
    if (lasso.current?.id === id) {
      const poly = lasso.current.pts; lasso.current = null;
      const r = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      for (const p of poly) { r.minX = Math.min(r.minX, p.x); r.maxX = Math.max(r.maxX, p.x); r.minY = Math.min(r.minY, p.y); r.maxY = Math.max(r.maxY, p.y); }
      const z = cam.current.zoom;
      if ((r.maxX - r.minX) * z < 6 && (r.maxY - r.minY) * z < 6) { // a tap: pick the ink under the pointer, else the item
        const p = poly[0], tol = 8 / z;
        const st = index.current.query({ minX: p.x - tol, minY: p.y - tol, maxX: p.x + tol, maxY: p.y + tol }).reverse().find((s) => strokeHit(s, p.x, p.y, tol));
        const it = st ? null : hitItem(items.current.values(), p.x, p.y);
        const pg = st || it ? null : (hitItem(items.current.values(), p.x, p.y, "pdf") as PdfPageItem | null);
        const group = pg ? [...items.current.values()].filter((i) => i.k === "pdf" && i.doc === pg.doc) : []; // tapping a page selects its whole document (move / scale / delete)
        setSelection(st ? [st] : [], it ? [it] : group);
      } else if (poly.length > 2) {
        // precise: strokes that cross the loop are cut along it, only the part inside is selected (the rest stays untouched)
        const whole: Stroke[] = [], cuts: { orig: Stroke; inside: Stroke[]; outside: Stroke[] }[] = [];
        for (const s of index.current.query(r)) { const sp = splitByLasso(s, poly, r); if (!sp) continue; if (!sp.outside.length) whole.push(s); else cuts.push({ orig: s, ...sp }); }
        const pickedItems = [...items.current.values()].filter((i) => i.k !== "pdf" && itemMostlyInside(itemBounds(i), poly, r));
        let picked = whole;
        if (cuts.length) {
          const op: Op = { removed: cuts.map((c) => c.orig), added: cuts.flatMap((c) => [...c.inside, ...c.outside]) };
          idxApply(op.removed, op.added); onOpRef.current(op); splitOp.current = op; // saved at once; undone (not in history) if you drop the selection without doing anything
          picked = [...whole, ...cuts.flatMap((c) => c.inside)];
          changed();
        }
        setSelection(picked, pickedItems, true);
      }
      scheduleLive();
      return;
    }
    if (drag.current?.id === id) {
      const d = drag.current, sel = selRef.current!;
      drag.current = null; hidden.current = null; hiddenItems.current = null;
      if (d.dx || d.dy || d.k !== 1) {
        const next = sel.strokes.map((s) => transformStroke(s, d.ax, d.ay, d.k, d.dx, d.dy));
        const nextI = sel.items.map((i) => transformItem(i, d.ax, d.ay, d.k, d.dx, d.dy));
        commit({ removed: sel.strokes, added: next, removedItems: sel.items, addedItems: nextI });
        setSelection(next, nextI);
      } else { doPaint(); scheduleLive(); }
      return;
    }
    if (pan.current?.id === id) pan.current = null;
    touches.current.delete(id);
    if (touches.current.size < 2) pinch.current = null;
  };

  const resizeTextTo = (worldX: number) => { // drag handle on the right edge of the text box being edited
    const e = editRef.current;
    if (!e) return;
    const su = SU.current, max = su ? pageRect(nearestPage(su, e.x, e.y), su.h).maxX - e.x : 4000;
    editRef.current = { ...e, w: Math.round(Math.min(max, Math.max(60, worldX - e.x))) };
    setEditing(editRef.current);
  };
  useEffect(() => { const t = taRef.current; if (t) { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; } }, [editing?.text, editing?.id, editing?.w, zoomPct]);
  useEffect(() => {
    if (!editing) return;
    const id = setTimeout(() => { const t = taRef.current; if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 0); // after the browser's own mousedown focus handling
    return () => clearTimeout(id);
  }, [editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (S.current.tool.includes(":") && !plugins.tools().some((t) => t.id === S.current.tool)) patch({ tool: "pen" }); }); // the active plugin tool was disabled

  const step = (f: number) => zoomAt(size.current.w / 2, size.current.h / 2, cam.current.zoom * f);
  const c0 = cam.current;
  return (
    <div className="ink-root">
      <AudioBar recs={recs} audio={audio} onStart={startRecording} onStop={stopRecording} onDelete={removeRec} onError={onError} />
      {overPct > 0 && <div className="over-hint" role="status"><span>Keep scrolling to add a page</span><i style={{ width: `${Math.round(overPct * 100)}%` }} /></div>}
      {pagesOpen && <PagesPanel su={setup} current={pageIdx} pages={pageInfos} clipPages={clipN} renderThumb={renderPageThumb} onGo={goPage} onAction={pageAction} onBookmark={bookmarkPage} onPickTemplate={() => void pickTpl()} onClose={() => setPagesOpen(false)} />}
      {smartOpen && <SmartPanel fs={fs} notePath={notePath} audio={audio} recs={recs} getStrokes={smartStrokes} getItems={smartItems} onClose={() => setSmartOpen(false)} onInsertText={(t) => insertText(t)} onNotice={onNotice} />}
      {conv && <ConvertDialog kind={conv.kind} strokes={conv.strokes} onInsert={insertConverted} onClose={() => setConv(null)} />}
      <Toolbar s={settings} patch={patch} canUndo={hist.current.u.length > 0} canRedo={hist.current.r.length > 0} undo={undo} redo={redo} selCount={selCount} del={deleteSel} onImage={() => fileEl.current?.click()} hasPdf={false} onExport={doExport} dark={dark} rec={rec} smart={{ on: smartOpen, toggle: () => { setSmartOpen(!smartOpen); setPagesOpen(false); } }} pagesBtn={{ on: pagesOpen, toggle: () => { setPagesOpen(!pagesOpen); setSmartOpen(false); } }} convert={{ can: !!selRef.current?.strokes.some((s) => s.tool === "pen"), run: startConvert }} lib={{ open: () => setLibTab(lastLibTab.current) }} onFont={chooseFont} focus={{ on: focus, toggle: () => setFocus((f) => !f) }} tpl={{ pages: setup?.n ?? 0, canRemove: lastPageEmpty(), onPick: pickTpl, onAdd: addPage, onRemove: removePage }} plugin={{ tools: plugins.tools(), buttons: plugins.buttons(), hasCommands: plugins.commands().length > 0, onButton: (p, id) => runPlugin(() => plugins.clickButton(p, id)), onCommands: runCommands }} />
      <input ref={fileEl} type="file" accept="image/png,image/jpeg,image/gif,image/webp,application/pdf,.pdf" multiple hidden
        onChange={(e) => { [...(e.target.files ?? [])].forEach((f) => addFile(f)); e.target.value = ""; }} />
      <div className="ink-wrap" ref={wrap}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const l = local(e), w = toWorld(cam.current, l.x, l.y);
          [...e.dataTransfer.files].forEach((f, n) => addFile(f, { x: w.x + n * 24, y: w.y + n * 24 }));
        }}>
        <canvas ref={baseEl} />
        <canvas ref={liveEl} className="live" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          onMouseDown={(e) => { if (S.current.tool === "text") e.preventDefault(); }} // keep focus on the text box we are about to open
          onDoubleClick={(e) => { const w = worldOf(e), hit = hitItem(items.current.values(), w.x, w.y, "text") as TextItem | null; if (hit) startEdit({ id: hit.id, x: hit.x, y: hit.y, w: hit.w, size: hit.size, color: hit.color, text: hit.text, orig: hit }); }}
          onPointerLeave={() => { hover.current = null; scheduleLive(); }} onContextMenu={(e) => e.preventDefault()} />
        {editing && (
          <textarea ref={taRef} className="ink-text" rows={1} spellCheck={false} value={editing.text} aria-label="Text box"
            style={{ left: (editing.x - c0.x) * c0.zoom, top: (editing.y - c0.y) * c0.zoom, width: editing.w * c0.zoom, fontSize: editing.size * c0.zoom, fontFamily: familyFor(editing.font), color: editing.color, ...(dark ? { background: "rgba(45,45,47,.92)" } : {}) }}
            onChange={(e) => { editRef.current = { ...editRef.current!, text: e.target.value }; setEditing(editRef.current); }}
            onBlur={finishEdit}
            onKeyDown={(e) => { if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key === "Enter")) { e.preventDefault(); finishEdit(); } }} />
        )}
        {editing && (
          <div className="ink-text-grip" role="separator" aria-orientation="vertical" aria-label="Drag to change the width of the text box" title="Drag to change the width of the text box"
            style={{ left: (editing.x - c0.x + editing.w) * c0.zoom - 5, top: (editing.y - c0.y) * c0.zoom, height: Math.max(24, taRef.current?.offsetHeight ?? 24) }}
            onMouseDown={(e) => e.preventDefault()} // keep the text box focused, or it would close
            onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { if (e.buttons) { const l = local(e); resizeTextTo(toWorld(cam.current, l.x, l.y).x); } }} />
        )}
        {setup && (
          <div className="nb-pager" role="group" aria-label="Pages">
            <button aria-label="Previous page" disabled={pageIdx <= 0} onClick={() => goPage(pageIdx - 1)}><Icon name="chevUp" size={16} /></button>
            <span className="cur">{pageIdx + 1}</span><span className="bar" aria-hidden /><span>{setup.n}</span>
            <button aria-label="Next page" disabled={pageIdx >= setup.n - 1} onClick={() => goPage(pageIdx + 1)}><Icon name="chevDown" size={16} /></button>
          </div>
        )}
        {libTab && (
          <LibraryDialog tab={libTab} onTab={(t) => { lastLibTab.current = t; setLibTab(t); }} onClose={() => setLibTab(null)}
            font={S.current.textFont} template={setup?.t ?? null}
            onFont={(id) => { chooseFont(id); if (S.current.tool !== "text" && !editRef.current) patch({ tool: "text" }); }}
            onTemplate={(id) => { setLibTab(null); void pickTpl(id); }} />
        )}
        <div className="ink-hud">
          <button aria-label="Zoom out" onClick={() => step(1 / 1.25)}>−</button>
          <span>{zoomPct}%</span>
          <button aria-label="Zoom in" onClick={() => step(1.25)}>+</button>
          <button onClick={() => fit()}>{setup ? "Fit page" : "Fit all"}</button>
          {!setup && <button onClick={() => setCam(0, 0, 1)}>Origin</button>}
          {showPerf && <span ref={statEl} className="perf" />}
        </div>
      </div>
    </div>
  );
}
