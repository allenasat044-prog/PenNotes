# PenNotes

A local-first, pressure-sensitive handwriting notes app for the desktop (Electron + React + TypeScript + Vite).
Your notes are plain files in a folder you choose (the "vault"); there is no account, server or cloud.

## Contents
1. [Features](#features)
2. [Quick start](#quick-start)
3. [Using the app](#using-the-app)
4. [Keyboard shortcuts](#keyboard-shortcuts)
5. [Page templates](#page-templates)
6. [Plugins](#plugins)
7. [Where your data lives](#where-your-data-lives)
8. [Project layout](#project-layout)
9. [Tests](#tests)
10. [Releases and installers](#releases-and-installers)
11. [Project status and what is missing](#project-status-and-what-is-missing)

## Features
- **Ink:** pressure-sensitive pen and highlighter (perfect-freehand), eraser (part of stroke / whole stroke), hold-still-to-snap to a line or circle, palm rejection (fingers pan and pinch-zoom, pen and mouse draw), select / move / scale, text boxes, images, undo and redo.
- **Page templates:** 11 Flexcil A4 pages (lined, grid, legal pad in white / yellow / dark, two October themes). A template note is a finite page area: you can only write on the pages. Multiple pages per note.
- **Infinite canvas:** "Blank" notes have no page edge (zoom 2 % to 800 %), fast with 10,000+ strokes.
- **PDF:** import PDFs, write on the pages, export the annotated PDF (ink stays vector).
- **Audio:** record while you write, tap your writing with Listen to hear what was said at that moment.
- **Library:** folders with colours, tags, favourites, full-text search (titles, tags, typed text), Ctrl/Cmd+K.
- **Export:** PNG (whole note or what is on screen) and PDF; template notes export one A4 sheet per page.
- **Safety:** every edit is journaled within about 150 ms (crash recovery), snapshots are replaced atomically, one-click zip backup and restore, clean-up of unused attachments.
- **Plugins:** sandboxed plugins (pen tools, commands, toolbar buttons, export formats). See `docs/PLUGINS.md`.
- **Full-screen writing:** one button (or the F key) hides the sidebar and title bar so the page fills the window.
- **Settings page:** light / dark / system theme, pressure feel (soft / normal / firm), finger writes on or off, palm-rejection time, hold-to-snap time, the page used for new notes, and your own keyboard shortcuts.

## Quick start
Requirements: Node.js 18 or newer, macOS / Windows / Linux.

```
npm install
npm run app:dev
```
The first start asks you to pick the notes folder. Other commands:

| command | what it does |
|---|---|
| `npm run app:dev` | development: Vite + Electron with live reload |
| `npm run app` | production build, then run it in Electron |
| `npm run build` | type-check + production build into `dist/` |
| `npm run typecheck` | TypeScript only |
| `npm run dist` | build an installer into `release/` (see below) |

## Using the app
- **New note** asks for a page template (or "Blank, unlimited canvas"), or uses the page you chose in Settings. Your last pick in the picker is remembered.
- In a note the toolbar has: Pen, Highlighter, Eraser, Select, Text, Listen (icons; hover for the name), colours, widths, Snap shapes, then the full-screen button, **Template…**, **+ Page / - Page**, **Export…**, **Insert…**, Undo, Redo. Plugin tools (for example Laser) appear after Listen.
- **Template…** changes the template of the current note or goes back to Blank. The app asks first if writing would be hidden or the paper turns light/dark.
- **Insert…** adds an image or a PDF (you can also paste or drag files in). PDFs cannot be added to a template note.
- **Back up vault to zip…**, **Restore from backup…**, **Clean up unused files…**, **Plugins…**, **Settings…** and **Change notes folder…** are at the bottom of the sidebar.
- Fingers pan (one) and zoom (two); Space+drag or the middle mouse button pans; the wheel pans; Ctrl/Cmd+wheel zooms.

## Keyboard shortcuts
| key | action |
|---|---|
| P / H / E / L / T / A | Pen / Highlighter / Eraser / Select / Text / Listen |
| F | full-screen writing on/off |

The letter keys above are the defaults; change them in **Settings… > Keyboard shortcuts**.

| key | action |
|---|---|
| Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y | undo / redo |
| Delete or Backspace | delete the selection |
| Esc | clear the selection |
| Space + drag | pan |
| Ctrl/Cmd+K | search |
| Ctrl+Shift+P | show drawing performance numbers |

## Page templates
- A page is A4: 794 x 1123 world units (96 dpi), pages are stacked with a gap. Up to 50 pages.
- The pen can only start on a page and stays on the page it started on. Text, images and selections are kept on the pages; everything is clipped to the pages.
- Dark paper (dark and October templates) switches the pen and text colours to a light palette (same colour slots).
- Saved as `pages[0].setup = { t: "<template id>", n: <pages> }` in the note file; no `setup` = unlimited canvas, so older notes are unaffected.
- The page pictures are generated from the Flexcil PDFs: `python3 scripts/make-templates.py <folder with the PDFs>` (needs poppler and Pillow; not needed to run the app). They are stored as data-URL modules in `src/templates/art/` because the app loads from `file://`.
- Add your own template: add a picture module in `src/templates/art/`, a loader in `src/templates/artwork.ts`, a thumbnail in `src/templates/thumbs.ts` and an entry in `src/templates/catalog.ts`.

## Plugins
A plugin is a folder `<vault>/.pennotes/plugins/<id>/` with `manifest.json` and `main.js`. It runs in a sandboxed iframe with no network, files or app access, only the `window.pennotes` API, and only after you turn it on and approve its permissions on this computer. Full guide: `docs/PLUGINS.md`. Example plugins (Laser pointer, Straight line tool, SVG export) are installed from the Plugins page.

## Where your data lives
```
<vault>/
  My note.note.json        snapshot of a note (strokes, text, images, page setup)
  My note.note.journal     edits since the last snapshot (deleted when folded in)
  attachments/             images (<hash>.png), PDFs (<hash>.pdf), recordings (rec-<id>.webm)
  .pennotes/index.json     tags, favourites, folder colours, search index
  .pennotes/plugins/       installed plugins
  .pennotes/plugins.json   plugin settings
```
Plugin approvals are stored on the computer (not in the vault), so a restored backup never starts plugins by itself. Tool choices (colours, widths) are kept in `pen.settings` and Settings-page options in `pen.prefs` (both in the app's local storage on this computer).

## Project layout
```
electron/     main process, preload, backup/restore
src/App.tsx   library, sidebar, dialogs, vault mounting
src/NoteView.tsx    one open note
src/ink/      canvas, toolbar, rendering, selection, shapes, spatial index
src/templates/      page templates (catalog, geometry, pictures)
src/vault/    note files, journal, codec, search, library index, PDF/audio/media
src/export/   PNG and PDF export
src/plugins/  plugin host, sandbox, manifest, examples
src/prefs.ts   Settings-page options (theme, touch, shortcuts)
src/ui/       dialogs, plugin page, settings page, library view, icons
scripts/      test suites and helper scripts
docs/         one handoff per stage, PLUGINS.md
```
`docs/STAGE-*-HANDOFF.md` list what each stage built, the decisions made and the known gaps.

## Tests
```
npx tsx scripts/test-ink.ts
npx tsx scripts/test-store.ts
npx tsx scripts/test-items.ts
npx tsx scripts/test-pdf.ts
npx tsx scripts/test-audio.ts
npx tsx scripts/test-library.ts
npx tsx scripts/test-plugins.ts
npx tsx scripts/test-templates.ts
npx tsx scripts/test-prefs.ts
node scripts/test-backup.cjs
```
All suites except `test-backup.cjs` (needs Electron) run in plain Node.

## Releases and installers

### Download
Every update of the `main` branch produces a new release on the repository's **Releases** page (tag `v<major>.<minor>.<build number>`, for example `v0.1.42`):

| system | file |
|---|---|
| macOS, Apple silicon (M1 and newer) | `PenNotes-<version>-mac-arm64.dmg` |
| macOS, Intel | `PenNotes-<version>-mac-x64.dmg` |
| Windows | `PenNotes-<version>-win-x64.exe` (installer) or `…-win-x64.zip` (no install) |
| Linux | `PenNotes-<version>-linux-x86_64.AppImage` or `…-linux-x64.tar.gz` |

`SHA256SUMS.txt` is attached to every release. The builds are **not code-signed yet**, so the first start needs one extra step:
- **macOS:** drag PenNotes to Applications, then right-click it > Open > Open. If macOS says the app is damaged, run `xattr -cr /Applications/PenNotes.app` once.
- **Windows:** SmartScreen > More info > Run anyway.
- **Linux:** `chmod +x PenNotes-*.AppImage`, then run it. (Ubuntu 22.04 and newer may need `libfuse2`.)

### How the automatic release works
`.github/workflows/release.yml` runs on every push to `main` (pushes that only change `*.md` files or `docs/` are skipped) and when you press **Run workflow** under the repository's **Actions** tab:
1. **test:** `npm ci`, TypeScript check and all test suites on Linux. If anything fails, no release is made.
2. **build:** macOS, Windows and Linux are built in parallel with electron-builder.
3. **release:** the installers are collected, checksums are added and a GitHub Release is created with automatic release notes.

The version number comes from `package.json` (`major.minor`) plus the workflow run number, and is only written into the built app, so you never edit it for a release. To start a new line such as 0.2.x or 1.0.x, change `version` in `package.json`.

One repository setting to check once: **Settings > Actions > General > Workflow permissions** must allow workflows to create releases ("Read and write permissions"). The workflow also asks for `contents: write` itself.

### Building on your own computer
```
npm run dist:mac
npm run dist:win
npm run dist:linux
```
Each builds only for the system you run it on (Windows installers need Windows, macOS ones need a Mac) and writes into `release/`. `npm run dist` builds for the current system.

### Still to do for a professional release
- **Code signing and notarisation (macOS):** needs an Apple Developer account (99 USD a year). Then add the certificate and an app-specific password as repository secrets, remove `"identity": null` from `package.json` and set `hardenedRuntime`. `build/entitlements.mac.plist` already contains the microphone entitlement.
- **Windows signing:** needs a code-signing certificate (or Azure Trusted Signing).
- **Auto-update:** electron-updater, which needs signed builds to be reliable.

## Project status and what is missing

### How complete is it?
These are honest estimates, not measurements.

| area | done | notes |
|---|---|---|
| Core note-taking features (ink, canvas, text, images, undo, templates, PDF, audio, library, search, export, backup, plugins) | about 90 % | everything on the feature list exists and passes its automated tests |
| Polish and settings (Settings page, themes, shortcuts, gestures, icons) | about 70 % | Settings page, theme switch, custom shortcuts, finger-writes, pressure feel, icons, full-screen mode done; no pressure-curve graph, tilt, double-tap or scribble gestures |
| Release engineering (icon, signing, notarisation, auto-update, installers) | about 60 % | app icon, installers for macOS / Windows / Linux and the automatic GitHub release are done; Linux packaging was run and started; signing, notarisation and auto-update are not |
| Testing on real hardware (real pen, microphone, Mac dialogs, other computers) | about 40 % | you tested the pen and Mac; microphone, backup on a second computer and the installer are still untested |
| **Overall: finished app you can hand to other people** | **about 84 %** | roughly 90 % for features, held back by release work and remaining device testing |

### Missing or weak, most important first
1. **Real-device testing still open:** microphone and macOS permission prompt, Finder drag-and-drop, native Save/Open dialogs, restoring a backup on a second computer, a built installer.
2. **More settings:** default pen colour and width, tilt, double-tap and scribble gestures, a drawn pressure-curve editor, remappable non-letter shortcuts.
3. **Release:** code signing and notarisation (macOS and Windows), auto-update, a content-security policy for the main window, minifying `electron/*.cjs`. The Windows and macOS installers are built by the workflow but nobody has run them yet.
4. **Plugins:** no CPU limit (a plugin stuck in an endless loop can freeze the app), no plugin settings screen, no shortcuts for plugin tools, no access to items/PDF/audio.
5. **Templates:** one template per note (no per-page template), no A5/Letter or landscape, no recolouring of old ink when switching light/dark paper, no template pictures in the library.
6. **Ink editing:** no copy/paste/duplicate of a selection, no rotate or non-uniform scale, no rectangle/triangle snapping, selection is lost on undo, undo history is lost when you leave the note, the eraser ignores text and images.
7. **Text and images:** no bold/italic/fonts, no image crop/rotate, no SVG, animated GIFs show the first frame.
8. **PDF:** no page reorder/delete/blank pages, forms/links are not guaranteed to survive export, pages get soft above about 3x zoom, no text search inside imported PDFs.
9. **Audio:** no pause/resume, speed, trim or waveform; replay shows the final state of the writing (erased strokes never appear).
10. **Library:** no handwriting search (needs a bundled recognition model), no file watcher (changes made by other programs appear after restart), no thumbnails, no drag-and-drop filing, nothing virtualised for thousands of notes.
11. **Backup:** no Zip64 (a single file over 4 GB or more than 65,535 files fails), no encryption, desktop app only.
12. **Export:** one-page PDF for blank-canvas notes, very large notes are scaled down, no export of a selection or many notes, no audio export.
13. **Sync and sharing:** none by design (local-first); copy the vault or use a backup zip.
14. **Accessibility and languages:** English only, keyboard-only use of the canvas is limited.

### Suggested order for the rest of Stage 12
Check the first automatic release on all three systems, then plugin CPU limits, copy/paste of a selection and PDF page editing, then signing and notarisation.
