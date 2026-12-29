-- supabase/tests/database/146_create_and_copy.test.sql
-- An entry made together with its first draft, and the checks of a copied one
-- (20261230110000_create_and_copy.sql; spec §4.3, §4.5, §4.6, §5.5, §6.1).
--   1. The catalog: grants, policies, the functions' and the view's grantees, the key's index, no view with the key.
--   2. Making an entry: the draft, its list columns, the actor; and api.create_entry as before.
--   3. Once for each key: the same key answers the same entry and writes nothing; another type, another maker,
--      another tenant.
--   4. What it refuses, each with nothing left behind; parity with api.create_entry.
--   5. **A copy of a published entry is an unpublished draft with no publication state and no history**
--      (Einar, 2026-12-29), clause by clause.
--   6. The checks: read, settled one or all, by members only; never searchable; gone with the entry.
--
-- Fixtures (owner context): c601 labak, published twice, moved, with a slug, a request, activity and a replaced
-- draft: everything a copy must not have.
begin;
\ir _helpers.sql
select plan(77);

select tests.seed();
insert into cms.entries (id, tenant_id, type, slug, order_key, created_by) values
  (tests.entry('c601'), tests.tenant('labak'), 'news', 'frumrit', 5, tests.persona('editor_labak')),
  (tests.entry('c604'), tests.tenant('demo'), 'news', 'demo', null, tests.persona('editor_demo'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, sort_at, preview_detail, updated_by) values
  (tests.entry('c601'), tests.tenant('labak'), 1, '{"title": "Frumrit", "price": 4900}', 'Frumrit', '2026-05-01', 'kr.', tests.persona('editor_labak')),
  (tests.entry('c604'), tests.tenant('demo'), 1, '{"title": "Demo"}', 'Demo', null, null, tests.persona('editor_demo'));
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by) values
  (tests.revision('d601'), tests.tenant('labak'), tests.entry('c601'), 1, 1, '{"title": "Frumrit", "price": 4900}', 'Frumrit', tests.persona('editor_labak'));
update cms.entries set published_rev_id = tests.revision('d601'), published_draft_version = 1,
  first_published_at = '2026-06-01', last_published_at = '2026-06-02' where id = tests.entry('c601');
insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, status) values
  (tests.tenant('labak'), tests.entry('c601'), 'publish', 1, tests.persona('editor_labak'), 'committed');
insert into cms.replaced_drafts (tenant_id, entry_id, draft_version, schema_version, data, reason, saved_at) values
  (tests.tenant('labak'), tests.entry('c601'), 1, 1, '{"title": "x"}', 'other', now());

create function tests.outcome(p_sql text) returns text
language plpgsql
set search_path = ''
as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || case when sqlstate = 'P0001' then ' ' || sqlerrm else '' end;
end;
$$;
grant execute on function tests.outcome(text) to anon, authenticated, service_role;
-- A key by its last digit, and a create with what a test does not care about filled in.
create function tests.key(n int) returns uuid language sql set search_path = '' as $$ select ('00000000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function tests.make(p_key uuid, p_tenant text default 'labak', p_type text default 'news', p_title text default 'Ný', p_checks jsonb default '[]') returns jsonb
language sql
set search_path = ''
as $$
  select api.create_entry_with_draft(tests.tenant(p_tenant), p_type, p_key, pg_catalog.jsonb_build_object('title', p_title), 1, p_title, null, null, p_checks)
$$;
create function tests.checks(n int) returns jsonb
language sql
set search_path = ''
as $$ select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('place', 'p' || i, 'value_hash', pg_catalog.repeat('a', 64))), '[]') from pg_catalog.generate_series(1, n) i $$;
grant execute on function tests.key(int), tests.make(uuid, text, text, text, jsonb), tests.checks(int) to anon, authenticated, service_role;
create temporary table made (n int, answer jsonb) on commit drop;
grant select, insert on made to authenticated;

