-- supabase/tests/database/010_catalog.test.sql
-- Catalog tests (spec §8.5). Later tasks extend this file with the assertions
-- that need tables.
begin;
\ir _helpers.sql
select plan(78);

select has_schema('api');
select has_schema('cms');
select has_schema('private');
select ok(not has_schema_privilege('anon', 'cms', 'usage'), 'anon has no usage on cms');
select ok(not has_schema_privilege('anon', 'private', 'usage'), 'anon has no usage on private');
-- The reference triggers run as the invoking role and call private.extract_refs,
-- so authenticated and service_role have usage on private (spec §4.5
-- "Reference-extraction grant", plan decision 26); what they may execute there
-- is pinned below.
select ok(has_schema_privilege('authenticated', 'private', 'usage'), 'authenticated has usage on private (decision 26)');
select ok(has_schema_privilege('service_role', 'private', 'usage'), 'service_role has usage on private (decision 26)');
select ok(not has_schema_privilege('authenticated', 'private', 'create'), 'authenticated cannot create in private');
select ok(not has_schema_privilege('service_role', 'private', 'create'), 'service_role cannot create in private');
select ok(has_schema_privilege('authenticated', 'api', 'usage'), 'authenticated has usage on api');
select ok(has_schema_privilege('authenticated', 'cms', 'usage'), 'authenticated has usage on cms');
select ok(has_schema_privilege('service_role', 'api', 'usage'), 'service_role has usage on api');
select ok(has_schema_privilege('service_role', 'cms', 'usage'), 'service_role has usage on cms');
select is_empty($$ select 1 from pg_extension where extname = 'pg_graphql' $$, 'pg_graphql is disabled');
-- EXECUTE is revoked from PUBLIC globally (§4.5): postgres's default ACL for
-- functions in all schemas (defaclnamespace 0) exists and has no PUBLIC entry.
-- Assumes the migrations run as postgres (the local stack's migration role and
-- the role Task 4's `alter default privileges for role postgres` names); if they
-- ran as another role, this check would have to name that role.
select ok(exists (select 1 from pg_default_acl d
  where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0 and d.defaclobjtype = 'f'
    and not exists (select 1 from aclexplode(d.defaclacl) a where a.grantee = 0)),
  'global default privileges revoke EXECUTE on functions from PUBLIC');
-- The SECURITY DEFINER and search_path checks below cover every function in
-- these schemas: the Auth hook, the trigger functions in private and the api
-- functions (Task 10 on).
-- no SECURITY DEFINER anywhere in our schemas
select is_empty($$ select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('api','cms','private') and p.prosecdef $$, 'no security definer functions');
-- every function in our schemas pins search_path to ''
select is_empty($$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('api','cms','private')
    and not coalesce(p.proconfig @> array['search_path=""'], false) $$, 'search_path pinned');
-- nothing in api is executable by anon (hence PUBLIC)
select is_empty($$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'api' and has_function_privilege('anon', p.oid, 'execute') $$, 'anon executes nothing in api');
-- ... and the check above is not vacuous.
select ok(exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'api'),
  'api holds functions (so the anon check is not vacuous)');
-- No api function carries a PUBLIC grant, and none has a null ACL (a null ACL
-- means the built-in default, which includes EXECUTE for PUBLIC).
select is_empty($$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'api'
    and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)) $$,
  'no api function is executable by PUBLIC');
