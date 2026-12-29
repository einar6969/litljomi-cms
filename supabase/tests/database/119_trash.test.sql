-- supabase/tests/database/119_trash.test.sql
-- H2: trash and recovery (20261203100000_trash.sql; docs-1.0:docs/plans/2026-12-03-trash.md sections 1 to
-- 6; spec §4.3, §4.5, §4.6, §4.7, §5.6):
--   1. The catalog: trashed_by and its trigger, the window, the tombstone table, the cascades, the
--      new functions and view with their grants, service_role's DELETE on entries and assets only,
--      archive_* retired.
--   2. api.trash_entry and api.restore_entry: the withdrawal of a published entry, a restore that
--      never publishes, slugs, singletons, trashed_by, the audit events.
--   3. api.trash_assets and api.restore_assets: per-id results, in use, duplicates, the 200 limit.
--   4. api.trash_list and tenant isolation.
--   5. api.purge_entry and api.purge_assets: every result, the cascade, the tombstone and the
--      audit event.
--   6. private.drafts_sync_refs and the tombstone: a reference to a deleted item saves, any other
--      missing target still fails; a publish refuses it (not_found).
--   7. api.worker_purge_expired: the window boundary, blocked items, inactive tenants, idempotence.
--   8. The existing readers with trashed and deleted items (snapshot, preview, summary).
-- The migration's move of archived rows is rehearsed on a database holding rows outside this file
-- (the upgrade rehearsal); here, its statement's effect on a row: no trashed_by, no event.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx). labak, type
-- news unless noted; "trashed" means archived_at = now() unless noted:
--   c901 draft 'Drög', slug drog, never published          trash and restore
--   c902 published d902                                    trash withdraws it; the worker commits
--   c903 singleton footer, live                            trash refused
--   c904 slug sami, never published, trashed; c905 live slug sami
--   c906 slug laest, published once (unpublished), trashed; c907 live slug laest
--   c908 singleton settings, trashed; c909 singleton settings, live
--   c911 live, draft 'Lifandi' refers to a901, a940 and c926
--   c912 live, draft {}, published d912 (refers to a902, c927); its older revision d911 refers to a905, c929
--   c913 trashed, draft refers to a904 and c928
--   c920 trashed, withdrawn and settled: d920 (refers to a906), publish e920 (release r921, cleaned),
--        unpublish e921 (release r922); a site check on site b901; c921's old revision d921 refers to it
--   c921 live, published d922 (no references)
--   c922 trashed, still published d923, its latest committed request a publish (e922)
--   c923 trashed, published once, its unpublish e923 committed and not yet in a release
--   c924 trashed, published once, its unpublish e924 in release r926 above uncleaned r925
--   c925 trashed, a publish pending (e925)
--   c926 trashed, referred to by c911's draft; c927 trashed, by c912's published revision
--   c928 trashed, referred to by c913's (trashed) draft only; c929 by c912's old revision only
--   c930 published d930; c931 published d931 with an unpublish pending (e931); c932 never published,
--        a publish pending (e932)
--   c933 trashed, still published d933, which refers to a912
--   c950 demo, live; c951 demo, trashed
--   labak files a901 to a909, a912, a940 (see the names below); demo files a910 (live), a911
--   releases r921 #9201 (cleaned), r922 #9202, r925 #9205 (lists a908), r926 #9206; site b901
begin;
\ir _helpers.sql
select plan(156);

create function tests.k(p_key text) returns uuid
language plpgsql
set search_path = ''
as $$
begin
  if p_key is null or p_key !~ '^[0-9a-f]{4}$' then
    raise exception 'unknown key: %', coalesce(p_key, '<null>');
  end if;
  return ('00000000-0000-4000-8000-00000000' || p_key)::uuid;
end;
$$;
create function tests.ref(p_key text, p_kind text) returns jsonb
language sql
set search_path = ''
as $$ select pg_catalog.jsonb_build_object('_ref', tests.k(p_key), '_kind', p_kind) $$;
-- A use, as private.trash_uses lists it.
create function tests.use(p_entry text, p_title text, p_where text) returns jsonb
language sql
set search_path = ''
as $$ select pg_catalog.jsonb_build_object('entry_id', tests.k(p_entry), 'type', 'news', 'title', p_title, 'where', p_where) $$;
-- The purge's result for one entry or file, as the service role (p_actor: a persona or null).
create function tests.purge_e(p_key text, p_actor uuid) returns text
language sql
set search_path = ''
as $$ select api.purge_entry(tests.k(p_key), p_actor) ->> 'result' $$;
create function tests.purge_a(p_key text, p_actor uuid) returns text
language sql
set search_path = ''
as $$ select p.result from api.purge_assets(array[tests.k(p_key)], p_actor) as p $$;
-- A statement's SQLSTATE and message, or 'ok'.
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
grant execute on function tests.k(text), tests.ref(text, text), tests.use(text, text, text),
  tests.purge_e(text, uuid), tests.purge_a(text, uuid), tests.outcome(text)
  to anon, authenticated, service_role;

select tests.seed();

-- Entries.
insert into cms.entries (id, tenant_id, type, slug, singleton, created_by) values
  (tests.k('c901'), tests.tenant('labak'), 'news', 'drog', false, tests.persona('editor_labak')),
  (tests.k('c902'), tests.tenant('labak'), 'news', 'birt', false, tests.persona('editor_labak')),
  (tests.k('c903'), tests.tenant('labak'), 'footer', null, true, tests.persona('editor_labak')),
  (tests.k('c904'), tests.tenant('labak'), 'news', 'sami', false, tests.persona('editor_labak')),
  (tests.k('c906'), tests.tenant('labak'), 'news', 'laest', false, tests.persona('editor_labak')),
  (tests.k('c908'), tests.tenant('labak'), 'settings', null, true, tests.persona('editor_labak'));
update cms.entries set archived_at = now() where id in (tests.k('c904'), tests.k('c906'), tests.k('c908'));
insert into cms.entries (id, tenant_id, type, slug, singleton, created_by) values
  (tests.k('c905'), tests.tenant('labak'), 'news', 'sami', false, tests.persona('editor_labak')),
  (tests.k('c907'), tests.tenant('labak'), 'news', 'laest', false, tests.persona('editor_labak')),
  (tests.k('c909'), tests.tenant('labak'), 'settings', null, true, tests.persona('editor_labak'));
insert into cms.entries (id, tenant_id, type, created_by)
select tests.k(k), tests.tenant(t), 'news', tests.persona(case when t = 'labak' then 'editor_labak' else 'editor_demo' end)
from (values ('c911', 'labak'), ('c912', 'labak'), ('c913', 'labak'), ('c920', 'labak'), ('c921', 'labak'),
             ('c922', 'labak'), ('c923', 'labak'), ('c924', 'labak'), ('c925', 'labak'), ('c926', 'labak'),
             ('c927', 'labak'), ('c928', 'labak'), ('c929', 'labak'), ('c930', 'labak'), ('c931', 'labak'),
             ('c932', 'labak'), ('c933', 'labak'), ('c950', 'demo'), ('c951', 'demo')) as v (k, t);
update cms.entries set first_published_at = now() - interval '1 day'
  where id in (tests.k('c906'), tests.k('c920'), tests.k('c923'), tests.k('c924'));

-- Files.
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by)
select tests.k(k), tests.tenant(t), tests.tenant(t)::text || '/' || tests.k(k)::text || '/' || f, f, 'image/jpeg', b, 10, 10,
       repeat('a', 64), tests.persona(case when t = 'labak' then 'editor_labak' else 'editor_demo' end)
