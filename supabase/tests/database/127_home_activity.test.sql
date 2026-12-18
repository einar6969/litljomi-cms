-- supabase/tests/database/127_home_activity.test.sql
-- The start page's activity columns (20261218120000_home_activity.sql):
--   1. api.entry_list.updated_by: the draft's last editor, as the member reads it.
--   2. api.revision_list.delivered: true only when the request that committed the revision was
--      delivered in a release; a committed revision whose release failed, or that has no release
--      yet, is not delivered.
--      Each revision also names its entry's type, slug and trash time, and its own sort_at.
--   3. Isolation (§8.5): another tenant's editor, a revoked member and a user with no membership see
--      none of these rows.
begin;
\ir _helpers.sql
select plan(11);

select tests.seed();
insert into cms.entries (id, tenant_id, type, slug, created_by) values
  (tests.entry('c271'), tests.tenant('labak'), 'news', 'ha1', tests.persona('editor_labak')),
  (tests.entry('c272'), tests.tenant('labak'), 'news', 'ha2', tests.persona('editor_labak')),
  (tests.entry('c273'), tests.tenant('labak'), 'news', 'ha3', tests.persona('editor_labak'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by) values
  (tests.entry('c271'), tests.tenant('labak'), 1, '{}', 'A', tests.persona('editor_labak')),
  (tests.entry('c272'), tests.tenant('labak'), 1, '{}', 'B', tests.persona('editor_labak')),
  (tests.entry('c273'), tests.tenant('labak'), 1, '{}', 'C', tests.persona('editor_labak'));
-- c273's draft written with no session behind it (as the CLI's draft migration writes one).
update cms.drafts set updated_by = null where entry_id = tests.entry('c273');

insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by) values
  (tests.revision('d271'), tests.tenant('labak'), tests.entry('c271'), 1, 1, '{}', 'A', tests.persona('editor_labak')),
  (tests.revision('d272'), tests.tenant('labak'), tests.entry('c272'), 1, 1, '{}', 'B', tests.persona('editor_labak')),
  (tests.revision('d273'), tests.tenant('labak'), tests.entry('c273'), 1, 1, '{}', 'C', tests.persona('editor_labak'));
insert into cms.releases (id, tenant_id, number, status, delivered_at) values
  ('00000000-0000-4000-8000-00000000e271'::uuid, tests.tenant('labak'), 271, 'delivered', now()),
  ('00000000-0000-4000-8000-00000000e272'::uuid, tests.tenant('labak'), 272, 'failed', null);
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, status, revision_id, release_id) values
  ('00000000-0000-4000-8000-00000000e281'::uuid, tests.tenant('labak'), tests.entry('c271'), 'publish', 1, tests.persona('editor_labak'), 'committed', tests.revision('d271'), '00000000-0000-4000-8000-00000000e271'::uuid),
  ('00000000-0000-4000-8000-00000000e282'::uuid, tests.tenant('labak'), tests.entry('c272'), 'publish', 1, tests.persona('editor_labak'), 'committed', tests.revision('d272'), '00000000-0000-4000-8000-00000000e272'::uuid),
  ('00000000-0000-4000-8000-00000000e283'::uuid, tests.tenant('labak'), tests.entry('c273'), 'publish', 1, tests.persona('editor_labak'), 'committed', tests.revision('d273'), null);

-- 1. updated_by, as the member reads it.
select tests.act_as(tests.persona('editor_labak'));
select is((select updated_by from api.entry_list where id = tests.entry('c271')), tests.persona('editor_labak'),
  'api.entry_list shows who last saved the draft');
select is((select updated_by from api.entry_list where id = tests.entry('c273')), null,
  'a draft written with no session names nobody');

-- 2. delivered.
select is((select delivered from api.revision_list where id = tests.revision('d271')), true,
  'a revision whose release was delivered is delivered');
select is((select delivered from api.revision_list where id = tests.revision('d272')), false,
  'one whose release failed is not');
select is((select delivered from api.revision_list where id = tests.revision('d273')), false,
  'one with no release yet is not');
select results_eq($$ select type, slug, archived_at from api.revision_list where id = tests.revision('d271') $$,
  $$ values ('news'::text, 'ha1'::text, null::timestamptz) $$, 'a revision names its entry''s type, slug and trash time');

-- 3. Isolation.
select tests.act_as(tests.persona('editor_demo'));
select is((select count(*)::int from api.entry_list where id in (tests.entry('c271'), tests.entry('c273'))), 0,
  'another tenant''s editor sees none of the entries');
select is((select count(*)::int from api.revision_list where id in (tests.revision('d271'), tests.revision('d272'))), 0,
  '… and none of the revisions');
select tests.act_as(tests.persona('revoked'));
select is((select count(*)::int from api.revision_list where tenant_id = tests.tenant('labak')), 0,
  'a revoked member sees no revisions');
select tests.act_as(tests.persona('outsider'));
select is((select count(*)::int from api.entry_list where tenant_id = tests.tenant('labak')), 0,
  'a user with no membership sees no entries');
select is((select count(*)::int from api.revision_list where tenant_id = tests.tenant('labak')), 0,
  '… and no revisions');

select * from finish();
rollback;
