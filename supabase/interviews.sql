-- Job Tracker - interviews (December 2026).
-- Each interview belongs to one application (a company + a role); an application with several interviews
-- is one hiring process, shown in the "Interviews" tab grouped by company. The process ends with the
-- application's status: Offer, Rejected, Withdrawn, or the new "No answer" (fara_raspuns).
--
-- Run once in Supabase -> SQL Editor -> New query, AFTER schema.sql, aplicari_own_company.sql and
-- row_limits.sql (it uses its enforce_row_limit function), and BEFORE the new page is deployed.
-- Safe to run again. Nothing existing is deleted.
--
-- "Delete account" needs no change: delete_my_account() deletes the user's applications, and their
-- interviews go with them (on delete cascade below).

-- 1. The new status, "No answer". The check on aplicari.status is replaced by one with the same values
--    plus fara_raspuns (found by its definition, whatever Postgres named it). Existing rows all pass.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.aplicari'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.aplicari drop constraint %I', c);
  end loop;
end $$;
alter table public.aplicari add constraint aplicari_status_check
  check (status in ('aplicat','interviu','oferta','respins','retras','fara_raspuns'));

-- 2. The interviews. Date required, time optional (a day without an hour yet).
create table if not exists public.interviuri (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) default auth.uid(),
  aplicare_id uuid not null references public.aplicari(id) on delete cascade,
  data date not null,
  ora time,
  tip text not null default 'hr' check (tip in ('hr','tehnic','test','manager','altul')),
  format text check (format in ('online','sediu','telefon')),
  test_dat boolean not null default false,
  test_detalii text,
  nota smallint check (nota between 1 and 5),
  pasi_urmatori text,
  notite text,
  created_at timestamptz not null default now()
);
create index if not exists interviuri_user_id_idx on public.interviuri (user_id);
create index if not exists interviuri_aplicare_id_idx on public.interviuri (aplicare_id);

-- 3. RLS: each user sees and changes only their own interviews, and an interview can only point to one
--    of their own applications (the same rule as applications → companies, aplicari_own_company.sql).
alter table public.interviuri enable row level security;

drop policy if exists "interviuri_select_own" on public.interviuri;
create policy "interviuri_select_own" on public.interviuri
  for select using (auth.uid() = user_id);

drop policy if exists "interviuri_insert_own" on public.interviuri;
create policy "interviuri_insert_own" on public.interviuri
  for insert with check (
    auth.uid() = user_id
    and exists (select 1 from public.aplicari a where a.id = interviuri.aplicare_id and a.user_id = auth.uid())
  );

drop policy if exists "interviuri_update_own" on public.interviuri;
create policy "interviuri_update_own" on public.interviuri
  for update
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.aplicari a where a.id = interviuri.aplicare_id and a.user_id = auth.uid())
  );

drop policy if exists "interviuri_delete_own" on public.interviuri;
create policy "interviuri_delete_own" on public.interviuri
  for delete using (auth.uid() = user_id);

-- 4. Size limits (as in text_limits.sql) and at most 2,000 interviews per account (as in row_limits.sql).
--    The page has the same numbers (MAX_LEN, MAX_ROWS in logic.js); tests/limits.test.js checks they agree.
alter table public.interviuri drop constraint if exists interviuri_text_len;
alter table public.interviuri add constraint interviuri_text_len check (
  char_length(test_detalii) <= 500 and char_length(pasi_urmatori) <= 500 and char_length(notite) <= 5000
);

drop trigger if exists interviuri_row_limit on public.interviuri;
create trigger interviuri_row_limit before insert on public.interviuri
  for each row execute function public.enforce_row_limit('2000');

-- Check (only names and counts, no content). Expect: the status check lists fara_raspuns; RLS on with
-- 4 policies; the row-limit trigger present; 0 interviews pointing to another user's application.
select 'status check' as what, pg_get_constraintdef(oid) as result
  from pg_constraint where conrelid = 'public.aplicari'::regclass and conname = 'aplicari_status_check'
union all
select 'interviuri: RLS on, policies',
       (select relrowsecurity::text from pg_class where oid = 'public.interviuri'::regclass) || ', ' ||
       (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'interviuri')
union all
select 'interviuri: row-limit trigger',
       (select string_agg(tgname, ', ') from pg_trigger where tgrelid = 'public.interviuri'::regclass and not tgisinternal)
union all
select 'interviews on someone else''s application',
       (select count(*)::text from public.interviuri i join public.aplicari a on a.id = i.aplicare_id where a.user_id <> i.user_id);
