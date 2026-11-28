import { useEffect, useRef, useState } from "react";
import type React from "react";
import type { Stroke, View } from "../vault/types";
import { applyCamera, clampZoom, clear, fitCamera, paintBase, paintStroke, toWorld, type Camera } from "./render";
import { StrokeIndex } from "./spatial";
import { strokeBounds, type Rect } from "./bounds";
import { eraseSplit, pointInPoly, transformStroke } from "./edit";
import { recognize } from "./shapes";
import Toolbar, { loadSettings, saveSettings, type Settings, type ToolName } from "./Toolbar";
import { registerEditor } from "../flushRegistry";

const PALM_MS = 600, HOLD_MS = 600, MAX_HIST = 300, ACCENT = "#2554d6";
const r2 = (n: number) => Math.round(n * 100) / 100;
type Pt = { x: number; y: number };
type Op = { removed: Stroke[]; added: Stroke[] }; // every edit is "remove these, add those" -> trivially undoable
type Drag = { id: number; kind: "move" | "scale"; start: Pt; ax: number; ay: number; hx: number; hy: number; dx: number; dy: number; k: number };

/** Input model: pen & mouse use the active tool. Fingers pan (1) / pinch-zoom (2), ignored while a pen is near.
 *  Space+drag or middle mouse pans. Wheel pans; Ctrl/Cmd+wheel zooms. Pen eraser end = eraser. */
