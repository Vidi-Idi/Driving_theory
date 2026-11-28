// שכבת משתמשים: Supabase (שם משתמש + סיסמה + אישור מנהל) או מצב מקומי.
//
// במצב Supabase:
//  * שם המשתמש הופך לכתובת דוא"ל פיקטיבית <username>@<USERNAME_EMAIL_DOMAIN>
//    (ב-Supabase צריך לכבות את "Confirm email" – ראו README).
//  * טבלת public.profiles מחזיקה את העמודה approved. רק המנהל (מלוח הבקרה של Supabase)
//    יכול לשנות אותה; משתמש שלא אושר מקבל מסך "ממתין לאישור".
const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = () => rej(new Error("טעינת ספריית ההתחברות נכשלה"));
    document.head.appendChild(s);
  });
}

const ERRORS = [
  [/invalid login credentials/i, "שם משתמש או סיסמה שגויים"],
  [/already registered|already been registered|duplicate key|database error saving new user/i, "שם המשתמש הזה כבר תפוס"],
  [/password should be at least/i, "הסיסמה קצרה מדי (לפחות 6 תווים)"],
  [/email not confirmed/i, "יש לכבות את אימות הדוא\"ל בהגדרות Supabase (ראו README)"],
  [/rate limit|too many/i, "יותר מדי ניסיונות. נסו שוב בעוד כמה דקות"],
  [/failed to fetch|network/i, "אין חיבור לשרת. בדקו את החיבור לאינטרנט"],
];
function heb(err) {
  const m = err?.message || String(err);
  for (const [re, t] of ERRORS) if (re.test(m)) return new Error(t);
  return new Error(m);
}

export const Auth = {
  mode: "local",
  sb: null,
  domain: "drivingtheory.app",

  async init(cfg) {
    this.domain = cfg.USERNAME_EMAIL_DOMAIN || this.domain;
    if (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
      await loadScript(SUPABASE_JS);
      const url = cfg.SUPABASE_URL.trim().replace(/\/(rest|auth)\/v1\/?$/, "").replace(/\/+$/, "");
      this.sb = window.supabase.createClient(url, cfg.SUPABASE_ANON_KEY.trim());
      this.mode = "supabase";
    }
  },

  email(username) { return `${username}@${this.domain}`; },

  // מחזיר {id, username} למשתמש מאושר, {pending:true, username} לממתין, או null
  async current() {
    if (this.mode === "local") {
      try { const u = JSON.parse(localStorage.getItem("dt.localUser") || "null"); return u; } catch { return null; }
    }
    const { data: { session } } = await this.sb.auth.getSession();
    if (!session) return null;
    const { data: prof, error } = await this.sb.from("profiles").select("username, approved").eq("id", session.user.id).maybeSingle();
    const username = prof?.username || session.user.user_metadata?.username || session.user.email.split("@")[0];
    if (error) {
      console.error("profiles:", error);
      return { pending: true, username, setupError: /permission denied/i.test(error.message)
        ? "חסרה הרשאה לטבלת profiles: יש להריץ ב-Supabase את supabase/setup.sql המעודכן"
        : "שגיאה בבדיקת האישור: " + error.message };
    }
    if (!prof || !prof.approved) return { pending: true, username };
    return { id: session.user.id, username };
  },

  async signUp(username, password) {
    if (this.mode === "local") return this.signIn(username);
    const { error } = await this.sb.auth.signUp({
      email: this.email(username), password, options: { data: { username } },
    });
    if (error) throw heb(error);
    await this.sb.auth.signOut(); // ממתינים לאישור המנהל
  },

  async signIn(username, password) {
    if (this.mode === "local") {
      try { localStorage.setItem("dt.localUser", JSON.stringify({ id: "local-" + username, username })); } catch { /* ignore */ }
      return;
    }
    const { error } = await this.sb.auth.signInWithPassword({ email: this.email(username), password });
    if (error) throw heb(error);
  },

  // ---- התקדמות המשתמש בשרת (כדי לראות אותה מכל מכשיר) ----
  // מחזיר {history, fixed, exam} או null (במצב מקומי / אם אין חיבור)
  async loadData(userId) {
    if (this.mode === "local") return null;
    const { data, error } = await this.sb.from("user_data").select("history, fixed, exam").eq("user_id", userId).maybeSingle();
    if (error) { console.warn("user_data load:", error.message); return null; }
    return data || { history: [], fixed: [], exam: null };
  },

  async saveData(userId, d) {
    if (this.mode === "local") return true;
    const { error } = await this.sb.from("user_data").upsert({
      user_id: userId, history: d.history, fixed: d.fixed, exam: d.exam, updated_at: new Date().toISOString(),
    });
    if (error) { console.warn("user_data save:", error.message); return false; }
    return true;
  },

  async signOut() {
    if (this.mode === "local") { try { localStorage.removeItem("dt.localUser"); } catch { /* ignore */ } return; }
    await this.sb.auth.signOut();
  },
};
