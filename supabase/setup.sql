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

-- ---------------------------------------------------------------
-- התקדמות המשתמשים (היסטוריית מבחנים, טעויות שתוקנו, מבחן פעיל),
-- כדי שכל משתמש יראה את ההתקדמות שלו מכל מכשיר.
create table if not exists public.user_data (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  history    jsonb not null default '[]',
  fixed      jsonb not null default '[]',
  exam       jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_data enable row level security;
grant select, insert, update on public.user_data to authenticated;

-- כל משתמש מאושר ניגש רק לשורה שלו
drop policy if exists "own data" on public.user_data;
create policy "own data" on public.user_data
  for all
  using (auth.uid() = user_id and exists (select 1 from public.profiles p where p.id = auth.uid() and p.approved))
  with check (auth.uid() = user_id and exists (select 1 from public.profiles p where p.id = auth.uid() and p.approved));
