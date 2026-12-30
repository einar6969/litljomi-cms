-- supabase/tests/database/150_asset_names.test.sql
-- A file's name, a PDF's facts, the registration that brings them, and the library by entry
-- (20261231100000_asset_names.sql; Phase V, increment 7; decision 116; spec §4.3, §4.5, §4.6, §5.6).
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx):
--   labak a001 bolla.jpg (used by the drafts of c171 and c172), a002 skjal.pdf (used by c171, published), a003 laus.png (unused)
--   demo  b001 demo.png (used by c179)
begin;
\ir _helpers.sql
select plan(53);

create function tests.k(p_key text) returns uuid
language sql
set search_path = ''
as $$ select ('00000000-0000-4000-8000-00000000' || p_key)::uuid $$;
create function tests.ref(p_key text) returns jsonb
language sql
set search_path = ''
as $$ select pg_catalog.jsonb_build_object('_ref', tests.k(p_key), '_kind', 'asset', 'alt', '') $$;
-- api.register_upload of a file of its own path, with what a case changes; 'ok' or the error's word.
create function tests.upload(p_key text, p_tenant text, p_filename text default 'mynd.jpg', p_name text default null, p_alt text default null,
                             p_pages int default null, p_text boolean default null, p_path text default null) returns text
language plpgsql
set search_path = ''
as $$
declare v_pdf boolean := p_filename like '%.pdf';
begin
  perform api.register_upload(tests.k(p_key), tests.tenant(p_tenant),
    coalesce(p_path, tests.tenant(p_tenant)::text || '/' || tests.k(p_key)::text || '/' || p_filename), p_filename,
    case when v_pdf then 'application/pdf' else 'image/jpeg' end, 1000, case when v_pdf then null else 80 end,
    case when v_pdf then null else 60 end, repeat('c', 64), p_name, p_alt, p_pages, p_text);
  return 'ok';
exception when others then
  return case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
end;
$$;
create function tests.rename(p_key text, p_name text) returns text
language plpgsql
set search_path = ''
as $$
begin
  return api.rename_asset(tests.k(p_key), p_name);
exception when others then
  return case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
end;
$$;
grant execute on function tests.k(text), tests.ref(text), tests.rename(text, text),
  tests.upload(text, text, text, text, text, int, boolean, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. The catalog.
create temporary table new_functions (sig text primary key) on commit drop;
insert into new_functions values
  ('api.register_upload(uuid,uuid,text,text,text,bigint,integer,integer,text,text,text,integer,boolean)'),
  ('api.rename_asset(uuid,text)');
select is_empty($$ select sig from new_functions where to_regprocedure(sig) is null $$, 'the two functions exist');
select is_empty($$ select p.oid::regprocedure::text from pg_proc p
     where p.oid in (select to_regprocedure(sig) from new_functions union all select 'private.audit_asset_rename()'::regprocedure)
       and (p.prosecdef or not coalesce(p.proconfig @> array['search_path=""'], false)) $$,
  'they and the audit''s trigger function run as their caller, with an empty search_path');
select set_eq($$ select p.oid::regprocedure::text, a.grantee::regrole::text from pg_proc p, aclexplode(p.proacl) a
     where p.oid in (select to_regprocedure(sig) from new_functions) $$,
  $$ select to_regprocedure(sig)::text, g from new_functions, (values ('postgres'), ('authenticated')) as v (g) $$,
  'EXECUTE for authenticated only (besides the owner)');
select is_empty($$ select a.grantee::regrole::text from pg_proc p, aclexplode(p.proacl) a
     where p.oid = 'private.audit_asset_rename()'::regprocedure and a.grantee <> p.proowner $$, 'nobody can call the trigger function');
select ok((select c.reloptions @> array['security_invoker=true'] from pg_class c where c.oid = 'api.asset_use_list'::regclass),
  'asset_use_list is security_invoker');
select set_eq($$ select a.grantee::regrole::text, a.privilege_type from pg_class c, aclexplode(c.relacl) a
     where c.oid = 'api.asset_use_list'::regclass and a.grantee <> c.relowner $$, $$ values ('authenticated', 'SELECT') $$,
  'asset_use_list: SELECT for authenticated only');
select is((select array_agg(a.attname::text order by a.attnum) from pg_attribute a where a.attrelid = 'api.asset_use_list'::regclass and a.attnum > 0),
  array['entry_id', 'type', 'title', 'in_draft', 'in_published', 'entry_updated_at', 'id', 'tenant_id', 'name', 'mime', 'kind', 'width',
        'height', 'bytes', 'created_at', 'default_alt', 'missing_alt', 'thumb_path', 'archived_at', 'search_text'],
  'asset_use_list columns: no document''s data');
select set_eq($$ select r, n from (values ('api.asset_list'), ('api.trash_list')) as v (r), aclexplode((select relacl from pg_class where oid = v.r::regclass)) a,
                   lateral (select a.grantee::regrole::text) as g (n) where n <> 'postgres' $$,
  $$ values ('api.asset_list', 'authenticated'), ('api.trash_list', 'authenticated') $$, 'the replaced views keep their grants');

-- ---------------------------------------------------------------------------
-- Fixtures.
select tests.seed();
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by, created_at)
select tests.k(v.k), tests.tenant(v.t), tests.tenant(v.t)::text || '/' || tests.k(v.k)::text || '/' || v.f, v.f, v.m, 1000, v.w, v.w,
       repeat(v.h, 64), tests.persona('editor_' || v.t), v.at::timestamptz
