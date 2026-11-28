"""Convert the official question bank (xlsx) to app/data/questions.json,
and link traffic-sign answers to signs from app/data/signs.json.

Run after extract_signs.py:  python3 scripts/build_questions.py
"""
import html, json, os, re, sys, collections
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
XLSX = os.path.join(ROOT, "theoryexamhe-data-yellow-05-12.xlsx")
SIGNS = os.path.join(ROOT, "app", "data", "signs.json")
OUT = os.path.join(ROOT, "app", "data", "questions.json")
TOPICS = ["חוקי התנועה", "תמרורים", "בטיחות", "הכרת הרכב"]
# license tags in the file; the "B" tag is written with a Cyrillic letter
LIC_MAP = {"В": "B", "B": "B", "A": "A", "1": "1", "C1": "C1", "C": "C", "D": "D"}

STOP = set("של את על או אם עם כל רק גם זה זו הוא היא יש אין אל מן בין לפני אחרי כאשר".split())

def norm(t):
    t = html.unescape(t)
    t = re.sub(r"[֑-ׇ]", "", t)          # niqqud
    t = re.sub(r"[^\w֐-׿ ]", " ", t)
    return re.sub(r"\s+", " ", t).strip()

PREFIXES = ("וכש", "ומה", "וה", "וב", "ול", "ומ", "וש", "שה", "מה", "לה", "בה", "כש", "ה", "ו", "ב", "ל", "מ", "ש", "כ")

def stem(w):
    """Very rough Hebrew normalisation: strip one prefix cluster, drop matres lectionis."""
    if len(w) > 3:
        for p in PREFIXES:
            if w.startswith(p) and len(w) - len(p) >= 3:
                w = w[len(p):]
                break
    w = w[0] + re.sub(r"[וי]", "", w[1:]) if len(w) > 2 else w
    return w.replace("ך", "כ").replace("ם", "מ").replace("ן", "נ").replace("ף", "פ").replace("ץ", "צ")

def toks(t):
    return [stem(w) for w in norm(t).split() if w not in STOP and len(w) > 1]

def parse_html(d):
    lis = re.findall(r"<li>(.*?)</li>", d, re.S)
    answers, correct = [], None
    for i, li in enumerate(lis):
        if "correctAnswer" in li:
            correct = i
        answers.append(re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", li))).strip())
    img = re.search(r'<img[^>]+src="([^"]+)"', d)
    lic = sorted({LIC_MAP.get(x, x) for x in re.findall(r"«(.*?)»", d)})
    return answers, correct, img.group(1) if img else None, lic

def build_sign_index(signs):
    """Each sign meaning may contain several sentences/sub-meanings; index each."""
    idx = []
    for s in signs:
        m = s["meaning"]
        parts = {m}
        parts |= {p for p in re.split(r"(?<=[.:;])\s+", m) if len(p) > 3}
        for p in parts:
            tk = toks(p)
            if tk:
                idx.append((s["id"], set(tk), norm(p)))
    return idx

SIGN_ID = re.compile(r"^(ס-?)?\d{3}פ?$|^ס-?\d{1,3}$")

def as_sign_id(text, sign_ids):
    """Answers like '139' or 'ס-131' are sign numbers (shown as sign images)."""
    t = text.strip().rstrip(".").replace(" ", "")
    if SIGN_ID.match(t):
        t = re.sub(r"^ס-?", "ס-", t)
        return t if t in sign_ids else None
    return None

def match_sign(text, idx, strict=False):
    """Return list of sign ids whose meaning matches the answer text, or [].

    Score = mean(containment of answer words in the meaning, dice).  Several
    signs with the same meaning (e.g. 102/103 'curve right or left') are all
    returned."""
    at = toks(text)
    if len(at) < 2:
        return []
    aset = set(at)
    best = collections.defaultdict(float)
    for sid, mset, _ in idx:
        inter = len(aset & mset)
        if not inter:
            continue
        cont = inter / len(aset)
        dice = 2 * inter / (len(aset) + len(mset))
        if cont < (1.0 if strict else 0.8) or (strict and dice < 0.75):
            continue
        best[sid] = max(best[sid], (cont + dice) / 2)
    if not best:
        return []
    top = max(best.values())
    if top < 0.8:
        return []
    tied = [sid for sid, sc in best.items() if sc >= top - 1e-9]
    others = [sc for sid, sc in best.items() if sc < top - 1e-9]
    if (others and top - max(others) < 0.05) or len(tied) > 3:
        return []
    main = [t for t in tied if not (t.startswith("ס") or t.startswith("9"))]
    return sorted(main or tied)

# Manually reviewed false matches: (question id, answer text) -> do not link
NO_LINK = {
    (501, "אסורה חניית כל רכב."),
    (542, "סע רק שמאלה. פניית פרסה אסורה."),
}

def main():
    signs = json.load(open(SIGNS, encoding="utf-8"))
    idx = build_sign_index(signs)
    sign_ids = {s["id"] for s in signs}
    ws = openpyxl.load_workbook(XLSX).active
    head = [c.value for c in ws[1]]
    col = {name: head.index(name) for name in ("title2", "description4", "category")}
    out, problems = [], []
    for row in ws.iter_rows(min_row=2, values_only=True):
        title = (row[col["title2"]] or "").strip()
        m = re.match(r"(\d+)\.\s*(.*)", title, re.S)
        qid, qtext = int(m.group(1)), m.group(2).strip()
        answers, correct, img, lic = parse_html(row[col["description4"]] or "")
        topic = row[col["category"]]
        if topic not in TOPICS or correct is None or len(answers) != 4:
            problems.append((qid, topic, correct, len(answers)))
            continue
        q = {"id": qid, "topic": topic, "q": qtext, "a": answers, "c": correct, "lic": lic}
        if img and img.startswith("http"):
            q["img"] = img
        elif re.search(r"מה פירוש התמרור|המצב שלפניך|בתמונה", qtext):
            # the source file has a broken/missing image for this question -> unanswerable
            q["broken"] = True
            problems.append((qid, "missing image", img))
        ids = [as_sign_id(a, sign_ids) for a in answers]
        if all(ids):
            q["signAnswers"] = True        # answers are sign numbers -> show images
            q["signs"] = [[i] for i in ids]
        elif topic == "תמרורים":
            # a wrong answer is linked only on a near-exact match (to avoid
            # pointing the student at the wrong sign)
            links = [[] if (qid, a) in NO_LINK else match_sign(a, idx, strict=(i != correct))
                     for i, a in enumerate(answers)]
            if any(links):
                q["signs"] = links  # sign ids per answer ([] if no confident match)
        out.append(q)
    out.sort(key=lambda q: q["id"])
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    by_topic = collections.Counter(q["topic"] for q in out)
    print(f"{len(out)} questions, problems: {len(problems)} {problems[:8]}")
    print("by topic:", dict(by_topic))
    print("B license by topic:", dict(collections.Counter(q["topic"] for q in out if "B" in q["lic"])))
    sq = [q for q in out if q["topic"] == "תמרורים"]
    print("sign questions:", len(sq), "| answers are sign images:", sum(1 for q in out if q.get("signAnswers")),
          "| text questions w/ correct answer linked:", sum(1 for q in sq if not q.get("signAnswers") and q.get("signs") and q["signs"][q["c"]]),
          "| wrong answers linked:", sum(1 for q in sq if not q.get("signAnswers") for i, s in enumerate(q.get("signs", [])) if s and i != q["c"]))

if __name__ == "__main__":
    main()
