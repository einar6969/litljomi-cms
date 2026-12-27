-- supabase/tests/database/139_audit_log_grant.test.sql
-- The grant on the audit log and the old selections go (20261227120000_audit_log_grant.sql; decision 107,
-- points 5 and 7; decision 109, point 3; docs/plans/publishing-architecture.md, section 6, "Cleanup").
--   1. service_role reads no column of cms.audit_log; it still writes there, through the triggers and
--      the worker's alerts.
--   2. api.worker_tenants_to_release and its _v2 are gone; v3 lists for service_role.
--   3. Nothing service_role may run, or read, reads the audit log.
--   4. The invitation limit counts its own record, as before (135_invitation_sends in full).
--
-- Fixtures (owner context): labak entry c391, published, with a committed request in no release.
begin;
\ir _helpers.sql
select plan(14);

select tests.seed();
update cms.publish_requests set status = 'failed' where status in ('pending', 'validating');

-- ---------------------------------------------------------------------------
-- 1. The grant.
select is_empty($$ select a.attname from pg_attribute a
                   where a.attrelid = 'cms.audit_log'::regclass and a.attnum > 0 and not a.attisdropped
                     and has_column_privilege('service_role', 'cms.audit_log', a.attname, 'select') $$,
  'service_role reads no column of the audit log');
select ok(not has_table_privilege('service_role', 'cms.audit_log', 'select, update, delete, truncate'),
  'and holds no SELECT, UPDATE, DELETE or TRUNCATE on the table');
select set_eq($$ select col from tests.column_privs('service_role', 'cms.audit_log') where priv = 'INSERT' $$,
  $$ values ('tenant_id'), ('actor_id'), ('action'), ('target_type'), ('target_id'), ('at'), ('details') $$,
  'it inserts every column but id, as before decision 89');
select tests.act_as_service();
select throws_ok($$ select tenant_id, action, target_id, at from cms.audit_log $$, '42501', null,
  'as service_role, a read of the four columns it had is refused');
select lives_ok($$ select api.worker_record_alert(tests.tenant('labak'), 'probe.cleanup', '{}'::jsonb) $$,
  'the worker still records an alert');
select is(api.worker_claim_alert_email(tests.tenant('labak'), 'probe.cleanup', 'incident-1'), true,
  'and claims an alert''s email (ON CONFLICT DO NOTHING needs no SELECT)');
select is(api.worker_claim_alert_email(tests.tenant('labak'), 'probe.cleanup', 'incident-1'), false, 'once per incident');
select tests.act_as_owner();
select is((select count(*)::int from cms.audit_log where action in ('system.alert.probe.cleanup', 'system.alert_email')
             and tenant_id = tests.tenant('labak')), 2,
  'both are in the audit log');

-- ---------------------------------------------------------------------------
-- 2. The selections.
select is_empty($$ select p.oid::regprocedure::text from pg_proc p
                   where p.pronamespace = 'api'::regnamespace and p.proname in ('worker_tenants_to_release', 'worker_tenants_to_release_v2') $$,
  'worker_tenants_to_release and worker_tenants_to_release_v2 are gone');
insert into cms.entries (id, tenant_id, type, slug, created_by)
values (tests.entry('c391'), tests.tenant('labak'), 'news', 'c391', tests.persona('editor_labak'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
values (tests.entry('c391'), tests.tenant('labak'), 1, '{}', 'T', tests.persona('editor_labak'));
insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, status)
values (tests.tenant('labak'), tests.entry('c391'), 'publish', 1, tests.persona('editor_labak'), 'committed');
select tests.act_as_service();
select results_eq($$ select tenant_id from api.worker_tenants_to_release_v3(now(), '30 seconds', '120 seconds', '60 seconds') $$,
  $$ values (tests.tenant('labak')) $$, 'v3 lists, for service_role, the tenant with a committed request');

-- ---------------------------------------------------------------------------
-- 3. Nothing service_role runs or reads reads the audit log. A trigger's function runs with no EXECUTE
-- check, so every trigger's function that reads it counts too, whoever may call it.
select tests.act_as_owner();
create function tests.audit_readers() returns setof text
language sql
set search_path = ''
as $$
  select p.oid::regprocedure::text from pg_catalog.pg_proc p
  -- A read: FROM or JOIN, ONLY or not, the names quoted or not; or an INSERT into it with RETURNING.
  where (p.prosrc ~* '(from|join)\s+(only\s+)?"?cms"?\s*\.\s*"?audit_log\M"?'
         or (p.prosrc ~* 'insert\s+into\s+"?cms"?\s*\.\s*"?audit_log\M"?' and p.prosrc ~* '\mreturning\M'))
    and not exists (select 1 from pg_catalog.pg_depend d where d.classid = 'pg_catalog.pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
    and (pg_catalog.has_function_privilege('service_role', p.oid, 'execute') or exists (select 1 from pg_catalog.pg_trigger t where t.tgfoid = p.oid))
  union all
  select c.oid::regclass::text from pg_catalog.pg_class c
  where c.relkind in ('v', 'm') and pg_catalog.has_table_privilege('service_role', c.oid, 'select')
    and exists (select 1 from pg_catalog.pg_depend d join pg_catalog.pg_rewrite r on r.oid = d.objid
                where r.ev_class = c.oid and d.refobjid = 'cms.audit_log'::regclass)
$$;
select is_empty($$ select * from tests.audit_readers() $$,
  'no function service_role may execute, no trigger''s function and no view service_role may read reads the audit log');
-- The search is not vacuous: a function and a view that would read it are found.
create function private.probe_reads_audit() returns bigint language sql stable set search_path = ''
as $$ select pg_catalog.count(*) from cms.audit_log a $$;
grant execute on function private.probe_reads_audit() to service_role;
create function private.probe_reads_audit_quoted() returns bigint language sql stable set search_path = ''
as $$ select pg_catalog.count(*) from only "cms"."audit_log" a $$;
grant execute on function private.probe_reads_audit_quoted() to service_role;
create function private.probe_insert_returning() returns bigint language sql set search_path = ''
as $$ insert into cms.audit_log (tenant_id, action, target_type) values (null, 'probe', 'test') returning id $$;
grant execute on function private.probe_insert_returning() to service_role;
create view private.probe_audit with (security_invoker = true) as select tenant_id from cms.audit_log;
grant select on private.probe_audit to service_role;
select set_eq($$ select * from tests.audit_readers() $$,
  $$ values ('private.probe_reads_audit()'), ('private.probe_reads_audit_quoted()'), ('private.probe_insert_returning()'), ('private.probe_audit') $$,
  '(the search finds functions and a view that would read it: a quoted name with ONLY, and an insert with RETURNING, as well)');
drop view private.probe_audit;
drop function private.probe_reads_audit(), private.probe_reads_audit_quoted(), private.probe_insert_returning();
select is_empty($$ select 1 from pg_policies where schemaname = 'cms' and tablename <> 'audit_log'
                   and (qual like '%audit_log%' or with_check like '%audit_log%') $$,
  'no policy of another table reads it');

-- ---------------------------------------------------------------------------
-- 4. The invitation limit.
select tests.act_as_service();
select is((select count(*)::int from generate_series(1, 11) n
           where api.invitation_create(tests.tenant('demo'), 'c' || n || '@test.local', tests.persona('editor_demo')) ->> 'result' = 'created'), 10,
  'the invitation limit holds without the grant: ten emails in a day, not an eleventh');

select * from finish();
rollback;
