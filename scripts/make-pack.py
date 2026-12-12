# Optional, not needed to run the app. Builds the extra built-in templates from a folder of PDFs:
#   python3 scripts/make-pack.py <folder with the PDFs>
# Writes src/templates/art/<id>.ts (page picture as a data URL), src/templates/thumbs-pack.ts (previews) and src/templates/pack.ts (catalog entries + loaders).
# Needs poppler (pdftoppm) and Pillow. Each entry is (id, name, group, pdf file, page number).
import base64, io, os, subprocess, sys, tempfile
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else "."
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "src", "templates")
PAGE_W, A4, LETTER = 794, 1123, 1028

PACK = [
    ("notebook-paper", "Notebook paper, holes", "Lined", "Notebook Paper.pdf", 1),
    ("college-letter", "College ruled (Letter)", "Lined", "Free-Printable-Notebook-Paper college ruled.pdf", 1),
    ("college-purple", "College ruled, purple lines", "Lined", "TRUE college ruled (Purple lines).pdf", 1),
    ("cherry-lined", "Cherry blossom, lined", "Lined", "Cherry Blossom 4.pdf", 1),
    ("graph-halftone", "Graph paper, half tone", "Grid", "Graph Paper - Half Tone.pdf", 1),
    ("light-blue-notes", "Light blue grid, floral", "Grid", "Light blue notes.pdf", 1),
    ("notes-grid-floral", "Notes grid, floral", "Grid", "Notes - Grid.pdf", 1),
    ("starry-graph", "Starry graph paper", "Grid", "Starry graph paper.pdf", 1),
    ("brain-dump", "Brain dump journal", "Journal and study", "Brain Dump Journal.pdf", 1),
    ("old-school-notes", "Old school notes (subject, lecture)", "Journal and study", "Old School Notes - Grid.pdf", 1),
    ("composition-page", "Composition book page", "Journal and study", "Composition Book Notebook.pdf", 2),
    ("composition-cover", "Composition book cover", "Journal and study", "Composition Book Notebook.pdf", 1),
    ("anatomy-heart", "Anatomy of the heart (diagram)", "Journal and study", "Anatomy of the heart.pdf", 1),
    ("anatomy-systems", "Basic anatomy review (diagram)", "Journal and study", "Basic anatomy review .pdf", 1),
    ("chuseok-1", "Chuseok 1, red", "Autumn themes", "Chuseok Theme_1.pdf", 1),
    ("chuseok-3", "Chuseok 3, blue", "Autumn themes", "Chuseok Theme_3.pdf", 1),
    ("chuseok-5", "Chuseok 5, red with rocket", "Autumn themes", "Chuseok Theme_5.pdf", 1),
    ("chuseok-6", "Chuseok 6, sand", "Autumn themes", "Chuseok Theme_6.pdf", 1),
    ("chuseok-9", "Chuseok 9, blue with rabbits", "Autumn themes", "Chuseok Theme_9.pdf", 1),
    ("midautumn-3", "Mid-Autumn 3, moon", "Autumn themes", "Mid-Autumn Theme_3.pdf", 1),
    ("september-note", "September note", "Autumn themes", "Flexcil September theme Note 1.pdf", 1),
]
for n, f in (("oct-planner-1", "Flexcil October Planner 1.pdf"), ("oct-planner-2", "Flexcil October Planner 2.pdf"), ("oct-planner-3", "Flexcil October Planner 3.pdf"), ("sep-planner-1", "Flexcil September Planner 1.pdf")):
    label = ("October" if n.startswith("oct") else "September") + " planner " + n[-1]
    for page, kind in ((1, "Monthly"), (2, "Weekly"), (3, "Daily")):
        PACK.append((f"{n}-{kind.lower()}", f"{label}, {kind.lower()}", "Planners (landscape)", f, page))

