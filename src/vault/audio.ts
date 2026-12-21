import type { VaultAdapter } from "./adapter";
import type { Recording } from "./types";

const PROGRESS_MS = 10_000;
const micMessage = (e: unknown) => {
  const n = (e as { name?: string })?.name;
  if (n === "NotAllowedError" || n === "SecurityError") return "Microphone access was denied. Allow it in your system settings (macOS: System Settings > Privacy & Security > Microphone), then try again.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "No microphone was found.";
  return "Couldn't start recording: " + (e instanceof Error ? e.message : String(e));
};

/** Records the microphone to attachments/rec-<id>.webm (Opus, mono), appending a chunk every second so a crash loses ~1 s. */
export class Recorder {
  state: "idle" | "starting" | "recording" | "stopping" = "idle";
  rec: Recording | null = null;
  onProgress: (r: Recording) => void = () => {};
  onError: (m: string) => void = () => {};
  private mr: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private t0 = 0;
  private chain: Promise<void> = Promise.resolve();
  private timer?: ReturnType<typeof setInterval>;
  constructor(private fs: VaultAdapter, private emit: () => void) {}
  /** The open microphone while recording (live transcription listens to it too). */
  get micStream(): MediaStream | null { return this.state === "recording" ? this.stream : null; }
  elapsed() { return this.state === "recording" ? Math.round(performance.now() - this.t0) : 0; }

  async start(): Promise<Recording> {
    if (this.state !== "idle") throw new Error("Already recording.");
    this.state = "starting"; this.emit();
    try {
      if (window.pen && !(await window.pen.ensureMic())) throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      const id = crypto.randomUUID(), src = `attachments/rec-${id}.webm`;
      const mimeType = ["audio/webm;codecs=opus", "audio/webm"].find((m) => MediaRecorder.isTypeSupported(m));
      const mr = (this.mr = new MediaRecorder(this.stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32_000 }));
      this.chain = Promise.resolve();
      mr.ondataavailable = (e) => {
        if (!e.data.size) return;
        const blob = e.data;
        this.chain = this.chain.then(async () => this.fs.appendBytes(src, new Uint8Array(await blob.arrayBuffer()))).catch((err) => this.onError("Saving audio failed: " + (err instanceof Error ? err.message : String(err))));
      };
      const startedAt = await new Promise<number>((res, rej) => { mr.onstart = () => { this.t0 = performance.now(); res(Date.now()); }; mr.onerror = () => rej(new Error("The recorder failed to start.")); mr.start(1000); });
      this.rec = { id, src, startedAt, durationMs: 0, open: true };
      this.state = "recording";
      this.timer = setInterval(() => this.rec && this.onProgress({ ...this.rec, durationMs: this.elapsed() }), PROGRESS_MS);
      this.emit();
      return this.rec;
    } catch (e) {
      this.cleanup(); this.state = "idle"; this.emit();
      throw new Error(micMessage(e));
    }
  }

  /** Stop, wait for every chunk to be on disk, and return the finalised recording. */
  async stop(): Promise<Recording | null> {
    if (this.state !== "recording" || !this.mr || !this.rec) return null;
    this.state = "stopping"; this.emit();
    const mr = this.mr, rec = this.rec;
    await new Promise<void>((res) => { mr.onstop = () => res(); mr.stop(); });
    await this.chain;
    const final: Recording = { id: rec.id, src: rec.src, startedAt: rec.startedAt, durationMs: Math.round(performance.now() - this.t0) };
    this.cleanup(); this.rec = null; this.state = "idle"; this.emit();
    return final;
  }
  /** Immediately release the microphone (note closed). The file keeps its chunks; the open recording is finalised on next load. */
  abort() { if (this.state === "recording") { try { this.mr?.stop(); } catch { /* ignore */ } } this.cleanup(); this.rec = null; this.state = "idle"; }
  private cleanup() { clearInterval(this.timer); this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.mr = null; }
}

