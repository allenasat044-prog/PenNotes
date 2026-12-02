import type { Seg } from "../vault/search";

export const COLORS = [
  { value: "", label: "None" }, { value: "#d92d20", label: "Red" }, { value: "#f08c00", label: "Orange" },
  { value: "#1f9d55", label: "Green" }, { value: "#2554d6", label: "Blue" }, { value: "#8a3ffc", label: "Purple" },
];

export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(ms).toLocaleDateString();
}
export const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

export function Segs({ segs }: { segs: Seg[] }) {
  return <>{segs.map((s, i) => (s.hit ? <mark key={i}>{s.t}</mark> : <span key={i}>{s.t}</span>))}</>;
}
export function Star({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button className={`star${on ? " on" : ""}`} aria-pressed={on} aria-label={on ? "Remove from favorites" : "Add to favorites"} title={on ? "Favorite" : "Add to favorites"}
      onClick={(e) => { e.stopPropagation(); onClick(); }}>{on ? "★" : "☆"}</button>
  );
}
export function TagChips({ tags, onTag, max = 4 }: { tags: string[]; onTag?: (t: string) => void; max?: number }) {
  if (!tags.length) return null;
  return (
    <span className="chips">
      {tags.slice(0, max).map((t) => <button key={t} className="chip" onClick={(e) => { e.stopPropagation(); onTag?.(t); }}>#{t}</button>)}
      {tags.length > max && <span className="chip more">+{tags.length - max}</span>}
    </span>
  );
}
