-- supabase/tests/database/149_friction.test.sql
-- The friction record (20261230120000_friction.sql; SV-10): strictly anonymous, by Einar's ruling of
-- 2026-12-29. The catalog (columns, grants, RLS, functions), the pairs it takes and refuses, counting
-- across users, and who may write and read.
begin;
\ir _helpers.sql
select plan(43);
select tests.seed();

-- ---------------------------------------------------------------------------
-- 1. What the table can hold: a day, two words from a fixed list and a number.
select set_eq($$ select a.attname::text, format_type(a.atttypid, a.atttypmod), a.attnotnull from pg_attribute a
                 where a.attrelid = 'cms.friction_counts'::regclass and a.attnum > 0 and not a.attisdropped $$,
  $$ values ('day', 'date', true), ('kind', 'text', true), ('reason', 'text', true), ('count', 'integer', true) $$,
  'four columns, all required, and none for a user, a tenant or a time');
select col_is_pk('cms', 'friction_counts', array['day', 'kind', 'reason'], 'one row per day, kind and reason');
select is_empty($$ select conname from pg_constraint where conrelid = 'cms.friction_counts'::regclass and contype = 'f' $$,
  'it refers to no other table');
select is_empty($$ select tgname from pg_trigger where tgrelid = 'cms.friction_counts'::regclass and not tgisinternal $$,
  'no trigger writes anything beside it (the audit log and the activity record included)');
select is_empty($$ select d.objid from pg_depend d join pg_rewrite r on r.oid = d.objid
  where d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjid = 'cms.friction_counts'::regclass $$,
  'no view reads it');
select set_eq($$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname in ('api', 'cms', 'private') and p.prosrc ~ 'friction_counts' $$,
  $$ values ('api.record_friction(text,text)'), ('api.admin_friction(date)') $$,
  'two functions name it: the writer and the operator''s reader');

-- The grants, exactly.
select set_eq($$ select r.rolname::text, v.priv from pg_roles r
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as v (priv)
    where r.rolname in ('anon', 'authenticated', 'service_role') and has_table_privilege(r.rolname, 'cms.friction_counts', v.priv) $$,
  $$ values ('authenticated', 'SELECT'), ('service_role', 'SELECT') $$,
  'on the table as a whole: SELECT for authenticated and service_role, nothing for anon');
select set_eq($$ select r.rolname::text, a.attname::text, v.priv from pg_roles r
    cross join pg_attribute a cross join (values ('INSERT'), ('UPDATE'), ('REFERENCES')) as v (priv)
    where r.rolname in ('anon', 'authenticated', 'service_role') and a.attrelid = 'cms.friction_counts'::regclass and a.attnum > 0
      and has_column_privilege(r.rolname, a.attrelid, a.attnum, v.priv) $$,
  $$ values ('authenticated', 'day', 'INSERT'), ('authenticated', 'kind', 'INSERT'), ('authenticated', 'reason', 'INSERT'),
            ('authenticated', 'count', 'INSERT'), ('authenticated', 'count', 'UPDATE') $$,
  'by column: authenticated inserts a row and updates its count, and nobody else writes');
select ok((select relrowsecurity from pg_class where oid = 'cms.friction_counts'::regclass), 'RLS is on');
select policies_are('cms', 'friction_counts',
  array['friction_counts_select_editor', 'friction_counts_insert_editor', 'friction_counts_update_editor'], 'one policy per granted command');
select is_empty($$ select policyname from pg_policies where schemaname = 'cms' and tablename = 'friction_counts'
                   and (roles <> array['authenticated']::name[] or coalesce(qual, '') || coalesce(with_check, '') ilike '%platform_admins%') $$,
  'for authenticated only, with no platform-admin clause');

-- The functions.
select is_empty($$ select p.oid::regprocedure from pg_proc p
  where p.oid in ('api.record_friction(text, text)'::regprocedure, 'api.admin_friction(date)'::regprocedure)
    and (p.prosecdef or not p.proconfig @> array['search_path=""']) $$, 'both run as their caller, with an empty search_path');
select set_eq($$ select p.proname::text, a.grantee::regrole::text from pg_proc p, aclexplode(p.proacl) a
  where p.oid in ('api.record_friction(text, text)'::regprocedure, 'api.admin_friction(date)'::regprocedure) and a.grantee <> 0 $$,
  $$ values ('record_friction', 'postgres'), ('record_friction', 'authenticated'), ('admin_friction', 'postgres'), ('admin_friction', 'service_role') $$,
  'the writer is authenticated''s and the reader service_role''s');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'api' and p.proname in ('record_friction', 'admin_friction')), 2, 'neither has an overload');
select ok((select prorettype = 'void'::regtype from pg_proc where oid = 'api.record_friction(text, text)'::regprocedure), 'the writer answers nothing');

