// מבחן תיאוריה לדוגמה – לוגיקת האפליקציה (ללא תלות בספריות)
import { Auth } from "./auth.js";

const CFG = window.APP_CONFIG;
const TOPICS = ["חוקי התנועה", "תמרורים", "בטיחות", "הכרת הרכב"];
const TOPIC_ICON = { "חוקי התנועה": "⚖️", "תמרורים": "🛑", "בטיחות": "🦺", "הכרת הרכב": "🔧" };
const LETTERS = ["א", "ב", "ג", "ד"];
const SIGNS_BOOK = "signs-book.pdf";          // ספר התמרורים (מועתק בזמן הפריסה)
const VEHICLE_BOOK = "vehicle-knowledge.pdf";  // חוברת הכרת הרכב (מועתקת בזמן הפריסה)

const $app = document.getElementById("app");
const $user = document.getElementById("userbox");

let Q = [];            // שאלות לסוג הרישיון הנבחר
let QBY = new Map();   // id -> question
let SIGN = new Map();  // sign id -> sign
let VEH = { sections: [], questions: {} }; // חומר לימוד – הכרת הרכב
let PAS = { sources: {}, chapters: [], passages: [], questions: {}, principles: null }; // חוברות חינוך תעבורתי
let user = null;
let timerHandle = null;

// ---------------------------------------------------------------- utils
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const h = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content; };
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
const keyExam = () => `dt.exam.${user.id}`;
const keyHist = () => `dt.history.${user.id}`;
const keyFixed = () => `dt.fixed.${user.id}`;

// ---------------------------------------------------------------- sync with the server
// ההתקדמות נשמרת בדפדפן וגם ב-Supabase, כדי שהמשתמש יראה אותה מכל מכשיר.
// בכל סנכרון ממזגים: מבחנים לפי זמן ההתחלה, טעויות שתוקנו – איחוד, מבחן פעיל – אם עוד לא הסתיים.
const localData = () => ({ history: store.get(keyHist(), []), fixed: store.get(keyFixed(), []), exam: store.get(keyExam(), null) });
function mergeData(a, b) {
  const byStart = new Map();
  [...(a.history || []), ...(b.history || [])].forEach((r) => byStart.set(r.startedAt, r));
  const history = [...byStart.values()].sort((x, y) => x.startedAt - y.startedAt);
  const fixed = [...new Set([...(a.fixed || []), ...(b.fixed || [])])];
  const done = new Set(history.map((r) => r.startedAt));
  const exams = [a.exam, b.exam].filter((e) => e && !done.has(e.startedAt)).sort((x, y) => y.startedAt - x.startedAt);
  let exam = exams[0] || null;
  const twin = exams.find((e) => e !== exam && e.startedAt === exam?.startedAt);
  if (twin) exam = { ...exam, answers: { ...twin.answers, ...exam.answers } }; // אותו מבחן בשני מכשירים
  return { history, fixed, exam };
}
function applyLocal(d) {
  store.set(keyHist(), d.history); store.set(keyFixed(), d.fixed);
  if (d.exam) store.set(keyExam(), d.exam); else store.del(keyExam());
}
async function syncPull() {
  const remote = await Auth.loadData(user.id).catch(() => null);
  if (remote) applyLocal(mergeData(localData(), remote));
}
let pushTimer = null, pushChain = Promise.resolve();
function syncPush(delay = 1200) {
  if (Auth.mode === "local" || !user) return;
  const uid = user.id;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushChain = pushChain.then(async () => {
      if (!user || user.id !== uid) return;
      const remote = await Auth.loadData(uid).catch(() => null);
      const merged = remote ? mergeData(localData(), remote) : localData();
      applyLocal(merged);
      await Auth.saveData(uid, merged);
    }).catch((e) => console.warn("sync:", e));
  }, delay);
}
document.addEventListener("visibilitychange", () => { if (document.hidden && pushTimer) syncPush(0); });
const fmtTime = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
const fmtDate = (t) => new Date(t).toLocaleString("he-IL", { day: "numeric", month: "numeric", year: "2-digit", hour: "2-digit", minute: "2-digit" });

function stopTimer() { if (timerHandle) clearInterval(timerHandle); timerHandle = null; window.onbeforeunload = null; }

// ---------------------------------------------------------------- images
function qImage(q) {
  if (!q.img) return "";
  // התמונות שמורות באתר (qimg/); אם תמונה חסרה – נטען אותה מאתר משרד התחבורה
  return `<img class="qimg" src="${esc(q.img)}" alt="תמונה לשאלה" referrerpolicy="no-referrer"
    data-fallback="${esc(q.imgSrc || "")}" onerror="window.__imgFail(this)">`;
}
window.__imgFail = (img) => {
  const fb = img.dataset.fallback;
  if (fb && img.src.indexOf(fb) === -1) { img.src = fb; return; }
  img.replaceWith(h(`<div class="img-missing">לא ניתן היה לטעון את התמונה של שאלה זו</div>`));
};
const signImg = (s, cls = "") => `<img class="${cls}" src="${esc(s.img)}" alt="תמרור ${esc(s.id)}">`;

// סרטון: תמונה ממוזערת, והנגן של YouTube נטען רק בלחיצה
const video = (v) => `<button class="video" data-yt="${esc(v.id)}" aria-label="ניגון: ${esc(v.title)}">
  <img src="https://i.ytimg.com/vi/${esc(v.id)}/hqdefault.jpg" alt="" loading="lazy"><span class="play" aria-hidden="true">▶</span>
  <span class="vt">${esc(v.title)}</span></button>`;
function bindVideos(root) {
  root.querySelectorAll("[data-yt]").forEach((b) => b.onclick = () => {
    const f = document.createElement("iframe");
    f.className = "video-frame"; f.allow = "autoplay; encrypted-media; picture-in-picture"; f.allowFullscreen = true;
    f.src = `https://www.youtube-nocookie.com/embed/${b.dataset.yt}?autoplay=1&rel=0`;
    f.title = b.getAttribute("aria-label");
    b.replaceWith(f);
  });
}

