-- supabase/tests/database/144_entry_list_order.test.sql
-- api.entry_list's order and search columns (20261230101000_entry_list_order.sql):
--   1. The view: security_invoker, its columns in order, SELECT for authenticated only.
--   2. title_order and detail_order: Icelandic order, nulls last.
--   3. status_rank agrees with `status`, and tells a withdrawn entry from a draft.
--   4. search_text: the title, the fact and the slug.
--   5. RLS: another tenant's member, a non-member and a platform admin at aal2 see none of it.
begin;
\ir _helpers.sql
select plan(12);

select tests.seed();

create function tests.titled(p_key text, p_title text, p_detail text default null, p_tenant text default 'labak') returns void
language plpgsql set search_path = '' as $$
begin
  insert into cms.entries (id, tenant_id, type, slug, created_by)
  values (tests.entry(p_key), tests.tenant(p_tenant), 'news', 's' || p_key, tests.persona('editor_' || p_tenant));
  insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, preview_detail, updated_by)
  values (tests.entry(p_key), tests.tenant(p_tenant), 1, '{"body": "leyndarmal"}', p_title, p_detail, tests.persona('editor_' || p_tenant));
end; $$;

select tests.titled('c401', 'Örn', 'Þjónn');
select tests.titled('c402', 'Æska', 'Aðstoð');
select tests.titled('c403', 'Þoka', null);
select tests.titled('c404', 'Zeta', 'Ás');
select tests.titled('c405', 'Bára', 'Barn');
select tests.titled('c406', 'Ásta', 'Ýr');
select tests.titled('c407', 'Azra', 'Ys');
select tests.titled('c408', 'anna', 'Ömmur');
select tests.titled('c409', null, 'Ella');
select tests.titled('c440', 'Demó', null, 'demo');

-- 1. The view.
select ok(coalesce((select c.reloptions @> array['security_invoker=true'] from pg_class c where c.oid = 'api.entry_list'::regclass), false),
  'api.entry_list is security_invoker');
select is((select array_agg(a.attname::text order by a.attnum) from pg_attribute a
           where a.attrelid = 'api.entry_list'::regclass and a.attnum > 0 and not a.attisdropped),
  array['id', 'tenant_id', 'type', 'slug', 'title', 'sort_at', 'draft_version', 'published_draft_version', 'status', 'archived_at', 'updated_at',
        'first_published_at', 'order_position', 'preview_detail', 'updated_by', 'title_order', 'detail_order', 'status_rank', 'search_text'],
  'its columns: the first fifteen as before, then the four');
select set_eq($$ select case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, a.privilege_type
                 from pg_class c, aclexplode(c.relacl) a where c.oid = 'api.entry_list'::regclass and a.grantee <> c.relowner $$,
  $$ values ('authenticated', 'SELECT') $$, 'SELECT for authenticated only');

-- 2. The order, as the editor.
select tests.act_as(tests.persona('editor_labak'));
select is(array(select title from api.entry_list where type = 'news' order by title_order nulls last, id),
  array['anna', 'Azra', 'Ásta', 'Bára', 'Zeta', 'Þoka', 'Æska', 'Örn', null],
  'title_order: a before á, and þ, æ and ö after z, whatever the case; no title last');
select is(array(select title from api.entry_list where type = 'news' order by title_order desc nulls last, id),
  array['Örn', 'Æska', 'Þoka', 'Zeta', 'Bára', 'Ásta', 'Azra', 'anna', null], 'and the other way round, no title still last');
select is(array(select preview_detail from api.entry_list where type = 'news' order by detail_order nulls last, id),
  array['Aðstoð', 'Ás', 'Barn', 'Ella', 'Ys', 'Ýr', 'Þjónn', 'Ömmur', null], 'detail_order the same way');

-- 3. The rank.
select tests.act_as_owner();
insert into cms.revisions (id, entry_id, tenant_id, draft_version, schema_version, data, title, requested_by)
select tests.revision('d40' || n), tests.entry('c40' || n), tests.tenant('labak'), 1, 1, '{"body": "leyndarmal"}', 'T', tests.persona('editor_labak')
from generate_series(2, 6) as n;
update cms.entries set published_rev_id = tests.revision('d402'), published_draft_version = 1, first_published_at = now() where id = tests.entry('c402');  -- published
update cms.entries set published_rev_id = tests.revision('d403'), published_draft_version = 1, first_published_at = now() where id = tests.entry('c403');  -- published, then withdrawn
update cms.entries set published_rev_id = null, published_draft_version = null where id = tests.entry('c403');
update cms.entries set published_rev_id = tests.revision('d404'), published_draft_version = 1, first_published_at = now() where id = tests.entry('c404');  -- changed
update cms.drafts set data = '{"body": "annad"}', version = 2 where entry_id = tests.entry('c404');
update cms.entries set published_rev_id = tests.revision('d405'), published_draft_version = 1, first_published_at = now() where id = tests.entry('c405');  -- an edit undone
update cms.drafts set data = '{"body": "annad"}', version = 2 where entry_id = tests.entry('c405');
update cms.drafts set data = '{"body": "leyndarmal"}', version = 3 where entry_id = tests.entry('c405');
update cms.entries set published_rev_id = tests.revision('d406'), published_draft_version = 1, first_published_at = now() where id = tests.entry('c406');  -- in the trash
update cms.entries set archived_at = now() where id = tests.entry('c406');
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select status, status_rank, first_published_at is not null from api.entry_list
                     where id in (tests.entry('c401'), tests.entry('c402'), tests.entry('c403'), tests.entry('c404'), tests.entry('c405'), tests.entry('c406')) order by id $$,
  $$ values ('draft', 1, false), ('published', 4, true), ('draft', 2, true), ('changed', 3, true), ('published', 4, true), ('archived', 5, true) $$,
  'status_rank: draft 1, withdrawn 2, changed 3, published 4 (an edit undone too), in the trash 5');

-- 4. The searched text.
select is((select search_text from api.entry_list where id = tests.entry('c401')), E'Örn\nÞjónn\nsc401', 'search_text: the title, the fact and the slug');
select is((select search_text from api.entry_list where id = tests.entry('c409')), E'Ella\nsc409', 'without what an entry lacks');
select is_empty($$ select 1 from api.entry_list where search_text ilike '%leyndarmal%' or search_text ilike '%annad%' $$, 'and nothing of the document');

-- 5. Nobody else.
select tests.act_as(tests.persona('editor_demo'));
select set_eq($$ select search_text from api.entry_list $$, array[E'Demó\nsc440'], 'the demo editor sees demo''s only');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is_empty($$ select 1 from api.entry_list $$, 'a platform admin at aal2 sees none');

select tests.act_as_owner();
select * from finish();
rollback;
