# Stage 8 Handoff (Audio Recording) -> paste into Stage 9

**Completed**
- **Recording.** An audio bar sits under the toolbar: `● Record` / `Stop 0:07`. Mic -> MediaRecorder (Opus in WebM, mono, 32 kbps ~ 14 MB/hour) -> `attachments/rec-<id>.webm`, appended to disk every second via new `VaultAdapter.appendBytes` (Electron: fsync'd). Writing continues normally while recording. Microphone errors give actionable messages (denied / none found).
- **Model.** `Recording {id, src, startedAt (epoch ms, same clock as Stroke.t0), durationMs, open?}` in `NoteFileV2.pages[0].recordings`, journaled as `JournalLine.ra` (add) / `rr` (remove); replace = remove+add same id. `NoteSession.recordMeta({add,remove})`; `OpenInfo.recordings`. A recording is journaled the moment it starts (`open:true`), progress-updated every 10 s, finalised on Stop. Not part of undo.
- **Crash recovery.** If the app dies mid-recording, the audio file already holds everything up to the last second and the entry stays `open`; the first Play measures the real duration from the audio, clears `open`, and saves it (`Player.onDuration`).
- **Playback + replay** (`src/vault/audio.ts` `Player`; `src/ink/replay.ts`): Play/Pause, slider, `0:04 / 0:09`, recording picker, Delete (the writing stays). While a recording is active, strokes written during it (t0 in [startedAt, startedAt+duration]) appear as the audio reaches them, partly drawn mid-stroke; ink written before/after the recording is always visible. "Show all ink" leaves replay mode. Repaints every frame while playing, once when paused/seeked.
- **Listen tool** (key A): tap writing -> finds the stroke under the pointer, takes the time of the nearest point, picks the recording that covered it, seeks 300 ms earlier and plays. Clear notices if there is no recording / no ink there / the ink wasn't written during a recording.
- **Plumbing.** `Recorder`, `Player`, `AudioService` (`src/vault/audio.ts`); `AudioBar.tsx`; `flushAll()` is now async and runs the pre-flush hook, which commits typed text AND stops/finalises a recording (Back button and window close both use it); leaving the note releases the mic. Electron main: permission handlers (only our window may use `media`), `mic:ensure` (macOS access prompt), `fs:appendBytes`; electron-builder `mac.extendInfo.NSMicrophoneUsageDescription`.

**Tested**
- `npx tsx scripts/test-audio.ts` (12 checks): replay visibility rules incl. boundaries and partial strokes, nearest-point time, recording lookup with slack, recordings through journal replay/replace/remove/compaction, crash-interrupted recording stays `open`. All earlier suites still pass.
- Real Electron (headless) with Chromium's FAKE microphone, 17 checks: Record starts; audio file grows on disk while recording (5.5 -> 9.7 KB); recording journaled as open immediately; Stop finalises (4.96 s, open cleared, 17.9 KB); strokes time-stamped inside the recording; Play advances; at 0:00 nothing is drawn; mid-stroke partial ink (169 of 344 px); end shows everything; Listen tap on stroke B jumps to B's time; tapping empty space explains; "Show all ink" works. Then `kill -9` mid-recording: 10.5 KB of audio on disk, relaunch lists the recording, first Play recovers duration (2.94 s) and it plays.

**Key decisions**
- Ink timing needed no new data: Stage 2's `t0` + per-point `t` is the sync. Offset into audio = `stroke.t0 + point.t - recording.startedAt`.
- Replay hides/reveals by stroke time; items (text/images/PDF) are not time-stamped and are always visible.
- One recording at a time; Stop ends it (no pause/resume yet).
- Recording files are plain chunks appended to one WebM: always playable up to the last full second.

**Exact outputs Stage 9 needs**
- Library metadata is not stored anywhere yet. Suggest a vault-level `.pennotes/index.json` (hidden: tree already skips dot-names) keyed by `NoteFileV2.id` -> `{path, title, tags, favorite, updatedAt, text}` so tags/favorites/search survive renames; write with `VaultAdapter.write` (atomic). Rebuild by scanning `*.note.json` (+ replaying `*.note.journal`: reuse `NoteSession.open()`, strokes decode lazily so it's cheap) and collecting `TextItem.text`.
- Typed text lives in `pages[0].items` (k:"text") of snapshot + journal `ia`; PDF text would come from pdf.js `getTextContent` (`PdfStore.doc` is private; add a `text(src)` method).
- `Vault.tree()` returns `{name,path,kind,children}`; folders are real folders, so "subjects/dividers" can be folders plus per-folder color/order in the index. `App.tsx` renders the sidebar tree and the grid (`.grid`, `.card`).
- Notes list shows names only: add `updatedAt` (file mtime isn't exposed by `VaultAdapter`; add `stat`) and optional thumbnails.
- Recordings add `attachments/rec-*.webm`; deleting a recording/note leaves files behind (cleanup belongs to Stage 10).

**Not done / known gaps**
- Tested only with Chromium's fake mic in a headless sandbox: no real microphone, speakers, Bluetooth headsets, or macOS permission prompt. A signed/packaged mac build also needs the hardened-runtime entitlement `com.apple.security.device.audio-input` (not added). Please test Record on your Mac and tell me what happens.
- Replay shows the FINAL state of the writing: erased strokes never appear, moved/scaled strokes appear in their final place at their original time (edit history isn't recorded). Text/images/PDF aren't replayed.
- Audio clock vs wall clock: `startedAt` is taken at the recorder's start event, so sync can be off by tens of ms.
- No pause/resume, no playback speed, no waveform, no trimming; deleting a recording leaves its file on disk; leaving the note mid-recording stops it (recovered on next Play).
- Duration recovery relies on Chromium's WebM decoder (works here).
- Stage 4-7 gaps still apply (no real-pen test, etc.).

**Run it:** `npm run app:dev` (no new packages). Tests: `npx tsx scripts/test-ink.ts`, `test-store.ts`, `test-items.ts`, `test-pdf.ts`, `test-audio.ts`.