// ---------------------------------------------------------------- terms / disclaimer
const TERMS = [
  "האפליקציה היא כלי עזר לתרגול בלבד. היא פותחה באופן פרטי ואינה קשורה למשרד התחבורה, לרשות הרישוי, למשרד החינוך או לכל גוף רשמי אחר.",
  "אין כל אחריות להצלחה במבחן התיאוריה או בכל מבחן אחר. הצלחה במבחנים לדוגמה אינה מבטיחה הצלחה במבחן האמיתי.",
  "אין אחריות לנכונות, לשלמות או לעדכניות של השאלות, התשובות, ההסברים וחומרי הלימוד. חלק מהקישורים בין שאלות לחומר הלימוד נעשו באופן ממוחשב ועלולים להיות שגויים.",
  "החוקים והמאגר עשויים להשתנות. במקרה של סתירה, הקובע הוא החומר הרשמי והעדכני של משרד התחבורה.",
  "האפליקציה אינה מחליפה לימוד עם מורה נהיגה מוסמך. השימוש בה הוא על אחריות המשתמש בלבד.",
  "פרטיות: האפליקציה לא משתמשת בעוגיות פרסום או מעקב. היא שומרת מידע בדפדפן רק כדי לזכור את החיבור ואת ההתקדמות בתרגול, ובשרת נשמרים שם המשתמש, הסיסמה (מוצפנת) וההתקדמות. סרטוני ההדרכה מופעלים מ-YouTube רק כשלוחצים עליהם, ובכפוף למדיניות הפרטיות של Google.",
];
function showTerms() {
  modal(`<h2>תנאי שימוש והסרת אחריות</h2>
    <ul class="points small">${TERMS.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`, [["הבנתי", "btn-primary", null]]);
}
document.getElementById("terms-link")?.addEventListener("click", showTerms);

// ---------------------------------------------------------------- boot
async function boot() {
  try {
    const [qs, signs, veh, pas] = await Promise.all([
      fetch("data/questions.json").then((r) => r.json()),
      fetch("data/signs.json").then((r) => r.json()),
      fetch("data/vehicle.json").then((r) => r.json()).catch(() => null),
      fetch("data/passages.json").then((r) => r.json()).catch(() => null),
    ]);
    if (pas) PAS = pas;
    signs.forEach((s) => SIGN.set(s.id, s));
    if (veh) VEH = veh;
    // שאלות שהתמונה שלהן חסרה במאגר המקורי (broken) לא נכנסות למבחנים
    Q = qs.filter((q) => q.lic.includes(CFG.LICENSE) && !q.broken);
    Q.forEach((q) => QBY.set(q.id, q));
  } catch (e) {
    $app.innerHTML = `<div class="card notice bad">שגיאה בטעינת מאגר השאלות. ודאו שהאתר רץ דרך שרת (ולא כקובץ מקומי).</div>`;
    return;
  }
  await Auth.init(CFG);
  route();
}

async function route() {
  stopTimer();
  const s = await Auth.current();
  if (!s) { user = null; renderUserbox(); return renderLogin(); }
  if (s.pending) { user = null; renderUserbox(); return renderPending(s); }
  user = s;
  renderUserbox();
  $app.innerHTML = `<div class="loading">טוען את ההתקדמות שלך…</div>`;
  await syncPull();
  const exam = store.get(keyExam());
  if (exam) return renderExam(exam); // בחינה פעילה – השעון ממשיך לרוץ גם אחרי רענון
  renderHome();
}

function renderUserbox() {
  if (!user) { $user.innerHTML = ""; return; }
  $user.innerHTML = `<span>שלום, <b>${esc(user.username)}</b></span>${Auth.mode === "local" ? '<span class="chip hide-sm">מצב מקומי</span>' : ""}
    <button class="btn btn-ghost small" id="logout">יציאה</button>`;
  $user.querySelector("#logout").onclick = async () => {
    if (store.get(keyExam())) { alert("לא ניתן לצאת באמצע בחינה. השעון ממשיך לרוץ."); return; }
    await Auth.signOut(); route();
  };
}

// ---------------------------------------------------------------- auth screens
function renderLogin(mode = "login", msg = "") {
  const local = Auth.mode === "local";
  const isReg = mode === "register";
  $app.innerHTML = `
  <div class="auth-wrap"><form class="card auth-card stack" id="authform" autocomplete="on">
    <div><h2>${local ? "ברוכים הבאים" : isReg ? "הרשמה" : "כניסה"}</h2>
    <p class="muted small" style="margin:6px 0 0">${local
      ? "מצב מקומי: אין חיבור לשרת משתמשים, ההתקדמות נשמרת בדפדפן הזה בלבד."
      : isReg ? "אחרי ההרשמה המנהל צריך לאשר את החשבון לפני שאפשר להיכנס." : "הכניסה מותרת למשתמשים שאושרו בלבד."}</p></div>
    ${msg ? `<div class="notice ${msg.startsWith("✓") ? "ok" : "bad"}">${esc(msg)}</div>` : ""}
    <div class="field"><label for="u">שם משתמש</label>
      <input id="u" name="username" required minlength="3" maxlength="24" pattern="[A-Za-z0-9_.\\-]+" dir="ltr" autocomplete="username"
        title="אותיות באנגלית, ספרות, נקודה, מקף או קו תחתון"></div>
    ${local ? "" : `<div class="field"><label for="p">סיסמה</label>
      <input id="p" name="password" type="password" required minlength="6" dir="ltr" autocomplete="${isReg ? "new-password" : "current-password"}"></div>`}
    ${isReg ? `<div class="field"><label for="p2">אימות סיסמה</label>
      <input id="p2" type="password" required minlength="6" dir="ltr" autocomplete="new-password"></div>` : ""}
    ${isReg ? `<p class="small muted" style="margin:0">בהרשמה אתם מאשרים שקראתם את <button type="button" class="link" id="terms-inline">תנאי השימוש והסרת האחריות</button>: האפליקציה היא כלי תרגול בלבד, בלי אחריות להצלחה במבחן או לנכונות התוכן.</p>` : ""}
    <button class="btn btn-primary btn-lg" type="submit">${local ? "התחלה" : isReg ? "הרשמה" : "כניסה"}</button>
    ${local ? "" : `<p class="small muted" style="text-align:center;margin:0">${isReg
      ? 'כבר רשומים? <button type="button" class="link" id="swap">לכניסה</button>'
      : 'אין לכם חשבון? <button type="button" class="link" id="swap">להרשמה</button>'}</p>`}
  </form></div>`;
  const f = $app.querySelector("#authform");
  const swap = $app.querySelector("#swap");
  if (swap) swap.onclick = () => renderLogin(isReg ? "login" : "register");
  $app.querySelector("#terms-inline")?.addEventListener("click", showTerms);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const u = f.querySelector("#u").value.trim().toLowerCase();
    const p = f.querySelector("#p")?.value || "";
    if (isReg && p !== f.querySelector("#p2").value) return renderLogin(mode, "הסיסמאות אינן תואמות");
    const btn = f.querySelector("button[type=submit]"); btn.disabled = true;
    try {
      if (isReg) {
        await Auth.signUp(u, p);
        return renderLogin("login", "✓ נרשמת בהצלחה! אפשר להיכנס אחרי שהמנהל יאשר את החשבון.");
      }
      await Auth.signIn(u, p);
      route();
    } catch (err) {
      renderLogin(mode, err.message || "שגיאה");
    }
  };
}

