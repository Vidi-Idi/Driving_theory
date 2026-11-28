"""Download the official question images into app/qimg/ and identify which
traffic sign (from the signs book) appears in each sign question.

A question is linked to a sign only when two independent signals agree:
  1. the correct answer's text resembles the sign's official meaning, and
  2. the question image visually resembles the sign's picture in the book.

Writes the results back into app/data/questions.json:
  img   -> local path (qimg/...)   (original URL kept in imgSrc)
  qsign -> sign id shown in the question (only when confident)
Run after build_questions.py:  python3 scripts/link_question_images.py
"""
import collections, json, os, subprocess, sys
import concurrent.futures as cf
import numpy as np
from PIL import Image, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_questions as bq  # noqa: E402

APP = os.path.join(ROOT, "app")
QPATH = os.path.join(APP, "data", "questions.json")

def download(url):
    out = os.path.join(APP, "qimg", url.rsplit("/", 1)[1])
    if not (os.path.exists(out) and os.path.getsize(out) > 500):
        subprocess.run(["curl", "-s", "-f", "--retry", "3", "-o", out, url], check=False)
    return os.path.exists(out)

def feat(path, n=40):
    im = Image.open(path).convert("RGB")
    mask = ImageChops.difference(im, Image.new("RGB", im.size, (255, 255, 255))).convert("L").point(lambda v: 255 if v > 40 else 0)
    if mask.getbbox():
        im = im.crop(mask.getbbox())
    w, h = im.size
    s = max(w, h)
    sq = Image.new("RGB", (s, s), (255, 255, 255))
    sq.paste(im, ((s - w) // 2, (s - h) // 2))
    return np.asarray(sq.resize((n, n), Image.BILINEAR), dtype=np.float32) / 255, w / h

def text_candidates(text, idx):
    at = set(bq.toks(text))
    best = collections.defaultdict(float)
    for sid, mset, _ in idx:
        i = len(at & mset)
        if i:
            best[sid] = max(best[sid], (i / len(at) + 2 * i / (len(at) + len(mset))) / 2)
    return {k for k, v in best.items() if v >= 0.45}

def main():
    qs = json.load(open(QPATH, encoding="utf-8"))
    signs = json.load(open(os.path.join(APP, "data", "signs.json"), encoding="utf-8"))
    os.makedirs(os.path.join(APP, "qimg"), exist_ok=True)
    urls = sorted({q.get("imgSrc", q.get("img")) for q in qs if str(q.get("imgSrc", q.get("img", ""))).startswith("http")})
    with cf.ThreadPoolExecutor(8) as ex:
        ok = dict(zip(urls, ex.map(download, urls)))
    print(f"images: {sum(ok.values())}/{len(urls)} downloaded")

    sf = {s["id"]: feat(os.path.join(APP, s["img"])) for s in signs}
    idx = bq.build_sign_index(signs)
    linked = 0
    for q in qs:
        src = q.get("imgSrc", q.get("img"))
        if not src or not ok.get(src):
            continue
        q["imgSrc"] = src
        q["img"] = "qimg/" + src.rsplit("/", 1)[1]
        q.pop("qsign", None)
        if q["topic"] != "תמרורים" or q.get("signAnswers"):
            continue
        a, ar = feat(os.path.join(APP, q["img"]))
        near = sorted((np.abs(a - b).mean() + 0.15 * abs(np.log(ar / br)), sid) for sid, (b, br) in sf.items())[:3]
        cands = text_candidates(q["a"][q["c"]], idx)
        agree = [sid for d, sid in near if sid in cands and d < 0.12]
        if agree:
            q["qsign"] = agree[0]
            linked += 1
    with open(QPATH, "w", encoding="utf-8") as f:
        json.dump(qs, f, ensure_ascii=False, separators=(",", ":"))
    total = sum(1 for q in qs if q["topic"] == "תמרורים" and q.get("img") and not q.get("signAnswers"))
    print(f"sign questions with image: {total}, linked to a sign (text + image agree): {linked}")

if __name__ == "__main__":
    main()
