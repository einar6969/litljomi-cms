-- The undo of a change to a file's details (decision 107, point 9; docs/plans/publishing-architecture.md,
-- sections 3.7 and 3.10, stage 5; spec §4.6, §5.6). Generic, every tenant.
--
--   1. api.save_asset_details(...): the five details the build reads, in one statement, returning the
--      version it produced, or null when it changed nothing: the file is then at a version somebody else
--      made, and there is nothing of this save to undo. The two saves the editor has (api.update_asset and
--      api.update_asset_text) return nothing, and what a function returns can't be changed without
--      dropping it. Reading the version after such a save is no substitute: another editor's save in
--      between would be in the version read, and an undo made against it would overwrite that save.
--      Nor would the two together do: one save of the panel would be two versions. Both stay as they are.
--   2. api.restore_asset_details(...): puts five earlier values back, only while the file is at exactly
--      the version named, which is checked under the row's lock. A later change by anyone, the other
--      editor's or one's own in another tab, makes it a version_conflict and nothing is written. The
--      earlier values are the caller's: nothing of them is stored.
--
-- **Dark.** The undo is refused for everyone until the switch `asset_undo` (cms.feature_switches) has a
-- row for the file's tenant or for all; no row is inserted here. The save gives an editor nothing the
-- two existing ones do not.
--
-- The version is the trigger's (private.assets_details_version, 20261220101000_release_record.sql): a
-- save, or an undo, that changes one of the five raises it by one; one that changes none leaves it. An
-- undo returns the version the file is at afterwards. It is itself a change: it is audited,
-- recorded as activity and released as any other.
--
-- Additive and forward-only: two new functions, no table, grant or existing function touched. Both have
-- api.update_asset's shape and checks: SECURITY INVOKER with search_path = '' and schema-qualified names;
-- the tenant comes from the file's row (not_found when the caller cannot see it); the tenant row is
-- locked FOR SHARE and its status read (tenant_inactive); the columns' own checks refuse a value out of
-- range (23514). A file in the trash may be changed, as today.

set local lock_timeout = '5s';

create function api.save_asset_details(p_asset_id uuid, p_focal_x real, p_focal_y real, p_default_alt text,
                                       p_caption text, p_credit text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_status text;
  v_before int;
  v_version int;
begin
  select a.tenant_id into v_tenant_id from cms.assets a where a.id = p_asset_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  -- Locked first, so that the version it rises from is the one this save meets.
  select a.details_version into v_before from cms.assets a where a.id = p_asset_id for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update cms.assets a
  set focal_x = p_focal_x, focal_y = p_focal_y, default_alt = p_default_alt, caption = p_caption, credit = p_credit
  where a.id = p_asset_id
  returning a.details_version into v_version;
  -- A membership that ended since the lock: the row is no longer the caller's to change, and was not.
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return nullif(v_version, v_before);
end;
$$;

-- As above, and: feature_off when the switch is off for the file's tenant; version_conflict when the
-- file is not at p_expected_version (null included).
create function api.restore_asset_details(p_asset_id uuid, p_expected_version int, p_focal_x real, p_focal_y real,
                                          p_default_alt text, p_caption text, p_credit text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_status text;
  v_version int;
begin
  select a.tenant_id into v_tenant_id from cms.assets a where a.id = p_asset_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not api.feature_enabled('asset_undo', v_tenant_id) then
    raise exception 'feature_off' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  -- Locked first, then compared: a save under way is waited for, and its version is the one read.
  select a.details_version into v_version from cms.assets a where a.id = p_asset_id for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_expected_version is distinct from v_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  update cms.assets a
  set focal_x = p_focal_x, focal_y = p_focal_y, default_alt = p_default_alt, caption = p_caption, credit = p_credit
  where a.id = p_asset_id
  returning a.details_version into v_version;
  -- A membership that ended since the lock: the row is no longer the caller's to change, and was not.
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return v_version;
end;
$$;

revoke all on function api.save_asset_details(uuid, real, real, text, text, text),
  api.restore_asset_details(uuid, int, real, real, text, text, text)
  from public, anon, service_role;
grant execute on function api.save_asset_details(uuid, real, real, text, text, text),
  api.restore_asset_details(uuid, int, real, real, text, text, text)
  to authenticated;