function renderPending(s) {
  $app.innerHTML = `<div class="auth-wrap"><div class="card auth-card stack" style="text-align:center">
    <div style="font-size:2.4rem">⏳</div>
    <h2>החשבון ממתין לאישור</h2>
    <p class="muted">שלום ${esc(s.username)}, החשבון נוצר בהצלחה. אחרי שהמנהל יאשר אותו אפשר יהיה להתחיל לתרגל.
      הדף בודק לבד כל כמה שניות, אין צורך לרענן.</p>
    ${s.setupError ? `<div class="notice bad small">${esc(s.setupError)}</div>` : ""}
    <div class="row" style="justify-content:center">
      <button class="btn btn-primary" id="retry">בדיקה חוזרת</button>
      <button class="btn" id="out">יציאה</button></div></div></div>`;
  $app.querySelector("#retry").onclick = route;
  $app.querySelector("#out").onclick = async () => { await Auth.signOut(); route(); };
  // בדיקה אוטומטית כל 20 שניות: ברגע שהמנהל מאשר, המשתמש נכנס לאפליקציה בלי לעשות כלום
  timerHandle = setInterval(async () => {
    const st = await Auth.current().catch(() => null);
    if (!st || !st.pending) route();
  }, 20000);
}

// ---------------------------------------------------------------- home
function topicStats() {
  const hist = store.get(keyHist(), []);
  const st = Object.fromEntries(TOPICS.map((t) => [t, { seen: 0, wrong: 0 }]));
  for (const r of hist) for (const it of r.items) {
    const q = QBY.get(it.id); if (!q) continue;
    st[q.topic].seen++; if (it.chosen !== q.c) st[q.topic].wrong++;
  }
  return st;
}

function renderHome() {
  const hist = store.get(keyHist(), []);
  const st = topicStats();
  const mistakes = mistakeIds();
  const passes = hist.filter((r) => r.passed).length;
  $app.innerHTML = `
  <div class="stack">
    <section class="hero">
      <h1>מוכנים למבחן התיאוריה?</h1>
      <p>מבחן לדוגמה בדיוק כמו האמיתי: שאלות אקראיות מתוך המאגר הרשמי, עם שעון שלא עוצר.</p>
      <div class="hero-facts">
        <div class="fact"><b>${CFG.EXAM_QUESTIONS}</b><span>שאלות</span></div>
        <div class="fact"><b>${CFG.EXAM_MINUTES}</b><span>דקות</span></div>
        <div class="fact"><b>${CFG.PASS_MIN_CORRECT}+</b><span>תשובות נכונות למעבר</span></div>
      </div>
      <button class="btn btn-primary btn-lg" id="start">התחלת מבחן לדוגמה ←</button>
    </section>

    <section class="stack">
      <div class="row" style="justify-content:space-between"><h2>תרגול לפי נושא</h2>
        <span class="muted small">ללא שעון, עם משוב מיידי</span></div>
      <div class="grid">
        ${TOPICS.map((t) => {
          const n = Q.filter((q) => q.topic === t).length, s = st[t];
          const acc = s.seen ? Math.round(100 * (s.seen - s.wrong) / s.seen) : null;
          return `<button class="card topic-card" data-topic="${esc(t)}">
            <div class="topic-ico">${TOPIC_ICON[t]}</div>
            <h3>${esc(t)}</h3>
            <div class="muted small">${n} שאלות במאגר${acc !== null ? ` · ${acc}% הצלחה במבחנים` : ""}</div>
            <div class="bar"><i style="width:${acc ?? 0}%"></i></div>
          </button>`;
        }).join("")}
        <button class="card topic-card" data-topic="__mistakes" ${mistakes.length ? "" : "disabled style='opacity:.55;cursor:default'"}>
          <div class="topic-ico" style="background:var(--bad-soft)">🎯</div>
          <h3>הטעויות שלי</h3>
          <div class="muted small">${mistakes.length ? `${mistakes.length} שאלות שטעית בהן ועוד לא תיקנת` : "עוד אין טעויות לתרגל"}</div>
        </button>
      </div>
    </section>

    <section class="stack">
      <h2>חומר לימוד</h2>
      <div class="grid">
        <button class="card topic-card" id="study-vehicle">
          <div class="topic-ico">🎬</div><h3>הכרת הרכב: חומר וסרטונים</h3>
          <div class="muted small">${VEH.sections.length} פרקים: צמיגים, בלמים, ABS, ESP, בדיקות לפני נסיעה ועוד</div>
        </button>
        <button class="card topic-card" id="study-principles">
          <div class="topic-ico">🦺</div><h3>עקרונות הנהיגה הבטיחותית</h3>
          <div class="muted small">6 העקרונות שעליהם בנויות שאלות הבטיחות, עם סרטונים</div>
        </button>
        <button class="card topic-card" id="study-book">
          <div class="topic-ico">📘</div><h3>חוברת חינוך תעבורתי</h3>
          <div class="muted small">${PAS.chapters.length} פרקים: חוקי התנועה, צמתים, מהירות, נהיגת לילה ועוד</div>
        </button>
        <button class="card topic-card" id="study-signs">
          <div class="topic-ico">🚸</div><h3>לוח התמרורים</h3>
          <div class="muted small">${SIGN.size} תמרורים עם הפירוש הרשמי וחיפוש</div>
        </button>
      </div>
    </section>

    <section class="card stack">
      <div class="row" style="justify-content:space-between"><h2>המבחנים שלי</h2>
        ${hist.length ? `<span class="muted small">${passes} מתוך ${hist.length} עברו</span>` : ""}</div>
      ${hist.length ? `<div style="overflow-x:auto"><table class="history"><thead><tr><th>תאריך</th><th>ציון</th><th>תוצאה</th><th>זמן</th><th></th></tr></thead><tbody>
        ${hist.slice().reverse().map((r, i) => `<tr>
          <td>${fmtDate(r.finishedAt)}</td><td><b>${r.correct}</b>/${r.total}</td>
          <td><span class="chip ${r.passed ? "ok" : "bad"}">${r.passed ? "עבר" : "נכשל"}</span>${r.timeout ? ' <span class="chip">נגמר הזמן</span>' : ""}</td>
          <td>${fmtTime(r.durationMs)}</td>
          <td><button class="link" data-hist="${hist.length - 1 - i}">פירוט</button></td></tr>`).join("")}
      </tbody></table></div>` : `<p class="muted" style="margin:0">עוד לא נעשו מבחנים. בהצלחה במבחן הראשון!</p>`}
    </section>
  </div>`;
  $app.querySelector("#start").onclick = confirmStart;
  $app.querySelector("#study-vehicle").onclick = () => renderVehicleStudy();
  $app.querySelector("#study-signs").onclick = renderSignsBrowser;
  $app.querySelector("#study-principles").onclick = renderPrinciples;
  $app.querySelector("#study-book").onclick = renderBook;
  $app.querySelectorAll("[data-topic]").forEach((b) => b.onclick = () => {
    if (b.disabled) return;
    const t = b.dataset.topic;
    startPractice(t === "__mistakes" ? { mistakes: true } : { topic: t });
  });
  $app.querySelectorAll("[data-hist]").forEach((b) => b.onclick = () => renderResults(store.get(keyHist(), [])[+b.dataset.hist], true));
}