from (values ('a001', 'labak', 'bolla.jpg', 'image/jpeg', 80, 'a', '2026-11-01'), ('a002', 'labak', 'skjal.pdf', 'application/pdf', null, 'b', '2026-11-02'),
             ('a003', 'labak', 'laus.png', 'image/png', 80, 'a', '2026-11-03'), ('b001', 'demo', 'demo.png', 'image/png', 80, 'a', '2026-11-04'))
  as v (k, t, f, m, w, h, at);
insert into cms.entries (id, tenant_id, type, slug, created_by) values
  (tests.k('c171'), tests.tenant('labak'), 'news', 'bollur', tests.persona('editor_labak')),
  (tests.k('c172'), tests.tenant('labak'), 'news', 'braud', tests.persona('editor_labak')),
  (tests.k('c179'), tests.tenant('demo'), 'news', 'demo', tests.persona('editor_demo'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by) values
  (tests.k('c171'), tests.tenant('labak'), 1, jsonb_build_object('image', tests.ref('a001'), 'gallery', jsonb_build_array(tests.ref('a001'))), 'Bollufrétt', tests.persona('editor_labak')),
  (tests.k('c172'), tests.tenant('labak'), 1, jsonb_build_object('image', tests.ref('a001')), 'Brauðfrétt', tests.persona('editor_labak')),
  (tests.k('c179'), tests.tenant('demo'), 1, jsonb_build_object('image', tests.ref('b001')), 'Demo', tests.persona('editor_demo'));
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by) values
  (tests.k('d171'), tests.tenant('labak'), tests.k('c171'), 1, 1, jsonb_build_object('image', tests.ref('a002')), 'Bollufrétt', tests.persona('editor_labak'));
update cms.entries set published_rev_id = tests.k('d171'), published_draft_version = 1, first_published_at = now(), last_published_at = now()
where id = tests.k('c171');
delete from cms.audit_log;
delete from cms.activity;

-- ---------------------------------------------------------------------------
-- 2. The checks hold for every writer (owner context).
create temporary table bad_names (name text primary key) on commit drop;
insert into bad_names values (''), (' x'), ('x '), (E'x\ny'), (E'x\ty'), (E'x\x7fy'), (repeat('þ', 201));
create function tests.name_state(p_name text) returns text language plpgsql set search_path = '' as $$
begin update cms.assets set display_name = p_name where id = tests.k('a003'); return 'stored'; exception when others then return sqlstate; end $$;
select is_empty($$ select name from bad_names where tests.name_state(name) <> '23514' $$, 'an empty, padded, broken or overlong name is refused');
select is(tests.name_state(repeat('þ', 200)), 'stored', 'a name of 200 characters is stored (characters, not bytes)');
select throws_ok($$ update cms.assets set pages = 3 where id = tests.k('a001') $$, '23514', null, 'an image has no pages');
select throws_ok($$ update cms.assets set has_text = false where id = tests.k('a001') $$, '23514', null, 'nor a text layer');
select throws_ok($$ update cms.assets set pages = 0 where id = tests.k('a002') $$, '23514', null, 'a PDF has at least one page');
update cms.assets set display_name = null where id = tests.k('a003');
delete from cms.audit_log;

