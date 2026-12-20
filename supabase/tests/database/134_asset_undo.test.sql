-- supabase/tests/database/134_asset_undo.test.sql
-- The undo of a change to a file's details (20261220170300_asset_undo.sql; decision 107, point 9;
-- docs/plans/publishing-architecture.md, section 3.7, stage 5; spec §4.6, §5.6):
--   1. The functions' form and grants.
--   2. api.save_asset_details: the five details, the version it returns, what it refuses.
--   3. api.restore_asset_details, dark: refused with no switch row, with another tenant's, for every role.
--   4. With the switch on: only at exactly the version named.
-- Two sessions at once are in concurrency.test.ts.
--
-- Fixtures: file f341 of labak, f342 of demo.
begin;
\ir _helpers.sql
select plan(47);

create function tests.f(p_key text) returns uuid
language sql
set search_path = ''
as $$ select ('00000000-0000-4000-8000-00000000' || p_key)::uuid $$;
create function tests.outcome(p_sql text) returns text
language plpgsql
set search_path = ''
as $$
declare v text;
begin
  execute p_sql into v;
  return v;
exception when others then
  return sqlstate || case when sqlstate = 'P0001' then ' ' || sqlerrm else '' end;
end;
$$;
create function tests.save(p_file text, p_x real, p_alt text, p_caption text, p_credit text) returns text
language sql
set search_path = ''
as $$ select tests.outcome(pg_catalog.format('select api.save_asset_details(%L, %L, 0.5, %L, %L, %L)', tests.f(p_file), p_x, p_alt, p_caption, p_credit)) $$;
create function tests.undo(p_file text, p_version int, p_x real, p_alt text, p_caption text, p_credit text) returns text
language sql
set search_path = ''
as $$ select tests.outcome(pg_catalog.format('select api.restore_asset_details(%L, %L, %L, 0.5, %L, %L, %L)', tests.f(p_file), p_version, p_x, p_alt, p_caption, p_credit)) $$;
create function tests.details(p_file text) returns text
language sql
security definer
set search_path = ''
as $$ select pg_catalog.concat_ws('|', a.details_version, a.focal_x, a.focal_y, coalesce(a.default_alt, '-'), coalesce(a.caption, '-'), coalesce(a.credit, '-'))
      from cms.assets a where a.id = tests.f(p_file) $$;
grant execute on function tests.f(text), tests.outcome(text), tests.details(text), tests.save(text, real, text, text, text),
  tests.undo(text, int, real, text, text, text) to anon, authenticated, service_role;

select tests.seed();
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by, focal_x, focal_y)
select tests.f(k), tests.tenant(t), tests.tenant(t) || '/' || tests.f(k) || '/m.jpg', 'm.jpg', 'image/jpeg', 1, 1, 1, repeat('a', 64), tests.persona('editor_' || t), 0.5, 0.5
from (values ('f341', 'labak'), ('f342', 'demo')) as v (k, t);

