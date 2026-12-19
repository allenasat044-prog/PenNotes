// Run: npx tsx scripts/test-ai.ts   (Smart Notes: requests, streaming, parsing, note text, storage, live transcription, with a local mock AI server)
import http from "node:http";
import type { AddressInfo } from "node:net";
import { DEFAULT_AI, chatReady, cleanUrl, isLocalUrl, normalizeAi, sttReady, urlProblem, type AiConfig } from "../src/ai/config";
import { SseParser, chatRequest, chatText, deltaOf, errorMessage, transcribeRequest, transcriptText } from "../src/ai/providers";
import { chatOnce, chatStream, testChat, transcribeAudio } from "../src/ai/transport";
import { cardsPrompt, cleanLatex, cleanOcr, extractJson, parseCards, parseQuiz, quizPrompt, summaryPrompt, chatSystem } from "../src/ai/prompts";
import { MAX_NOTE_CHARS, buildNoteText, clipText, collectTyped, inkSignature, isEmptyNote, textSig } from "../src/ai/noteText";
import { aiPath, copyAi, emptyAi, loadAiData, moveAi, normalizeAiData, saveAiData } from "../src/ai/store";
import { pickBackground, planBands } from "../src/ai/inkImage";
import { OVER_GAP_MS, OVER_LOCK_MS, newOver, pushOver } from "../src/ai/overscroll";
import { parseInline, parseMd } from "../src/ai/md";
import { LiveTranscriber, type MiniRecorder } from "../src/ai/liveTranscriber";
import type { Item, Recording, Stroke, TextItem } from "../src/vault/types";
let fails = 0; const ok = (c: unknown, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rejects = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return e instanceof Error ? e : new Error(String(e)); } };

// ---- settings ----
{
  const n = normalizeAi({ provider: "nope", anthropic: { baseUrl: "https://api.anthropic.com///", apiKey: "  sk-x  ", model: "" }, stt: { language: "en" }, junk: 1 });
  ok(n.provider === "anthropic" && n.anthropic.baseUrl === "https://api.anthropic.com" && n.anthropic.apiKey === "sk-x" && n.anthropic.model === DEFAULT_AI.anthropic.model, "settings are tidied: unknown provider, slashes, spaces, empty model");
  ok(normalizeAi(null).openai.baseUrl === "https://api.openai.com/v1" && normalizeAi("x").stt.model === "whisper-1" && n.stt.language === "en", "bad or missing settings fall back to defaults");
  ok(cleanUrl(" http://a.b/v1// ") === "http://a.b/v1", "cleanUrl");
  ok(isLocalUrl("http://localhost:11434/v1") && isLocalUrl("http://127.0.0.1:1") && isLocalUrl("http://192.168.1.5:80") && isLocalUrl("http://10.0.0.2") && isLocalUrl("http://172.20.1.1") && isLocalUrl("http://mac.local:8") && !isLocalUrl("http://example.com") && !isLocalUrl("http://172.40.0.1") && !isLocalUrl("nonsense"), "local addresses are recognised");
  ok(urlProblem("https://api.openai.com/v1") === null && urlProblem("http://localhost:1234/v1") === null && !!urlProblem("http://example.com/v1") && !!urlProblem("ftp://x") && !!urlProblem("zzz"), "http:// is only allowed for local services");
  const base = normalizeAi(null);
  ok(!chatReady(base) && chatReady({ ...base, anthropic: { ...base.anthropic, apiKey: "k" } }), "chat needs a key (Anthropic)");
  ok(!chatReady({ ...base, provider: "openai" }) && chatReady({ ...base, provider: "openai", openai: { ...base.openai, baseUrl: "http://localhost:11434/v1" } }), "an OpenAI-style service on this computer needs no key");
  ok(!sttReady(base) && sttReady({ ...base, stt: { ...base.stt, apiKey: "k" } }) && sttReady({ ...base, stt: { ...base.stt, baseUrl: "http://localhost:8000/v1" } }), "speech-to-text needs a key unless it runs locally");
}

