import type { VaultAdapter } from "./vault/adapter";
import { setCustomVault } from "./templates/custom";
import { setFontVault } from "./fonts/custom";

/** The library = templates + fonts. Call with the opened notes folder (null when it closes); the things you added live in its .pennotes folder. */
export function setLibraryVault(fs: VaultAdapter | null) { setCustomVault(fs); setFontVault(fs); }