from (values ('a901', 'labak', 'drog.jpg', 1001), ('a902', 'labak', 'birt.jpg', 1002), ('a903', 'labak', 'ekkert.jpg', 1003),
             ('a904', 'labak', 'rusl.jpg', 1004), ('a905', 'labak', 'saga.jpg', 1005), ('a906', 'labak', 'dregin.jpg', 1006),
             ('a907', 'labak', 'opinber.jpg', 1007), ('a908', 'labak', 'utgafa.jpg', 1008), ('a909', 'labak', 'lifandi.jpg', 1009),
             ('a912', 'labak', 'enn-birt.jpg', 1012), ('a940', 'labak', 'gamalt.jpg', 1040),
             ('a910', 'demo', 'demo.jpg', 1010), ('a911', 'demo', 'demo-rusl.jpg', 1011)) as v (k, t, f, b);
update cms.assets set public_path = 'labak/' || tests.k('a907')::text || '/opinber.jpg' where id = tests.k('a907');

-- Drafts (their references are written by the trigger).
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
select e.id, e.tenant_id, 1, '{}', 'Færsla ' || right(e.id::text, 4),
       tests.persona(case when e.tenant_id = tests.tenant('labak') then 'editor_labak' else 'editor_demo' end)
from cms.entries e;
update cms.drafts set title = 'Drög' where entry_id = tests.k('c901');
update cms.drafts set title = 'Lifandi',
  data = jsonb_build_object('img', tests.ref('a901', 'asset'), 'old', tests.ref('a940', 'asset'), 'link', tests.ref('c926', 'entry'))
  where entry_id = tests.k('c911');
update cms.drafts set title = 'Birt' where entry_id = tests.k('c912');
update cms.drafts set data = jsonb_build_object('img', tests.ref('a904', 'asset'), 'link', tests.ref('c928', 'entry'))
  where entry_id = tests.k('c913');

-- Revisions and publication state.
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by, committed_at)
select tests.k(r), tests.tenant('labak'), tests.k(e), 1, 1, d, 'Útgáfa ' || r, tests.persona('editor_labak'), now() - interval '1 day'
from (values ('d902', 'c902', '{}'::jsonb),
             ('d911', 'c912', jsonb_build_object('img', tests.ref('a905', 'asset'), 'link', tests.ref('c929', 'entry'))),
             ('d912', 'c912', jsonb_build_object('img', tests.ref('a902', 'asset'), 'link', tests.ref('c927', 'entry'))),
             ('d920', 'c920', jsonb_build_object('img', tests.ref('a906', 'asset'))),
             ('d921', 'c921', jsonb_build_object('link', tests.ref('c920', 'entry'))),
             ('d922', 'c921', '{}'),
             ('d923', 'c922', '{}'),
             ('d930', 'c930', '{}'),
             ('d931', 'c931', '{}'),
             ('d933', 'c933', jsonb_build_object('img', tests.ref('a912', 'asset')))) as v (r, e, d);
update cms.entries e set published_rev_id = tests.k(v.r), published_draft_version = 1,
                         first_published_at = coalesce(e.first_published_at, now() - interval '1 day'),
                         last_published_at = now() - interval '1 day'
from (values ('c902', 'd902'), ('c912', 'd912'), ('c921', 'd922'), ('c922', 'd923'), ('c930', 'd930'), ('c931', 'd931'),
             ('c933', 'd933')) as v (e, r)
where e.id = tests.k(v.e);

-- Releases, a site, requests and a site check.
insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at, cleaned_at, public_assets) values
  (tests.k('a921'), tests.tenant('labak'), 9201, 'delivered', 'labak/releases/9201.json', now() - interval '6 hours', now() - interval '6 hours', now() - interval '3 hours', '{}'),
  (tests.k('a922'), tests.tenant('labak'), 9202, 'delivered', 'labak/releases/9202.json', now() - interval '5 hours', now() - interval '5 hours', null, '{}'),
  (tests.k('a925'), tests.tenant('labak'), 9205, 'delivered', 'labak/releases/9205.json', now() - interval '4 hours', now() - interval '4 hours', null, array[tests.k('a908')]),
  (tests.k('a926'), tests.tenant('labak'), 9206, 'delivered', 'labak/releases/9206.json', now() - interval '3 hours', now() - interval '3 hours', null, '{}');
insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active) values
  (tests.k('b901'), tests.tenant('labak'), 'https://a.example', 'https://a.example/r', tests.k('bf01'), true);
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, revision_id, release_id) values
  (tests.k('e920'), tests.tenant('labak'), tests.k('c920'), 'publish', 1, tests.persona('editor_labak'), now() - interval '7 hours', 'committed', tests.k('d920'), tests.k('a921')),
  (tests.k('e921'), tests.tenant('labak'), tests.k('c920'), 'unpublish', null, tests.persona('editor_labak'), now() - interval '5 hours 30 minutes', 'committed', null, tests.k('a922')),
  (tests.k('e922'), tests.tenant('labak'), tests.k('c922'), 'publish', 1, tests.persona('editor_labak'), now() - interval '7 hours', 'committed', tests.k('d923'), tests.k('a921')),
  (tests.k('e923'), tests.tenant('labak'), tests.k('c923'), 'unpublish', null, tests.persona('editor_labak'), now() - interval '10 minutes', 'committed', null, null),
  (tests.k('e924'), tests.tenant('labak'), tests.k('c924'), 'unpublish', null, tests.persona('editor_labak'), now() - interval '3 hours 30 minutes', 'committed', null, tests.k('a926')),
  (tests.k('e925'), tests.tenant('labak'), tests.k('c925'), 'publish', 1, tests.persona('editor_labak'), now() - interval '1 minute', 'pending', null, null),
  (tests.k('e931'), tests.tenant('labak'), tests.k('c931'), 'unpublish', null, tests.persona('editor_labak'), now() - interval '1 minute', 'pending', null, null),
  (tests.k('e932'), tests.tenant('labak'), tests.k('c932'), 'publish', 1, tests.persona('editor_labak'), now() - interval '1 minute', 'pending', null, null);
insert into cms.site_entry_checks (site_id, entry_id, tenant_id, request_id, revision_id, status, attempts)
values (tests.k('b901'), tests.k('c920'), tests.tenant('labak'), tests.k('e920'), tests.k('d920'), 'confirmed', 1);

-- The trash, set by the owner (trashed_by stays null: auth.uid() is null here).
update cms.entries set archived_at = now()
  where id in (tests.k('c913'), tests.k('c920'), tests.k('c922'), tests.k('c923'), tests.k('c924'), tests.k('c925'),
               tests.k('c926'), tests.k('c927'), tests.k('c928'), tests.k('c929'), tests.k('c933'), tests.k('c951'));
update cms.assets set archived_at = now() where id in (tests.k('a907'), tests.k('a908'), tests.k('a912'));

-- ---------------------------------------------------------------------------
-- 1. The catalog.
select set_eq($$ select c.relname::text, a.atttypid::regtype::text, a.attnotnull, a.atthasdef
     from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid
     where c.oid in ('cms.entries'::regclass, 'cms.assets'::regclass) and a.attname = 'trashed_by' $$,
  $$ values ('entries', 'uuid', false, false), ('assets', 'uuid', false, false) $$,
  'entries and assets have trashed_by uuid, nullable, no default');
select is_empty($$ select * from tests.column_privs('authenticated', 'cms.entries') where col = 'trashed_by'
                   union all select * from tests.column_privs('authenticated', 'cms.assets') where col = 'trashed_by'
                   union all select * from tests.column_privs('service_role', 'cms.entries') where col = 'trashed_by'
                   union all select * from tests.column_privs('service_role', 'cms.assets') where col = 'trashed_by' $$,
  'no role may insert or update trashed_by');
