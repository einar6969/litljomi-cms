-- supabase/tests/database/120_status_by_content.test.sql
-- An entry's status by content (20261203120000_status_by_content.sql; Einar's report 2026-12-03:
-- an alt text typed and deleted again left a published singleton at „Óbirtar breytingar"):
--   1. The rule, through the trigger: object keys holding null, "", [] or {} count as absent at
--      every depth, and a key emptied by that too, up to 4 levels of such a chain; array elements,
--      false, 0 and " " are values; `": ""` or `": {}` inside a string is text, not an empty value
--      (keys are [A-Za-z0-9_-] only: extract_refs); another schema version is a change.
--   2. api.entry_list and api.entry_detail, as the labak editor, for each field kind: a draft
--      whose version moved past the published one is 'published' when its content is the
--      published revision's (an edit undone, key order, an optional field cleared back to empty),
--      and 'changed' when it differs. The two views agree on every row.
--   3. cms.drafts.same_as_published and its trigger: set on every write whatever the writer sent,
--      writable by no API role; an unpublished entry is 'draft' whatever it says; the trigger sorts
--      after the other BEFORE triggers.
--   4. Grants: nothing new in private is executable by an API role (010_catalog's check is
--      unchanged); the views keep theirs. That neither view reads drafts.data or revisions.data is
--      116_editor_limits' first check.
-- The field shapes are the form's (apps/cms/src/editor/form/fields): an image is
-- {_ref, _kind, alt}, a rich-text document is ProseMirror JSON, a list item is {_key, value}. The
-- focal point belongs to the asset (update_asset), not to the entry's content, so it never moves an
-- entry's status. Singletons are entries of a singleton type: the same views, the same rows.
--
-- Fixtures (owner context): labak entries cb01..cb1f, each published at draft version 1 with the
-- published content, its revision db01..db1f; then the draft is saved once or more (each save adds
-- 1 to its version), as the editor's autosave does.
begin;
\ir _helpers.sql
select plan(21);

select tests.seed();
-- The asset every image here names (references are checked against real rows).
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by) values
  ('00000000-0000-4000-8000-00000000f001', tests.tenant('labak'),
   tests.tenant('labak')::text || '/00000000-0000-4000-8000-00000000f001/a.jpg',
   'a.jpg', 'image/jpeg', 1000, 800, 600, repeat('a', 64), tests.persona('editor_labak'));

-- Publishes an entry with p_published, then saves the draft once per element of p_saves.
create function tests.fixture(p_key text, p_published jsonb, p_saves jsonb[], p_schema int default 1) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_entry uuid := tests.entry('c' || p_key);
  v_revision uuid := tests.revision('d' || p_key);
  v_save jsonb;
begin
  insert into cms.entries (id, tenant_id, type, slug, created_by)
  values (v_entry, tests.tenant('labak'), 'news', 's' || p_key, tests.persona('editor_labak'));
  insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
  values (v_entry, tests.tenant('labak'), 1, p_published, 'T', tests.persona('editor_labak'));
  insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by)
  values (v_revision, tests.tenant('labak'), v_entry, 1, 1, p_published, 'T', tests.persona('editor_labak'));
  update cms.entries set published_rev_id = v_revision, published_draft_version = 1,
    first_published_at = now(), last_published_at = now() where id = v_entry;
  foreach v_save in array p_saves loop
    update cms.drafts set data = v_save, schema_version = p_schema where entry_id = v_entry;
  end loop;
end;
$$;

-- An image as the form writes it, and a rich-text document with one paragraph.
create function tests.img(p_alt text) returns jsonb language sql as $$
  select jsonb_build_object('_ref', '00000000-0000-4000-8000-00000000f001', '_kind', 'asset', 'alt', p_alt) $$;
create function tests.doc(p_text text) returns jsonb language sql as $$
  select jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object('type', 'paragraph',
    'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', p_text))))) $$;