function modal(html, actions) {
  const bg = h(`<div class="modal-bg"><div class="card modal stack">${html}<div class="row" style="justify-content:flex-start"></div></div></div>`).firstElementChild;
  const row = bg.querySelector(".row");
  actions.forEach(([label, cls, fn]) => {
    const b = document.createElement("button"); b.className = `btn ${cls}`; b.textContent = label;
    b.onclick = () => { bg.remove(); fn && fn(); }; row.appendChild(b);
  });
  document.body.appendChild(bg);
  row.querySelector("button")?.focus();
}

function confirmStart() {
  modal(`<h2>לפני שמתחילים</h2>
    <p class="muted" style="margin:0">ברגע שהמבחן מתחיל, השעון רץ ${CFG.EXAM_MINUTES} דקות ואי אפשר לעצור אותו, גם לא ברענון או בסגירת הדף.
    כשהזמן נגמר המבחן נסגר ונבדק אוטומטית.</p>`,
  [["התחלה", "btn-primary", startExam], ["ביטול", "", null]]);
}

// ---------------------------------------------------------------- exam
function pickExamQuestions() {
  const mix = CFG.TOPIC_MIX, ids = [];
  for (const t of TOPICS) {
    const pool = shuffle(Q.filter((q) => q.topic === t));
    ids.push(...pool.slice(0, mix[t] || 0).map((q) => q.id));
  }
  // השלמה אם המאגר קטן מהנדרש או שהחלוקה לא מסתכמת ל-30
  const rest = shuffle(Q.filter((q) => !ids.includes(q.id)));
  while (ids.length < CFG.EXAM_QUESTIONS && rest.length) ids.push(rest.pop().id);
  return shuffle(ids.slice(0, CFG.EXAM_QUESTIONS));
}

function startExam() {
  const ids = pickExamQuestions();
  const now = Date.now();
  const exam = {
    ids, orders: ids.map(() => shuffle([0, 1, 2, 3])), answers: {}, flagged: [],
    current: 0, startedAt: now, endAt: now + CFG.EXAM_MINUTES * 60 * 1000,
  };
  store.set(keyExam(), exam);
  syncPush(0);
  renderExam(exam);
}