-- ---------------------------------------------------------------------------
-- 1. The catalog.
select table_privs_are('cms', 'copy_checks', 'authenticated', array['SELECT', 'INSERT', 'DELETE'], 'copy_checks: an editor reads, adds and settles');
select table_privs_are('cms', 'copy_checks', 'service_role', array[]::text[], 'service_role: nothing');
select table_privs_are('cms', 'copy_checks', 'anon', array[]::text[], 'anon: nothing');
select is_empty($$ select r, col from unnest(array['authenticated', 'service_role', 'anon']) r, tests.column_privs(r, 'cms.copy_checks') where priv = 'UPDATE' $$, 'and nobody changes one');
select policies_are('cms', 'copy_checks', array['copy_checks_select_member', 'copy_checks_insert_member', 'copy_checks_delete_member'], 'one member policy for each granted command');
select is_empty($$ select t.p from (
    select unnest(array[qual, with_check]) from pg_policies where schemaname = 'cms' and tablename = 'copy_checks') as t (p)
  where t.p is not null and replace(t.p, 'copy_checks', 'drafts') <> (
    select r.qual from pg_policies r where r.schemaname = 'cms' and r.policyname = 'drafts_select_member') $$,
  'the membership predicate of drafts, character for character');
select set_eq($$ select p.proname::text, a.grantee::regrole::text from pg_proc p, aclexplode(p.proacl) a
     where p.pronamespace = 'api'::regnamespace and p.proname in ('create_entry_with_draft', 'confirm_copied') and a.grantee <> p.proowner $$,
  $$ values ('create_entry_with_draft', 'authenticated'), ('confirm_copied', 'authenticated') $$, 'both functions: authenticated only');
select set_eq($$ select a.grantee::regrole::text, a.privilege_type from pg_class c, aclexplode(c.relacl) a
     where c.oid = 'api.copy_check_list'::regclass and a.grantee <> c.relowner $$, $$ values ('authenticated', 'SELECT') $$, 'the view: SELECT for authenticated only');
select ok((select c.reloptions @> array['security_invoker=true'] from pg_class c where c.oid = 'api.copy_check_list'::regclass), 'and it is security_invoker');
select ok((select not bool_or(p.prosecdef) from pg_proc p where p.pronamespace = 'api'::regnamespace and p.proname in ('create_entry_with_draft', 'confirm_copied')), 'neither function is security definer');
select is((select array_agg(a.attname::text order by k.n) from pg_index i, unnest(i.indkey) with ordinality k(attnum, n), pg_attribute a
     where i.indexrelid = 'cms.entries_tenant_maker_creation_key'::regclass and i.indisunique and a.attrelid = i.indrelid and a.attnum = k.attnum),
  array['tenant_id', 'created_by', 'creation_key'], 'a key is one maker''s, in one tenant');
select is_empty($$ select v.relname from pg_depend d join pg_rewrite w on w.oid = d.objid join pg_class v on v.oid = w.ev_class
     join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
     where d.classid = 'pg_rewrite'::regclass and d.refobjid = 'cms.entries'::regclass and a.attname = 'creation_key' $$, 'no view reads a key');

-- ---------------------------------------------------------------------------
-- 2. Making one.
select tests.act_as(tests.persona('editor_labak'));
insert into made select 1, api.create_entry_with_draft(tests.tenant('labak'), 'news', tests.key(1), '{"title": "Ný", "body": "Selaskoðun"}', 3, 'Ný', '2026-07-01', 'Lýsing');
select is((select answer - 'entry_id' from made where n = 1), '{"version": 1, "created": true}'::jsonb, 'an entry is made');
select results_eq($$ select d.version, d.schema_version, d.data, d.title, d.sort_at, d.preview_detail, d.updated_by from cms.drafts d
     where d.entry_id = (select (answer ->> 'entry_id')::uuid from made where n = 1) $$,
  $$ values (1, 3, '{"title": "Ný", "body": "Selaskoðun"}'::jsonb, 'Ný', '2026-07-01'::timestamptz, 'Lýsing', tests.persona('editor_labak')) $$, 'with what was written as its first draft');