-- ---------------------------------------------------------------------------
-- 1. The rule, through the trigger (owner context; each entry published, then saved once).
select tests.fixture('b20', '{"a": "x"}', array['{"a": "x", "b": "", "c": null, "d": {"e": "", "f": null}}'::jsonb]);
select tests.fixture('b21', '{"a": "x"}', array['{"a": "x", "l": []}'::jsonb]);
select tests.fixture('b22', '{"a": "x"}', array['{"a": "x", "g": {}}'::jsonb]);
select tests.fixture('b23', '{"l": ["a", ""]}', array['{"l": ["a"]}'::jsonb]);
select tests.fixture('b24', '{"a": "x"}', array['{"a": "x", "f": false}'::jsonb]);
select tests.fixture('b25', '{"a": "x"}', array['{"a": "x", "s": " "}'::jsonb]);
select tests.fixture('b26', '{"a": "x"}', array['{"a": "x", "t": "y\": \"\"", "u": "y\": {}"}'::jsonb]);
select tests.fixture('b27', '{"a": "x"}', array['{"a": "x", "p": {"q": {"r": {"s": ""}}}}'::jsonb]);
select tests.fixture('b28', '{"a": "x"}', array['{"a": "x", "p": {"q": {"r": {"s": {"t": ""}}}}}'::jsonb]);
select tests.fixture('b29', '{"b": 2, "a": 1}', array['{"a": 1, "b": 2, "c": ""}'::jsonb]);
select results_eq($$ select d.entry_id, d.same_as_published from cms.drafts d
     where d.entry_id = any (array[tests.entry('cb20'), tests.entry('cb21'), tests.entry('cb22'), tests.entry('cb23'),
       tests.entry('cb24'), tests.entry('cb25'), tests.entry('cb26'), tests.entry('cb27'), tests.entry('cb28'),
       tests.entry('cb29')]) order by 1 $$,
  $$ values (tests.entry('cb20'), true), (tests.entry('cb21'), true), (tests.entry('cb22'), true),
            (tests.entry('cb23'), false), (tests.entry('cb24'), false), (tests.entry('cb25'), false),
            (tests.entry('cb26'), false), (tests.entry('cb27'), true), (tests.entry('cb28'), false),
            (tests.entry('cb29'), true) $$,
  'the rule: null, "", [] and {} keys are absent at every depth, a chain of four that empties too, not five; '
  'an array''s "", false and " " are values; `": ""` and `": {}` inside a string are text; key order never matters');

-- ---------------------------------------------------------------------------
-- 2. The views, one entry per case.
select tests.fixture('b01', jsonb_build_object('title', 'Myndir', 'image', tests.img('')),
  array[jsonb_build_object('title', 'Myndir', 'image', tests.img('e')), jsonb_build_object('title', 'Myndir', 'image', tests.img(''))]);
select tests.fixture('b02', jsonb_build_object('title', 'Myndir', 'image', tests.img('Hús')),
  array[jsonb_build_object('title', 'Myndir', 'image', tests.img('Húsx')), jsonb_build_object('title', 'Myndir', 'image', tests.img('Hús'))]);
select tests.fixture('b03', jsonb_build_object('title', 'Myndir', 'image', tests.img('Hús')),
  array[jsonb_build_object('title', 'Myndir', 'image', tests.img('Hús á hól'))]);
-- An image published without an alt key (an import), saved with alt "".
select tests.fixture('b04', '{"image": {"_ref": "00000000-0000-4000-8000-00000000f001", "_kind": "asset"}}',
  array['{"image": {"_kind": "asset", "_ref": "00000000-0000-4000-8000-00000000f001", "alt": ""}}'::jsonb]);