function renderExam(exam) {
  stopTimer();
  if (Date.now() >= exam.endAt) return finishExam(exam, true);
  window.onbeforeunload = (e) => { e.preventDefault(); e.returnValue = ""; };
  const save = () => { store.set(keyExam(), exam); syncPush(); };

  const draw = () => {
    const i = exam.current, q = QBY.get(exam.ids[i]), order = exam.orders[i];
    const chosen = exam.answers[i];
    const answered = Object.keys(exam.answers).length;
    const signGrid = q.signAnswers;
    $app.innerHTML = `
    <div class="exam-head">
      <div class="progress-txt">שאלה <b>${i + 1}</b> מתוך ${exam.ids.length} · נענו ${answered}</div>
      <div class="row" style="gap:10px"><span class="time-msg" id="tmsg"></span>
        <div class="timer" id="timer" role="timer" aria-label="זמן שנותר"><span class="dot"></span><span id="tval">--:--</span></div></div>
    </div>
    <div class="exam-layout">
      <section class="card qcard">
        <div class="qmeta"><span class="chip">${TOPIC_ICON[q.topic]} ${esc(q.topic)}</span></div>
        <p class="qtext">${esc(q.q)}</p>
        ${qImage(q)}
        <div class="opts ${signGrid ? "sign-grid" : ""}" role="radiogroup">
          ${order.map((ai, k) => `<button class="opt ${signGrid ? "opt-sign" : ""} ${chosen === ai ? "selected" : ""}" role="radio" aria-checked="${chosen === ai}" data-a="${ai}">
            <span class="letter">${LETTERS[k]}</span>
            ${signGrid ? signImg(SIGN.get(q.signs[ai][0])) : `<span>${esc(q.a[ai])}</span>`}</button>`).join("")}
        </div>
        <div class="qnav">
          <div class="row">
            <button class="btn" id="prev" ${i === 0 ? "disabled" : ""}>→ הקודמת</button>
            <button class="btn btn-primary" id="next">${i === exam.ids.length - 1 ? "סיום ובדיקה" : "הבאה ←"}</button>
          </div>
          <button class="btn btn-ghost" id="flag">${exam.flagged.includes(i) ? "★ מסומנת לחזרה" : "☆ סימון לחזרה"}</button>
        </div>
      </section>
      <aside class="card sidebar stack">
        <h3>מפת שאלות</h3>
        <div class="dots">${exam.ids.map((_, k) => `<button class="qdot ${exam.answers[k] !== undefined ? "answered" : ""} ${k === i ? "current" : ""} ${exam.flagged.includes(k) ? "flagged" : ""}" data-go="${k}" aria-label="שאלה ${k + 1}">${k + 1}</button>`).join("")}</div>
        <div class="legend"><span>■ נענתה</span><span style="color:var(--warn)">● לחזרה</span></div>
        <button class="btn btn-danger" id="finish">הגשת המבחן</button>
      </aside>
    </div>`;
    $app.querySelectorAll(".opt").forEach((b) => b.onclick = () => { exam.answers[i] = +b.dataset.a; save(); draw(); });
    $app.querySelectorAll("[data-go]").forEach((b) => b.onclick = () => { exam.current = +b.dataset.go; save(); draw(); });
    $app.querySelector("#prev").onclick = () => { exam.current--; save(); draw(); };
    $app.querySelector("#next").onclick = () => {
      if (i < exam.ids.length - 1) { exam.current++; save(); draw(); } else askFinish();
    };
    $app.querySelector("#flag").onclick = () => {
      exam.flagged = exam.flagged.includes(i) ? exam.flagged.filter((x) => x !== i) : [...exam.flagged, i]; save(); draw();
    };
    $app.querySelector("#finish").onclick = askFinish;
    tick();
  };

  const askFinish = () => {
    const left = exam.ids.length - Object.keys(exam.answers).length;
    modal(`<h2>להגיש את המבחן?</h2><p class="muted" style="margin:0">${left
      ? `נשארו <b>${left}</b> שאלות שלא נענו. שאלה שלא נענתה נחשבת לטעות.` : "ענית על כל השאלות."}</p>`,
    [["הגשה", "btn-primary", () => finishExam(exam, false)], ["חזרה למבחן", "", null]]);
  };

  const tick = () => {
    const left = exam.endAt - Date.now();
    const el = document.getElementById("timer");
    if (left <= 0) { document.querySelector(".modal-bg")?.remove(); return finishExam(exam, true); }
    if (!el) return;
    document.getElementById("tval").textContent = fmtTime(left);
    const warn = left <= CFG.WARNING_MINUTES * 60 * 1000;
    el.classList.toggle("warning", warn);
    document.getElementById("tmsg").textContent = warn ? "הזמן עומד להסתיים!" : "";
  };
  timerHandle = setInterval(tick, 250);
  draw();
}

function finishExam(exam, timeout) {
  stopTimer();
  const items = exam.ids.map((id, i) => ({ id, chosen: exam.answers[i] ?? null }));
  const correct = items.filter((it) => it.chosen === QBY.get(it.id)?.c).length;
  const finishedAt = Math.min(Date.now(), exam.endAt);
  const rec = {
    startedAt: exam.startedAt, finishedAt, durationMs: finishedAt - exam.startedAt,
    total: items.length, correct, passed: correct >= CFG.PASS_MIN_CORRECT, timeout, items,
  };
  const hist = store.get(keyHist(), []); hist.push(rec); store.set(keyHist(), hist);
  store.del(keyExam());
  syncPush(0);
  renderResults(rec, false);
}

// ---------------------------------------------------------------- results
function ring(correct, total, passed) {
  const r = 54, c = 2 * Math.PI * r, frac = correct / total;
  const col = passed ? "var(--ok)" : "var(--bad)";
  return `<div class="score-ring"><svg width="130" height="130" viewBox="0 0 130 130">
    <circle cx="65" cy="65" r="${r}" fill="none" stroke="var(--surface)" stroke-width="12"/>
    <circle cx="65" cy="65" r="${r}" fill="none" stroke="${col}" stroke-width="12" stroke-linecap="round"
      stroke-dasharray="${c * frac} ${c}"/></svg><div class="num">${correct}/${total}</div></div>`;
}

// משפטי עידוד אחרי מעבר מבחן ({name} = שם המשתמש)
const CHEERS = [
  "{name}, אין אלופים כמוכם! 🏆",
  "כל הכבוד {name}! עבודה מצוינת 👏",
  "{name}, עברתם בגדול! ממשיכים ככה 💪",
  "וואו {name}, איזה כיף לראות את זה! 🌟",
  "{name}, אתם בדרך הבטוחה לרישיון! 🚗",
  "{name}, התרגול משתלם, כל הכבוד! ✨",
];
const READY_MSG = "אתם מוכנים למבחן האמיתי, בהצלחה!!";
const READY_STREAK = 3;

// כמה מבחנים ברציפות עברו עד המבחן הזה (כולל)
function passStreak(rec) {
  const hist = store.get(keyHist(), []);
  const upto = hist.filter((r) => r.startedAt <= rec.startedAt).sort((a, b) => a.startedAt - b.startedAt);
  let n = 0;
  for (let i = upto.length - 1; i >= 0 && upto[i].passed; i--) n++;
  return n;
}

function cheerBlock(rec) {
  if (!rec.passed) return "";
  const name = user?.username || "";
  const streak = passStreak(rec);
  // אותו משפט לאותו מבחן (גם כשחוזרים אליו מההיסטוריה)
  const line = CHEERS[Math.abs(Math.floor(rec.startedAt / 1000)) % CHEERS.length].replace("{name}", name);
  return `<div class="cheer">${esc(line)}</div>
    ${streak >= READY_STREAK ? `<div class="ready">🎯 ${streak} מבחנים ברציפות! ${esc(READY_MSG)}</div>` : ""}`;
}

function confetti() {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const box = document.createElement("div"); box.className = "confetti"; box.setAttribute("aria-hidden", "true");
  const colors = ["#ffc23d", "#2346d8", "#16865a", "#d43a3a", "#6d8bff"];
  for (let i = 0; i < 90; i++) {
    const c = document.createElement("i");
    c.style.left = Math.random() * 100 + "%";
    c.style.background = colors[i % colors.length];
    c.style.animationDelay = Math.random() * 0.6 + "s";
    c.style.animationDuration = 1.8 + Math.random() * 1.4 + "s";
    c.style.transform = `rotate(${Math.random() * 360}deg)`;
    box.appendChild(c);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 4000);
}

