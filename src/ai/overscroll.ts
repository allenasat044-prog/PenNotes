/** "Keep scrolling past the end to add a page": collects the extra scrolling beyond the last page and says when it is enough. */
export interface OverState { acc: number; t: number; lockUntil: number }
export const newOver = (): OverState => ({ acc: 0, t: 0, lockUntil: 0 });
export const OVER_NEEDED = 300;   // screen pixels of extra scrolling
export const OVER_GAP_MS = 700;   // a pause longer than this starts the count again
export const OVER_LOCK_MS = 1400; // after a page is added, ignore the tail of the scroll so one flick adds one page
/** amount: screen pixels the view wanted to go past the end (<= 0 = not past the end). */
export function pushOver(s: OverState, amount: number, now: number, needed = OVER_NEEDED): { s: OverState; fire: boolean; pct: number } {
  if (amount <= 0) return { s: { ...s, acc: 0, t: now }, fire: false, pct: 0 };
  if (now < s.lockUntil) return { s: { ...s, t: now }, fire: false, pct: 0 };
  const acc = (now - s.t > OVER_GAP_MS ? 0 : s.acc) + amount;
  if (acc >= needed) return { s: { acc: 0, t: now, lockUntil: now + OVER_LOCK_MS }, fire: true, pct: 1 };
  return { s: { ...s, acc, t: now }, fire: false, pct: acc / needed };
}
