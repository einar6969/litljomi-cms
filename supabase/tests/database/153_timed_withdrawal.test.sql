-- supabase/tests/database/153_timed_withdrawal.test.sql
-- „Taka af vef“ at a chosen time (20270102100000_timed_withdrawal.sql; decision 118; spec §4.3 to §4.6, §6.1).
--   1. The catalog: grants, policies, triggers and grantees.
--   2. Setting, changing and cancelling: who may, and every refusal.
--   3. Firing: only what is due, once, in the name of whoever set it; what ends a wait without a request.
--   4. service_role makes no request that no schedule asks for.
--   5. The rule, against a model of it written apart, over random orders of events.
--   6. The mail: when a withdrawal calls for one, and that it is the state the editors see.
--
-- now() is one time throughout a transaction, so time passes by tests.pass(): what is stored moves back.
-- A schedule is set to the minute, so one set N minutes from now is due after N whole minutes, never before.
--
-- Fixtures (owner context): labak has two editors, A (editor_labak) and B (outsider, given a membership here).
-- Entries c531 to c533 are labak's, c539 demo's. Each has a draft at version 1.
begin;
\ir _helpers.sql
select no_plan();

select tests.seed();
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider'));
insert into cms.entries (id, tenant_id, type, created_by)
select tests.entry(k), tests.tenant('labak'), 'news', tests.persona('editor_labak') from unnest(array['c531', 'c532', 'c533']) k;
insert into cms.entries (id, tenant_id, type, created_by) values (tests.entry('c539'), tests.tenant('demo'), 'news', tests.persona('editor_demo'));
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

-- Time passes. Owner context.
create function tests.pass(p_time interval) returns void
language plpgsql set search_path = '' as $$
begin
  update cms.entry_schedules set due_at = due_at - p_time, set_at = set_at - p_time;
  alter table cms.publish_requests disable trigger user;
  update cms.publish_requests set requested_at = requested_at - p_time, scheduled_for = scheduled_for - p_time;
  alter table cms.publish_requests enable trigger user;
end $$;
-- The worker takes every pending request, the oldest first, and commits it. Owner context, before and after.
create function tests.work() returns void
language plpgsql set search_path = '' as $$
declare r record;
begin
  perform tests.act_as_service();
  for r in select p.id, p.action from cms.publish_requests p where p.status = 'pending' order by p.requested_at, p.id loop
    -- One asked for more than an hour ago is failed at the claim (§6.3).
    continue when (api.worker_claim_request(r.id)).status <> 'validating';
    if r.action = 'publish' then perform api.worker_commit_publish(r.id, 1, 1, 'Titill', null);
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
-- An editor publishes an entry, and it goes through.
create function tests.publish(p_key text, p_by text default 'editor_labak') returns void
language plpgsql set search_path = '' as $$
begin
  perform tests.act_as_owner();
  perform tests.pass('1 second');
  perform tests.act_as(tests.persona(p_by));
  perform api.request_publish(tests.entry(p_key), 1);
  perform tests.act_as_owner();
  perform tests.work();
end $$;

-- ---------------------------------------------------------------------------
-- 1. The catalog.
select columns_are('cms', 'entry_schedules', array['tenant_id', 'entry_id', 'action', 'due_at', 'set_by', 'set_at', 'draft_version'], 'no state is stored: a row waits');
select table_privs_are('cms', 'entry_schedules', 'authenticated', array['SELECT', 'DELETE'], 'authenticated: read and cancel');
select table_privs_are('cms', 'entry_schedules', 'service_role', array['SELECT', 'DELETE'], 'service_role: read and delete, never set or change');
select table_privs_are('cms', 'entry_schedules', 'anon', array[]::text[], 'anon: nothing');
select set_eq($$ select * from tests.column_privs('authenticated', 'cms.entry_schedules') $$,
  $$ values ('tenant_id', 'INSERT'), ('entry_id', 'INSERT'), ('action', 'INSERT'), ('due_at', 'INSERT'), ('draft_version', 'INSERT'),
            ('due_at', 'UPDATE'), ('set_by', 'UPDATE'), ('set_at', 'UPDATE'), ('draft_version', 'UPDATE') $$, 'authenticated: the column grants, no account inserted');
select is_empty($$ select * from tests.column_privs('service_role', 'cms.entry_schedules') $$, 'service_role: no column grant');
select set_eq($$ select policyname::text, cmd, roles::text from pg_catalog.pg_policies where schemaname = 'cms' and tablename = 'entry_schedules' $$,
  $$ values ('entry_schedules_select_member', 'SELECT', '{authenticated}'), ('entry_schedules_insert_member', 'INSERT', '{authenticated}'),
            ('entry_schedules_update_member', 'UPDATE', '{authenticated}'), ('entry_schedules_delete_member', 'DELETE', '{authenticated}') $$, 'members only, and nothing for the console');
