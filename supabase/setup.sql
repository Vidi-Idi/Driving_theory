-- הקמת טבלת משתמשים עם אישור מנהל (להרצה פעם אחת ב-Supabase: SQL Editor -> New query -> Run)

create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  username   text unique not null,
  approved   boolean not null default false,   -- המנהל משנה ל-true כדי לאשר
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- בפרויקטים חדשים של Supabase אין הרשאות ברירת מחדל לטבלאות – חובה לתת קריאה למשתמשים מחוברים
grant select on public.profiles to authenticated;

-- כל משתמש רואה רק את השורה של עצמו. אין מדיניות update/insert/delete,
-- כך שמשתמש לא יכול לאשר את עצמו. המנהל מאשר דרך Table Editor (עוקף RLS).
drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles
  for select using (auth.uid() = id);

-- יצירת פרופיל אוטומטית בכל הרשמה
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username)
  values (new.id, lower(coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1))));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
