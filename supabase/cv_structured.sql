-- Job Tracker - structured resumes (December 2026).
-- The resume editor saves each resume as one object (header, photo, format, sections in the person's
-- order) in a new column, cv_versiuni.continut. The six old text columns stay: resumes saved before
-- this keep working (the page turns their text into sections when they are opened), and the page empties
-- them when such a resume is saved again, since its text then lives in continut.
-- Nothing is deleted. RLS on cv_versiuni already covers the new column (each user sees only their rows),
-- and delete_my_account() already deletes the rows, photo included.
--
-- Run once in Supabase -> SQL Editor -> New query, BEFORE the new page is deployed (the page writes to
-- continut). Safe to run again.

alter table public.cv_versiuni add column if not exists continut jsonb;

-- Only an object (the page always saves one), and at most 300,000 characters as text, photo included.
-- The page stops at 200,000 (MAX_LEN.cvContent in logic.js): Postgres prints JSON with a space after
-- every ":" and ",", so the same resume is a little longer here. tests/limits.test.js checks the two.
alter table public.cv_versiuni drop constraint if exists cv_continut_object;
alter table public.cv_versiuni add constraint cv_continut_object
  check (continut is null or jsonb_typeof(continut) = 'object') not valid;
alter table public.cv_versiuni drop constraint if exists cv_continut_size;
alter table public.cv_versiuni add constraint cv_continut_size
  check (char_length(continut::text) <= 300000) not valid;

-- Check (only names and counts, no content): expect continut = jsonb, both constraints listed, 0 over.
select 'column continut' as what,
       (select data_type from information_schema.columns
         where table_schema = 'public' and table_name = 'cv_versiuni' and column_name = 'continut') as result
union all
select 'constraints',
       (select string_agg(conname, ', ' order by conname) from pg_constraint
         where conrelid = 'public.cv_versiuni'::regclass and conname in ('cv_continut_object', 'cv_continut_size'))
union all
select 'rows over the limit',
       (select count(*)::text from public.cv_versiuni where char_length(continut::text) > 300000);
