/** Live transcription: the microphone is cut into short, self-contained clips; each clip is sent for transcription as soon as it ends and the text is shown straight away. */
export interface MiniRecorder { start(): void; stop(): void; ondataavailable: ((e: { data: Blob }) => void) | null; onstop: (() => void) | null; mimeType: string }
export interface LiveOpts {
  segmentMs?: number;
  minBytes?: number;                                   // clips smaller than this are silence: skipped (avoids made-up text)
  makeRecorder?: (stream: MediaStream) => MiniRecorder;
  transcribe: (clip: Blob, index: number) => Promise<string>;
  onText: (text: string, index: number) => void;
  onError: (message: string) => void;
}
const defaultRecorder = (stream: MediaStream): MiniRecorder => {
  const mimeType = ["audio/webm;codecs=opus", "audio/webm"].find((m) => MediaRecorder.isTypeSupported(m));
  return new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32_000 }) as unknown as MiniRecorder;
};

export class LiveTranscriber {
  private running = false;
  private mr: MiniRecorder | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private index = 0;
  private queue: Promise<void> = Promise.resolve();
  private stopped?: () => void;
  constructor(private stream: MediaStream, private o: LiveOpts) {}
  get active() { return this.running; }

  start() { if (this.running) return; this.running = true; this.begin(); }
  private begin() {
    const mr = (this.o.makeRecorder ?? defaultRecorder)(this.stream), chunks: Blob[] = [];
    this.mr = mr;
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    mr.onstop = () => {
      const clip = new Blob(chunks, { type: mr.mimeType || "audio/webm" }), idx = this.index++;
      this.enqueue(clip, idx);
      if (this.running) this.begin(); else { this.stopped?.(); this.stopped = undefined; }
    };
    mr.start();
    this.timer = setTimeout(() => { try { mr.stop(); } catch { /* already stopped */ } }, this.o.segmentMs ?? 15_000);
  }
  private enqueue(clip: Blob, idx: number) {
    this.queue = this.queue.then(async () => {
      if (clip.size < (this.o.minBytes ?? 2500)) return;
      try { const text = (await this.o.transcribe(clip, idx)).trim(); if (text) this.o.onText(text, idx); }
      catch (e) { this.o.onError(e instanceof Error ? e.message : String(e)); }
    });
  }
  /** Ends the current clip, transcribes it, and resolves when the last text has been delivered. */
  async stop(): Promise<void> {
    if (!this.running) return this.queue;
    this.running = false; clearTimeout(this.timer);
    await new Promise<void>((res) => { this.stopped = res; try { this.mr?.stop(); } catch { res(); } });
    await this.queue;
  }
}
