import { useEffect, useState } from "react";
import type { Recording } from "../vault/types";
import type { AudioService } from "../vault/audio";
import Icon from "../ui/icons";
import { usePopupMenu, type MenuItem } from "../ui/PopupMenu";

const fmt = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
const SKIP_MS = 15000;

interface Props { recs: Recording[]; audio: AudioService; open: boolean; onClose: () => void; onStop: () => void; onDelete: (id: string) => void; onError: (m: string) => void }

/** While recording: a red dot, the time and a stop button. Afterwards, when opened: a player like Notability's (recordings list, back / play / forward 15 s, a position bar with the time played and the time left, speed, follow-the-writing, close). */
export default function AudioBar({ recs, audio, open, onClose, onStop, onDelete, onError }: Props) {
  const [, force] = useState(0), [sel, setSel] = useState(""), menu = usePopupMenu();
  useEffect(() => audio.subscribe(() => force((n) => n + 1)), [audio]);
  const R = audio.recorder, P = audio.player;
  useEffect(() => { // keep the clock moving while recording / playing
    if (R.state !== "recording" && !P.playing) return;
    const id = setInterval(() => force((n) => n + 1), 200);
    return () => clearInterval(id);
  }, [R.state, P.playing]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = recs.find((r) => r.id === sel) ?? recs[recs.length - 1] ?? null;
  const loaded = !!cur && P.rec?.id === cur.id;
  const dur = loaded ? P.rec!.durationMs : cur?.durationMs ?? 0, t = loaded ? Math.min(P.timeMs, dur || P.timeMs) : 0;
  const guard = (f: () => Promise<void>) => f().catch((e) => onError(e instanceof Error ? e.message : String(e)));
  const recording = R.state === "recording" || R.state === "stopping";
  useEffect(() => { if (open && cur && !loaded && !recording) void guard(() => P.load(cur)); }, [open, cur?.id, recording]); // eslint-disable-line react-hooks/exhaustive-deps

  if (recording) return (
    <div className="audio-bar rec-mode" role="group" aria-label="Recording">
      <i className="dot" aria-hidden /><span className="clock" role="timer" aria-label="Recording time">{fmt(R.elapsed())}</span>
      <button className="ab-btn stop" disabled={R.state === "stopping"} onClick={onStop} aria-label="Stop recording" title="Stop recording"><Icon name="stop" size={20} /></button>
    </div>
  );
  if (!open || !cur) return null;

  const play = () => guard(async () => { if (!loaded) await P.load(cur); if (P.playing) P.pause(); else await P.play(); });
  const skip = (d: number) => guard(async () => { if (!loaded) await P.load(cur); P.seek(Math.max(0, Math.min(dur || 1e9, P.timeMs + d))); });
  const when = (r: Recording) => new Date(r.startedAt).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const list = async () => {
    const items: MenuItem[] = [...recs.map((r, n): MenuItem => ({ id: r.id, label: `Recording ${n + 1} · ${when(r)}${r.durationMs ? " · " + fmt(r.durationMs) : ""}`, icon: "mic", checked: r.id === cur.id })), { id: "\0del", label: "Delete this recording", icon: "trash", danger: true, sepBefore: true }];
    const v = await menu.show(items);
    if (v === "\0del") { if (confirm("Delete this recording? Your writing stays.")) onDelete(cur.id); }
    else if (v) { P.pause(); setSel(v); }
  };
  const rate = P.rate, nextRate = SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length] ?? 1;
  return (
    <div className="audio-bar" role="group" aria-label="Audio player">
      <button className="ab-btn" onClick={() => void list()} aria-label="Recordings" aria-haspopup="menu" title={`Recordings (${recs.length})`}><Icon name="recordings" size={20} /></button>
      <button className="ab-btn" onClick={() => void skip(-SKIP_MS)} aria-label="Back 15 seconds" title="Back 15 seconds"><Icon name="back15" size={24} /></button>
      <button className="ab-btn play" onClick={() => void play()} aria-label={loaded && P.playing ? "Pause" : "Play"} title={loaded && P.playing ? "Pause" : "Play"}><Icon name={loaded && P.playing ? "pause" : "play"} size={22} /></button>
      <button className="ab-btn" onClick={() => void skip(SKIP_MS)} aria-label="Forward 15 seconds" title="Forward 15 seconds"><Icon name="fwd15" size={24} /></button>
      <span className="clock" aria-label="Time played">{fmt(t)}</span>
      <input type="range" aria-label="Playback position" min={0} max={Math.max(dur, 1)} step={100} value={Math.min(t, Math.max(dur, 1))}
        onChange={(e) => guard(async () => { if (!loaded) await P.load(cur); P.seek(Number(e.target.value)); })} />
      <span className="clock" aria-label="Time left">{dur ? "-" + fmt(dur - t) : "0:00"}</span>
      <button className="ab-btn speed" onClick={() => { P.rate = nextRate; }} aria-label={`Speed ${rate}x. Press for ${nextRate}x`} title="Playback speed">{rate}×</button>
      {P.active && <button className="ab-btn" onClick={() => P.exit()} aria-label="Show all writing" title="Stop following the audio and show all the writing"><Icon name="eye" size={20} /></button>}
      <button className="ab-btn" onClick={onClose} aria-label="Close player" title="Close the player"><Icon name="close" size={18} /></button>
      {menu.node}
    </div>
  );
}
