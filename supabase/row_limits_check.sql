-- Job Tracker - check row_limits.sql on the live database, leaving nothing behind.
-- Run after row_limits.sql, in Supabase -> SQL Editor -> New query.
--
-- For the shared demo account it adds companies, applications and resume versions one at a time
-- until the database refuses. Each table is tried inside its own begin ... exception block, which can
-- only end in an error: the limit, or a stop at 1,500 rows if there is no limit. Catching the error
-- undoes everything added inside the block, so the account ends with exactly the rows it had.
-- The result: per table, the limit, the rows the account had, how many could be added, OK or FAIL.

drop table if exists pg_temp.row_limit_check;
create temp table row_limit_check (tabel text, limita int, avea int, adaugate int, rezultat text);

do $$
declare
  uid constant uuid := 'b50e790b-6604-4833-bcc5-1bfd5a2a9668';  -- the shared demo account
  had int;
  added int;
  co uuid;
begin
  if not exists (select 1 from auth.users where id = uid) then
    insert into row_limit_check values ('-', null, null, null, 'FAIL: the demo account was not found');
    return;
  end if;

  -- companies, limit 200
  select count(*) into had from public.companii where user_id = uid;
  added := 0;
  begin
    loop
      insert into public.companii (user_id, nume) values (uid, 'row limit check');
      added := added + 1;
      if added >= 1500 then raise exception 'no limit stopped the inserts' using errcode = 'JT999'; end if;
    end loop;
  exception when others then  -- from here on, the rows added in this block are undone
    insert into row_limit_check values ('companii', 200, had, added,
      case when sqlstate = 'P0001' and sqlerrm like 'row limit%' and added = greatest(200 - had, 0)
           then 'OK' else 'FAIL: ' || sqlerrm end);
  end;

  -- applications, limit 1000 (each needs one of the account's companies; one is added if it has none)
  select count(*) into had from public.aplicari where user_id = uid;
  select id into co from public.companii where user_id = uid limit 1;
  added := 0;
  begin
    if co is null then
      insert into public.companii (user_id, nume) values (uid, 'row limit check') returning id into co;
    end if;
    loop
      insert into public.aplicari (user_id, companie_id, post) values (uid, co, 'row limit check');
      added := added + 1;
      if added >= 1500 then raise exception 'no limit stopped the inserts' using errcode = 'JT999'; end if;
    end loop;
  exception when others then
    insert into row_limit_check values ('aplicari', 1000, had, added,
      case when sqlstate = 'P0001' and sqlerrm like 'row limit%' and added = greatest(1000 - had, 0)
           then 'OK' else 'FAIL: ' || sqlerrm end);
  end;

  -- resume versions, limit 20
  select count(*) into had from public.cv_versiuni where user_id = uid;
  added := 0;
  begin
    loop
      insert into public.cv_versiuni (user_id, nume_versiune) values (uid, 'row limit check');
      added := added + 1;
      if added >= 1500 then raise exception 'no limit stopped the inserts' using errcode = 'JT999'; end if;
    end loop;
  exception when others then
    insert into row_limit_check values ('cv_versiuni', 20, had, added,
      case when sqlstate = 'P0001' and sqlerrm like 'row limit%' and added = greatest(20 - had, 0)
           then 'OK' else 'FAIL: ' || sqlerrm end);
  end;
end $$;

-- Expect OK in all three rows. Nothing was kept: "avea" is still what the account has.
select * from row_limit_check;
