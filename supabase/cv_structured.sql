-- Job Tracker - structured resumes (December 2026).
-- The resume editor saves each resume as one object (header, photo, format, sections in the person's
-- order) in a new column, cv_versiuni.continut_json.
--
-- Why that name: the live table already has a text column called "continut", left from the app's very
-- first version (one text box per resume, before the six sections). It is not used by the page any more,
-- but it may still hold text, so it is left alone: a resume that still has text there opens in the editor
-- with that text as a "Resume" section, like the six section columns. When such a resume is saved again,
-- the page empties the old columns (continut and the six), since their text then lives in continut_json.
-- Nothing is deleted here. RLS on cv_versiuni already covers the new column (each user sees only their
-- rows), and delete_my_account() already deletes the rows, photo included.
--
-- Run once in Supabase -> SQL Editor -> New query, BEFORE the new page is deployed (the page writes to
-- continut_json). Safe to run again.

alter table public.cv_versiuni add column if not exists continut_json jsonb;

-- Only an object (the page always saves one), and at most 300,000 characters as text, photo included.
-- The page stops at 200,000 (MAX_LEN.cvContent in logic.js): Postgres prints JSON with a space after
-- every ":" and ",", so the same resume is a little longer here. tests/limits.test.js checks the two.
alter table public.cv_versiuni drop constraint if exists cv_continut_json_object;
alter table public.cv_versiuni add constraint cv_continut_json_object
  check (continut_json is null or jsonb_typeof(continut_json) = 'object') not valid;
alter table public.cv_versiuni drop constraint if exists cv_continut_json_size;
alter table public.cv_versiuni add constraint cv_continut_json_size
  check (char_length(continut_json::text) <= 300000) not valid;

-- Check (only types and counts, no content). Expect: continut_json = jsonb, both constraints listed,
-- 0 over the limit. The last three rows only describe the old "continut" column: its type, how many
-- resumes still have text in it (that text will show up in the editor) and the longest such text.
select 'column continut_json' as what,
       (select data_type from information_schema.columns
         where table_schema = 'public' and table_name = 'cv_versiuni' and column_name = 'continut_json') as result
union all
select 'constraints',
       (select string_agg(conname, ', ' order by conname) from pg_constraint
         where conrelid = 'public.cv_versiuni'::regclass and conname in ('cv_continut_json_object', 'cv_continut_json_size'))
union all
select 'rows over the limit',
       (select count(*)::text from public.cv_versiuni where char_length(continut_json::text) > 300000)
union all
select 'old column continut: type',
       (select data_type from information_schema.columns
         where table_schema = 'public' and table_name = 'cv_versiuni' and column_name = 'continut')
union all
select 'resumes with text in the old continut, of all',
       -- read through to_jsonb(row), so this also runs on a database made from schema.sql, without that column
       (select (count(*) filter (where nullif(btrim(to_jsonb(v) ->> 'continut'), '') is not null))::text || ' of ' || count(*)::text
          from public.cv_versiuni v)
union all
-- an editor section holds up to 20,000 characters: expect this under 20000 (or empty), so no old text is cut
select 'longest text in the old continut (characters)',
       (select coalesce(max(char_length(to_jsonb(v) ->> 'continut')), 0)::text from public.cv_versiuni v);
