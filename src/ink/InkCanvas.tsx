import { useEffect, useRef, useState } from "react";
import type React from "react";
import type { Stroke, View } from "../vault/types";
import { applyCamera, clampZoom, clear, fitCamera, paintBase, paintStroke, toWorld, type Camera } from "./render";
import { StrokeIndex } from "./spatial";

const INK = "#17202b", WIDTH = 4, PALM_MS = 600;
const r2 = (n: number) => Math.round(n * 100) / 100;
type Pt = { x: number; y: number };

/** Input model: pen & mouse draw. Fingers pan (1) and pinch-zoom (2). While a pen is
 *  near/in contact, touch is ignored (palm rejection). Space+drag or middle mouse pans.
 *  Wheel pans; Ctrl/Cmd+wheel (and trackpad pinch) zooms. */
export default function InkCanvas({ initial, view, onChange, onView }: { initial: Stroke[]; view?: View; onChange: (s: Stroke[]) => void; onView: (v: View) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const baseEl = useRef<HTMLCanvasElement>(null);
  const liveEl = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>(initial);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onViewRef = useRef(onView);
  onViewRef.current = onView;
  const index = useRef<StrokeIndex>(null!);
  if (!index.current) { index.current = new StrokeIndex(); for (const st of initial) index.current.add(st); }
  const cam = useRef<Camera>(view ?? { x: 0, y: 0, zoom: 1 });
  const needFit = useRef(!view && initial.length > 0); // no saved view: start by showing all the ink
  const viewTimer = useRef<number>();
  const perf = useRef(false);
  const statEl = useRef<HTMLSpanElement>(null);
  const [showPerf, setShowPerf] = useState(false);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const cur = useRef<{ id: number; stroke: Stroke; start: number } | null>(null);
  const touches = useRef(new Map<number, Pt>());
  const pinch = useRef<{ dist: number; mid: Pt } | null>(null);
  const pan = useRef<{ id: number; last: Pt } | null>(null);
  const lastPen = useRef(-1e9);
  const space = useRef(false);
  const raf = useRef({ base: 0, live: 0 });
  const [zoomPct, setZoomPct] = useState(Math.round((view?.zoom ?? 1) * 100));

  const baseCtx = () => baseEl.current!.getContext("2d")!;
  const liveCtx = () => liveEl.current!.getContext("2d", { desynchronized: true })!; // lower latency hint

  const scheduleBase = () => {
    if (raf.current.base) return;
    raf.current.base = requestAnimationFrame(() => {
      raf.current.base = 0;
      if (!baseEl.current) return;
      const t0 = performance.now();
      const st = paintBase(baseCtx(), index.current, cam.current, size.current.dpr);
      if (perf.current) {
        const ms = performance.now() - t0;
        const arr = ((window as unknown as { __penPerf?: number[] }).__penPerf ??= []);
        arr.push(ms); if (arr.length > 600) arr.shift();
        if (statEl.current) statEl.current.textContent = `${st.drawn}/${st.total} strokes · ${ms.toFixed(1)} ms`;
      }
    });
  };
  const scheduleLive = () => {
    if (raf.current.live) return;
    raf.current.live = requestAnimationFrame(() => {
      raf.current.live = 0;
      if (!liveEl.current) return;
      const ctx = liveCtx();
      clear(ctx);
      if (cur.current) { applyCamera(ctx, cam.current, size.current.dpr); paintStroke(ctx, cur.current.stroke, false); }
    });
  };
  const setCam = (x: number, y: number, zoom: number) => {
    cam.current = { x, y, zoom };
    setZoomPct(Math.round(zoom * 100));
    scheduleBase();
    window.clearTimeout(viewTimer.current);
    viewTimer.current = window.setTimeout(() => onViewRef.current({ x: cam.current.x, y: cam.current.y, zoom: cam.current.zoom }), 400);
  };
  const fit = () => {
    const b = index.current.bounds();
    if (!b) return setCam(0, 0, 1);
    const c = fitCamera(b, size.current.w, size.current.h);
    setCam(c.x, c.y, c.zoom);
  };
  const zoomAt = (sx: number, sy: number, target: number) => {
    const w = toWorld(cam.current, sx, sy), z = clampZoom(target);
    setCam(w.x - sx / z, w.y - sy / z, z);
  };

  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      size.current = { w: r.width, h: r.height, dpr };
      for (const c of [baseEl.current!, liveEl.current!]) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
      if (needFit.current && r.width > 0) { needFit.current = false; fit(); } else scheduleBase();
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
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && /INPUT|TEXTAREA/.test(t.tagName);
    const dn = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.code === "KeyP") { perf.current = !perf.current; setShowPerf(perf.current); scheduleBase(); return; }
      if (e.code === "Space" && !typing(e.target)) { space.current = true; e.preventDefault(); } };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") space.current = false; };
    window.addEventListener("keydown", dn); window.addEventListener("keyup", up);
    const rafs = raf.current;
    return () => {
      ro.disconnect(); cv.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", dn); window.removeEventListener("keyup", up);
      cancelAnimationFrame(rafs.base); cancelAnimationFrame(rafs.live); window.clearTimeout(viewTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = liveEl.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const measure = () => {
    const [a, b] = [...touches.current.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };
  const addPoints = (e: React.PointerEvent) => {
    const d = cur.current!, ne = e.nativeEvent, pen = ne.pointerType === "pen";
    const co = ne.getCoalescedEvents?.();
    for (const ev of co && co.length ? co : [ne]) {
      const l = local(ev), w = toWorld(cam.current, l.x, l.y);
      const pr = pen ? (ev.pressure > 0 ? ev.pressure : 0.5) : 0.5;
      d.stroke.points.push([r2(w.x), r2(w.y), Math.round(pr * 1000) / 1000, Math.max(0, Math.round(ev.timeStamp - d.start))]);
    }
  };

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
    if (t === "mouse" && (e.button === 1 || space.current)) {
      pan.current = { id: e.pointerId, last: local(e) };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0 || cur.current) return; // pen eraser/barrel buttons come in Stage 4
    e.currentTarget.setPointerCapture(e.pointerId);
    cur.current = {
      id: e.pointerId, start: e.nativeEvent.timeStamp,
      stroke: { id: crypto.randomUUID(), tool: "pen", color: INK, width: WIDTH, t0: Date.now(), simulatePressure: t !== "pen", points: [] },
    };
    addPoints(e);
    scheduleLive();
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const t = e.pointerType, c = cam.current;
    if (t === "pen") {
      lastPen.current = performance.now(); // hover counts, so a palm landing before contact is rejected
      if (touches.current.size) { touches.current.clear(); pinch.current = null; }
    }
    if (cur.current && e.pointerId === cur.current.id) { addPoints(e); scheduleLive(); return; }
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
        const n = measure(), p = pinch.current, w = toWorld(c, p.mid.x, p.mid.y);
        const z = clampZoom(c.zoom * n.dist / p.dist);
        setCam(w.x - n.mid.x / z, w.y - n.mid.y / z, z); // keeps the pinched world point under the fingers
        pinch.current = n;
      }
    }
  };

  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (cur.current && e.pointerId === cur.current.id) {
      const { stroke } = cur.current;
      cur.current = null;
      clear(liveCtx());
      if (stroke.points.length) {
        strokes.current.push(stroke);
        index.current.add(stroke);
        const ctx = baseCtx();
        applyCamera(ctx, cam.current, size.current.dpr);
        paintStroke(ctx, stroke);
        onChangeRef.current(strokes.current); // -> NoteView autosave pipeline
      }
      return;
    }
    if (pan.current?.id === e.pointerId) pan.current = null;
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
  };

  const step = (f: number) => zoomAt(size.current.w / 2, size.current.h / 2, cam.current.zoom * f);
  return (
    <div className="ink-wrap" ref={wrap}>
      <canvas ref={baseEl} />
      <canvas ref={liveEl} className="live" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
        onPointerCancel={onUp} onContextMenu={(e) => e.preventDefault()} />
      <div className="ink-hud">
        <button aria-label="Zoom out" onClick={() => step(1 / 1.25)}>−</button>
        <span>{zoomPct}%</span>
        <button aria-label="Zoom in" onClick={() => step(1.25)}>+</button>
        <button onClick={fit}>Fit all</button>
        <button onClick={() => setCam(0, 0, 1)}>Origin</button>
        {showPerf && <span ref={statEl} className="perf" />}
      </div>
    </div>
  );
}