// ---- requests ----
const A: AiConfig = normalizeAi({ provider: "anthropic", anthropic: { apiKey: "sk-ant", model: "m-a" } });
const O: AiConfig = normalizeAi({ provider: "openai", openai: { apiKey: "sk-oa", model: "m-o", baseUrl: "https://x.test/v1/" } });
{
  const ra = chatRequest(A, "SYS", [{ role: "user", content: "hi", images: [{ mime: "image/png", b64: "QUJD" }] }], { stream: true, maxTokens: 99 });
  const ba = JSON.parse(ra.body!);
  ok(ra.url === "https://api.anthropic.com/v1/messages" && ra.headers["x-api-key"] === "sk-ant" && ra.headers["anthropic-version"] === "2023-06-01", "Anthropic request: address and headers");
  ok(ba.model === "m-a" && ba.system === "SYS" && ba.stream === true && ba.max_tokens === 99 && ba.messages[0].content[0].type === "image" && ba.messages[0].content[0].source.data === "QUJD" && ba.messages[0].content[1].text === "hi", "Anthropic request: model, system, streaming, picture then text");
  ok(chatRequest(normalizeAi({ anthropic: { baseUrl: "https://proxy.test/v1" } }), "", [{ role: "user", content: "x" }]).url === "https://proxy.test/v1/messages", "Anthropic address works with or without /v1");
  const ro = chatRequest(O, "SYS", [{ role: "user", content: "hi", images: [{ mime: "image/png", b64: "QUJD" }] }, { role: "assistant", content: "yo" }]);
  const bo = JSON.parse(ro.body!);
  ok(ro.url === "https://x.test/v1/chat/completions" && ro.headers.authorization === "Bearer sk-oa" && bo.messages[0].role === "system" && bo.messages[0].content === "SYS" && bo.stream === undefined, "OpenAI-style request: address, key, system message first");
  ok(bo.messages[1].content[0].text === "hi" && bo.messages[1].content[1].image_url.url === "data:image/png;base64,QUJD" && bo.messages[2].content === "yo", "OpenAI-style request: picture as a data address");
  ok(chatRequest({ ...O, openai: { ...O.openai, apiKey: "" } }, "", [{ role: "user", content: "x" }]).headers.authorization === undefined, "no key = no Authorization header (local services)");
  const rt = transcribeRequest(normalizeAi({ stt: { apiKey: "k", model: "whisper-1", language: "hi" } }), { bytes: new Uint8Array([1, 2]), name: "a.webm", type: "audio/webm" }, { prompt: "terms" });
  ok(rt.url === "https://api.openai.com/v1/audio/transcriptions" && rt.form?.fields.model === "whisper-1" && rt.form.fields.language === "hi" && rt.form.fields.prompt === "terms" && rt.form.file.field === "file" && rt.headers.authorization === "Bearer k", "transcription request: multipart fields, language and hint");
}
// ---- replies ----
{
  ok(chatText(A, JSON.stringify({ content: [{ type: "text", text: "A" }, { type: "tool_use" }, { type: "text", text: "B" }] })) === "AB", "Anthropic reply text");
  ok(chatText(O, JSON.stringify({ choices: [{ message: { content: "Hello" } }] })) === "Hello" && chatText(O, JSON.stringify({ choices: [{ message: { content: [{ text: "x" }, { text: "y" }] } }] })) === "xy" && chatText(O, "not json") === "", "OpenAI-style reply text (string or parts); junk gives nothing");
  ok(transcriptText('{"text":"hello"}') === "hello" && transcriptText("plain words") === "plain words" && transcriptText('{"other":1}') === "", "transcript reply text");
  ok(errorMessage(401, '{"error":{"message":"bad key"}}').includes("bad key") && errorMessage(401, "").includes("API key") && errorMessage(404, "x").includes("model") && errorMessage(429, "").includes("Too many") && errorMessage(500, "oops").includes("500"), "errors say what to do");
}
// ---- streaming parser ----
{
  const p = new SseParser(), evs = [...p.push("event: content_block_delta\nda"), ...p.push('ta: {"a":1}\n\nevent: ping\r\ndata: x\r\n'), ...p.push("\r\n: comment\n\ndata: [DONE]\n\n")];
  ok(evs.length === 3 && evs[0].event === "content_block_delta" && evs[0].data === '{"a":1}' && evs[1].event === "ping" && evs[2].data === "[DONE]", "SSE parser: events split anywhere, CRLF, comments");
  ok(new SseParser().push("data: a\ndata: b\n\n")[0].data === "a\nb", "SSE parser: multi-line data");
  ok(deltaOf("anthropic", { event: "content_block_delta", data: '{"delta":{"type":"text_delta","text":"Hi"}}' }) === "Hi" && deltaOf("anthropic", { event: "message_start", data: "{}" }) === "" && deltaOf("anthropic", { event: "content_block_delta", data: '{"delta":{"type":"input_json_delta"}}' }) === "", "Anthropic stream pieces");
  ok(deltaOf("openai", { event: "message", data: '{"choices":[{"delta":{"content":"yo"}}]}' }) === "yo" && deltaOf("openai", { event: "message", data: "[DONE]" }) === "" && deltaOf("openai", { event: "message", data: '{"choices":[{"delta":{}}]}' }) === "", "OpenAI-style stream pieces");
  let msg = ""; try { deltaOf("anthropic", { event: "error", data: '{"error":{"message":"overloaded"}}' }); } catch (e) { msg = (e as Error).message; }
  ok(msg === "overloaded", "an error inside a stream is raised with the service's own words");
}
// ---- reading answers ----
{
  ok((extractJson('Sure!\n```json\n{"cards":[{"q":"a","a":"b"}]}\n```\nEnjoy') as { cards: unknown[] }).cards.length === 1, "JSON is found inside a code fence and chatter");
  ok(parseCards('{"cards":[{"q":"Q1","a":"A1"},{"question":"Q2","answer":"A2"},{"q":"","a":"x"},{"q":"no answer"}]}').length === 2 && parseCards('[{"front":"F","back":"B"}]')[0].q === "F", "flashcards: alternative field names, empty cards dropped");
  const qz = parseQuiz(JSON.stringify({ questions: [{ q: "1", options: ["a", "b", "c", "d"], answer: 2, explain: "e" }, { q: "2", options: ["a", "b"], answer: "B" }, { q: "3", options: ["x", "y", "z"], answer: "y" }, { q: "4", options: ["a", "b"], answer: "1" }, { q: "bad", options: ["only"], answer: 0 }, { q: "bad2", options: ["a", "b"], answer: 7 }, { options: ["a", "b"], answer: 0 }] }));
  ok(qz.length === 4 && qz[0].answer === 2 && qz[1].answer === 1 && qz[2].answer === 1 && qz[3].answer === 1 && qz[0].explain === "e", "quiz: answer as number, letter, text or digit string; invalid questions dropped");
  const e1 = (() => { try { parseCards("sorry I cannot"); return ""; } catch (e) { return (e as Error).message; } })(), e2 = (() => { try { parseQuiz('{"questions":[]}'); return ""; } catch (e) { return (e as Error).message; } })();
  ok(e1.includes("expected format") && e2.includes("No quiz"), "unusable answers give a clear message");
  ok(cleanLatex("```latex\n\\frac{a}{b}\n```") === "\\frac{a}{b}" && cleanLatex("$$x^2$$") === "x^2" && cleanLatex("$x$") === "x" && cleanLatex("\\[ y \\]") === "y" && cleanLatex("a=b") === "a=b", "LaTeX is cleaned of fences and delimiters");
  ok(cleanOcr("Here is the transcription:\nHello\nworld") === "Hello\nworld" && cleanOcr("```\nabc\n```") === "abc", "handwriting text is cleaned of lead-ins and fences");
  ok(summaryPrompt("NOTE", "brief").includes("<notes>\nNOTE") && cardsPrompt("N", 12).includes("12") && quizPrompt("N", 8).includes("8") && chatSystem("").includes("empty"), "prompts include the notes and counts");
}
// ---- note text ----
{
  const t = (id: string, x: number, y: number, text: string): TextItem => ({ id, k: "text", x, y, w: 100, text, size: 20, color: "#000" });
  const items: Item[] = [t("b", 300, 100, "right"), t("a", 10, 100, "left"), t("c", 10, 400, "below"), t("d", 10, 50, "top"), t("e", 0, 0, "   ")];
  ok(collectTyped(items) === "top\n\nleft\n\nright\n\nbelow", "typed text in reading order, blanks skipped");
  const st = (id: string, n: number, tool: "pen" | "highlighter" = "pen"): Stroke => ({ id, tool, color: "#000", width: 2, t0: 0, points: Array.from({ length: n }, (_, i) => [i, i, 0.5, i] as [number, number, number, number]) });
  const s1 = inkSignature([st("a", 5), st("b", 6)]);
  ok(s1 === inkSignature([st("a", 5), st("b", 6)]) && s1 !== inkSignature([st("a", 5)]) && s1 !== inkSignature([st("a", 5), st("b", 7)]) && s1 !== inkSignature([st("a", 5), st("c", 6)]) && s1 === inkSignature([st("a", 5), st("b", 6), st("h", 9, "highlighter")]), "ink signature changes with edits, ignores highlighter");
  ok(textSig("abc") === textSig("abc") && textSig("abc") !== textSig("abd"), "text fingerprint");
  const long = "x".repeat(MAX_NOTE_CHARS * 2), clipped = clipText(long);
  ok(clipped.length <= MAX_NOTE_CHARS && clipped.includes("left out") && clipText("short") === "short", "very long notes keep start and end");
  const rec: Recording = { id: "r", src: "attachments/r.webm", startedAt: 0, durationMs: 125000 };
  const txt = buildNoteText({ typed: "T", handwriting: "H", transcripts: [{ rec, text: "spoken" }, { rec, text: "  " }] });
  ok(txt.includes("## Typed notes\nT") && txt.includes("## Handwritten notes") && txt.includes("Audio transcript (2:05)\nspoken") && txt.split("Audio transcript").length === 2, "note text is labelled by source; empty transcripts skipped");
  ok(isEmptyNote({ typed: " ", handwriting: "", transcripts: [] }, false) && !isEmptyNote({ typed: "", handwriting: "", transcripts: [] }, true) && !isEmptyNote({ typed: "x", handwriting: "", transcripts: [] }, false), "an empty note is recognised");
}
// ---- saved AI data ----
{
  const files = new Map<string, string>();
  const fs = { read: async (p: string) => { const v = files.get(p); if (v === undefined) throw new Error("missing"); return v; }, write: async (p: string, d: string) => { files.set(p, d); }, remove: async (p: string) => { files.delete(p); }, mkdir: async () => {}, exists: async (p: string) => files.has(p) };
  ok(aiPath("A/b.pen") === aiPath("A/b.pen") && aiPath("A/b.pen") !== aiPath("A/c.pen") && aiPath("x").startsWith(".pennotes/ai/"), "each note has its own saved-AI file");
  ok(JSON.stringify(await loadAiData(fs, "n")) === JSON.stringify(emptyAi()), "a note with nothing saved loads as empty");
  const d = emptyAi(); d.hw = { sig: "s", text: "hw" }; d.tr.r1 = { text: "t", at: 5 }; d.chat = [{ role: "user", content: "hi" }]; d.cards = { items: [{ q: "q", a: "a" }], src: "z", at: 1 };
  await saveAiData(fs, "n", d);
  const back = await loadAiData(fs, "n");
  ok(back.hw?.text === "hw" && back.tr.r1.text === "t" && back.chat?.[0].content === "hi" && back.cards?.items[0].q === "q", "saved AI data comes back");
  await copyAi(fs, "n", "n2"); ok((await loadAiData(fs, "n2")).hw?.text === "hw" && files.has(aiPath("n")), "copying a note copies its AI data");
  await moveAi(fs, "n", "n3"); ok((await loadAiData(fs, "n3")).hw?.text === "hw" && !files.has(aiPath("n")), "moving a note moves its AI data");
  files.set(aiPath("bad"), "{not json"); ok(JSON.stringify(await loadAiData(fs, "bad")) === JSON.stringify(emptyAi()), "a damaged file is ignored, not fatal");
  const nn = normalizeAiData({ chat: [{ role: "system", content: "x" }, { role: "user", content: "keep" }, 5], quiz: { items: [{ q: "q", options: ["a"], answer: 0 }, { nope: 1 }] }, tr: { a: { text: 5 }, b: { text: "ok", at: 3 } } });
  ok(nn.chat?.length === 1 && nn.quiz?.items.length === 1 && Object.keys(nn.tr).join() === "b", "loading throws away malformed entries");
}
// ---- handwriting pictures ----
{
  const iv = (a: number, b: number) => ({ minY: a, maxY: b });
  const bands = planBands([iv(0, 40), iv(30, 80), iv(100, 140), iv(160, 200), iv(500, 540)], 250);
  ok(bands.length === 2 && bands[0].minY === 0 && bands[0].maxY === 200 && bands[1].minY === 500, "bands are cut in the gaps between lines");
  const tall = planBands([iv(0, 1000)], 300);
  ok(tall.length === 4 && tall[0].minY === 0 && tall[3].maxY === 1000 && tall.every((b) => b.maxY - b.minY <= 300), "one tall block is cut into equal parts");
  ok(planBands([], 100).length === 0, "no writing, no bands");
  const col = (c: string): Stroke => ({ id: "x", tool: "pen", color: c, width: 2, t0: 0, points: [[0, 0, 0.5, 0]] });
  ok(pickBackground([col("#1c1c1e")]) === "#ffffff" && pickBackground([col("#f2f2f7"), col("#ffffff")]) === "#111111" && pickBackground([]) === "#ffffff", "light ink goes on black, dark ink on white");
}
// ---- scroll past the end ----
{
  let s = newOver(), r = pushOver(s, 100, 1000); s = r.s;
  ok(!r.fire && Math.abs(r.pct - 100 / 300) < 1e-9, "a little extra scrolling shows progress only");
  r = pushOver(s, 120, 1100); s = r.s; ok(!r.fire, "still not enough");
  r = pushOver(s, 100, 1200); s = r.s; ok(r.fire && r.pct === 1, "enough extra scrolling adds the page");
  r = pushOver(s, 500, 1300); ok(!r.fire && r.pct === 0, "the tail of the same flick does not add another page");
  s = r.s; r = pushOver(s, 400, 1200 + OVER_LOCK_MS + 50); ok(r.fire, "after the pause a new scroll can add the next page");
  s = newOver(); s = pushOver(s, 200, 0).s; r = pushOver(s, 200, OVER_GAP_MS + 10); ok(!r.fire, "a pause restarts the count");
  s = pushOver(newOver(), 200, 0).s; s = pushOver(s, 0, 50).s; r = pushOver(s, 200, 100); ok(!r.fire, "scrolling back up cancels it");
}
// ---- markdown ----
{
  const inl = parseInline("A **bold** and *it* and `c` and $x^2$ end");
  ok(inl.map((i) => i.t).join() === "text,b,text,i,text,code,text,math,text" && inl[7].s === "x^2" && parseInline("2 * 3 * 4")[0].t === "text", "inline markdown: bold, italic, code, maths; stray stars stay text");
  const md = parseMd("# Title\n\nPara one\nstill one.\n\n- a\n- b\n\n1. x\n2) y\n\n$$\nE=mc^2\n$$\n\n```js\ncode()\n```\n$$a+b$$");
  ok(md.map((b) => b.t).join() === "h,p,ul,ol,math,code,math" && (md[1] as { inline: { s: string }[] }).inline[0].s === "Para one still one." && (md[2] as { items: unknown[] }).items.length === 2 && (md[4] as { s: string }).s === "E=mc^2" && (md[5] as { s: string }).s === "code()" && (md[6] as { s: string }).s === "a+b", "block markdown: headings, paragraphs, lists, display maths, code");
  ok(!JSON.stringify(parseMd("<script>alert(1)</script>")).includes("<b>"), "HTML in the text stays text (never turned into markup)");
}
// ---- live transcription (fake microphone) ----
{
  const made: { stopped: boolean }[] = [];
  const makeRecorder = (): MiniRecorder => {
    const r: MiniRecorder & { stopped: boolean } = { stopped: false, mimeType: "audio/webm", ondataavailable: null, onstop: null, start() {}, stop() { if (this.stopped) return; this.stopped = true; queueMicrotask(() => { this.ondataavailable?.({ data: new Blob([new Uint8Array(5000)]) }); this.onstop?.(); }); } };
    made.push(r); return r;
  };
  const texts: string[] = [], errs: string[] = []; let n = 0;
  const lt = new LiveTranscriber({} as MediaStream, { segmentMs: 25, makeRecorder, transcribe: async (_c, i) => { await sleep(i === 1 ? 30 : 1); if (i === 2) throw new Error("boom"); n++; return i === 3 ? "   " : `part${i}`; }, onText: (t) => texts.push(t), onError: (m) => errs.push(m) });
  lt.start(); lt.start();
  await sleep(140); await lt.stop();
  ok(made.length >= 4 && !lt.active, "the microphone is cut into short clips, one after another");
  ok(texts[0] === "part0" && texts[1] === "part1" && !texts.includes("part2") && !texts.includes("   ") && errs.length === 1 && errs[0] === "boom", "texts arrive in order, a failed clip is reported, blank text is skipped");
  const before = texts.length; await sleep(60); ok(texts.length === before && made.every((m) => m.stopped), "stop() ends everything and delivers the last clip");
  const quiet: string[] = []; const lt2 = new LiveTranscriber({} as MediaStream, { segmentMs: 20, minBytes: 99999, makeRecorder, transcribe: async () => "noise", onText: (t) => quiet.push(t), onError: () => {} });
  lt2.start(); await sleep(50); await lt2.stop(); ok(quiet.length === 0, "clips that are too small (silence) are not sent");
}
// ---- the whole round trip against a local mock AI server ----
{
  const seen: { url: string; headers: http.IncomingHttpHeaders; body: string }[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("latin1"); seen.push({ url: req.url ?? "", headers: req.headers, body });
      const json = (code: number, o: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
      if (req.url === "/v1/messages") {
        const b = JSON.parse(body);
        if (req.headers["x-api-key"] !== "good") return json(401, { error: { type: "authentication_error", message: "invalid x-api-key" } });
        if (b.messages[0].content === "boom-stream") { res.writeHead(200, { "content-type": "text/event-stream" }); res.write('event: error\ndata: {"type":"error","error":{"message":"overloaded"}}\n\n'); return res.end(); }
        if (b.stream) {
          res.writeHead(200, { "content-type": "text/event-stream" });
          const ev = (name: string, d: unknown) => `event: ${name}\ndata: ${JSON.stringify(d)}\n\n`;
          const parts = [ev("message_start", { type: "message_start" }), ev("content_block_delta", { delta: { type: "text_delta", text: "Hel" } }), ev("content_block_delta", { delta: { type: "text_delta", text: "lo " } }), ev("content_block_delta", { delta: { type: "text_delta", text: "world" } }), ev("message_stop", {})].join("");
          if (b.messages[0].content === "slow") { res.write(ev("content_block_delta", { delta: { type: "text_delta", text: "x" } })); return void setTimeout(() => res.end(), 2000); }
          const cut = Math.floor(parts.length / 2); res.write(parts.slice(0, cut)); setTimeout(() => { res.write(parts.slice(cut)); res.end(); }, 15); return; // split in the middle of an event
        }
        return json(200, { content: [{ type: "text", text: "Pong from Claude" }] });
      }
      if (req.url === "/v1/chat/completions") {
        const b = JSON.parse(body);
        if (b.stream) { res.writeHead(200, { "content-type": "text/event-stream" }); for (const t of ["A", "B", "C"]) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`); res.write("data: [DONE]\n\n"); return res.end(); }
        return json(200, { choices: [{ message: { content: "Pong from OpenAI-style" } }] });
      }
      if (req.url === "/v1/audio/transcriptions") {
        if (!String(req.headers["content-type"]).startsWith("multipart/form-data")) return json(400, { error: { message: "not multipart" } });
        return json(200, { text: body.includes('name="model"') && body.includes('filename="clip.webm"') && body.includes("whisper-test") ? "transcribed words" : "missing parts" });
      }
      json(404, { error: { message: "no such route" } });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port, base = `http://127.0.0.1:${port}`;
  const ca: AiConfig = normalizeAi({ provider: "anthropic", anthropic: { baseUrl: base, apiKey: "good", model: "m" }, stt: { baseUrl: `${base}/v1`, apiKey: "k", model: "whisper-test" } });
  const co: AiConfig = normalizeAi({ provider: "openai", openai: { baseUrl: `${base}/v1`, apiKey: "", model: "m" } });

  ok((await chatOnce(ca, "sys", [{ role: "user", content: "ping" }])) === "Pong from Claude" && seen[0].headers["x-api-key"] === "good", "Anthropic: one answer");
  ok((await chatOnce(co, "sys", [{ role: "user", content: "ping" }])) === "Pong from OpenAI-style" && seen[1].headers.authorization === undefined, "OpenAI-style (no key, local): one answer");
  const deltas: string[] = []; const full = await chatStream(ca, "s", [{ role: "user", content: "go" }], { onDelta: (d, f) => deltas.push(d + "|" + f) });
  ok(full === "Hello world" && deltas.length === 3 && deltas[2] === "world|Hello world", "Anthropic: the answer streams in pieces, even when an event is split across packets");
  ok((await chatStream(co, "s", [{ role: "user", content: "go" }])) === "ABC", "OpenAI-style: streaming");
  const e1 = await rejects(chatOnce({ ...ca, anthropic: { ...ca.anthropic, apiKey: "bad" } }, "", [{ role: "user", content: "x" }]));
  ok(!!e1 && e1.message.includes("invalid x-api-key") && e1.message.includes("API key"), "a wrong key gives a readable message");
  const e2 = await rejects(chatStream(ca, "", [{ role: "user", content: "boom-stream" }]));
  ok(!!e2 && e2.message === "overloaded", "an error sent inside a stream is raised");
  const e3 = await rejects(chatOnce(normalizeAi({ provider: "openai", openai: { baseUrl: `${base}/nope`, model: "m" } }), "", [{ role: "user", content: "x" }]));
  ok(!!e3 && e3.message.includes("404"), "a wrong address gives a 404 message");
  const ac = new AbortController(); setTimeout(() => ac.abort(), 150);
  const t0 = Date.now(), e4 = await rejects(chatStream(ca, "", [{ role: "user", content: "slow" }], { signal: ac.signal }));
  ok(!!e4 && e4.name === "AbortError" && Date.now() - t0 < 1500, "cancelling stops a stream at once");
  ok((await transcribeAudio(ca, new Uint8Array([1, 2, 3, 4]), "audio/webm", "clip.webm")) === "transcribed words", "audio is uploaded as a file with the model name and comes back as text");
  const e5 = await rejects(transcribeAudio(normalizeAi({ stt: { baseUrl: "http://127.0.0.1:1/v1", model: "m" } }), new Uint8Array(3), "audio/webm", "a.webm"));
  ok(!!e5 && e5.message.includes("reach"), "an unreachable service says so");
  ok((await testChat(ca)).startsWith("Connected."), "the connection test works");
  server.close();
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
