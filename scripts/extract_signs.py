"""Extract traffic signs (number, meaning, image) from 'trafic signs.pdf'.

Output:
  app/data/signs.json
  app/signs/<id>.png
Run: python3 scripts/extract_signs.py
"""
import json, os, re, subprocess, sys
import pdfplumber, pypdfium2

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF = os.path.join(ROOT, "trafic signs.pdf")
OUT_JSON = os.path.join(ROOT, "app", "data", "signs.json")
OUT_IMG = os.path.join(ROOT, "app", "signs")
HEB = re.compile(r"[֐-׿]")
SCALE = 2  # render scale for crops

def fix_word(w):
    """pdfplumber gives Hebrew words in visual (reversed) order."""
    if not HEB.search(w):
        return w
    r = w[::-1]
    return r.translate(str.maketrans("()[]", ")(]["))

def line_text(words):
    """Group words into lines (by top) and order right-to-left."""
    lines = []
    for w in sorted(words, key=lambda w: w["top"]):
        if lines and abs(lines[-1][0]["top"] - w["top"]) < 3:
            lines[-1].append(w)
        else:
            lines.append([w])
    out = []
    for ln in lines:
        ln.sort(key=lambda w: -w["x1"])
        out.append(" ".join(fix_word(w["text"]) for w in ln))
    txt = " ".join(out)
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt

BIDI = re.compile(r"[\u200e\u200f\u202a-\u202e]")

def crop_text(pno, x0, y0, x1, y1):
    """Logical-order text of a page region via pdftotext (handles RTL correctly)."""
    r = 4  # 72dpi * 4 -> quarter-point precision
    cmd = ["pdftotext", "-q", "-layout", "-f", str(pno), "-l", str(pno), "-r", str(72 * r),
           "-x", str(int(x0 * r)), "-y", str(int(y0 * r)),
           "-W", str(int((x1 - x0) * r)), "-H", str(int((y1 - y0) * r)), PDF, "-"]
    out = subprocess.run(cmd, capture_output=True, text=True).stdout
    out = BIDI.sub("", out)
    lines = [re.sub(r"\s+", " ", l).strip() for l in out.splitlines()]
    return " ".join(l for l in lines if l)

def col_bounds(page):
    xs = []
    for r in page.rects + page.lines:
        if r["bottom"] - r["top"] < 3 and r["x1"] - r["x0"] > 20:
            xs += [r["x0"], r["x1"]]
    xs.sort()
    out = []
    for x in xs:
        if not out or x - out[-1] > 4:
            out.append(x)
    return out

def hrules(page, xmid):
    ys = []
    for r in page.rects + page.lines:
        if r["bottom"] - r["top"] < 3 and r["x0"] - 1 <= xmid <= r["x1"] + 1:
            ys.append((r["top"] + r["bottom"]) / 2)
    ys.sort()
    merged = []
    for y in ys:
        if not merged or y - merged[-1] > 3:
            merged.append(y)
    return merged

def cell_of(y, rules):
    for a, b in zip(rules, rules[1:]):
        if a <= y <= b:
            return (a, b)
    return None

def main():
    os.makedirs(OUT_IMG, exist_ok=True)
    pdf = pdfplumber.open(PDF)
    doc = pypdfium2.PdfDocument(PDF)
    signs = {}
    for pi, page in enumerate(pdf.pages):
        words = page.extract_words()
        if "עדכונים" in crop_text(pi + 1, 0, 0, page.width, 60):
            break  # updates log at the end of the book
        hdr = [w for w in words if w["text"] in (".2", "2.") and w["top"] < 80]  # column "2. מספרו"
        if not hdr:
            continue
        h = hdr[0]
        # column boundaries from header "1." "2." "3." markers
        hx = (h["x0"] + h["x1"]) / 2
        b = col_bounds(page)
        try:
            k = max(i for i, x in enumerate(b) if x < hx)
            num_l, num_r = b[k], b[k + 1]
            mean_l = b[k - 1]
            scope_l = b[k - 2] if k >= 2 else None
        except (ValueError, IndexError):
            print("skip page", pi + 1, file=sys.stderr); continue
        num_mid = (num_l + num_r) / 2
        mean_mid = (mean_l + num_l) / 2
        row_rules = hrules(page, num_mid)
        mean_rules = hrules(page, mean_mid)
        if len(row_rules) < 2:
            continue
        body_top = row_rules[0] + 1
        nums = []
        for w in words:
            if w["top"] < body_top or not (num_l - 4 <= (w["x0"] + w["x1"]) / 2 <= num_r + 4):
                continue
            t = w["text"]
            d = re.sub(r"\D", "", t)
            if not d or len(d) > 3 or ("ס" not in t and int(d) < 100):
                continue
            sid = ("ס-" if "ס" in t else "") + d + ("פ" if "פ" in t else "")
            nums.append((sid, w))
        if not nums:
            continue
        img = doc[pi].render(scale=SCALE).to_pil()
        for sid, w in nums:
            left = max([num_r] + [x["x1"] + 1 for _, x in nums if x["x1"] > num_r - 2])
            yc = (w["top"] + w["bottom"]) / 2
            row = cell_of(yc, row_rules)
            if not row:
                continue
            mcell = cell_of(yc, mean_rules) or row
            # meaning cell may span several sign rows (e.g. 102/103)
            mtop, mbot = min(mcell[0], row[0]), max(mcell[1], row[1])
            meaning = crop_text(pi + 1, mean_l + 1, mtop + 0.5, num_l - 0.5, mbot - 0.5)
            force = crop_text(pi + 1, scope_l + 1, mtop + 0.5, mean_l - 0.5, mbot - 0.5) if scope_l else ""
            meaning = re.sub(r" ([,;]) ?", r"\1 ", meaning).strip()
            force = re.sub(r" ([,;]) ?", r"\1 ", force).strip()
            meaning, force = (re.sub(r"(\d)([א-ת])", r"\1 \2", re.sub(r"(^| )\.(\d+)", r"\1\2.", t)) for t in (meaning, force))
            if not meaning or meaning.startswith("פירושו"):
                continue
            crop = img.crop((int(left * SCALE), int((row[0] + 1.5) * SCALE),
                             int((page.width - 40) * SCALE), int((row[1] - 1.5) * SCALE)))
            # trim white margins
            from PIL import ImageChops, Image
            bg = Image.new(crop.mode, crop.size, (255, 255, 255))
            bbox = ImageChops.difference(crop.convert("RGB"), bg.convert("RGB")).getbbox()
            if bbox:
                crop = crop.crop((max(bbox[0] - 4, 0), max(bbox[1] - 4, 0),
                                  min(bbox[2] + 4, crop.width), min(bbox[3] + 4, crop.height)))
            fname = re.sub(r"[^0-9a-z]", "", sid.replace("ס-", "s").replace("פ", "p")) + ".png"
            crop = crop.convert("RGB").quantize(colors=64)
            crop.save(os.path.join(OUT_IMG, fname), optimize=True)
            if sid in signs:
                continue
            signs[sid] = {"id": sid, "meaning": meaning, "scope": force,
                          "img": "signs/" + fname, "page": pi + 1}
    out = sorted(signs.values(), key=lambda s: (s["id"].startswith("ס"), int(re.sub(r"\D", "", s["id"])), s["id"]))
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(len(out), "signs")

if __name__ == "__main__":
    main()
