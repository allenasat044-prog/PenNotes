<p align="center">
  <img src="https://raw.githubusercontent.com/allenasat044-prog/assets/main/gifs/ops.gif" width="100%" height="250" alt="Banner">
</p>

# PenNotes

A local-first, pressure-sensitive handwriting notes app for the desktop (Electron + React + TypeScript + Vite).
Your notes are plain files in a folder you choose (the "vault"); there is no account, server or cloud.

## Contents
1. [Screenshots](#screenshots)
2. [Features](#features)
3. [Install the app (macOS, Windows, Linux)](#install-the-app-macos-windows-linux)
4. [Run from source](#run-from-source)
5. [Using the app](#using-the-app)
6. [Keyboard shortcuts](#keyboard-shortcuts)
7. [Page templates](#page-templates)
8. [Plugins](#plugins)
9. [Where your data lives](#where-your-data-lives)
10. [Project layout](#project-layout)
11. [Tests](#tests)
12. [Releases and installers](#releases-and-installers)
13. [Project status and what is missing](#project-status-and-what-is-missing)
14. [Credits](#credits)

## Screenshots
Handwriting, highlighter, typed text and drawings on a yellow legal-pad page (dark app theme):

![A note on the yellow legal pad template with handwriting, highlighter, typed text and drawings](docs/images/screen-note-legal-pad.png)

Pen styles: Fine pen, Fountain pen, Brush pen, Marker, Calligraphy and Pencil. Press harder for a thicker line, lift for a thinner one. Snap shapes turns a held stroke into a clean line or circle:

![The pen tool with the six pen styles above the colours, on a grid page with hand-drawn shapes](docs/images/screen-pen-styles.png)

A note that mixes pens, fonts and drawings (the red speech bubble and the blue speaker are drawn with the Marker and Pencil styles):

![A grid note with stars, handwritten fonts, a speech bubble and a speaker icon drawn with different pens](docs/images/screen-pen-note.png)

Sketch shapes: rectangle, ellipse, line, arrow, diamond, triangle and star, with No fill / Hatch / Cross / Solid and Neat / Sketchy / Messy looks, here on a dark anatomy template:

![The shapes tool options above a dark page with an anatomy of the heart diagram](docs/images/screen-shapes-tool.png)

Shapes look hand-drawn and can be selected, moved and scaled:

![Hand-drawn rectangles and stars, one star selected with a dashed box and corner handles](docs/images/screen-sketch-shapes.png)

Typing on the page with a handwriting font (the font list is in the toolbar, or open the Library):

![The text tool with the Sue Ellen Francisco font picked and text being typed on the page](docs/images/screen-text-fonts.png)

The Library: fonts (and templates) in one place, with "+ Add font..." for your own .ttf, .otf or .woff files:

![The Library dialog on the Fonts tab listing Normal font, Just Another Hand, Annie Use Your Telescope and Sue Ellen Francisco](docs/images/screen-library-fonts.png)

Export a note as a PNG (whole note or what is on screen) or as a PDF on the page template:

![The Export this note as dialog with PNG and PDF choices](docs/images/screen-export.png)

The Gallery shows your folders and their notes:

![The Gallery page with two folders, one empty and one with two notes](docs/images/screen-gallery.png)

Plugins add pen tools, toolbar buttons, commands and export formats; nothing runs until you turn it on:

![The Plugins page listing Laser pointer, Straight line tool and SVG export, all off](docs/images/screen-plugins.png)

## Features
- **Ink:** pressure-sensitive pen and highlighter (perfect-freehand), eraser (part of stroke / whole stroke), hold-still-to-snap to a line or circle, palm rejection (fingers pan and pinch-zoom, pen and mouse draw), undo and redo.
- **Precise selection:** the Select tool cuts strokes exactly along your loop. Only the part of a stroke inside the loop is selected; the rest stays where it is. Text boxes and pictures are selected when at least half of them is inside the loop. Move, scale, delete, cut, copy and paste work on that selection, and cutting + moving is one undo step.
- **Typing right on the page:** with the Text tool, tap anywhere and type: there is no box or outline while you write, the page template shows through, and the text already looks the way it will in your chosen font. A new text runs from where you tapped to the right side of the page. Double-click existing text to edit it.
- **Page templates:** 45 built-in pages: lined, grid and legal pad in white / yellow / dark, college-ruled and notebook papers, a brain-dump journal, a composition book, anatomy diagrams, autumn themes (Chuseok, Mid-Autumn, October, September) and landscape monthly / weekly / daily planners. Sizes: A4, US Letter, notebook and landscape. A template note is a finite page area: you can only write on the pages. Multiple pages per note, with a page navigator.
- **Your own templates:** add a PDF (its first page) or a picture as a template. The page takes the proportions of the file (A4, Letter, landscape...), is stored in your notes folder and shows up under "My templates".
- **Notability-style layout:** sidebar (search, Notes, Gallery, folders), a note list with preview pictures and Recents / Favorites tabs, and the note with a floating tool pill. The Gallery shows your folders as cards with previews of their notes. Every note and folder has copy, move and delete buttons.
- **Sidebar tools as icons:** at the bottom of the sidebar a row of icons replaces the text links: show the folder in Files, back up the vault, restore from a backup, clean up unused files, plugins, and change the notes folder (the name shows when you hover).
- **Menus with icons:** the note options (the "..." on a note, or right-click / long-press a note) open a small pop-up menu with an icon for each action: Rename, Favorite, Duplicate or copy to, Move to, Tags, Delete. Folders get Rename, Move to, Copy to, Color and Delete. The "..." above the note list has New folder and Sort by (a tick shows the active sort). The "..." inside a note has icons too (sidebar, add / remove page, plugin commands). Keyboard: arrow keys, Enter, Esc.
- **Scroll to add pages:** on a page-template note, scrolling on past the last page (once it has writing on it) shows "Keep scrolling to add a page" and then adds one. One flick adds one page; switch it off in Settings.
- **Pages sidebar:** the **Pages** button in the toolbar opens a sidebar with a real preview of every page (template, writing and text). Press a page to jump to it. The **...** on a page (or right-click it) opens: **Add page**, **Cut**, **Copy**, **Paste**, **Duplicate**, **Move up / down**, **Clear page** and **Delete**. Pages that are cut or copied can be pasted into another note too. **Select** lets you pick several pages and duplicate, copy, cut or delete them together. The bookmark on a page marks it; **All Pages / Bookmarked Pages** filters the list, the search box finds pages by their typed text, and the square button switches between large and small previews. Everything can be undone with Undo, including the page count, and bookmarks move with their pages. Notes without a page template (a free canvas) offer to choose one. A note can have up to 50 pages and always keeps at least one.
- **Smart Notes (AI):** the sparkle button in the toolbar opens a panel with **Summary** (brief, key points or study guide, written live as the AI streams it), **Flashcards** (flip, mark as known, copy for Anki), **Quiz** (multiple choice with explanations and a score), **Chat** with your notes (ask for explanations, quiz me, what did I miss) and **Audio**. The AI reads your typed text, your handwriting (read from pictures of your strokes once and remembered until the ink changes) and your audio transcripts. Maths is shown with KaTeX. Everything it makes is saved with the note (`.pennotes/ai/`) and follows the note when you rename, move or copy it.
- **Handwriting to text and math to LaTeX:** with the lasso tool, select your writing and press the **Aa** button (typed text) or the **Σ** button (LaTeX with a live preview). Fix the result if needed, then copy it, insert it as a text box, or replace the handwriting with it.
- **Record and transcribe audio:** the **Audio** tab transcribes any recording in the note. Turn on **Live transcription while recording** to see words appear as you speak (the microphone is cut into 15-second clips, each sent as soon as it ends), and **Keep the summary up to date** to refresh the summary about every 90 seconds while you record.
  - **Setting it up:** Settings > Smart Notes (AI), or the first time you open the panel. Chat, summaries, quizzes and handwriting use **Claude (Anthropic)** or any **OpenAI-style** service (OpenAI, Groq, OpenRouter, or Ollama / LM Studio running on your computer, which need no key). Transcription uses a Whisper-style service (OpenAI, Groq, or a local Whisper server), because Claude cannot transcribe audio. Handwriting needs a model that can see pictures. Requests are sent from the app itself; keys stay on this computer only (not in notes or backups). Nothing is sent until you press a Smart Notes button.
- **Infinite canvas:** "Blank" notes have no page edge (zoom 2 % to 800 %), fast with 10,000+ strokes.
- **PDF:** import PDFs, write on the pages, export the annotated PDF (ink stays vector).
- **Audio (like Notability):** press the microphone to record; a red bar shows the time and a stop button, and the player opens when you stop. The Listen tool (speaker button) opens the player any time: recordings list, back 15 s, play / pause, forward 15 s, a position bar with the time played and the time left, speed (1x, 1.25x, 1.5x, 2x, 0.75x), a button to show all the writing again, and close. Tap your writing with Listen to hear what was said at that moment. Your writing is replayed in step with the audio.
- **Library:** folders with colours, tags, favourites, full-text search (titles, tags, typed text), Ctrl/Cmd+K.
- **Export:** PNG (whole note or what is on screen) and PDF; template notes export one A4 sheet per page.
- **Safety:** every edit is journaled within about 150 ms (crash recovery), snapshots are replaced atomically, one-click zip backup and restore, clean-up of unused attachments.
- **Plugins:** sandboxed plugins (pen tools, commands, toolbar buttons, export formats). See `docs/PLUGINS.md`.
- **Updates inside the app:** Settings > About and updates (or Help > Check for Updates…) looks for a newer release, downloads the installer for your system, checks its SHA-256 and opens it. A button in the sidebar tells you when an update exists.
- **Library (the "+" in the tool pill):** fonts and templates in one place, each with a "+ Add" button for your own.
  - **Pen styles:** pick one in the row above the colours when the Pen is selected: Fine pen, Fountain pen, Brush pen, Marker, Calligraphy (flat nib) and Pencil (grainy). Press harder for a thicker line and lift for a thinner one; the ends taper. Mouse and finger get speed-based pressure instead. The style is saved with each stroke and exports to PNG and PDF (pencil grain is on screen and PNG only; the PDF gets a flat soft ink).
  - **Pen response (Settings, "Pen and touch"):** the **pen test pad** shows what your tablet sends (pen or mouse, pressure, tilt) and draws dots that follow the pressure exactly like a stroke does. Press as hard as you can and click "Use as my hardest press": the app then treats that as full pressure, so a pen that never reports 1.0 still writes its thickest line. Pressure noise from the driver is smoothed and a 0 reading at the start of a stroke is ignored. **Stabilizer** (Off / Low / Medium / High) damps hand shake with a One Euro filter: strong smoothing while you move slowly, almost none while you move fast. **Less lag** draws the line a few samples ahead of the pen (never saved). **Pencil tilt shading**: the Pencil writes wider when you hold the pen flat (needs a pen that reports tilt).
  - **XP-Pen:** install the XP-Pen driver, and check that its own test pad shows pressure. If the pen test pad says "the app sees a mouse", the driver is not sending pen data to the app.
  - **Fonts:** three built-in handwriting fonts (Just Another Hand, Annie Use Your Telescope, Sue Ellen Francisco) plus your own .ttf / .otf / .woff / .woff2 files, per text box.
  - **Templates:** pick one for the open note or add your own.
- **Sketch shapes (Rough.js):** the Shapes tool draws rectangles, ellipses, lines, arrows, diamonds, triangles and stars with a hand-drawn look (Neat, Sketchy or Messy; no fill, hatch, cross-hatch or solid). Shapes are objects you can select, move, scale and delete, and they export to PNG and PDF.
- **Full-screen writing:** one button (or the F key) hides the sidebar and title bar so the page fills the window.
- **Settings page:** light / dark / system theme, pressure feel (soft / normal / firm), a pen test pad with pressure calibration, stabilizer, less lag, pencil tilt shading, finger writes on or off, palm-rejection time, hold-to-snap time, the page used for new notes, and your own keyboard shortcuts.

## Install the app (macOS, Windows, Linux)
Every update of the project is built automatically and published on the **Releases** page: https://github.com/allenasat044-prog/PenNotes/releases/latest

Pick the file for your system in the browser, or use the commands below. The commands use the GitHub CLI (`gh`); after installing it, log in once with `gh auth login` (choose GitHub.com, HTTPS, browser). The builds are not code-signed yet, so each system shows one warning the first time.

### macOS
Find out which chip you have (`arm64` = Apple silicon M1 or newer, `x86_64` = Intel):

```
uname -m
```

Install the GitHub CLI and download the installer. Use `mac-arm64` for Apple silicon, or `mac-x64` for Intel:

```
brew install gh
gh auth login
gh release download --repo allenasat044-prog/PenNotes --pattern "*mac-arm64.dmg" --dir ~/Downloads
```

Open the disk image, drag PenNotes onto Applications, then remove the download quarantine mark. This is what fixes the message "PenNotes is damaged and can't be opened":

```
open ~/Downloads/PenNotes-*-mac-arm64.dmg
xattr -cr /Applications/PenNotes.app
open /Applications/PenNotes.app
```

Without the terminal: right-click PenNotes in Applications > Open > Open.

### Windows (PowerShell)
Install the GitHub CLI, then close and reopen PowerShell so `gh` is found:

```
winget install GitHub.cli
```

Download the installer, unblock it and run it:

```
gh auth login
gh release download --repo allenasat044-prog/PenNotes --pattern "*win-x64.exe" --dir $HOME\Downloads
Get-ChildItem $HOME\Downloads\PenNotes-*-win-x64.exe | Unblock-File
Start-Process (Get-ChildItem $HOME\Downloads\PenNotes-*-win-x64.exe | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
```

If SmartScreen says "Windows protected your PC": More info > Run anyway.

No installation needed? Download the zip instead and start `PenNotes.exe` from the unpacked folder:

```
gh release download --repo allenasat044-prog/PenNotes --pattern "*win-x64.zip" --dir $HOME\Downloads
Expand-Archive $HOME\Downloads\PenNotes-*-win-x64.zip -DestinationPath $HOME\PenNotes-app
```

### Linux
Install the GitHub CLI (Ubuntu / Debian shown; other systems: https://cli.github.com), download the AppImage, make it executable and run it:

```
sudo apt install gh
gh auth login
gh release download --repo allenasat044-prog/PenNotes --pattern "*linux-x86_64.AppImage" --dir ~/Downloads
chmod +x ~/Downloads/PenNotes-*-linux-x86_64.AppImage
~/Downloads/PenNotes-*-linux-x86_64.AppImage
```

AppImages need FUSE 2. If it refuses to start on Ubuntu 22.04 or newer, install it (on Ubuntu 24.04 the package is `libfuse2t64`):

```
sudo apt install libfuse2
```

If you see a sandbox error, start it once with `--no-sandbox`:

```
~/Downloads/PenNotes-*-linux-x86_64.AppImage --no-sandbox
```

Prefer a plain archive? Download the `.tar.gz`, unpack it and run the `pennotes` file inside:

```
gh release download --repo allenasat044-prog/PenNotes --pattern "*linux-x64.tar.gz" --dir ~/Downloads
mkdir -p ~/PenNotes-app
tar -xzf ~/Downloads/PenNotes-*-linux-x64.tar.gz -C ~/PenNotes-app
```

The first time you start the app it asks for a notes folder (the "vault"). Nothing is uploaded anywhere.

## Run from source
For developers. Requirements: Node.js 18 or newer and git, on macOS, Windows or Linux.

Install Node.js:

```
brew install node
```
on macOS,
```
winget install OpenJS.NodeJS.LTS
```
on Windows (PowerShell), and
```
sudo apt install nodejs npm
```
on Debian / Ubuntu (a newer version via https://nodejs.org if yours is older than 18).

Then the same on every system:

```
git clone https://github.com/allenasat044-prog/PenNotes.git
cd PenNotes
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
| `npm run dist:mac` | build the macOS installers (needs a Mac) |
| `npm run dist:win` | build the Windows installers (needs Windows) |
| `npm run dist:linux` | build the Linux AppImage and tar.gz (needs Linux) |

## Using the app
- **New note** asks for a page template (or "Blank, unlimited canvas"), or uses the page you chose in Settings. Your last pick in the picker is remembered.
- In a note the toolbar is made of icons (hover for the name and shortcut): Pen, Highlighter, Eraser, Select, Text, Listen; then colours, widths and Snap shapes; on the right full-screen, Template, add page, remove page, Export, Insert, Undo and Redo. With the Select tool a trash icon deletes the selection. Plugin tools (for example Laser) appear after Listen.
- **Template** (the page icon) changes the template of the current note or goes back to Blank. The app asks first if writing would be hidden or the paper turns light/dark. Pages of another size (for example Letter) can only be chosen while the note is still empty.
- **+ Add my own template…** (at the bottom of the template picker, or **Settings… > My templates**): choose a PDF or a picture. Under Settings > My templates you can also rename or delete the templates you added.
- **Copy and move:** on every note and folder (in the note list and, for folders, in the Gallery) the **copy** and **move** buttons appear next to delete when you point at the row. Copy asks where to put the copy: "Same folder" makes a duplicate ("name copy"), or pick another folder; copying a folder copies everything in it, and copied notes keep their tags. Moving or renaming the note you have open closes it first, so it can never save to the old place.
- **Sidebar button** (top left of the note) hides the sidebar and note list so the page fills the window; the page navigator (bottom right) jumps between pages.
- **Insert** (the picture icon) adds an image or a PDF (you can also paste or drag files in). PDFs cannot be added to a template note.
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
| Delete, Backspace or Ctrl/Cmd+Backspace | delete the selection |
| Ctrl/Cmd+X | cut the selection (copies it, then deletes it) |
| Ctrl/Cmd+C | copy the selection |
| Ctrl/Cmd+V | paste (a little offset from the original; works between notes, and also pastes pictures and text) |
| Ctrl/Cmd+A | select everything in the note |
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
- The extra built-in pages come from a folder of PDFs: `python3 scripts/make-pack.py <folder>` rebuilds `src/templates/art/`, `thumbs-pack.ts` and `pack.ts` (smooth pages become small palette PNGs, textured ones JPEGs).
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
electron/update.cjs   in-app update check and verified download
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
npx tsx scripts/test-lasso.ts
npx tsx scripts/test-update.ts
npx tsx scripts/test-copy.ts
npx tsx scripts/test-brushes.ts
node scripts/test-backup.cjs
```
All suites except `test-backup.cjs` (needs Electron) run in plain Node.

## Releases and installers

### Download
See [Install the app](#install-the-app-macos-windows-linux) above for the download commands for each system. Every update of the `main` branch produces a new release (tag `v<major>.<minor>.<build number>`, for example `v0.1.42`) with these files and a `SHA256SUMS.txt`:

| system | file |
|---|---|
| macOS, Apple silicon (M1 and newer) | `PenNotes-<version>-mac-arm64.dmg` (and `.zip`) |
| macOS, Intel | `PenNotes-<version>-mac-x64.dmg` (and `.zip`) |
| Windows | `PenNotes-<version>-win-x64.exe` (installer) or `…-win-x64.zip` (no install) |
| Linux | `PenNotes-<version>-linux-x86_64.AppImage` or `…-linux-x64.tar.gz` |

The builds are **not code-signed yet**; see the first-start steps for each system in the install section.

### How the automatic release works
`.github/workflows/release.yml` runs on every push to `main` (pushes that only change `*.md` files or `docs/` are skipped) and when you press **Run workflow** under the repository's **Actions** tab:
1. **test:** `npm ci`, TypeScript check and all test suites on Linux. If anything fails, no release is made.
2. **build:** macOS, Windows and Linux are built in parallel with electron-builder.
3. **release:** the installers are collected, checksums are added and a GitHub Release is created with automatic release notes.

The version number comes from `package.json` (`major.minor`) plus the workflow run number, and is only written into the built app, so you never edit it for a release. To start a new line such as 0.2.x or 1.0.x, change `version` in `package.json`.

One repository setting to check once: **Settings > Actions > General > Workflow permissions** must allow workflows to create releases ("Read and write permissions"). The workflow also asks for `contents: write` itself.

### Updating the installed app
In the desktop app: **Settings… > About and updates > Check for updates** (or **Help > Check for Updates…**). If a newer release exists you see its notes and a **Download and open installer** button. The installer is saved in your Downloads folder, its SHA-256 is compared with the release's `SHA256SUMS.txt`, and then it is opened. Finish like a first install (the builds are not signed yet): macOS: quit PenNotes, drag the new one onto Applications and choose Replace; Windows: close PenNotes and run the installer; Linux: start the new AppImage. Your notes are never touched.
- PenNotes checks about once a day when it starts (switch this off in the same Settings section). It only asks GitHub for the latest release; no other data is sent.
- The repository must be public for this to work. Builds you make yourself with `npm run dist` have version 0.1.0, so they always offer the newest release.
- Only the first release that contains this feature needs a manual download; from then on updates can be fetched from inside the app.

### Building on your own computer
Run one of these on the matching system (see the table under Run from source):
```
npm run dist:mac
```
```
npm run dist:win
```
```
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
2. **More settings:** default pen colour and width, double-tap and scribble gestures, a drawn pressure-curve editor, remappable non-letter shortcuts.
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

## Credits
- The built-in page templates are free template packs by Flexcil (lined, grid, legal pad, October / September / Chuseok / Mid-Autumn themes, planners) and other free template creators (notebook papers, composition book, brain-dump journal, anatomy diagrams, cherry blossom, graph papers). The artwork, including the small Flexcil footers, belongs to its authors. If you publish the app, check that each pack's terms allow redistribution, and remove or replace any you are not sure about (delete its entry from `src/templates/pack.ts` and its module in `src/templates/art/`).
- Sketch shapes: [Rough.js](https://roughjs.com) (MIT licence, by Preet Shihn).
- Fonts: Annie Use Your Telescope and Sue Ellen Francisco by Kimberly Geswein (SIL Open Font License 1.1) and Just Another Hand (Apache License 2.0); the licence texts are in `src/fonts/licenses/`.
- Pen styles: each stroke stores its style id and its real width (size x style scale), so old strokes and the Fine pen draw exactly as before. Old brush stamps from earlier versions are dropped when the note is next saved.
- Ink smoothing: [perfect-freehand](https://github.com/steveruizok/perfect-freehand). PDF reading: PDF.js. PDF writing: pdf-lib. Zip: fflate.
- The toolbar icons and the app icon were drawn for this project.

<p align="center">
  <img src="https://raw.githubusercontent.com/allenasat044-prog/assets/main/gifs/gold.gif" width="100%" height="250" alt="Banner">
</p>