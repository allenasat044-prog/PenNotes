import { useEffect, useState } from "react";
import type { VaultAdapter } from "../vault/adapter";
import { thumbPath } from "../vault/thumbs";
import Icon from "./icons";

/** Preview picture of a note in the note list (made while you write); a page icon until the note has been opened. */
export default function NoteThumb({ fs, path, v }: { fs: VaultAdapter; path: string; v: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let dead = false, made = "";
    fs.readBytes(thumbPath(path)).then((b) => { if (dead) return; made = URL.createObjectURL(new Blob([b as BlobPart], { type: "image/png" })); setUrl(made); }).catch(() => { if (!dead) setUrl(null); });
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
  }, [fs, path, v]);
  return url ? <img className="nthumb" src={url} alt="" draggable={false} /> : <span className="nthumb blank" aria-hidden><Icon name="notes" size={22} /></span>;
}
