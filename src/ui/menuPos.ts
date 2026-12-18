/** Pure helpers for the popup menu (kept apart so they can be tested without a browser). */
export interface Pos { x: number; y: number }
/** Keep a menu of size w x h, opened at (x, y), fully inside a viewport of vw x vh (with a margin m). */
export function clampMenu(x: number, y: number, w: number, h: number, vw: number, vh: number, m = 8): Pos {
  return { x: Math.max(m, Math.min(x, vw - w - m)), y: Math.max(m, Math.min(y, vh - h - m)) };
}
/** Arrow-key movement: the next enabled item in direction `dir`, wrapping round (cur = -1: nothing highlighted yet). */
export function stepIndex(cur: number, dir: 1 | -1, items: { disabled?: boolean }[]): number {
  const n = items.length;
  let i = cur < 0 && dir < 0 ? 0 : cur; // nothing highlighted + arrow up: start just past the top so the first step lands on the last item
  for (let k = 0; k < n; k++) { i = (i + dir + n) % n; if (!items[i].disabled) return i; }
  return cur;
}
