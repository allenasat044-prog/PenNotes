/** Reader for Photoshop brush files (.abr, version 6 and newer: sampled brush tips 'samp' + names in 'desc'). Pure: works on bytes. */
export interface AbrTip { id: string; name: string; w: number; h: number; mask: Uint8Array } // mask: one byte per pixel, 255 = fully painted
export interface AbrResult { version: number; tips: AbrTip[]; skipped: number }
const MAX_PIXELS = 40_000_000, MAX_TIPS = 1500;

function packbits(d: Uint8Array, p: number, n: number): { row: Uint8Array; p: number } {
  const out = new Uint8Array(n); let o = 0;
  while (o < n && p < d.length) {
    let c = d[p++]; if (c > 127) c -= 256;
    if (c >= 0) { const len = Math.min(c + 1, n - o); out.set(d.subarray(p, p + len), o); o += len; p += c + 1; }
    else if (c !== -128) { const len = Math.min(1 - c, n - o); out.fill(d[p++], o, o + len); o += len; }
  }
  return { row: out, p };
}

/** Names and sample ids from the 'desc' section (a Photoshop descriptor). Returns sample id -> name. */
function presetNames(d: Uint8Array): Map<string, string> {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength), names = new Map<string, string>();
  let p = 0;
  const u32 = () => { const x = v.getUint32(p); p += 4; return x; };
  const ascii = (n: number) => { let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(d[p + i]); p += n; return s; };
  const ustr = () => { const n = u32(); let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(v.getUint16(p + i * 2)); p += n * 2; return s.replace(/\0+$/, ""); };
  const key = () => { const n = u32(); return ascii(n || 4); };
  const value = (t: string): unknown => {
    switch (t) {
      case "Objc": case "GlbO": return desc();
      case "VlLs": { const n = u32(), list: unknown[] = []; for (let i = 0; i < n; i++) list.push(value(ascii(4))); return list; }
      case "doub": { const x = v.getFloat64(p); p += 8; return x; }
      case "long": { const x = v.getInt32(p); p += 4; return x; }
      case "comp": p += 8; return 0;
      case "bool": return d[p++] !== 0;
      case "TEXT": return ustr();
      case "UntF": p += 4; { const x = v.getFloat64(p); p += 8; return x; }
      case "enum": key(); key(); return null;
      case "tdta": { const n = u32(); p += n; return null; }
      case "type": case "GlbC": ustr(); key(); return null;
      default: throw new Error("descriptor type " + t);
    }
  };
  const desc = (): Record<string, unknown> => { ustr(); key(); const n = u32(), o: Record<string, unknown> = {}; for (let i = 0; i < n; i++) { const k = key(); o[k] = value(ascii(4)); } return o; };
  try {
    u32(); const root = desc();
    for (const item of (root["Brsh"] as unknown[]) ?? []) {
      const it = item as Record<string, unknown> | null, inner = it && (it["Brsh"] as Record<string, unknown> | undefined);
      const id = inner && inner["sampledData"], nm = it && it["Nm  "];
      if (typeof id === "string" && typeof nm === "string" && nm.trim() && !names.has(id)) names.set(id, nm.trim());
    }
  } catch { /* names are optional */ }
  return names;
}

/** Reads a brush file one tip at a time (big packs hold hundreds of huge pictures, so they must not all be in memory at once). */
export function openAbr(buf: ArrayBuffer): { version: number; tips: Generator<AbrTip>; skipped: () => number } {
  const d = new Uint8Array(buf), v = new DataView(buf);
  if (d.length < 8) throw new Error("That is not a Photoshop brush file.");
  const version = v.getUint16(0), sub = v.getUint16(2);
  if (version < 6) throw new Error(`This brush file uses the old Photoshop format (version ${version}). Open it in Photoshop and save it again, or add its pictures as PNG files.`);
  // first pass: where are the sections? (cheap) -- the names are in 'desc', which usually comes after the pictures
  const sections: { tag: string; body: number; len: number }[] = [];
  for (let p = 4; p + 12 <= d.length && d[p] === 0x38 && d[p + 1] === 0x42 && d[p + 2] === 0x49 && d[p + 3] === 0x4d; ) { // "8BIM"
    const tag = String.fromCharCode(d[p + 4], d[p + 5], d[p + 6], d[p + 7]), len = v.getUint32(p + 8);
    sections.push({ tag, body: p + 12, len }); p += 12 + len;
  }
  const dsc = sections.find((x) => x.tag === "desc"), names = dsc ? presetNames(d.subarray(dsc.body, Math.min(d.length, dsc.body + dsc.len))) : new Map<string, string>();
  let skipped = 0;
  function* tips(): Generator<AbrTip> {
    let n = 0;
    for (const sec of sections) {
      if (sec.tag !== "samp") continue;
      const limit = Math.min(sec.body + sec.len, d.length);
      let q = sec.body;
      while (q + 4 <= limit && n < MAX_TIPS) {
        const size = v.getUint32(q), end = q + 4 + size + ((4 - (size % 4)) % 4);
        let r = q + 4;
        try {
          const idLen = d[r]; let id = ""; for (let i = 0; i < idLen; i++) id += String.fromCharCode(d[r + 1 + i]); r += 1 + idLen;
          r += sub === 1 ? 10 : 264;
          const top = v.getInt32(r), left = v.getInt32(r + 4), bottom = v.getInt32(r + 8), right = v.getInt32(r + 12); r += 16;
          const depth = v.getUint16(r); r += 2; const comp = d[r++], w = right - left, h = bottom - top;
          if (w > 0 && h > 0 && w * h <= MAX_PIXELS && (depth === 8 || depth === 16)) {
            const bpp = depth / 8, raw = new Uint8Array(w * h * bpp);
            if (comp === 0) raw.set(d.subarray(r, r + raw.length));
            else { const lens: number[] = []; for (let y = 0; y < h; y++) lens.push(v.getUint16(r + y * 2)); r += h * 2; for (let y = 0; y < h; y++) { const { row } = packbits(d, r, w * bpp); raw.set(row, y * w * bpp); r += lens[y]; } }
            let mask = raw; if (bpp === 2) { mask = new Uint8Array(w * h); for (let i = 0; i < mask.length; i++) mask[i] = raw[i * 2]; }
            n++; yield { id, name: names.get(id) ?? `Brush ${n}`, w, h, mask };
          } else skipped++;
        } catch { skipped++; }
        q = end;
      }
    }
  }
  return { version, tips: tips(), skipped: () => skipped };
}

/** The whole file at once (fine for small files and for tests). */
export function parseAbr(buf: ArrayBuffer): AbrResult {
  const o = openAbr(buf), tips = [...o.tips];
  return { version: o.version, tips, skipped: o.skipped() };
}