/** Plays one recording. `active` = replay mode (ink follows the audio); `exit()` shows all ink again. */
export class Player {
  rec: Recording | null = null;
  active = false;
  onDuration: (id: string, ms: number) => void = () => {};
  onError: (m: string) => void = () => {};
  private el = new Audio();
  private url: string | null = null;
  constructor(private fs: VaultAdapter, private emit: () => void) {
    for (const ev of ["play", "pause", "ended", "seeked", "timeupdate", "ratechange"]) this.el.addEventListener(ev, () => this.emit());
  }
  get playing() { return !this.el.paused && !this.el.ended; }
  get timeMs() { return this.el.currentTime * 1000; }
  /** Playback speed (1 = normal). It stays when another recording is opened. */
  get rate() { return this.el.defaultPlaybackRate; }
  set rate(v: number) { const r = Math.min(3, Math.max(0.5, v)); this.el.defaultPlaybackRate = r; this.el.playbackRate = r; this.emit(); }
  /** Absolute time (same clock as Stroke.t0) the audio is currently at. */
  get at() { return this.rec ? this.rec.startedAt + this.timeMs : 0; }

  async load(rec: Recording): Promise<void> {
    if (this.rec?.id === rec.id && this.url) { this.rec = rec; return; }
    this.exit();
    if (this.url) URL.revokeObjectURL(this.url);
    try {
      const bytes = await this.fs.readBytes(rec.src);
      if (!bytes.length) throw new Error("The audio file is empty.");
      this.url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: "audio/webm" }));
    } catch (e) { this.url = null; this.rec = null; throw new Error("Couldn't open the recording: " + (e instanceof Error ? e.message : String(e))); }
    this.rec = rec;
    this.el.src = this.url;
    await new Promise<void>((res, rej) => { this.el.onloadedmetadata = () => res(); this.el.onerror = () => rej(new Error("This recording can't be played.")); });
    if (rec.open || !rec.durationMs || !isFinite(this.el.duration)) { // unfinalised (crash/closed mid-recording) or MediaRecorder's missing duration
      const ms = await this.measure();
      if (ms > 0) { this.rec = { ...rec, durationMs: ms }; delete this.rec.open; this.onDuration(rec.id, ms); }
    }
    this.emit();
  }
  /** WebM written by MediaRecorder has no duration: seeking far past the end makes the decoder discover it. */
  private measure(): Promise<number> {
    return new Promise((res) => {
      const done = () => { this.el.removeEventListener("durationchange", chk); clearTimeout(to); const d = this.el.duration; this.el.currentTime = 0; res(isFinite(d) ? Math.round(d * 1000) : 0); };
      const chk = () => { if (isFinite(this.el.duration)) done(); };
      const to = setTimeout(done, 4000);
      this.el.addEventListener("durationchange", chk);
      this.el.currentTime = 1e7;
    });
  }
  async play() { this.active = true; this.emit(); try { await this.el.play(); } catch (e) { this.onError("Couldn't play audio: " + (e instanceof Error ? e.message : String(e))); } }
  pause() { this.el.pause(); this.emit(); }
  seek(ms: number) { this.active = true; this.el.currentTime = Math.max(0, ms) / 1000; this.emit(); }
  exit() { this.active = false; this.el.pause(); this.emit(); }
  dispose() { this.el.pause(); this.el.removeAttribute("src"); if (this.url) URL.revokeObjectURL(this.url); this.url = null; }
}

export class AudioService {
  recorder: Recorder;
  player: Player;
  private subs = new Set<() => void>();
  constructor(fs: VaultAdapter) {
    const emit = () => this.subs.forEach((f) => f());
    this.recorder = new Recorder(fs, emit);
    this.player = new Player(fs, emit);
  }
  subscribe(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  dispose() { this.recorder.abort(); this.player.dispose(); this.subs.clear(); }
}