function renderResults(rec, fromHistory) {
  stopTimer();
  const wrong = rec.items.filter((it) => it.chosen !== QBY.get(it.id)?.c);
  const byTopic = Object.fromEntries(TOPICS.map((t) => [t, []]));
  wrong.forEach((it) => { const q = QBY.get(it.id); if (q) byTopic[q.topic].push(it); });
  const totals = Object.fromEntries(TOPICS.map((t) => [t, rec.items.filter((it) => QBY.get(it.id)?.topic === t).length]));
  $app.innerHTML = `
  <div class="stack">
    <section class="verdict ${rec.passed ? "pass" : "fail"}">
      <div class="big">${rec.passed ? "עברת את המבחן! 🎉" : "לא עברת הפעם"}</div>
      ${cheerBlock(rec)}
      ${ring(rec.correct, rec.total, rec.passed)}
      <p style="margin:0">${rec.correct} תשובות נכונות מתוך ${rec.total} · ${wrong.length} טעויות
        (מותר עד ${rec.total - CFG.PASS_MIN_CORRECT})</p>
      <p class="muted small" style="margin:6px 0 0">${rec.timeout ? "⏰ הזמן נגמר והמבחן נסגר אוטומטית · " : ""}משך: ${fmtTime(rec.durationMs)} · ${fmtDate(rec.finishedAt)}</p>
      <div class="row" style="justify-content:center;margin-top:18px">
        <button class="btn btn-primary" id="again">מבחן חדש</button>
        <button class="btn" id="home">למסך הראשי</button>
      </div>
    </section>

    <section class="topic-summary">
      ${TOPICS.map((t) => `<div class="topic-stat ${byTopic[t].length ? "has-err" : ""}">
        <div class="muted small">${TOPIC_ICON[t]} ${esc(t)}</div>
        <b>${byTopic[t].length}</b> <span class="muted small">טעויות מתוך ${totals[t]}</span></div>`).join("")}
    </section>

    ${wrong.length ? `<h2>הטעויות שלך לפי נושא</h2>` : `<div class="card notice ok">אין אף טעות. מושלם!</div>`}
    ${TOPICS.filter((t) => byTopic[t].length).map((t) => `
      <details class="card topic-group" open>
        <summary><h3>${TOPIC_ICON[t]} ${esc(t)} <span class="chip bad">${byTopic[t].length}</span></h3><span class="chev">▾</span></summary>
        ${byTopic[t].map((it) => reviewCard(QBY.get(it.id), it.chosen)).join("")}
        <div class="row" style="margin-top:16px"><button class="btn" data-practice="${esc(t)}">תרגול נוסף ב${esc(t)}</button></div>
      </details>`).join("")}
  </div>`;
  $app.querySelector("#again").onclick = confirmStart;
  $app.querySelector("#home").onclick = renderHome;
  $app.querySelectorAll("[data-practice]").forEach((b) => b.onclick = () => startPractice({ topic: b.dataset.practice }));
  bindReveal($app); bindVideos($app); bindStudyLinks($app);
  if (!fromHistory) { window.scrollTo({ top: 0 }); if (rec.passed) confetti(); }
}

function bindReveal(root) {
  root.querySelectorAll("[data-reveal]").forEach((b) => b.onclick = () => { b.nextElementSibling.hidden = false; b.remove(); });
}

// כרטיס סקירה לשאלה שנענתה לא נכון, כולל הפניה לחומר הלימוד
function reviewCard(q, chosen) {
  const ansHtml = (ai) => q.signAnswers
    ? `<span class="row" style="gap:8px">${signImg(SIGN.get(q.signs[ai][0]), "")}<span>תמרור ${esc(q.a[ai])}</span></span>`
    : esc(q.a[ai]);
  return `<div class="review">
    <div class="qmeta"><span class="chip">שאלה ${q.id}</span></div>
    <p class="qtext">${esc(q.q)}</p>
    ${qImage(q)}
    <div class="ans-line mine"><span class="tag">התשובה שלך</span><span>${chosen === null ? "<i>לא נענתה</i>" : ansHtml(chosen)}</span></div>
    <div class="ans-line right"><span class="tag">התשובה הנכונה</span><span>${ansHtml(q.c)}</span></div>
    ${studyBlock(q, chosen)}
  </div>`.replace(/<img class="" /g, '<img style="height:56px;width:auto;background:#fff;border-radius:6px;padding:3px" ');
}

function signBox(s, kind, label) {
  return `<div class="sign-box ${kind}"><span class="lbl">${label}</span>${signImg(s)}
    <b>תמרור ${esc(s.id)}</b><span class="meaning">${esc(s.meaning)}</span>
    ${s.scope ? `<span class="muted small">תוקף: ${esc(s.scope)}</span>` : ""}
    <a class="small link" href="${SIGNS_BOOK}#page=${s.page}" target="_blank" rel="noopener">בספר התמרורים, עמ' ${s.page}</a></div>`;
}

function studyBlock(q, chosen) {
  const ids = (ai) => (ai !== null && q.signs && q.signs[ai]) ? q.signs[ai] : [];
  if (q.signAnswers) {
    // התשובות הן תמרורים: מציגים את התמרור הנכון מול התמרור שנבחר
    const right = SIGN.get(ids(q.c)[0]), mine = chosen !== null ? SIGN.get(ids(chosen)[0]) : null;
    return `<div class="study"><h4>📖 מתוך לוח התמרורים הרשמי</h4><div class="compare">
      ${right ? signBox(right, "right", "התמרור הנכון") : ""}${mine ? signBox(mine, "mine", "התמרור שבחרת") : ""}</div></div>`;
  }
  if (q.topic === "תמרורים") {
    // qsign: התמרור שמופיע בשאלה (זוהה כשהטקסט והתמונה מסכימים)
    const right = q.qsign ? SIGN.get(q.qsign) : null;
    const mineId = ids(chosen).find((id) => id !== q.qsign);
    const mine = mineId ? SIGN.get(mineId) : null;
    if (right || mine) {
      return `<div class="study"><h4>📖 מתוך לוח התמרורים הרשמי</h4>
        <div class="compare">
          ${right ? signBox(right, "right", "התמרור שבשאלה וההגדרה הרשמית שלו") : ""}
          ${mine ? signBox(mine, "mine", "התשובה שבחרת היא ההגדרה של התמרור הזה") : ""}
        </div>
        ${!mine && chosen !== null ? `<p class="small muted" style="margin:10px 0 0">התשובה שבחרת אינה ההגדרה של התמרור שבשאלה.</p>` : ""}
      </div>`;
    }
  }
  const sec = VEH.questions[q.id] && VEH.sections.find((x) => x.id === VEH.questions[q.id]);
  return (sec ? vehicleBlock(sec) : "") + passageBlock(q) + relatedBlock(q);
}

