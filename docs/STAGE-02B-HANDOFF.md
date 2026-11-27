# Stage 2B Handoff (Desktop App Shell) -> paste into Stage 3

**Completed**
- Electron shell: `electron/main.cjs` (window, menu, IPC, safe file access) + `electron/preload.cjs` (`window.pen` bridge). Plain CommonJS, no build step.
- App opens straight into a vault, no setup screen: default `~/Documents/PenNotes Vault`, or the folder chosen via File > Change Notes Folder (remembered in the OS app-data `config.json` with window size).
- All file access is in the main process, confined to the vault root (path traversal blocked). Writes are atomic: temp file -> fsync -> rename.
- Native menu: New Note (Ctrl/Cmd+N), Change Notes Folder, Show Notes Folder in Files. Single-instance lock.
- Data safety: on window close, main asks the renderer to flush pending autosave (2 s cap) before closing.
- In-app dialogs (rename, move-to-folder, new folder, delete confirm) replace `window.prompt`, which Electron doesn't support.
- Sidebar footer: Show folder in Files / Change notes folder. Browser mode (File System Access API) still works as a fallback.
- Smoke-tested headless: app boots, auto-opens the vault, IPC write/read/move/list/exists/remove work, `../` escape is rejected.

**Key decisions**
- Electron, not Tauri, for desktop: Chromium gives reliable Pointer Events pressure/tilt on Windows, macOS and Linux (WebKitGTK on Linux is weak for pens). Tauri/native remains the plan for iPad/Android via the same `VaultAdapter`.
- Renderer picks its backend by `window.pen` (Electron) vs File System Access (browser).
- `src/flushRegistry.ts`: the open note registers `flush()`; `flushAll()` is called on close and before switching vault.
- Desktop skips the `beforeunload` guard (main-process flush replaces it).
- No CSP yet; unsigned builds.

**Exact outputs Stage 3 needs**
- Unchanged from Stage 2: `src/ink/render.ts` (`paintBase` loops over all strokes), `src/ink/InkCanvas.tsx` (`strokes.current.push(stroke)` in `onUp`), `Stroke` types in `src/vault/types.ts`.
- New: `ElectronAdapter` (`src/vault/electronAdapter.ts`) beside `FsaAdapter`; `window.pen` typings in `src/electron.d.ts`.
- Scripts: `npm run app:dev` (hot reload in Electron), `npm run app` (built app), `npm run dist` (installer into `release/`), `npm run dev` (browser only).

**Not done / known gaps**
- Not tested with a real pen or on Windows/macOS; installers (`npm run dist`) not built or signed here.
- Linux dev: if Electron prints a sandbox/SUID error, run `npx electron . --no-sandbox` (dev only).
- No app icon yet, no auto-update.
- IPC error prefixes are stripped in the UI by a regex in `App.tsx` (`msg`).