-- worker_* and admin_* (§4.6, §8.1 item 2; plan Task 11): EXECUTE for
-- service_role only; the owner (postgres) is the only other grantee. 45 = 35
-- worker_* (11 from Task 11, worker_claim_request and worker_record_alert from
-- Task 19, worker_tenants_to_release and worker_deliveries_to_retry from
-- Task 21, worker_fail_stale_releases and worker_pointer_check from Task 30,
-- worker_next_attempt_at and worker_release_retry from M3-02, worker_asset_metadata and
-- worker_private_orphans from M3-07, worker_preview_sites from M3-10, worker_record_release_media,
-- worker_claim_release_cleanup and worker_finish_release_cleanup from M3-06, worker_preview_tenant
-- and worker_preview_draft from M3-11, worker_claim_alert_email from M3-04, worker_record_pointer_lag
-- from M3-08, worker_entry_was_delivered from M5-01, worker_entry_check_candidates,
-- worker_claim_entry_checks and worker_record_entry_check from the before-site checks,
-- worker_purge_expired from the trash, worker_has_unreleased_commits from R13 (121); the trash's
-- purge_entry and purge_assets are service_role only too, pinned in 119_trash)
-- + 10 admin_* functions (3 from Task 11, admin_set_preview_secret from M3-10,
-- admin_outdated_drafts and admin_migrate_draft from M2-13, admin_set_preview_url
-- from fix/preview-url, admin_set_webhook_secret, admin_set_tenant_status and
-- admin_remove_membership from M4-01; admin_migrate_draft's overload with p_preview_detail and
-- admin_set_preview_detail from the list's contextual column, 125; admin_grant_editor and
-- admin_revoke_editor from the editor invitations, 126, whose invitation_* are service_role only too,
-- pinned there; worker_feature_enabled from the switches and worker_release_snapshot_v2,
-- worker_record_release_changes and worker_settle_release_inputs from the release record, 128; the seven
-- functions of the sites' proofs, 130;
-- worker_tenants_to_release_v2 from the automatic releases, 131; the nine of retention by expiry, 132;
-- worker_sites_last_confirmed from the alert per outage, 137; worker_tenants_to_release_v3 from the
-- cleanup's first part, less worker_tenants_to_release and its _v2, which its second dropped, 139;
-- worker_delete_expired_replaced_drafts from the replaced drafts, 147; admin_friction from the friction record, 149;
-- worker_delete_stale_presence and worker_delete_ended_presence_windows from people working together, 152; worker_fire_schedules from
-- timed withdrawal, 153; the seven of the photo request, 158; the same counts as
-- 100_escalation); a task that adds
-- one updates both files.
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'api' and p.proname ~ '^(worker|admin)_'), 91,
  'api holds the 91 worker_* and admin_* functions (so the checks below are not vacuous)');
select is_empty($$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'api' and p.proname ~ '^(worker|admin)_'
    and (not has_function_privilege('service_role', p.oid, 'execute')
         or has_function_privilege('authenticated', p.oid, 'execute')
         or has_function_privilege('anon', p.oid, 'execute')) $$,
  'every worker_* and admin_* function is executable by service_role and not by authenticated or anon');
select is_empty($$ select p.oid::regprocedure::text, a.grantee::regrole::text from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace, aclexplode(p.proacl) a
  where n.nspname = 'api' and p.proname ~ '^(worker|admin)_'
    and (a.grantee = 0 or a.grantee::regrole::text not in ('postgres', 'service_role')) $$,
  'worker_* and admin_* grantees: postgres (owner) and service_role only');
-- The editor's functions and the worker's never overlap: no api function is
-- executable by both authenticated and service_role.
select is_empty($$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'api' and has_function_privilege('authenticated', p.oid, 'execute')
    and has_function_privilege('service_role', p.oid, 'execute') $$,
  'no api function is executable by both authenticated and service_role');

-- Relations in api (§4.2): security_invoker views only, nothing for anon or PUBLIC.
select is_empty($$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'api' and c.relkind <> 'v' $$, 'api holds no relation but views');
select is_empty($$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'api' and c.relkind = 'v'
    and not coalesce(c.reloptions @> array['security_invoker=true'], false) $$,
  'every api view is security_invoker');
select is_empty($$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'api'
    and (has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
         or has_any_column_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
         or c.relacl is null
         or exists (select 1 from aclexplode(c.relacl) a where a.grantee = 0)) $$,
  'anon and PUBLIC have no privilege on any api relation');