// קטע מתוך חוברות החינוך התעבורתי שמסביר את הכלל שבשאלה
function passageBlock(q) {
  const k = PAS.questions[q.id];
  if (k === undefined) return "";
  const p = PAS.passages[k], src = PAS.sources[p.s];
  return `<div class="study passage">
    <h4>📘 מתוך ${esc(src.title)}${p.ch ? ` · פרק "${esc(p.ch)}"` : ""}</h4>
    <blockquote>${esc(p.t)}</blockquote>
    <a class="link small" href="${esc(src.file)}#page=${p.p}" target="_blank" rel="noopener">להמשך הקריאה בחוברת, עמ' ${p.p}</a>
  </div>`;
}

function vehicleBlock(sec, full = false) {
  return `<div class="study vehicle">
    <h4>🎓 חומר לימוד: ${esc(sec.title)}</h4>
    <ul class="points">${sec.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
    ${sec.videos.length ? `<div class="videos">${sec.videos.map(video).join("")}</div>` : ""}
    <div class="row small" style="margin-top:10px">
      <a class="link" href="${VEHICLE_BOOK}#page=${sec.page}" target="_blank" rel="noopener">קריאה בחוברת "הפעלת הרכב בבטחה", עמ' ${sec.page}</a>
      ${full ? "" : `<button class="link" data-study="${esc(sec.id)}">לכל החומר בהכרת הרכב</button>`}
    </div>
  </div>`;
}
function bindStudyLinks(root) {
  root.querySelectorAll("[data-study]").forEach((b) => b.onclick = () => renderVehicleStudy(b.dataset.study));
}

// ---------------------------------------------------------------- study pages
function backBar(title) {
  return `<div class="exam-head"><h2>${esc(title)}</h2><button class="btn" id="back">→ חזרה</button></div>`;
}
function renderVehicleStudy(focus) {
  stopTimer();
  $app.innerHTML = `${backBar("הכרת הרכב: חומר לימוד")}
    <p class="muted" style="margin-top:0">מתוך החוברת ${esc(VEH.chapter || "")}.
      <a class="link" href="${VEHICLE_BOOK}" target="_blank" rel="noopener">לחוברת המלאה (PDF)</a></p>
    <div class="stack">${VEH.sections.map((sec) => `<details class="card topic-group" id="sec-${esc(sec.id)}" ${focus === sec.id || !focus ? "open" : ""}>
      <summary><h3>${esc(sec.title)}</h3><span class="chev">▾</span></summary>${vehicleBlock(sec, true)}
      <div class="row" style="margin-top:12px"><span class="muted small">${Object.values(VEH.questions).filter((x) => x === sec.id).length} שאלות במאגר בנושא הזה</span></div>
    </details>`).join("")}</div>`;
  $app.querySelector("#back").onclick = renderHome;
  bindVideos($app);
  if (focus) document.getElementById(`sec-${focus}`)?.scrollIntoView({ block: "start" });
  else window.scrollTo({ top: 0 });
}

function renderPrinciples() {
  stopTimer();
  const pr = PAS.principles, src = PAS.sources.safety;
  $app.innerHTML = `${backBar(pr.title)}
    <div class="card stack">
      <ol class="points principles">${pr.points.map((t) => { const [h, ...r] = t.split(":"); return `<li><b>${esc(h)}:</b>${esc(r.join(":"))}</li>`; }).join("")}</ol>
      <div class="videos">${pr.videos.map(video).join("")}</div>
      <a class="link small" href="${esc(src.file)}#page=${pr.page}" target="_blank" rel="noopener">לפרק המלא בחוברת (PDF)</a>
    </div>`;
  $app.querySelector("#back").onclick = renderHome;
  bindVideos($app); window.scrollTo({ top: 0 });
}

function renderBook() {
  stopTimer();
  const src = PAS.sources.golden;
  $app.innerHTML = `${backBar("חוברת חינוך תעבורתי")}
    <p class="muted" style="margin-top:0">${esc(src.title)}. החוברת מסכמת את חוקי התנועה ואת כללי הבטיחות לפי פרקים.
      כשטועים בשאלה, מופיע מתחתיה הקטע המתאים מהחוברת (אם נמצא).</p>
    <div class="grid">${PAS.chapters.map((c, i) => `<a class="card topic-card chapter" href="${esc(src.file)}#page=${c.page}" target="_blank" rel="noopener">
      <span class="chip">פרק ${i + 1}</span><h3>${esc(c.title)}</h3><span class="muted small">עמ' ${c.page} ←</span></a>`).join("")}</div>`;
  $app.querySelector("#back").onclick = renderHome;
  window.scrollTo({ top: 0 });
}

function renderSignsBrowser() {
  stopTimer();
  const all = [...SIGN.values()].filter((s) => !s.id.startsWith("ס"));
  const groups = [["1", "אזהרה"], ["2", "הוראה"], ["3", "זכות קדימה"], ["4", "הגבלה ואיסור"], ["5", "תחבורה ציבורית"], ["6", "מודיעין"], ["7", "רמזורים"], ["8", "סימונים על הכביש"], ["9", "אתר עבודה"]];
  $app.innerHTML = `${backBar("לוח התמרורים")}
    <div class="field" style="margin-bottom:14px"><input id="sq" type="search" placeholder="חיפוש לפי פירוש או מספר תמרור…" aria-label="חיפוש תמרור"></div>
    <div class="row" id="sgrp" style="margin-bottom:14px">${groups.map(([k, t]) => `<button class="chip" data-g="${k}">${t}</button>`).join("")}</div>
    <div class="sign-grid" id="sres"></div>`;
  $app.querySelector("#back").onclick = renderHome;
  let grp = "";
  const draw = () => {
    const t = $app.querySelector("#sq").value.trim();
    const list = all.filter((s) => (!grp || s.id[0] === grp) && (!t || s.id.includes(t) || s.meaning.includes(t)));
    $app.querySelector("#sres").innerHTML = list.slice(0, 120).map((s) => `<div class="sign-box">${signImg(s)}
      <b>תמרור ${esc(s.id)}</b><span class="meaning small">${esc(s.meaning)}</span></div>`).join("")
      || `<p class="muted">לא נמצאו תמרורים</p>`;
  };
  $app.querySelector("#sq").oninput = draw;
  $app.querySelectorAll("[data-g]").forEach((b) => b.onclick = () => {
    grp = grp === b.dataset.g ? "" : b.dataset.g;
    $app.querySelectorAll("[data-g]").forEach((x) => x.classList.toggle("ok", x.dataset.g === grp));
    draw();
  });
  draw(); window.scrollTo({ top: 0 });
}

