-- The alt text of each image use, and a file's own alt text apart from what a site shows
-- (Phase V, increment 7, the second release; decision 116; spec §4.3, §4.5, §4.6, §7.1). Generic, every tenant.
--
--   1. cms.draft_refs.alt_state: for each image a draft uses, whether that use has an alt text ('text'),
--      lacks one ('none') or is marked decorative ('decorative'). Null for every other reference: an
--      entry, and a link to a file. It is written with the reference, by the drafts' own trigger, and read
--      under the references' own membership policy. **It holds no text.** An empty alt text is 'none', an
--      unanswered question, unless the use is marked decorative (Einar, 2026-12-29).
--   2. api.image_use_list: the image uses of the entries outside the trash, for the alt-text session.
--   3. api.fill_asset_alt: gives a file its own alt text only where it has none. One statement decides, so
--      a text that somebody else saves meanwhile is never overwritten.
--   4. A change to a file's own alt text alone no longer asks for an automatic release: no site is ever
--      sent it (§7.1), so the release changed nothing. The details version still rises, so the undo
--      (api.undo_asset_details) is guarded as before.
--
-- Section 4 needs to know which version a site last had reason to read: cms.assets.details_shown_version,
-- null while that is details_version itself, so the files already there need no write. Only the details'
-- own trigger sets it. The automatic releases' selection is as it was, and reads details_version. Two
-- rare cases follow, each one release more than needed: a file's own alt text changed while a caption
-- waits to be built, or after a release left the file out.
--
-- **Locks.** drafts first, as a save takes them, then assets, then draft_refs, the order in which files are
-- trashed. Each waits for writers under way, and no save falls between the filling in and the new trigger.
--
-- Additive: two columns, one check, one view, two functions; three functions replaced under the same
-- signature. Code deployed before this neither reads nor writes any of it; its saves keep alt_state right
-- through the trigger.

set local lock_timeout = '5s';

-- In a block: the CLI sends a migration as one implicit transaction, where a bare LOCK is refused.
do $$ begin
  lock table cms.drafts in share row exclusive mode;
  lock table cms.assets in access exclusive mode;
end $$;

-- ---------------------------------------------------------------------------
-- 1. The state of each use.

alter table cms.draft_refs
  add column alt_state text,
  add constraint draft_refs_alt_state_check
    check (alt_state is null or (alt_state in ('text', 'none', 'decorative') and target_asset_id is not null));

-- The state of the image use whose reference stands at p_path (a path of private.extract_refs), or null
-- where the reference is no image use. An image field's value is the reference itself, with its alt text
-- beside `_ref`; an image in rich text holds the reference in its attrs, with the alt text beside it. A
-- link to a file has the same `attrs.asset`, under a mark and not under an image.
create function private.image_alt_state(p_data jsonb, p_path text)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select case
           when u.use is null then null
           when u.use ->> 'alt' ~ '\S' then 'text'
           when u.use -> 'decorative' = 'true'::jsonb then 'decorative'
           else 'none'
         end
  from (
    select case
             when v.own ? 'alt' then v.own
             when p_path like '%."attrs"."asset"' then (
               select case when n.node ->> 'type' = 'image' then n.node -> 'attrs' end
               from (select pg_catalog.jsonb_path_query_first(p_data,
                       pg_catalog.left(p_path, -pg_catalog.length('."attrs"."asset"'))::jsonpath)) as n (node))
           end
    from (select pg_catalog.jsonb_path_query_first(p_data, p_path::jsonpath)) as v (own)
  ) as u (use)
$$;

-- As extract_refs (§4.5 "Reference-extraction grant"): the trigger runs as the invoking role and calls it.
revoke all on function private.image_alt_state(jsonb, text) from public, anon, authenticated, service_role;
grant execute on function private.image_alt_state(jsonb, text) to authenticated, service_role;

