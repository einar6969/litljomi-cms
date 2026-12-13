-- supabase/tests/database/125_preview_detail.test.sql
-- The list's contextual column (20261213020000_preview_detail.sql; decision 92):
--   1. cms.drafts.preview_detail: at most 300 characters; api.entry_list shows it.
--   2. api.save_draft with p_preview_detail writes it with the draft; the deployed signature clears
--      it, so a save by older code never keeps a detail from before the save.
--   3. api.admin_migrate_draft likewise (service_role).
--   4. api.admin_set_preview_detail: at the version read, only when it differs (a second call is a
--      no-op and keeps the version); version_conflict, not_found; service_role only.
--   5. Grants: who may call what; the overload's personas (§8.5): another tenant's editor, a revoked
--      member and a user with no membership reach nothing, and the draft is unchanged.
begin;
\ir _helpers.sql
select plan(23);

select tests.seed();
insert into cms.entries (id, tenant_id, type, slug, created_by)
values (tests.entry('c251'), tests.tenant('labak'), 'news', 'pd1', tests.persona('editor_labak'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
values (tests.entry('c251'), tests.tenant('labak'), 1, '{}', 'T', tests.persona('editor_labak'));

-- 1. The column.
select throws_ok($$ update cms.drafts set preview_detail = repeat('x', 301) where entry_id = tests.entry('c251') $$, '23514', null,
  'preview_detail holds at most 300 characters');

-- 2. save_draft, as the labak editor.
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft(tests.entry('c251'), 1, '{"title": "A"}', 1, 'A', null, 'Landslagsarkitekt'), 2,
  'save_draft with a detail returns the new version');
select is((select preview_detail from api.entry_list where id = tests.entry('c251')), 'Landslagsarkitekt',
  'api.entry_list shows the detail');
select is(api.save_draft(tests.entry('c251'), 2, '{"title": "B"}', 1, 'B', null, null), 3, 'a save without one clears it');
select is((select preview_detail from api.entry_list where id = tests.entry('c251')), null, '… as null');
select is(api.save_draft(tests.entry('c251'), 3, '{"title": "C"}', 1, 'C', null, 'Borgarhönnuður'), 4, 'set again');
select is(api.save_draft(tests.entry('c251'), 4, '{"title": "D"}', 1, 'D', null), 5, 'the deployed signature still saves');
select is((select preview_detail from api.entry_list where id = tests.entry('c251')), null,
  'and clears the detail, so none from before the save is kept');
select throws_ok($$ select api.save_draft(tests.entry('c251'), 4, '{}', 1, null, null, 'x') $$, 'P0001', 'version_conflict',
  'save_draft with a detail at an old version: version_conflict');

-- 3. admin_migrate_draft (service_role).
select tests.act_as_service();
select is(api.admin_migrate_draft(tests.entry('c251'), 5, 1, '{"title": "E"}', 2, 'E', null, 'Teiknari'), 6,
  'admin_migrate_draft with a detail writes it');
select is((select preview_detail from cms.drafts where entry_id = tests.entry('c251')), 'Teiknari', '… on the draft');
select is(api.admin_migrate_draft(tests.entry('c251'), 6, 2, '{"title": "F"}', 3, 'F', null), 7,
  'the deployed admin_migrate_draft still migrates');
select is((select preview_detail from cms.drafts where entry_id = tests.entry('c251')), null, '… and clears the detail');

-- 4. admin_set_preview_detail.
select is(api.admin_set_preview_detail(tests.entry('c251'), 7, 'Verkefnastjóri'), 8, 'the backfill writes the detail at the version read');
select is(api.admin_set_preview_detail(tests.entry('c251'), 8, 'Verkefnastjóri'), 8,
  'the same detail again changes nothing and keeps the version');
select throws_ok($$ select api.admin_set_preview_detail(tests.entry('c251'), 7, 'x') $$, 'P0001', 'version_conflict',
  'at an older version: version_conflict');
select throws_ok($$ select api.admin_set_preview_detail(gen_random_uuid(), 1, 'x') $$, 'P0001', 'not_found',
  'for no draft: not_found');

-- 5. Grants.
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ select api.admin_set_preview_detail(tests.entry('c251'), 8, 'x') $$, '42501', null,
  'an editor cannot call admin_set_preview_detail');
select tests.act_as_service();
select throws_ok($$ select api.save_draft(tests.entry('c251'), 8, '{}', 3, null, null, 'x') $$, '42501', null,
  'service_role cannot call save_draft with a detail');
select tests.act_as(tests.persona('editor_demo'));
select throws_ok($$ select api.save_draft(tests.entry('c251'), 8, '{"x": 1}', 3, null, null, 'x') $$, 'P0001', 'not_found',
  'the demo editor''s save_draft with a detail on a labak entry: not_found');
select tests.act_as(tests.persona('revoked'));
select throws_ok($$ select api.save_draft(tests.entry('c251'), 8, '{"x": 1}', 3, null, null, 'x') $$, 'P0001', 'not_found',
  'a revoked member''s save_draft with a detail: not_found');
select tests.act_as(tests.persona('outsider'));
select throws_ok($$ select api.save_draft(tests.entry('c251'), 8, '{"x": 1}', 3, null, null, 'x') $$, 'P0001', 'not_found',
  'save_draft with a detail by a user with no membership: not_found');
select tests.act_as_owner();
select results_eq($$ select version, preview_detail from cms.drafts where entry_id = tests.entry('c251') $$,
  $$ values (8, 'Verkefnastjóri') $$, 'none of them changed the draft');

select * from finish();
rollback;
