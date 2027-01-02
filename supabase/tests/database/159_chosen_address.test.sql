-- supabase/tests/database/159_chosen_address.test.sql
-- An address chosen before the first publication (20270106100000_chosen_address.sql; decision 122.6;
-- docs/plans/chosen-address.md; spec §4.3, §4.5, §4.6, §6.1).
--   1. The catalog.
--   2. Choosing, changing, giving up; what a save's set_slug finds; the audit.
--   3. Who may, and for which entry: another tenant, no session, the worker, a suspended tenant.
--   4. While a publication is set or on its way.
--   5. After the first publication, for every writer.
--   6. The trash.
--   7. What an editor reads.
-- Random orders of events, through the code the pages use, are in
-- apps/cms/src/privileged/worker/__tests__/chosen-address.integration.test.ts.
begin;
\ir _helpers.sql
select no_plan();

select tests.seed();
insert into cms.entries (id, tenant_id, type, slug, created_by)
select tests.entry(k), tests.tenant('labak'), 'news', s, tests.persona('editor_labak')
from (values ('c591', 'eitt'), ('c592', 'tvo'), ('c593', 'thrju'), ('c594', null)) v (k, s);
insert into cms.entries (id, tenant_id, type, slug, created_by) values (tests.entry('c599'), tests.tenant('demo'), 'news', 'demo', tests.persona('editor_demo'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
select e.id, e.tenant_id, 1, '{"title": "x"}', 'x', e.created_by from cms.entries e;
insert into cms.feature_switches (feature, tenant_id) values ('scheduled_publishing', tests.tenant('labak'));

create function tests.outcome(p_sql text) returns text
language plpgsql set search_path = '' as $$
declare v text;
begin
  execute p_sql into v;
  return coalesce(v, 'null');
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;
grant execute on function tests.outcome(text) to anon, authenticated, service_role;
-- api.choose_slug as the caller: '' where it went through, else the refusal.
create function tests.choose(p_key text, p_slug text, p_chosen boolean default true) returns text language sql set search_path = ''
as $$ select tests.outcome(pg_catalog.format('select api.choose_slug(%L, %L, %L)', tests.entry(p_key), p_slug, p_chosen)) $$;
create function tests.save_slug(p_key text, p_slug text) returns text language sql set search_path = ''
as $$ select tests.outcome(pg_catalog.format('select api.set_slug(%L, %L)', tests.entry(p_key), p_slug)) $$;
create function tests.address(p_key text) returns text language sql stable set search_path = ''
as $$ select coalesce(e.slug, '-') || case when e.slug_chosen then ' chosen' else '' end from cms.entries e where e.id = tests.entry(p_key) $$;
create function tests.named(p_user uuid) returns text language sql set search_path = ''
as $$ select case p_user when tests.persona('editor_labak') then 'A' when tests.persona('outsider') then 'B' end $$;
grant execute on function tests.choose(text, text, boolean), tests.save_slug(text, text), tests.address(text) to anon, authenticated, service_role;
create function tests.changes(p_key text) returns bigint language sql stable set search_path = ''
as $$ select count(*) from cms.audit_log a where a.target_id = tests.entry(p_key) and a.action = 'entry.slug_changed' $$;
create function tests.work() returns void
language plpgsql set search_path = '' as $$
declare r record;
begin
  perform tests.act_as_service();
  for r in select p.id, p.action, p.draft_version from cms.publish_requests p where p.status = 'pending' order by p.requested_at, p.id loop
    continue when (api.worker_claim_request(r.id)).status <> 'validating';
    if r.action = 'publish' then perform api.worker_commit_publish(r.id, r.draft_version, 1, 'Titill', null);
    else perform api.worker_commit_unpublish(r.id); end if;
  end loop;
  perform tests.act_as_owner();
end $$;

-- ---------------------------------------------------------------------------
-- 1. The catalog.
select col_type_is('cms', 'entries', 'slug_chosen', 'boolean', 'entries.slug_chosen');
select col_not_null('cms', 'entries', 'slug_chosen', 'never unknown');
select is_empty($$ select 1 from cms.entries where slug_chosen $$, 'every entry starts automatic');
select set_eq($$ select r, priv from unnest(array['authenticated', 'service_role']) r, tests.column_privs(r, 'cms.entries') p (col, priv) where col = 'slug_chosen' $$,
  $$ values ('authenticated', 'UPDATE') $$, 'an editor may update it, through the functions; nobody gives it at an insert, and the worker never writes it');
select set_eq($$ select p.proname::text, r from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace,
       unnest(array['anon', 'authenticated', 'service_role']) r
     where n.nspname in ('api', 'private') and has_function_privilege(r, p.oid, 'execute')
       and p.proname in ('choose_slug', 'set_slug', 'entries_clear_choice', 'entries_check_address', 'audit_entry_choice') $$,
  $$ values ('choose_slug', 'authenticated'), ('set_slug', 'authenticated') $$, 'who may call them');
select is_empty($$ select p.proname from pg_catalog.pg_proc p
     where p.proname in ('choose_slug', 'set_slug', 'entries_clear_choice', 'entries_check_address', 'audit_entry_choice', 'entry_detail_by_id')
       and (p.prosecdef or p.proconfig is distinct from array['search_path=""']) $$, 'all SECURITY INVOKER, with search_path = ''''');

-- ---------------------------------------------------------------------------
-- 2. Choosing, changing, giving up.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save_slug('c591', 'eitt-nytt'), '', 'an automatic address follows, as before');
select is(tests.choose('c591', 'valin'), '', 'chosen');
select is(tests.address('c591'), 'valin chosen', 'and it says so');
select is(tests.save_slug('c591', 'nytt-heiti'), 'P0001 slug_chosen', 'a save changes it no more');
select is(tests.save_slug('c591', 'tvo'), 'P0001 slug_chosen', 'and is told so before it is told that an address is taken');
select is(tests.save_slug('c591', null), 'P0001 slug_chosen', 'nor clears it');
select is(tests.choose('c591', 'tvo'), 'P0001 slug_taken', 'another entry has it');
select is(tests.address('c591') || ' / ' || tests.address('c592'), 'valin chosen / tvo', 'and neither changed');
select is(tests.choose('c591', 'Ný slóð'), '23514 new row for relation "entries" violates check constraint "entries_slug_check"', 'the format holds');
select is(tests.choose('c591', repeat('a', 201)), '23514 new row for relation "entries" violates check constraint "entries_slug_length"', 'and the length');
select is(tests.choose('c591', null), '22023 p_slug is required to choose an address', 'no address is no choice');
select is(tests.choose('c591', 'x', null), '22023 p_chosen is required', 'it is one or the other');
select is(tests.choose('c591', 'onnur'), '', 'another choice');
select is(tests.choose('c591', 'eitt', false), '', 'given up');
select is(tests.address('c591'), 'eitt', 'automatic at once, at the address given');
select is(tests.save_slug('c591', 'eitt-enn'), '', 'and it follows again');
select is(tests.choose('c591', 'tvo', false), 'P0001 slug_taken', 'giving up takes no other entry''s either');
select is(tests.choose('c594', 'fjogur'), '', 'an entry without an address can be given one');
select is(tests.choose('c594', null, false), '', 'and lose it, where its title gives none');
select is(tests.address('c594'), '-', 'as one nobody chose for');
select tests.act_as_owner();
select results_eq($$ select a.actor_id, a.details from cms.audit_log a where a.target_id = tests.entry('c591') and a.action = 'entry.slug_changed' order by a.id $$,
  $$ values (tests.persona('editor_labak'), '{"from": "eitt", "to": "eitt-nytt"}'::jsonb), (tests.persona('editor_labak'), '{"from": "eitt-nytt", "to": "valin"}'),
            (tests.persona('editor_labak'), '{"from": "valin", "to": "onnur"}'), (tests.persona('editor_labak'), '{"from": "onnur", "to": "eitt"}'),
            (tests.persona('editor_labak'), '{"from": "eitt", "to": "eitt-enn"}') $$, 'each change of the address is in the log, with who made it');
create function tests.choices(p_key text) returns text language sql stable set search_path = ''
as $$ select pg_catalog.string_agg(pg_catalog.substr(a.action, 12) || ':' || coalesce(a.details ->> 'slug', '-') || ':' || coalesce(tests.named(a.actor_id), 'nobody'), ' ' order by a.id)
      from cms.audit_log a where a.target_id = tests.entry(p_key) and a.action in ('entry.slug_chosen', 'entry.slug_given_up') $$;
select is(tests.choices('c591'), 'chosen:valin:A given_up:eitt:A', 'and that it was chosen and given up, with who did; another choice of a chosen one is a change of the address alone');
-- By a colleague, so that the log tells the two apart. Choosing what it has, and giving up at the same address, change no slug.
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider'));
select tests.act_as(tests.persona('outsider'));
select is(tests.choose('c591', 'eitt-enn'), '', 'the address it has can be chosen');
select is(tests.choose('c591', 'eitt-enn'), '', 'again, which changes nothing');
select is(tests.choose('c591', 'eitt-enn', false), '', 'given up at the same address');
select is(tests.choose('c591', 'eitt-enn'), '', 'and chosen');
select tests.act_as_owner();
select is(tests.address('c591') || ' ' || tests.changes('c591'), 'eitt-enn chosen 5', 'then it stays, and no address changed');
select is(tests.choices('c591'), 'chosen:valin:A given_up:eitt:A chosen:eitt-enn:B given_up:eitt-enn:B chosen:eitt-enn:B', 'and the log says who made it stay, each time');
delete from cms.memberships where user_id = tests.persona('outsider');
select is(tests.outcome($$ update cms.entries set slug_chosen = true where id = tests.entry('c594') returning slug_chosen $$), 'false', 'an entry without an address has none chosen, whoever writes');
select is(tests.outcome($$ insert into cms.entries (tenant_id, type, created_by, slug_chosen) values (tests.tenant('labak'), 'news', tests.persona('editor_labak'), true) returning 1 $$),
  '23514 new row for relation "entries" violates check constraint "entries_chosen_slug"', 'at an insert either');

-- A new entry, and so a copy, which is made by the same function, starts automatic.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ insert into cms.entries (tenant_id, type, slug, slug_chosen) values (tests.tenant('labak'), 'news', 'a', true) returning 1 $$), '42501 permission denied for table entries', 'no editor makes an entry with one chosen');

-- ---------------------------------------------------------------------------
-- 3. Who may.
select is(tests.choose('c599', 'labak'), 'P0001 not_found', 'another tenant''s entry is not there');
select is(tests.choose('c599', null, false), 'P0001 not_found', 'to give up either');
select tests.act_as(tests.persona('editor_demo'));
select is(tests.choose('c591', 'demo-tok'), 'P0001 not_found', 'nor the other way around');
select tests.act_as(tests.persona('outsider'));
select is(tests.choose('c591', 'utan'), 'P0001 not_found', 'nor for somebody in no tenant');
select tests.act_as_anon();
select is(tests.choose('c591', 'enginn'), '42501 permission denied for schema api', 'no session: nothing');
select tests.act_as_service();
select is(tests.choose('c591', 'thjonn'), '42501 permission denied for function choose_slug', 'nor the worker');
select is(tests.outcome($$ update cms.entries set slug_chosen = false where id = tests.entry('c591') returning 1 $$), '42501 permission denied for table entries', 'which can''t write the mark');
select tests.act_as_owner();
select is(tests.address('c591') || ' / ' || tests.address('c599'), 'eitt-enn chosen / demo', 'nothing of it changed anything');

-- ---------------------------------------------------------------------------
-- 4. While a publication is set or on its way.
select tests.act_as(tests.persona('editor_labak'));
select isnt(tests.outcome($$ select api.schedule_publish(tests.entry('c591'), 1, now() + interval '1 hour') $$), null, 'a time is set');
select is(tests.choose('c591', 'seinna'), 'P0001 draft_locked', 'then no address is chosen');
select is(tests.choose('c591', 'eitt', false), 'P0001 draft_locked', 'nor given up');
select is(tests.choose('c591', 'eitt-enn', false), 'P0001 draft_locked', 'though the address would stay');
select is(tests.choose('c591', 'eitt-enn'), 'P0001 draft_locked', 'nor is the one there is chosen again');
select is(tests.choose('c591', 'tvo'), 'P0001 draft_locked', 'and that is said before that an address is taken');
select isnt(tests.outcome($$ select api.schedule_publish(tests.entry('c592'), 1, now() + interval '1 hour') $$), null, 'another, whose address is automatic');
select is(tests.save_slug('c592', 'faerist'), 'P0001 draft_locked', 'which stands still too');
select is(tests.choose('c592', 'tvo'), 'P0001 draft_locked', 'and can''t be made a chosen one');
select tests.act_as_owner();
select is(tests.outcome($$ update cms.entries set slug = 'eigandi' where id = tests.entry('c592') returning 1 $$), 'P0001 draft_locked', 'whoever writes');
update cms.entry_schedules set due_at = due_at - interval '2 hours', set_at = set_at - interval '2 hours' where entry_id = tests.entry('c592');
select tests.act_as_service();
select is((select count(*)::int from api.worker_fire_schedules(10)), 1, 'its time comes');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.choose('c592', 'of-seint'), 'P0001 in_flight', 'the request made of it is undecided: still locked, and there is nothing left to cancel');
select is(tests.save_slug('c592', 'of-seint'), 'P0001 draft_locked', 'for a save too');
select is(api.unschedule_publish(tests.entry('c591')), true, 'the first is cancelled');
select is(tests.choose('c591', 'aftur'), '', 'and its address is free to choose');
select isnt(api.request_publish(tests.entry('c593'), 1), null, 'one asked for by hand');
select is(tests.choose('c593', 'medan'), 'P0001 in_flight', 'not while it is undecided');
select is(tests.choose('c593', 'thrju', false), 'P0001 in_flight', 'nor given up');
select tests.act_as_owner();
select tests.work();

-- ---------------------------------------------------------------------------
-- 5. After the first publication.
select isnt((select first_published_at from cms.entries where id = tests.entry('c593')), null, 'published');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.choose('c593', 'eftir'), 'P0001 slug_locked', 'no address is chosen');
select is(tests.choose('c593', 'aftur'), 'P0001 slug_locked', 'and that is said before that it is taken');
select is(tests.choose('c593', 'thrju'), 'P0001 slug_locked', 'nor is the one it has');
select is(tests.choose('c593', 'thrju', false), 'P0001 slug_locked', 'nor given up');
select isnt(api.request_publish(tests.entry('c591'), 1), null, 'one with a chosen address');
select tests.act_as_owner();
select tests.work();
select is(tests.address('c591'), 'aftur chosen', 'is published at it');
select is(tests.outcome($$ update cms.entries set slug_chosen = false where id = tests.entry('c591') returning 1 $$), 'P0001 slug_locked', 'and that it was chosen stays, for the owner too');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save_slug('c591', 'x'), 'P0001 slug_locked', 'a save finds it locked, as any');
-- The newest request wins, and time stands still in a transaction.
select tests.act_as_owner();
alter table cms.publish_requests disable trigger user;
update cms.publish_requests set requested_at = requested_at - interval '1 minute';
alter table cms.publish_requests enable trigger user;
select tests.act_as(tests.persona('editor_labak'));
select isnt(api.request_unpublish(tests.entry('c591')), null, 'taken off the site');
select tests.act_as_owner();
select tests.work();
select is((select published_rev_id from cms.entries where id = tests.entry('c591')), null, 'it is off');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.choose('c591', 'nu-ma'), 'P0001 slug_locked', 'and still locked');

-- ---------------------------------------------------------------------------
-- 6. The trash.
select tests.act_as_owner();
insert into cms.entries (id, tenant_id, type, slug, created_by)
select tests.entry(k), tests.tenant('labak'), 'news', s, tests.persona('editor_labak') from (values ('c595', 'fimm'), ('c596', 'sex')) v (k, s);
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
select tests.entry(k), tests.tenant('labak'), 1, '{"title": "x"}', 'x', tests.persona('editor_labak') from unnest(array['c595', 'c596']) k;
select tests.act_as(tests.persona('editor_labak'));
select is(tests.choose('c595', 'geymd'), '', 'chosen');
select is(api.trash_entry(tests.entry('c595')) ->> 'result', 'trashed', 'put in the trash');
select is(tests.choose('c595', 'i-korfu'), 'P0001 trashed', 'no address is chosen there');
select is(tests.choose('c595', 'fimm', false), 'P0001 trashed', 'nor given up');
select api.restore_entry(tests.entry('c595'));
select is(tests.address('c595'), 'geymd chosen', 'it comes back with its address');
select is(api.trash_entry(tests.entry('c595')) ->> 'result', 'trashed', 'again');
select is(tests.choose('c596', 'geymd'), '', 'another entry takes the address, which is free');
select api.restore_entry(tests.entry('c595'));
select is(tests.address('c595') || ' / ' || tests.address('c596'), '- / geymd chosen', 'the restored one has none and is automatic again; the other keeps its own');
select is(tests.save_slug('c595', 'fimm'), '', 'its next save gives it one');
select tests.act_as_owner();
select is(tests.choices('c595'), 'chosen:geymd:A given_up:-:A', 'and the log says that the restore took the choice');
select tests.act_as(tests.persona('editor_labak'));

-- ---------------------------------------------------------------------------
-- 7. What an editor reads.
select is(api.entry_detail_by_id(tests.entry('c596')) -> 'slug_chosen', 'true'::jsonb, 'that it was chosen');
select is(api.entry_detail_by_id(tests.entry('c595')) -> 'slug_chosen', 'false'::jsonb, 'or not');
select set_eq($$ select jsonb_object_keys(api.entry_detail_by_id(tests.entry('c596'))) $$,
  $$ select a.attname::text from pg_attribute a where a.attrelid = 'api.entry_detail'::regclass and a.attnum > 0 and not a.attisdropped
     union all values ('data'), ('singleton'), ('slug_chosen') $$, 'beside what it answered before');

select * from finish();
rollback;
