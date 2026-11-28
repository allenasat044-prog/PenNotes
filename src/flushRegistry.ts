// The open note registers its flush() here so the app can force a save (window close, switching vault).
let fn: (() => Promise<void>) | null = null;
export const registerFlush = (f: () => Promise<void>) => { fn = f; return () => { if (fn === f) fn = null; }; };
export const flushAll = () => (fn ? fn() : Promise.resolve());

// Menu/keyboard undo & redo are routed to the open note's canvas through this.
type Editor = { undo(): void; redo(): void };
let editor: Editor | null = null;
export const registerEditor = (e: Editor) => { editor = e; return () => { if (editor === e) editor = null; }; };
export const runEditor = (cmd: "undo" | "redo") => editor?.[cmd]();
