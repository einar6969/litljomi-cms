-- supabase/tests/database/156_timed_publication.test.sql
-- „Birta“ at a chosen time (20270103100000_timed_publication.sql; decision 113; spec §4.3 to §4.6, §5.5, §6.1).
--   1. The catalog.
--   2. Setting, changing and cancelling: who may, and every refusal.
--   3. The lock: every way to change a draft, from the time being set until the request is decided.
--   4. Firing: what is asked for, by whom, and with a withdrawal that follows.
--   5. Entries that refer to each other.
--   6. service_role asks for no other version than the one a time was set for.
--   7. The rule, against a model written apart, over random orders of events.
--   8. The mail.
-- Time passes by tests.pass(), as in 153. labak has two editors, A (editor_labak) and B (outsider). Two sessions
-- at once are in apps/cms/src/privileged/worker/__tests__/schedules.integration.test.ts.
begin;
\ir _helpers.sql
select no_plan();

select tests.seed();
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider'));
insert into cms.entries (id, tenant_id, type, created_by)
select tests.entry(k), tests.tenant('labak'), 'news', tests.persona('editor_labak') from unnest(array['c561', 'c562', 'c563']) k;
insert into cms.entries (id, tenant_id, type, created_by) values (tests.entry('c569'), tests.tenant('demo'), 'news', tests.persona('editor_demo'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
select e.id, e.tenant_id, 1, '{"title": "x"}', 'x', e.created_by from cms.entries e;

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
create function tests.in_minutes(p int) returns timestamptz language sql stable set search_path = ''
as $$ select pg_catalog.now() + pg_catalog.make_interval(mins => p) $$;
grant execute on function tests.in_minutes(int) to anon, authenticated, service_role;
create function tests.pass(p_time interval) returns void
language plpgsql set search_path = '' as $$
begin
  update cms.entry_schedules set due_at = due_at - p_time, set_at = set_at - p_time;
  alter table cms.publish_requests disable trigger user;
  update cms.publish_requests set requested_at = requested_at - p_time, scheduled_for = scheduled_for - p_time;
  alter table cms.publish_requests enable trigger user;
end $$;
create function tests.version(p_key text) returns int language sql stable set search_path = ''
as $$ select d.version from cms.drafts d where d.entry_id = tests.entry(p_key) $$;
grant execute on function tests.version(text) to anon, authenticated, service_role;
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
create function tests.fire(p_limit int default 50) returns int
language plpgsql set search_path = '' as $$
declare n int;
begin
  perform tests.act_as_service();
  select count(*)::int into n from api.worker_fire_schedules(p_limit);
  perform tests.act_as_owner();
  return n;
end $$;
create function tests.publish(p_key text) returns void
language plpgsql set search_path = '' as $$
begin
  perform tests.act_as_owner();
  perform tests.pass('1 second');
  perform tests.act_as(tests.persona('editor_labak'));
  perform api.request_publish(tests.entry(p_key), tests.version(p_key));
  perform tests.act_as_owner();
  perform tests.work();
end $$;
-- A saves the draft at the version it has. The new version, or the refusal.
create function tests.save(p_key text) returns text
language plpgsql set search_path = '' as $$
begin
  return tests.outcome(pg_catalog.format($s$ select api.save_draft(%L, tests.version(%L), pg_catalog.jsonb_build_object('title', pg_catalog.gen_random_uuid()), 1, 'x', null) $s$, tests.entry(p_key), p_key));
end $$;
grant execute on function tests.save(text) to authenticated;
create function tests.waiting(p_key text) returns text language sql stable set search_path = ''
as $$ select coalesce(pg_catalog.string_agg(s.action, ',' order by s.action), '-') from cms.entry_schedules s where s.entry_id = tests.entry(p_key) $$;

-- ---------------------------------------------------------------------------
-- 1. The catalog.
select set_eq($$ select * from tests.column_privs('authenticated', 'cms.entry_schedules') $$,
  $$ values ('tenant_id', 'INSERT'), ('entry_id', 'INSERT'), ('action', 'INSERT'), ('due_at', 'INSERT'), ('draft_version', 'INSERT'),
            ('due_at', 'UPDATE'), ('set_by', 'UPDATE'), ('set_at', 'UPDATE'), ('draft_version', 'UPDATE') $$, 'authenticated: the version besides, never the account at an insert');
select is_empty($$ select * from tests.column_privs('service_role', 'cms.entry_schedules') $$, 'service_role sets and changes none');
select set_eq($$ select * from tests.column_privs('service_role', 'cms.publish_requests') where priv = 'INSERT' $$,
  $$ values ('tenant_id', 'INSERT'), ('entry_id', 'INSERT'), ('action', 'INSERT'), ('requested_by', 'INSERT'), ('scheduled_for', 'INSERT'), ('draft_version', 'INSERT') $$,
  'service_role: what a schedule''s request takes');
select set_eq($$ select p.proname::text, r from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace,
       unnest(array['anon', 'authenticated', 'service_role']) r
     where n.nspname in ('api', 'private') and has_function_privilege(r, p.oid, 'execute')
       and p.proname in ('schedule_publish', 'unschedule_publish', 'schedule_unpublish', 'worker_fire_schedules', 'editor_mail_publications_due',
                         'check_draft_unlocked', 'end_publish_schedule', 'end_schedule', 'check_scheduled_request') $$,
  $$ values ('schedule_publish', 'authenticated'), ('unschedule_publish', 'authenticated'), ('schedule_unpublish', 'authenticated'),
            ('worker_fire_schedules', 'service_role'), ('editor_mail_publications_due', 'service_role') $$, 'who may call them');
select is_empty($$ select p.proname from pg_catalog.pg_proc p
     where p.proname in ('schedule_publish', 'unschedule_publish', 'schedule_unpublish', 'worker_fire_schedules', 'editor_mail_publications_due',
                         'editor_mail_claim', 'check_draft_unlocked', 'end_publish_schedule', 'end_schedule', 'check_scheduled_request')
       and (p.prosecdef or p.proconfig is distinct from array['search_path=""']) $$, 'all SECURITY INVOKER, with search_path = ''''');
select is_empty($$ select 1 from cms.feature_switches where feature = 'scheduled_publishing' $$, 'the migration leaves it off');

-- ---------------------------------------------------------------------------
-- 2. Setting, changing, cancelling.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c561'), 1, tests.in_minutes(60)) $$), 'P0001 feature_off', 'off: nothing is set');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('scheduled_publishing', tests.tenant('labak')), ('scheduled_withdrawal', tests.tenant('labak'));
select tests.act_as(tests.persona('editor_labak'));
select is(api.schedule_publish(tests.entry('c561'), 1, tests.in_minutes(60)), date_trunc('minute', tests.in_minutes(60)), 'set, to the minute');
select results_eq($$ select entry_id, action, due_at, set_by, draft_version from api.entry_schedule_list $$,
  $$ values (tests.entry('c561'), 'publish', date_trunc('minute', tests.in_minutes(60)), tests.persona('editor_labak'), 1) $$, 'what the editors read');
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c562'), 2, tests.in_minutes(60)) $$), 'P0001 version_conflict', 'another version than the draft''s');
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c562'), 1, now()) $$), 'P0001 due_past', 'now is not later');
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c562'), 1, 'infinity') $$), 'P0001 due_far', 'nor for ever');
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c562'), null, now()) $$), '22023 p_expected_version and p_due_at are required', 'a version is needed');
select is(tests.outcome($$ insert into cms.entry_schedules (tenant_id, entry_id, action, due_at) values (tests.tenant('labak'), tests.entry('c562'), 'publish', now()) returning 1 $$),
  '23514 new row for relation "entry_schedules" violates check constraint "entry_schedules_version"', 'a publication names its version');
select api.request_publish(tests.entry('c562'), 1);
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c562'), 1, tests.in_minutes(60)) $$), 'P0001 in_flight', 'one is on its way');
select tests.act_as_owner();
select tests.work();
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c562'), 1, tests.in_minutes(60)) $$), 'P0001 no_changes', 'that version is on the site');
select api.trash_entry(tests.entry('c563'));
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c563'), 1, tests.in_minutes(60)) $$), 'P0001 trashed', 'in the trash');
select api.restore_entry(tests.entry('c563'));
select tests.act_as(tests.persona('outsider'));
select isnt(tests.outcome($$ select api.schedule_publish(tests.entry('c561'), 1, tests.in_minutes(90)) $$), null, 'another editor changes it');
select results_eq($$ select due_at, set_by from api.entry_schedule_list $$, $$ values (date_trunc('minute', tests.in_minutes(90)), tests.persona('outsider')) $$, 'and it is theirs');
select tests.act_as(tests.persona('editor_demo'));
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c561'), 1, tests.in_minutes(60)) $$), 'P0001 not_found', 'another tenant''s editor sets none');
select is(tests.outcome($$ select api.unschedule_publish(tests.entry('c561')) $$), 'P0001 not_found', 'nor cancels one');
select is_empty($$ select * from api.entry_schedule_list $$, 'nor sees one');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c561'), 1, tests.in_minutes(60)) $$), 'P0001 tenant_inactive', 'a suspended tenant sets none');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('labak');

-- With a withdrawal: the publication first.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c561'), tests.in_minutes(90)) $$), 'P0001 due_order', 'not to leave as it appears');
select isnt(api.schedule_unpublish(tests.entry('c561'), tests.in_minutes(120)), null, 'an entry not on the site yet can be given its end');
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c561'), 1, tests.in_minutes(120)) $$), 'P0001 due_order', 'nor to appear as it leaves');
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c563'), tests.in_minutes(120)) $$), 'P0001 not_published', 'one that nothing publishes can''t');
select is(api.unschedule_publish(tests.entry('c561')), true, 'cancelled');
select tests.act_as_owner();
select is(tests.waiting('c561'), '-', 'and the withdrawal that was to follow with it');
select tests.act_as(tests.persona('editor_labak'));
select is(api.unschedule_publish(tests.entry('c561')), false, 'then there is none to cancel');

-- ---------------------------------------------------------------------------
-- 3. The lock.
select is(tests.save('c561'), '2', 'nothing waits: a save goes through');
select isnt(api.schedule_publish(tests.entry('c561'), 2, tests.in_minutes(5)), null, 'set for version 2');
select is(tests.save('c561'), 'P0001 draft_locked', 'a save');
select is(tests.outcome($$ select api.save_draft_over(tests.entry('c561'), 2, '{"title": "y"}', 1, 'y', null, null) $$), 'P0001 draft_locked', 'a save over another''s');
select is(tests.outcome($$ update cms.drafts set title = 'z' where entry_id = tests.entry('c561') returning 1 $$), 'P0001 draft_locked', 'an update by the table');
select tests.act_as_service();
select is(tests.outcome($$ select api.admin_migrate_draft(tests.entry('c561'), 2, 1, '{"title": "y"}', 2, 'y', null, null) $$), 'P0001 draft_locked', 'the operator''s migration');
select tests.act_as_owner();
select is(tests.version('c561'), 2, 'and the draft is as it was');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save('c563'), '2', 'another entry is free');
select tests.act_as_owner();
select tests.pass('5 minutes');
select is(tests.fire(), 1, 'its time: the request is made');
select is(tests.waiting('c561'), '-', 'nothing waits any more');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save('c561'), 'P0001 draft_locked', 'undecided: still locked');
select tests.act_as_owner();
select tests.act_as_service();
select is((select (api.worker_claim_request(r.id)).status from cms.publish_requests r where r.status = 'pending'), 'validating', 'the worker has it');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save('c561'), 'P0001 draft_locked', 'being looked over: still locked');
select tests.act_as_service();
select is((select api.worker_commit_publish(r.id, 2, 1, 'Titill', null) from cms.publish_requests r where r.status = 'validating'), 'committed', 'published');
select tests.act_as_owner();
select results_eq($$ select v.draft_version, v.requested_by from cms.entries e join cms.revisions v on v.id = e.published_rev_id where e.id = tests.entry('c561') $$,
  $$ values (2, tests.persona('editor_labak')) $$, 'the version the time was set for, by whoever set it');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save('c561'), '3', 'decided: free again');
select isnt(api.schedule_unpublish(tests.entry('c561'), tests.in_minutes(30)), null, 'a withdrawal alone');
select is(tests.save('c561'), '4', 'locks nothing');
select is(api.request_publish(tests.entry('c561'), 4) is not null, true, 'nor a publication asked for by hand');
select is(tests.save('c561'), '5', 'while it is on its way');
select tests.act_as_owner();
select tests.work();
delete from cms.entry_schedules;

-- ---------------------------------------------------------------------------
-- 4. Firing. A change to an entry that is on the site, a withdrawal after it, and both overdue.
select tests.pass('1 minute');
select tests.act_as(tests.persona('editor_labak'));
select api.schedule_publish(tests.entry('c561'), 5, tests.in_minutes(5)), api.schedule_unpublish(tests.entry('c561'), tests.in_minutes(10));
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.pass('20 minutes');
select is(tests.fire(), 0, 'suspended: both wait');
update cms.tenants set status = 'active' where id = tests.tenant('labak');
select is(tests.fire(), 1, 'both due: one request');
select is(tests.waiting('c561'), 'unpublish', 'the publication''s');
select is(tests.fire(), 0, 'and nothing more until it is decided');
select tests.work();
select is((select published_draft_version from cms.entries where id = tests.entry('c561')), 5, 'published');
select is(tests.waiting('c561'), 'unpublish', 'the withdrawal was set for this, and stays');
select tests.pass('1 second');
select is(tests.fire(), 1, 'then the withdrawal');
select tests.work();
select is((select published_rev_id from cms.entries where id = tests.entry('c561')), null, 'and the entry is off the site');

-- Published by hand before its time: nothing waits, and the withdrawal stands.
select tests.act_as(tests.persona('editor_labak'));
select api.schedule_publish(tests.entry('c561'), 5, tests.in_minutes(5)), api.schedule_unpublish(tests.entry('c561'), tests.in_minutes(10));
select tests.act_as_owner();
select tests.publish('c561');
select is(tests.waiting('c561'), 'unpublish', 'published by hand: the publication has nothing left to do');
-- Taken down by hand while a change waits: the change goes with it, and what was to follow it.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save('c561'), '6', 'a change');
select api.schedule_publish(tests.entry('c561'), 6, tests.in_minutes(5));
select tests.act_as_owner();
select tests.pass('1 second');
select tests.act_as(tests.persona('editor_labak'));
select api.request_unpublish(tests.entry('c561'));
select tests.act_as_owner();
select tests.work();
select is(tests.waiting('c561'), '-', 'taken down meanwhile: neither is still to come');
-- The same before it was ever there: a publication by hand is on its way, and is taken back.
select tests.act_as(tests.persona('editor_labak'));
select api.schedule_publish(tests.entry('c561'), 6, tests.in_minutes(5));
select tests.act_as_owner();
select tests.pass('1 second');
select tests.act_as(tests.persona('editor_labak'));
select api.request_publish(tests.entry('c561'), 6);
select tests.act_as_owner();
select tests.pass('1 second');
select tests.act_as(tests.persona('editor_labak'));
select api.request_unpublish(tests.entry('c561'));
select tests.act_as_owner();
select tests.work();
select is(tests.waiting('c561'), '-', 'taken back before it was on the site: nothing publishes it later');
-- The trash ends both, and a restored entry is free.
select tests.act_as(tests.persona('editor_labak'));
select api.schedule_publish(tests.entry('c561'), 6, tests.in_minutes(5)), api.schedule_unpublish(tests.entry('c561'), tests.in_minutes(10));
select api.trash_entry(tests.entry('c561'));
select tests.act_as_owner();
select is(tests.waiting('c561'), '-', 'in the trash nothing waits');
select tests.act_as(tests.persona('editor_labak'));
select api.restore_entry(tests.entry('c561'));
select is(tests.save('c561'), '7', 'and the draft is free');

-- An editor who lost access publishes nothing.
select tests.act_as(tests.persona('outsider'));
select api.schedule_publish(tests.entry('c561'), 7, tests.in_minutes(5)), api.schedule_unpublish(tests.entry('c561'), tests.in_minutes(10));
select tests.act_as_owner();
select tests.pass('5 minutes');
delete from cms.memberships where user_id = tests.persona('outsider');
select is(tests.fire(), 1, 'the request is made');
select results_eq($$ select status, error ->> 'code' from cms.publish_requests where entry_id = tests.entry('c561') order by requested_at desc, id desc limit 1 $$,
  $$ values ('rejected', 'forbidden') $$, 'and refused as it is made');
select is((select published_rev_id from cms.entries where id = tests.entry('c561')), null, 'nothing is published');
select is(tests.waiting('c561'), '-', 'so there is nothing to take down either');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save('c561'), '8', 'and the draft is free');
select tests.act_as_owner();
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider'));

-- ---------------------------------------------------------------------------
-- 5. c561 refers to c563, which isn't on the site.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.save_draft(tests.entry('c561'), 8, pg_catalog.jsonb_build_object('title', 'x', 'person', pg_catalog.jsonb_build_object('_ref', tests.entry('c563'), '_kind', 'entry')), 1, 'x', null) $$), '9', 'a reference');
select isnt_empty($$ select 1 from cms.draft_refs where entry_id = tests.entry('c561') and target_entry_id = tests.entry('c563') $$, 'the fixture refers to it');
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c561'), 9, tests.in_minutes(6)) $$), 'P0001 reference_waits', 'what it refers to won''t be on the site');
select api.schedule_publish(tests.entry('c563'), 2, tests.in_minutes(7));
select is(tests.outcome($$ select api.schedule_publish(tests.entry('c561'), 9, tests.in_minutes(6)) $$), 'P0001 reference_waits', 'nor by then');
select api.schedule_publish(tests.entry('c563'), 2, tests.in_minutes(6));
select is(api.schedule_publish(tests.entry('c561'), 9, tests.in_minutes(6)), date_trunc('minute', tests.in_minutes(6)), 'both at the same time will do');
select tests.act_as_owner();
select tests.pass('6 minutes');
select is(tests.fire(), 1, 'both due: one');
select is(tests.waiting('c561') || ' ' || tests.waiting('c563'), 'publish -', 'the one referred to goes first');
select is(tests.fire(), 0, 'the other waits while that is undecided');
select tests.work();
select is(tests.fire(), 1, 'and then goes');
select tests.work();
select isnt((select published_rev_id from cms.entries where id = tests.entry('c561')), null, 'both are on the site');
-- Ten minutes at most.
select tests.pass('1 second');
select tests.act_as(tests.persona('editor_labak'));
select api.request_unpublish(tests.entry('c561'));
select tests.act_as_owner();
select tests.work();
select tests.pass('1 second');
select tests.act_as(tests.persona('editor_labak'));
select api.schedule_publish(tests.entry('c561'), 9, tests.in_minutes(5)), api.schedule_unpublish(tests.entry('c561'), tests.in_minutes(12));
select api.request_unpublish(tests.entry('c563'));
select tests.act_as_owner();
select tests.work();
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save('c563'), '3', 'a change to the one referred to');
select is(api.request_publish(tests.entry('c563'), 3) is not null, true, 'asked for by hand, and the worker away');
select tests.act_as_owner();
select tests.pass('5 minutes');
select is(tests.fire(), 0, 'it waits for it');
select tests.pass('9 minutes');
select is(tests.fire(), 0, 'and waits, though its withdrawal is due by now too');
select tests.pass('1 minute');
select is(tests.fire(), 1, 'ten minutes, and no longer');
select tests.act_as_service();
select is((select (api.worker_claim_request(r.id)).status from cms.publish_requests r where r.status = 'pending' and r.entry_id = tests.entry('c561')), 'validating', 'the worker is back');
select is((select api.worker_commit_publish(r.id, 9, 1, 'Titill', null) from cms.publish_requests r where r.status = 'validating'), 'failed_validation', 'and it is refused as any other whose reference isn''t there');
select tests.act_as_owner();
select is(tests.waiting('c561'), '-', 'and the withdrawal that was to follow goes with it');
select tests.work();
delete from cms.entry_schedules;

-- ---------------------------------------------------------------------------
-- 6. The secret key.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save('c562'), '2', 'a change');
select api.schedule_publish(tests.entry('c562'), 2, tests.in_minutes(5));
select tests.act_as_owner();
select tests.pass('5 minutes');
create function tests.ask(p_values text) returns text language sql set search_path = ''
as $$ select tests.outcome('insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, scheduled_for) values (' || p_values || ') returning draft_version') $$;
grant execute on function tests.ask(text) to service_role;
select tests.act_as_service();
select is(tests.ask($$ tests.tenant('labak'), tests.entry('c562'), 'publish', 1, tests.persona('editor_labak'), (select due_at from cms.entry_schedules) $$),
  '23514 publish_requests: no schedule asks for this', 'another version');
select is(tests.ask($$ tests.tenant('labak'), tests.entry('c562'), 'publish', 2, tests.persona('outsider'), (select due_at from cms.entry_schedules) $$),
  '23514 publish_requests: no schedule asks for this', 'another account');
select is(tests.ask($$ tests.tenant('labak'), tests.entry('c562'), 'unpublish', null, tests.persona('editor_labak'), (select due_at from cms.entry_schedules) $$),
  '23514 publish_requests: no schedule asks for this', 'another action');
select is(tests.ask($$ tests.tenant('labak'), tests.entry('c562'), 'publish', 2, tests.persona('editor_labak'), (select due_at from cms.entry_schedules) $$), '2', 'what the time was set for');
select tests.act_as_owner();
select tests.work();
delete from cms.entry_schedules;

-- ---------------------------------------------------------------------------
-- 7. The rule, against a model written apart. Random events on two entries: saving, publishing and withdrawing by hand,
-- setting, moving and cancelling both times, the trash and back, an editor losing and regaining access, time passing,
-- the sweep and the worker. After each: what is on the site and at which version, what waits, the draft's version,
-- and whether a save is let through.
create function tests.random_publications(p_rounds int, p_steps int) returns text
language plpgsql set search_path = '' as $$
declare
  keys constant text[] := array['c561', 'c562'];
  who constant text[] := array['editor_labak', 'outsider'];
  clock int; ver int[]; live int[]; trashed boolean[]; up int[]; up_by int[]; down int[]; down_by int[]; b_in boolean;
  -- What is undecided, the oldest first: {entry, action, version, who, 1 when a schedule made it}.
  queue jsonb; item jsonb; busy boolean; due_up boolean;
  got text; expected text; story text; event int; i int; w int; m int; k int; n int; ok boolean; fired int := 0; refused int := 0; ups int := 0;
begin
  for round in 1..p_rounds loop
    perform tests.act_as_owner();
    alter table cms.publish_requests disable trigger user;
    delete from cms.publish_requests where tenant_id = tests.tenant('labak');
    alter table cms.publish_requests enable trigger user;
    delete from cms.entry_schedules;
    update cms.entries set archived_at = null, published_rev_id = null, published_draft_version = null where tenant_id = tests.tenant('labak');
    update cms.drafts set data = '{"title": "x"}' where tenant_id = tests.tenant('labak');
    insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider')) on conflict do nothing;
    clock := 0; live := array[null, null]::int[]; up := live; up_by := live; down := live; down_by := live; trashed := array[false, false];
    ver := array[tests.version(keys[1]), tests.version(keys[2])]; b_in := true; queue := '[]'; story := '';
    for step in 1..p_steps loop
      perform tests.act_as_owner();
      alter table cms.publish_requests disable trigger user;
      update cms.publish_requests set requested_at = requested_at - interval '1 millisecond' where tenant_id = tests.tenant('labak');
      alter table cms.publish_requests enable trigger user;
      event := (array[0, 0, 0, 1, 2, 3, 3, 3, 3, 4, 5, 5, 6, 7, 8, 9, 9, 9, 10, 10, 11, 11, 11])[1 + pg_catalog.floor(pg_catalog.random() * 23)::int];
      i := 1 + pg_catalog.floor(pg_catalog.random() * 2)::int;
      w := 1 + pg_catalog.floor(pg_catalog.random() * 2)::int;
      m := (array[1, 2, 5, 30])[1 + pg_catalog.floor(pg_catalog.random() * 4)::int];
      story := story || ' ' || event || ':' || i || ':' || w || ':' || m;
      ok := w = 1 or b_in;
      busy := exists (select 1 from pg_catalog.jsonb_array_elements(queue) q where (q ->> 0)::int = i);
      perform tests.act_as(tests.persona(who[w]));

      if event = 0 then
        got := tests.outcome(pg_catalog.format($s$ select api.save_draft(%L, %s, pg_catalog.jsonb_build_object('title', pg_catalog.gen_random_uuid()), 1, 'x', null) $s$, tests.entry(keys[i]), ver[i]));
        if not ok then expected := 'P0001 not_found';
        elsif up[i] is not null or exists (select 1 from pg_catalog.jsonb_array_elements(queue) q where (q ->> 0)::int = i and q ->> 1 = 'publish' and (q ->> 4)::int = 1) then
          expected := 'P0001 draft_locked'; refused := refused + 1;
        else ver[i] := ver[i] + 1; expected := ver[i]::text; end if;
        if got <> expected then return pg_catalog.format('round %s step %s: a save answered %s, expected %s after%s', round, step, got, expected, story); end if;
      elsif event = 1 then
        got := tests.outcome(pg_catalog.format('select api.request_publish(%L, %s)', tests.entry(keys[i]), ver[i]));
        if (got !~ '^P0001') <> ok then return pg_catalog.format('round %s step %s: publish answered %s after%s', round, step, got, story); end if;
        if ok then queue := queue || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_array(i, 'publish', ver[i], w, 0)); end if;
      elsif event = 2 then
        got := tests.outcome(pg_catalog.format('select api.request_unpublish(%L)', tests.entry(keys[i])));
        ok := ok and (live[i] is not null or exists (select 1 from pg_catalog.jsonb_array_elements(queue) q where (q ->> 0)::int = i and q ->> 1 = 'publish'));
        if (got !~ '^P0001') <> ok then return pg_catalog.format('round %s step %s: unpublish answered %s after%s', round, step, got, story); end if;
        if ok then queue := queue || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_array(i, 'unpublish', null, w, 0)); end if;
      elsif event = 3 then
        got := tests.outcome(pg_catalog.format('select api.schedule_publish(%L, %s, tests.in_minutes(%s))', tests.entry(keys[i]), ver[i], m));
        ok := ok and not trashed[i] and not busy and live[i] is distinct from ver[i] and (down[i] is null or down[i] > clock + m);
        -- The transaction's time stands still while the clock runs: a time near it, to the minute, can be past already.
        if got = 'P0001 due_past' and pg_catalog.date_trunc('minute', tests.in_minutes(m)) <= pg_catalog.clock_timestamp() then null;
        else
          if (got !~ '^P0001') <> ok then return pg_catalog.format('round %s step %s: a publication''s time answered %s after%s', round, step, got, story); end if;
          if ok then up[i] := clock + m; up_by[i] := w; end if;
        end if;
      elsif event = 4 then
        got := tests.outcome(pg_catalog.format('select api.unschedule_publish(%L)', tests.entry(keys[i])));
        expected := case when not ok then 'P0001 not_found' when up[i] is null then 'false' else 'true' end;
        if got <> expected then return pg_catalog.format('round %s step %s: cancelling answered %s after%s', round, step, got, story); end if;
        if got = 'true' then
          up[i] := null; up_by[i] := null;
          if live[i] is null then down[i] := null; down_by[i] := null; end if;
        end if;
      elsif event = 5 then
        got := tests.outcome(pg_catalog.format('select api.schedule_unpublish(%L, tests.in_minutes(%s))', tests.entry(keys[i]), m));
        ok := ok and not trashed[i] and (live[i] is not null or up[i] is not null) and (up[i] is null or clock + m > up[i]);
        if got = 'P0001 due_past' and pg_catalog.date_trunc('minute', tests.in_minutes(m)) <= pg_catalog.clock_timestamp() then null;
        else
          if (got !~ '^P0001') <> ok then return pg_catalog.format('round %s step %s: a withdrawal''s time answered %s after%s', round, step, got, story); end if;
          if ok then down[i] := clock + m; down_by[i] := w; end if;
        end if;
      elsif event = 6 then
        got := tests.outcome(pg_catalog.format('select api.unschedule_unpublish(%L)', tests.entry(keys[i])));
        if got = 'true' then down[i] := null; down_by[i] := null; end if;
      elsif event = 7 then
        perform tests.act_as(tests.persona('editor_labak'));
        if trashed[i] then perform api.restore_entry(tests.entry(keys[i]));
        else
          perform api.trash_entry(tests.entry(keys[i]));
          up[i] := null; up_by[i] := null;
          if live[i] is null then down[i] := null; down_by[i] := null; end if;
        end if;
        trashed[i] := not trashed[i];
        select q ->> 1 into got from pg_catalog.jsonb_array_elements(queue) with ordinality as x (q, o) where (q ->> 0)::int = i order by o desc limit 1;
        if (live[i] is not null or exists (select 1 from pg_catalog.jsonb_array_elements(queue) q where (q ->> 0)::int = i and q ->> 1 = 'publish'))
           and got is distinct from 'unpublish' then
          queue := queue || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_array(i, 'unpublish', null, 1, 0));
        end if;
      elsif event = 8 and (m = 1 or not b_in) then
        perform tests.act_as_owner();
        if b_in then delete from cms.memberships where user_id = tests.persona('outsider');
        else insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider')); end if;
        b_in := not b_in;
      elsif event in (9, 10) then
        perform tests.act_as_owner();
        clock := clock + m;
        perform tests.pass(pg_catalog.make_interval(mins => m));
      end if;

      if event in (10, 11) then
        perform tests.act_as_owner();
        n := tests.fire();
        for k in 1..2 loop
          continue when exists (select 1 from pg_catalog.jsonb_array_elements(queue) q where (q ->> 0)::int = k);
          if up[k] <= clock then
            -- Set by somebody without access: refused as it is made.
            if up_by[k] = 1 or b_in then queue := queue || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_array(k, 'publish', ver[k], up_by[k], 1));
            elsif live[k] is null then down[k] := null; down_by[k] := null; end if;
            up[k] := null; up_by[k] := null; n := n - 1; fired := fired + 1;
          elsif down[k] <= clock then
            if live[k] is not null then
              if down_by[k] = 1 or b_in then queue := queue || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_array(k, 'unpublish', null, down_by[k], 1)); end if;
              n := n - 1;
            end if;
            down[k] := null; down_by[k] := null;
          end if;
        end loop;
        if n <> 0 then return pg_catalog.format('round %s step %s: fired %s too many after%s', round, step, n, story); end if;
      end if;
      if event = 11 and m > 1 then
        perform tests.act_as_owner();
        -- None is old enough for the claim to fail it: the time each was asked for is moved up, the order kept.
        alter table cms.publish_requests disable trigger user;
        update cms.publish_requests r set requested_at = pg_catalog.now() - interval '1 second' * (select count(*) from cms.publish_requests x where (x.requested_at, x.id) >= (r.requested_at, r.id)) where r.tenant_id = tests.tenant('labak');
        alter table cms.publish_requests enable trigger user;
        perform tests.work();
        while pg_catalog.jsonb_array_length(queue) > 0 loop
          item := queue -> 0; queue := queue - 0; k := (item ->> 0)::int;
          ok := (item ->> 3)::int = 1 or b_in;
          if item ->> 1 = 'publish' then
            if ok and not trashed[k] and (item ->> 2)::int = ver[k] and not exists (select 1 from pg_catalog.jsonb_array_elements(queue) q where (q ->> 0)::int = k) then
              live[k] := ver[k]; up[k] := null; up_by[k] := null; ups := ups + 1;
            elsif live[k] is null and up[k] is null
                  and not exists (select 1 from pg_catalog.jsonb_array_elements(queue) q where (q ->> 0)::int = k and q ->> 1 = 'publish') then
              down[k] := null; down_by[k] := null;
            end if;
          elsif ok then
            up[k] := null; up_by[k] := null; down[k] := null; down_by[k] := null;
            live[k] := null;
          end if;
        end loop;
      end if;

      perform tests.act_as_owner();
      select pg_catalog.string_agg(pg_catalog.format('%s v%s live=%s up=%s/%s down=%s/%s', keys[x], ver[x], live[x], up[x] - clock, who[up_by[x]], down[x] - clock, who[down_by[x]]), '; ' order by x)
        into expected from pg_catalog.generate_series(1, 2) x;
      select pg_catalog.string_agg(pg_catalog.format('%s v%s live=%s up=%s/%s down=%s/%s', keys[x], d.version, e.published_draft_version,
               pg_catalog.ceil(extract(epoch from u.due_at - pg_catalog.date_trunc('minute', pg_catalog.now())) / 60)::int, (select v from unnest(who) v where tests.persona(v) = u.set_by),
               pg_catalog.ceil(extract(epoch from s.due_at - pg_catalog.date_trunc('minute', pg_catalog.now())) / 60)::int, (select v from unnest(who) v where tests.persona(v) = s.set_by)), '; ' order by x)
        into got
      from pg_catalog.generate_series(1, 2) x
      join cms.entries e on e.id = tests.entry(keys[x])
      join cms.drafts d on d.entry_id = e.id
      left join cms.entry_schedules u on u.entry_id = e.id and u.action = 'publish'
      left join cms.entry_schedules s on s.entry_id = e.id and s.action = 'unpublish';
      if got <> expected then return pg_catalog.format('round %s step %s: got [%s], expected [%s] after%s', round, step, got, expected, story); end if;
      if exists (select 1 from cms.entry_schedules s where s.action = 'publish' and s.draft_version <> (select d.version from cms.drafts d where d.entry_id = s.entry_id)) then
        return pg_catalog.format('round %s step %s: a waiting version is not the draft''s after%s', round, step, story);
      end if;
    end loop;
  end loop;
  return case when fired >= 20 and refused >= 20 and ups >= 20 then 'ok' else pg_catalog.format('vacuous: %s fired, %s saves refused, %s published', fired, refused, ups) end;
end $$;
select is(tests.random_publications(40, 60), 'ok', 'the rule holds after every one of 2,400 random events');
select tests.act_as_owner();

-- ---------------------------------------------------------------------------
-- 8. The mail.
alter table cms.publish_requests disable trigger user;
delete from cms.publish_requests where tenant_id = tests.tenant('labak');
delete from cms.entry_schedules;
update cms.entries set archived_at = null, published_rev_id = null, published_draft_version = null where tenant_id = tests.tenant('labak');
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider')) on conflict do nothing;
create function tests.ended(p_status text, p_minutes int, p_scheduled boolean default true, p_by text default 'outsider') returns uuid
language sql set search_path = '' as $$
  insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, status, requested_at, scheduled_for, error)
  values (tests.tenant('labak'), tests.entry('c561'), 'publish', 1, tests.persona(p_by), p_status, tests.in_minutes(-p_minutes),
          case when p_scheduled then tests.in_minutes(-p_minutes) end, '{"code": "invalid_reference"}') returning id
$$;
create function tests.due() returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  perform tests.act_as_service();
  select count(*)::int into n from api.editor_mail_publications_due(pg_catalog.now(), 20);
  perform tests.act_as_owner();
  return n;
end $$;
savepoint clean;
select tests.ended('failed_validation', 5);
select is(tests.due(), 0, 'the mail switch is off: none');
insert into cms.feature_switches (feature, tenant_id) values ('publish_mail', tests.tenant('labak'));
select is(tests.due(), 1, 'one that was refused');
select tests.act_as_service();
select results_eq($$ select c ->> 'result', c ->> 'user_id', c ->> 'entry_title' from (select api.editor_mail_claim('publication_failed', (select id from cms.publish_requests where status = 'failed_validation'), now()) c) x $$,
  $$ values ('claimed', tests.persona('outsider')::text, 'x') $$, 'claimed, for whoever set it, with the draft''s title');
select is(api.editor_mail_claim('publication_failed', (select id from cms.publish_requests where status = 'failed_validation'), now()) ->> 'result', 'duplicate', 'once');
select tests.act_as_owner();
select is(tests.due(), 0, 'and due no more');
select tests.ended('failed', 1);
select is(tests.due(), 1, 'one that failed');
select tests.ended('committed', 0);
select is(tests.due(), 0, 'not once a newer request of the entry has gone');
rollback to clean;
insert into cms.feature_switches (feature, tenant_id) values ('publish_mail', tests.tenant('labak'));
select tests.ended('failed_validation', 5, false);
select is(tests.due(), 0, 'one asked for by hand is on the editor''s own screen');
rollback to clean;
insert into cms.feature_switches (feature, tenant_id) values ('publish_mail', tests.tenant('labak'));
select tests.ended('rejected', 5);
select is(tests.due(), 0, 'one that was rejected is the operator''s to know of');
rollback to clean;
insert into cms.feature_switches (feature, tenant_id) values ('publish_mail', tests.tenant('labak'));
select tests.ended('failed_validation', 190);
select is(tests.due(), 0, 'nor one of long ago');
rollback to clean;
insert into cms.feature_switches (feature, tenant_id) values ('publish_mail', tests.tenant('labak'));
select tests.ended('failed_validation', 5);
delete from cms.memberships where user_id = tests.persona('outsider');
select is(tests.due(), 0, 'nor to somebody without access');
select tests.act_as_service();
select is(api.editor_mail_claim('publication_failed', (select id from cms.publish_requests where status = 'failed_validation'), now()) ->> 'result', 'not_member', 'at the claim either');

select * from finish();
rollback;