-- ---------------------------------------------------------------------------
-- 1.
select set_eq($$ select p.proname::text, p.prosecdef, p.proconfig::text, pg_catalog.pg_get_function_result(p.oid),
                        case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end
                 from pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
                 where p.oid in ('api.save_asset_details(uuid, real, real, text, text, text)'::regprocedure,
                                 'api.restore_asset_details(uuid, int, real, real, text, text, text)'::regprocedure) $$,
  $$ select f, false as d, '{"search_path=\"\""}' as c, 'integer' as r, g
     from unnest(array['save_asset_details', 'restore_asset_details']) f, unnest(array['postgres', 'authenticated']) g $$,
  'both are SECURITY INVOKER with search_path = '''', return the version, and are authenticated''s alone');

-- ---------------------------------------------------------------------------
-- 2.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save('f341', 0.25, 'Alt', 'Texti', 'Nafn'), '2', 'a save returns the version it produced');
select is(tests.details('f341'), '2|0.25|0.5|Alt|Texti|Nafn', 'all five in one version');
select is(tests.save('f341', 0.25, 'Alt', 'Texti', 'Nafn'), null, 'a save that changes nothing produced no version: there is nothing of it to undo');
select is(tests.save('f341', 0.25, null, null, null), '3', 'null clears a text');
select is(tests.save('f341', 1.5, 'Alt', null, null), '23514', 'a focal point out of range: the column''s check, as in update_asset');
select is(tests.save('f341', 0.5, null, repeat('x', 100000), null), '23514', 'a text past its limit: as in update_asset_text');
select is(tests.save('ffff', 0.5, null, null, null), 'P0001 not_found', 'an unknown file');
select is(tests.save('f342', 0.1, 'x', 'x', 'x'), 'P0001 not_found', 'another tenant''s file');
select tests.act_as(tests.persona('outsider'));
select is(tests.save('f341', 0.1, 'x', 'x', 'x'), 'P0001 not_found', 'someone with no tenant');
select tests.act_as(tests.persona('revoked'));
select is(tests.save('f341', 0.1, 'x', 'x', 'x'), 'P0001 not_found', 'an editor whose membership ended');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is(tests.save('f341', 0.1, 'x', 'x', 'x'), 'P0001 not_found', 'a platform admin');
select tests.act_as_anon();
select is(tests.save('f341', 0.1, 'x', 'x', 'x'), '42501', 'anon');
select tests.act_as_service();
select is(tests.save('f341', 0.1, 'x', 'x', 'x'), '42501', 'the worker');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.save('f341', 0.1, 'x', 'x', 'x'), 'P0001 tenant_inactive', 'a suspended tenant');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('labak');
select is(tests.details('f341'), '3|0.25|0.5|-|-|-', 'none of the refusals changed anything');

-- ---------------------------------------------------------------------------
-- 3. Dark.
select is_empty($$ select 1 from cms.feature_switches $$, 'no migration turned the switch on');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.undo('f341', 3, 0.25, 'Alt', 'Texti', 'Nafn'), 'P0001 feature_off', 'no switch row: a member is refused');
select is(tests.undo('f341', 1, 0.25, 'Alt', 'Texti', 'Nafn'), 'P0001 feature_off', 'before the version is looked at');
select is(tests.undo('ffff', 1, 0.5, null, null, null), 'P0001 not_found', 'an unknown file');
select tests.act_as(tests.persona('editor_demo'));
select is(tests.undo('f341', 3, 0.1, 'x', 'x', 'x'), 'P0001 not_found', 'another tenant''s editor');
select tests.act_as(tests.persona('outsider'));
select is(tests.undo('f341', 3, 0.1, 'x', 'x', 'x'), 'P0001 not_found', 'someone with no tenant');
select tests.act_as(tests.persona('revoked'));
select is(tests.undo('f341', 3, 0.1, 'x', 'x', 'x'), 'P0001 not_found', 'an editor whose membership ended');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is(tests.undo('f341', 3, 0.1, 'x', 'x', 'x'), 'P0001 not_found', 'a platform admin');
select tests.act_as_anon();
select is(tests.undo('f341', 3, 0.1, 'x', 'x', 'x'), '42501', 'anon');
select tests.act_as_service();
select is(tests.undo('f341', 3, 0.1, 'x', 'x', 'x'), '42501', 'the worker');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('asset_undo', tests.tenant('demo')), ('send_again', null);
select tests.act_as(tests.persona('editor_labak'));
select is(tests.undo('f341', 3, 0.25, 'Alt', 'Texti', 'Nafn'), 'P0001 feature_off', 'another tenant''s row, and another feature for all: still refused');
select tests.act_as_owner();
select is(tests.details('f341'), '3|0.25|0.5|-|-|-', 'nothing was changed');

-- ---------------------------------------------------------------------------
-- 4. On for labak.
update cms.feature_switches set tenant_id = tests.tenant('labak') where feature = 'asset_undo';
select tests.act_as(tests.persona('editor_demo'));
select is(tests.undo('f341', 3, 0.1, 'x', 'x', 'x'), 'P0001 not_found', 'demo''s editor is refused as before');
select is(tests.undo('f342', 1, 0.1, 'x', 'x', 'x'), 'P0001 feature_off', 'and demo''s own file, whose switch is off');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.undo('f341', v, 0.25, 'Alt', 'Texti', 'Nafn'), 'P0001 version_conflict', 'not the version the file is at: ' || coalesce(v::text, 'none'))
from unnest(array[2, 4, 0, null]) as v;
select is(tests.details('f341'), '3|0.25|0.5|-|-|-', 'a conflict changes nothing');
select is(tests.undo('f341', 3, 0.25, 'Alt', 'Texti', 'Nafn'), '4', 'at its version: undone, which is a change of its own');
select is(tests.details('f341'), '4|0.25|0.5|Alt|Texti|Nafn', 'the five earlier values');
select is(tests.undo('f341', 3, 0.5, null, null, null), 'P0001 version_conflict', 'the same undo again: a conflict');
-- Another editor's save between the save and its undo.
select is(tests.save('f341', 0.9, 'Mitt', 'Mitt', 'Mitt'), '5', 'one editor saves');
select is(tests.outcome($$ select api.update_asset_text(tests.f('f341'), 'Annars', 'Annars', 'Annars') $$), '', 'another saves, through the function of today');
select is(tests.undo('f341', 5, 0.25, 'Alt', 'Texti', 'Nafn'), 'P0001 version_conflict', 'the first editor''s undo is refused');
select is(tests.details('f341'), '6|0.9|0.5|Annars|Annars|Annars', 'and the other''s change stands');
select is(tests.undo('f341', 6, 1.5, null, null, null), '23514', 'a value out of range is refused as in a save');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.undo('f341', 6, 0.1, 'x', 'x', 'x'), 'P0001 tenant_inactive', 'a suspended tenant');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('labak');
delete from cms.feature_switches where feature = 'asset_undo';
select tests.act_as(tests.persona('editor_labak'));
select is(tests.undo('f341', 6, 0.1, 'x', 'x', 'x'), 'P0001 feature_off', 'the switch taken back');
select tests.act_as_owner();
select is((select count(*)::int from cms.activity where kind = 'asset.details_changed' and asset_id = tests.f('f341') and actor_id = tests.persona('editor_labak')), 5,
  'every change, the undo included, is in the activity record');
insert into cms.feature_switches (feature, tenant_id) values ('asset_undo', null);
select tests.act_as(tests.persona('editor_demo'));
select is(tests.undo('f342', 1, 0.1, 'x', null, null), '2', 'on for all: demo''s too');
select tests.act_as_owner();

select * from finish();
rollback;
