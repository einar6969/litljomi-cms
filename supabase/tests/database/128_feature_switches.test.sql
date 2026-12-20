-- supabase/tests/database/128_feature_switches.test.sql
-- Switches for behaviour that waits for an activation (20261220100000_feature_switches.sql;
-- decision 107, point 10; docs/plans/publishing-architecture.md, section 3.10):
--   1. The table: its columns, the known features, one row per feature for all tenants and one per
--      feature and tenant, and no row after the migrations.
--   2. No API role can write it. The grants are pinned exactly in 010_catalog.
--   3. Who reads what: a member the rows for all and their own tenants'; an outsider the rows for
--      all; the worker every row.
--   4. api.feature_enabled (authenticated) and api.worker_feature_enabled (service_role).
begin;
\ir _helpers.sql
select plan(38);

-- A statement's SQLSTATE, or 'ok'.
create function tests.state(p_sql text) returns text
language plpgsql
set search_path = ''
as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;
grant execute on function tests.state(text) to anon, authenticated, service_role;

select tests.seed();

-- ---------------------------------------------------------------------------
-- 1. The table.
select columns_are('cms', 'feature_switches', array['feature', 'tenant_id', 'created_at'], 'feature_switches columns');
select col_not_null('cms', 'feature_switches', 'feature', 'feature is required');
select col_is_null('cms', 'feature_switches', 'tenant_id', 'tenant_id may be null: the feature is on for all');
select fk_ok('cms', 'feature_switches', array['tenant_id'], 'cms', 'tenants', array['id'], 'tenant_id references tenants');
select ok((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'cms.feature_switches'::regclass),
  'RLS enabled on feature_switches');
select is_empty($$ select 1 from cms.feature_switches $$, 'the migrations leave no switch on');
select is(tests.state($$ insert into cms.feature_switches (feature) values ('made_up') $$), '23514',
  'an unknown feature is refused');
select lives_ok($$ insert into cms.feature_switches (feature, tenant_id)
                   select f, null from unnest(array['status_by_content', 'retention_expiry', 'housekeeping_off',
                                                    'shared_releases', 'send_again', 'asset_undo']) as f $$,
  'the six features of the plan are known');
delete from cms.feature_switches;

-- The fixture: send_again on for all; asset_undo on for labak; shared_releases on for demo.
insert into cms.feature_switches (feature, tenant_id) values
  ('send_again', null),
  ('asset_undo', tests.tenant('labak')),
  ('shared_releases', tests.tenant('demo'));
select is(tests.state($$ insert into cms.feature_switches (feature) values ('send_again') $$), '23505',
  'one row per feature for all tenants');
select is(tests.state($$ insert into cms.feature_switches (feature, tenant_id) values ('asset_undo', tests.tenant('labak')) $$), '23505',
  'one row per feature and tenant');
select lives_ok($$ insert into cms.feature_switches (feature, tenant_id) values ('send_again', tests.tenant('labak')) $$,
  'a feature on for all may also be on for one tenant (taking either back leaves the other)');
delete from cms.feature_switches where feature = 'send_again' and tenant_id is not null;

-- ---------------------------------------------------------------------------
-- 2. No API role writes it, on or off.
select tests.act_as_service();
select is(tests.state($$ insert into cms.feature_switches (feature) values ('retention_expiry') $$), '42501',
  'service_role cannot turn a switch on');
select is(tests.state($$ insert into cms.feature_switches (feature, tenant_id) values ('retention_expiry', tests.tenant('demo')) $$), '42501',
  'service_role cannot turn a switch on for a tenant');
select is(tests.state($$ update cms.feature_switches set tenant_id = null $$), '42501', 'service_role cannot widen a switch');
select is(tests.state($$ update cms.feature_switches set feature = 'asset_undo' $$), '42501', 'service_role cannot rename a switch');
select is(tests.state($$ delete from cms.feature_switches $$), '42501', 'service_role cannot turn a switch off');
select is(tests.state($$ truncate cms.feature_switches $$), '42501', 'service_role cannot truncate the switches');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.state($$ insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', tests.tenant('labak')) $$), '42501',
  'an editor cannot turn a switch on for their own tenant');
