-- supabase/tests/database/147_replaced_drafts.test.sql
-- A replaced draft is kept for seven days (20261230111000_replaced_drafts.sql; decision 113.7; spec §4.3,
-- §4.5, §4.6, §5.5).
--   1. The catalog: the table's grants, policies, foreign key and times; the view without `data`; the
--      functions' grantees; the trigger.
--   2. An ordinary save makes no copy, in either signature.
--   3. Each way a draft is replaced makes exactly one, with its reason and the replaced draft's own
--      document, versions and time: a restore, „Halda minni útgáfu“, a take-back, a change of schema by an
--      editor's save and by the CLI, and an undeclared write by the owner.
--   4. None is made of the empty document of an entry never published, of published content, or of a version
--      that was published; one is made of a draft whose version a revision has with other content.
--   5. A refused write leaves none, and no declaration behind it.
--   6. Taking back: what it refuses, that it writes no activity, and that it can itself be taken back.
--   7. Who reads a copy: the tenant's members; not another tenant's, a former member, somebody without a
--      membership, a platform admin at aal2, or anon. service_role never reads the document.
--   8. Expiry: hidden at once, not to be taken back, and deleted by the sweep, bounded, by the database's clock
--      whatever time the caller names.
--   9. An entry's permanent deletion takes its copies.
--   10. A copy is never what the search in entries' text (145) reads, and neither trigger needs the other.
--
-- Fixtures (owner context), drafts at version 1:
--   c301 labak  „Eitt“, never published      c302 labak  published as it stands (revision d302)
--   c303 labak  empty                        c304 demo   „Demo“
--   c305 labak  „Fimm“, with revision d305 of an older version 9 (not this draft's)
--   c307 labak  „Sjö“, with revision d307 at the same draft version and other content (a whole-project restore
--               can repeat versions); made in section 4
begin;
\ir _helpers.sql
select plan(92);

select tests.seed();
insert into cms.entries (id, tenant_id, type, created_by) values
  (tests.entry('c301'), tests.tenant('labak'), 'news', tests.persona('editor_labak')),
  (tests.entry('c302'), tests.tenant('labak'), 'news', tests.persona('editor_labak')),
  (tests.entry('c303'), tests.tenant('labak'), 'news', tests.persona('editor_labak')),
  (tests.entry('c304'), tests.tenant('demo'), 'news', tests.persona('editor_demo')),
  (tests.entry('c305'), tests.tenant('labak'), 'news', tests.persona('editor_labak'));
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by) values
  (tests.revision('d302'), tests.tenant('labak'), tests.entry('c302'), 1, 1, '{"title": "Birt"}', 'Birt', tests.persona('editor_labak')),
  (tests.revision('d305'), tests.tenant('labak'), tests.entry('c305'), 9, 1, '{"title": "Gömul"}', 'Gömul', tests.persona('editor_labak'));
update cms.entries set published_rev_id = tests.revision('d302'), published_draft_version = 1 where id = tests.entry('c302');
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by, updated_at) values
  (tests.entry('c301'), tests.tenant('labak'), 1, '{"title": "Eitt"}', 'Eitt', tests.persona('editor_labak'), '2026-12-01 10:00+00'),
  (tests.entry('c302'), tests.tenant('labak'), 1, '{"title": "Birt"}', 'Birt', tests.persona('editor_labak'), '2026-12-01 10:00+00'),
  (tests.entry('c303'), tests.tenant('labak'), 1, '{}', null, tests.persona('editor_labak'), '2026-12-01 10:00+00'),
  (tests.entry('c304'), tests.tenant('demo'), 1, '{"title": "Demo"}', 'Demo', tests.persona('editor_demo'), '2026-12-01 10:00+00'),
  (tests.entry('c305'), tests.tenant('labak'), 1, '{"title": "Fimm"}', 'Fimm', tests.persona('editor_labak'), '2026-12-01 10:00+00');

-- The copies made since the last call, as "entry draft_version schema_version reason title". The rows of
-- one transaction share now(), so what was seen is remembered instead. Owner context only.
create temporary table seen (id uuid primary key) on commit drop;
create function tests.new_copies() returns setof text
language sql
as $$
  with fresh as (insert into seen select id from cms.replaced_drafts on conflict do nothing returning id)
  select concat_ws(' ', right(r.entry_id::text, 4), r.draft_version, r.schema_version, r.reason, coalesce(r.data ->> 'title', r.data ->> 'heading'))
  from cms.replaced_drafts r join fresh using (id)