-- ---------------------------------------------------------------------------
-- 2. What it takes, and what it refuses.
create temporary table pairs (kind text, reason text) on commit drop;
insert into pairs values
  ('publish_refused', 'version_conflict'), ('publish_refused', 'superseded'), ('publish_refused', 'trashed'),
  ('publish_refused', 'missing_value'), ('publish_refused', 'too_long'), ('publish_refused', 'invalid_value'),
  ('publish_refused', 'invalid_reference'), ('publish_refused', 'slug_required'), ('publish_refused', 'asset_missing'),
  ('publish_refused', 'asset_mismatch'), ('publish_refused', 'projection_failed'), ('publish_refused', 'other'),
  ('upload_rejected', 'type'), ('upload_rejected', 'type_heic'), ('upload_rejected', 'size'), ('upload_rejected', 'other'),
  ('search_empty', 'none'), ('search_empty', 'other'), ('page_error', 'page'), ('page_error', 'other');
grant select on pairs to authenticated;
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.record_friction(kind, reason) from pairs $$, 'an editor records every pair of the list');
select tests.act_as_owner();
select set_eq('select kind, reason, count, day from cms.friction_counts',
  $$ select kind, reason, 1, (now() at time zone 'UTC')::date from pairs $$, 'each is one row of today (UTC), counted once');

select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ select api.record_friction('login_failed', 'other') $$, '23514', null, 'an unknown kind is refused');
select throws_ok($$ select api.record_friction('publish_refused', 'Fyrirsögn fréttar') $$, '23514', null, 'an unknown reason is refused');
select throws_ok($$ select api.record_friction('upload_rejected', 'mynd.heic') $$, '23514', null, 'a file''s name is no reason');
select throws_ok($$ select api.record_friction('upload_rejected', 'too_long') $$, '23514', null, 'a reason of another kind is refused');
select throws_ok($$ select api.record_friction('search_empty', 'jól') $$, '23514', null, 'nor is what was searched for');
select throws_ok($$ select api.record_friction('publish_refused', 'other ') $$, '23514', null, 'nor a known word with anything added');
select throws_ok($$ select api.record_friction(null, 'other') $$, '23502', null, 'no kind is refused');
select throws_ok($$ select api.record_friction('page_error', null) $$, '23502', null, 'no reason is refused');
select tests.act_as_owner();
select is((select count(*)::int from cms.friction_counts), 20, 'and none of those left a row');
select throws_ok($$ insert into cms.friction_counts values (current_date, 'page_error', 'a name', 1) $$, '23514', null,
  'the check holds for the table''s owner too');
select throws_ok($$ update cms.friction_counts set count = 0 $$, '23514', null, 'a count is above zero');

-- ---------------------------------------------------------------------------
-- 3. Counting: two editors of two tenants, one number.
select tests.act_as(tests.persona('editor_demo'));
select lives_ok($$ select api.record_friction('search_empty', 'none') $$, 'another tenant''s editor records the same');
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.record_friction('search_empty', 'none') $$, 'and the first again');
select tests.act_as_owner();
select results_eq($$ select count from cms.friction_counts where kind = 'search_empty' and reason = 'none' $$, array[3],
  'one row holds the three, and does not say whose');

-- A suspended tenant's editor is not refused: the record names no tenant to ask about (§4.6).
update cms.tenants set status = 'suspended' where id = tests.tenant('demo');
select tests.act_as(tests.persona('editor_demo'));
select lives_ok($$ select api.record_friction('search_empty', 'none') $$, 'a suspended tenant''s editor is counted too');
select tests.act_as_owner();
select results_eq($$ select count from cms.friction_counts where kind = 'search_empty' and reason = 'none' $$, array[4],
  'in the same row');

-- ---------------------------------------------------------------------------
-- 4. Who may not.
select tests.act_as(tests.persona('outsider'));
select throws_ok($$ select api.record_friction('page_error', 'page') $$, '42501', null, 'a user without a membership is refused');
select tests.act_as(tests.persona('revoked'));
select throws_ok($$ select api.record_friction('page_error', 'page') $$, '42501', null, 'and one whose membership ended');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select throws_ok($$ select api.record_friction('page_error', 'page') $$, '42501', null, 'and a platform admin who edits no tenant');
select tests.act_as_anon();
select throws_ok($$ select api.record_friction('page_error', 'page') $$, '42501', null, 'anon is refused');
select throws_ok($$ select * from api.admin_friction('2026-01-01') $$, '42501', null, 'anon does not read the counts');
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ select * from api.admin_friction('2026-01-01') $$, '42501', null, 'nor does an editor');
select throws_ok($$ delete from cms.friction_counts $$, '42501', null, 'an editor deletes nothing');

-- ---------------------------------------------------------------------------
-- 5. The operator.
select tests.act_as_owner();
insert into cms.friction_counts (day, kind, reason, count) values ('2026-12-01', 'upload_rejected', 'type', 7), ('2026-11-30', 'upload_rejected', 'type', 5);
select tests.act_as_service();
select throws_ok($$ select api.record_friction('page_error', 'page') $$, '42501', null, 'service_role records nothing');
select results_eq($$ select * from api.admin_friction('2026-12-01') limit 1 $$,
  $$ values ('2026-12-01'::date, 'upload_rejected'::text, 'type'::text, 7) $$, 'it reads the counts from the day named, the oldest first');
select is((select count(*)::int from api.admin_friction('2026-12-01') where day < '2026-12-01'), 0, 'and nothing before it');

select * from finish();
rollback;
