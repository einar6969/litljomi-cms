-- supabase/tests/database/143_entry_uses.test.sql
-- api.entry_uses (20261230100000_entry_uses.sql): the entries that refer to an entry.
--   1. The function: SECURITY INVOKER, stable, an empty search_path, EXECUTE for authenticated only.
--   2. As an editor: drafts and current published revisions, never an older revision, never the draft
--      of an entry in the trash.
--   3. Nobody else: another tenant's member, a non-member, a platform admin at aal2 and anon.
begin;
\ir _helpers.sql
select plan(15);

select tests.seed();

create function tests.entry_with(p_key text, p_tenant text, p_data jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  insert into cms.entries (id, tenant_id, type, slug, created_by)
  values (tests.entry(p_key), tests.tenant(p_tenant), 'news', 's' || p_key, tests.persona('editor_' || p_tenant));
  insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
  values (tests.entry(p_key), tests.tenant(p_tenant), 1, p_data, 'Titill ' || p_key, tests.persona('editor_' || p_tenant));
end; $$;
create function tests.rel(p_key text) returns jsonb language sql as $$
  select jsonb_build_object('related', jsonb_build_object('_ref', tests.entry(p_key), '_kind', 'entry')) $$;
-- A committed revision of an entry, current or not.
create function tests.revise(p_key text, p_rev text, p_version bigint, p_data jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  insert into cms.revisions (id, entry_id, tenant_id, draft_version, schema_version, data, title, requested_by)
  select tests.revision(p_rev), e.id, e.tenant_id, p_version, 1, p_data, 'Titill', e.created_by from cms.entries e where e.id = tests.entry(p_key);
end; $$;

select tests.entry_with('c100', 'labak', '{}');
select tests.entry_with('c101', 'labak', tests.rel('c100'));        -- draft only
select tests.entry_with('c102', 'labak', '{}');                     -- published only
select tests.revise('c102', 'd102', 1, tests.rel('c100'));
update cms.entries set published_rev_id = tests.revision('d102') where id = tests.entry('c102');
select tests.entry_with('c103', 'labak', tests.rel('c100'));        -- both
select tests.revise('c103', 'd103', 1, tests.rel('c100'));
update cms.entries set published_rev_id = tests.revision('d103') where id = tests.entry('c103');
select tests.entry_with('c104', 'labak', '{}');                     -- an older revision only
select tests.revise('c104', 'd104', 1, tests.rel('c100'));
select tests.revise('c104', 'd105', 2, '{}');
update cms.entries set published_rev_id = tests.revision('d105') where id = tests.entry('c104');
select tests.entry_with('c105', 'labak', tests.rel('c100'));        -- in the trash
update cms.entries set archived_at = now() where id = tests.entry('c105');
select tests.entry_with('c200', 'demo', '{}');
select tests.entry_with('c201', 'demo', tests.rel('c200'));

-- 1. The function.
select ok((select not p.prosecdef and p.provolatile = 's' and p.proconfig @> array['search_path=""']
           from pg_proc p where p.oid = 'api.entry_uses(uuid)'::regprocedure), 'invoker, stable, an empty search_path');
select set_eq($$ select case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end
                 from pg_proc p, aclexplode(p.proacl) a
                 where p.oid = 'api.entry_uses(uuid)'::regprocedure and a.grantee <> p.proowner $$,
  array['authenticated'], 'EXECUTE for authenticated only');

-- 2. The editor.
select tests.act_as(tests.persona('editor_labak'));
select set_eq($$ select (u ->> 'entry_id')::uuid, u ->> 'where' from jsonb_array_elements(api.entry_uses(tests.entry('c100'))) u $$,
  $$ values (tests.entry('c101'), 'draft'), (tests.entry('c102'), 'published'), (tests.entry('c103'), 'draft'), (tests.entry('c103'), 'published') $$,
  'drafts and current published revisions; no older revision, and no draft in the trash');
select is((select u from jsonb_array_elements(api.entry_uses(tests.entry('c100'))) u where u ->> 'entry_id' = tests.entry('c101')::text),
  jsonb_build_object('entry_id', tests.entry('c101'), 'type', 'news', 'title', 'Titill c101', 'where', 'draft'), 'a row holds the id, type, title and place, and nothing else');
select is(api.entry_uses(tests.entry('c101')), '[]'::jsonb, 'an entry nothing refers to has an empty list, not null');
select lives_ok($$ select api.entry_uses(tests.entry('c105')) $$, 'an entry in the trash is answered too');
select throws_ok($$ select api.entry_uses(tests.entry('c200')) $$, 'P0001', 'not_found', 'another tenant''s entry is not_found');
select throws_ok($$ select api.entry_uses(tests.entry('cfff')) $$, 'P0001', 'not_found', 'and so is an id that is no entry: the two can''t be told apart');
select throws_ok($$ select api.entry_uses(null) $$, 'P0001', 'not_found', 'and null');

-- 3. Nobody else.
select tests.act_as(tests.persona('editor_demo'));
select is(jsonb_array_length(api.entry_uses(tests.entry('c200'))), 1, 'the demo editor reads demo''s');
select throws_ok($$ select api.entry_uses(tests.entry('c100')) $$, 'P0001', 'not_found', 'and not labak''s');
select tests.act_as(tests.persona('outsider'));
select throws_ok($$ select api.entry_uses(tests.entry('c100')) $$, 'P0001', 'not_found', 'a non-member: not_found');
select tests.act_as(tests.persona('revoked'));
select throws_ok($$ select api.entry_uses(tests.entry('c100')) $$, 'P0001', 'not_found', 'a revoked editor: not_found');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select throws_ok($$ select api.entry_uses(tests.entry('c100')) $$, 'P0001', 'not_found', 'a platform admin at aal2: not_found');
select tests.act_as_anon();
select throws_ok($$ select api.entry_uses(tests.entry('c100')) $$, '42501', null, 'anon may not execute it');

select tests.act_as_owner();
select * from finish();
rollback;
