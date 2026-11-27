// The open note registers its flush() here so the app can force a save (window close, switching vault).
let fn: (() => Promise<void>) | null = null;
export const registerFlush = (f: () => Promise<void>) => { fn = f; return () => { if (fn === f) fn = null; }; };
export const flushAll = () => (fn ? fn() : Promise.resolve());
