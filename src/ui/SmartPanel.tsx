import { useCallback, useEffect, useRef, useState } from "react";
import { chatReady, getAi, sttReady } from "../ai/config";
import { LiveTranscriber } from "../ai/liveTranscriber";
import { OCR_CONTINUE, OCR_PROMPT, OCR_SYSTEM, SUMMARY_STYLES, SUMMARY_SYSTEM, CARDS_SYSTEM, QUIZ_SYSTEM, cardsPrompt, chatSystem, cleanOcr, parseCards, parseQuiz, quizPrompt, summaryPrompt, type SummaryStyle } from "../ai/prompts";
import { buildNoteText, collectTyped, inkSignature, isEmptyNote, textSig } from "../ai/noteText";
import { renderInk } from "../ai/inkImage";
import { emptyAi, loadAiData, saveAiData, type AiNoteData } from "../ai/store";
import { chatOnce, chatStream, transcribeAudio } from "../ai/transport";
import type { VaultAdapter } from "../vault/adapter";
import type { AudioService } from "../vault/audio";
import type { Item, Recording, Stroke } from "../vault/types";
import { AiSettings, useAi } from "./AiSettings";
import Icon from "./icons";
import MiniMarkdown from "./MiniMarkdown";

type Tab = "summary" | "cards" | "quiz" | "chat" | "audio";
const TABS: { id: Tab; label: string }[] = [{ id: "summary", label: "Summary" }, { id: "cards", label: "Flashcards" }, { id: "quiz", label: "Quiz" }, { id: "chat", label: "Chat" }, { id: "audio", label: "Audio" }];
const mimeOf = (src: string) => (/\.(m4a|mp4)$/i.test(src) ? "audio/mp4" : /\.ogg$/i.test(src) ? "audio/ogg" : /\.wav$/i.test(src) ? "audio/wav" : "audio/webm");
const mmss = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const MAX_AUDIO = 24 * 1024 * 1024; // speech services take files up to about 25 MB
const copy = (t: string) => navigator.clipboard?.writeText(t).catch(() => {});

export interface SmartProps {
  fs: VaultAdapter; notePath: string; audio: AudioService; recs: Recording[];
  getStrokes: () => Stroke[]; getItems: () => Item[];
  onClose: () => void; onInsertText: (text: string) => void; onNotice: (m: string) => void;
}