select results_eq($$ select type, slug, singleton, created_by from cms.entries where id = (select (answer ->> 'entry_id')::uuid from made where n = 1) $$,
  $$ values ('news', null::text, false, tests.persona('editor_labak')) $$, 'made by the caller, with no slug');
select results_eq($$ select status, title from api.entry_list where id = (select (answer ->> 'entry_id')::uuid from made where n = 1) $$, $$ values ('draft', 'Ný') $$, 'and it is in the list as a draft');
select is((select count(*)::int from api.search_entries(tests.tenant('labak'), array['news'], 'selaskoðun')), 1, 'found by its text like any draft');
select is((select count(*)::int from cms.copy_checks), 0, 'with nothing to look over');
select ok(api.create_entry(tests.tenant('labak'), 'news', 'eldri', 1) is not null, 'the function the deployed code calls still makes an empty one');

-- ---------------------------------------------------------------------------
-- 3. Once for each key.
insert into made select 2, tests.make(tests.key(1), p_title => 'Önnur', p_checks => tests.checks(2));
select is((select answer from made where n = 2), (select answer || '{"created": false}' from made where n = 1), 'the same key answers the entry made with it');
select is((select data ->> 'title' from cms.drafts where entry_id = (select (answer ->> 'entry_id')::uuid from made where n = 1)), 'Ný', 'and writes nothing into it');
select is((select count(*)::int from cms.copy_checks), 0, 'nor any check');
select is(api.save_draft((select (answer ->> 'entry_id')::uuid from made where n = 2), 1, '{"title": "Tvö"}', 3, 'Tvö', null, null), 2, 'a save at the version answered goes on from it');
select is(tests.make(tests.key(1)) ->> 'version', '1', 'later too it answers version 1');
select is(tests.outcome($$ select api.save_draft((select (answer ->> 'entry_id')::uuid from made where n = 2), 1, '{}', 3, null, null, null) $$), 'P0001 version_conflict',
  'where a save is refused, once anything else has been saved');
select is(tests.outcome($$ select tests.make(tests.key(1), p_type => 'event') $$), 'P0001 not_found', 'a key belongs to one form: another type is not_found');
select tests.act_as_owner();
insert into cms.memberships (tenant_id, user_id, role) values (tests.tenant('labak'), tests.persona('editor_demo'), 'editor');
select tests.act_as(tests.persona('editor_demo'));
insert into made select 3, tests.make(tests.key(1), 'labak');
select ok((select (b.answer ->> 'created')::boolean and a.answer ->> 'entry_id' <> b.answer ->> 'entry_id' from made a, made b where a.n = 1 and b.n = 3),
  'a colleague''s same key makes their own entry: it neither finds nor tells of the first');
insert into made select 4, tests.make(tests.key(1), 'demo');
select ok((select (answer ->> 'created')::boolean from made where n = 4), 'and so in another tenant');
select tests.act_as_owner();
delete from cms.memberships where tenant_id = tests.tenant('labak') and user_id = tests.persona('editor_demo');

