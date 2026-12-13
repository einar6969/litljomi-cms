-- The content list's contextual column (Einar, 2026-12-13; decision 92): a short summary of one
-- field of each draft, the type's `preview.detail` (Verk's categories, Starfsfólk's job title),
-- written with the draft as `title` and `sort_at` are and shown by api.entry_list.
--
-- - cms.drafts.preview_detail: text of at most 300 characters, derived by the writer from the
--   draft's own data (packages/schema `queryColumns`). Null for a type without a detail, an empty
--   field, or a draft not yet written with one.
-- - authenticated and service_role may update it (§4.5, amended by decision 92); nothing else
--   changes in either role's grants. version and updated_at stay trigger-owned.
-- - api.entry_list gains the column, appended.
-- - Writers: api.save_draft and api.admin_migrate_draft gain an overload with p_preview_detail
--   (no defaults, so a call names exactly one of them). The existing signatures stay for the code
--   deployed before this one and now clear the column, so a draft saved by old code never keeps a
--   detail from before the save; the next save, or the backfill, writes it again.
-- - api.admin_set_preview_detail, for the backfill (tools/cli `backfill-list-details`): sets the
--   column of one draft at the version that was read, only when it differs, so a second run
--   changes nothing. Like any draft update it raises the version by one (§4.3).
--
-- Additive: a new column, new functions, an appended view column; the bodies of the two existing
-- functions change, their signatures do not.

alter table cms.drafts add column preview_detail text
  constraint drafts_preview_detail_length check (pg_catalog.char_length(preview_detail) <= 300);

grant update (preview_detail) on cms.drafts to authenticated, service_role;

create or replace view api.entry_list with (security_invoker = true) as
select e.id, e.tenant_id, e.type, e.slug, d.title, d.sort_at, d.version as draft_version,
       e.published_draft_version,
       case
         when e.archived_at is not null then 'archived'
         when e.published_rev_id is null then 'draft'
         when d.version = e.published_draft_version then 'published'
         when d.version > e.published_draft_version then
           case when d.same_as_published then 'published' else 'changed' end
       end as status,
       e.archived_at, d.updated_at, e.first_published_at,
       coalesce(e.order_key, - extract(epoch from e.created_at)
                             + ('x' || pg_catalog.right(e.id::text, 12))::bit(48)::bigint * 1e-22) as order_position,
       d.preview_detail
from cms.entries e
join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id;

-- The deployed signature: as before, and the detail cleared.
create or replace function api.save_draft(p_entry_id uuid, p_expected_version int, p_data jsonb, p_schema_version int,
                                          p_title text, p_sort_at timestamptz)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version int;
begin
  update cms.drafts d
  set data = p_data, schema_version = p_schema_version, title = p_title, sort_at = p_sort_at, preview_detail = null
  where d.entry_id = p_entry_id and d.version = p_expected_version
  returning d.version into v_version;
  if found then
    return v_version;
  end if;
  if exists (select 1 from cms.drafts d where d.entry_id = p_entry_id) then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  raise exception 'not_found' using errcode = 'P0001';
end;
$$;

create function api.save_draft(p_entry_id uuid, p_expected_version int, p_data jsonb, p_schema_version int,
                               p_title text, p_sort_at timestamptz, p_preview_detail text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version int;
begin
  update cms.drafts d
  set data = p_data, schema_version = p_schema_version, title = p_title, sort_at = p_sort_at,
      preview_detail = p_preview_detail
  where d.entry_id = p_entry_id and d.version = p_expected_version
  returning d.version into v_version;
  if found then
    return v_version;
  end if;
  if exists (select 1 from cms.drafts d where d.entry_id = p_entry_id) then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  raise exception 'not_found' using errcode = 'P0001';
end;
$$;

-- The deployed signature: as before, and the detail cleared.
create or replace function api.admin_migrate_draft(p_entry_id uuid, p_expected_version int, p_from_schema_version int,
                                                   p_data jsonb, p_schema_version int, p_title text, p_sort_at timestamptz)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version int;
begin
  if p_from_schema_version is null or p_schema_version is null or p_schema_version <= p_from_schema_version then
    raise exception 'p_schema_version must be above p_from_schema_version' using errcode = '22023';
  end if;
  update cms.drafts d
  set data = p_data, schema_version = p_schema_version, title = p_title, sort_at = p_sort_at, preview_detail = null,
      updated_by = null
  where d.entry_id = p_entry_id and d.version = p_expected_version and d.schema_version = p_from_schema_version
  returning d.version into v_version;
  if found then
    return v_version;
  end if;
  if exists (select 1 from cms.drafts d where d.entry_id = p_entry_id) then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  raise exception 'not_found' using errcode = 'P0001';
end;
$$;

create function api.admin_migrate_draft(p_entry_id uuid, p_expected_version int, p_from_schema_version int,
                                        p_data jsonb, p_schema_version int, p_title text, p_sort_at timestamptz,
                                        p_preview_detail text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version int;
begin
  if p_from_schema_version is null or p_schema_version is null or p_schema_version <= p_from_schema_version then
    raise exception 'p_schema_version must be above p_from_schema_version' using errcode = '22023';
  end if;
  update cms.drafts d
  set data = p_data, schema_version = p_schema_version, title = p_title, sort_at = p_sort_at,
      preview_detail = p_preview_detail, updated_by = null
  where d.entry_id = p_entry_id and d.version = p_expected_version and d.schema_version = p_from_schema_version
  returning d.version into v_version;
  if found then
    return v_version;
  end if;
  if exists (select 1 from cms.drafts d where d.entry_id = p_entry_id) then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  raise exception 'not_found' using errcode = 'P0001';
end;
$$;

-- The backfill's write: one draft's detail, at the version that was read, only when it differs.
-- Returns the draft's version after the call: one more when it was written, the same when the
-- detail was already right. version_conflict: the draft has changed since it was read (the CLI
-- re-reads it); not_found: no draft for that entry. The tenant is the draft's own.
create function api.admin_set_preview_detail(p_entry_id uuid, p_expected_version int, p_preview_detail text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version int;
  v_detail text;
begin
  select d.version, d.preview_detail into v_version, v_detail from cms.drafts d where d.entry_id = p_entry_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_version is distinct from p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  if v_detail is not distinct from p_preview_detail then
    return v_version;
  end if;
  update cms.drafts d
  set preview_detail = p_preview_detail, updated_by = null
  where d.entry_id = p_entry_id
  returning d.version into v_version;
  return v_version;
end;
$$;

revoke all on function api.save_draft(uuid, int, jsonb, int, text, timestamptz, text) from public, anon, service_role;
grant execute on function api.save_draft(uuid, int, jsonb, int, text, timestamptz, text) to authenticated;
revoke all on function api.admin_migrate_draft(uuid, int, int, jsonb, int, text, timestamptz, text) from public, anon, authenticated;
grant execute on function api.admin_migrate_draft(uuid, int, int, jsonb, int, text, timestamptz, text) to service_role;
revoke all on function api.admin_set_preview_detail(uuid, int, text) from public, anon, authenticated;
grant execute on function api.admin_set_preview_detail(uuid, int, text) to service_role;
