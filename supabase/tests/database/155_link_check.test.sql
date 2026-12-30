-- supabase/tests/database/155_link_check.test.sql
-- The weekly link check (20270103110000_link_check.sql; ST-03; spec §4.3 to §4.6, §8.4).
--   1. The catalog: grants, policies and grantees.
--   2. The addresses: read once from each latest delivered release, and gone from the list with it.
--   3. The claim: whose turn it is, one at a time, and what is never asked.
--   4. The states over time, each rule by itself and then against a model of it written apart.
--   5. What an editor is told, and who is told.
--   6. The switch off ends all of it.
--
-- now() is one time throughout a transaction. The checks' own time is the caller's (p_now), written here as a
-- distance from now().
--
-- Fixtures (owner context): entries c551 to c553 are labak's, c559 demo's.
begin;
\ir _helpers.sql
select no_plan();

select tests.seed();
insert into cms.entries (id, tenant_id, type, created_by)
select tests.entry(k), tests.tenant('labak'), 'news', tests.persona('editor_labak') from unnest(array['c551', 'c552', 'c553']) k;
insert into cms.entries (id, tenant_id, type, created_by) values (tests.entry('c559'), tests.tenant('demo'), 'news', tests.persona('editor_demo'));

create function tests.outcome(p_sql text) returns text
language plpgsql set search_path = '' as $$
declare v text;
begin
  execute p_sql into v;
  return coalesce(v, 'null');
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;
grant execute on function tests.outcome(text) to authenticated, service_role;
-- A delivered release of a tenant, by its number; `building` or `failed` for one that wasn't.
create function tests.release(p_slug text, p_number int, p_status text default 'delivered') returns uuid
language sql set search_path = '' as $$
  insert into cms.releases (tenant_id, number, status, bundle_path, delivered_at)
  values (tests.tenant(p_slug), p_number, p_status, case when p_status = 'delivered' then p_slug || '/releases/' || p_number || '.json' end,
          case when p_status = 'delivered' then pg_catalog.now() end)
  returning id;
$$;
create function tests.links(variadic p_links text[]) returns jsonb
language sql set search_path = '' as $$
  -- 'https://a.example/ c551 c552': an address, then the entries it is in.
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('address', w[1], 'entries',
           (select pg_catalog.jsonb_agg(tests.entry(k)) from unnest(w[2:]) k))), '[]')
  from (select pg_catalog.string_to_array(l, ' ') as w from unnest(p_links) l) x;
$$;
create function tests.store(p_release uuid, p_links jsonb) returns boolean
language plpgsql set search_path = '' as $$
declare v boolean;
begin
  perform tests.act_as_service();
  v := api.worker_store_links(p_release, p_links);
  perform tests.act_as_owner();
  return v;
end $$;
-- Claims what is due at a time and records an answer to it: 'address state', or null when nothing was given out.
create function tests.ask(p_after interval, p_verdict text, p_status int default null) returns text
language plpgsql set search_path = '' as $$
declare v record; v_state text;
begin
  perform tests.act_as_service();
  select * into v from api.worker_claim_link(pg_catalog.now() + p_after);
  if v.address is not null then
    v_state := api.worker_record_link(v.tenant_id, v.address, v.claimed_at, p_verdict, p_status, pg_catalog.now() + p_after);
  end if;
  perform tests.act_as_owner();
  return v.address || ' ' || v_state;
end $$;
create function tests.told(p_who text, p_aal text default 'aal1') returns text[]
language plpgsql set search_path = '' as $$
declare v text[];
begin
  perform tests.act_as(tests.persona(p_who), p_aal);
  select pg_catalog.array_agg(l.address || ' ' || l.state order by l.address) into v from api.link_list l;
  perform tests.act_as_owner();
  return coalesce(v, '{}');
end $$;

-- ---------------------------------------------------------------------------
-- 1. The catalog.
select columns_are('cms', 'link_checks', array['tenant_id', 'address', 'entry_ids', 'state', 'last_status', 'first_failed_at', 'broken_at',
  'repaired_at', 'last_checked_at', 'claimed_at'], 'results only: nothing of an answer but its status, and nobody');