select triggers_are('cms', 'entry_schedules', array['entry_schedules_force_actor', 'entry_schedules_check_actor'], 'whose it is, is the session''s');
select set_eq($$ select p.proname::text, r from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace,
       unnest(array['anon', 'authenticated', 'service_role']) r
     where n.nspname = 'api' and has_function_privilege(r, p.oid, 'execute')
       and p.proname in ('schedule_unpublish', 'unschedule_unpublish', 'worker_fire_schedules', 'editor_mail_withdrawals_due') $$,
  $$ values ('schedule_unpublish', 'authenticated'), ('unschedule_unpublish', 'authenticated'),
            ('worker_fire_schedules', 'service_role'), ('editor_mail_withdrawals_due', 'service_role') $$, 'who may call them');
select is_empty($$ select p.proname from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where p.proname in ('schedule_unpublish', 'unschedule_unpublish', 'worker_fire_schedules', 'editor_mail_withdrawals_due', 'editor_mail_claim', 'end_schedule', 'check_scheduled_request')
       and (p.prosecdef or p.proconfig is distinct from array['search_path=""']) $$, 'all SECURITY INVOKER, with search_path = ''''');
select is_empty($$ select 1 from cms.feature_switches where feature = 'scheduled_withdrawal' $$, 'the migration leaves it off');

-- ---------------------------------------------------------------------------
-- 2. Setting, changing, cancelling.
select tests.publish('c531');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(60)) $$), 'P0001 feature_off', 'off: nothing is set');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('scheduled_withdrawal', tests.tenant('demo'));
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(60)) $$), 'P0001 feature_off', 'on for another tenant: still nothing');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('scheduled_withdrawal', tests.tenant('labak'));

select tests.act_as(tests.persona('editor_labak'));
select is(api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(60)), date_trunc('minute', tests.in_minutes(60)), 'set, to the minute');
select results_eq($$ select entry_id, action, due_at, set_by from api.entry_schedule_list $$,
  $$ values (tests.entry('c531'), 'unpublish', date_trunc('minute', tests.in_minutes(60)), tests.persona('editor_labak')) $$, 'what the editors read');
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c532'), tests.in_minutes(60)) $$), 'P0001 not_published', 'not on the site');
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c531'), now()) $$), 'P0001 due_past', 'now is not later');
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c531'), now() - interval '1 day') $$), 'P0001 due_past', 'nor yesterday');
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c531'), now() + interval '6 years') $$), 'P0001 due_far', 'a slip of the year');
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c531'), 'infinity') $$), 'P0001 due_far', 'nor for ever');
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c531'), null) $$), '22023 p_due_at is required', 'a time is needed');
select is((select due_at from api.entry_schedule_list), date_trunc('minute', tests.in_minutes(60)), 'a refusal changes nothing');
select is(tests.outcome($$ insert into cms.entry_schedules (tenant_id, entry_id, due_at, set_by) values (tests.tenant('labak'), tests.entry('c532'), now(), tests.persona('outsider')) returning 1 $$),
  '42501 permission denied for table entry_schedules', 'nobody sets one in another''s name');

select tests.act_as(tests.persona('outsider'));
select isnt(tests.outcome($$ select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(90)) $$), null, 'another editor changes it');
select results_eq($$ select due_at, set_by from api.entry_schedule_list $$,
  $$ values (date_trunc('minute', tests.in_minutes(90)), tests.persona('outsider')) $$, 'one waits, and it is theirs now');

select tests.act_as(tests.persona('editor_demo'));
select is_empty($$ select * from api.entry_schedule_list $$, 'another tenant''s editor sees none');
select is_empty($$ select * from cms.entry_schedules $$, 'by the table neither');
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(60)) $$), 'P0001 not_found', 'nor sets one');
select is(tests.outcome($$ select api.unschedule_unpublish(tests.entry('c531')) $$), 'P0001 not_found', 'nor cancels one');
select is(tests.outcome($$ insert into cms.entry_schedules (tenant_id, entry_id, due_at) values (tests.tenant('labak'), tests.entry('c532'), now()) returning 1 $$),
  '42501 new row violates row-level security policy for table "entry_schedules"', 'by the table neither');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is_empty($$ select * from cms.entry_schedules $$, 'the console has no way in');
select tests.act_as_anon();
select is(tests.outcome($$ select 1 from api.entry_schedule_list $$), '42501 permission denied for schema api', 'anon none');

select tests.act_as(tests.persona('editor_labak'));
select is(api.unschedule_unpublish(tests.entry('c531')), true, 'cancelled, whoever set it');
select is(api.unschedule_unpublish(tests.entry('c531')), false, 'and then there is none to cancel');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(60)) $$), 'P0001 tenant_inactive', 'a suspended tenant sets none');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('labak');

-- ---------------------------------------------------------------------------
-- 3. Firing.
select tests.act_as(tests.persona('outsider'));
select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(5));
select tests.act_as_owner();
select is(tests.fire(), 0, 'not before its time');
select tests.pass('4 minutes');
select is(tests.fire(), 0, 'nor a minute before');
select tests.pass('1 minute');
select is(tests.fire(), 1, 'at its time, one request');
select results_eq($$ select action, status, requested_by, scheduled_for <= now(), draft_version from cms.publish_requests where scheduled_for is not null $$,
  $$ values ('unpublish', 'pending', tests.persona('outsider'), true, null::int) $$, 'an ordinary withdrawal, by whoever set the time');
select is_empty($$ select * from cms.entry_schedules $$, 'and nothing waits any more');
select is(tests.fire(), 0, 'it fires once');
select tests.work();
select is((select published_rev_id from cms.entries where id = tests.entry('c531')), null, 'the entry is off the site');
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select entry_id, action, status from api.scheduled_request_list $$, $$ values (tests.entry('c531'), 'unpublish', 'committed') $$, 'the history can say it was set beforehand');
select tests.act_as(tests.persona('editor_demo'));
select is_empty($$ select * from api.scheduled_request_list $$, 'to its own editors');
select tests.act_as_owner();
select results_eq($$ select actor_id from cms.audit_log where target_id = (select id from cms.publish_requests where scheduled_for is not null) and action = 'publish_request.created' $$,
  $$ values (tests.persona('outsider')) $$, 'the audit log names them too');

-- An editor who lost access withdraws nothing, and it shows.
select tests.publish('c531');
select tests.act_as(tests.persona('outsider'));
select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(5));
select tests.act_as_owner();
select tests.pass('5 minutes');
delete from cms.memberships where user_id = tests.persona('outsider');
select is(tests.fire(), 1, 'their request is made');
select results_eq($$ select status, error ->> 'code' from cms.publish_requests where entry_id = tests.entry('c531') order by requested_at desc, id limit 1 $$,
  $$ values ('rejected', 'forbidden') $$, 'and refused as it is made: it is never on its way');
select isnt((select published_rev_id from cms.entries where id = tests.entry('c531')), null, 'the entry stands');
select tests.pass('1 second');
select tests.act_as(tests.persona('editor_labak'));
select api.trash_entry(tests.entry('c531'));
select tests.act_as_owner();
select tests.work();
select is((select published_rev_id from cms.entries where id = tests.entry('c531')), null, 'so a colleague''s trashing just after asks for its own withdrawal');
select tests.act_as(tests.persona('editor_labak'));
select api.restore_entry(tests.entry('c531'));
select tests.act_as_owner();
select tests.publish('c531');
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider'));

-- And their time cancels nobody's publication: it waits until that is decided, and is refused then.
select tests.act_as(tests.persona('outsider'));
select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(5));
select tests.act_as_owner();
select tests.pass('5 minutes');
delete from cms.memberships where user_id = tests.persona('outsider');
select tests.act_as(tests.persona('editor_labak'));
select api.request_publish(tests.entry('c531'), 1);
select tests.act_as_owner();
select is(tests.fire(), 0, 'a publication on its way: the time waits');
select tests.work();
select results_eq($$ select action, status from cms.publish_requests where entry_id = tests.entry('c531') order by requested_at desc, id desc limit 1 $$,
  $$ values ('publish', 'committed') $$, 'the publication goes through');
select tests.pass('1 minute');
select is(tests.fire(), 1, 'and then their request is made');
select isnt((select published_rev_id from cms.entries where id = tests.entry('c531')), null, 'and refused: the entry stands');
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider'));

-- A withdrawal by hand that is refused takes no waiting time with it.
select tests.act_as(tests.persona('editor_labak'));
select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(5));
select tests.act_as_owner();
select tests.pass('5 minutes');
select tests.act_as(tests.persona('outsider'));
select api.request_unpublish(tests.entry('c531'));
select tests.act_as_owner();
delete from cms.memberships where user_id = tests.persona('outsider');
select is(tests.fire(), 0, 'a withdrawal on its way: the time waits');
select tests.work();
select is(tests.fire(), 1, 'that one was refused: the time''s own request is made');
select tests.pass('1 second');
select tests.work();
select is((select published_rev_id from cms.entries where id = tests.entry('c531')), null, 'and the entry leaves the site');
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider'));
select tests.publish('c531');

-- A suspended tenant's waits, and goes when it is active again.
select tests.act_as(tests.persona('editor_labak'));
select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(5));
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.pass('3 days');
select is(tests.fire(), 0, 'suspended: it waits');
update cms.tenants set status = 'active' where id = tests.tenant('labak');
-- The switch off again: what waits still goes.
delete from cms.feature_switches where feature = 'scheduled_withdrawal' and tenant_id = tests.tenant('labak');
select is(tests.fire(), 1, 'active again, and the switch off: a withdrawal is never dropped for being late');
select tests.work();
insert into cms.feature_switches (feature, tenant_id) values ('scheduled_withdrawal', tests.tenant('labak'));

-- Taken off the site before its time: the wait ends, and a later publication is left alone.
select tests.publish('c531');
select tests.act_as(tests.persona('editor_labak'));
select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(5));
select tests.act_as_owner();
select tests.pass('1 second'); -- two requests of one transaction would share a time
select tests.act_as(tests.persona('editor_labak'));
select api.request_unpublish(tests.entry('c531'));
select tests.act_as_owner();
select isnt_empty($$ select 1 from cms.entry_schedules $$, 'asked for, not carried out yet: it still waits');
select tests.work();
select is_empty($$ select 1 from cms.entry_schedules $$, 'off the site: nothing waits');
select tests.publish('c531');
select tests.pass('10 minutes');
select is(tests.fire(), 0, 'and the new publication stands');

-- Deleted for good: the wait goes with the entry.
select tests.act_as(tests.persona('editor_labak'));
select api.schedule_unpublish(tests.entry('c531'), tests.in_minutes(5));
select tests.act_as_owner();
savepoint gone;
alter table cms.revisions disable trigger user;
delete from cms.publish_requests where entry_id = tests.entry('c531');
update cms.entries set published_rev_id = null where id = tests.entry('c531');
insert into cms.entry_schedules (tenant_id, entry_id, due_at, set_by) values (tests.tenant('labak'), tests.entry('c531'), now(), tests.persona('editor_labak'));
delete from cms.entries where id = tests.entry('c531');
select is_empty($$ select 1 from cms.entry_schedules $$, 'the row goes with its entry');
rollback to gone;

-- The tenants in turn, and the bound.
select tests.publish('c532'); select tests.publish('c533');
insert into cms.entry_schedules (tenant_id, entry_id, due_at, set_by) values
  (tests.tenant('labak'), tests.entry('c532'), now() - interval '3 minutes', tests.persona('editor_labak')),
  (tests.tenant('labak'), tests.entry('c533'), now() - interval '2 minutes', tests.persona('editor_labak'));
select tests.publish('c539', 'editor_demo');
insert into cms.entry_schedules (tenant_id, entry_id, due_at, set_by) values (tests.tenant('demo'), tests.entry('c539'), now() - interval '1 minute', tests.persona('editor_demo'));
select is(tests.fire(2), 2, 'two at most');
select set_eq($$ select entry_id from cms.publish_requests where scheduled_for is not null and status = 'pending' $$,
  $$ values (tests.entry('c532')), (tests.entry('c539')) $$, 'one from each tenant, though the other''s next was due before');
select is(tests.fire(0), 1, 'the bound is never less than one');
select tests.work();
-- Three a tenant, as many as the worker takes in one: a request it doesn't take within the hour fails, a row waits.
delete from cms.entry_schedules;
insert into cms.entries (tenant_id, type, created_by) select tests.tenant('labak'), 'news', tests.persona('editor_labak') from pg_catalog.generate_series(1, 5);
insert into cms.entry_schedules (tenant_id, entry_id, due_at, set_by)
  select e.tenant_id, e.id, now() - interval '1 minute', tests.persona('editor_labak') from cms.entries e
  where e.tenant_id = tests.tenant('labak') and e.type = 'news' and e.published_rev_id is null and not exists (select 1 from cms.publish_requests r where r.entry_id = e.id) order by e.created_at desc limit 5;
select is((select count(*)::int from cms.entry_schedules), 5, 'five due in one tenant');
select tests.fire(200);
select is((select count(*)::int from cms.entry_schedules), 2, 'three are seen to, the rest wait');
delete from cms.entry_schedules;

-- ---------------------------------------------------------------------------
-- 4. The secret key makes no request that no schedule asks for.
select tests.publish('c531');
delete from cms.entry_schedules;
insert into cms.entry_schedules (tenant_id, entry_id, due_at, set_by) values (tests.tenant('labak'), tests.entry('c531'), tests.in_minutes(30), tests.persona('editor_labak'));
create function tests.ask(p_values text) returns text language sql set search_path = ''
as $$ select tests.outcome('insert into cms.publish_requests (tenant_id, entry_id, action, requested_by, scheduled_for) values (' || p_values || ') returning action') $$;
grant execute on function tests.ask(text) to service_role, authenticated;
select tests.act_as_service();
select is(tests.ask($$ tests.tenant('labak'), tests.entry('c531'), 'unpublish', tests.persona('editor_labak'), (select due_at from cms.entry_schedules) $$),
  '23514 publish_requests: no schedule asks for this', 'not before its time, by the database''s clock');
select tests.act_as_owner();
select tests.pass('30 minutes');
select tests.act_as_service();
select is(tests.ask($$ tests.tenant('labak'), tests.entry('c531'), 'unpublish', tests.persona('outsider'), (select due_at from cms.entry_schedules) $$),
  '23514 publish_requests: no schedule asks for this', 'not in another''s name');
select is(tests.ask($$ tests.tenant('labak'), tests.entry('c531'), 'publish', tests.persona('editor_labak'), (select due_at from cms.entry_schedules) $$),
  '23514 publish_requests: no schedule asks for this', 'not another action');
select is(tests.ask($$ tests.tenant('labak'), tests.entry('c532'), 'unpublish', tests.persona('editor_labak'), (select due_at from cms.entry_schedules) $$),
  '23514 publish_requests: no schedule asks for this', 'not another entry');
select is(tests.ask($$ tests.tenant('labak'), tests.entry('c531'), 'unpublish', tests.persona('editor_labak'), null $$),
  '23514 publish_requests: no schedule asks for this', 'not without a time');
select is(tests.outcome($$ insert into cms.entry_schedules (tenant_id, entry_id, due_at) values (tests.tenant('labak'), tests.entry('c532'), now()) returning 1 $$),
  '42501 permission denied for table entry_schedules', 'and it can make no schedule');
select is(tests.outcome($$ update cms.entry_schedules set due_at = now() returning 1 $$), '42501 permission denied for table entry_schedules', 'nor bring one forward');
select is(tests.ask($$ tests.tenant('labak'), tests.entry('c531'), 'unpublish', tests.persona('editor_labak'), (select due_at from cms.entry_schedules) $$),
  'unpublish', 'what the schedule asks for, it may');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.ask($$ tests.tenant('labak'), tests.entry('c531'), 'unpublish', tests.persona('editor_labak'), now() $$),
  '42501 permission denied for table publish_requests', 'an editor marks no request as one a schedule made');
select tests.act_as_owner();
delete from cms.entry_schedules;
select tests.work();

-- ---------------------------------------------------------------------------
-- 5. The rule, against a model written apart. Random events on three entries: publishing, withdrawing, setting a
-- time, changing and cancelling it, the trash and back, an editor losing and regaining access, the tenant suspended
-- and active, time passing, the sweep's firing, and the worker carrying out what is pending. After each, what is on
-- the site, what waits and whose it is, and how many requests schedules made, are what the model says.
create function tests.random_schedules(p_rounds int, p_steps int) returns text
language plpgsql set search_path = '' as $$
declare
  keys constant text[] := array['c531', 'c532', 'c533'];
  who constant text[] := array['editor_labak', 'outsider'];
  clock int; live boolean[]; trashed boolean[]; due int[]; due_by int[]; b_in boolean; active boolean; made int;
  -- What is pending, the oldest first: 'e<entry>a<p|u><who>@<the clock then>'.
  queue text[]; item text; n int; k int; w int; last_of text; got text; expected text; story text;
  event int; i int; m int; allowed boolean; fired int := 0; on_site int := 0;
begin
  for round in 1..p_rounds loop
    perform tests.act_as_owner();
    alter table cms.publish_requests disable trigger user;
    delete from cms.publish_requests where tenant_id = tests.tenant('labak');
    alter table cms.publish_requests enable trigger user;
    update cms.entries set archived_at = null, published_rev_id = null, published_draft_version = null where tenant_id = tests.tenant('labak');
    delete from cms.entry_schedules;
    update cms.tenants set status = 'active' where id = tests.tenant('labak');
    insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider')) on conflict do nothing;
    clock := 0; live := array[false, false, false]; trashed := live; due := array[null, null, null]::int[]; due_by := due;
    b_in := true; active := true; made := 0; queue := '{}'; story := '';
    for step in 1..p_steps loop
      perform tests.act_as_owner();
      -- Two requests of one transaction would share a time.
      alter table cms.publish_requests disable trigger user;
      update cms.publish_requests set requested_at = requested_at - interval '1 millisecond' where tenant_id = tests.tenant('labak');
      alter table cms.publish_requests enable trigger user;
      -- Times are set and pass often, access and the tenant change seldom, so that much of it reaches the firing.
      event := (array[0, 0, 1, 2, 3, 4, 4, 5, 5, 6, 6, 7, 8, 9, 10, 11, 11, 12, 12, 12, 13, 14, 14, 15])[1 + pg_catalog.floor(pg_catalog.random() * 24)::int];
      i := 1 + pg_catalog.floor(pg_catalog.random() * 3)::int;
      w := 1 + pg_catalog.floor(pg_catalog.random() * 2)::int;
      m := (array[1, 2, 5, 30])[1 + pg_catalog.floor(pg_catalog.random() * 4)::int];
      story := story || ' ' || event || ':' || i || ':' || w || ':' || m;
      last_of := (select pg_catalog.substr(q, 4, 1) from unnest(queue) with ordinality as x (q, o) where q like 'e' || i || '%' order by o desc limit 1);
      allowed := active and (w = 1 or b_in);

      if event <= 2 then
        perform tests.act_as(tests.persona(who[w]));
        got := tests.outcome(pg_catalog.format('select api.request_publish(%L, 1)', tests.entry(keys[i])));
        if (got !~ '^P0001') <> allowed then return pg_catalog.format('round %s step %s: publish answered %s after%s', round, step, got, story); end if;
        if allowed then queue := queue || pg_catalog.format('e%sap%s@%s', i, w, clock); end if;
      elsif event = 3 then
        perform tests.act_as(tests.persona(who[w]));
        got := tests.outcome(pg_catalog.format('select api.request_unpublish(%L)', tests.entry(keys[i])));
        -- Asked for by hand, it is refused at the commit in a suspended tenant, not before.
        allowed := (w = 1 or b_in) and (live[i] or exists (select 1 from unnest(queue) q where q like 'e' || i || 'ap%'));
        if (got !~ '^P0001') <> allowed then return pg_catalog.format('round %s step %s: unpublish answered %s after%s', round, step, got, story); end if;
        if allowed then queue := queue || pg_catalog.format('e%sau%s@%s', i, w, clock); end if;
      elsif event in (4, 5, 6) then
        perform tests.act_as(tests.persona(who[w]));
        got := tests.outcome(pg_catalog.format('select api.schedule_unpublish(%L, tests.in_minutes(%s))', tests.entry(keys[i]), m));
        allowed := allowed and live[i] and not trashed[i];
        -- Set one minute from now, to the minute, it can be past already by the clock.
        if m = 1 and got = 'P0001 due_past' then null;
        else
          if (got !~ '^P0001') <> allowed then return pg_catalog.format('round %s step %s: a time answered %s after%s', round, step, got, story); end if;
          if allowed then due[i] := clock + m; due_by[i] := w; end if;
        end if;
      elsif event = 7 then
        perform tests.act_as(tests.persona(who[w]));
        got := tests.outcome(pg_catalog.format('select api.unschedule_unpublish(%L)', tests.entry(keys[i])));
        expected := case when w = 2 and not b_in then 'P0001 not_found' when due[i] is null then 'false' else 'true' end;
        if got <> expected then return pg_catalog.format('round %s step %s: cancelling answered %s, expected %s after%s', round, step, got, expected, story); end if;
        if got = 'true' then due[i] := null; due_by[i] := null; end if;
      elsif event = 8 and active then
        perform tests.act_as(tests.persona('editor_labak'));
        if trashed[i] then perform api.restore_entry(tests.entry(keys[i])); else perform api.trash_entry(tests.entry(keys[i])); end if;
        trashed[i] := not trashed[i];
        if (live[i] or exists (select 1 from unnest(queue) q where q like 'e' || i || 'ap%')) and last_of is distinct from 'u' then
          queue := queue || pg_catalog.format('e%sau1@%s', i, clock);
        end if;
      elsif event = 9 and (m = 1 or not b_in) then
        if b_in then delete from cms.memberships where user_id = tests.persona('outsider');
        else insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider')); end if;
        b_in := not b_in;
      elsif event = 10 and m = 1 or not active and event in (11, 13) then
        active := not active;
        update cms.tenants set status = case when active then 'active' else 'suspended' end where id = tests.tenant('labak');
      elsif event in (11, 12) then
        clock := clock + m;
        perform tests.pass(pg_catalog.make_interval(mins => m));
      end if;
      -- The sweep, as it is: what is due is fired, and then what is pending is carried out. At times it stops between.
      if event in (12, 13, 14, 15) then
        n := tests.fire();
        for k in 1..3 loop
          if active and due[k] <= clock then
            -- While anything of the entry is undecided its time waits.
            continue when exists (select 1 from unnest(queue) q where q like 'e' || k || '%');
            if live[k] then
              -- Set by somebody without access: refused as it is made, and never in the queue.
              if due_by[k] = 1 or b_in then queue := queue || pg_catalog.format('e%sau%s@%s', k, due_by[k], clock); end if;
              made := made + 1; n := n - 1; fired := fired + 1;
            end if;
            due[k] := null; due_by[k] := null;
          end if;
        end loop;
        if n <> 0 then return pg_catalog.format('round %s step %s: fired %s too many after%s', round, step, n, story); end if;
      end if;
      if event in (14, 15) then
        perform tests.work();
        while pg_catalog.cardinality(queue) > 0 loop
          item := queue[1]; queue := queue[2:]; k := pg_catalog.substr(item, 2, 1)::int; w := pg_catalog.substr(item, 5, 1)::int;
          allowed := active and (w = 1 or b_in) and clock - pg_catalog.split_part(item, '@', 2)::int < 60;
          if item like '%ap%' then
            -- Only the entry's newest request publishes, and never what is in the trash.
            if allowed and not trashed[k] and not exists (select 1 from unnest(queue) q where q like 'e' || k || '%') then live[k] := true; end if;
          elsif allowed then
            if live[k] then due[k] := null; due_by[k] := null; end if;
            live[k] := false;
          end if;
        end loop;
      end if;

      perform tests.act_as_owner();
      select pg_catalog.string_agg(pg_catalog.format('%s live=%s due=%s by=%s', keys[x], live[x], coalesce((due[x] - clock)::text, '-'), coalesce(who[due_by[x]], '-')), '; ' order by x) || ' made=' || made
        into expected from pg_catalog.generate_series(1, 3) x;
      select pg_catalog.string_agg(pg_catalog.format('%s live=%s due=%s by=%s', keys[x], e.published_rev_id is not null,
               coalesce(pg_catalog.ceil(extract(epoch from s.due_at - pg_catalog.date_trunc('minute', pg_catalog.now())) / 60)::int::text, '-'),
               coalesce((select v from unnest(who) v where tests.persona(v) = s.set_by), '-')), '; ' order by x)
             || ' made=' || (select count(*) from cms.publish_requests r where r.scheduled_for is not null and r.tenant_id = tests.tenant('labak'))
        into got
      from pg_catalog.generate_series(1, 3) x
      join cms.entries e on e.id = tests.entry(keys[x])
      left join cms.entry_schedules s on s.entry_id = e.id;
      if got <> expected then
        return pg_catalog.format('round %s step %s: got [%s], expected [%s] after%s', round, step, got, expected, story);
      end if;
      if live[1] or live[2] or live[3] then on_site := on_site + 1; end if;
    end loop;
  end loop;
  return case when fired >= 8 and on_site > p_rounds then 'ok' else pg_catalog.format('vacuous: %s fired', fired) end;
end $$;
select is(tests.random_schedules(30, 60), 'ok', 'the rule holds after every one of 1,800 random events');
select tests.act_as_owner();

-- ---------------------------------------------------------------------------
-- 6. The mail. tests.withdrawn(age, status) leaves c531 withdrawn by a schedule's request made `age` minutes ago,
-- carried by release 1, delivered to labak's one site; tests.site() says what that site's delivery holds.
delete from cms.publish_requests where tenant_id = tests.tenant('labak');
delete from cms.entry_schedules;
update cms.tenants set status = 'active' where id = tests.tenant('labak');
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider')) on conflict do nothing;
update cms.entries set archived_at = null where tenant_id = tests.tenant('labak');
insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active) values
  ('00000000-0000-4000-8000-000000005c01', tests.tenant('labak'), 'https://a.example.is', 'https://a.example.is/api', gen_random_uuid(), true);
insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at) values
  ('00000000-0000-4000-8000-00000000b901', tests.tenant('labak'), 1, 'delivered', 'x', now() - interval '90 minutes', now() - interval '89 minutes');
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status) values
  ('00000000-0000-4000-8000-00000000b901', '00000000-0000-4000-8000-000000005c01', tests.tenant('labak'), 'ok', 1, now(), 'ok');
alter table cms.publish_requests disable trigger user;
insert into cms.publish_requests (id, tenant_id, entry_id, action, requested_by, requested_at, status, release_id, scheduled_for) values
  ('00000000-0000-4000-8000-00000000e901', tests.tenant('labak'), tests.entry('c531'), 'unpublish', tests.persona('outsider'),
   now() - interval '90 minutes', 'committed', '00000000-0000-4000-8000-00000000b901', now() - interval '90 minutes');
insert into cms.revisions (tenant_id, entry_id, draft_version, schema_version, data, title, requested_by, committed_at) values
  (tests.tenant('labak'), tests.entry('c531'), 1, 1, '{}', 'Fyrri', tests.persona('outsider'), now() - interval '3 hours'),
  (tests.tenant('labak'), tests.entry('c531'), 1, 1, '{}', 'Tilkynning', tests.persona('outsider'), now() + interval '1 second');
-- After a change by the owner, what is due; and all of it undone.
create function tests.due(p_sql text default 'select 1', p_later int default 0) returns text
language plpgsql set search_path = '' as $$
declare v text;
begin
  perform tests.act_as_owner();
  execute p_sql;
  perform tests.act_as_service();
  select pg_catalog.string_agg(d.outcome, ' ') into v from api.editor_mail_withdrawals_due(tests.in_minutes(p_later)) d;
  raise exception using errcode = 'ZZ001', message = coalesce(v, 'none');
exception when sqlstate 'ZZ001' then
  perform tests.act_as_owner();
  return sqlerrm;
end $$;
-- What the editors read of the entry at the same time.
create function tests.seen(p_sql text) returns text
language plpgsql set search_path = '' as $$
declare v text;
begin
  perform tests.act_as_owner();
  execute p_sql;
  perform tests.act_as(tests.persona('editor_labak'));
  select pg_catalog.format('%s live %s of %s', p.status, p.sites_live_ok, p.site_count) into v
  from api.publication_status p where p.entry_id = tests.entry('c531');
  raise exception using errcode = 'ZZ001', message = coalesce(v, 'none');
exception when sqlstate 'ZZ001' then
  perform tests.act_as_owner();
  return sqlerrm;
end $$;
create function tests.site(p_live text, p_error text default 'null') returns text language sql immutable set search_path = ''
as $$ select pg_catalog.format('update cms.site_deliveries set live_status = %L, last_error = %s where release_id = %L', p_live, p_error, '00000000-0000-4000-8000-00000000b901') $$;

select is(tests.due(tests.site('not_confirmed')), 'none', 'the switch off: no mail');
insert into cms.feature_switches (feature, tenant_id) values ('publish_mail', tests.tenant('labak'));
create temporary table states (what text, change text, mail text, seen text) on commit drop;
insert into states values
  ('confirmed by its live check', tests.site('ok'), 'none', 'committed live 1 of 1'),
  ('the site never confirmed', tests.site('not_confirmed'), 'unconfirmed', 'committed live 0 of 1'),
  ('listed as seen gone, beside something else that failed', tests.site('not_confirmed', $$jsonb_build_object('withdrawn', jsonb_build_array(tests.entry('c531')))$$), 'none', 'committed live 1 of 1'),
  ('another entry seen gone, not this', tests.site('not_confirmed', $$jsonb_build_object('withdrawn', jsonb_build_array(tests.entry('c532')))$$), 'unconfirmed', 'committed live 0 of 1'),
  ('still checked past the hour', tests.site('ok', $$jsonb_build_object('withdrawals', jsonb_build_array(jsonb_build_object('entryId', tests.entry('c531'))))$$), 'unconfirmed', 'committed live 0 of 1'),
  ('a last_error of another shape', tests.site('ok', $$'"x"'::jsonb$$), 'none', 'committed live 1 of 1'),
  ('no delivery recorded', 'delete from cms.site_deliveries', 'unconfirmed', 'committed live 0 of 1'),
  ('no release was built', 'update cms.publish_requests set release_id = null', 'unconfirmed', 'committed live 0 of 1'),
  ('no site to leave', 'update cms.sites set active = false', 'none', 'committed live 0 of 0'),
  ('it failed', $$update cms.publish_requests set status = 'failed', release_id = null$$, 'failed', 'failed live 0 of 1');
select is(tests.due(change), mail, 'mail: ' || what) from states;
select is(tests.seen(change), seen, 'the editors see: ' || what) from states;

select is(tests.due(tests.site('not_confirmed') || $$; update cms.publish_requests set requested_at = now() - interval '59 minutes'$$), 'none', 'not within the hour');
select is(tests.due($$update cms.publish_requests set status = 'failed', requested_at = now() - interval '1 minute'$$), 'failed', 'a failure is told at once');
select is(tests.due(tests.site('not_confirmed') || $$; update cms.publish_requests set requested_at = now() - interval '4 hours'$$), 'none', 'nor of an old one');
select is(tests.due($$update cms.publish_requests set status = 'rejected'$$), 'none', 'a refused one is not mailed: whoever set it has no access');
select is(tests.due(tests.site('not_confirmed') || $$; update cms.publish_requests set scheduled_for = null$$), 'none', 'nor one asked for by hand');
select is(tests.due(tests.site('not_confirmed') || $$; delete from cms.memberships where user_id = tests.persona('outsider')$$), 'none', 'never to somebody who no longer edits here');
select is(tests.due(tests.site('not_confirmed') || $$; update cms.tenants set status = 'suspended' where id = tests.tenant('labak')$$), 'none', 'nor from a suspended tenant');
select is(tests.due(tests.site('not_confirmed') || $$; insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by) values (tests.tenant('labak'), tests.entry('c531'), 'publish', 1, tests.persona('editor_labak'))$$), 'none', 'nor when something newer decides the entry');

create function tests.claim(p_later int default 0) returns jsonb language sql set search_path = ''
as $$ select api.editor_mail_claim('withdrawal_failed', '00000000-0000-4000-8000-00000000e901', tests.in_minutes(p_later)) $$;
grant execute on function tests.claim(int) to service_role;
create function tests.given(p_sql text) returns text language plpgsql set search_path = '' as $$
declare v text;
begin
  perform tests.act_as_owner(); execute p_sql; perform tests.act_as_service();
  v := tests.claim() ->> 'result';
  raise exception using errcode = 'ZZ001', message = v;
exception when sqlstate 'ZZ001' then perform tests.act_as_owner(); return sqlerrm; end $$;
select is(tests.given($$delete from cms.feature_switches where feature = 'publish_mail'$$), 'feature_off', 'the claim checks the switch');
select is(tests.given($$delete from cms.memberships where user_id = tests.persona('outsider')$$), 'not_member', 'the membership');
select is(tests.given($$update cms.tenants set status = 'suspended' where id = tests.tenant('labak')$$), 'tenant_inactive', 'the tenant');
select is(tests.given($$update cms.publish_requests set scheduled_for = null$$), 'not_found', 'that a schedule made it');
select is(tests.given($$update cms.publish_requests set status = 'rejected'$$), 'not_found', 'how it ended');
select is(tests.given($$insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by) values (tests.tenant('labak'), tests.entry('c531'), 'publish', 1, tests.persona('editor_labak'))$$), 'superseded', 'and that nothing newer decides');
select tests.act_as_service();
select is(tests.claim() - 'id', jsonb_build_object('result', 'claimed', 'attempt', 1, 'tenant_id', tests.tenant('labak'), 'tenant_slug', 'labak',
  'tenant_name', 'Landssamband bakarameistara', 'user_id', tests.persona('outsider'), 'entry_id', tests.entry('c531'), 'entry_type', 'news', 'entry_title', 'Tilkynning'),
  'claimed for whoever set the time, with the title that was published last');
select is(tests.claim() ->> 'result', 'duplicate', 'once');
select tests.act_as_owner();
select is(tests.due(tests.site('not_confirmed')), 'none', 'and no longer due');
update cms.editor_mails set state = 'failed';
select is(tests.due(tests.site('not_confirmed'), 9), 'none', 'a sending that failed waits ten minutes');
select is(tests.due(tests.site('not_confirmed'), 11), 'unconfirmed', 'and is tried again');

select * from finish();
rollback;