$$;
create function tests.outcome(p_sql text) returns text
language plpgsql
set search_path = ''
as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
grant execute on function tests.outcome(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. The catalog.
select table_privs_are('cms', 'replaced_drafts', 'authenticated', array['SELECT'], 'authenticated: table-level SELECT only');
select table_privs_are('cms', 'replaced_drafts', 'service_role', array['DELETE'], 'service_role: table-level DELETE only');
select table_privs_are('cms', 'replaced_drafts', 'anon', array[]::text[], 'anon: nothing');
select set_eq($$ select r, col, priv from unnest(array['authenticated', 'service_role']) r, tests.column_privs(r, 'cms.replaced_drafts') $$,
  $$ select r, c, 'INSERT' from unnest(array['authenticated', 'service_role']) r,
       unnest(array['tenant_id', 'entry_id', 'draft_version', 'schema_version', 'data', 'reason', 'saved_at']) c $$,
  'both insert the same seven columns, never the id or either time, and nobody updates one');
select set_eq($$ select a.attname::text from pg_attribute a where a.attrelid = 'cms.replaced_drafts'::regclass and a.attnum > 0
                   and has_column_privilege('service_role', a.attrelid, a.attnum, 'SELECT') $$,
  array['id', 'expires_at'], 'service_role reads a copy''s id and expiry, never its document');
select policies_are('cms', 'replaced_drafts', array['replaced_drafts_select_member', 'replaced_drafts_insert_member'],
  'the member policies, one per command an editor has');
select results_eq(
  $$ select regexp_replace(coalesce(qual, with_check), 'replaced_drafts', 'drafts', 'g') from pg_policies
     where schemaname = 'cms' and tablename = 'replaced_drafts' order by policyname $$,
  $$ select coalesce(qual, with_check) from pg_policies
     where schemaname = 'cms' and policyname in ('drafts_insert_member', 'drafts_select_member') order by policyname $$,
  'their predicate is the drafts'' own, with no platform-admin clause');
select set_eq($$ select a.attname::text from pg_attribute a where a.attrelid = 'api.replaced_draft_list'::regclass and a.attnum > 0 $$,
  array['id', 'tenant_id', 'entry_id', 'draft_version', 'schema_version', 'reason', 'saved_at', 'replaced_at', 'expires_at'],
  'the list has no `data`');
select is_empty($$ select v.relname from pg_depend d join pg_rewrite w on w.oid = d.objid join pg_class v on v.oid = w.ev_class
     join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
     where d.classid = 'pg_rewrite'::regclass and d.refobjid = 'cms.replaced_drafts'::regclass and a.attname = 'data' $$,
  'and no view reads it, under any name');
select set_eq($$ select case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, a.privilege_type
     from pg_class c, aclexplode(c.relacl) a where c.oid = 'api.replaced_draft_list'::regclass and a.grantee <> 'postgres'::regrole $$,
  $$ values ('authenticated', 'SELECT') $$, 'the list: SELECT for authenticated only');
select set_eq($$ select p.proname::text, a.grantee::regrole::text from pg_proc p, aclexplode(p.proacl) a
     where p.pronamespace = 'api'::regnamespace
       and p.proname in ('save_draft_over', 'take_back_draft', 'replaced_draft_by_id', 'worker_delete_expired_replaced_drafts')
       and a.grantee <> 'postgres'::regrole $$,
  $$ values ('save_draft_over', 'authenticated'), ('take_back_draft', 'authenticated'), ('replaced_draft_by_id', 'authenticated'),
            ('worker_delete_expired_replaced_drafts', 'service_role') $$,
  'the editor''s three for authenticated only, the sweep''s for service_role only');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'api'::regnamespace and p.proname in ('save_draft', 'restore_draft')), 3,
  'save_draft keeps its two signatures and restore_draft its one');