/** The Smart Notes side panel: summary, flashcards, quiz, chat with your notes, and audio transcripts. */
export default function SmartPanel(p: SmartProps) {
  const cfg = useAi(), ready = chatReady(cfg), speech = sttReady(cfg);
  const [tab, setTab] = useState<Tab>("summary");
  const [data, setData] = useState<AiNoteData>(emptyAi());
  const dataRef = useRef(data), loaded = useRef(false), saveT = useRef<ReturnType<typeof setTimeout>>();
  const [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [live, setLive] = useState("");
  const abort = useRef<AbortController | null>(null);

  // ---- saved data ----
  useEffect(() => {
    let dead = false;
    void loadAiData(p.fs, p.notePath).then((d) => { if (dead) return; dataRef.current = d; setData(d); loaded.current = true; });
    return () => { dead = true; };
  }, [p.fs, p.notePath]);
  const flush = useCallback(() => { clearTimeout(saveT.current); if (loaded.current) void saveAiData(p.fs, p.notePath, dataRef.current).catch(() => {}); }, [p.fs, p.notePath]);
  useEffect(() => () => { flush(); abort.current?.abort(); }, [flush]);
  const update = useCallback((f: (d: AiNoteData) => AiNoteData) => {
    const next = f(dataRef.current); dataRef.current = next; setData(next);
    clearTimeout(saveT.current); saveT.current = setTimeout(flush, 500);
  }, [flush]);

  // ---- one job at a time ----
  const run = async (what: string, job: (signal: AbortSignal) => Promise<void>) => {
    if (busy) return;
    const ac = new AbortController(); abort.current = ac; setBusy(what); setErr(null);
    try { await job(ac.signal); }
    catch (e) { if ((e as Error).name !== "AbortError") setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); setLive(""); abort.current = null; }
  };
  const stop = () => abort.current?.abort();

  // ---- what the AI is allowed to read ----
  const readHandwriting = async (strokes: Stroke[], sig: string, signal: AbortSignal): Promise<string> => {
    const imgs = renderInk(strokes);
    if (!imgs.length) return "";
    setBusy(`Reading your handwriting (${imgs.length} ${imgs.length === 1 ? "picture" : "pictures"})…`);
    const t = cleanOcr(await chatOnce(getAi(), OCR_SYSTEM, [{ role: "user", content: imgs.length > 1 ? OCR_CONTINUE : OCR_PROMPT, images: imgs.map((i) => ({ mime: i.mime, b64: i.b64 })) }], { maxTokens: 4096, signal }));
    update((d) => ({ ...d, hw: { sig, text: t } }));
    return t;
  };
  const gather = async (signal: AbortSignal, label: string) => {
    const strokes = p.getStrokes().filter((s) => s.tool === "pen" && s.points.length), typed = collectTyped(p.getItems());
    let hw = "";
    if (strokes.length) { const sig = inkSignature(strokes); hw = dataRef.current.hw?.sig === sig ? dataRef.current.hw.text : await readHandwriting(strokes, sig, signal); }
    setBusy(label);
    const src = { typed, handwriting: hw, transcripts: p.recs.map((rec) => ({ rec, text: dataRef.current.tr[rec.id]?.text ?? "" })) };
    return { text: buildNoteText(src), empty: isEmptyNote(src, strokes.length > 0) || !buildNoteText(src).trim() };
  };
  const nothing = () => setErr("There is nothing to work from yet. Write or type something first (or record and transcribe audio).");

  // ---- summary ----
  const [style, setStyle] = useState<SummaryStyle>("key");
  const summarize = (quiet = false) => run("Writing the summary…", async (signal) => {
    const n = await gather(signal, "Writing the summary…");
    if (n.empty) { if (!quiet) nothing(); return; }
    const text = await chatStream(getAi(), SUMMARY_SYSTEM, [{ role: "user", content: summaryPrompt(n.text, style) }], { signal, onDelta: (_d, full) => setLive(full), maxTokens: 2048 });
    update((d) => ({ ...d, summary: { text, src: textSig(n.text), style, at: Date.now() } }));
  });

  // ---- flashcards ----
  const [ci, setCi] = useState(0), [flip, setFlip] = useState(false), [known, setKnown] = useState<Set<number>>(new Set());
  const makeCards = () => run("Making flashcards…", async (signal) => {
    const n = await gather(signal, "Making flashcards…");
    if (n.empty) return nothing();
    const items = parseCards(await chatOnce(getAi(), CARDS_SYSTEM, [{ role: "user", content: cardsPrompt(n.text, 12) }], { signal, maxTokens: 4096 }));
    update((d) => ({ ...d, cards: { items, src: textSig(n.text), at: Date.now() } })); setCi(0); setFlip(false); setKnown(new Set());
  });
  const cards = data.cards?.items ?? [];
  const shuffle = () => update((d) => d.cards ? { ...d, cards: { ...d.cards, items: [...d.cards.items].sort(() => Math.random() - 0.5) } } : d);

  // ---- quiz ----
  const [qi, setQi] = useState(0), [picked, setPicked] = useState<number | null>(null), [score, setScore] = useState(0), [qdone, setQdone] = useState(false);
  const makeQuiz = () => run("Writing the quiz…", async (signal) => {
    const n = await gather(signal, "Writing the quiz…");
    if (n.empty) return nothing();
    const items = parseQuiz(await chatOnce(getAi(), QUIZ_SYSTEM, [{ role: "user", content: quizPrompt(n.text, 8) }], { signal, maxTokens: 4096 }));
    update((d) => ({ ...d, quiz: { items, src: textSig(n.text), at: Date.now() } })); setQi(0); setPicked(null); setScore(0); setQdone(false);
  });
  const quiz = data.quiz?.items ?? [];

  // ---- chat ----
  const [draft, setDraft] = useState(""), chat = data.chat ?? [], endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [chat.length, live, tab]);
  const send = (text: string) => {
    const q = text.trim(); if (!q || busy) return;
    setDraft("");
    void run("Thinking…", async (signal) => {
      const n = await gather(signal, "Thinking…");
      const history = [...(dataRef.current.chat ?? []), { role: "user" as const, content: q }];
      update((d) => ({ ...d, chat: history }));
      const answer = await chatStream(getAi(), chatSystem(n.text), history.slice(-20), { signal, onDelta: (_d, full) => setLive(full), maxTokens: 2048 });
      update((d) => ({ ...d, chat: [...history, { role: "assistant" as const, content: answer }] }));
    });
  };

  // ---- audio transcripts ----
  const transcribeRec = (rec: Recording) => run(`Transcribing ${mmss(rec.durationMs)} of audio…`, async (signal) => {
    const bytes = await p.fs.readBytes(rec.src);
    if (bytes.length > MAX_AUDIO) throw new Error("This recording is too large to send for transcription (limit about 24 MB).");
    const hint = collectTyped(p.getItems()).slice(0, 300);
    const text = await transcribeAudio(getAi(), bytes, mimeOf(rec.src), `recording.${rec.src.split(".").pop() || "webm"}`, { signal, prompt: hint || undefined });
    update((d) => ({ ...d, tr: { ...d.tr, [rec.id]: { text, at: Date.now() } } }));
  });
  const [liveOn, setLiveOn] = useState(() => localStorage.getItem("pennotes.live") === "1"), [autoSum, setAutoSum] = useState(() => localStorage.getItem("pennotes.autosum") === "1");
  const [recState, setRecState] = useState(p.audio.recorder.state), [liveErr, setLiveErr] = useState<string | null>(null);
  useEffect(() => p.audio.subscribe(() => setRecState(p.audio.recorder.state)), [p.audio]);
  const lastAuto = useRef(0), busyRef = useRef(busy); busyRef.current = busy;
  const summarizeRef = useRef(summarize); summarizeRef.current = summarize;
  const autoRef = useRef(autoSum); autoRef.current = autoSum;
  useEffect(() => {
    const stream = p.audio.recorder.micStream, recId = p.audio.recorder.rec?.id;
    if (!liveOn || recState !== "recording" || !stream || !recId || !speech) return;
    setLiveErr(null);
    let tail = dataRef.current.tr[recId]?.text ?? "";
    const lt = new LiveTranscriber(stream, {
      transcribe: async (clip) => transcribeAudio(getAi(), new Uint8Array(await clip.arrayBuffer()), clip.type || "audio/webm", "clip.webm", { prompt: tail.slice(-200) || undefined }),
      onText: (t) => {
        tail = (tail ? tail + " " : "") + t;
        update((d) => ({ ...d, tr: { ...d.tr, [recId]: { text: tail, at: Date.now() } } }));
        if (autoRef.current && !busyRef.current && Date.now() - lastAuto.current > 90_000) { lastAuto.current = Date.now(); void summarizeRef.current(true); } // keep the summary fresh while the lecture goes on
      },
      onError: (m) => setLiveErr(m),
    });
    lt.start();
    return () => { void lt.stop(); };
  }, [liveOn, recState, speech, p.audio, update]);
  const setLiveFlag = (v: boolean) => { setLiveOn(v); localStorage.setItem("pennotes.live", v ? "1" : "0"); };
  const setAutoFlag = (v: boolean) => { setAutoSum(v); localStorage.setItem("pennotes.autosum", v ? "1" : "0"); };

  const body = () => {
    if (!ready) return (
      <div className="sp-setup"><p><strong>Set up Smart Notes</strong></p><p className="sp-mute">Pick an AI service and add its key. This takes a minute and is only needed once.</p><AiSettings compact /></div>
    );
    return (<>
      {tab === "summary" && (
        <div className="sp-pane">
          <div className="seg" role="group" aria-label="Summary style">{SUMMARY_STYLES.map((s) => <button key={s.id} aria-pressed={style === s.id} onClick={() => setStyle(s.id)}>{s.label}</button>)}</div>
          <button className="sp-go" disabled={!!busy} onClick={() => void summarize()}>{data.summary ? "Summarize again" : "Summarize this note"}</button>
          {(live && busy && tab === "summary") ? <MiniMarkdown text={live} /> : data.summary ? <>
            <MiniMarkdown text={data.summary.text} />
            <div className="sp-row"><button onClick={() => { void copy(data.summary!.text); p.onNotice("Summary copied."); }}>Copy</button><button onClick={() => p.onInsertText(data.summary!.text)}>Add to the page</button></div>
          </> : !busy && <p className="sp-mute">Turns your typed text, your handwriting and any audio transcript into a summary. Handwriting is read once and remembered.</p>}
        </div>)}
      {tab === "cards" && (
        <div className="sp-pane">
          <button className="sp-go" disabled={!!busy} onClick={() => void makeCards()}>{cards.length ? "Make new flashcards" : "Make flashcards"}</button>
          {cards.length > 0 ? <>
            <button className={`sp-card${flip ? " flip" : ""}`} onClick={() => setFlip(!flip)} aria-label={flip ? "Answer. Press to show the question." : "Question. Press to show the answer."}>
              <span className="sp-cap">{flip ? "Answer" : "Question"} · {Math.min(ci, cards.length - 1) + 1} / {cards.length}</span>
              <MiniMarkdown text={flip ? cards[Math.min(ci, cards.length - 1)].a : cards[Math.min(ci, cards.length - 1)].q} />
            </button>
            <div className="sp-row">
              <button onClick={() => { setCi((ci - 1 + cards.length) % cards.length); setFlip(false); }}>Back</button>
              <button onClick={() => { setKnown(new Set(known).add(ci)); setCi((ci + 1) % cards.length); setFlip(false); }}>I know this</button>
              <button onClick={() => { setCi((ci + 1) % cards.length); setFlip(false); }}>Next</button>
            </div>
            <div className="sp-row sp-mute"><span>{known.size} of {cards.length} marked as known</span><button onClick={() => { shuffle(); setCi(0); setFlip(false); }}>Shuffle</button>
              <button onClick={() => { void copy(cards.map((c) => `${c.q.replace(/\t|\n/g, " ")}\t${c.a.replace(/\t|\n/g, " ")}`).join("\n")); p.onNotice("Flashcards copied (question, tab, answer: paste into Anki or a spreadsheet)."); }}>Copy for Anki</button></div>
          </> : !busy && <p className="sp-mute">Makes about 12 question-and-answer cards from your notes. Press a card to turn it over.</p>}
        </div>)}
      {tab === "quiz" && (
        <div className="sp-pane">
          <button className="sp-go" disabled={!!busy} onClick={() => void makeQuiz()}>{quiz.length ? "Make a new quiz" : "Make a quiz"}</button>
          {quiz.length > 0 ? (qdone ? (
            <div className="sp-result"><div className="sp-score">{score} / {quiz.length}</div><p>{score === quiz.length ? "Perfect!" : score >= quiz.length * 0.7 ? "Well done." : "Keep going: look at the ones you missed and try again."}</p>
              <button onClick={() => { setQi(0); setPicked(null); setScore(0); setQdone(false); }}>Try again</button></div>
          ) : (() => { const q = quiz[Math.min(qi, quiz.length - 1)]; return (
            <div className="sp-quiz">
              <div className="sp-cap">Question {qi + 1} of {quiz.length}</div>
              <MiniMarkdown text={q.q} />
              {q.options.map((o, i) => <button key={i} className={`sp-opt${picked !== null ? (i === q.answer ? " right" : i === picked ? " wrong" : "") : ""}`} disabled={picked !== null} onClick={() => { setPicked(i); if (i === q.answer) setScore(score + 1); }}><span className="sp-letter">{String.fromCharCode(65 + i)}</span><span><MiniMarkdown text={o} /></span></button>)}
              {picked !== null && <><div className="sp-explain"><strong>{picked === q.answer ? "Correct. " : "Not quite. "}</strong>{q.explain && <MiniMarkdown text={q.explain} />}</div>
                <button className="sp-go" onClick={() => { if (qi + 1 >= quiz.length) setQdone(true); else { setQi(qi + 1); setPicked(null); } }}>{qi + 1 >= quiz.length ? "See my score" : "Next question"}</button></>}
            </div>); })()) : !busy && <p className="sp-mute">Writes 8 multiple-choice questions from your notes, with an explanation for each answer.</p>}
        </div>)}
      {tab === "chat" && (
        <div className="sp-pane sp-chat">
          {chat.length === 0 && !busy && <div className="sp-mute"><p>Ask anything about your notes. For example:</p>
            <div className="sp-chips">{["Explain the main idea simply", "What are the key terms?", "What might I have missed?", "Quiz me on this"].map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div></div>}
          {chat.map((m, i) => <div key={i} className={`sp-msg ${m.role}`}>{m.role === "assistant" ? <MiniMarkdown text={m.content} /> : <p>{m.content}</p>}</div>)}
          {busy && live && tab === "chat" && <div className="sp-msg assistant"><MiniMarkdown text={live} /></div>}
          <div ref={endRef} />
        </div>)}
      {tab === "audio" && (
        <div className="sp-pane">
          {!speech && <div className="sp-setup"><p className="sp-mute">Audio needs a speech-to-text service. Add one in Settings, Smart Notes.</p></div>}
          <label className="sp-check"><input type="checkbox" checked={liveOn} disabled={!speech} onChange={(e) => setLiveFlag(e.target.checked)} /> Live transcription while recording</label>
          <label className="sp-check"><input type="checkbox" checked={autoSum} disabled={!speech || !liveOn} onChange={(e) => setAutoFlag(e.target.checked)} /> Keep the summary up to date as I record</label>
          {liveOn && recState === "recording" && <div className="sp-live"><span className="sp-dot" /> Listening… the words appear below.</div>}
          {liveErr && <div className="sp-error" role="alert">{liveErr}</div>}
          {p.recs.length === 0 && <p className="sp-mute">No recordings in this note yet. Press the microphone button in the toolbar to record.</p>}
          {p.recs.map((rec, i) => { const t = data.tr[rec.id]?.text ?? ""; return (
            <div key={rec.id} className="sp-rec">
              <div className="sp-row"><strong>Recording {i + 1}</strong><span className="sp-mute">{mmss(rec.durationMs)}</span><span className="sp-grow" />
                <button disabled={!!busy || !speech || (p.audio.recorder.state === "recording" && p.audio.recorder.rec?.id === rec.id)} onClick={() => void transcribeRec(rec)}>{t ? "Transcribe again" : "Transcribe"}</button></div>
              {t && <><div className="sp-text">{t}</div><div className="sp-row"><button onClick={() => { void copy(t); p.onNotice("Transcript copied."); }}>Copy</button><button onClick={() => p.onInsertText(t)}>Add to the page</button></div></>}
            </div>); })}
        </div>)}
    </>);
  };
  return (
    <aside className="smart" aria-label="Smart Notes">
      <header><Icon name="sparkle" size={18} /><strong>Smart Notes</strong><span className="sp-grow" /><button className="ico" aria-label="Close Smart Notes" onClick={p.onClose}><Icon name="close" size={18} /></button></header>
      {ready && <nav className="seg sp-tabs" role="tablist" aria-label="Smart Notes">{TABS.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}</nav>}
      <div className="sp-body">
        {busy && <div className="sp-busy" role="status"><span className="sp-spin" />{busy}<span className="sp-grow" /><button onClick={stop}>Stop</button></div>}
        {err && <div className="sp-error" role="alert">{err}<button onClick={() => setErr(null)} aria-label="Dismiss">×</button></div>}
        {body()}
      </div>
      {ready && tab === "chat" && (
        <footer>
          <textarea rows={2} value={draft} placeholder="Ask about your notes…" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(draft); } }} />
          <button className="sp-go" disabled={!!busy || !draft.trim()} onClick={() => send(draft)}>Send</button>
          {chat.length > 0 && <button onClick={() => update((d) => ({ ...d, chat: [] }))} title="Clear the conversation">Clear</button>}
        </footer>)}
    </aside>
  );
}
