"""Minimal reader for Photoshop brush files (.abr, version 6 and newer: 'samp' tips + 'desc' names and spacing).
Used by make-brushes.py. The same format is read in the app by src/brushes/abr.ts (for brushes you add yourself)."""
import mmap, struct, io
from PIL import Image

def _u32(b, p): return struct.unpack_from(">I", b, p)[0]
def _i32(b, p): return struct.unpack_from(">i", b, p)[0]
def _u16(b, p): return struct.unpack_from(">H", b, p)[0]

def _packbits(b, p, n_out):
    out = bytearray()
    while len(out) < n_out:
        c = b[p]; p += 1
        if c > 127: c -= 256
        if c >= 0: out += b[p:p + c + 1]; p += c + 1
        elif c != -128: out += bytes([b[p]]) * (1 - c); p += 1
    return bytes(out[:n_out]), p

def read_samples(path):
    """-> {sample_id: PIL L image (255 = fully painted)}, in file order, plus the descriptor bytes."""
    f = open(path, "rb"); b = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
    ver, sub = struct.unpack_from(">HH", b, 0)
    if ver < 6: raise ValueError(f"ABR version {ver} is not supported")
    p = 4; samples = {}; desc = None
    while p + 12 <= len(b) and b[p:p + 4] == b"8BIM":
        tag, ln = b[p + 4:p + 8], _u32(b, p + 8); body = p + 12
        if tag == b"samp":
            q = body
            while q < body + ln:
                size = _u32(b, q); end = q + 4 + size + ((4 - size % 4) % 4); r = q + 4
                idlen = b[r]; sid = bytes(b[r + 1:r + 1 + idlen]).decode("latin1"); r += 1 + idlen
                r += 10 if sub == 1 else 264
                top, left, bottom, right = struct.unpack_from(">iiii", b, r); r += 16
                depth = _u16(b, r); r += 2; comp = b[r]; r += 1
                w, h = right - left, bottom - top
                if w > 0 and h > 0 and w * h < 60_000_000 and depth in (8, 16):
                    bpp = depth // 8
                    if comp == 0: raw = bytes(b[r:r + w * h * bpp])
                    else:
                        lens = struct.unpack_from(f">{h}H", b, r); r += 2 * h; rows = []
                        for L in lens: row, _ = _packbits(b, r, w * bpp); rows.append(row); r += L
                        raw = b"".join(rows)
                    if depth == 16: raw = raw[0::2]  # keep the high byte
                    if len(raw) == w * h: samples[sid] = Image.frombytes("L", (w, h), raw)
                q = end
        elif tag == b"desc": desc = bytes(b[body:body + ln])
        p = body + ln
    return samples, desc

# ---- Photoshop descriptor (names and spacing) ----
class _R:
    def __init__(s, d): s.d = d; s.p = 0
    def u32(s): v = _u32(s.d, s.p); s.p += 4; return v
    def raw(s, n): v = s.d[s.p:s.p + n]; s.p += n; return v
    def ustr(s): n = s.u32(); v = s.raw(n * 2).decode("utf-16-be", "ignore").rstrip("\x00"); return v
    def key(s): n = s.u32(); return s.raw(n or 4).decode("latin1")

def _value(r, t):
    if t in ("Objc", "GlbO"): return _descriptor(r)
    if t == "VlLs": return [(_value(r, (tt := r.raw(4).decode("latin1")))) for _ in range(r.u32())]
    if t == "doub": v = struct.unpack_from(">d", r.d, r.p)[0]; r.p += 8; return v
    if t == "long": return struct.unpack_from(">i", r.raw(4))[0]
    if t == "comp": return struct.unpack_from(">q", r.raw(8))[0]
    if t == "bool": return bool(r.raw(1)[0])
    if t == "TEXT": return r.ustr()
    if t == "UntF": r.raw(4); v = struct.unpack_from(">d", r.d, r.p)[0]; r.p += 8; return v
    if t == "enum": r.key(); return r.key()
    if t == "tdta": return r.raw(r.u32())
    if t in ("type", "GlbC"): r.ustr(); r.key(); return None
    raise ValueError("descriptor type " + t)

def _descriptor(r):
    r.ustr(); r.key(); n = r.u32(); out = {}
    for _ in range(n):
        k = r.key(); t = r.raw(4).decode("latin1"); out[k] = _value(r, t)
    return out

def read_presets(desc):
    """-> list of {name, sample_id, spacing (0..), diameter, angle, roundness} for each brush preset."""
    if not desc: return []
    try:
        r = _R(desc); r.u32()  # version
        d = _descriptor(r)
    except Exception: return []
    out = []
    for item in d.get("Brsh", []) or []:
        if not isinstance(item, dict): continue
        b = item.get("Brsh") if isinstance(item.get("Brsh"), dict) else {}
        out.append({"name": item.get("Nm  ") or "", "sample_id": b.get("sampledData"), "spacing": b.get("Spcn"), "diameter": b.get("Dmtr"), "angle": b.get("Angl"), "roundness": b.get("Rndn")})
    return out
