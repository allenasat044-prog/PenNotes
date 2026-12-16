import type { VaultAdapter } from "./vault/adapter";
import { setCustomVault } from "./templates/custom";
import { setBrushVault } from "./brushes/custom";
import { setFontVault } from "./fonts/custom";

/** The library = templates + brushes + fonts. Call with the opened notes folder (null when it closes); the things you added live in its .pennotes folder. */
export function setLibraryVault(fs: VaultAdapter | null) { setCustomVault(fs); setBrushVault(fs); setFontVault(fs); }