select is(private.trash_window(), interval '30 days', 'the window is 30 days');
select columns_are('cms', 'purged_items', array['tenant_id', 'id', 'kind', 'purged_at', 'purged_by'], 'purged_items columns');
select col_is_pk('cms', 'purged_items', array['tenant_id', 'id'], 'purged_items key is (tenant_id, id)');
select fk_ok('cms', 'purged_items', array['tenant_id'], 'cms', 'tenants', array['id'], 'purged_items.tenant_id references tenants');
select policies_are('cms', 'purged_items', array['purged_items_select_member'], 'purged_items: one select policy for members');
select ok((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'cms.purged_items'::regclass), 'RLS on purged_items');
select table_privs_are('cms', 'purged_items', 'authenticated', array['SELECT'], 'authenticated: select only on purged_items');
select table_privs_are('cms', 'purged_items', 'service_role', array['SELECT'], 'service_role: table-level select only on purged_items');
select set_eq($$ select * from tests.column_privs('service_role', 'cms.purged_items') $$,
  $$ values ('tenant_id', 'INSERT'), ('id', 'INSERT'), ('kind', 'INSERT'), ('purged_by', 'INSERT'),
            ('kind', 'UPDATE'), ('purged_at', 'UPDATE'), ('purged_by', 'UPDATE') $$,
  'service_role: insert and update the purge''s columns of purged_items');
select table_privs_are('cms', 'purged_items', 'anon', array[]::text[], 'anon: nothing on purged_items');

-- The cascades (design section 4).
select set_eq($$ select conname::text collate "default", confdeltype::text, convalidated from pg_catalog.pg_constraint
     where contype = 'f' and conname in ('draft_refs_tenant_id_target_entry_id_fkey', 'draft_refs_tenant_id_target_asset_id_fkey',
       'revision_refs_tenant_id_target_entry_id_fkey', 'revision_refs_tenant_id_target_asset_id_fkey',
       'revision_refs_tenant_id_revision_id_fkey', 'drafts_tenant_id_entry_id_fkey', 'revisions_tenant_id_entry_id_fkey',
       'publish_requests_tenant_id_entry_id_fkey', 'site_entry_checks_tenant_id_entry_id_fkey') $$,
  $$ select n, 'c' as d, true as v from unnest(array['draft_refs_tenant_id_target_entry_id_fkey', 'draft_refs_tenant_id_target_asset_id_fkey',
       'revision_refs_tenant_id_target_entry_id_fkey', 'revision_refs_tenant_id_target_asset_id_fkey',
       'revision_refs_tenant_id_revision_id_fkey', 'drafts_tenant_id_entry_id_fkey', 'revisions_tenant_id_entry_id_fkey',
       'publish_requests_tenant_id_entry_id_fkey', 'site_entry_checks_tenant_id_entry_id_fkey']) n $$,
  'the nine foreign keys cascade on delete and are validated');
select set_eq($$ select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
     where c.conname in ('draft_refs_tenant_id_target_entry_id_fkey', 'revision_refs_tenant_id_revision_id_fkey',
                         'publish_requests_tenant_id_entry_id_fkey') $$,
  $$ values ('FOREIGN KEY (tenant_id, target_entry_id) REFERENCES cms.entries(tenant_id, id) ON DELETE CASCADE'),
            ('FOREIGN KEY (tenant_id, revision_id) REFERENCES cms.revisions(tenant_id, id) ON DELETE CASCADE'),
            ('FOREIGN KEY (tenant_id, entry_id) REFERENCES cms.entries(tenant_id, id) ON DELETE CASCADE') $$,
  'the same columns as before (three samples)');

-- The functions.
create temporary table trash_functions (sig text primary key, grantee text, result text) on commit drop;
insert into trash_functions values
  ('api.trash_entry(uuid)', 'authenticated', 'jsonb'),
  ('api.restore_entry(uuid)', 'authenticated', 'void'),
  ('api.trash_assets(uuid[])', 'authenticated', 'TABLE(asset_id uuid, result text, uses jsonb)'),
  ('api.restore_assets(uuid[])', 'authenticated', 'TABLE(asset_id uuid, result text)'),
  ('api.purge_entry(uuid,uuid)', 'service_role', 'jsonb'),
  ('api.purge_assets(uuid[],uuid)', 'service_role', 'TABLE(asset_id uuid, result text, uses jsonb)'),
  ('api.worker_purge_expired(timestamp with time zone,integer)', 'service_role', 'TABLE(kind text, id uuid, tenant_id uuid, result text)');
select is_empty($$ select sig from trash_functions where to_regprocedure(sig) is null $$, 'the seven functions exist');
select is_empty($$ select f.sig from trash_functions f join pg_catalog.pg_proc p on p.oid = to_regprocedure(f.sig)
     where p.prosecdef or not coalesce(p.proconfig @> array['search_path=""'], false)
        or pg_catalog.pg_get_function_result(p.oid) is distinct from f.result $$,
  'all are security invoker, search_path pinned, with these results');
select set_eq($$ select p.oid::regprocedure::text, case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end,
            a.privilege_type
     from pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
     where p.oid in (select to_regprocedure(sig) from trash_functions) $$,
  $$ select to_regprocedure(sig)::text, g, 'EXECUTE' from trash_functions, (values ('postgres')) as o (g)
     union all select to_regprocedure(sig)::text, grantee, 'EXECUTE' from trash_functions $$,
  'EXECUTE: the editor''s four for authenticated only, the purge''s three for service_role only');
select is(pg_catalog.pg_get_function_arguments('api.worker_purge_expired(timestamptz,int)'::regprocedure),
  'p_now timestamp with time zone, p_limit integer DEFAULT 50', 'worker_purge_expired: arguments and default');
select set_eq($$ select p.oid::regprocedure::text, a.grantee::regrole::text
     from pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
     where p.oid in ('private.trash_window()'::regprocedure, 'private.trash_uses(uuid,text,uuid)'::regprocedure,
                     'private.purge_refusal(text,uuid,uuid)'::regprocedure, 'private.purge_item(text,uuid,uuid)'::regprocedure) $$,
  $$ values ('private.trash_window()', 'postgres'), ('private.trash_window()', 'authenticated'), ('private.trash_window()', 'service_role'),
            ('private.trash_uses(uuid,text,uuid)', 'postgres'), ('private.trash_uses(uuid,text,uuid)', 'authenticated'),
            ('private.trash_uses(uuid,text,uuid)', 'service_role'),
            ('private.purge_refusal(text,uuid,uuid)', 'postgres'), ('private.purge_refusal(text,uuid,uuid)', 'service_role'),
            ('private.purge_item(text,uuid,uuid)', 'postgres'), ('private.purge_item(text,uuid,uuid)', 'service_role') $$,
  'the private helpers: the window and the uses for both roles, the purge''s for service_role');
select is_empty($$ select p.proname from pg_catalog.pg_proc p
     where p.oid in ('private.set_trashed_by()'::regprocedure, 'private.audit_purged_items()'::regprocedure)
       and (p.prosecdef or exists (select 1 from pg_catalog.aclexplode(p.proacl) a where a.grantee::regrole::text <> 'postgres')) $$,
  'the two trigger functions: invoker, granted to no API role');

-- The view.
select is((select array_agg(a.attname::text order by a.attnum) from pg_catalog.pg_attribute a
           where a.attrelid = 'api.trash_list'::regclass and a.attnum > 0),
  array['kind', 'id', 'tenant_id', 'type', 'title', 'trashed_at', 'trashed_by', 'purge_after'], 'trash_list columns');
select ok((select c.reloptions @> array['security_invoker=true'] from pg_catalog.pg_class c where c.oid = 'api.trash_list'::regclass),
  'trash_list is security_invoker');
select set_eq($$ select case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, a.privilege_type
     from pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) a where c.oid = 'api.trash_list'::regclass
       and a.grantee::regrole::text <> 'postgres' $$,
  $$ values ('authenticated', 'SELECT') $$, 'trash_list: SELECT for authenticated only');