export default function InkCanvas({ initial, view, onChange, onView }: { initial: Stroke[]; view?: View; onChange: (s: Stroke[]) => void; onView: (v: View) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const baseEl = useRef<HTMLCanvasElement>(null);
  const liveEl = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>(initial);
  const onChangeRef = useRef(onChange); onChangeRef.current = onChange;
  const onViewRef = useRef(onView); onViewRef.current = onView;
  const index = useRef<StrokeIndex>(null!);
  if (!index.current) { index.current = new StrokeIndex(); for (const st of initial) index.current.add(st); }
  const cam = useRef<Camera>(view ?? { x: 0, y: 0, zoom: 1 });
  const needFit = useRef(!view && initial.length > 0);
  const viewTimer = useRef<number>();
  const perf = useRef(false);
  const statEl = useRef<HTMLSpanElement>(null);
  const [showPerf, setShowPerf] = useState(false);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const raf = useRef({ base: 0, live: 0 });
  const [zoomPct, setZoomPct] = useState(Math.round((view?.zoom ?? 1) * 100));

  // tools / settings
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const S = useRef(settings); S.current = settings;
  // pointer state
  const cur = useRef<{ id: number; stroke: Stroke; start: number; snapped?: boolean } | null>(null);
  const erase = useRef<{ id: number; last: Pt; r: number; mode: "stroke" | "pixel"; removed: Stroke[]; added: Set<Stroke> } | null>(null);
  const lasso = useRef<{ id: number; pts: Pt[] } | null>(null);
  const drag = useRef<Drag | null>(null);
  const hidden = useRef<Set<Stroke> | null>(null);
  const selRef = useRef<{ strokes: Stroke[]; box: Rect } | null>(null);
  const [selCount, setSelCount] = useState(0);
  const hover = useRef<Pt | null>(null);
  const hold = useRef<{ ax: number; ay: number; timer: number } | null>(null);
  const touches = useRef(new Map<number, Pt>());
  const pinch = useRef<{ dist: number; mid: Pt } | null>(null);
  const pan = useRef<{ id: number; last: Pt } | null>(null);
  const lastPen = useRef(-1e9);
  const space = useRef(false);
  // history
  const hist = useRef<{ u: Op[]; r: Op[] }>({ u: [], r: [] });
  const [, setVer] = useState(0);
  const api = useRef<{ undo(): void; redo(): void; del(): void; tool(t: ToolName): void }>(null!);

  const baseCtx = () => baseEl.current!.getContext("2d")!;
  const liveCtx = () => liveEl.current!.getContext("2d", { desynchronized: true })!;

  // ---------- painting ----------
  const doPaint = () => {
    if (!baseEl.current) return;
    const t0 = performance.now();
    const st = paintBase(baseCtx(), index.current, cam.current, size.current.dpr, hidden.current);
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
    if (cur.current) paintStroke(ctx, cur.current.stroke, false);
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
    if (S.current.tool === "eraser" && hover.current) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.strokeStyle = "rgba(40,50,60,.7)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(hover.current.x, hover.current.y, S.current.eraserSize, 0, Math.PI * 2); ctx.stroke();
    }
  };
  const scheduleLive = () => {
    if (raf.current.live) return;
    raf.current.live = requestAnimationFrame(() => { raf.current.live = 0; paintLive(); });
  };

  // ---------- camera ----------
  const setCam = (x: number, y: number, zoom: number) => {
    cam.current = { x, y, zoom };
    setZoomPct(Math.round(zoom * 100));
    scheduleBase(); scheduleLive();
    window.clearTimeout(viewTimer.current);
    viewTimer.current = window.setTimeout(() => onViewRef.current({ x: cam.current.x, y: cam.current.y, zoom: cam.current.zoom }), 400);
  };
  const zoomAt = (sx: number, sy: number, target: number) => {
    const w = toWorld(cam.current, sx, sy), z = clampZoom(target);
    setCam(w.x - sx / z, w.y - sy / z, z);
  };
  const fit = () => {
    const b = index.current.bounds();
    if (!b) return setCam(0, 0, 1);
    const c = fitCamera(b, size.current.w, size.current.h);
    setCam(c.x, c.y, c.zoom);
  };

  // ---------- selection + history ----------
  const setSelection = (list: Stroke[] | null) => {
    if (!list || !list.length) { selRef.current = null; setSelCount(0); scheduleLive(); return; }
    const box = { ...strokeBounds(list[0]) };
    for (const s of list) { const b = strokeBounds(s); box.minX = Math.min(box.minX, b.minX); box.minY = Math.min(box.minY, b.minY); box.maxX = Math.max(box.maxX, b.maxX); box.maxY = Math.max(box.maxY, b.maxY); }
    selRef.current = { strokes: list, box };
    setSelCount(list.length);
    scheduleLive();
  };
  const arrApply = (rem: Stroke[], add: Stroke[]) => {
    if (rem.length) { const set = new Set(rem); strokes.current = strokes.current.filter((s) => !set.has(s)); }
    for (const s of add) strokes.current.push(s);
  };
  const idxApply = (rem: Stroke[], add: Stroke[]) => { rem.forEach((s) => index.current.remove(s)); add.forEach((s) => index.current.add(s)); };
  const changed = () => {
    const sel = selRef.current;
    if (sel && sel.strokes.some((s) => !index.current.has(s))) setSelection(null);
    doPaint(); scheduleLive();
    onChangeRef.current(strokes.current); // -> NoteView autosave
    setVer((v) => v + 1);
  };
  const commit = (op: Op, indexDone = false) => {
    if (!op.removed.length && !op.added.length) return;
    arrApply(op.removed, op.added);
    if (!indexDone) idxApply(op.removed, op.added);
    hist.current.u.push(op);
    if (hist.current.u.length > MAX_HIST) hist.current.u.shift();
    hist.current.r = [];
    changed();
  };
  const undo = () => { const op = hist.current.u.pop(); if (!op) return; arrApply(op.added, op.removed); idxApply(op.added, op.removed); hist.current.r.push(op); changed(); };
  const redo = () => { const op = hist.current.r.pop(); if (!op) return; arrApply(op.removed, op.added); idxApply(op.removed, op.added); hist.current.u.push(op); changed(); };
  const deleteSel = () => { const sel = selRef.current; if (sel) commit({ removed: sel.strokes, added: [] }); };
  const patch = (p: Partial<Settings>) => {
    setSettings((s) => { const n = { ...s, ...p }; saveSettings(n); return n; });
    if (p.tool && p.tool !== "lasso") setSelection(null);
  };
  api.current = { undo, redo, del: deleteSel, tool: (t) => patch({ tool: t }) };

  // ---------- setup ----------
  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      size.current = { w: r.width, h: r.height, dpr };
      for (const c of [baseEl.current!, liveEl.current!]) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
      if (needFit.current && r.width > 0) { needFit.current = false; fit(); } else { scheduleBase(); scheduleLive(); }
    });
    ro.observe(el);
    const cv = liveEl.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect(), c = cam.current;
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX - r.left, e.clientY - r.top, c.zoom * Math.exp(-e.deltaY * 0.01));
      else setCam(c.x + e.deltaX / c.zoom, c.y + e.deltaY / c.zoom, c.zoom);
    };
    cv.addEventListener("wheel", onWheel, { passive: false });
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(t.tagName);
    const dn = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.ctrlKey && e.shiftKey && e.code === "KeyP") { perf.current = !perf.current; setShowPerf(perf.current); scheduleBase(); return; }
      if (mod && e.code === "KeyY") { e.preventDefault(); api.current.redo(); return; }
      if (mod && e.code === "KeyZ") { if (!window.pen) { e.preventDefault(); (e.shiftKey ? api.current.redo : api.current.undo)(); } return; } // desktop app: handled by the menu
      if (e.code === "Space") { space.current = true; e.preventDefault(); return; }
      if (mod || e.altKey) return;
      const t: Record<string, ToolName> = { KeyP: "pen", KeyH: "highlighter", KeyE: "eraser", KeyL: "lasso" };
      if (t[e.code]) api.current.tool(t[e.code]);
      else if (e.code === "Delete" || e.code === "Backspace") api.current.del();
      else if (e.code === "Escape") setSelection(null);
    };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") space.current = false; };
    window.addEventListener("keydown", dn); window.addEventListener("keyup", up);
    const unreg = registerEditor({ undo: () => api.current.undo(), redo: () => api.current.redo() });
    const rafs = raf.current;
    return () => {
      ro.disconnect(); cv.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", dn); window.removeEventListener("keyup", up); unreg();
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
    const pen = e.nativeEvent.pointerType === "pen";
    for (const ev of events(e)) {
      const w = worldOf(ev), pr = pen ? (ev.pressure > 0 ? ev.pressure : 0.5) : 0.5;
      d.stroke.points.push([r2(w.x), r2(w.y), Math.round(pr * 1000) / 1000, Math.max(0, Math.round(ev.timeStamp - d.start))]);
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
      if (pts) { c.stroke.points = pts; c.snapped = true; scheduleLive(); }
    }, HOLD_MS) };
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
      if (cur.current || performance.now() - lastPen.current < PALM_MS) return; // palm rejection
      touches.current.set(e.pointerId, local(e));
      e.currentTarget.setPointerCapture(e.pointerId);
      if (touches.current.size === 2) pinch.current = measure();
      return;
    }
    if (t === "pen") { lastPen.current = performance.now(); touches.current.clear(); pinch.current = null; }
    if (t === "mouse" && (e.button === 1 || space.current)) { pan.current = { id: e.pointerId, last: local(e) }; e.currentTarget.setPointerCapture(e.pointerId); return; }
    const eraserEnd = t === "pen" && (e.button === 5 || (e.buttons & 32) !== 0);
    if (e.button !== 0 && !eraserEnd) return;
    if (cur.current || erase.current || lasso.current || drag.current) return;
    const tool: ToolName = eraserEnd ? "eraser" : S.current.tool;
    const sp = local(e), w = toWorld(cam.current, sp.x, sp.y);
    e.currentTarget.setPointerCapture(e.pointerId);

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
        if (drag.current) { hidden.current = new Set(sel.strokes); scheduleBase(); scheduleLive(); return; }
        setSelection(null);
      }
      lasso.current = { id: e.pointerId, pts: [w] };
      scheduleLive();
      return;
    }
    const hl = tool === "highlighter", st = S.current;
    cur.current = {
      id: e.pointerId, start: e.nativeEvent.timeStamp,
      stroke: { id: crypto.randomUUID(), tool: hl ? "highlighter" : "pen", color: hl ? st.hlColor : st.penColor, width: hl ? st.hlWidth : st.penWidth, t0: Date.now(), simulatePressure: t !== "pen", points: [] },
    };
    addPoints(e); armHold(e); scheduleLive();
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const t = e.pointerType, c = cam.current;
    if (t === "pen") {
      lastPen.current = performance.now(); // hover counts, so a palm landing before contact is rejected
      if (touches.current.size) { touches.current.clear(); pinch.current = null; }
    }
    if (S.current.tool === "eraser" && t !== "touch") { hover.current = local(e); if (!erase.current) scheduleLive(); }
    if (cur.current && e.pointerId === cur.current.id) { addPoints(e); armHold(e); scheduleLive(); return; }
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
      if (d.kind === "move") { d.dx = w.x - d.start.x; d.dy = w.y - d.start.y; }
      else {
        const vx = d.hx - d.ax, vy = d.hy - d.ay, den = vx * vx + vy * vy || 1;
        d.k = Math.min(30, Math.max(0.05, ((w.x - d.ax) * vx + (w.y - d.ay) * vy) / den));
      }
      scheduleLive();
      return;
    }
    if (pan.current && e.pointerId === pan.current.id) {
      const l = local(e), p = pan.current.last;
      setCam(c.x - (l.x - p.x) / c.zoom, c.y - (l.y - p.y) / c.zoom, c.zoom);
      pan.current.last = l;
      return;
    }
    const prev = touches.current.get(e.pointerId);
    if (t === "touch" && prev) {
      const l = local(e);
      touches.current.set(e.pointerId, l);
      if (touches.current.size === 1) setCam(c.x - (l.x - prev.x) / c.zoom, c.y - (l.y - prev.y) / c.zoom, c.zoom);
      else if (pinch.current) {
        const n = measure(), p = pinch.current, w = toWorld(c, p.mid.x, p.mid.y), z = clampZoom(c.zoom * n.dist / p.dist);
        setCam(w.x - n.mid.x / z, w.y - n.mid.y / z, z);
        pinch.current = n;
      }
    }
  };

  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const id = e.pointerId;
    if (cur.current?.id === id) {
      const { stroke } = cur.current;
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
      if (poly.length > 2) {
        const r = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        for (const p of poly) { r.minX = Math.min(r.minX, p.x); r.maxX = Math.max(r.maxX, p.x); r.minY = Math.min(r.minY, p.y); r.maxY = Math.max(r.maxY, p.y); }
        const picked = index.current.query(r).filter((s) => { let n = 0; for (const p of s.points) if (pointInPoly(p[0], p[1], poly)) n++; return n >= s.points.length / 2; });
        setSelection(picked);
      }
      scheduleLive();
      return;
    }
    if (drag.current?.id === id) {
      const d = drag.current, sel = selRef.current!;
      drag.current = null; hidden.current = null;
      if (d.dx || d.dy || d.k !== 1) {
        const next = sel.strokes.map((s) => transformStroke(s, d.ax, d.ay, d.k, d.dx, d.dy));
        commit({ removed: sel.strokes, added: next });
        setSelection(next);
      } else { doPaint(); scheduleLive(); }
      return;
    }
    if (pan.current?.id === id) pan.current = null;
    touches.current.delete(id);
    if (touches.current.size < 2) pinch.current = null;
  };

  const step = (f: number) => zoomAt(size.current.w / 2, size.current.h / 2, cam.current.zoom * f);
  return (
    <div className="ink-root">
      <Toolbar s={settings} patch={patch} canUndo={hist.current.u.length > 0} canRedo={hist.current.r.length > 0} undo={undo} redo={redo} selCount={selCount} del={deleteSel} />
      <div className="ink-wrap" ref={wrap}>
        <canvas ref={baseEl} />
        <canvas ref={liveEl} className="live" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          onPointerLeave={() => { hover.current = null; scheduleLive(); }} onContextMenu={(e) => e.preventDefault()} />
        <div className="ink-hud">
          <button aria-label="Zoom out" onClick={() => step(1 / 1.25)}>−</button>
          <span>{zoomPct}%</span>
          <button aria-label="Zoom in" onClick={() => step(1.25)}>+</button>
          <button onClick={fit}>Fit all</button>
          <button onClick={() => setCam(0, 0, 1)}>Origin</button>
          {showPerf && <span ref={statEl} className="perf" />}
        </div>
      </div>
    </div>
  );
}