-- ---------------------------------------------------------------------------
-- 2. An ordinary save.
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft(tests.entry('c301'), 1, '{"title": "Tvö"}', 1, 'Tvö', null, null), 2, 'an ordinary save');
select is(api.save_draft(tests.entry('c301'), 2, '{"title": "Þrjú"}', 1, 'Þrjú', null), 3, 'and one by the older signature');
select tests.act_as_owner();
select is_empty($$ select tests.new_copies() $$, 'make no copy');
select is(current_setting('cms.draft_write', true), '', 'and leave nothing declared');

-- ---------------------------------------------------------------------------
-- 3. Each way a draft is replaced.
select tests.act_as(tests.persona('editor_labak'));
select is(api.restore_draft(tests.entry('c305'), tests.revision('d305'), 1, '{"title": "Gömul"}', 1, 'Gömul', null, null), 2, 'a restore');
select tests.act_as_owner();
select results_eq($$ select tests.new_copies() $$, array['c305 1 1 restore Fimm'], 'makes one copy, of the draft it replaced');
select results_eq($$ select tenant_id, saved_at, replaced_at, expires_at from cms.replaced_drafts where entry_id = tests.entry('c305') $$,
  $$ values (tests.tenant('labak'), '2026-12-01 10:00+00'::timestamptz, now(), now() + interval '7 days') $$,
  'with when it was last saved, and seven days from now');
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft_over(tests.entry('c301'), 3, '{"title": "Mín"}', 1, 'Mín', null, 'x'), 4, '„Halda minni útgáfu“');
select tests.act_as_owner();
select results_eq($$ select tests.new_copies() $$, array['c301 3 1 conflict Þrjú'], 'makes one copy, of the newer save it went over');
select row_eq($$ select data, title, preview_detail, updated_by from cms.drafts where entry_id = tests.entry('c301') $$,
  row('{"title": "Mín"}'::jsonb, 'Mín'::text, 'x'::text, tests.persona('editor_labak')), 'and saves as save_draft does');
select is(current_setting('cms.draft_write', true), '', 'nothing stays declared');
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft(tests.entry('c301'), 4, '{"heading": "Mín"}', 2, 'Mín', null, null), 5, 'an ordinary save at another schema version');
select tests.act_as_owner();
select results_eq($$ select tests.new_copies() $$, array['c301 4 1 schema Mín'], 'makes one copy, whatever was declared');
select tests.act_as_service();
select is(api.admin_migrate_draft(tests.entry('c301'), 5, 2, '{}', 3, null, null, null), 6, 'the CLI''s migration of a draft');
select tests.act_as_owner();
select results_eq($$ select tests.new_copies() $$, array['c301 5 2 schema Mín'], 'makes one, as service_role');
select lives_ok($$ update cms.drafts set data = '{"title": "SQL"}' where entry_id = tests.entry('c304') $$, 'an update by the owner that declares nothing');
select results_eq($$ select tests.new_copies() $$, array['c304 1 1 other Demo'], 'makes one: who forgets to declare gets a copy, not a loss');
select lives_ok($$ update cms.drafts set data = '{"title": "SQL"}', title = 'annað' where entry_id = tests.entry('c304') $$, 'an update that leaves the document');
select tests.act_as_service();
select lives_ok($$ select api.admin_set_preview_detail(tests.entry('c304'), 3, 'x') $$, 'and the backfill of the list''s column');
select tests.act_as_owner();
select is_empty($$ select tests.new_copies() $$, 'make none');