-- service_role: DELETE on entries and assets, and nothing the cascade reaches but the copies of replaced
-- drafts, whose expired rows the sweep deletes (147).
select set_eq($$ select t from unnest(array['cms.entries', 'cms.assets', 'cms.revisions', 'cms.revision_refs', 'cms.drafts',
                   'cms.publish_requests', 'cms.site_entry_checks', 'cms.audit_log', 'cms.purged_items', 'cms.replaced_drafts']) t
     where has_table_privilege('service_role', t, 'DELETE') or has_table_privilege('service_role', t, 'TRUNCATE') $$,
  $$ values ('cms.entries'), ('cms.assets'), ('cms.replaced_drafts') $$,
  'service_role deletes from entries and assets, and the expired copies of replaced drafts (none on revisions, revision_refs, drafts, publish_requests, site checks, audit_log, purged_items)');
select is_empty($$ select t from unnest(array['cms.entries', 'cms.assets', 'cms.purged_items']) t
     where has_table_privilege('authenticated', t, 'DELETE') or has_table_privilege('anon', t, 'DELETE') $$,
  'authenticated and anon delete nothing there');

-- The archive retires.
select is_empty($$ select f from unnest(array['api.archive_entry(uuid)', 'api.archive_asset(uuid)']) f
     where has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute')
        or has_function_privilege('service_role', f, 'execute') $$,
  'archive_entry and archive_asset are executable by no API role');

-- Calls refused by role.
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select left(tests.outcome(s), 5) from unnest(array[
       'select api.purge_entry(tests.k(''c901''), null)',
       'select * from api.purge_assets(array[tests.k(''a903'')], null)',
       'select * from api.worker_purge_expired(now(), 1)',
       'select api.archive_entry(tests.k(''c901''))',
       'select api.archive_asset(tests.k(''a903''))']) with ordinality as x (s, n) order by n $$,
  $$ values ('42501'), ('42501'), ('42501'), ('42501'), ('42501') $$,
  'an editor cannot call purge_entry, purge_assets, worker_purge_expired, archive_entry or archive_asset');
select tests.act_as_service();
select results_eq($$ select left(tests.outcome(s), 5) from unnest(array[
       'select api.trash_entry(tests.k(''c901''))', 'select api.restore_entry(tests.k(''c901''))',
       'select * from api.trash_assets(array[tests.k(''a903'')])', 'select * from api.restore_assets(array[tests.k(''a903'')])',
       'select 1 from api.trash_list']) with ordinality as x (s, n) order by n $$,
  $$ values ('42501'), ('42501'), ('42501'), ('42501'), ('42501') $$,
  'the service role cannot call the editor''s functions or read trash_list');
select tests.act_as_anon();
select results_eq($$ select left(tests.outcome(s), 5) from unnest(array[
       'select api.trash_entry(tests.k(''c901''))', 'select api.purge_entry(tests.k(''c901''), null)',
       'select * from api.worker_purge_expired(now(), 1)', 'select 1 from api.trash_list']) with ordinality as x (s, n) order by n $$,
  $$ values ('42501'), ('42501'), ('42501'), ('42501') $$, 'anon calls nothing');
select tests.act_as_owner();

-- ---------------------------------------------------------------------------
-- 2. Entries into the trash and back.
select set_config('tests.audit_mark', (select coalesce(max(id), 0) from cms.audit_log)::text, true);
select tests.act_as(tests.persona('editor_labak'));
select is(api.trash_entry(tests.k('c901')), '{"result": "trashed", "withdrawing": false}'::jsonb,
  'trash_entry on a draft: trashed, nothing to withdraw');
select is(api.trash_entry(tests.k('c901')), '{"result": "already_trashed", "withdrawing": false}'::jsonb,
  'trash_entry again: already_trashed');
select results_eq($$ select archived_at, trashed_by from cms.entries where id = tests.k('c901') $$,
  $$ values (now(), tests.persona('editor_labak')) $$, 'archived_at is now and trashed_by is the editor');
select throws_ok($$ update cms.entries set trashed_by = tests.persona('editor_demo') where id = tests.k('c901') $$,
  '42501', null, 'an editor cannot set trashed_by');
select is_empty($$ select 1 from cms.publish_requests where entry_id = tests.k('c901') $$, 'no request for a draft');
select lives_ok($$ select api.restore_entry(tests.k('c901')) $$, 'restore_entry');
select results_eq($$ select archived_at, trashed_by, slug from cms.entries where id = tests.k('c901') $$,
  $$ values (null::timestamptz, null::uuid, 'drog'::text) $$, 'restored: archived_at and trashed_by cleared, the slug kept');
select lives_ok($$ select api.restore_entry(tests.k('c901')) $$, 'restore_entry on a live entry changes nothing');
select tests.act_as_owner();
select results_eq($$ select action, actor_id, details from cms.audit_log
     where id > current_setting('tests.audit_mark')::bigint and target_id = tests.k('c901') order by id $$,
  $$ values ('entry.trashed'::text, tests.persona('editor_labak'), null::jsonb),
            ('entry.restored', tests.persona('editor_labak'), null) $$,
  'one entry.trashed and one entry.restored event, actor the editor (no entry.archived)');

-- trashed_by belongs to the trigger, for every writer: the owner's write of it is undone, and an
-- item already in the trash keeps it when archived_at changes (the migration's move of archived
-- rows: no trashed_by, no event, nothing deleted).
update cms.entries set trashed_by = tests.persona('editor_demo') where id = tests.k('c904');
select is((select trashed_by from cms.entries where id = tests.k('c904')), null::uuid, 'the owner''s write of trashed_by is undone');
select set_config('tests.audit_mark', (select max(id) from cms.audit_log)::text, true);
update cms.entries set archived_at = now() - interval '1 hour' where archived_at is not null and id = tests.k('c904');
update cms.entries set archived_at = now() where archived_at is not null and id = tests.k('c904');
select results_eq($$ select archived_at, trashed_by from cms.entries where id = tests.k('c904') $$,
  $$ values (now(), null::uuid) $$, 'the move: a fresh archived_at, trashed_by kept (null)');
select is_empty($$ select 1 from cms.audit_log where id > current_setting('tests.audit_mark')::bigint $$,
  'the move writes no audit event');

-- A published entry: the withdrawal is requested in the same call; the worker's commit unpublishes.
select tests.act_as(tests.persona('editor_labak'));
select is(api.trash_entry(tests.k('c902')), '{"result": "trashed", "withdrawing": true}'::jsonb,
  'trash_entry on a published entry: trashed, withdrawing');
select tests.act_as_owner();
select results_eq($$ select action, status, requested_by from cms.publish_requests where entry_id = tests.k('c902') $$,
  $$ values ('unpublish'::text, 'pending'::text, tests.persona('editor_labak')) $$,
  'one unpublish request, pending, requested by the editor');
update cms.publish_requests set status = 'validating', claimed_at = now() where entry_id = tests.k('c902');
select tests.act_as_service();
select is(api.worker_commit_unpublish((select id from cms.publish_requests where entry_id = tests.k('c902'))), 'committed',
  'the worker commits the withdrawal of the trashed entry');
select tests.act_as_owner();
select results_eq($$ select published_rev_id, archived_at is not null from cms.entries where id = tests.k('c902') $$,
  $$ values (null::uuid, true) $$, 'the entry is unpublished and still in the trash');
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.restore_entry(tests.k('c902')) $$, 'restore of the withdrawn entry');
select tests.act_as_owner();
select is((select count(*)::int from cms.publish_requests where entry_id = tests.k('c902')), 1,
  'nothing to withdraw: the restore requests nothing');

-- An unpublish already in flight is not requested again; a publish in flight is withdrawn too.
select tests.act_as(tests.persona('editor_labak'));
select is(api.trash_entry(tests.k('c931')), '{"result": "trashed", "withdrawing": true}'::jsonb,
  'trash_entry on a published entry with an unpublish pending: withdrawing');
select is(api.trash_entry(tests.k('c932')), '{"result": "trashed", "withdrawing": true}'::jsonb,
  'trash_entry on a never-published entry with a publish pending: withdrawing');
