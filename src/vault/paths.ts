export const NOTE_EXT = ".note.json";
export const JOURNAL_EXT = ".note.journal";
/** Sidecar journal for a note snapshot path. */
export const journalPath = (notePath: string) => notePath.slice(0, -NOTE_EXT.length) + JOURNAL_EXT;
