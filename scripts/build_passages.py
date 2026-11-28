"""Link traffic-law and safety questions to the passage that explains them in
the traffic-education booklets, and build the safety-principles study page.

Sources:
  goldenlearning.pdf  – traffic education booklet (21 chapters)
  traffic_safety.pdf  – chapter 4: the six principles of safe behaviour (+ videos)

Matching: TF-IDF cosine similarity between (question + correct answer) and
~4-line passages; a passage is attached only above SCORE_MIN (checked by hand:
most matches at this level explain the rule asked about).

Output: app/data/passages.json
Run after build_questions.py:  python3 scripts/build_passages.py
"""
import collections, json, math, os, re, sys
import pypdfium2 as P

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_questions as bq  # noqa: E402

OUT = os.path.join(ROOT, "app", "data", "passages.json")
SCORE_MIN = 0.36

SOURCES = {
    "golden": {"pdf": "goldenlearning.pdf", "file": "traffic-education.pdf",
               "title": "חוברת חינוך תעבורתי (משרד החינוך, מחוז צפון)",
               "header": "אריה משה", "pages": None, "offset": 2},
    "safety": {"pdf": "traffic_safety.pdf", "file": "safety-principles.pdf",
               "title": "עקרונות ההתנהגות הבטיחותית (נושא 4)",
               "header": None, "pages": range(6, 17), "offset": 2},
}

# chapters of goldenlearning.pdf (printed page numbers, from its table of contents)
GOLDEN_TOC = [(1, "נהיגת צעירים"), (4, "הדרך וחלקיה"), (9, "עקרונות הנהיגה הבטיחותית"), (15, "אחריות משתמשים בדרך"),
              (21, "תקשורת בדרך"), (28, "לחץ חברתי בנהיגה"), (30, "הנוסעים ברכב"), (34, "תפיסת סיכונים וזיהוי מוקדם של סכנות"),
              (38, "הצומת"), (47, "השפעת גורמים על ההתנהגות בדרך"), (51, "מהירות"), (55, "זמן תגובה ומהירות עצירה"),
              (58, "רכב דו גלגלי"), (63, "הסחת דעת בנהיגה"), (65, "נסיעה בסביבה עירונית"), (69, "נסיעה בסביבה שאינה עירונית"),
              (74, "נהיגה בשעות הלילה ותנאים מכבידים"), (77, "שליטה ברכב"), (82, "הפעלת הרכב בבטחה"),
              (86, "ההתנהלות בעת תאונת דרכים"), (90, "תהליך קבלת רישיון הנהיגה")]

PRINCIPLES = {
    "title": "עקרונות ההתנהגות הבטיחותית", "page": 6,
    "points": [
        "עקרון הבולטות (ראות ונראות): כל עוברי הדרך צריכים לראות היטב ולהיראות, כלומר לבלוט בדרך.",
        "התייחסות כוללת לסביבה: לסרוק את כל הסביבה ברציפות ובתשומת לב, ולהבחין בכל מה שעלול להשפיע על הבטיחות.",
        "שוני ורב-גוניות: להכיר את המגבלות של עוברי דרך אחרים (ילדים, קשישים, רוכבים) ולזכור שהם רואים את המצב אחרת.",
        "אי-ודאות וספקנות: לא לסמוך על כך שאחרים יפעלו נכון, וגם לא על האמצעים הטכניים של הרכב.",
        "מעטפת הבטיחות (הפער): לשמור על מרווח ביטחון של מרחק, זמן ומהירות מכל מי שנמצא בדרך.",
        "בקיאות וכשירות: להכיר את החוקים, להיות מורשים לנהוג וכשירים גופנית, ולנהוג רק ברכב תקין.",
    ],
    "videos": [
        {"id": "D-dQty4088o", "title": "תסתכל לי בעיניים: ראות ונראות"},
        {"id": "CVK14mP89j8", "title": "חומות הזכוכית: אי-ודאות וספקנות"},
        {"id": "OsvmGZ177aE", "title": "חובות הנהג כלפי הולכי רגל"},
        {"id": "w7fcHA7TeL4", "title": "רכב לא תקין"},
        {"id": "V1LiMxzYleI", "title": "החרמת רכב לנהג"},
    ],
}

