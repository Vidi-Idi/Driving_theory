// הגדרות האפליקציה
// ------------------------------------------------------------
// כדי להפעיל הרשמה עם שם משתמש + סיסמה ואישור משתמשים ע"י מנהל,
// צרו פרויקט חינמי ב-Supabase (ראו README) ומלאו את שני הערכים הבאים.
// כל עוד הם ריקים, האפליקציה רצה ב"מצב מקומי" (ללא סיסמה, הנתונים נשמרים בדפדפן בלבד).
window.APP_CONFIG = {
  SUPABASE_URL: "https://addputydygkimrjnbrir.supabase.co/rest/v1/",        // לדוגמה: "https://abcdxyz.supabase.co"
  SUPABASE_ANON_KEY: "sb_publishable_IxUOCwtZBtj192iwQli0NQ_Iq7CwpTo",   // המפתח הציבורי (anon / publishable) – בטוח לשים כאן
  // שמות משתמש הופכים מאחורי הקלעים לכתובת דוא"ל פיקטיבית: <שם>@<הדומיין הזה>
  USERNAME_EMAIL_DOMAIN: "drivingtheory.app",

  // הגדרות הבחינה (לפי מבחן התיאוריה של משרד התחבורה)
  LICENSE: "B",            // סוג הרישיון: B = רכב פרטי
  EXAM_QUESTIONS: 30,
  EXAM_MINUTES: 40,
  PASS_MIN_CORRECT: 26,
  WARNING_MINUTES: 5,
  // חלוקת השאלות לפי נושא (סה"כ 30), בערך לפי היחס במאגר
  TOPIC_MIX: { "חוקי התנועה": 12, "תמרורים": 9, "בטיחות": 7, "הכרת הרכב": 2 },
};