select columns_are('cms', 'link_reads', array['tenant_id', 'release_number', 'read_at'], 'which release was read');
select table_privs_are('cms', 'link_checks', 'authenticated', array['SELECT'], 'authenticated: read');
select table_privs_are('cms', 'link_reads', 'authenticated', array[]::text[], 'authenticated: nothing of the reads');
select table_privs_are('cms', t, 'anon', array[]::text[], 'anon: nothing on ' || t) from unnest(array['link_checks', 'link_reads']) t;
select table_privs_are('cms', t, 'service_role', array['SELECT', 'DELETE'], 'service_role: read and delete on ' || t) from unnest(array['link_checks', 'link_reads']) t;
select is_empty($$ select * from tests.column_privs('authenticated', 'cms.link_checks') union all select * from tests.column_privs('authenticated', 'cms.link_reads') $$, 'authenticated: no column grant');
select set_eq($$ select * from tests.column_privs('service_role', 'cms.link_checks') $$,
  $$ values ('tenant_id', 'INSERT'), ('address', 'INSERT'), ('entry_ids', 'INSERT'), ('entry_ids', 'UPDATE'), ('state', 'UPDATE'), ('last_status', 'UPDATE'),
            ('first_failed_at', 'UPDATE'), ('broken_at', 'UPDATE'), ('repaired_at', 'UPDATE'), ('last_checked_at', 'UPDATE'), ('claimed_at', 'UPDATE') $$,
  'service_role: a row is made unchecked, and its tenant and address never change');
select set_eq($$ select * from tests.column_privs('service_role', 'cms.link_reads') $$,
  $$ values ('tenant_id', 'INSERT'), ('release_number', 'INSERT'), ('release_number', 'UPDATE'), ('read_at', 'UPDATE') $$, 'service_role: the reads');
select set_eq($$ select tablename::text, policyname::text, cmd, roles::text from pg_catalog.pg_policies where schemaname = 'cms' and tablename in ('link_checks', 'link_reads') $$,
  $$ values ('link_checks', 'link_checks_select_member', 'SELECT', '{authenticated}') $$, 'members read their tenant''s addresses, and nothing for the console');
select is((select count(*)::int from pg_catalog.pg_class where oid in ('cms.link_checks'::regclass, 'cms.link_reads'::regclass) and relrowsecurity), 2, 'RLS on both');
select set_eq($$ select p.proname::text, r from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace, unnest(array['anon', 'authenticated', 'service_role']) r
     where n.nspname = 'api' and p.proname ~ 'link' and p.proname <> 'site_link' and has_function_privilege(r, p.oid, 'execute') $$,
  $$ select f, 'service_role' from unnest(array['worker_begin_link_check', 'worker_store_links', 'worker_claim_link', 'worker_record_link']) f $$, 'the worker''s alone');