select tests.act_as_owner();
select results_eq($$ select entry_id, action, status from cms.publish_requests
     where entry_id in (tests.k('c931'), tests.k('c932')) order by entry_id, requested_at $$,
  $$ values (tests.k('c931'), 'unpublish'::text, 'pending'::text), (tests.k('c932'), 'publish', 'pending'),
            (tests.k('c932'), 'unpublish', 'pending') $$,
  'c931 keeps its one unpublish; c932 gets an unpublish after its publish');

-- A restore never leaves an entry published: a publish that slipped in while it was trashed gets a
-- newer unpublish; an unpublish still the newest request is not repeated.
select tests.act_as(tests.persona('editor_labak'));
select is(api.trash_entry(tests.k('c930')) ->> 'result', 'trashed', 'c930 trashed (published)');
select tests.act_as_owner();
update cms.publish_requests set requested_at = now() - interval '2 minutes' where entry_id = tests.k('c930');
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status)
values (tests.k('e930'), tests.tenant('labak'), tests.k('c930'), 'publish', 1, tests.persona('editor_labak'),
        now() - interval '1 minute', 'pending');
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.restore_entry(tests.k('c930')) $$, 'restore with a publish pending after the unpublish');
select tests.act_as_owner();
select results_eq($$ select action, status from cms.publish_requests where entry_id = tests.k('c930') order by requested_at $$,
  $$ values ('unpublish'::text, 'pending'::text), ('publish', 'pending'), ('unpublish', 'pending') $$,
  'the restore requested a newer unpublish');
update cms.publish_requests set status = 'validating', claimed_at = now() where id = tests.k('e930');
select tests.act_as_service();
select is(api.worker_commit_publish(tests.k('e930'), 1, 1, 'T', null), 'superseded',
  'so the publish that slipped in never commits');
select tests.act_as(tests.persona('editor_labak'));
select is(api.trash_entry(tests.k('c930')) ->> 'withdrawing', 'true', 'c930 trashed again: still withdrawing');
select lives_ok($$ select api.restore_entry(tests.k('c930')) $$, 'restored again');
select tests.act_as_owner();
select is((select count(*)::int from cms.publish_requests where entry_id = tests.k('c930')), 3,
  'the newest request was an unpublish in flight: neither call repeated it');

-- Slugs and singletons.
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.restore_entry(tests.k('c904')) $$, 'restore of a never-published entry whose slug is taken');
select results_eq($$ select slug, archived_at from cms.entries where id = tests.k('c904') $$,
  $$ values (null::text, null::timestamptz) $$, 'restored with slug null (the next save derives it)');
select throws_ok($$ select api.restore_entry(tests.k('c906')) $$, 'P0001', 'slug_taken',
  'restore of a published-once entry whose slug is taken: slug_taken');
select throws_ok($$ select api.trash_entry(tests.k('c903')) $$, 'P0001', 'forbidden', 'trash_entry on a singleton: forbidden');
select throws_ok($$ select api.restore_entry(tests.k('c908')) $$, 'P0001', 'singleton_taken',
  'restore of a singleton whose type has a live entry: singleton_taken');
select tests.act_as_owner();
select results_eq($$ select id, slug, archived_at is not null from cms.entries where id in (tests.k('c903'), tests.k('c906'), tests.k('c908')) order by id $$,
  $$ values (tests.k('c903'), null::text, false), (tests.k('c906'), 'laest', true), (tests.k('c908'), null, true) $$,
  'the refused calls changed nothing');
select results_eq($$ select action, details from cms.audit_log where target_id = tests.k('c904')
     and action in ('entry.slug_changed', 'entry.restored') order by id $$,
  $$ values ('entry.slug_changed'::text, '{"from": "sami", "to": null}'::jsonb), ('entry.restored', null) $$,
  'the cleared slug is audited with the restore');

-- Not found and inactive tenants.
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ select api.trash_entry(tests.k('c950')) $$, 'P0001', 'not_found', 'trash_entry on another tenant''s entry: not_found');
select throws_ok($$ select api.restore_entry(tests.k('c951')) $$, 'P0001', 'not_found', 'restore_entry on another tenant''s entry: not_found');
select throws_ok($$ select api.trash_entry(gen_random_uuid()) $$, 'P0001', 'not_found', 'trash_entry on a missing entry: not_found');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('demo');
select tests.act_as(tests.persona('editor_demo'));
select throws_ok($$ select api.trash_entry(tests.k('c950')) $$, 'P0001', 'tenant_inactive', 'trash_entry in a suspended tenant');
select throws_ok($$ select api.restore_entry(tests.k('c951')) $$, 'P0001', 'tenant_inactive', 'restore_entry in a suspended tenant');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('demo');

-- ---------------------------------------------------------------------------
-- 3. Files into the trash and back.
select set_config('tests.audit_mark', (select max(id) from cms.audit_log)::text, true);
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select asset_id, result, uses from api.trash_assets(array[tests.k('a903'), tests.k('a902'), tests.k('a903'),
       tests.k('a901'), tests.k('a910'), tests.k('ffff'), tests.k('a904'), tests.k('a905'), tests.k('a912'), tests.k('a907')]) $$,
  $$ values (tests.k('a901'), 'in_use'::text, jsonb_build_array(tests.use('c911', 'Lifandi', 'draft'))),
            (tests.k('a902'), 'in_use', jsonb_build_array(tests.use('c912', 'Birt', 'published'))),
            (tests.k('a903'), 'trashed', null::jsonb),
            (tests.k('a904'), 'trashed', null),
            (tests.k('a905'), 'trashed', null),
            (tests.k('a907'), 'already_trashed', null),
            (tests.k('a910'), 'not_found', null),
            (tests.k('a912'), 'already_trashed', null),
            (tests.k('ffff'), 'not_found', null) $$,
  'trash_assets: one row per distinct id in id order; in use by a live draft or a published revision, with where; a trashed entry''s draft and an old revision do not count');
select results_eq($$ select asset_id, result from api.trash_assets(array[tests.k('a903')]) $$,
  $$ values (tests.k('a903'), 'already_trashed'::text) $$, 'trash_assets again: already_trashed');
select results_eq($$ select id, archived_at, trashed_by from cms.assets where archived_at = now() and trashed_by is not null order by id $$,
  $$ values (tests.k('a903'), now(), tests.persona('editor_labak')), (tests.k('a904'), now(), tests.persona('editor_labak')),
            (tests.k('a905'), now(), tests.persona('editor_labak')) $$,
  'the three trashed files: archived_at now, trashed_by the editor');
select throws_ok($$ update cms.assets set trashed_by = auth.uid() where id = tests.k('a909') $$, '42501', null,
  'an editor cannot set an asset''s trashed_by');
select throws_ok($$ select * from api.trash_assets(null) $$, '22023', null, 'trash_assets(null): 22023');
select throws_ok($$ select * from api.trash_assets(array[tests.k('a903'), null]) $$, '22023', null, 'a null id: 22023');
select throws_ok($$ select * from api.trash_assets(array(select gen_random_uuid() from generate_series(1, 201))) $$, '22023', null,
  '201 distinct ids: 22023');
select is((select count(*)::int from api.trash_assets(array(select gen_random_uuid() from generate_series(1, 199))
                                                     || array(select tests.k('a909') from generate_series(1, 50)))), 200,
  '200 distinct ids with duplicates: accepted, one row per distinct id (a909 trashed)');
select is_empty($$ select * from api.trash_assets('{}') $$, 'no ids: no rows');
select results_eq($$ select asset_id, result from api.restore_assets(array[tests.k('a910'), tests.k('a905'), tests.k('a905')]) $$,
  $$ values (tests.k('a905'), 'restored'::text), (tests.k('a910'), 'not_found') $$,
  'restore_assets: restored; not_found for another tenant''s file; one row per distinct id');
