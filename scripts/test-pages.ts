// Run: npx tsx scripts/test-pages.ts   (page operations: add, duplicate, cut / copy / paste, clear, delete, move, bookmarks)
import { MAX_PAGES, PAGE_GAP, PAGE_H, normalizeSetup } from "../src/templates/pages";
import { assignToPages, layoutAdd, layoutClear, layoutDelete, layoutDuplicate, layoutMove, layoutPaste, pageSig, pageText, relayout, toClip, toggleBookmark, type Bucket } from "../src/ink/pageOps";
import type { Item, PageSetup, Stroke, TextItem } from "../src/vault/types";
let fails = 0; const ok = (c: unknown, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const stride = PAGE_H + PAGE_GAP, top = (i: number) => i * stride;
let seq = 0;
const stroke = (page: number, tag: string): Stroke => ({ id: `s${++seq}`, tool: "pen", color: tag, width: 2, t0: 0, points: [[100, top(page) + 200, 0.5, 0], [200, top(page) + 260, 0.5, 10]] });
const text = (page: number, tag: string): TextItem => ({ id: `t${++seq}`, k: "text", x: 50, y: top(page) + 80, w: 200, text: tag, size: 20, color: "#000" });
/** A tiny model of the canvas: the strokes and items, changed by an undo step the way the app changes them. */
const state = (n: number, perPage: string[][]) => { const st: Stroke[] = [], it: Item[] = []; perPage.forEach((tags, p) => tags.forEach((t) => { st.push(stroke(p, t)); it.push(text(p, "T" + t)); })); return { su: { t: "ruled", n } as PageSetup, st, it }; };
const applyOp = (cur: { st: Stroke[]; it: Item[] }, op: { removed: Stroke[]; added: Stroke[]; removedItems?: Item[]; addedItems?: Item[] }) => {
  const rm = new Set(op.removed), rmi = new Set(op.removedItems ?? []);
  return { st: [...cur.st.filter((s) => !rm.has(s)), ...op.added], it: [...cur.it.filter((i) => !rmi.has(i)), ...(op.addedItems ?? [])] };
};
/** page -> sorted list of stroke tags on it */
const tags = (su: PageSetup, st: Stroke[], it: Item[]) => assignToPages(su, st, it).map((b) => b.strokes.map((s) => s.color).sort().join(""));
const itemTags = (su: PageSetup, st: Stroke[], it: Item[]) => assignToPages(su, st, it).map((b) => b.items.map((i) => (i.k === "text" ? i.text : "")).sort().join(","));
const run = (s: ReturnType<typeof state>, layout: ReturnType<typeof layoutAdd>) => { const b = assignToPages(s.su, s.st, s.it), r = relayout(s.su, b, layout); const next = applyOp(s, r.op); return { ...r, ...next }; };

// ---- which page things belong to ----
{
  const s = state(3, [["a"], ["b", "c"], []]);
  const b = assignToPages(s.su, s.st, s.it);
  ok(b.length === 3 && b[0].strokes.length === 1 && b[1].strokes.length === 2 && b[2].strokes.length === 0 && b[1].items.length === 2, "strokes and text are sorted into the pages they are on");
  const gap: Stroke = { id: "g", tool: "pen", color: "g", width: 2, t0: 0, points: [[10, top(0) + PAGE_H + 40, 0.5, 0], [20, top(0) + PAGE_H + 44, 0.5, 1]] };
  ok(assignToPages(s.su, [gap], [])[0].strokes.length + assignToPages(s.su, [gap], [])[1].strokes.length === 1, "something in the gap between two pages goes to the nearest one");
  ok(pageText(b[1]).includes("tb") && pageSig(b[0]) !== pageSig(b[1]) && pageSig(b[0]) === pageSig(assignToPages(s.su, s.st, s.it)[0]), "page text for searching; each page has its own fingerprint");
  const before = pageSig(b[0]); (s.it[0] as TextItem).text = "changed"; ok(pageSig(assignToPages(s.su, s.st, s.it)[0]) !== before, "editing the text on a page changes its fingerprint (its preview is redrawn)");
}
// ---- add a page ----
{
  const s = state(3, [["a"], ["b"], ["c"]]);
  const r = run(s, layoutAdd(3, 0));
  ok(r.setup.n === 4 && tags(r.setup, r.st, r.it).join("|") === "a||b|c", "add page after page 1: a blank page appears, the pages below move down");
  ok(itemTags(r.setup, r.st, r.it).join("|") === "Ta||Tb|Tc", "text moves with its page");
  ok(r.op.setupFrom === s.su && r.op.setupTo === r.setup && r.op.removed.length === 2, "the undo step remembers the old and new page count");
  const end = run(s, layoutAdd(3, 2)); ok(end.setup.n === 4 && end.op.removed.length === 0 && tags(end.setup, end.st, end.it).join("|") === "a|b|c|", "add after the last page moves nothing");
  const ids = new Set(r.st.map((x) => x.id)); ok(ids.size === r.st.length, "no two strokes share an id after the change");
}
// ---- delete ----
{
  const s = state(4, [["a"], ["b"], ["c"], ["d"]]); s.su.bm = [1, 3];
  const r = run(s, layoutDelete(4, [1]));
  ok(r.setup.n === 3 && tags(r.setup, r.st, r.it).join("|") === "a|c|d" && itemTags(r.setup, r.st, r.it).join("|") === "Ta|Tc|Td", "delete page 2: its writing goes, the pages below move up");
  ok(JSON.stringify(r.setup.bm) === "[2]", "bookmarks follow their pages (the bookmark on the deleted page disappears)");
  const two = run(s, layoutDelete(4, [0, 2])); ok(tags(two.setup, two.st, two.it).join("|") === "b|d" && two.setup.n === 2, "delete several pages at once");
  const all = run(s, layoutDelete(4, [0, 1, 2, 3])); ok(all.setup.n === 1 && all.st.length === 0 && all.it.length === 0, "deleting every page leaves one empty page");
}
// ---- clear ----
{
  const s = state(3, [["a"], ["b", "x"], ["c"]]);
  const r = run(s, layoutClear(3, [1]));
  ok(r.setup.n === 3 && tags(r.setup, r.st, r.it).join("|") === "a||c" && r.op.added.length === 0 && r.op.removed.length === 2, "clear page: only that page is emptied, nothing else moves");
}
// ---- duplicate ----
{
  const s = state(2, [["a"], ["b"]]);
  const r = run(s, layoutDuplicate(2, [0]));
  ok(r.setup.n === 3 && tags(r.setup, r.st, r.it).join("|") === "a|a|b" && itemTags(r.setup, r.st, r.it).join("|") === "Ta|Ta|Tb", "duplicate: a copy of page 1 appears right after it");
  const copyIds = new Set(r.st.map((x) => x.id)); ok(copyIds.size === 3 && r.it.every((i, k, a) => a.findIndex((j) => j.id === i.id) === k), "copies get their own ids");
  const orig = s.st[0]; ok(r.st.includes(orig), "the original page is not touched");
  const multi = run(state(3, [["a"], ["b"], ["c"]]), layoutDuplicate(3, [0, 1])); ok(tags(multi.setup, multi.st, multi.it).join("|") === "a|b|a|b|c", "duplicate two pages: the copies go after the last one, in order");
}
// ---- move ----
{
  const s = state(3, [["a"], ["b"], ["c"]]);
  const down = layoutMove(3, [0], 1)!, r = run(s, down);
  ok(tags(r.setup, r.st, r.it).join("|") === "b|a|c" && r.setup.n === 3, "move page down swaps it with the next");
  const up = run(s, layoutMove(3, [2], -1)!); ok(tags(up.setup, up.st, up.it).join("|") === "a|c|b", "move page up");
  ok(layoutMove(3, [0], -1) === null && layoutMove(3, [2], 1) === null && layoutMove(3, [0, 1], -1) === null, "no move past the top or bottom");
  const blk = run(state(4, [["a"], ["b"], ["c"], ["d"]]), layoutMove(4, [1, 2], 1)!); ok(tags(blk.setup, blk.st, blk.it).join("|") === "a|d|b|c", "several pages move together");
  const bm = state(3, [["a"], ["b"], ["c"]]); bm.su.bm = [0]; const mv = run(bm, layoutMove(3, [0], 1)!); ok(JSON.stringify(mv.setup.bm) === "[1]", "a bookmark moves with its page");
}
// ---- copy / cut / paste (also into another note) ----
{
  const s = state(3, [["a"], ["b"], ["c"]]);
  const clip = toClip(s.su, assignToPages(s.su, s.st, s.it), [1, 2]);
  ok(clip.length === 2 && clip[0].strokes[0].points[0][1] === 200 && clip[1].strokes[0].points[0][1] === 200, "copied pages remember where things are on the page, not on the canvas");
  const r = run(s, layoutPaste(3, 0, clip));
  ok(r.setup.n === 5 && tags(r.setup, r.st, r.it).join("|") === "a|b|c|b|c" && itemTags(r.setup, r.st, r.it).join("|") === "Ta|Tb|Tc|Tb|Tc", "paste after page 1: the pages come in right after it, the rest moves down");
  const other = state(2, [["x"], ["y"]]);
  const p = run(other, layoutPaste(2, 1, clip)); ok(tags(p.setup, p.st, p.it).join("|") === "x|y|b|c", "pasting into another note works");
  const again = run(other, layoutPaste(2, 1, clip)); ok(again.st.every((x) => !clip.some((c) => c.strokes.some((cs) => cs.id === x.id))), "pasted strokes never reuse the clipboard's ids (paste twice is safe)");
  const cut = run(s, layoutDelete(3, [1, 2])); ok(tags(cut.setup, cut.st, cut.it).join("|") === "a", "cut = copy + delete");
}
// ---- limits and bookmarks ----
{
  const big = state(MAX_PAGES, [[]]); let msg = ""; try { run(big, layoutAdd(MAX_PAGES, 0)); } catch (e) { msg = (e as Error).message; }
  ok(msg.includes(String(MAX_PAGES)), "a note cannot grow past the page limit (a clear message)");
  let su: PageSetup = { t: "ruled", n: 4 };
  su = toggleBookmark(su, 2); su = toggleBookmark(su, 0); ok(JSON.stringify(su.bm) === "[0,2]", "bookmarks are kept in order");
  su = toggleBookmark(toggleBookmark(su, 0), 2); ok(su.bm === undefined && !("bm" in su), "removing the last bookmark leaves a plain setup");
  ok(JSON.stringify(normalizeSetup({ t: "ruled", n: 3, bm: [2, 0, 2, 9, -1, 1.5, "x"] })) === JSON.stringify({ t: "ruled", n: 3, bm: [0, 2] }) && normalizeSetup({ t: "ruled", n: 3, bm: [] })!.bm === undefined && normalizeSetup({ t: "ruled", n: 3, bm: "no" })!.bm === undefined, "saved bookmarks are cleaned up when a note is opened");
  const tall = relayout({ t: "ruled", n: 2, h: 1500 }, assignToPages({ n: 2, h: 1500 }, [], []), layoutAdd(2, 0)); ok(tall.setup.h === 1500 && tall.setup.n === 3, "the page height of the template is kept");
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
