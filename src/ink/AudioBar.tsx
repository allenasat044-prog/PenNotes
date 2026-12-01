import { useEffect, useState } from "react";
import type { Recording } from "../vault/types";
import type { AudioService } from "../vault/audio";

const fmt = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

interface Props { recs: Recording[]; audio: AudioService; onStart: () => void; onStop: () => void; onDelete: (id: string) => void; onError: (m: string) => void }

export default function AudioBar({ recs, audio, onStart, onStop, onDelete, onError }: Props) {
  const [, force] = useState(0);
  const [sel, setSel] = useState("");
  useEffect(() => audio.subscribe(() => force((n) => n + 1)), [audio]);
  const R = audio.recorder, P = audio.player;
  useEffect(() => { // keep the clock moving while recording/playing
    if (R.state !== "recording" && !P.playing) return;
    const id = setInterval(() => force((n) => n + 1), 200);
    return () => clearInterval(id);
  }, [R.state, P.playing]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = recs.find((r) => r.id === sel) ?? recs[recs.length - 1] ?? null;
  const loaded = !!cur && P.rec?.id === cur.id;
  const dur = loaded ? P.rec!.durationMs : cur?.durationMs ?? 0;
  const guard = (f: () => Promise<void>) => f().catch((e) => onError(e instanceof Error ? e.message : String(e)));

  return (
    <div className="audio-bar" role="group" aria-label="Audio recording">
      {R.state === "recording" || R.state === "stopping" ? (
        <button className="rec on" disabled={R.state === "stopping"} onClick={onStop}><i className="dot" />Stop <span className="clock">{fmt(R.elapsed())}</span></button>
      ) : (
        <button className="rec" disabled={R.state === "starting"} onClick={onStart} title="Record audio; your writing is time-stamped so it can be replayed with the sound">● Record</button>
      )}
      {cur && (
        <>
          <select aria-label="Recording" value={cur.id} onChange={(e) => setSel(e.target.value)}>
            {recs.map((r, n) => <option key={r.id} value={r.id}>{`Recording ${n + 1} · ${new Date(r.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${r.durationMs ? " · " + fmt(r.durationMs) : r.open ? " · …" : ""}`}</option>)}
          </select>
          <button onClick={() => guard(async () => { if (!loaded) await P.load(cur); if (P.playing) P.pause(); else await P.play(); })}>{loaded && P.playing ? "Pause" : "Play"}</button>
          <input type="range" aria-label="Playback position" min={0} max={Math.max(dur, 1)} step={100} value={Math.min(loaded ? P.timeMs : 0, Math.max(dur, 1))}
            onChange={(e) => guard(async () => { if (!loaded) await P.load(cur); P.seek(Number(e.target.value)); })} />
          <span className="clock">{fmt(loaded ? P.timeMs : 0)} / {fmt(dur)}</span>
          {P.active && <button onClick={() => P.exit()} title="Stop following the audio and show all the ink">Show all ink</button>}
          <button onClick={() => { if (confirm("Delete this recording? The writing stays.")) onDelete(cur.id); }}>Delete</button>
        </>
      )}
    </div>
  );
}
