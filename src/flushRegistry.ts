// The open note registers its flush() here so the app can force a save (window close, switching vault).
let fn: (() => Promise<void>) | null = null;
export const registerFlush = (f: () => Promise<void>) => { fn = f; return () => { if (fn === f) fn = null; }; };
let pre: (() => void | Promise<void>) | null = null; // e.g. commit a text box that is still being typed, so it is included in the flush
export const registerPreFlush = (f: () => void | Promise<void>) => { pre = f; return () => { if (pre === f) pre = null; }; };
export const flushAll = async () => { await pre?.(); await (fn ? fn() : undefined); };

// Menu/keyboard undo & redo are routed to the open note's canvas through this.
type Editor = { undo(): void; redo(): void; cut(): void; copy(): void; selectAll(): void };
let editor: Editor | null = null;
export const registerEditor = (e: Editor) => { editor = e; return () => { if (editor === e) editor = null; }; };
export const runEditor = (cmd: "undo" | "redo" | "cut" | "copy" | "selectAll") => editor?.[cmd]();
