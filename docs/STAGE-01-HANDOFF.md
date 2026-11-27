# Stage 1 Handoff (Notes and Library) -> paste into Stage 2

**Completed**
- Stage 0 folded in: Vite + React 18 + TypeScript project, builds and type-checks clean.
- Vault = a user-chosen local folder. Folder handle is remembered in IndexedDB; "Reopen" button re-requests permission.
- Create / rename / move / delete notes and folders; sidebar tree; grid view; breadcrumbs.
- Safe saving: atomic writes through the adapter + 800 ms debounced autosave, serialized save queue, flush on Back / unmount / beforeunload, visible Saved/Saving/Unsaved status.

**Key decisions**
- One file per note: `<Title>.note.json`. The file name IS the title (no title field inside the JSON, so they can't drift).
- Folders are real folders. Names starting with "." and root `attachments/` are hidden from the tree (attachments is reserved for Stage 6).
- Storage goes through the `VaultAdapter` interface. Today: `FsaAdapter` (File System Access API, Chromium only). Later: add `TauriFsAdapter` (write temp file + rename) with zero UI changes.
- No network calls, no cloud, no accounts.
- Tauri wrapper was deferred; target device is still unanswered. Nothing here blocks iPad/Android/desktop.
- Rename/Move use `window.prompt` as placeholders; replace with proper dialogs in Stage 12.

**Exact outputs Stage 2 needs**
- `src/vault/types.ts`: `NoteDoc { version:1; id; createdAt; updatedAt; pages: Page[]; scratch }`, `Page { id; strokes: unknown[] }`.
  Stage 2 should: define a `Stroke` type (`{id, tool, color, width, points:[x,y,pressure,t][]}`), set `Page.strokes: Stroke[]`, and DELETE the `scratch` field (keep reading it harmlessly).
- `src/vault/vault.ts`: `Vault.loadNote(path)` / `Vault.saveNote(path, doc)`; `newNote()`.
- `src/NoteView.tsx`: owns load + autosave. Replace the `<textarea>` inside `.paper` with the canvas component and reuse its `edit()` -> `latest/dirty/flush` pipeline (call it whenever a stroke ends).
- Styling tokens are CSS variables in `src/styles.css` (light/dark).

**Not done / known gaps**
- Not run against a real folder in a browser yet (only type-check + build verified). First thing to do: `npm run dev`, open in Chrome/Edge, create notes, restart, confirm persistence.
- Move/rename of large folders copies then deletes (not atomic across a crash).
- No crash-recovery file yet (Stage 5), no tests.

**Run it:** `npm install && npm run dev` (Chrome or Edge). `npm run build` for a production build.