-- ---------------------------------------------------------------------------
-- 3. Registration.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.upload('e001', 'labak', 'thorunn-a-fundi.jpg', '  Þórunn á fundi.jpg ', ' Þórunn talar í ræðustól ', null, null), 'ok', 'an image is registered');
select results_eq($$ select name, filename, default_alt, pages, has_text, sha256 from api.asset_list where id = tests.k('e001') $$,
  $$ values ('Þórunn á fundi.jpg', 'thorunn-a-fundi.jpg', 'Þórunn talar í ræðustól', null::int, null::boolean, repeat('c', 64)) $$,
  'with its name and the alt text it carried, trimmed; its path''s name is its own');
select is(tests.upload('e002', 'labak', 'skyrsla.pdf', 'skyrsla.pdf', '   ', 18, false), 'ok', 'a PDF is registered');
select results_eq($$ select name, default_alt, pages, has_text from api.asset_list where id = tests.k('e002') $$,
  $$ values ('skyrsla.pdf', null::text, 18, false) $$, 'with its pages and what was found of text; a blank alt text is none');
select is(tests.upload('e003', 'labak'), 'ok', 'a name, an alt text and the two facts may all be missing');
select is(tests.upload('e004', 'demo'), 'not_found', 'another tenant''s: not_found');
select is(tests.upload('e004', 'labak', 'a/b.jpg'), 'forbidden', 'a filename with a slash is refused');
select is(tests.upload('e004', 'labak', 'a.jpg', null, null, null, null, tests.tenant('labak')::text || '/' || tests.k('e003')::text || '/a.jpg'), 'forbidden',
  'and a path that is not the file''s own');
select is(tests.upload('e004', 'labak', 'a.jpg', null, repeat('a', 1001)), '23514', 'an alt text past the limit is refused by the check');
select is(tests.upload('e004', 'labak', 'a.jpg', null, null, 3), '23514', 'an image with pages too');
select tests.act_as(tests.persona('outsider'));
select is(tests.upload('e004', 'labak'), 'not_found', 'an outsider: not_found');
select tests.act_as_anon();
select is(tests.upload('e004', 'labak'), '42501', 'anon: not executable');
select tests.act_as_owner();
select results_eq($$ select display_name, created_by, details_version, details_pending_since is null from cms.assets where id in (tests.k('e001'), tests.k('e002')) order by id $$,
  $$ values ('Þórunn á fundi.jpg', tests.persona('editor_labak'), 1, true), (null, tests.persona('editor_labak'), 1, true) $$,
  'a name equal to the filename is not kept; the registration is the file''s first version and nothing waits for a release');
select set_eq($$ select kind, count(*)::int from cms.activity group by kind $$, $$ values ('asset.uploaded', 3) $$,
  'the activity record: three uploads, and no change of details');
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.upload('e004', 'labak'), 'tenant_inactive', 'a suspended tenant: tenant_inactive');
select is(tests.rename('a001', 'x'), 'tenant_inactive', 'a rename too');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('labak');
delete from cms.audit_log;
delete from cms.activity;

-- ---------------------------------------------------------------------------
-- 4. Renaming.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.rename('a001', '  Rjómabollur á bolludegi '), 'Rjómabollur á bolludegi', 'a rename answers the name, trimmed');
select is(tests.rename('a001', 'Rjómabollur á bolludegi'), 'Rjómabollur á bolludegi', 'the same name again changes nothing');
select is(tests.rename('a001', E'a\nb'), '23514', 'a name with a line break is refused');
select is(tests.rename('b001', 'Mitt'), 'not_found', 'another tenant''s file: not_found');
select is(tests.rename('ffff', 'Mitt'), 'not_found', 'a file that does not exist: the same');
select is(tests.rename('a002', 'Ársskýrsla.pdf'), 'Ársskýrsla.pdf', 'a PDF is renamed too');
select is(tests.rename('a002', '  '), 'skjal.pdf', 'a blank name gives the file its own back');
select is(tests.rename('a003', null), 'laus.png', 'and so does none');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is(tests.rename('a001', 'x'), 'not_found', 'a platform admin without a membership: not_found');
select tests.act_as_owner();
select results_eq($$ select display_name, filename, original_path, details_version, details_pending_since is null from cms.assets where id = tests.k('a001') $$,
  $$ select 'Rjómabollur á bolludegi', 'bolla.jpg', tests.tenant('labak')::text || '/' || tests.k('a001')::text || '/bolla.jpg', 1, true $$,
  'the path, its name and the version of the file''s details stay, and nothing waits for a release');