-- ---------------------------------------------------------------------------
-- 4. What it refuses, with nothing left behind.
create temporary table before on commit drop as select (select count(*) from cms.entries) as entries, (select count(*) from cms.activity) as activity;
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select tests.make(tests.key(2), 'demo') $$), 'P0001 not_found', 'another tenant is not_found');
select is(tests.outcome($$ select api.create_entry_with_draft(gen_random_uuid(), 'news', tests.key(2), '{}', 1, null, null, null) $$), 'P0001 not_found', 'and so is one that is not there');
select is(tests.outcome($$ select tests.make(null) $$), '22023', 'no key');
select is(tests.outcome($$ select tests.make(tests.key(2), p_checks => tests.checks(201)) $$), '22023', 'more than 200 checks');
select is(tests.outcome($$ select tests.make(tests.key(2), p_checks => '{}') $$), '22023', 'checks that are no list');
select is(tests.outcome($$ select tests.make(tests.key(2), p_checks => null) $$), '22023', 'nor any');
select is(tests.outcome($$ select tests.make(tests.key(2), p_checks => '[{"place": "a", "value_hash": "stutt"}]') $$), '23514', 'a check whose hash is none');
select is(tests.outcome($$ select tests.make(tests.key(2), p_checks => '[{"place": "", "value_hash": "a"}]') $$), '23514', 'or with no place');
select is(tests.outcome($$ select api.create_entry_with_draft(tests.tenant('labak'), 'news', tests.key(2), null, 1, null, null, null) $$), '23502', 'no document');
select is(tests.outcome($$ select api.create_entry_with_draft(tests.tenant('labak'), 'news', tests.key(2), '[]', 1, null, null, null) $$), '23514', 'one that is no object');
select throws_ok($$ insert into cms.entries (id, tenant_id, type, creation_key) values (tests.entry('c6ff'), tests.tenant('labak'), 'news', tests.key(2)) $$, '42501', null, 'nobody chooses an entry''s id');
select throws_ok($$ update cms.entries set creation_key = tests.key(3) $$, '42501', null, 'or changes a key');
select throws_ok($$ insert into cms.drafts (entry_id, tenant_id, schema_version, version) values (tests.entry('c601'), tests.tenant('labak'), 1, 7) $$, '42501', null, 'or a draft''s version');
select throws_ok($$ insert into cms.entries (tenant_id, type, first_published_at) values (tests.tenant('labak'), 'news', now()) $$, '42501', null, 'or anything of publication');
select tests.act_as_owner();
insert into cms.entries (tenant_id, type, singleton, created_by) values (tests.tenant('labak'), 'about', true, tests.persona('editor_labak'));
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select tests.make(tests.key(2), p_type => 'about') $$), tests.outcome($$ select api.create_entry(tests.tenant('labak'), 'about') $$), 'a second entry of a single page: refused as api.create_entry refuses it');
select is(tests.outcome($$ select tests.make(tests.key(2), p_type => 'about') $$), 'P0001 singleton_exists', 'by the same word');
select tests.act_as(tests.persona('revoked'));
select is(tests.outcome($$ select tests.make(tests.key(2)) $$), 'P0001 not_found', 'a former member');
select tests.act_as(tests.persona('outsider'));
select is(tests.outcome($$ select tests.make(tests.key(2)) $$), 'P0001 not_found', 'one without a membership');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is(tests.outcome($$ select tests.make(tests.key(2)) $$), 'P0001 not_found', 'a platform admin at aal2');
select tests.act_as_anon();
select is(tests.outcome($$ select tests.make(tests.key(2)) $$), '42501', 'anon');
select tests.act_as_service();
select is(tests.outcome($$ select tests.make(tests.key(2)) $$), '42501', 'nor the secret key');
select tests.act_as_owner();
select is((select count(*) from cms.entries where type <> 'about'), (select entries from before), 'none of them left an entry');

-- ---------------------------------------------------------------------------
-- 5. A copy of c601, as the editor makes it: its document and list columns, and two places to look over.
select tests.act_as(tests.persona('editor_labak'));
insert into made
select 5, api.create_entry_with_draft(d.tenant_id, 'news', tests.key(5), d.data, d.schema_version, d.title, d.sort_at, d.preview_detail,
  '[{"place": "title", "value_hash": "1111111111111111111111111111111111111111111111111111111111111111"},
    {"place": "price", "value_hash": "2222222222222222222222222222222222222222222222222222222222222222"}]')
from cms.drafts d where d.entry_id = tests.entry('c601');
select tests.act_as_owner();
create temporary view copy as select e.* from cms.entries e where e.id = (select (answer ->> 'entry_id')::uuid from made where n = 5);
select is((select status from api.entry_list where id = (select id from copy)), 'draft', 'a copy of a published entry is an unpublished draft');
select is((select d.data from cms.drafts d where d.entry_id = (select id from copy)), (select data from cms.drafts where entry_id = tests.entry('c601')), 'with the text of the source');
select is((select version from cms.drafts where entry_id = (select id from copy)), 1, 'at version 1');
select is((select same_as_published from cms.drafts where entry_id = (select id from copy)), false, 'not taken for what is published');
select results_eq($$ select published_rev_id, published_draft_version, first_published_at, last_published_at from copy $$,
  $$ values (null::uuid, null::int, null::timestamptz, null::timestamptz) $$, 'nothing published, and no date of publication');