PUA = re.compile(r"[-�‎‏‪-‮]")

def clean(t):
    t = PUA.sub("", t)
    t = t.translate(str.maketrans("()", ")("))  # pdfium returns mirrored brackets in RTL text
    t = re.sub(r"\s*[•▪✓]\s*", " • ", t)
    return re.sub(r"\s+", " ", t).strip(" •")

def chapter(printed):
    name = None
    for start, n in GOLDEN_TOC:
        if printed >= start:
            name = n
    return name

def passages(key):
    src = SOURCES[key]
    d = P.PdfDocument(os.path.join(ROOT, src["pdf"]))
    out = []
    for i in range(len(d)):
        if src["pages"] and (i + 1) not in src["pages"]:
            continue
        lines = [l.strip() for l in d[i].get_textpage().get_text_range().replace("\r", "").split("\n")]
        lines = [l for l in lines if l and not (src["header"] and src["header"] in l) and not re.fullmatch(r"\d+", l)]
        cur = []
        for l in lines:
            cur.append(l)
            if (len(l) < 45 and len(cur) >= 3) or len(cur) >= 6:
                out.append({"s": key, "p": i + 1, "t": clean(" ".join(cur))})
                cur = []
        if cur:
            out.append({"s": key, "p": i + 1, "t": clean(" ".join(cur))})
    return [p for p in out if len(p["t"]) > 60]

def main():
    corpus = passages("golden") + passages("safety")
    docs = [collections.Counter(bq.toks(p["t"])) for p in corpus]
    n = len(docs)
    df = collections.Counter(w for d in docs for w in d)
    idf = {w: math.log(n / (1 + c)) + 1 for w, c in df.items()}

    def vec(c):
        v = {w: (1 + math.log(k)) * idf.get(w, math.log(n) + 1) for w, k in c.items()}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1
        return {w: x / norm for w, x in v.items()}

    dv = [vec(d) for d in docs]
    qs = json.load(open(os.path.join(ROOT, "app", "data", "questions.json"), encoding="utf-8"))
    used, qmap, stats = {}, {}, collections.Counter()
    for q in qs:
        if q["topic"] not in ("חוקי התנועה", "בטיחות"):
            continue
        qv = vec(collections.Counter(bq.toks(q["q"] + " " + q["a"][q["c"]])))
        score, idx = max((sum(x * dv[j].get(w, 0) for w, x in qv.items()), j) for j in range(n))
        if score < SCORE_MIN:
            continue
        if idx not in used:
            used[idx] = len(used)
        qmap[q["id"]] = used[idx]
        if "B" in q["lic"]:
            stats[q["topic"]] += 1
    plist = [None] * len(used)
    for idx, k in used.items():
        p = dict(corpus[idx])
        if p["s"] == "golden":
            p["ch"] = chapter(p["p"] - SOURCES["golden"]["offset"])
        plist[k] = p
    out = {
        "sources": {k: {"file": v["file"], "title": v["title"]} for k, v in SOURCES.items()},
        "chapters": [{"title": t, "page": s + SOURCES["golden"]["offset"]} for s, t in GOLDEN_TOC],
        "principles": PRINCIPLES,
        "passages": plist,
        "questions": qmap,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    tot = collections.Counter(q["topic"] for q in qs if "B" in q["lic"])
    print(f"{n} passages indexed; linked (B): traffic law {stats['חוקי התנועה']}/{tot['חוקי התנועה']}, "
          f"safety {stats['בטיחות']}/{tot['בטיחות']}; distinct passages used: {len(plist)}")

if __name__ == "__main__":
    main()