-- Text: typed and deleted (the form leaves the key out); written as "" or null by an import.
select tests.fixture('b05', '{"title": "A"}', array['{"title": "A", "location": "e"}'::jsonb, '{"title": "A"}'::jsonb]);
select tests.fixture('b06', '{"title": "A"}', array['{"title": "A", "location": ""}'::jsonb]);
select tests.fixture('b07', '{"title": "A", "location": null}', array['{"title": "A"}'::jsonb]);
select tests.fixture('b08', '{"title": "A"}', array['{"title": "B"}'::jsonb]);
-- Rich text: an edit undone; null attributes the editor adds; a changed word.
select tests.fixture('b09', jsonb_build_object('body', tests.doc('Halló')),
  array[jsonb_build_object('body', tests.doc('Hallóe')), jsonb_build_object('body', tests.doc('Halló'))]);
select tests.fixture('b0a', jsonb_build_object('body', tests.doc('Halló')),
  array[jsonb_build_object('body', jsonb_set(tests.doc('Halló'), '{content,0,attrs}', '{"textAlign": null}'))]);
select tests.fixture('b0b', jsonb_build_object('body', tests.doc('Halló')), array[jsonb_build_object('body', tests.doc('Bless'))]);
-- A rich-text image's alt and caption: typed and deleted, then changed.
select tests.fixture('b0c', '{"body": {"type": "doc", "content": [{"type": "image", "attrs": {"asset": {"_ref": "00000000-0000-4000-8000-00000000f001", "_kind": "asset"}, "alt": "A"}}]}}',
  array['{"body": {"type": "doc", "content": [{"type": "image", "attrs": {"asset": {"_ref": "00000000-0000-4000-8000-00000000f001", "_kind": "asset"}, "alt": "A", "caption": ""}}]}}'::jsonb]);
select tests.fixture('b0d', '{"body": {"type": "doc", "content": [{"type": "image", "attrs": {"asset": {"_ref": "00000000-0000-4000-8000-00000000f001", "_kind": "asset"}, "alt": "A"}}]}}',
  array['{"body": {"type": "doc", "content": [{"type": "image", "attrs": {"asset": {"_ref": "00000000-0000-4000-8000-00000000f001", "_kind": "asset"}, "alt": "A", "caption": "Mynd"}}]}}'::jsonb]);
-- References: one chosen and cleared again; one changed.
select tests.fixture('b0e', '{"title": "A"}',
  array['{"title": "A", "related": {"_ref": "00000000-0000-4000-8000-00000000cb01", "_kind": "entry"}}'::jsonb, '{"title": "A"}'::jsonb]);
select tests.fixture('b0f', '{"related": {"_ref": "00000000-0000-4000-8000-00000000cb01", "_kind": "entry"}}',
  array['{"related": {"_ref": "00000000-0000-4000-8000-00000000cb02", "_kind": "entry"}}'::jsonb]);
-- Lists: an empty one where the published one had none; an item's alt typed and deleted; reordered.
select tests.fixture('b10', '{"title": "A"}', array['{"title": "A", "program": {"gallery": []}}'::jsonb]);
select tests.fixture('b11', jsonb_build_object('gallery', jsonb_build_array(jsonb_build_object('_key', 'k1', 'value', tests.img('')))),
  array[jsonb_build_object('gallery', jsonb_build_array(jsonb_build_object('_key', 'k1', 'value', tests.img('x')))),
        jsonb_build_object('gallery', jsonb_build_array(jsonb_build_object('_key', 'k1', 'value', tests.img(''))))]);
select tests.fixture('b12', '{"gallery": [{"_key": "k1", "value": 1}, {"_key": "k2", "value": 2}]}',
  array['{"gallery": [{"_key": "k2", "value": 2}, {"_key": "k1", "value": 1}]}'::jsonb]);
-- Video: a caption typed and deleted; the address changed.
select tests.fixture('b13', '{"video": {"url": "https://youtu.be/a"}}',
  array['{"video": {"url": "https://youtu.be/a", "caption": "e"}}'::jsonb, '{"video": {"url": "https://youtu.be/a", "caption": ""}}'::jsonb]);