select is((select slug from copy), null, 'no slug carried over');
select is((select order_key from copy), null, 'no place in the manual order');
select is_empty($$ select 1 from cms.revisions where entry_id = (select id from copy) $$, 'no version');
select is_empty($$ select 1 from cms.publish_requests where entry_id = (select id from copy) $$, 'no publish request');
select is_empty($$ select 1 from cms.replaced_drafts where entry_id = (select id from copy) $$, 'none of the source''s replaced drafts');
select results_eq($$ select kind from cms.activity where entry_id = (select id from copy) $$, array['entry.created'], 'and no activity but its own making');
select results_eq($$ select published_rev_id, slug, order_key::text from cms.entries where id = tests.entry('c601') $$,
  $$ values (tests.revision('d601'), 'frumrit', '5') $$, 'the source is as it was');

-- ---------------------------------------------------------------------------
-- 6. The checks.
select tests.act_as(tests.persona('editor_labak'));
select set_eq($$ select place, left(value_hash, 1) from api.copy_check_list where entry_id = (select (answer ->> 'entry_id')::uuid from made where n = 5) $$,
  $$ values ('title', '1'), ('price', '2') $$, 'what to look over is listed');
select tests.act_as(tests.persona('editor_demo'));
select is((select count(*)::int from api.copy_check_list), 0, 'another tenant''s editor sees none of it');
select is(api.confirm_copied((select (answer ->> 'entry_id')::uuid from made where n = 5)), 0, 'and settles none');
select is(tests.outcome($$ insert into cms.copy_checks values (tests.tenant('labak'), tests.entry('c601'), 'x', repeat('a', 64)) $$), '42501', 'nor adds one');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is((select count(*)::int from api.copy_check_list), 0, 'nor does a platform admin see any');
select tests.act_as(tests.persona('editor_labak'));
select is(api.confirm_copied((select (answer ->> 'entry_id')::uuid from made where n = 5), array['price', 'annað']), 1, 'one is settled by its place');
select is(array(select place from api.copy_check_list), array['title'], 'and only that one');
select is(api.confirm_copied((select (answer ->> 'entry_id')::uuid from made where n = 5)), 1, 'then all of them');
select is((select version from cms.drafts where entry_id = (select (answer ->> 'entry_id')::uuid from made where n = 5)), 1, 'without touching the draft');
insert into made select 6, tests.make(tests.key(6), p_checks => tests.checks(200));
select tests.act_as_owner();
delete from cms.entries where id = (select (answer ->> 'entry_id')::uuid from made where n = 6);
select is((select count(*)::int from cms.copy_checks), 0, 'an entry deleted for good takes its checks with it');
-- As it is done: the editor puts it in the trash, and the worker, with the secret key, deletes it for good.
select tests.act_as(tests.persona('editor_labak'));
insert into made select 7, tests.make(tests.key(7), p_checks => tests.checks(3));
select set_config('tests.copy', (select answer ->> 'entry_id' from made where n = 7), true);
select lives_ok($$ select api.trash_entry((select (answer ->> 'entry_id')::uuid from made where n = 7)) $$, 'a copy with checks still open is put in the trash');
select is((select count(*)::int from api.copy_check_list where entry_id = (select (answer ->> 'entry_id')::uuid from made where n = 7)), 3, 'where they are still open');
select tests.act_as_service();
select is(api.purge_entry(current_setting('tests.copy')::uuid, tests.persona('editor_labak')) ->> 'result', 'deleted', 'service_role, which has nothing on the checks, deletes it for good');
select tests.act_as_owner();
select is_empty($$ select 1 from cms.copy_checks where entry_id = current_setting('tests.copy')::uuid $$, 'and they are gone with it');
select is_empty($$ select 1 from cms.draft_text where body ~ 'p1|title|price' $$, 'and no check was ever text to search');

select * from finish();
rollback;
