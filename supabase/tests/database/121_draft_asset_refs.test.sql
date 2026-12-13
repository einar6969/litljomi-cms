-- supabase/tests/database/121_draft_asset_refs.test.sql
-- api.draft_asset_refs (20261213010000_draft_asset_refs.sql), the content list's thumbnails:
--   1. The view: security_invoker, its columns, SELECT for authenticated only.
--   2. As an editor: a draft's file references with their jsonpath, its own tenants' only; entry
--      references and entries in the trash are left out; a save that changes the image changes
--      the row (draft_refs' triggers).
--   3. An outsider and anon see nothing.
begin;
\ir _helpers.sql
select plan(10);

select tests.seed();
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by) values
  ('00000000-0000-4000-8000-00000000a121', tests.tenant('labak'),
   tests.tenant('labak')::text || '/00000000-0000-4000-8000-00000000a121/a.jpg', 'a.jpg', 'image/jpeg', 1000, 800, 600, repeat('a', 64), tests.persona('editor_labak')),
  ('00000000-0000-4000-8000-00000000a122', tests.tenant('labak'),
   tests.tenant('labak')::text || '/00000000-0000-4000-8000-00000000a122/b.jpg', 'b.jpg', 'image/jpeg', 1000, 800, 600, repeat('b', 64), tests.persona('editor_labak')),
  ('00000000-0000-4000-8000-00000000a123', tests.tenant('demo'),
   tests.tenant('demo')::text || '/00000000-0000-4000-8000-00000000a123/c.jpg', 'c.jpg', 'image/jpeg', 1000, 800, 600, repeat('c', 64), tests.persona('editor_demo'));

-- An entry with its draft (owner context).
create function tests.entry_with(p_key text, p_tenant text, p_data jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare v_entry uuid := tests.entry(p_key);
begin
  insert into cms.entries (id, tenant_id, type, slug, created_by)
  values (v_entry, tests.tenant(p_tenant), 'news', 's' || p_key, tests.persona('editor_' || p_tenant));
  insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
  values (v_entry, tests.tenant(p_tenant), 1, p_data, 'T', tests.persona('editor_' || p_tenant));
  return v_entry;
end; $$;

create function tests.img(p_id text) returns jsonb language sql as $$
  select jsonb_build_object('_ref', p_id, '_kind', 'asset', 'alt', '') $$;

-- labak: one entry with an image and a list of images, one with an entry reference only, one in the trash; demo: one image.
select tests.entry_with('c121', 'labak', jsonb_build_object('image', tests.img('00000000-0000-4000-8000-00000000a121'),
  'images', jsonb_build_array(jsonb_build_object('_key', 'k1', 'value', tests.img('00000000-0000-4000-8000-00000000a122')))));
select tests.entry_with('c122', 'labak', jsonb_build_object('related', jsonb_build_object('_ref', tests.entry('c121'), '_kind', 'entry')));
select tests.entry_with('c123', 'labak', jsonb_build_object('image', tests.img('00000000-0000-4000-8000-00000000a121')));
update cms.entries set archived_at = now() where id = tests.entry('c123');
select tests.entry_with('c124', 'demo', jsonb_build_object('image', tests.img('00000000-0000-4000-8000-00000000a123')));

-- 1. The view.
select ok(coalesce((select c.reloptions @> array['security_invoker=true'] from pg_class c where c.oid = 'api.draft_asset_refs'::regclass), false),
  'api.draft_asset_refs is security_invoker');
select is((select array_agg(a.attname::text order by a.attnum) from pg_attribute a
           where a.attrelid = 'api.draft_asset_refs'::regclass and a.attnum > 0 and not a.attisdropped),
  array['tenant_id', 'entry_id', 'type', 'path', 'asset_id'], 'its columns');
select set_eq($$ select case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, a.privilege_type
                 from pg_class c, aclexplode(c.relacl) a where c.oid = 'api.draft_asset_refs'::regclass and a.grantee <> c.relowner $$,
  $$ values ('authenticated', 'SELECT') $$, 'SELECT for authenticated only');

-- 2. As the labak editor.
select tests.act_as(tests.persona('editor_labak'));
select set_eq($$ select entry_id, path, asset_id from api.draft_asset_refs $$,
  $$ values (tests.entry('c121'), '$."image"', '00000000-0000-4000-8000-00000000a121'::uuid),
            (tests.entry('c121'), '$."images"[0]."value"', '00000000-0000-4000-8000-00000000a122'::uuid) $$,
  'the editor sees their own drafts'' file references with their paths: no entry reference, nothing in the trash, nothing of demo');
select is((select type from api.draft_asset_refs limit 1), 'news', 'with the entry''s type');
select tests.act_as_owner();
update cms.drafts set data = jsonb_build_object('image', tests.img('00000000-0000-4000-8000-00000000a122')) where entry_id = tests.entry('c121');
select tests.act_as(tests.persona('editor_labak'));
select set_eq($$ select path, asset_id from api.draft_asset_refs where entry_id = tests.entry('c121') $$,
  $$ values ('$."image"', '00000000-0000-4000-8000-00000000a122'::uuid) $$,
  'a save that changes the images changes the rows');

select tests.act_as(tests.persona('editor_demo'));
select set_eq($$ select entry_id from api.draft_asset_refs $$, $$ values (tests.entry('c124')) $$, 'the demo editor sees demo''s only');

-- 3. Nobody else.
select tests.act_as(tests.persona('outsider'));
select is_empty($$ select 1 from api.draft_asset_refs $$, 'an outsider sees nothing');
select tests.act_as_owner();
select ok(not has_table_privilege('anon', 'api.draft_asset_refs', 'SELECT'), 'anon cannot read it');
select ok(not has_table_privilege('service_role', 'api.draft_asset_refs', 'SELECT'), 'service_role cannot read it');

select * from finish();
rollback;