select results_eq($$ select action, actor_id, target_id, details from cms.audit_log order by id $$,
  $$ values ('asset.renamed', tests.persona('editor_labak'), tests.k('a001'), '{"filename": "bolla.jpg", "display_name": "Rjómabollur á bolludegi"}'::jsonb),
            ('asset.renamed', tests.persona('editor_labak'), tests.k('a002'), '{"filename": "skjal.pdf", "display_name": "Ársskýrsla.pdf"}'),
            ('asset.renamed', tests.persona('editor_labak'), tests.k('a002'), '{"filename": "skjal.pdf", "display_name": null}') $$,
  'the audit log has each rename that changed a name, and who');
select is_empty($$ select 1 from cms.activity $$, 'the editors'' activity has none');

-- ---------------------------------------------------------------------------
-- 5. Where the name shows.
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select id from api.asset_list where search_text ilike '%rjómabollur%' $$, $$ values (tests.k('a001')) $$, 'a file is found by its name');
select results_eq($$ select id from api.asset_list where search_text ilike '%bolla.jpg%' $$, $$ values (tests.k('a001')) $$, 'and still by the file''s own');
select results_eq($$ select name from api.asset_list order by name_order, id $$,
  $$ values ('laus.png'), ('mynd.jpg'), ('Rjómabollur á bolludegi'), ('skjal.pdf'), ('skyrsla.pdf'), ('Þórunn á fundi.jpg') $$, 'names in Icelandic order');
select results_eq($$ select id from api.asset_list where sha256 = repeat('a', 64) order by id $$, $$ values (tests.k('a001')), (tests.k('a003')) $$,
  'an identical file is found by its hash, in the caller''s tenants only');
select lives_ok($$ select api.save_asset_detail_fields(tests.k('a001'), array['caption'], null, null, null, 'Bollur', null) $$, 'a detail is changed');
select results_eq($$ select filename from api.tenant_activity(tests.tenant('labak')) where kind = 'details' $$, $$ values ('Rjómabollur á bolludegi') $$,
  'the activity names the file by the name it has');
select tests.act_as_owner();
update cms.assets set display_name = 'Laus mynd' where id = tests.k('a003');
select tests.act_as(tests.persona('editor_labak'));
select is((select result from api.trash_assets(array[tests.k('a003')])), 'trashed', 'a file goes to the trash');
select results_eq($$ select title from api.trash_list where kind = 'asset' $$, $$ values ('Laus mynd') $$, 'the trash names it so too');

-- ---------------------------------------------------------------------------
-- 6. The library by entry.
select results_eq($$ select entry_id, id, title, name, in_draft, in_published from api.asset_use_list order by entry_id, id $$,
  $$ values (tests.k('c171'), tests.k('a001'), 'Bollufrétt', 'Rjómabollur á bolludegi', true, false),
            (tests.k('c171'), tests.k('a002'), 'Bollufrétt', 'skjal.pdf', false, true),
            (tests.k('c172'), tests.k('a001'), 'Brauðfrétt', 'Rjómabollur á bolludegi', true, false) $$,
  'a row per entry and file, the draft''s and the published''s, each once however often it is used');
select results_eq($$ select id from api.asset_use_list where search_text ilike '%brauðfrétt%' $$, $$ values (tests.k('a001')) $$, 'a search finds an entry''s files by its title');
select tests.act_as(tests.persona('editor_demo'));
select results_eq($$ select entry_id, id from api.asset_use_list $$, $$ values (tests.k('c179'), tests.k('b001')) $$, 'another tenant''s editor sees their own alone');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is_empty($$ select 1 from api.asset_use_list $$, 'a platform admin without a membership: nothing');

select * from finish();
rollback;