select tests.fixture('b14', '{"video": {"url": "https://youtu.be/a"}}', array['{"video": {"url": "https://youtu.be/b"}}'::jsonb]);
-- A boolean or number set where none was published is a change; so is another schema version.
select tests.fixture('b15', '{"title": "A"}', array['{"title": "A", "freeEntry": false}'::jsonb]);
select tests.fixture('b16', '{"title": "A"}', array['{"title": "A", "capacity": 0}'::jsonb]);
select tests.fixture('b17', '{"title": "A"}', array['{"title": "A"}'::jsonb], 2);

select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select id, draft_version, published_draft_version from api.entry_list where id = tests.entry('cb01') $$,
  $$ values (tests.entry('cb01'), 3, 1) $$, 'the image alt typed and deleted: two saves, the draft is at version 3');
select results_eq($$ select id, status from api.entry_list where id = any (array[
         tests.entry('cb01'), tests.entry('cb02'), tests.entry('cb04'), tests.entry('cb05'), tests.entry('cb06'),
         tests.entry('cb07'), tests.entry('cb09'), tests.entry('cb0a'), tests.entry('cb0c'), tests.entry('cb0e'),
         tests.entry('cb10'), tests.entry('cb11'), tests.entry('cb13')]) order by id $$,
  $$ values (tests.entry('cb01'), 'published'::text), (tests.entry('cb02'), 'published'), (tests.entry('cb04'), 'published'),
            (tests.entry('cb05'), 'published'), (tests.entry('cb06'), 'published'), (tests.entry('cb07'), 'published'),
            (tests.entry('cb09'), 'published'), (tests.entry('cb0a'), 'published'), (tests.entry('cb0c'), 'published'),
            (tests.entry('cb0e'), 'published'), (tests.entry('cb10'), 'published'), (tests.entry('cb11'), 'published'),
            (tests.entry('cb13'), 'published') $$,
  'entry_list: an edit undone, an import''s empty value and a cleared optional field are the published content');
select results_eq($$ select id, status from api.entry_list where id = any (array[
         tests.entry('cb03'), tests.entry('cb08'), tests.entry('cb0b'), tests.entry('cb0d'), tests.entry('cb0f'),
         tests.entry('cb12'), tests.entry('cb14'), tests.entry('cb15'), tests.entry('cb16'), tests.entry('cb17')]) order by id $$,
  $$ values (tests.entry('cb03'), 'changed'::text), (tests.entry('cb08'), 'changed'), (tests.entry('cb0b'), 'changed'),
            (tests.entry('cb0d'), 'changed'), (tests.entry('cb0f'), 'changed'), (tests.entry('cb12'), 'changed'),
            (tests.entry('cb14'), 'changed'), (tests.entry('cb15'), 'changed'), (tests.entry('cb16'), 'changed'),
            (tests.entry('cb17'), 'changed') $$,
  'entry_list: a changed alt, text, word, caption, reference, order, address, boolean, number or schema version is a change');
select results_eq($$ select id, status from api.entry_detail where id::text like '00000000-0000-4000-8000-00000000cb%' order by id $$,
  $$ select id, status from api.entry_list where id::text like '00000000-0000-4000-8000-00000000cb%' order by id $$,
  'entry_detail derives the same status as entry_list on every row');
select is((api.entry_detail_by_id(tests.entry('cb01')))->>'status', 'published',
  'entry_detail_by_id (the entry page''s read) gives the status by content');
select results_eq($$ select count(*)::int from api.entry_list where status = 'changed' and id::text like '00000000-0000-4000-8000-00000000cb%' $$,
  $$ values (15) $$, 'the status filter (status = changed) counts by content');