select is(tests.state($$ update cms.feature_switches set tenant_id = null where feature = 'asset_undo' $$), '42501',
  'an editor cannot widen their tenant''s switch');
select is(tests.state($$ delete from cms.feature_switches where feature = 'asset_undo' $$), '42501',
  'an editor cannot turn a switch off');
select tests.act_as_anon();
select is(tests.state($$ select 1 from cms.feature_switches $$), '42501', 'anon cannot read the switches');
select is(tests.state($$ insert into cms.feature_switches (feature) values ('retention_expiry') $$), '42501',
  'anon cannot write the switches');
select tests.act_as_owner();
select is((select count(*)::int from cms.feature_switches), 3, 'none of the refused writes changed anything');

-- ---------------------------------------------------------------------------
-- 3. Who reads what.
select tests.act_as(tests.persona('editor_labak'));
select set_eq($$ select feature, tenant_id from cms.feature_switches $$,
  $$ values ('send_again', null::uuid), ('asset_undo', tests.tenant('labak')) $$,
  'a member reads the rows for all and their own tenant''s, not another tenant''s');
select tests.act_as(tests.persona('outsider'));
select set_eq($$ select feature, tenant_id from cms.feature_switches $$,
  $$ values ('send_again', null::uuid) $$, 'a signed-in user with no tenant reads only the rows for all');
select tests.act_as(tests.persona('revoked'));
select set_eq($$ select feature, tenant_id from cms.feature_switches $$,
  $$ values ('send_again', null::uuid) $$, 'an editor whose membership ended no longer reads the tenant''s row');
select tests.act_as_service();
select is((select count(*)::int from cms.feature_switches), 3, 'the worker reads every row');

-- ---------------------------------------------------------------------------
-- 4. The question.
select tests.act_as(tests.persona('editor_labak'));
select ok(api.feature_enabled('asset_undo', tests.tenant('labak')), 'on for the tenant: on');
select ok(api.feature_enabled('send_again', tests.tenant('labak')), 'on for all: on for the tenant');
select ok(not api.feature_enabled('shared_releases', tests.tenant('labak')), 'on for another tenant only: off');
select ok(not api.feature_enabled('retention_expiry', tests.tenant('labak')), 'no row: off');
select ok(not api.feature_enabled('shared_releases', tests.tenant('demo')),
  'an editor asking about a tenant they do not edit learns nothing of its row');
select ok(not api.feature_enabled(null, tests.tenant('labak')) and not api.feature_enabled('asset_undo', null)
          and api.feature_enabled('send_again', null),
  'a null feature is off; a null tenant is on only where the feature is on for all');
select is(tests.state($$ select api.worker_feature_enabled('send_again', tests.tenant('labak')) $$), '42501',
  'an editor cannot call the worker''s question');
select tests.act_as_service();
select ok(api.worker_feature_enabled('shared_releases', tests.tenant('demo'))
          and not api.worker_feature_enabled('shared_releases', tests.tenant('labak'))
          and api.worker_feature_enabled('send_again', tests.tenant('demo'))
          and not api.worker_feature_enabled('housekeeping_off', tests.tenant('demo')),
  'the worker''s question: on for that tenant or for all, off otherwise');
select is(tests.state($$ select api.feature_enabled('send_again', tests.tenant('labak')) $$), '42501',
  'the worker cannot call the editor''s question');
select tests.act_as_anon();
select is(tests.state($$ select api.feature_enabled('send_again', tests.tenant('labak')) $$), '42501', 'anon cannot ask');

-- Taking a switch back is one delete by the owner, and it is off at once.
select tests.act_as_owner();
delete from cms.feature_switches where feature = 'asset_undo' and tenant_id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select ok(not api.feature_enabled('asset_undo', tests.tenant('labak')), 'the row deleted: off');

select * from finish();
rollback;
