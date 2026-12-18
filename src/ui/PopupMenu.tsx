import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Icon, { type IconName } from "./icons";
import { clampMenu, stepIndex, type Pos } from "./menuPos";

export interface MenuItem { id: string; label: string; icon?: IconName; danger?: boolean; checked?: boolean; sepBefore?: boolean; disabled?: boolean }
interface Req { at: Pos; items: MenuItem[]; res: (v: string | null) => void }

// Where the person last pressed: a menu opened from a button or a right-click appears right there.
let lastPtr = { x: 0, y: 0, t: 0 };
if (typeof window !== "undefined") window.addEventListener("pointerdown", (e) => { lastPtr = { x: e.clientX, y: e.clientY, t: Date.now() }; }, true);
function anchor(): Pos {
  if (Date.now() - lastPtr.t < 2000) return { x: lastPtr.x, y: lastPtr.y + 6 };
  const r = (document.activeElement as HTMLElement | null)?.getBoundingClientRect?.(); // opened with the keyboard: under the focused button
  return r ? { x: r.left, y: r.bottom + 4 } : { x: 40, y: 40 };
}

/** A small pop-up menu with an icon in front of each item (like the Notability note menu). `show` resolves to the chosen item id, or null. */
export function usePopupMenu() {
  const [req, setReq] = useState<Req | null>(null);
  const show = (items: MenuItem[], at?: Pos) => new Promise<string | null>((res) => setReq((old) => { old?.res(null); return { at: at ?? anchor(), items, res }; }));
  const node = req && <PopupView key={req.items.map((i) => i.id).join("|") + req.at.x + req.at.y} req={req} done={(v) => { req.res(v); setReq(null); }} />;
  return { show, node };
}

function PopupView({ req, done }: { req: Req; done: (v: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Pos>(req.at), [idx, setIdx] = useState(-1);
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setPos(clampMenu(req.at.x, req.at.y, r.width, r.height, window.innerWidth, window.innerHeight));
    ref.current!.focus();
  }, []);
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) done(null); };
    const close = () => done(null);
    window.addEventListener("pointerdown", away, true); window.addEventListener("blur", close); window.addEventListener("resize", close);
    return () => { window.removeEventListener("pointerdown", away, true); window.removeEventListener("blur", close); window.removeEventListener("resize", close); };
  }, []);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); done(null); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setIdx(stepIndex(idx, e.key === "ArrowDown" ? 1 : -1, req.items)); }
    else if ((e.key === "Enter" || e.key === " ") && idx >= 0) { e.preventDefault(); done(req.items[idx].id); }
  };
  return (
    <div ref={ref} className="pmenu" role="menu" tabIndex={-1} style={{ left: pos.x, top: pos.y }} onKeyDown={key} onContextMenu={(e) => e.preventDefault()}>
      {req.items.map((it, i) => (
        <div key={it.id} role="none">
          {it.sepBefore && <div className="pm-sep" role="separator" />}
          <button role="menuitem" className={`pm-item${it.danger ? " danger" : ""}${i === idx ? " on" : ""}`} disabled={it.disabled} onMouseEnter={() => !it.disabled && setIdx(i)} onClick={() => done(it.id)}>
            <span className="pm-ico">{it.icon && <Icon name={it.icon} size={19} />}</span>
            <span className="pm-label">{it.label}</span>
            {it.checked && <span className="pm-check"><Icon name="check" size={17} /></span>}
          </button>
        </div>
      ))}
    </div>
  );
}