-- An editor save brings it back too: the draft saved with the published content through
-- api.save_draft (the autosave's call), after a different one.
select is(api.save_draft(tests.entry('cb08'), 2, '{"title": "A"}', 1, 'T', null), 3, 'save_draft: the draft at version 3');
select is((select status from api.entry_list where id = tests.entry('cb08')), 'published',
  'the published content saved again by the editor reads published');

-- A published entry with an unchanged version stays published; never published stays draft.
select tests.act_as_owner();
insert into cms.entries (id, tenant_id, type, slug, created_by)
  values (tests.entry('cb30'), tests.tenant('labak'), 'news', 'sb30', tests.persona('editor_labak'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
  values (tests.entry('cb30'), tests.tenant('labak'), 1, '{}', 'T', tests.persona('editor_labak'));
select tests.act_as(tests.persona('editor_labak'));
select is((select status from api.entry_list where id = tests.entry('cb30')), 'draft', 'a draft never published is draft');

-- Another tenant's editor sees none of these rows.
select tests.act_as(tests.persona('editor_demo'));
select is_empty($$ select 1 from api.entry_list where id::text like '00000000-0000-4000-8000-00000000cb%' $$,
  'the demo editor sees no labak entry');

-- ---------------------------------------------------------------------------
-- 3. The record and its trigger.
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ update cms.drafts set same_as_published = true where entry_id = tests.entry('cb03') $$, '42501', null,
  'an editor cannot write same_as_published');
select throws_ok($$ insert into cms.drafts (entry_id, tenant_id, schema_version, same_as_published)
     values (tests.entry('cb03'), tests.tenant('labak'), 1, true) $$, '42501', null,
  'an editor cannot insert it either');
select tests.act_as_service();
select throws_ok($$ update cms.drafts set same_as_published = true where entry_id = tests.entry('cb03') $$, '42501', null,
  'service_role cannot write same_as_published');
-- The owner can name the column, and the trigger still decides.
select tests.act_as_owner();
update cms.drafts set same_as_published = true where entry_id = tests.entry('cb03');
select is((select same_as_published from cms.drafts where entry_id = tests.entry('cb03')), false,
  'the trigger sets the record whatever the writer sent');
update cms.drafts set same_as_published = false, data = jsonb_build_object('title', 'Myndir', 'image', tests.img('Hús'))
  where entry_id = tests.entry('cb03');
select is((select same_as_published from cms.drafts where entry_id = tests.entry('cb03')), true,
  'the alt changed back to the published one: the record is true');
-- Unpublished, the entry is 'draft' (the filter's "unpublished") whatever the record says.
update cms.entries set published_rev_id = null, published_draft_version = null where id = tests.entry('cb03');
select is((select status from api.entry_list where id = tests.entry('cb03')), 'draft', 'an unpublished entry is draft');
select is((select array_agg(t.tgname::text order by t.tgname) from pg_trigger t
     where t.tgrelid = 'cms.drafts'::regclass and not t.tgisinternal and (t.tgtype & 2) = 2),
  array['drafts_bump_version', 'drafts_force_actor', 'drafts_same_as_published'],
  'drafts_same_as_published is the last BEFORE trigger on cms.drafts');

-- ---------------------------------------------------------------------------
-- 4. Grants.
select tests.act_as_owner();
select is_empty($$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and p.proname = 'drafts_same_as_published'
       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
            or has_function_privilege('service_role', p.oid, 'execute')) $$,
  'the trigger function is executable by no API role (a trigger needs no EXECUTE grant)');
select ok((select bool_and(c.reloptions @> array['security_invoker=true']) and count(*) = 2
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'api' and c.relname in ('entry_detail', 'entry_list')),
  'both views are still security_invoker');
select ok(has_table_privilege('authenticated', 'api.entry_list', 'SELECT') and has_table_privilege('authenticated', 'api.entry_detail', 'SELECT')
          and not has_table_privilege('anon', 'api.entry_list', 'SELECT') and not has_table_privilege('anon', 'api.entry_detail', 'SELECT'),
  'the views keep their grants: SELECT for authenticated, nothing for anon');

select * from finish();
rollback;
