// Run: npx tsx scripts/test-audio.ts
import type { VaultAdapter } from "../src/vault/adapter";
import type { DirEntry, Recording, Stroke, StrokePoint } from "../src/vault/types";
import { replayState, nearestPointTime, recordingAt, offsetMs } from "../src/ink/replay";
import { NoteSession } from "../src/vault/noteStore";

class Mem implements VaultAdapter {
  files = new Map<string, string>();
  async list(): Promise<DirEntry[]> { return []; } async read(p: string) { const v = this.files.get(p); if (v === undefined) throw new Error("ENOENT"); return v; }
  async write(p: string, d: string) { this.files.set(p, d); } async append(p: string, d: string) { this.files.set(p, (this.files.get(p) ?? "") + d); }
  async readBytes(): Promise<Uint8Array> { return new Uint8Array(); } async writeBytes() {} async appendBytes() {}
  async exists(p: string) { return this.files.has(p); } async mkdir() {} async remove(p: string) { this.files.delete(p); } async move() {}
}
let fails = 0; const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
// stroke written at absolute t0, points every 100 ms for 1 s
const mk = (t0: number): Stroke => ({ id: "s" + t0, tool: "pen", color: "#000", width: 4, t0, points: Array.from({ length: 11 }, (_, i) => [i * 10, 0, 0.5, i * 100] as StrokePoint) });
const rp = { from: 10_000, to: 20_000, at: 0 };
{
  const s = mk(12_000);
  ok(replayState(mk(9_000), { ...rp, at: 0 }) === "full", "ink written BEFORE the recording is always visible");
  ok(replayState(mk(21_000), { ...rp, at: 0 }) === "full", "ink written AFTER the recording is always visible");
  ok(replayState(s, { ...rp, at: 11_999 }) === "hidden", "ink not yet written at the current audio time is hidden");
  const part = replayState(s, { ...rp, at: 12_450 });
  ok(typeof part === "object" && part.points.length === 5 && part.points[4][3] === 400, "a stroke in progress is drawn up to the current time (5 of 11 points)");
  ok(replayState(s, { ...rp, at: 12_050 }) === "hidden", "less than 2 points written so far -> still hidden");
  ok(replayState(s, { ...rp, at: 13_200 }) === "full", "a finished stroke is drawn in full");
  ok(replayState(s, { ...rp, at: 19_999 }) === "full" && replayState(s, { ...rp, at: 12_000 }) === "hidden", "boundaries: end of replay shows everything; exactly at t0 nothing yet");
  ok(nearestPointTime(s, 52, 3) === 12_000 + 500 && nearestPointTime(s, -100, 0) === 12_000, "nearest point's time (tap on the 5th point -> +500 ms; before the start -> t0)");
}
{
  const recs: Recording[] = [{ id: "a", src: "x", startedAt: 1000, durationMs: 5000 }, { id: "b", src: "y", startedAt: 10_000, durationMs: 4000 }];
  ok(recordingAt(recs, 3000)?.id === "a" && recordingAt(recs, 12_000)?.id === "b" && recordingAt(recs, 8000) === null, "recordingAt picks the recording that covered the time (or none)");
  ok(recordingAt(recs, 950)?.id === "a" && recordingAt(recs, 6400)?.id === "a", "500 ms slack at both ends (start-up latency)");
  ok(offsetMs(recs[1], 12_345) === 2345 && offsetMs(recs[1], 9_900) === 0, "offset into the audio, never negative");
}
{ // recordings through the journal
  const fs = new Mem(); fs.files.set("N.note.json", JSON.stringify({ version: 2, id: "n", createdAt: 1, updatedAt: 1, seq: 0, pages: [{ id: "p", strokes: [] }] }));
  const a = new NoteSession(fs, "N.note.json"); await a.open();
  const r: Recording = { id: "r1", src: "attachments/rec-r1.webm", startedAt: 5000, durationMs: 0, open: true };
  a.recordMeta({ add: [r] });
  a.recordMeta({ remove: ["r1"], add: [{ ...r, durationMs: 10_000 }] });          // progress update (replace)
  a.recordMeta({ remove: ["r1"], add: (() => { const f: Recording = { ...r, durationMs: 12_345 }; delete f.open; return [f]; })() }); // finalised
  a.recordMeta({ add: [{ id: "r2", src: "attachments/rec-r2.webm", startedAt: 9000, durationMs: 1000 }] });
  await a.flush();
  const info = await new NoteSession(fs, "N.note.json").open();                    // crash recovery path
  ok(info.recordings.length === 2 && info.recordings[0].durationMs === 12_345 && info.recordings[0].open === undefined, "recordings survive a crash; replace keeps one entry per id and the final duration");
  const b = new NoteSession(fs, "N.note.json"); await b.open(); b.recordMeta({ remove: ["r2"] }); await b.close();
  const again = await new NoteSession(fs, "N.note.json").open();
  ok(again.recordings.map((x) => x.id).join() === "r1" && JSON.parse(fs.files.get("N.note.json")!).pages[0].recordings.length === 1 && !fs.files.has("N.note.journal"), "remove works and recordings are written into the snapshot on close");
  // unfinalised recording (crash mid-recording) stays flagged open so the player can finalise it
  const c = new NoteSession(fs, "N.note.json"); await c.open(); c.recordMeta({ add: [{ id: "r3", src: "z", startedAt: 20_000, durationMs: 0, open: true }] }); await c.flush();
  const rec3 = (await new NoteSession(fs, "N.note.json").open()).recordings.find((x) => x.id === "r3");
  ok(rec3?.open === true && rec3.durationMs === 0, "a recording interrupted by a crash comes back flagged open (finalised on first play)");
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