-- ---------------------------------------------------------------------------
-- 4. Nothing that isn't lost is copied.
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft_over(tests.entry('c303'), 1, '{"title": "x"}', 1, 'x', null, null), 2, 'over an empty document');
select is(api.save_draft_over(tests.entry('c302'), 1, '{"title": "y"}', 1, 'y', null, null), 2, 'over the version that was published');
select tests.act_as_owner();
select is_empty($$ select tests.new_copies() $$, 'make no copy');
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft(tests.entry('c302'), 2, '{"title": "Birt", "text": ""}', 1, 'Birt', null, null), 3, 'the published content again, at a later version');
select is(api.save_draft_over(tests.entry('c302'), 3, '{"title": "z"}', 1, 'z', null, null), 4, 'and over that');
select tests.act_as_owner();
select is_empty($$ select tests.new_copies() $$, 'none either');
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft(tests.entry('c302'), 4, '{}', 1, null, null, null), 5, 'the draft of a published entry, emptied');
select is(api.restore_draft(tests.entry('c302'), tests.revision('d302'), 5, '{"title": "Birt"}', 1, 'Birt', null, null), 6, 'and a restore over that');
select tests.act_as_owner();
select results_eq($$ select tests.new_copies() $$, array['c302 5 1 restore'], 'is copied: it was an unpublished change like any other');
insert into cms.entries (id, tenant_id, type, created_by) values (tests.entry('c307'), tests.tenant('labak'), 'news', tests.persona('editor_labak'));
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by) values
  (tests.revision('d307'), tests.tenant('labak'), tests.entry('c307'), 1, 1, '{"title": "Önnur"}', 'Önnur', tests.persona('editor_labak')),
  (tests.revision('d308'), tests.tenant('labak'), tests.entry('c307'), 2, 2, '{"title": "Átta"}', 'Átta', tests.persona('editor_labak'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by, updated_at) values
  (tests.entry('c307'), tests.tenant('labak'), 1, '{"title": "Sjö"}', 'Sjö', tests.persona('editor_labak'), '2026-12-01 10:00+00');
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft_over(tests.entry('c307'), 1, '{"title": "Átta"}', 1, 'Átta', null, null), 2, 'over a draft whose version a revision has with other content');
select tests.act_as_owner();
select results_eq($$ select tests.new_copies() $$, array['c307 1 1 conflict Sjö'], 'is copied: the version alone does not say that it was published');
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft_over(tests.entry('c307'), 2, '{"title": "Níu"}', 1, 'Níu', null, null), 3, 'and over one that a revision has at another schema version');
select tests.act_as_owner();
select results_eq($$ select tests.new_copies() $$, array['c307 2 1 conflict Átta'], 'is copied too');
delete from cms.entries where id = tests.entry('c307');

-- ---------------------------------------------------------------------------
-- 5. A refused write.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.save_draft_over(tests.entry('c302'), 5, '{"title": "w"}', 1, 'w', null, null) $$), 'P0001 version_conflict',
  'save_draft_over at an old version: version_conflict');
select is(tests.outcome($$ select api.restore_draft(tests.entry('c305'), tests.revision('d305'), 1, '{"title": "w"}', 1, 'w', null, null) $$), 'P0001 version_conflict',
  'and a restore');
select is(left(tests.outcome($$ select api.save_draft_over(tests.entry('c302'), 6, '[]', 1, 'w', null, null) $$), 5), '23514',
  'a document the draft''s own check refuses');
select is(coalesce(current_setting('cms.draft_write', true), ''), '', 'a refusal leaves nothing declared');
select tests.act_as_owner();
select is_empty($$ select tests.new_copies() $$, 'and no copy');

-- ---------------------------------------------------------------------------
-- 6. Taking back. c305 holds the restored text at version 2 and has one copy, „Fimm“.
create temporary table copy on commit drop as select id from cms.replaced_drafts where entry_id = tests.entry('c305');
create temporary table demo_copy on commit drop as select id from cms.replaced_drafts where entry_id = tests.entry('c304');
grant select on copy, demo_copy to anon, authenticated, service_role;
create temporary table activity_before on commit drop as select count(*) as n from cms.activity;
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.take_back_draft(tests.entry('c301'), (select id from copy), 6, '{"title": "x"}', 1, 'x', null, null) $$), 'P0001 not_found',
  'a copy of another entry is refused');
select is(tests.outcome($$ select api.take_back_draft(tests.entry('c305'), gen_random_uuid(), 2, '{"title": "x"}', 1, 'x', null, null) $$), 'P0001 not_found',
  'and one that is not there');
select is(tests.outcome($$ select api.take_back_draft(tests.entry('c305'), null, 2, '{"title": "x"}', 1, 'x', null, null) $$), 'P0001 not_found', 'and none');
select is(tests.outcome($$ select api.take_back_draft(tests.entry('c304'), (select id from demo_copy), 4, '{"title": "x"}', 1, 'x', null, null) $$), 'P0001 not_found',
  'and another tenant''s, named with its own entry');