select tests.act_as_owner();
select results_eq($$ select id, archived_at is not null, trashed_by from cms.assets where id in (tests.k('a905'), tests.k('a909')) order by id $$,
  $$ values (tests.k('a905'), false, null::uuid), (tests.k('a909'), true, tests.persona('editor_labak')) $$,
  'a905 restored with trashed_by cleared; a909 was trashed by the 200-id call');
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select asset_id, result from api.restore_assets(array[tests.k('a909')]) union all
                    select asset_id, result from api.restore_assets(array[tests.k('a909')]) $$,
  $$ values (tests.k('a909'), 'restored'::text), (tests.k('a909'), 'not_trashed') $$, 'restore_assets twice: restored, then not_trashed');
select throws_ok($$ select * from api.restore_assets(array(select gen_random_uuid() from generate_series(1, 201))) $$, '22023', null,
  'restore_assets: 201 distinct ids: 22023');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('demo');
select tests.act_as(tests.persona('editor_demo'));
select results_eq($$ select result from api.trash_assets(array[tests.k('a910')]) union all
                    select result from api.restore_assets(array[tests.k('a910')]) $$,
  $$ values ('tenant_inactive'::text), ('tenant_inactive') $$, 'both in a suspended tenant: tenant_inactive');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('demo');
select results_eq($$ select action, actor_id from cms.audit_log where id > current_setting('tests.audit_mark')::bigint
     and target_id in (tests.k('a903'), tests.k('a905')) order by target_id, id $$,
  $$ values ('asset.trashed'::text, tests.persona('editor_labak')), ('asset.trashed', tests.persona('editor_labak')),
            ('asset.restored', tests.persona('editor_labak')) $$,
  'asset.trashed and asset.restored, actor the editor');

-- ---------------------------------------------------------------------------
-- 4. The trash list.
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select kind, id, tenant_id, type, title, trashed_at, trashed_by, purge_after from api.trash_list
     where id in (tests.k('c902'), tests.k('c913'), tests.k('a903'), tests.k('a907')) order by kind, id $$,
  $$ values ('asset'::text, tests.k('a903'), tests.tenant('labak'), 'image'::text, 'ekkert.jpg'::text, now(), tests.persona('editor_labak'), now() + interval '30 days'),
            ('asset', tests.k('a907'), tests.tenant('labak'), 'image', 'opinber.jpg', now(), null::uuid, now() + interval '30 days'),
            ('entry', tests.k('c913'), tests.tenant('labak'), 'news', 'Færsla c913', now(), null, now() + interval '30 days') $$,
  'trash_list: kind, type, title (draft title or filename), trashed_at, trashed_by, purge_after; nothing live');
select is((select count(*)::int from api.trash_list where tenant_id <> tests.tenant('labak')), 0,
  'the labak editor sees only labak''s trash');
select tests.act_as(tests.persona('editor_demo'));
select results_eq($$ select kind, id from api.trash_list order by id $$,
  $$ values ('entry'::text, tests.k('c951')) $$, 'the demo editor sees only demo''s trash');
select tests.act_as(tests.persona('outsider'));
select is_empty($$ select 1 from api.trash_list $$, 'a non-member sees nothing');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is_empty($$ select 1 from api.trash_list $$, 'a platform admin at aal2 sees nothing (no implicit content access)');
select tests.act_as_owner();

-- ---------------------------------------------------------------------------
-- 5. Permanent deletion.
select set_config('tests.audit_mark', (select max(id) from cms.audit_log)::text, true);
select tests.act_as_service();
-- Entries: every refusal.
select results_eq($$ select k, tests.purge_e(k, tests.persona('editor_labak'))
     from unnest(array['c901', 'c922', 'c923', 'c924', 'c925', 'c950', 'c951']) k order by k $$,
  $$ values ('c901', 'not_trashed'), ('c922', 'still_public'), ('c923', 'still_public'), ('c924', 'still_public'),
            ('c925', 'in_flight'), ('c950', 'not_found'), ('c951', 'not_found') $$,
  'purge_entry: not_trashed, still_public (published; withdrawal not in a release; release below uncleaned), in_flight, not_found for another tenant''s');
select is(tests.purge_e('c913', tests.persona('outsider')), 'not_found', 'a non-member actor: not_found');
select is(tests.purge_e('ffff', null), 'not_found', 'a missing id: not_found');
select is(api.purge_entry(tests.k('c926'), tests.persona('editor_labak')),
  jsonb_build_object('result', 'in_use', 'uses', jsonb_build_array(tests.use('c911', 'Lifandi', 'draft'))),
  'in_use from a live entry''s draft, with the use');
select is(api.purge_entry(tests.k('c927'), tests.persona('editor_labak')),
  jsonb_build_object('result', 'in_use', 'uses', jsonb_build_array(tests.use('c912', 'Birt', 'published'))),
  'in_use from a current published revision, with the use');
select throws_ok($$ select api.purge_entry(null, null) $$, '22023', null, 'purge_entry(null): 22023');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('demo');
select tests.act_as_service();
select is(tests.purge_e('c951', tests.persona('editor_demo')), 'tenant_inactive', 'a suspended tenant: tenant_inactive');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('demo');
select is((select count(*)::int from cms.entries where id in (tests.k('c901'), tests.k('c922'), tests.k('c923'), tests.k('c924'),
           tests.k('c925'), tests.k('c926'), tests.k('c927'), tests.k('c951'))), 8, 'no refused purge deleted anything');
select is_empty($$ select 1 from cms.purged_items $$, 'and wrote no tombstone');

-- Entries: deleted, with everything they own.
select tests.act_as_service();
select is(api.purge_entry(tests.k('c920'), tests.persona('editor_labak')), '{"result": "deleted"}'::jsonb,
  'a withdrawn entry whose withdrawal is settled: deleted');
select results_eq($$ select k, tests.purge_e(k, tests.persona('editor_labak')) from unnest(array['c928', 'c929']) k order by k $$,
  $$ values ('c928', 'deleted'), ('c929', 'deleted') $$,
  'not in use from a trashed entry''s draft or from an old revision: deleted');
select tests.act_as_owner();
select results_eq($$ select (select count(*) from cms.entries where id = tests.k('c920'))::int,
            (select count(*) from cms.drafts where entry_id = tests.k('c920'))::int,
            (select count(*) from cms.revisions where entry_id = tests.k('c920'))::int,
            (select count(*) from cms.revision_refs where revision_id = tests.k('d920'))::int,
            (select count(*) from cms.publish_requests where entry_id = tests.k('c920'))::int,
            (select count(*) from cms.site_entry_checks where entry_id = tests.k('c920'))::int $$,
  $$ values (0, 0, 0, 0, 0, 0) $$, 'the row, its draft, revisions, revision references, requests and site check are gone');
select is_empty($$ select 1 from cms.revision_refs where target_entry_id in (tests.k('c920'), tests.k('c929')) $$,
  'other entries'' old revision references to them went too');
select results_eq($$ select id from cms.revisions where id in (tests.k('d911'), tests.k('d921')) order by id $$,
  $$ values (tests.k('d911')), (tests.k('d921')) $$, 'those old revisions stay, JSON untouched');
select is_empty($$ select 1 from cms.draft_refs where target_entry_id = tests.k('c928') $$,
  'the trashed draft''s reference to c928 went with it');
select results_eq($$ select id, kind, purged_at, purged_by from cms.purged_items where tenant_id = tests.tenant('labak') order by id $$,
  $$ values (tests.k('c920'), 'entry'::text, now(), tests.persona('editor_labak')),
            (tests.k('c928'), 'entry', now(), tests.persona('editor_labak')),
            (tests.k('c929'), 'entry', now(), tests.persona('editor_labak')) $$,
  'a tombstone per deleted entry: kind, time, actor');
select results_eq($$ select action, actor_id, tenant_id, target_type, details from cms.audit_log
     where id > current_setting('tests.audit_mark')::bigint and target_id = tests.k('c920') $$,
  $$ values ('entry.deleted'::text, tests.persona('editor_labak'), tests.tenant('labak'), 'entry'::text,
             '{"type": "news", "slug": null, "title": "Færsla c920"}'::jsonb) $$,
  'entry.deleted with type, slug and title, actor the editor');