// ---------------------------------------------------------------- related questions (study aid)
const STOP = new Set("של את על או אם עם כל רק גם זה זו הוא היא יש אין אל מן בין לפני אחרי כאשר מה האם כיצד איזה איזו מי לא כן".split(" "));
function toks(t) {
  return new Set(t.replace(/[֑-ׇ]/g, "").replace(/[^֐-׿a-zA-Z0-9 ]/g, " ").split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (w.length > 4 && "הובלמשכ".includes(w[0]) ? w.slice(1) : w)));
}
const tokCache = new Map();
const qToks = (q) => { if (!tokCache.has(q.id)) tokCache.set(q.id, toks(q.q + " " + q.a[q.c])); return tokCache.get(q.id); };
function related(q, n = 3) {
  const a = qToks(q);
  return Q.filter((x) => x.topic === q.topic && x.id !== q.id && x.q !== q.q && !x.signAnswers)
    .map((x) => { const b = qToks(x); let i = 0; a.forEach((w) => { if (b.has(w)) i++; }); return [i / (a.size + b.size - i || 1), x]; })
    .filter(([s]) => s > 0.12).sort((p, r) => r[0] - p[0]).slice(0, n).map(([, x]) => x);
}
function relatedBlock(q) {
  const rel = related(q);
  return `<div class="study"><h4>📖 ללמוד מהטעות</h4>
    <p class="small" style="margin:0 0 10px">התשובה הנכונה: <b>${esc(q.a[q.c])}</b></p>
    ${rel.length ? `<p class="small muted" style="margin:0 0 8px">שאלות מהמאגר על אותו נושא, כדי לחזק את הכלל:</p>
    <ul class="related">${rel.map((x) => `<li>${esc(x.q)}
      <button class="link small" data-reveal>הצגת תשובה</button><div class="ra" hidden>✓ ${esc(x.a[x.c])}</div></li>`).join("")}</ul>` : ""}
  </div>`;
}

// ---------------------------------------------------------------- practice mode
function mistakeIds() {
  if (!user) return [];
  const hist = store.get(keyHist(), []);
  const fixed = new Set(store.get(keyFixed(), []));
  const ids = new Set();
  for (const r of hist) for (const it of r.items) { const q = QBY.get(it.id); if (q && it.chosen !== q.c && !fixed.has(it.id)) ids.add(it.id); }
  return [...ids];
}

function startPractice(opts) {
  const pool = opts.mistakes ? mistakeIds().map((id) => QBY.get(id)) : Q.filter((q) => q.topic === opts.topic);
  const list = shuffle(pool).slice(0, 20);
  const title = opts.mistakes ? "תרגול הטעויות שלי" : `תרגול: ${opts.topic}`;
  let i = 0, right = 0;
  const draw = () => {
    if (i >= list.length) {
      $app.innerHTML = `<div class="card stack" style="text-align:center"><div style="font-size:2.4rem">🏁</div>
        <h2>סיימת את התרגול</h2><p class="muted">${right} תשובות נכונות מתוך ${list.length}</p>
        <div class="row" style="justify-content:center"><button class="btn btn-primary" id="more">עוד סבב</button>
        <button class="btn" id="home">למסך הראשי</button></div></div>`;
      $app.querySelector("#more").onclick = () => startPractice(opts);
      $app.querySelector("#home").onclick = renderHome;
      return;
    }
    const q = list[i], order = shuffle([0, 1, 2, 3]);
    $app.innerHTML = `
    <div class="exam-head"><div class="progress-txt"><b>${esc(title)}</b> · ${i + 1}/${list.length}</div>
      <button class="btn btn-ghost" id="quit">סיום תרגול</button></div>
    <section class="card qcard">
      <div class="qmeta"><span class="chip">${TOPIC_ICON[q.topic]} ${esc(q.topic)}</span><span class="chip">שאלה ${q.id}</span></div>
      <p class="qtext">${esc(q.q)}</p>${qImage(q)}
      <div class="opts ${q.signAnswers ? "sign-grid" : ""}">${order.map((ai, k) => `<button class="opt ${q.signAnswers ? "opt-sign" : ""}" data-a="${ai}">
        <span class="letter">${LETTERS[k]}</span>${q.signAnswers ? signImg(SIGN.get(q.signs[ai][0])) : `<span>${esc(q.a[ai])}</span>`}</button>`).join("")}</div>
      <div id="fb"></div>
    </section>`;
    $app.querySelector("#quit").onclick = renderHome;
    $app.querySelectorAll(".opt").forEach((b) => b.onclick = () => {
      const a = +b.dataset.a, ok = a === q.c;
      if (ok) right++;
      if (ok && opts.mistakes) { store.set(keyFixed(), [...new Set([...store.get(keyFixed(), []), q.id])]); syncPush(); }
      $app.querySelectorAll(".opt").forEach((o) => {
        o.disabled = true; const v = +o.dataset.a;
        if (v === q.c) o.classList.add("correct"); else if (v === a) o.classList.add("wrong");
      });
      const fb = $app.querySelector("#fb");
      fb.innerHTML = `<div class="notice ${ok ? "ok" : "bad"}" style="margin-top:16px">${ok ? "✓ נכון!" : "✗ לא נכון"}</div>
        ${ok ? "" : studyBlock(q, a)}
        <div class="qnav"><button class="btn btn-primary" id="nx">${i === list.length - 1 ? "סיום" : "הבאה ←"}</button></div>`;
      bindReveal(fb); bindVideos(fb); bindStudyLinks(fb);
      fb.querySelector("#nx").onclick = () => { i++; draw(); window.scrollTo({ top: 0 }); };
    });
  };
  draw();
}

boot();