select is_empty($$ select p.proname from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'api' and p.proname in ('worker_begin_link_check', 'worker_store_links', 'worker_claim_link', 'worker_record_link')
       and (p.prosecdef or p.proconfig is distinct from array['search_path=""']) $$, 'all SECURITY INVOKER, with search_path = ''''');
select is((select reloptions from pg_catalog.pg_class where oid = 'api.link_list'::regclass), array['security_invoker=true'], 'the view reads as whoever asks');
select set_eq($$ select r from unnest(array['anon', 'authenticated', 'service_role']) r where has_table_privilege(r, 'api.link_list', 'select') $$, array['authenticated'], 'for editors');
select is_empty($$ select 1 from cms.feature_switches where feature = 'link_check' $$, 'the migration leaves it off');
select is(tests.outcome($$ insert into cms.link_checks (tenant_id, address, entry_ids) values (tests.tenant('labak'), 'javascript:alert(1)', array[tests.entry('c551')]) returning 1 $$),
  '23514 new row for relation "link_checks" violates check constraint "link_checks_address_http"', 'only http and https are ever held');

-- ---------------------------------------------------------------------------
-- 2. The addresses.
select tests.release('labak', 1);
select tests.act_as_service();
select is_empty($$ select * from api.worker_begin_link_check() $$, 'off: no release is read');
select tests.act_as_owner();
select is(tests.store((select id from cms.releases), tests.links('https://a.example/ c551')), false, 'nor stored');
insert into cms.feature_switches (feature, tenant_id) values ('link_check', tests.tenant('labak'));

select tests.act_as_service();
select results_eq($$ select tenant_slug, release_number, bundle_path from api.worker_begin_link_check() $$, $$ values ('labak', 1, 'labak/releases/1.json') $$, 'on: the latest delivered release is to be read');
select is_empty($$ select * from api.worker_claim_link(now()) $$, 'and nothing is asked before it is');
select tests.act_as_owner();
select is(tests.store((select id from cms.releases), tests.links('https://a.example/ c551 c552', 'https://b.example/ c552 c559', 'https://c.example/ c559', 'https://d.example/')), true, 'read');
select results_eq($$ select address, entry_ids, state from cms.link_checks order by address $$,
  $$ values ('https://a.example/', array[tests.entry('c551'), tests.entry('c552')], 'unchecked'), ('https://b.example/', array[tests.entry('c552')], 'unchecked') $$,
  'each once with its entries; another tenant''s entry is no entry, and an address in none is not held');
select tests.act_as_service();
select is_empty($$ select * from api.worker_begin_link_check() $$, 'read once');
select tests.act_as_owner();
select is(tests.store((select id from cms.releases), '[]'), false, 'a second worker with the same release changes nothing');
select is((select count(*)::int from cms.link_checks), 2, 'as the rows say');

select tests.ask('0', 'gone', 404);
select tests.release('labak', 2, 'building');
select tests.act_as_service();
select is_empty($$ select * from api.worker_begin_link_check() $$, 'a release that is only being built is not read');
select tests.act_as_owner();
select is(tests.store((select id from cms.releases where number = 2), '[]'), false, 'nor stored');
select tests.release('labak', 3);
select is(tests.ask('10 days', 'works', 200), null, 'a newer release was delivered: nothing is asked until it has been read');
select is(tests.store((select id from cms.releases where number = 3), tests.links('https://a.example/ c553', 'https://e.example/ c551')), true, 'read again');
select results_eq($$ select address, entry_ids, state from cms.link_checks order by address $$,
  $$ values ('https://a.example/', array[tests.entry('c553')], 'failing'), ('https://e.example/', array[tests.entry('c551')], 'unchecked') $$,
  'what left the site is gone without a request, what stayed keeps its state, and what came waits');
select is(tests.store((select id from cms.releases where number = 1), tests.links('https://b.example/ c552')), false, 'an older release never comes back over a newer one');
select is(tests.outcome($$ select api.worker_store_links(gen_random_uuid(), '[]') $$), 'false', 'no such release');
select is(tests.outcome($$ select api.worker_store_links(gen_random_uuid(), '{}') $$), '22023 p_release_id and p_links, an array, are required', 'a list is needed');
select tests.release('labak', 4);
select is(tests.store((select id from cms.releases where number = 4), '[]'), true, 'a release without a link');
select is_empty($$ select 1 from cms.link_checks $$, 'leaves nothing');

-- ---------------------------------------------------------------------------
-- 3. The claim.
insert into cms.feature_switches (feature, tenant_id) values ('link_check', tests.tenant('demo'));
select tests.release('labak', 5);
select tests.release('demo', 1);
select tests.store((select id from cms.releases where number = 5), tests.links('https://l1.example/ c551', 'https://l2.example/ c551', 'https://l3.example/ c551', 'https://l4.example/ c551'));
select tests.store((select id from cms.releases where tenant_id = tests.tenant('demo')), tests.links('https://d1.example/ c559', 'https://d2.example/ c559'));

select tests.act_as_service();
create temporary table held as select * from api.worker_claim_link(now());
select is((select count(*)::int from held), 1, 'one is given out');
select is_empty($$ select * from api.worker_claim_link(now()) $$, 'and no other while it is out, of any tenant');
select tests.act_as_owner();
update cms.link_checks set claimed_at = claimed_at - interval '6 minutes' where claimed_at is not null;
select tests.act_as_service();
select results_eq($$ select address from api.worker_claim_link(now()) $$, $$ select address from held $$, 'one whose result never came is given out again after five minutes');
select is((select api.worker_record_link(tenant_id, address, claimed_at - interval '6 minutes', 'gone', 404, now()) from held), null, 'and the late result changes nothing');
select is((select api.worker_record_link(tenant_id, address, claimed_at, 'works', 200, now()) from held), 'works', 'the one that has the claim is recorded');
select is((select api.worker_record_link(tenant_id, address, claimed_at, 'gone', 404, now()) from held), null, 'once');
select tests.act_as_owner();
create temporary table asked (n serial, address text);
do $$ begin for i in 1..5 loop insert into asked (address) select split_part(tests.ask(i * interval '1 minute', 'works', 200), ' ', 1); end loop; end $$;
select results_eq($$ select left(address, 9) || '…' from (select address, n from asked union all select address, 0 from held) x order by n $$,
  case when (select address from held) like 'https://d%' then $$ values ('https://d…'), ('https://l…'), ('https://d…'), ('https://l…'), ('https://l…'), ('https://l…') $$
       else $$ values ('https://l…'), ('https://d…'), ('https://l…'), ('https://d…'), ('https://l…'), ('https://l…') $$ end, 'the tenants take turns');
select is((select count(distinct address)::int from (select address from asked union all select address from held) x), 6, 'and each address was asked once');
select is(tests.ask('6 days', 'works', 200), null, 'nothing more for a week');
update cms.tenants set status = 'suspended' where slug = 'demo';
select matches(tests.ask('8 days', 'works', 200), '^https://l', 'then again');
select matches(tests.ask('8 days', 'works', 200) || tests.ask('8 days', 'works', 200) || tests.ask('8 days', 'works', 200), '^https://l.*https://l.*https://l', 'and again');
select is(tests.ask('8 days', 'works', 200), null, 'but nothing for a suspended tenant');
update cms.tenants set status = 'active' where slug = 'demo';
select matches(tests.ask('8 days', 'works', 200), '^https://d', 'until it is active');
select is(tests.outcome($$ select api.worker_claim_link(null) $$), '22023 p_now is required', 'a time is needed');
select is(tests.outcome($$ select api.worker_record_link(tests.tenant('demo'), 'x', now(), 'broken', 404, now()) $$), '22023 p_verdict must be works, gone or unclear', 'the state is the database''s to say');

-- ---------------------------------------------------------------------------
-- 4. The states. One address, from here on.
delete from cms.feature_switches where tenant_id = tests.tenant('demo');
create function tests.fresh(p_number int) returns void
language plpgsql set search_path = '' as $$
begin
  delete from cms.link_checks;
  perform tests.release('labak', p_number);
  perform tests.store((select id from cms.releases where tenant_id = tests.tenant('labak') and number = p_number), tests.links('https://x.example/ c551'));
end $$;

select tests.fresh(10);
select is(tests.ask('0', 'gone', 404), 'https://x.example/ failing', 'gone, once');
select is(tests.told('editor_labak'), '{}', 'is told to nobody');
select is(tests.ask('19 hours 59 minutes', 'gone', 404), null, 'and is not asked again within 20 hours');
select is(tests.ask('20 hours', 'gone', 410), 'https://x.example/ broken', 'gone again, 20 hours later, is broken');
select is(tests.told('editor_labak'), array['https://x.example/ broken'], 'and told');
select results_eq($$ select last_status, first_failed_at, broken_at, last_checked_at from cms.link_checks $$, $$ values (410, now(), now() + interval '20 hours', now() + interval '20 hours') $$, 'since when, and when it was last asked');
select is(tests.ask('7 days', 'gone', 404), null, 'then a week goes by');
select is(tests.ask('7 days 20 hours', 'gone', 404), 'https://x.example/ broken', 'it still is');
select is(tests.ask('14 days 20 hours', 'unclear', 503), 'https://x.example/ uncertain', 'an answer that says nothing of the page is uncertain, also of one that was broken');
select is(tests.told('editor_labak'), array['https://x.example/ uncertain'], 'and told as that');
select is(tests.ask('21 days 20 hours', 'gone', 404), 'https://x.example/ broken', 'gone again: broken at once, for it has not worked in between');
update cms.link_checks set first_failed_at = first_failed_at - interval '40 days', broken_at = broken_at - interval '40 days', last_checked_at = last_checked_at - interval '40 days';
select is(tests.ask('0', 'works', 200), 'https://x.example/ works', 'it works');
select is(tests.told('editor_labak'), array['https://x.example/ repaired'], 'and is said to be repaired');
update cms.link_checks set repaired_at = now() - interval '6 days 23 hours';
select is(tests.told('editor_labak'), array['https://x.example/ repaired'], 'for a week');
update cms.link_checks set repaired_at = now() - interval '7 days';
select is(tests.told('editor_labak'), '{}', 'and not after it');

select tests.fresh(11);
select is(tests.ask('0', 'gone', 404), 'https://x.example/ failing', 'gone once');
select is(tests.ask('20 hours', 'works', 200), 'https://x.example/ works', 'and then it works');
select is((select repaired_at from cms.link_checks), null, 'nobody was told that it was broken, so nobody is told that it was repaired');
select is(tests.ask('8 days', 'gone', 404), 'https://x.example/ failing', 'and the count begins anew');

select tests.fresh(12);
select tests.ask('0', 'gone', 404);
select tests.ask('20 hours', 'gone', 404);
select tests.ask('8 days', 'unclear');
select is(tests.ask('16 days', 'works', 200), 'https://x.example/ works', 'broken, then uncertain, then it works');
select isnt((select repaired_at from cms.link_checks), null, 'it was said to be broken, so it is said to be repaired');

select tests.fresh(13);
select is(tests.ask('0', 'unclear', null), 'https://x.example/ uncertain', 'uncertain from the start');
select is(tests.ask('8 days', 'unclear', 403), 'https://x.example/ uncertain', 'however often: never broken');
select is(tests.ask('16 days', 'unclear', 403), 'https://x.example/ uncertain', 'never');

-- The model, written apart from the function: from the whole history of answers to the state that should be told.
create function tests.model(p_verdicts text[], p_at timestamptz[], out state text, out repaired boolean)
language plpgsql set search_path = '' as $$
declare
  n int := pg_catalog.cardinality(p_verdicts);
  v_worked int := 0;
  v_broken_before boolean := false;
begin
  -- The last time it worked before the latest answer.
  for i in 1..n - 1 loop
    if p_verdicts[i] = 'works' then v_worked := i; end if;
  end loop;
  -- Whether it was called broken since: two answers `gone`, 20 hours or more between them.
  for i in v_worked + 1..n - 1 loop
    for j in i + 1..n - 1 loop
      if p_verdicts[i] = 'gone' and p_verdicts[j] = 'gone' and p_at[j] - p_at[i] >= interval '20 hours' then v_broken_before := true; end if;
    end loop;
  end loop;
  repaired := p_verdicts[n] = 'works' and v_broken_before;
  state := case p_verdicts[n] when 'works' then 'works' when 'unclear' then 'uncertain' else 'failing' end;
  if p_verdicts[n] = 'gone' then
    for i in v_worked + 1..n - 1 loop
      if p_verdicts[i] = 'gone' and p_at[n] - p_at[i] >= interval '20 hours' then state := 'broken'; end if;
    end loop;
  end if;
end $$;
create function tests.wrong_histories(p_histories int, p_length int) returns text[]
language plpgsql set search_path = '' as $$
declare
  v_verdicts text[]; v_at timestamptz[]; v_now timestamptz; v_state text; v_model record; v_row cms.link_checks; v_wrong text[] := '{}';
begin
  for h in 1..p_histories loop
    update cms.link_checks set state = 'unchecked', last_status = null, first_failed_at = null, broken_at = null, repaired_at = null, last_checked_at = null, claimed_at = null;
    v_verdicts := '{}'; v_at := '{}'; v_now := pg_catalog.now();
    for i in 1..p_length loop
      v_now := v_now + (array[interval '1 hour', interval '19 hours 59 minutes', interval '20 hours', interval '7 days'])[1 + pg_catalog.floor(pg_catalog.random() * 4)::int];
      v_verdicts := v_verdicts || (array['works', 'gone', 'gone', 'unclear'])[1 + pg_catalog.floor(pg_catalog.random() * 4)::int];
      v_at := v_at || v_now;
      update cms.link_checks set claimed_at = pg_catalog.now();
      select api.worker_record_link(c.tenant_id, c.address, c.claimed_at, v_verdicts[i], null, v_now) into v_state from cms.link_checks c;
      select * into v_model from tests.model(v_verdicts, v_at);
      select * into v_row from cms.link_checks;
      if v_state is distinct from v_model.state or v_row.state is distinct from v_state or (v_row.repaired_at is not distinct from v_now) <> v_model.repaired then
        v_wrong := v_wrong || (v_verdicts::text || ' ' || v_at::text || ' -> ' || v_state);
      end if;
    end loop;
  end loop;
  return v_wrong;
end $$;
select is(tests.wrong_histories(400, 8), '{}', '400 random histories are told as the rule says');

-- ---------------------------------------------------------------------------
-- 5. Who is told.
select tests.fresh(20);
select tests.ask('0', 'gone', 404);
select tests.ask('20 hours', 'gone', 404);
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select tenant_id, address, state, last_status, first_failed_at, entry_ids from api.link_list $$,
  $$ values (tests.tenant('labak'), 'https://x.example/', 'broken', 404, now(), array[tests.entry('c551')]) $$, 'its editor');
select results_eq($$ select tenant_id, last_checked_at from api.link_check_days $$,
  $$ values (tests.tenant('labak'), now() + interval '20 hours') $$, 'and since when all its links have been asked (20270104110000_share_card)');
select tests.act_as_owner();
insert into cms.link_checks (tenant_id, address, entry_ids) values (tests.tenant('labak'), 'https://unasked.example/', array[tests.entry('c551')]);
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select last_checked_at from api.link_check_days $$, $$ values (null::timestamptz) $$, 'no day while one is still to be asked');
select tests.act_as_owner();
update cms.link_checks set last_checked_at = now() - interval '3 days' where address = 'https://unasked.example/';
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select last_checked_at from api.link_check_days $$, $$ values (now() - interval '3 days') $$, 'and the oldest of the days, never the newest');
select tests.act_as_owner();
delete from cms.link_checks where address = 'https://unasked.example/';
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ update cms.link_checks set state = 'works' returning 1 $$), '42501 permission denied for table link_checks', 'who can''t change it');
select is(tests.outcome($$ delete from cms.link_checks returning 1 $$), '42501 permission denied for table link_checks', 'or delete it');
select tests.act_as_owner();
select is(tests.told('editor_demo'), '{}', 'not another tenant''s');
select is(tests.told('outsider'), '{}', 'nor one with no tenant');
select is((select reloptions from pg_catalog.pg_class where oid = 'api.link_check_days'::regclass), array['security_invoker=true'], 'the days read as whoever asks');
select set_eq($$ select r from unnest(array['anon', 'authenticated', 'service_role']) r where has_table_privilege(r, 'api.link_check_days', 'select') $$, array['authenticated'], 'for editors');
select tests.act_as(tests.persona('editor_demo'));
select is_empty($$ select 1 from api.link_check_days $$, 'another tenant''s editor hears no day');
select tests.act_as_owner();
select is(tests.told('platform_admin', 'aal2'), '{}', 'nor the platform''s admin');

-- ---------------------------------------------------------------------------
-- 6. Off again.
delete from cms.feature_switches;
select is(tests.told('editor_labak'), '{}', 'off: nothing is told, though the row is still there');
select tests.act_as(tests.persona('editor_labak'));
select is_empty($$ select 1 from api.link_check_days $$, 'off: nor when they were asked');
select tests.act_as_owner();
select is(tests.ask('30 days', 'works', 200), null, 'or asked');
select tests.act_as_service();
select is_empty($$ select * from api.worker_begin_link_check() $$, 'or read');
select tests.act_as_owner();
select is_empty($$ select 1 from cms.link_checks union all select 1 from cms.link_reads $$, 'and the next sweep forgets it');
insert into cms.feature_switches (feature) values ('link_check');
select tests.act_as_service();
select set_eq($$ select tenant_slug from api.worker_begin_link_check() $$, array['labak', 'demo'], 'on for all tenants: each is read from the start');
select tests.act_as_owner();

select * from finish();
rollback;