select is(tests.outcome($$ select api.take_back_draft(tests.entry('c305'), (select id from copy), 1, '{"title": "x"}', 1, 'x', null, null) $$), 'P0001 version_conflict',
  'a draft that has changed since: version_conflict');
select is(api.take_back_draft(tests.entry('c305'), (select id from copy), 2, '{"title": "Fimm"}', 1, 'Fimm', null, 'd'), 3, 'a copy is taken back');
select tests.act_as_owner();
select row_eq($$ select version, data, title, preview_detail from cms.drafts where entry_id = tests.entry('c305') $$,
  row(3, '{"title": "Fimm"}'::jsonb, 'Fimm'::text, 'd'::text), 'and is the draft again');
select results_eq($$ select tests.new_copies() $$, array['c305 2 1 take_back Gömul'], 'what it replaced is copied in its turn');
select is((select count(*)::int from cms.replaced_drafts where entry_id = tests.entry('c305')), 2, 'and the first copy is still there');
select is((select count(*) from cms.activity), (select n from activity_before), 'the history has no row of it');

-- ---------------------------------------------------------------------------
-- 7. Who reads a copy.
select tests.act_as(tests.persona('editor_labak'));
select set_eq($$ select entry_id, reason from api.replaced_draft_list $$,
  $$ values (tests.entry('c301'), 'conflict'), (tests.entry('c302'), 'restore'), (tests.entry('c305'), 'restore'), (tests.entry('c305'), 'take_back') $$,
  'an editor lists their own tenant''s copies, without the ones a schema change made');
select is(api.replaced_draft_by_id((select id from copy)) -> 'data', '{"title": "Fimm"}'::jsonb, 'and reads one by its id');
select is((select count(*)::int from jsonb_object_keys(api.replaced_draft_by_id((select id from copy)))), 10, 'with the list''s columns');
select is(api.replaced_draft_by_id((select id from demo_copy)), null, 'another tenant''s copy is not there');
select throws_ok($$ insert into cms.replaced_drafts (tenant_id, entry_id, draft_version, schema_version, data, reason, saved_at)
                    values (tests.tenant('demo'), tests.entry('c304'), 1, 1, '{"a": 1}', 'other', now()) $$, '42501', null,
  'and none can be put into another tenant');
select throws_ok($$ delete from cms.replaced_drafts $$, '42501', null, 'an editor deletes none');
select throws_ok($$ update cms.replaced_drafts set data = '{}' $$, '42501', null, 'and changes none');
select tests.act_as(tests.persona('editor_demo'));
select set_eq($$ select entry_id from api.replaced_draft_list $$, array[tests.entry('c304')], 'the other tenant''s editor sees theirs only');
select is(api.replaced_draft_by_id((select id from copy)), null, 'and not labak''s by its id');
select tests.act_as(tests.persona('revoked'));
select ok(not exists (select 1 from cms.replaced_drafts) and api.replaced_draft_by_id((select id from copy)) is null, 'a former member reads nothing');
select tests.act_as(tests.persona('outsider'));
select ok(not exists (select 1 from cms.replaced_drafts) and api.replaced_draft_by_id((select id from copy)) is null, 'nor does one without a membership');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select ok(not exists (select 1 from cms.replaced_drafts) and api.replaced_draft_by_id((select id from copy)) is null, 'nor a platform admin at aal2');
select tests.act_as_anon();
select is(left(tests.outcome($$ select api.replaced_draft_by_id(null) $$), 5) || left(tests.outcome($$ select * from api.replaced_draft_list $$), 5), '4250142501', 'nor anon');
select tests.act_as_service();
select throws_ok($$ select data from cms.replaced_drafts $$, '42501', null, 'service_role cannot read a document');
select throws_ok($$ delete from cms.replaced_drafts where data ? 'title' $$, '42501', null, 'nor ask about one while deleting');

-- ---------------------------------------------------------------------------
-- 8. Expiry. „Fimm“ (the first copy) has expired; the sweep hasn't come yet.
select tests.act_as_owner();
update cms.replaced_drafts set expires_at = now() where id = (select id from copy);
select tests.act_as(tests.persona('editor_labak'));
select ok(not exists (select 1 from api.replaced_draft_list where id = (select id from copy))
          and api.replaced_draft_by_id((select id from copy)) is null, 'an expired copy is neither listed nor read');
