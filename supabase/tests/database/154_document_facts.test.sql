-- supabase/tests/database/154_document_facts.test.sql
-- What a link to a document can say of it (20270102110000_document_facts.sql; MD-12): the three reads
-- that content is projected from give a file's size and pages, the row's own, and agree with each
-- other, so a preview, the check before a commit and the build all say the same of a file.
-- The keys an asset object holds are pinned in 118, and who may call the functions in 010 and 118.
begin;
\ir _helpers.sql
select plan(5);

create function tests.k(p_key text) returns uuid
language sql
set search_path = ''
as $$ select ('00000000-0000-4000-8000-00000000' || p_key)::uuid $$;
grant execute on function tests.k(text) to service_role;

select tests.seed();
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, pages, has_text, created_by)
  select tests.k(k), tests.tenant('labak'), tests.tenant('labak')::text || '/' || tests.k(k)::text || '/' || f, f,
         'application/pdf', b, null, null, repeat('a', 64), p, true, tests.persona('editor_labak')
  from (values ('5401', 'skyrsla.pdf', 2516582, 18), ('5402', 'gamalt.pdf', 90000, null)) as v(k, f, b, p);
insert into cms.entries (id, tenant_id, type, slug, created_by)
  values (tests.entry('c541'), tests.tenant('labak'), 'news', 'skyrsla', tests.persona('editor_labak'));
create temporary table body on commit drop as
  select jsonb_build_object('a', jsonb_build_object('_ref', tests.k('5401'), '_kind', 'asset'),
                            'b', jsonb_build_object('_ref', tests.k('5402'), '_kind', 'asset')) as v;
insert into cms.drafts (entry_id, tenant_id, schema_version, data, updated_by)
  select tests.entry('c541'), tests.tenant('labak'), 1, v, tests.persona('editor_labak') from body;
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by)
  select tests.revision('d541'), tests.tenant('labak'), tests.entry('c541'), 1, 1, v, 'Skýrsla', tests.persona('editor_labak') from body;
update cms.entries set published_rev_id = tests.revision('d541'), published_draft_version = 1,
                       first_published_at = now(), last_published_at = now()
  where id = tests.entry('c541');
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, status, attempts)
  values (tests.k('e541'), tests.tenant('labak'), tests.entry('c541'), 'publish', 1, tests.persona('editor_labak'), 'pending', 0);

select tests.act_as_service();
create temporary table facts on commit drop as
  select 'preview' as read, x ->> 'id' as id, x -> 'bytes' as bytes, x -> 'pages' as pages
  from jsonb_array_elements(api.worker_preview_draft(tests.tenant('labak'), tests.entry('c541')) -> 'assets') as x
  union all
  select 'request', x ->> 'id', x -> 'bytes', x -> 'pages'
  from jsonb_array_elements(api.worker_read_request(tests.k('e541')) -> 'refs') as x;
create temporary table rel on commit drop as select r.id from api.worker_begin_release(tests.tenant('labak')) as r;
insert into facts
  select 'release', x ->> 'id', x -> 'bytes', x -> 'pages'
  from jsonb_array_elements(api.worker_release_snapshot_v2((select id from rel)) -> 'assets') as x;

select is((select count(*)::int from facts), 6, 'each of the three reads returns both files');
select is((select array_agg(distinct bytes) from facts where id = tests.k('5401')::text), array['2516582'::jsonb], 'the size is the row''s, the same in all three');
select is((select array_agg(distinct pages) from facts where id = tests.k('5401')::text), array['18'::jsonb], 'and so are the pages');
select is((select array_agg(distinct bytes) from facts where id = tests.k('5402')::text), array['90000'::jsonb], 'a file from before pages were counted has its size');
select is((select array_agg(distinct pages) from facts where id = tests.k('5402')::text), array['null'::jsonb], 'and a null where they are not known');

select * from finish();
rollback;
