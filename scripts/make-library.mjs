// Usage: node scripts/make-library.mjs "<vault folder>" [count=400]
// Creates folders and notes with typed text (no ink) for testing search, tags and indexing.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
const [dir, n = "400"] = process.argv.slice(2);
if (!dir) { console.error('Usage: node scripts/make-library.mjs "<vault folder>" [count]'); process.exit(1); }
let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const words = "lecture notes chapter summary formula theorem proof example problem homework exam review definition diagram graph function integral derivative matrix vector energy force momentum wave cell protein reaction history treaty empire revolution market supply demand poem novel essay thesis argument evidence".split(" ");
const folders = ["Math", "Physics", "Biology", "History", "Chemistry", "Economics", "Literature", "Misc"];
const mk = (rel, texts) => {
  const file = path.join(dir, rel + ".note.json"); fs.mkdirSync(path.dirname(file), { recursive: true });
  const id = crypto.randomUUID(), now = Date.now();
  const items = texts.map((t, i) => ({ id: crypto.randomUUID(), k: "text", x: 40, y: 40 + i * 60, w: 400, text: t, size: 22, color: "#17202b" }));
  fs.writeFileSync(file, JSON.stringify({ version: 2, id, createdAt: now, updatedAt: now, seq: 0, pages: [{ id: crypto.randomUUID(), strokes: [], items }] }));
};
mk("Physics/Quantum mechanics", ["Wave function and the Schrödinger equation", "Uncertainty principle: dx dp >= h/4pi"]);
mk("History/Roman Empire", ["Caesar crossed the Rubicon in 49 BC", "Fall of the western empire 476"]);
mk("Math/Linear algebra", ["Eigenvalues and eigenvectors", "Zephyrine lemma is only mentioned here"]);
mk("Café planning", ["Menu pricing and opening hours"]);
for (let i = 0; i < Number(n); i++) {
  const f = folders[Math.floor(rnd() * folders.length)], pick = (k) => Array.from({ length: k }, () => words[Math.floor(rnd() * words.length)]).join(" ");
  mk(`${f}/${pick(2)} ${i}`, Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => pick(6 + Math.floor(rnd() * 10))));
}
console.log(`Created ${Number(n) + 4} notes in ${folders.length + 2} folders under ${dir}`);