-- As in 20261203100000_trash.sql, plus alt_state. The document is taken out of its stored form once
-- (#> '{}'), not once for each reference.
create or replace function private.drafts_sync_refs()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_data jsonb;
begin
  if tg_op = 'UPDATE' and new.data is not distinct from old.data then
    return null;
  end if;
  v_data := new.data #> '{}';
  delete from cms.draft_refs d
  where d.tenant_id = new.tenant_id and d.entry_id = new.entry_id;
  insert into cms.draft_refs (tenant_id, entry_id, path, target_entry_id, target_asset_id, alt_state)
  select new.tenant_id, new.entry_id, x.path,
         case when x.kind = 'entry' then x.ref end,
         case when x.kind = 'asset' then x.ref end,
         case when x.kind = 'asset' then private.image_alt_state(v_data, x.path) end
  from private.extract_refs(v_data) as x
  where not (
    exists (select 1 from cms.purged_items p
            where p.tenant_id = new.tenant_id and p.id = x.ref and p.kind = x.kind)
    and not exists (select 1 from cms.entries e
                    where x.kind = 'entry' and e.tenant_id = new.tenant_id and e.id = x.ref)
    and not exists (select 1 from cms.assets a
                    where x.kind = 'asset' and a.tenant_id = new.tenant_id and a.id = x.ref));
  return null;
end;
$$;

-- Every use there is.
update cms.draft_refs r
set alt_state = private.image_alt_state(d.data, r.path)
from cms.drafts d
where d.tenant_id = r.tenant_id and d.entry_id = r.entry_id and r.target_asset_id is not null;

-- ---------------------------------------------------------------------------
-- 2. The uses, for the session.

-- One row for each image in a draft of an entry outside the trash. on_site: the published version of the
-- entry shows the same file, so a visitor meets it now. Ids, a path, a state and the draft's title: never
-- the document (decision 65).
create view api.image_use_list with (security_invoker = true) as
select r.tenant_id, r.entry_id, e.type, d.title, r.path, r.target_asset_id as asset_id, r.alt_state,
       (e.published_rev_id is not null and exists (
          select 1 from cms.revision_refs rr
          where rr.tenant_id = e.tenant_id and rr.revision_id = e.published_rev_id
            and rr.target_asset_id = r.target_asset_id)) as on_site,
       d.updated_at as entry_updated_at
from cms.draft_refs r
join cms.entries e on e.tenant_id = r.tenant_id and e.id = r.entry_id
join cms.drafts d on d.tenant_id = r.tenant_id and d.entry_id = r.entry_id
where r.alt_state is not null
  and e.archived_at is null;

revoke all on api.image_use_list from public, anon, authenticated, service_role;
grant select on api.image_use_list to authenticated;

-- ---------------------------------------------------------------------------
-- 3. A file's own alt text, where it has none.

-- Whether it was written. False where the file has an alt text already, and for a document. The update
-- names the condition itself, so a text saved by somebody else since is met by it and kept.
create function api.fill_asset_alt(p_asset_id uuid, p_alt text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_status text;
begin
  if p_alt is null or p_alt !~ '\S' then
    raise exception 'invalid' using errcode = 'P0001';
  end if;
  select a.tenant_id into v_tenant_id from cms.assets a where a.id = p_asset_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  update cms.assets a
  set default_alt = p_alt
  where a.id = p_asset_id and a.mime like 'image/%' and coalesce(a.default_alt !~ '\S', true);
  return found;
end;
$$;

revoke all on function api.fill_asset_alt(uuid, text) from public, anon, authenticated, service_role;
grant execute on function api.fill_asset_alt(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. A file's own alt text is on no site.

alter table cms.assets add column details_shown_version int;

-- As in 20261220101000_release_record.sql, but that a change to default_alt alone raises the version and
-- marks nothing as waiting.
create or replace function private.assets_details_version()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz;
begin
  new.details_version := old.details_version;
  new.details_shown_version := old.details_shown_version;
  if (new.focal_x, new.focal_y, new.caption, new.credit)
     is distinct from (old.focal_x, old.focal_y, old.caption, old.credit) then
    v_now := pg_catalog.clock_timestamp();
    new.details_version := old.details_version + 1;
    new.details_shown_version := null;
    new.details_changed_at := v_now;
    new.details_pending_since := coalesce(old.details_pending_since, v_now);
    return new;
  end if;
  if new.default_alt is distinct from old.default_alt then
    new.details_version := old.details_version + 1;
    new.details_shown_version := coalesce(old.details_shown_version, old.details_version);
  end if;
  new.details_changed_at := old.details_changed_at;
  if new.details_pending_since is not null then
    new.details_pending_since := old.details_pending_since;
  end if;
  return new;
end;
$$;

-- As in 20261228100000_stage6_reads.sql, but that a release has read a file's change when it read the
-- version a site last had reason to read (shown_version), not one raised since by the file's own alt text.
create or replace function api.asset_publication(p_tenant_id uuid, p_asset_id uuid default null)
returns table (asset_id uuid, version int, tracked boolean, state text, changed_at timestamptz, read_at timestamptz,
               confirmed_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with sites as materialized (
    -- The tenant's active sites, each with the number of the first release delivered to it.
    select s.id,
           (select pg_catalog.min(fr.number)
            from cms.site_deliveries fd
            join cms.releases fr on fr.tenant_id = fd.tenant_id and fr.id = fd.release_id
            where fd.tenant_id = s.tenant_id and fd.site_id = s.id) as first_number
    from cms.sites s
    where s.tenant_id = p_tenant_id and s.active
  ),
  files as (
    select a.id, a.tenant_id, a.details_version, coalesce(a.details_shown_version, a.details_version) as shown_version, a.details_changed_at,
           coalesce(a.details_pending_since is not null or a.details_changed_at > pg_catalog.now() - interval '7 days', false) as recent
    from cms.assets a
    where a.tenant_id = p_tenant_id
      and case when p_asset_id is null
               then a.details_pending_since is not null or a.details_changed_at > pg_catalog.now() - interval '7 days'
               else a.id = p_asset_id end
  ),
  used as (
    select f.*,
           exists (select 1 from sites)
           and exists (select 1
                       from cms.revision_refs rr
                       join cms.revisions v on v.tenant_id = rr.tenant_id and v.id = rr.revision_id
                       join cms.entries e on e.tenant_id = v.tenant_id and e.id = v.entry_id and e.published_rev_id = v.id
                       where rr.tenant_id = f.tenant_id and rr.target_asset_id = f.id and e.archived_at is null) as tracked
    from files f
  ),
  judged as (
    select u.id, u.details_version, u.tracked, u.recent, u.details_changed_at, r.id as release_id, r.delivered_at,
           pr.unconfirmed, pr.pending, pr.confirmed, pr.checked_at,
           -- Not read, and a delivered release since the change tried this version and left it out (§7.1,
           -- inputs.left_out): its entry has its own alert, and no release lists it again by itself.
           r.id is null and u.recent and u.tracked and exists (
             select 1 from cms.releases lo
             where lo.tenant_id = u.tenant_id and lo.status = 'delivered' and lo.delivered_at >= u.details_changed_at
               and pg_catalog.jsonb_typeof(lo.inputs -> 'left_out' -> (u.id::text)) = 'number'
               and (lo.inputs -> 'left_out' ->> u.id::text)::int >= u.shown_version) as left_out
    from used u
    -- R: the first delivered release that read this version or a later one.
    left join lateral (
      select rel.id, rel.number, rel.delivered_at
      from cms.releases rel
      where u.recent and u.tracked
        and rel.tenant_id = u.tenant_id and rel.status = 'delivered' and rel.delivered_at >= u.details_changed_at
        and pg_catalog.jsonb_typeof(rel.inputs -> 'assets' -> (u.id::text)) = 'number'
        and (rel.inputs -> 'assets' ->> u.id::text)::int >= u.shown_version
      order by rel.number
      limit 1
    ) as r on true
    -- The proofs of what R changed that shows the file.
    left join lateral (
      select pg_catalog.bool_or(x.proof = 'unconfirmed') as unconfirmed,
             pg_catalog.bool_or(x.proof = 'pending') as pending,
             coalesce(pg_catalog.bool_or(x.proof = 'confirmed'), false) as confirmed,
             pg_catalog.max(x.checked_at) filter (where x.proof = 'confirmed') as checked_at
      from (
        select case
                 when p.site_id is null or p.release_number < r.number then 'pending'
                 -- The entry is published and shows the file, so a proof that it is gone says nothing
                 -- of this content: not proven.
                 when p.expect <> 'present' then 'pending'
                 when p.status = 'pending' then 'pending'
                 when p.status = 'unconfirmed' then 'unconfirmed'
                 when p.status = 'confirmed' then 'confirmed'
                 -- nothing_checked: no page is checked for it, which is never a proof (§7.4).
                 else 'unchecked'
               end as proof,
               p.checked_at
        from cms.release_changes c
        join cms.entries e on e.tenant_id = c.tenant_id and e.id = c.entry_id
        cross join sites s
        left join cms.site_entry_proofs p on p.site_id = s.id and p.entry_id = c.entry_id
        where c.tenant_id = u.tenant_id and c.release_id = r.id and c.change in ('added', 'changed')
          and e.published_rev_id is not null and e.archived_at is null
          and exists (select 1 from cms.revision_refs rr
                      where rr.tenant_id = e.tenant_id and rr.revision_id = e.published_rev_id and rr.target_asset_id = u.id)
          -- A site delivered to by R or earlier, or by none yet (it should hold the change too). One
          -- first delivered to after R is site_entry_checks' business, as for content_proof.
          and (s.first_number is null or s.first_number <= r.number)
      ) as x
    ) as pr on r.id is not null
  )
  select j.id, j.details_version, j.tracked,
         case
           when not (j.tracked and j.recent) then null
           when (j.release_id is not null and coalesce(j.unconfirmed, false)) or j.left_out then 'unconfirmed'
           when j.release_id is null or coalesce(j.pending, false) then
             case when j.details_changed_at <= pg_catalog.now() - interval '5 minutes' then 'problem' else 'pending' end
           -- Read, nothing pending or refused, but no page confirmed it: nothing is claimed.
           when not coalesce(j.confirmed, false) then 'unchecked'
         end,
         case when j.recent then j.details_changed_at end,
         case when j.recent then j.delivered_at end,
         case when j.tracked and j.recent and j.release_id is not null
                   and not coalesce(j.unconfirmed, false) and not coalesce(j.pending, false) and coalesce(j.confirmed, false)
              then j.checked_at end
  from judged j
$$;