-- The same rules for every function postgres owns, in any schema (§4.2 "no
-- SECURITY DEFINER anywhere"; Task 4 security r1, Minor 2). Supabase's
-- per-schema default ACLs still grant EXECUTE to anon, authenticated and
-- service_role on functions created in public and storage, so a function
-- created there by a migration would be reachable at once. Excluded:
-- extension members (pg_depend deptype 'e'), whose definitions come from the
-- extension's own scripts, not from our migrations (pgTAP, installed by the
-- test runner as postgres, is one). Functions owned by Supabase's roles
-- (supabase_admin, supabase_auth_admin, supabase_storage_admin, ...) are not
-- ours and are not checked.
create function tests.postgres_functions() returns setof oid
language sql
set search_path = ''
as $$
  select p.oid from pg_catalog.pg_proc p
  where p.proowner = 'postgres'::regrole
    and not exists (select 1 from pg_catalog.pg_depend d
      where d.classid = 'pg_catalog.pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
$$;
select is_empty($$ select p.oid::regprocedure::text from pg_proc p
  where p.oid in (select tests.postgres_functions()) and p.prosecdef $$,
  'no security definer function owned by postgres, in any schema');
select is_empty($$ select p.oid::regprocedure::text from pg_proc p
  where p.oid in (select tests.postgres_functions())
    and not coalesce(p.proconfig @> array['search_path=""'], false) $$,
  'every function owned by postgres, in any schema, pins search_path to ''''');
-- Our functions live in api, cms and private only (tests is this suite's own
-- schema, rolled back with it), never in public, storage or another schema
-- whose default ACLs grant EXECUTE to the API roles.
select is_empty($$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.oid in (select tests.postgres_functions()) and n.nspname not in ('api', 'cms', 'private', 'tests') $$,
  'postgres owns no function outside api, cms, private (and the test schema)');
-- anon executes none of them (the test helpers in tests are granted to anon on
-- purpose and are excluded).
select is_empty($$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.oid in (select tests.postgres_functions()) and n.nspname <> 'tests'
    and has_function_privilege('anon', p.oid, 'execute') $$,
  'anon executes no function owned by postgres');

-- Tables (§8.5): every cms table has RLS enabled; anon has no privilege on cms.
select is_empty($$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'cms' and c.relkind in ('r', 'p') and not c.relrowsecurity $$, 'RLS enabled on every cms table');
select is_empty($$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'cms' and c.relkind in ('r', 'p', 'v', 'm', 'f')
    and (has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
         or has_any_column_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')) $$,
  'anon has no privilege on any cms table');
-- Functions in private: triggers fire without an EXECUTE check, and the Auth hook
-- is granted to supabase_auth_admin only (012_auth_hook). The exceptions are
-- private.extract_refs, which the reference triggers call as the invoking role
-- (decision 26): executable by authenticated and service_role, never by anon;
-- and the trash's helpers, which its api functions call as their caller
-- (20261203100000_trash): trash_window and trash_uses for both roles,
-- purge_refusal and purge_item for service_role only (pinned in 119_trash);
-- and extract_text, which the text trigger calls as the invoking role, as
-- extract_refs (20261230102000_draft_text); and image_alt_state, which the reference trigger calls
-- in the same way (20261231110000_image_use_alts; pinned in 151).
select is_empty($$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private'
    and p.oid not in ('private.extract_refs(jsonb)'::regprocedure, 'private.extract_text(jsonb)'::regprocedure,
                      'private.image_alt_state(jsonb, text)'::regprocedure, 'private.trash_window()'::regprocedure,
                      'private.trash_uses(uuid, text, uuid)'::regprocedure,
                      'private.purge_refusal(text, uuid, uuid)'::regprocedure,
                      'private.purge_item(text, uuid, uuid)'::regprocedure)
    and (has_function_privilege('anon', p.oid, 'execute')
         or has_function_privilege('authenticated', p.oid, 'execute')
         or has_function_privilege('service_role', p.oid, 'execute')) $$,
  'anon, authenticated and service_role execute nothing in private except extract_refs, extract_text, image_alt_state and the trash''s helpers');
select set_eq($$ select case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, a.privilege_type
     from pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
     where p.oid = 'private.extract_refs(jsonb)'::regprocedure $$,
  $$ values ('postgres', 'EXECUTE'), ('authenticated', 'EXECUTE'), ('service_role', 'EXECUTE') $$,
  'extract_refs grantees are exactly postgres, authenticated and service_role (not PUBLIC, anon)');
select set_eq($$ select case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, a.privilege_type
     from pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
     where p.oid = 'private.extract_text(jsonb)'::regprocedure $$,
  $$ values ('postgres', 'EXECUTE'), ('authenticated', 'EXECUTE'), ('service_role', 'EXECUTE') $$,
  'extract_text grantees are the same three');

-- Tenant tables: the definitive list in §4.3, in one place. Tables that later
-- tasks create are checked as soon as they exist.
create function tests.tenant_tables() returns text[]
language sql
set search_path = ''
as $$
  select array['memberships', 'entries', 'drafts', 'revisions', 'draft_refs', 'revision_refs', 'assets',
               'publish_requests', 'releases', 'sites', 'site_deliveries', 'site_entry_checks', 'purged_items',
               'invitations', 'revoked_editors', 'type_orders', 'release_changes', 'activity',
               'site_entry_proofs', 'site_order_proofs', 'release_expiries', 'invitation_sends', 'editor_mails',
               'draft_text', 'replaced_drafts', 'copy_checks',
               'entry_notes', 'type_confirmations', 'entry_presence', 'presence_windows', 'editor_visits', 'editor_seen', 'entry_schedules',
               'link_checks', 'link_reads', 'shared_previews', 'shared_preview_answers', 'photo_requests', 'photo_request_places']
$$;
-- Every cms table with a tenant_id column is in the list, so a new table cannot
-- escape the checks below. The two exceptions (§4.3: nullable tenant_id, their
-- own policies) are audit_log (Task 10) and feature_switches, where no tenant
-- means every tenant (20261220100000_feature_switches; pinned below).
-- friction_counts (20261230120000_friction) has no tenant_id at all, on purpose: it is not a tenant
-- table and names no tenant (Einar, 2026-12-29). Its columns, grants and policies are pinned in 149.
select is_empty($$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
  where n.nspname = 'cms' and c.relkind in ('r', 'p')
    and c.relname <> all (tests.tenant_tables()) and c.relname not in ('audit_log', 'feature_switches') $$,
  'every cms table with a tenant_id column is a §4.3 tenant table');
-- Every tenant table that exists has tenant_id not null (§4.1 rule 3).
select is_empty($$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'cms' and c.relkind in ('r', 'p') and c.relname = any (tests.tenant_tables())
    and not exists (select 1 from pg_attribute a
      where a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnotnull and not a.attisdropped) $$,
  'every existing tenant table has tenant_id not null');
-- The tenant tables created so far (this list grows with each task), so the two
-- checks above cannot pass because a table is missing.
select set_eq($$ select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'cms' and c.relkind in ('r', 'p') and c.relname = any (tests.tenant_tables()) $$,
  array['memberships', 'entries', 'drafts', 'revisions', 'draft_refs', 'revision_refs', 'assets',
        'publish_requests', 'releases', 'sites', 'site_deliveries', 'site_entry_checks', 'purged_items',
        'invitations', 'revoked_editors', 'type_orders', 'release_changes', 'activity',
        'site_entry_proofs', 'site_order_proofs', 'release_expiries', 'invitation_sends', 'editor_mails',
        'draft_text', 'replaced_drafts', 'copy_checks',
        'entry_notes', 'type_confirmations', 'entry_presence', 'presence_windows', 'editor_visits', 'editor_seen', 'entry_schedules',
        'link_checks', 'link_reads', 'shared_previews', 'shared_preview_answers', 'photo_requests', 'photo_request_places'],
  'tenant tables created so far: all thirty-nine of the §4.3 list');
-- Every foreign key between two tenant tables (§4.1 rule 3, the §4.3 list) pairs
-- tenant_id with tenant_id, so a cross-tenant reference cannot exist.
select is_empty($$ select c.conname from pg_constraint c
  join pg_class src on src.oid = c.conrelid join pg_namespace sn on sn.oid = src.relnamespace
  join pg_class dst on dst.oid = c.confrelid join pg_namespace dn on dn.oid = dst.relnamespace
  where c.contype = 'f' and sn.nspname = 'cms' and dn.nspname = 'cms'
    and src.relname = any (tests.tenant_tables()) and dst.relname = any (tests.tenant_tables())
    and not exists (
      select 1 from unnest(c.conkey, c.confkey) as k(src_att, dst_att)
      join pg_attribute sa on sa.attrelid = c.conrelid and sa.attnum = k.src_att
      join pg_attribute da on da.attrelid = c.confrelid and da.attnum = k.dst_att
      where sa.attname = 'tenant_id' and da.attname = 'tenant_id') $$,
  'every foreign key between tenant tables is composite with tenant_id');
-- History is append-only (§4.3, §4.5): no UPDATE (table or column), DELETE or
-- TRUNCATE on revisions and audit_log for anon, authenticated or service_role.
select is_empty($$ select r.rolname, t.tbl from pg_roles r
  cross join (values ('cms.revisions'), ('cms.audit_log')) as t(tbl)
  where r.rolname in ('anon', 'authenticated', 'service_role')
    and (has_table_privilege(r.rolname, t.tbl, 'UPDATE, DELETE, TRUNCATE')
         or has_any_column_privilege(r.rolname, t.tbl, 'UPDATE')) $$,
  'no UPDATE, DELETE or TRUNCATE on revisions or audit_log for anon, authenticated or service_role');

-- ---------------------------------------------------------------------------
-- The publishing architecture's stage 1 (decision 107; 20261220100000_feature_switches,
-- 20261220101000_release_record, 20261220102000_activity): the new tables' grants and policies
-- and the new functions' grantees, exactly (§4.5, §4.6). Their behaviour is in 128 and 129.
create function tests.table_grants(p_table regclass)
returns table (grantee text, privilege text)
language sql
set search_path = ''
as $$
  select r.rolname::text, v.priv
  from pg_catalog.pg_roles r
  cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) as v (priv)
  where r.rolname in ('anon', 'authenticated', 'service_role')
    and pg_catalog.has_table_privilege(r.rolname, p_table, v.priv)
$$;
create function tests.function_grantees(p_function regprocedure)
returns setof text
language sql
set search_path = ''
as $$
  select case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end
  from pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
  where p.oid = p_function and a.privilege_type = 'EXECUTE'
$$;

-- draft_text (20261230102000): written by the drafts' trigger as whoever writes the draft; deleted by nobody.
select set_eq($$ select * from tests.table_grants('cms.draft_text') $$,
  $$ values ('authenticated', 'SELECT'), ('authenticated', 'INSERT'), ('authenticated', 'UPDATE'),
            ('service_role', 'SELECT'), ('service_role', 'INSERT'), ('service_role', 'UPDATE') $$,
  'draft_text: SELECT, INSERT and UPDATE for both roles, no DELETE, nothing for anon');
select policies_are('cms', 'draft_text', array['draft_text_select_member', 'draft_text_insert_member', 'draft_text_update_member'],
  'draft_text: the member policies, one per granted command');
select is_empty($$ select policyname from pg_catalog.pg_policies where schemaname = 'cms' and tablename = 'draft_text'
                   and (roles <> array['authenticated']::name[] or qual ilike '%platform_admins%' or with_check ilike '%platform_admins%') $$,
  'draft_text: no policy for another role, and no platform-admin clause');
-- Each of its predicates is draft_refs' own, but for the table's name.
select is_empty($$ select t.p from (
    select unnest(array[qual, with_check]) from pg_catalog.pg_policies where schemaname = 'cms' and tablename = 'draft_text') as t (p)
  where t.p is not null and replace(t.p, 'draft_text', 'draft_refs') <> (
    select r.qual from pg_catalog.pg_policies r where r.schemaname = 'cms' and r.tablename = 'draft_refs' and r.cmd = 'SELECT') $$,
  'draft_text: the membership predicate of draft_refs, character for character');
select set_eq($$ select * from tests.function_grantees('api.search_entries(uuid, text[], text, int)') $$, array['postgres', 'authenticated'],
  'search_entries: executable by authenticated only');

-- feature_switches: read by both roles, written by none, in any column.
select set_eq($$ select * from tests.table_grants('cms.feature_switches') $$,
  $$ values ('authenticated', 'SELECT'), ('service_role', 'SELECT') $$,
  'feature_switches: SELECT for authenticated and service_role, nothing else for any API role');
select is_empty($$ select 'authenticated', * from tests.column_privs('authenticated', 'cms.feature_switches')
                   union all select 'service_role', * from tests.column_privs('service_role', 'cms.feature_switches')
                   union all select 'anon', * from tests.column_privs('anon', 'cms.feature_switches') $$,
  'feature_switches: no column INSERT or UPDATE for any API role');
select policies_are('cms', 'feature_switches', array['feature_switches_select_member'],
  'feature_switches: one select policy (the rows for all, and a member''s own tenants)');

-- type_orders: the mover's trigger writes as authenticated; the worker reads and clears the mark.
select set_eq($$ select * from tests.table_grants('cms.type_orders') $$,
  $$ values ('authenticated', 'SELECT'), ('authenticated', 'INSERT'), ('service_role', 'SELECT') $$,
  'type_orders: SELECT and INSERT for authenticated, SELECT for service_role, no table-level UPDATE or DELETE');
select set_eq($$ select * from tests.column_privs('authenticated', 'cms.type_orders') where priv = 'UPDATE' $$,
  $$ values ('version', 'UPDATE'), ('changed_at', 'UPDATE'), ('pending_since', 'UPDATE') $$,
  'type_orders: authenticated updates the version and its times, never the key');
select set_eq($$ select * from tests.column_privs('service_role', 'cms.type_orders') $$,
  $$ values ('pending_since', 'UPDATE') $$,
  'type_orders: service_role updates pending_since only');
select policies_are('cms', 'type_orders',
  array['type_orders_select_member', 'type_orders_insert_member', 'type_orders_update_member'],
  'type_orders: the member policies, one per granted command');

-- release_changes: written once by the worker, read by members.
select set_eq($$ select * from tests.table_grants('cms.release_changes') $$,
  $$ values ('authenticated', 'SELECT'), ('service_role', 'SELECT'), ('service_role', 'INSERT') $$,
  'release_changes: SELECT for authenticated; SELECT and INSERT for service_role; nothing else');
select is_empty($$ select * from tests.column_privs('authenticated', 'cms.release_changes')
                   union all select * from tests.column_privs('service_role', 'cms.release_changes') where priv <> 'INSERT'
                   union all select * from tests.column_privs('anon', 'cms.release_changes') $$,
  'release_changes: no column UPDATE for anyone, no INSERT for authenticated');
select policies_are('cms', 'release_changes', array['release_changes_select_member'],
  'release_changes: one select policy for members');

-- activity: read by members; inserted per column by both roles (never id or at); append-only.
select set_eq($$ select * from tests.table_grants('cms.activity') $$,
  $$ values ('authenticated', 'SELECT') $$,
  'activity: SELECT for authenticated, and no table-level write for any API role');
select set_eq($$ select * from tests.column_privs('authenticated', 'cms.activity') $$,
  $$ values ('tenant_id', 'INSERT'), ('actor_id', 'INSERT'), ('kind', 'INSERT'), ('entry_id', 'INSERT'),
            ('asset_id', 'INSERT'), ('entry_type', 'INSERT'), ('ref', 'INSERT') $$,
  'activity: authenticated inserts the seven columns the triggers write, never id or at');
select set_eq($$ select * from tests.column_privs('service_role', 'cms.activity') $$,
  $$ values ('tenant_id', 'INSERT'), ('actor_id', 'INSERT'), ('kind', 'INSERT'), ('entry_id', 'INSERT'),
            ('asset_id', 'INSERT'), ('entry_type', 'INSERT'), ('ref', 'INSERT') $$,
  'activity: service_role inserts the same seven columns, and reads nothing');
select policies_are('cms', 'activity', array['activity_select_member', 'activity_insert_member'],
  'activity: a member select policy and an insert policy');
-- No console policy on any of the four (§4.5 "Console reads" names the six tables that have one).
select is_empty($$ select tablename, policyname from pg_catalog.pg_policies
                   where schemaname = 'cms' and tablename in ('feature_switches', 'type_orders', 'release_changes', 'activity')
                     and (qual ilike '%platform_admins%' or with_check ilike '%platform_admins%') $$,
  'no platform-admin clause on the four new tables');
-- The records are append-only for the API roles, as revisions and audit_log are above.
select is_empty($$ select r.rolname, t.tbl from pg_roles r
  cross join (values ('cms.activity'), ('cms.release_changes'), ('cms.feature_switches')) as t(tbl)
  where r.rolname in ('anon', 'authenticated', 'service_role')
    and (has_table_privilege(r.rolname, t.tbl, 'UPDATE, DELETE, TRUNCATE')
         or has_any_column_privilege(r.rolname, t.tbl, 'UPDATE')) $$,
  'no UPDATE, DELETE or TRUNCATE on activity, release_changes or feature_switches for anon, authenticated or service_role');
select is_empty($$ select r.rolname from pg_roles r
  where r.rolname in ('anon', 'authenticated', 'service_role')
    and has_table_privilege(r.rolname, 'cms.type_orders', 'DELETE, TRUNCATE') $$,
  'no DELETE or TRUNCATE on type_orders for anon, authenticated or service_role');

-- The new functions' grantees: the owner and one role each.
select set_eq($$ select tests.function_grantees('api.feature_enabled(text, uuid)') $$,
  array['postgres', 'authenticated'], 'feature_enabled: authenticated only');
select set_eq($$ select tests.function_grantees('api.restore_draft(uuid, uuid, integer, jsonb, integer, text, timestamp with time zone, text)') $$,
  array['postgres', 'authenticated'], 'restore_draft: authenticated only');
select set_eq($$ select p.oid::regprocedure::text, g
                 from pg_catalog.pg_proc p, tests.function_grantees(p.oid::regprocedure) g
                 where p.oid in ('api.worker_feature_enabled(text, uuid)'::regprocedure,
                                 'api.worker_release_snapshot_v2(uuid)'::regprocedure,
                                 'api.worker_record_release_changes(uuid, jsonb, uuid[])'::regprocedure,
                                 'api.worker_settle_release_inputs(uuid)'::regprocedure) $$,
  $$ values ('api.worker_feature_enabled(text,uuid)', 'postgres'), ('api.worker_feature_enabled(text,uuid)', 'service_role'),
            ('api.worker_release_snapshot_v2(uuid)', 'postgres'), ('api.worker_release_snapshot_v2(uuid)', 'service_role'),
            ('api.worker_record_release_changes(uuid,jsonb,uuid[])', 'postgres'), ('api.worker_record_release_changes(uuid,jsonb,uuid[])', 'service_role'),
            ('api.worker_settle_release_inputs(uuid)', 'postgres'), ('api.worker_settle_release_inputs(uuid)', 'service_role') $$,
  'the four new worker functions: service_role only');
-- The stage's trigger functions are in private and granted to nobody (the private check above
-- covers them); they exist, so that check is not vacuous for them.
select set_eq($$ select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'private'
                   and p.proname in ('assets_details_version', 'entries_bump_type_order', 'activity_force_actor',
                                     'activity_entries', 'activity_assets', 'activity_purged_items') $$,
  array['assets_details_version', 'entries_bump_type_order', 'activity_force_actor', 'activity_entries',
        'activity_assets', 'activity_purged_items'],
  'the six new trigger functions are in private');

-- ---------------------------------------------------------------------------
-- Stage 2a (20261220110000_site_proofs): what each site was shown to hold. Read by members, written
-- by the worker's functions, deleted by nobody. Their behaviour is in 130.
select set_eq($$ select 'entry', * from tests.table_grants('cms.site_entry_proofs')
                 union all select 'order', * from tests.table_grants('cms.site_order_proofs') $$,
  $$ values ('entry', 'authenticated', 'SELECT'), ('entry', 'service_role', 'SELECT'), ('entry', 'service_role', 'INSERT'),
            ('order', 'authenticated', 'SELECT'), ('order', 'service_role', 'SELECT'), ('order', 'service_role', 'INSERT') $$,
  'the proofs: SELECT for authenticated; SELECT and INSERT for service_role; no table-level UPDATE, DELETE or TRUNCATE');
select set_eq($$ select * from tests.column_privs('service_role', 'cms.site_entry_proofs') where priv = 'UPDATE' $$,
  $$ select c, 'UPDATE' from unnest(array['release_id', 'release_number', 'expect', 'content_hash', 'absent_checks', 'status', 'attempts',
       'first_failed_at', 'next_attempt_at', 'claimed_at', 'checked_at', 'last_error', 'proven_by', 'second_due_at', 'second_status',
       'second_checked_at', 'second_error', 'updated_at']) as c $$,
  'site_entry_proofs: service_role updates what its functions write, never the key or the tenant');
select set_eq($$ select * from tests.column_privs('service_role', 'cms.site_order_proofs') where priv = 'UPDATE' $$,
  $$ select c, 'UPDATE' from unnest(array['release_id', 'release_number', 'order_version', 'pages', 'status', 'attempts',
       'first_failed_at', 'next_attempt_at', 'claimed_at', 'checked_at', 'last_error', 'updated_at']) as c $$,
  'site_order_proofs: the same');
select is_empty($$ select * from tests.column_privs('authenticated', 'cms.site_entry_proofs')
                   union all select * from tests.column_privs('authenticated', 'cms.site_order_proofs')
                   union all select * from tests.column_privs('anon', 'cms.site_entry_proofs')
                   union all select * from tests.column_privs('anon', 'cms.site_order_proofs') $$,
  'the proofs: no column INSERT or UPDATE for authenticated or anon');
select policies_are('cms', 'site_entry_proofs', array['site_entry_proofs_select_member'], 'site_entry_proofs: one select policy for members');
select policies_are('cms', 'site_order_proofs', array['site_order_proofs_select_member'], 'site_order_proofs: one select policy for members');
select is_empty($$ select tablename, policyname from pg_catalog.pg_policies
                   where schemaname = 'cms' and tablename in ('site_entry_proofs', 'site_order_proofs')
                     and (qual !~ 'memberships' or qual ilike '%platform_admins%') $$,
  'and it is the membership, with no platform-admin clause');
select set_eq($$ select p.proname::text, g from pg_catalog.pg_proc p join pg_namespace n on n.oid = p.pronamespace,
                        tests.function_grantees(p.oid::regprocedure) g
                 where n.nspname = 'api' and p.proname ~ '(proof|second_look|releases_to_open)' $$,
  $$ select f, g from unnest(array['worker_open_proofs', 'worker_claim_proofs', 'worker_record_proof', 'worker_record_order_proof',
                                   'worker_record_delivery_proofs', 'worker_releases_to_open', 'worker_record_second_look']) as f, unnest(array['postgres', 'service_role']) as g $$,
  'the seven functions of the proofs: service_role only');

-- Stage 3a (20261220150000_retention_expiry): what the expiry rule named. The worker adds rows; nobody
-- changes or deletes one, and no editor reads one. Its behaviour is in 132.
select set_eq($$ select * from tests.table_grants('cms.release_expiries') $$,
  $$ values ('service_role', 'SELECT'), ('service_role', 'INSERT') $$,
  'release_expiries: SELECT and INSERT for service_role, nothing for anon or authenticated');
select is_empty($$ select * from tests.column_privs('authenticated', 'cms.release_expiries')
                   union all select * from tests.column_privs('service_role', 'cms.release_expiries') where priv <> 'INSERT'
                   union all select * from tests.column_privs('anon', 'cms.release_expiries') $$,
  'release_expiries: no column UPDATE for anyone');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'cms.release_expiries'::regclass)
          and not exists (select 1 from pg_catalog.pg_policies where schemaname = 'cms' and tablename = 'release_expiries'),
  'release_expiries: RLS on, and no policy lets an API role past it');

select * from finish();
rollback;