select is(tests.outcome($$ select api.take_back_draft(tests.entry('c305'), (select id from copy), 3, '{"title": "x"}', 1, 'x', null, null) $$), 'P0001 not_found',
  'nor taken back');
select tests.act_as_service();
select throws_ok($$ select api.worker_delete_expired_replaced_drafts(now(), 0) $$, '22023', null, 'the sweep names how many');
select is(api.worker_delete_expired_replaced_drafts(now(), 100), 1, 'the sweep deletes what has expired, and nothing else');
select is(api.worker_delete_expired_replaced_drafts(now() + interval '8 days', 100), 0, 'a time that has not come deletes no copy that is still kept');
select is(api.worker_delete_expired_replaced_drafts('infinity', 100), 0, 'however far ahead it is');
select tests.act_as_owner();
select is((select count(*)::int from cms.replaced_drafts), 6, 'every one is still there');
update cms.replaced_drafts set expires_at = now() - interval '1 minute' where id in (select id from cms.replaced_drafts order by id limit 3);
select tests.act_as_service();
select is(api.worker_delete_expired_replaced_drafts(now() - interval '1 hour', 100), 0, 'an earlier time than now is kept to');
select is(api.worker_delete_expired_replaced_drafts(now() + interval '8 days', 2), 2, 'at most so many at once');
select tests.act_as_owner();
select is((select count(*)::int from cms.replaced_drafts), 4, 'the rest wait for the next sweep');

-- ---------------------------------------------------------------------------
-- 9. Deleted is deleted.
insert into cms.replaced_drafts (tenant_id, entry_id, draft_version, schema_version, data, reason, saved_at)
values (tests.tenant('labak'), tests.entry('c303'), 1, 1, '{"title": "x"}', 'other', now());
delete from cms.entries where id = tests.entry('c303');
select is_empty($$ select 1 from cms.replaced_drafts where entry_id = tests.entry('c303') $$, 'an entry deleted for good takes its copies with it');

-- ---------------------------------------------------------------------------
-- 10. The search in entries' text (20261230102000_draft_text.sql) reads the draft and never a copy of one.
insert into cms.entries (id, tenant_id, type, created_by) values (tests.entry('c306'), tests.tenant('labak'), 'news', tests.persona('editor_labak'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by) values
  (tests.entry('c306'), tests.tenant('labak'), 1, '{"body": "Hvalaskoðun"}', 'Sex', tests.persona('editor_labak'));
create function tests.finds(p_query text) returns int
language sql
set search_path = ''
as $$ select count(*)::int from api.search_entries(tests.tenant('labak'), array['news'], p_query) $$;
grant execute on function tests.finds(text) to authenticated;
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft_over(tests.entry('c306'), 1, '{"body": "Jöklaferð"}', 1, 'Sex', null, null), 2, 'a draft another replaces');
select is(array[tests.finds('hvalaskoðun'), tests.finds('jöklaferð')], array[0, 1], 'is no longer found by its text; the one in its place is');
select is((select count(*)::int from api.replaced_draft_list where entry_id = tests.entry('c306')), 1, 'though it is kept');
select tests.act_as_owner();
select results_eq($$ select body like '%Hvalaskoðun%', body like '%Jöklaferð%' from cms.draft_text where entry_id = tests.entry('c306') $$, $$ values (false, true) $$,
  'the text held for the search is the draft''s alone');
alter table cms.drafts disable trigger drafts_sync_text_on_update;
update cms.drafts set data = '{"body": "Eitt"}' where entry_id = tests.entry('c306');
select is((select count(*)::int from cms.replaced_drafts where entry_id = tests.entry('c306')), 2, 'the copy is taken with no trigger for the search');
alter table cms.drafts enable trigger drafts_sync_text_on_update;
alter table cms.drafts disable trigger drafts_keep_replaced;
update cms.drafts set data = '{"body": "Tvö"}' where entry_id = tests.entry('c306');
select ok((select body like '%Tvö%' from cms.draft_text where entry_id = tests.entry('c306')), 'and the search follows with none for the copy');
alter table cms.drafts enable trigger drafts_keep_replaced;

select * from finish();
rollback;
