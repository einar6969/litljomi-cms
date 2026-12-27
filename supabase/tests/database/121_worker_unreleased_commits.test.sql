-- supabase/tests/database/121_worker_unreleased_commits.test.sql
-- api.worker_has_unreleased_commits (20261208120000_worker_unreleased_commits.sql; R13): whether a
-- tenant has committed requests in no release, which the worker asks after a delivered build to
-- decide on a follow-on build. The same rule as the `committed` column of
-- api.worker_tenants_to_release_v3, for one tenant: an active tenant, status 'committed', no release.
-- Its grants are also counted in 010_catalog and 100_escalation, its return type in 090_api_worker.
-- The follow-on build itself runs in pipeline.integration.test.ts.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx):
--   labak entry c211, release a211 #1 delivered, request e211 committed in a211
--   demo entry c212, request e212 committed in no release
-- Each step below adds or changes one labak request and reads the function again.
begin;
\ir _helpers.sql
select plan(22);

create function tests.k(p_key text) returns uuid
language plpgsql
set search_path = ''
as $$
begin
  if p_key is null or p_key !~ '^[0-9a-f]{4}$' then
    raise exception 'unknown key: %', coalesce(p_key, '<null>');
  end if;
  return ('00000000-0000-4000-8000-00000000' || p_key)::uuid;
end;
$$;
grant execute on function tests.k(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. The function: stable, security invoker, search_path pinned, EXECUTE for service_role only.
select has_function('api', 'worker_has_unreleased_commits', array['uuid'], 'api.worker_has_unreleased_commits(uuid) exists');
select function_returns('api', 'worker_has_unreleased_commits', array['uuid'], 'boolean', 'it returns boolean');
select volatility_is('api', 'worker_has_unreleased_commits', array['uuid'], 'stable', 'it is stable');
select ok(not (select prosecdef from pg_catalog.pg_proc where oid = 'api.worker_has_unreleased_commits(uuid)'::regprocedure),
  'it is security invoker');
select ok((select proconfig @> array['search_path=""'] from pg_catalog.pg_proc where oid = 'api.worker_has_unreleased_commits(uuid)'::regprocedure),
  'it pins search_path to ''''');
select ok(has_function_privilege('service_role', 'api.worker_has_unreleased_commits(uuid)', 'execute'), 'service_role may execute it');
select ok(not has_function_privilege('authenticated', 'api.worker_has_unreleased_commits(uuid)', 'execute'), 'authenticated may not');
select ok(not has_function_privilege('anon', 'api.worker_has_unreleased_commits(uuid)', 'execute'), 'anon may not');

-- ---------------------------------------------------------------------------
-- Fixtures.
select tests.seed();
insert into cms.entries (id, tenant_id, type, slug, created_by) values
  (tests.entry('c211'), tests.tenant('labak'), 'news', 'a', tests.persona('editor_labak')),
  (tests.entry('c212'), tests.tenant('demo'), 'event', 'b', tests.persona('editor_demo'));
insert into cms.releases (id, tenant_id, number, status, bundle_path, delivered_at) values
  (tests.k('a211'), tests.tenant('labak'), 1, 'delivered', 'labak/releases/1.json', now());
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, status, release_id) values
  (tests.k('e211'), tests.tenant('labak'), tests.entry('c211'), 'publish', 1, tests.persona('editor_labak'), 'committed', tests.k('a211')),
  (tests.k('e212'), tests.tenant('demo'), tests.entry('c212'), 'publish', 1, tests.persona('editor_demo'), 'committed', null);

-- ---------------------------------------------------------------------------
-- 2. What counts, as the worker (service_role).
select tests.act_as_service();
select is(api.worker_has_unreleased_commits(tests.tenant('labak')), false,
  'labak: its one committed request is in a release, so nothing is unreleased');
select is(api.worker_has_unreleased_commits(tests.tenant('demo')), true,
  'demo: a committed request in no release');
select is(api.worker_has_unreleased_commits(gen_random_uuid()), false, 'an unknown tenant: false');
select throws_ok($$ select api.worker_has_unreleased_commits(null) $$, '22023', 'p_tenant_id is required',
  'a null tenant raises 22023');

select tests.act_as_owner();
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, status, release_id) values
  (tests.k('e213'), tests.tenant('labak'), tests.entry('c211'), 'publish', 2, tests.persona('editor_labak'), 'pending', null),
  (tests.k('e214'), tests.tenant('labak'), tests.entry('c211'), 'publish', 3, tests.persona('editor_labak'), 'failed', null);
select tests.act_as_service();
select is(api.worker_has_unreleased_commits(tests.tenant('labak')), false,
  'labak: a pending and a failed request in no release do not count (only committed ones)');

select tests.act_as_owner();
update cms.publish_requests set status = 'committed' where id = tests.k('e213');
select tests.act_as_service();
select is(api.worker_has_unreleased_commits(tests.tenant('labak')), true,
  'labak: a committed request in no release counts');

select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as_service();
select is(api.worker_has_unreleased_commits(tests.tenant('labak')), false,
  'labak suspended: false, as worker_tenants_to_release_v3 lists only active tenants');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('labak');
select tests.act_as_service();
select is(api.worker_has_unreleased_commits(tests.tenant('labak')), true, 'labak active again: true');

-- The same answer as worker_tenants_to_release_v3's `committed` rule, for both tenants.
select set_eq(
  $$ select t.id from cms.tenants t where api.worker_has_unreleased_commits(t.id) $$,
  $$ select t.id from cms.tenants t
     where t.status = 'active'
       and exists (select 1 from cms.publish_requests pr
                   where pr.tenant_id = t.id and pr.status = 'committed' and pr.release_id is null) $$,
  'the tenants it answers true for are those with committed requests in no release, active');

select tests.act_as_owner();
update cms.publish_requests set release_id = tests.k('a211') where id = tests.k('e213');
select tests.act_as_service();
select is(api.worker_has_unreleased_commits(tests.tenant('labak')), false,
  'labak: once the request is linked to a release, nothing is unreleased');
select is(api.worker_has_unreleased_commits(tests.tenant('demo')), true,
  'demo: unchanged by labak''s requests');

-- ---------------------------------------------------------------------------
-- 3. Callers other than the worker are refused before the body runs.
select tests.act_as_anon();
select throws_ok($$ select api.worker_has_unreleased_commits(tests.tenant('demo')) $$, '42501', null, 'anon: 42501');
select tests.act_as(tests.persona('editor_demo'));
select throws_ok($$ select api.worker_has_unreleased_commits(tests.tenant('demo')) $$, '42501', null,
  'an editor of the tenant: 42501');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select throws_ok($$ select api.worker_has_unreleased_commits(tests.tenant('demo')) $$, '42501', null,
  'a platform admin at aal2: 42501');
select tests.act_as_owner();

select * from finish();
rollback;
