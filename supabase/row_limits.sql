-- Job Tracker - a cap on how many rows one account can keep (security review, 6-7 Dec 2026).
-- text_limits.sql caps the size of each value; this file caps the number of rows. RLS already keeps
-- every row private, but without a cap one signed-in account could add rows through the API until the
-- free database is full. Together the two files keep one account under about 9 MB.
--
-- At most 200 companies, 1,000 applications and 20 resume versions per account. The page checks the
-- same numbers before it opens the form (MAX_ROWS in logic.js); tests/limits.test.js checks they agree.
--
-- Run once in Supabase -> SQL Editor -> New query. Safe to run again (each trigger is dropped first).
-- Rows already saved stay; an account over a limit can still edit and delete, just not add.
-- The query at the end shows, per table, the biggest account (counts only, no content).
-- To check it works without leaving anything behind: row_limits_check.sql.

-- An index on user_id: the count below (and every RLS check) looks rows up by user_id.
create index if not exists companii_user_id_idx on public.companii (user_id);
create index if not exists aplicari_user_id_idx on public.aplicari (user_id);
create index if not exists cv_versiuni_user_id_idx on public.cv_versiuni (user_id);

-- Runs before each new row. The limit comes from the trigger (tg_argv[0]).
-- security invoker (the default): the count runs with the rights of whoever is saving, under RLS,
-- so it only ever sees that user's own rows. search_path = '' so nothing else can be swapped in.
create or replace function public.enforce_row_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  max_rows int := tg_argv[0]::int;
  existing int;
begin
  -- One new row at a time per account and table: two saves at the same moment can't both pass
  -- the count. The lock ends with the transaction.
  perform pg_advisory_xact_lock(hashtext(tg_table_name), hashtext(new.user_id::text));
  execute format('select count(*) from %I.%I where user_id = $1', tg_table_schema, tg_table_name)
    into existing using new.user_id;
  if existing >= max_rows then
    -- P0001 and "row limit" are what the page recognises (friendlySaveError in logic.js)
    raise exception 'row limit: at most % rows in % per account', max_rows, tg_table_name
      using errcode = 'P0001', hint = 'Delete some rows to add new ones.';
  end if;
  return new;
end;
$$;

drop trigger if exists companii_row_limit on public.companii;
create trigger companii_row_limit before insert on public.companii
  for each row execute function public.enforce_row_limit('200');

drop trigger if exists aplicari_row_limit on public.aplicari;
create trigger aplicari_row_limit before insert on public.aplicari
  for each row execute function public.enforce_row_limit('1000');

drop trigger if exists cv_versiuni_row_limit on public.cv_versiuni;
create trigger cv_versiuni_row_limit before insert on public.cv_versiuni
  for each row execute function public.enforce_row_limit('20');

-- Per table: the limit, the most rows any one account has, and how many accounts are already over.
-- Expect conturi_peste_limita = 0 everywhere.
select 'companii' as tabel, 200 as limita, coalesce(max(n), 0) as cel_mai_mare_cont,
       count(*) filter (where n > 200) as conturi_peste_limita
  from (select count(*) as n from public.companii group by user_id) t
union all
select 'aplicari', 1000, coalesce(max(n), 0), count(*) filter (where n > 1000)
  from (select count(*) as n from public.aplicari group by user_id) t
union all
select 'cv_versiuni', 20, coalesce(max(n), 0), count(*) filter (where n > 20)
  from (select count(*) as n from public.cv_versiuni group by user_id) t;