select is((select count(*)::int from cms.audit_log where id > current_setting('tests.audit_mark')::bigint and action like '%deleted'), 3,
  'three deletion events: one per deletion, none for a refusal');

-- still_public ends when the release below the withdrawal is cleaned.
update cms.releases set cleaned_at = now() where id in (tests.k('a922'), tests.k('a925'));
select tests.act_as_service();
select is(tests.purge_e('c924', tests.persona('editor_labak')), 'deleted', 'c924 once the releases below its withdrawal are cleaned');
select tests.act_as_owner();
update cms.publish_requests set release_id = tests.k('a926') where id = tests.k('e923');
select tests.act_as_service();
select is(tests.purge_e('c923', tests.persona('editor_labak')), 'deleted', 'c923 once its withdrawal is in a release');
select tests.act_as_owner();

-- Files.
select tests.act_as_service();
select results_eq($$ select asset_id, result, uses from api.purge_assets(array[tests.k('a909'), tests.k('a910'), tests.k('a907'),
       tests.k('ffff'), tests.k('a912')], tests.persona('editor_labak')) $$,
  $$ values (tests.k('a907'), 'still_public'::text, null::jsonb),
            (tests.k('a909'), 'not_trashed', null),
            (tests.k('a910'), 'not_found', null),
            (tests.k('a912'), 'in_use', jsonb_build_array(tests.use('c933', 'Færsla c933', 'published'))),
            (tests.k('ffff'), 'not_found', null) $$,
  'purge_assets: still_public (public_path), not_trashed, not_found (another tenant, missing), in_use from a trashed entry''s current published revision');
select tests.act_as_owner();
update cms.assets set archived_at = now() where id = tests.k('a901');
update cms.releases set cleaned_at = null where id = tests.k('a925');
select tests.act_as_service();
select results_eq($$ select asset_id, result from api.purge_assets(array[tests.k('a901'), tests.k('a908')], tests.persona('editor_labak')) $$,
  $$ values (tests.k('a901'), 'in_use'::text), (tests.k('a908'), 'still_public') $$,
  'in_use from a live draft even when trashed; still_public while an uncleaned release lists it');
select tests.act_as_owner();
update cms.releases set cleaned_at = now() where id = tests.k('a925');
update cms.assets set archived_at = null where id = tests.k('a901');
select tests.act_as_service();
select results_eq($$ select asset_id, result, uses from api.purge_assets(array[tests.k('a903'), tests.k('a904'), tests.k('a908'), tests.k('a903')],
       tests.persona('editor_labak')) $$,
  $$ values (tests.k('a903'), 'deleted'::text, null::jsonb), (tests.k('a904'), 'deleted', null), (tests.k('a908'), 'deleted', null) $$,
  'deleted: unused, used by a trashed entry''s draft only, and listed only by a cleaned release; one row per distinct id');
select is(tests.purge_a('a906', tests.persona('outsider')), 'not_found', 'purge_assets with a non-member actor: not_found');
select throws_ok($$ select * from api.purge_assets(null, null) $$, '22023', null, 'purge_assets(null): 22023');
select throws_ok($$ select * from api.purge_assets(array(select gen_random_uuid() from generate_series(1, 201)), null) $$, '22023', null,
  'purge_assets: 201 distinct ids: 22023');
select tests.act_as_owner();
select is_empty($$ select 1 from cms.assets where id in (tests.k('a903'), tests.k('a904'), tests.k('a908')) $$, 'the three rows are gone');
select is_empty($$ select 1 from cms.draft_refs where target_asset_id = tests.k('a904') $$, 'the trashed draft''s reference went with it');
select results_eq($$ select action, actor_id, details from cms.audit_log where target_id = tests.k('a903') and action like '%deleted' $$,
  $$ values ('asset.deleted'::text, tests.persona('editor_labak'), '{"filename": "ekkert.jpg", "bytes": 1003}'::jsonb) $$,
  'asset.deleted with filename and bytes, actor the editor');
select is((select count(*)::int from cms.purged_items where kind = 'asset'), 3, 'a tombstone per deleted file');

-- A deleted file's id registered again (the import derives ids from the file): its references
-- reach the new row, and a second deletion updates the tombstone and is audited again.
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.register_asset(tests.k('a903'), tests.tenant('labak'),
    tests.tenant('labak')::text || '/' || tests.k('a903')::text || '/ekkert.jpg', 'ekkert.jpg', 'image/jpeg', 1003, 10, 10, repeat('a', 64)) $$,
  'a deleted file''s id can be registered again');
select lives_ok($$ select api.save_draft(tests.k('c901'), (select version from cms.drafts where entry_id = tests.k('c901')),
    jsonb_build_object('img', tests.ref('a903', 'asset')), 1, 'Drög', null) $$, 'a draft refers to the new row');
select results_eq($$ select target_asset_id from cms.draft_refs where entry_id = tests.k('c901') $$,
  $$ values (tests.k('a903')) $$, 'the reference is kept: the target is there');
select lives_ok($$ select api.save_draft(tests.k('c901'), (select version from cms.drafts where entry_id = tests.k('c901')), '{}', 1, 'Drög', null) $$,
  'the reference removed');
select is((select result from api.trash_assets(array[tests.k('a903')])), 'trashed', 'trashed again');
select tests.act_as_service();
select is(tests.purge_a('a903', null), 'deleted', 'deleted again, by the sweep''s null actor');
select tests.act_as_owner();
select results_eq($$ select kind, purged_at, purged_by from cms.purged_items where id = tests.k('a903') $$,
  $$ values ('asset'::text, now(), null::uuid) $$, 'the tombstone is updated');
select results_eq($$ select action, actor_id from cms.audit_log where target_id = tests.k('a903') and action like '%deleted' order by id $$,
  $$ values ('asset.deleted'::text, tests.persona('editor_labak')), ('system.asset.deleted', null::uuid) $$,
  'both deletions are audited; the second as a system event');

-- ---------------------------------------------------------------------------
-- 6. A dangling reference stays editable.
select tests.act_as_service();
select is(tests.purge_a('a911', tests.persona('editor_demo')), 'not_trashed', 'demo''s a911 is live');
select tests.act_as_owner();
update cms.assets set archived_at = now() where id = tests.k('a911');
select tests.act_as_service();
select is(tests.purge_a('a911', tests.persona('editor_demo')), 'deleted', 'demo''s a911 deleted (a demo tombstone)');
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.restore_entry(tests.k('c913')) $$, 'c913 restored; its draft still names a904 and c928');
select results_eq($$ select data -> 'img' ->> '_ref', data -> 'link' ->> '_ref' from cms.drafts where entry_id = tests.k('c913') $$,
  $$ values (tests.k('a904')::text, tests.k('c928')::text) $$, 'the draft JSON is untouched');
select lives_ok($$ select api.save_draft(tests.k('c913'), (select version from cms.drafts where entry_id = tests.k('c913')),
    jsonb_build_object('img', tests.ref('a904', 'asset'), 'link', tests.ref('c928', 'entry'), 'live', tests.ref('a909', 'asset')),
    1, 'Endurheimt', null) $$,
  'a save with references to a deleted file and a deleted entry of the tenant succeeds');
select results_eq($$ select path, target_asset_id from cms.draft_refs where entry_id = tests.k('c913') $$,
  $$ values ('$."live"'::text, tests.k('a909')) $$, 'only the live reference is recorded');
select throws_ok($$ select api.save_draft(tests.k('c913'), (select version from cms.drafts where entry_id = tests.k('c913')),
    jsonb_build_object('img', tests.ref('fffe', 'asset')), 1, 'x', null) $$, '23503', null,
  'a reference to a missing id that was never deleted still fails (23503)');