def snap(h):  # pages that are almost A4 or Letter become exactly that size (a page size must be the same for every template of that paper)
    if abs(h - A4) <= 8: return A4
    if abs(h - LETTER) <= 16: return LETTER
    return h

def analyze(im):
    small = im.convert("RGB").resize((160, max(1, round(160 * im.height / im.width))))
    raw = small.tobytes(); px = [(raw[i], raw[i + 1], raw[i + 2]) for i in range(0, len(raw), 3)]; buckets = {}; lum = 0
    for r, g, b in px:
        lum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
        k = (r >> 4, g >> 4, b >> 4); e = buckets.setdefault(k, [0, 0, 0, 0]); e[0] += 1; e[1] += r; e[2] += g; e[3] += b
    best = max(buckets.values(), key=lambda e: e[0])
    return "#%02x%02x%02x" % (round(best[1] / best[0]), round(best[2] / best[0]), round(best[3] / best[0])), lum / len(px) < 0.42, len(buckets)

entries, thumbs, loaders = [], [], []
with tempfile.TemporaryDirectory() as tmp:
    for tid, name, group, pdf, page in PACK:
        raw = os.path.join(tmp, tid)
        subprocess.run(["pdftoppm", "-f", str(page), "-l", str(page), "-scale-to-x", "2382", "-scale-to-y", "-1", "-png", "-singlefile", os.path.join(SRC, pdf), raw], check=True)
        im = Image.open(raw + ".png").convert("RGB")
        h = snap(round(PAGE_W * im.height / im.width))
        want = round(2382 * h / PAGE_W)
        if abs(want - im.height) > 1: im = im.resize((2382, want), Image.LANCZOS)
        paper, dark, ncol = analyze(im)
        # smooth artwork -> small palette PNG; textured / photographic pages would be several MB as PNG -> JPEG instead
        buf = io.BytesIO(); im.quantize(colors=128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(buf, "PNG", optimize=True)
        mime, data = "png", buf.getvalue()
        if len(data) > 900 * 1024:
            jb = io.BytesIO(); im.save(jb, "JPEG", quality=80, optimize=True, progressive=True)
            if len(jb.getvalue()) < 0.6 * len(data): mime, data = "jpeg", jb.getvalue()
            else:
                pb = io.BytesIO(); im.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(pb, "PNG", optimize=True); data = pb.getvalue()
        open(os.path.join(OUT, "art", tid + ".ts"), "w").write(f"// Generated by scripts/make-pack.py (page picture, {mime.upper()} as a data URL)\nexport default \"data:image/{mime};base64," + base64.b64encode(data).decode() + "\";\n")
        tb = io.BytesIO(); im.resize((240, round(240 * im.height / im.width)), Image.LANCZOS).save(tb, "PNG", optimize=True)
        thumbs.append(f'  "{tid}": "data:image/png;base64,{base64.b64encode(tb.getvalue()).decode()}",')
        entries.append(f'  {{ id: "{tid}", name: "{name}", group: "{group}", dark: {"true" if dark else "false"}, paper: "{paper}", h: {h} }},')
        loaders.append(f'  "{tid}": () => import("./art/{tid}"),')
        print(f"{tid:28s} h={h:5d} {'dark' if dark else 'light':5s} {paper} {len(data)//1024:5d} KB {mime}")
open(os.path.join(OUT, "thumbs-pack.ts"), "w").write("// Generated by scripts/make-pack.py. Previews (240 px wide) of the extra templates.\nexport const THUMBS_PACK: Record<string, string> = {\n" + "\n".join(thumbs) + "\n};\n")
open(os.path.join(OUT, "pack.ts"), "w").write("// Generated by scripts/make-pack.py: the extra built-in templates.\nimport type { TemplateInfo } from \"./catalog\";\nexport const PACK: TemplateInfo[] = [\n" + "\n".join(entries) + "\n];\nexport const PACK_LOADERS: Record<string, () => Promise<{ default: string }>> = {\n" + "\n".join(loaders) + "\n};\n")
