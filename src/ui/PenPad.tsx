import { useEffect, useRef, useState } from "react";
import { mapPressure, tiltAngle } from "../ink/penInput";
import { setPrefs, type Prefs } from "../prefs";

/** A scribble pad that shows what the app receives from the pen and how it will write: the dot size follows the pressure the same way a stroke does. */
export function PenPad({ p }: { p: Prefs }) {
  const cv = useRef<HTMLCanvasElement>(null), last = useRef<{ x: number; y: number; r: number } | null>(null), peakRef = useRef(0);
  const [info, setInfo] = useState<{ type: string; raw: number; tilt: number } | null>(null), [peak, setPeak] = useState(0);
  useEffect(() => { // crisp on high-density screens
    const c = cv.current; if (!c) return;
    const r = c.getBoundingClientRect(), k = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * k); c.height = Math.round(r.height * k);
    c.getContext("2d")?.scale(k, k);
  }, []);
  const dab = (x: number, y: number, r: number) => {
    const c = cv.current, g = c?.getContext("2d"); if (!c || !g) return;
    g.fillStyle = getComputedStyle(c).color;
    const l = last.current, steps = l ? Math.max(1, Math.ceil(Math.hypot(x - l.x, y - l.y) / Math.max(0.6, r / 3))) : 1;
    for (let i = 1; i <= steps; i++) { const t = i / steps, px = l ? l.x + (x - l.x) * t : x, py = l ? l.y + (y - l.y) * t : y, pr = l ? l.r + (r - l.r) * t : r; g.beginPath(); g.arc(px, py, pr, 0, Math.PI * 2); g.fill(); }
    last.current = { x, y, r };
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), pen = e.pointerType === "pen";
    setInfo({ type: e.pointerType, raw: e.pressure, tilt: pen ? tiltAngle(e.tiltX, e.tiltY) : 0 });
    if (!(e.buttons & 1) && e.pressure === 0) return;             // hovering: show the readout only
    for (const ev of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) {
      const raw = pen ? ev.pressure : 0.5;
      if (pen && raw > peakRef.current) { peakRef.current = raw; setPeak(raw); }
      dab(ev.clientX - box.left, ev.clientY - box.top, 0.8 + 10 * mapPressure(raw > 0 ? raw : 0.5, p.pressureCurve, p.pressureMax));
    }
  };
  const clear = () => { const c = cv.current, g = c?.getContext("2d"); if (c && g) { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.restore(); } last.current = null; };
  const isPen = info?.type === "pen";
  return (
    <div className="penpad">
      <canvas ref={cv} aria-label="Pen test pad" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = null; onMove(e); }} onPointerMove={onMove} onPointerUp={() => { last.current = null; }} onPointerLeave={() => setInfo(null)} />
      <div className="pp-read" aria-live="polite">
        {!info ? "Move your pen over the pad and press: scribble to feel the response."
          : isPen ? `Pen detected · pressure ${info.raw.toFixed(2)} · tilt ${Math.round(info.tilt)}°`
          : `The app sees a ${info.type}, so there is no pressure. For an XP-Pen, install its driver and check that the driver's own test pad shows pressure.`}
      </div>
      <div className="pp-row">
        <span>Hardest press so far: {peak ? peak.toFixed(2) : "none yet"} · calibrated maximum: {p.pressureMax.toFixed(2)}</span>
        <button disabled={peak < 0.3} onClick={() => setPrefs({ pressureMax: peak })}>Use as my hardest press</button>
        <button disabled={p.pressureMax === 1 && !peak} onClick={() => { peakRef.current = 0; setPeak(0); setPrefs({ pressureMax: 1 }); }}>Reset</button>
        <button onClick={clear}>Clear pad</button>
      </div>
    </div>
  );
}
