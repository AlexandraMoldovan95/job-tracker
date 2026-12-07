-- Job Tracker - size limits on what can be stored (security review, 6 Dec 2026).
-- RLS already keeps every row private to its owner, but a signed-in user could still store very
-- large values through the API in their own rows and eat the free database quota. These checks cap
-- each text column and the salary. The page has the same limits on its fields (maxlength, max), so
-- nobody hits them by typing; tests/limits.test.js checks the page and this file agree.
--
-- Run once in Supabase -> SQL Editor -> New query. Safe to run again (each check is dropped first).
-- "not valid" = new and edited rows are checked from now on; rows already saved are left as they are.
-- The query at the end counts saved rows that are already over a limit: 0 everywhere is what we want.

-- companies
alter table public.companii drop constraint if exists companii_nume_len;
alter table public.companii add constraint companii_nume_len check (char_length(nume) <= 200) not valid;
alter table public.companii drop constraint if exists companii_website_len;
alter table public.companii add constraint companii_website_len check (char_length(website) <= 500) not valid;
alter table public.companii drop constraint if exists companii_notite_len;
alter table public.companii add constraint companii_notite_len check (char_length(notite) <= 5000) not valid;

-- applications (the salary: no negative amounts and no absurd numbers)
alter table public.aplicari drop constraint if exists aplicari_post_len;
alter table public.aplicari add constraint aplicari_post_len check (char_length(post) <= 200) not valid;
alter table public.aplicari drop constraint if exists aplicari_notite_len;
alter table public.aplicari add constraint aplicari_notite_len check (char_length(notite) <= 5000) not valid;
alter table public.aplicari drop constraint if exists aplicari_salariu_range;
alter table public.aplicari add constraint aplicari_salariu_range check (salariu_estimat >= 0 and salariu_estimat <= 9999999999) not valid;

-- resume versions: a short name, and up to 20,000 characters in each section
alter table public.cv_versiuni drop constraint if exists cv_nume_versiune_len;
alter table public.cv_versiuni add constraint cv_nume_versiune_len check (char_length(nume_versiune) <= 120) not valid;
alter table public.cv_versiuni drop constraint if exists cv_sectiuni_len;
alter table public.cv_versiuni add constraint cv_sectiuni_len check (
  char_length(descriere) <= 20000 and char_length(experienta) <= 20000 and char_length(educatie) <= 20000
  and char_length(competente) <= 20000 and char_length(proiecte) <= 20000 and char_length(voluntariat) <= 20000
) not valid;

-- saved rows already over a limit (all users; only counts, no content): expect 0 in every row
select 'companii' as tabel, count(*) filter (
         where char_length(nume) > 200 or char_length(website) > 500 or char_length(notite) > 5000
       ) as randuri_peste_limita
  from public.companii
union all
select 'aplicari', count(*) filter (
         where char_length(post) > 200 or char_length(notite) > 5000
            or salariu_estimat < 0 or salariu_estimat > 9999999999
       )
  from public.aplicari
union all
select 'cv_versiuni', count(*) filter (
         where char_length(nume_versiune) > 120 or char_length(descriere) > 20000 or char_length(experienta) > 20000
            or char_length(educatie) > 20000 or char_length(competente) > 20000 or char_length(proiecte) > 20000
            or char_length(voluntariat) > 20000
       )
  from public.cv_versiuni;
