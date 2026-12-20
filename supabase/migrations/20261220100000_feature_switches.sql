-- Switches for behaviour that waits for an activation (decision 107, point 10;
-- docs/plans/publishing-architecture.md, section 3.10). Generic, every tenant.
--
-- What a later stage of the publishing architecture builds dark is refused by the database until
-- its switch is on: the function that would act asks this table, inside the database. A row with a
-- tenant turns a feature on for that tenant; a row with no tenant turns it on for all. No row, which
-- is how this and every other migration leaves the table, means off.
--
--   1. cms.feature_switches (feature, tenant_id, created_at). Not a tenant table (§4.1 rule 3):
--      tenant_id may be null, as on audit_log, and it has its own policy.
--   2. No API role can write it: no INSERT, UPDATE, DELETE or TRUNCATE for anon, authenticated or
--      service_role. A switch is one statement by the database's owner, on Einar's word; taking it
--      back is one delete. Neither is a migration.
--   3. Reads: a member reads the rows for all tenants and the rows of their own tenants; the worker
--      (service_role) reads every row.
--   4. api.feature_enabled(p_feature, p_tenant_id) for authenticated and
--      api.worker_feature_enabled(p_feature, p_tenant_id) for service_role: true when a row for the
--      feature exists with no tenant or with that tenant. Two functions with one body, because no
--      api function is executable by both roles (010_catalog); each runs as its caller, so an
--      editor asking about a tenant they are not a member of sees only the rows for all.
--
-- Nothing reads a switch yet, and no row is inserted.
--
-- Additive and forward-only: one new table, its policy and grants, two new functions. Nothing
-- existing is touched. Every function is SECURITY INVOKER with search_path = '' and
-- schema-qualified names; PUBLIC has no EXECUTE through the global default privileges, and anon
-- and the other role are revoked explicitly.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The table. The feature names are the six of the plan's section 3.10; a new one is added by a
-- migration that replaces the check.
create table cms.feature_switches (
  feature text not null
    constraint feature_switches_feature_known check (feature in (
      'status_by_content', 'retention_expiry', 'housekeeping_off', 'shared_releases', 'send_again', 'asset_undo')),
  tenant_id uuid references cms.tenants (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- One row per feature for all tenants, and one per feature and tenant.
create unique index feature_switches_all_key on cms.feature_switches (feature) where tenant_id is null;
create unique index feature_switches_tenant_key on cms.feature_switches (feature, tenant_id) where tenant_id is not null;

-- ---------------------------------------------------------------------------
-- 2 and 3. RLS and grants. The membership predicate is the other tables', verbatim; keep it so.
alter table cms.feature_switches enable row level security;

create policy feature_switches_select_member on cms.feature_switches
  for select to authenticated
  using (tenant_id is null or exists (
    select 1 from cms.memberships m
    where m.tenant_id = feature_switches.tenant_id and m.user_id = (select auth.uid())
  ));

revoke all on cms.feature_switches from public, anon, authenticated, service_role;
grant select on cms.feature_switches to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. The question. A null feature or tenant is simply not on (no row matches a null feature; a
-- null tenant matches only the rows for all).
create function api.feature_enabled(p_feature text, p_tenant_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from cms.feature_switches s
    where s.feature = p_feature and (s.tenant_id is null or s.tenant_id = p_tenant_id)
  )
$$;

create function api.worker_feature_enabled(p_feature text, p_tenant_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from cms.feature_switches s
    where s.feature = p_feature and (s.tenant_id is null or s.tenant_id = p_tenant_id)
  )
$$;

revoke all on function api.feature_enabled(text, uuid) from public, anon, service_role;
grant execute on function api.feature_enabled(text, uuid) to authenticated;
revoke all on function api.worker_feature_enabled(text, uuid) from public, anon, authenticated;
grant execute on function api.worker_feature_enabled(text, uuid) to service_role;