select throws_ok($$ select api.save_draft(tests.k('c913'), (select version from cms.drafts where entry_id = tests.k('c913')),
    jsonb_build_object('img', tests.ref('a910', 'asset')), 1, 'x', null) $$, '23503', null,
  'a reference to another tenant''s file still fails (23503)');
select throws_ok($$ select api.save_draft(tests.k('c913'), (select version from cms.drafts where entry_id = tests.k('c913')),
    jsonb_build_object('img', tests.ref('a911', 'asset')), 1, 'x', null) $$, '23503', null,
  'a reference to another tenant''s deleted file fails too (its tombstone is not this tenant''s)');
select throws_ok($$ select api.save_draft(tests.k('c913'), (select version from cms.drafts where entry_id = tests.k('c913')),
    jsonb_build_object('img', tests.ref('c928', 'asset')), 1, 'x', null) $$, '23503', null,
  'a deleted entry''s id named as a file fails (the tombstone is of another kind)');
-- The publish refuses it: the commit reads the target as not_found.
select lives_ok($$ select set_config('tests.req', api.request_publish(tests.k('c913'),
    (select version from cms.drafts where entry_id = tests.k('c913')))::text, true) $$, 'publication of c913 requested');
select tests.act_as_owner();
update cms.publish_requests set status = 'validating', claimed_at = now() where id = current_setting('tests.req')::uuid;
select tests.act_as_service();
select is(api.worker_commit_publish(current_setting('tests.req')::uuid, (select version from cms.drafts where entry_id = tests.k('c913')),
    1, 'Endurheimt', null), 'failed_validation', 'the worker refuses the publish');
select tests.act_as_owner();
select is((select error from cms.publish_requests where id = current_setting('tests.req')::uuid),
  jsonb_build_object('code', 'invalid_reference', 'refs', jsonb_build_array(
    jsonb_build_object('path', '$."img"', 'kind', 'asset', 'id', tests.k('a904'), 'reason', 'not_found'),
    jsonb_build_object('path', '$."link"', 'kind', 'entry', 'id', tests.k('c928'), 'reason', 'not_found'))),
  'the deleted targets read as not_found');
select tests.act_as_service();
select is((select pg_catalog.jsonb_agg(a ->> 'id' order by a ->> 'id')
           from pg_catalog.jsonb_array_elements(api.worker_preview_draft(tests.tenant('labak'), tests.k('c913')) -> 'assets') a),
  jsonb_build_array(tests.k('a909')::text), 'preview lists only the file that is there');
select is((select pg_catalog.jsonb_agg(r -> 'kind' order by r ->> 'path')
           from pg_catalog.jsonb_array_elements(api.worker_read_request(current_setting('tests.req')::uuid) -> 'refs') r
           where r ->> 'type' is null and r ->> 'filename' is null), '["asset", "entry"]'::jsonb,
  'the pre-commit read gives the deleted targets no metadata');
select tests.act_as_owner();

-- ---------------------------------------------------------------------------
-- 7. The sweep.
insert into cms.entries (id, tenant_id, type, created_by, archived_at) values
  (tests.k('c940'), tests.tenant('labak'), 'news', tests.persona('editor_labak'), '2000-01-01 00:00:00+00'),
  (tests.k('c941'), tests.tenant('labak'), 'news', tests.persona('editor_labak'), '2000-01-01 12:00:00+00'),
  (tests.k('c943'), tests.tenant('labak'), 'news', tests.persona('editor_labak'), '2000-01-02 00:00:00+00'),
  (tests.k('c944'), tests.tenant('labak'), 'news', tests.persona('editor_labak'), '2000-01-02 00:00:00.000001+00'),
  (tests.k('c942'), tests.tenant('demo'), 'news', tests.persona('editor_demo'), '1999-12-01 00:00:00+00');
insert into cms.drafts (entry_id, tenant_id, schema_version, title, updated_by)
select id, tenant_id, 1, 'Gamalt', created_by from cms.entries where id in (tests.k('c940'), tests.k('c941'), tests.k('c943'), tests.k('c944'), tests.k('c942'));
update cms.assets set archived_at = '1999-12-31 00:00:00+00' where id = tests.k('a940');
update cms.tenants set status = 'suspended' where id = tests.tenant('demo');
select tests.act_as_service();
select throws_ok($$ select * from api.worker_purge_expired(null) $$, '22023', null, 'worker_purge_expired(null): 22023');
select throws_ok($$ select * from api.worker_purge_expired(now(), 0) $$, '22023', null, 'p_limit 0: 22023');
select throws_ok($$ select * from api.worker_purge_expired(now(), 101) $$, '22023', null, 'p_limit 101: 22023');
select results_eq($$ select kind, id, tenant_id, result from api.worker_purge_expired('2000-02-01 00:00:00+00', 1) $$,
  $$ values ('entry'::text, tests.k('c940'), tests.tenant('labak'), 'deleted'::text) $$,
  'limit 1: the oldest item it can purge; the older file in use does not hold it up, the suspended tenant''s is skipped');
select results_eq($$ select id, result from api.worker_purge_expired('2000-02-01 00:00:00+00') $$,
  $$ values (tests.k('c941'), 'deleted'::text), (tests.k('c943'), 'deleted') $$,
  'oldest first, up to purge_after = p_now; one microsecond later is not due');
select is_empty($$ select * from api.worker_purge_expired('2000-02-01 00:00:00+00') $$, 'again: nothing (idempotent)');
select results_eq($$ select id, result from api.worker_purge_expired('2000-02-01 00:00:00.000001+00') $$,
  $$ values (tests.k('c944'), 'deleted'::text) $$, 'the boundary: due at its purge_after');
select tests.act_as_owner();
select results_eq($$ select id, archived_at is not null from cms.entries where id = tests.k('c942')
                    union all select id, archived_at is not null from cms.assets where id = tests.k('a940') order by 1 $$,
  $$ values (tests.k('a940'), true), (tests.k('c942'), true) $$, 'the blocked file and the suspended tenant''s entry stay');
select results_eq($$ select action, actor_id from cms.audit_log where target_id = tests.k('c940') and action like '%deleted' $$,
  $$ values ('system.entry.deleted'::text, null::uuid) $$, 'the sweep''s deletion is a system event');
select results_eq($$ select purged_by from cms.purged_items where id = tests.k('c940') $$,
  $$ values (null::uuid) $$, 'its tombstone names no one');
update cms.tenants set status = 'active' where id = tests.tenant('demo');
select tests.act_as_service();
select results_eq($$ select id, result from api.worker_purge_expired('2000-02-01 00:00:00.000001+00') $$,
  $$ values (tests.k('c942'), 'deleted'::text) $$, 'the tenant active again: its entry is purged');
select tests.act_as_owner();

-- ---------------------------------------------------------------------------
-- 8. The existing readers.
insert into cms.releases (id, tenant_id, number, status, created_at) values
  (tests.k('a927'), tests.tenant('labak'), 9207, 'building', now());
select tests.act_as_service();
select is((select pg_catalog.jsonb_agg(e ->> 'entry_id' order by e ->> 'entry_id')
           from pg_catalog.jsonb_array_elements(api.worker_release_snapshot(tests.k('a927')) -> 'entries') e),
  jsonb_build_array(tests.k('c912')::text, tests.k('c921')::text, tests.k('c930')::text),
  'the snapshot leaves trashed entries out (c922, c931 and c933 are trashed and still published)');
select tests.act_as(tests.persona('editor_labak'));
select is((api.asset_summary(tests.tenant('labak')) ->> 'archived')::int,
  (select count(*)::int from cms.assets where tenant_id = tests.tenant('labak') and archived_at is not null),
  'asset_summary counts the trashed files as archived');
select is((select count(*)::int from api.asset_list where id in (tests.k('a903'), tests.k('a904'), tests.k('a908'))), 0,
  'asset_list has no row for a deleted file');

select * from finish();
rollback;
