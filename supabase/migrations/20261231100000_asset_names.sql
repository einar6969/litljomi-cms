-- Images and files, the first release: a file's name, what a PDF holds, and the library by entry
-- (Phase V, increment 7; decision 116; spec §4.3, §4.5, §4.6, §5.6). Generic: no client.
--
--   1. cms.assets gains three columns, all null for the files there are:
--        display_name  the name the editors see and may change. Null: the file's own (filename).
--                      `filename` never changes: it is part of the file's path, private and public
--                      (§5.6), so a rename reaches no path and no site.
--        pages         a PDF's page count. Null for an image, and for a PDF registered before this.
--        has_text      whether text was found in a PDF. False only when every page was read and none
--                      held any; null when it isn't known. It informs, and is no word on accessibility.
--   2. api.register_upload(...): registers an upload as api.register_asset does, by the same checks,
--      with its name, a PDF's two facts and the alt text the file itself carried. In one INSERT, so
--      that alt text is the file's first and overwrites nothing (decision 116.2). register_asset
--      stays as it is: deployed code and the operator's import call it.
--   3. api.rename_asset(p_asset_id, p_name): sets display_name; null or blank gives the file its own
--      name again. It is no detail of the file's that a site receives, so details_version stays (§7.1)
--      and nothing is released. The audit log has asset.renamed, by a trigger of its own.
--   4. What shows a file's name shows the one it has: api.asset_list (appended columns, and
--      search_text, which still finds the file's own name too), api.trash_list and
--      api.tenant_activity. The last two are as they were but for that one expression.
--   5. api.asset_use_list: a row per entry and file it uses, with what the library lists of a file,
--      for the library grouped by entry (MD-05). api.asset_usage joined to api.asset_list: it holds
--      nothing the two don't already show, and no `data` (decision 65).
--
-- Who reads and writes what: every function and view runs as its caller (SECURITY INVOKER,
-- security_invoker), under the membership policies of the tables. authenticated gains INSERT on the
-- three columns and UPDATE on display_name; pages and has_text are what the file is, as mime and
-- sha256 are, and can't be changed after. asset_list's new sha256 is of the caller's own files.
--
-- Deploy order: this migration first, then the code that calls it. Deployed code reads none of it, and
-- the views keep their columns, types and order. Additive and forward-only.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The columns.
alter table cms.assets
  add column display_name text,
  add column pages int,
  add column has_text boolean,
  add constraint assets_display_name_shape
    check (pg_catalog.char_length(display_name) between 1 and 200 and display_name = pg_catalog.btrim(display_name)
           and display_name !~ '[[:cntrl:]]'),
  add constraint assets_pages_of_pdf check (pages is null or (mime = 'application/pdf' and pages > 0)),
  add constraint assets_has_text_of_pdf check (has_text is null or mime = 'application/pdf');

grant insert (display_name, pages, has_text) on cms.assets to authenticated;
grant update (display_name) on cms.assets to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Registration. The checks and their order are api.register_asset's (20261103000700_asset_trust).
create function api.register_upload(p_asset_id uuid, p_tenant_id uuid, p_original_path text, p_filename text,
                                    p_mime text, p_bytes bigint, p_width int, p_height int, p_sha256 text,
                                    p_display_name text, p_default_alt text, p_pages int, p_has_text boolean)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_status text;
begin
  if not exists (
    select 1 from cms.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = p_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  if p_asset_id is null or p_filename is null or p_filename in ('', '.', '..')
     or pg_catalog.strpos(p_filename, '/') > 0
     or p_original_path is distinct from (p_tenant_id::text || '/' || p_asset_id::text || '/' || p_filename) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256,
                          display_name, default_alt, pages, has_text)
  values (p_asset_id, p_tenant_id, p_original_path, p_filename, p_mime, p_bytes, p_width, p_height, p_sha256,
          nullif(nullif(pg_catalog.btrim(p_display_name), ''), p_filename), nullif(pg_catalog.btrim(p_default_alt), ''),
          p_pages, p_has_text)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The name. Answers the name the file has afterwards. The tenant comes from the file (not_found when
-- the caller can't see it, or its membership ended meanwhile).
create function api.rename_asset(p_asset_id uuid, p_name text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_status text;
  v_name text;
begin
  select a.tenant_id into v_tenant_id from cms.assets a where a.id = p_asset_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  update cms.assets a
  set display_name = nullif(nullif(pg_catalog.btrim(p_name), ''), a.filename)
  where a.id = p_asset_id
  returning coalesce(a.display_name, a.filename) into v_name;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return v_name;
end;
$$;

revoke all on function
  api.register_upload(uuid, uuid, text, text, text, bigint, int, int, text, text, text, int, boolean),
  api.rename_asset(uuid, text)
  from public, anon, service_role;
grant execute on function
  api.register_upload(uuid, uuid, text, text, text, bigint, int, int, text, text, text, int, boolean),
  api.rename_asset(uuid, text)
  to authenticated;

-- The audit log's row for a rename. The actor is forced by the log's own trigger, as for the others.
create function private.audit_asset_rename()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
  values (new.tenant_id, null, 'asset.renamed', 'asset', new.id,
          pg_catalog.jsonb_build_object('filename', new.filename, 'display_name', new.display_name));
  return null;
end;
$$;
revoke all on function private.audit_asset_rename() from public, anon, authenticated, service_role;

create trigger assets_audit_rename
  after update on cms.assets
  for each row
  when (old.display_name is distinct from new.display_name)
  execute function private.audit_asset_rename();

-- ---------------------------------------------------------------------------
-- 4. Where a file's name shows. asset_list as in 20261112200000_media_library, with five columns
-- appended and display_name in search_text; name_order is name in Icelandic order, for `order=` only,
-- as entry_list's title_order.
create or replace view api.asset_list with (security_invoker = true) as
select a.id, a.tenant_id, a.filename, a.mime, a.width, a.height, a.focal_x, a.focal_y, a.default_alt,
       a.original_path, a.archived_at,
       a.bytes, a.created_at, a.caption, a.credit, a.thumb_path,
       case when a.mime like 'image/%' then 'image' else 'document' end as kind,
       (a.mime like 'image/%' and coalesce(a.default_alt !~ '\S', true)) as missing_alt,
       (exists (
          select 1
          from cms.draft_refs dr
          where dr.target_asset_id = a.id and dr.tenant_id = a.tenant_id
            and (select e.archived_at is null
                 from cms.entries e
                 where e.tenant_id = dr.tenant_id and e.id = dr.entry_id)
        )
        or exists (
          select 1
          from cms.revision_refs rr
          where rr.target_asset_id = a.id and rr.tenant_id = a.tenant_id
            and rr.revision_id = (
              select e.published_rev_id
              from cms.entries e
              where e.tenant_id = rr.tenant_id
                and e.id = (select r.entry_id
                            from cms.revisions r
                            where r.tenant_id = rr.tenant_id and r.id = rr.revision_id))
        )) as in_use,
       pg_catalog.concat_ws(E'\n', a.filename, a.default_alt, a.caption, a.credit, a.display_name) as search_text,
       coalesce(a.display_name, a.filename) as name,
       coalesce(a.display_name, a.filename) collate pg_catalog."is-x-icu" as name_order,
       a.sha256, a.pages, a.has_text
from cms.assets a;

-- As in 20261203100000_trash but for a file's title.
create or replace view api.trash_list with (security_invoker = true) as
select 'entry'::text as kind, e.id, e.tenant_id, e.type, d.title, e.archived_at as trashed_at, e.trashed_by,
       e.archived_at + private.trash_window() as purge_after
from cms.entries e
left join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id
where e.archived_at is not null
union all
select 'asset'::text, a.id, a.tenant_id, case when a.mime like 'image/%' then 'image' else 'document' end,
       coalesce(a.display_name, a.filename), a.archived_at, a.trashed_by, a.archived_at + private.trash_window()
from cms.assets a
where a.archived_at is not null;

-- As in 20261228120000_history_reads but for a file's name.
create or replace function api.tenant_activity(p_tenant_id uuid, p_types text[] default null, p_before_at timestamptz default null,
                                    p_before_key text default null, p_limit int default 50)
returns table (at timestamptz, key text, kind text, actor uuid, entry_id uuid, entry_type text, title text, slug text,
               first_published_at timestamptz, archived_at timestamptz, latest boolean, confirmed_at timestamptz,
               asset_id uuid, filename text, mime text, fields jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  with member as materialized (
    select least(greatest(coalesce(p_limit, 50), 1), 200) as n
    from cms.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
  ),
  -- Each source gives at most a page of its own, already past the cursor.
  published as (
    select v.committed_at as at, 'p:' || pr.id as key, 'published' as kind, pr.requested_by as actor, pr.entry_id,
           v.title, pr.revision_id, pr.requested_at, pr.id
    from cms.publish_requests pr
    join cms.revisions v on v.tenant_id = pr.tenant_id and v.entry_id = pr.entry_id and v.id = pr.revision_id
    join cms.entries e on e.tenant_id = pr.tenant_id and e.id = pr.entry_id
    where exists (select 1 from member) and pr.tenant_id = p_tenant_id and pr.status = 'committed' and pr.action = 'publish'
      and (p_types is null or e.type = any (p_types))
      and (p_before_at is null or (v.committed_at, ('p:' || pr.id) collate "C") < (p_before_at, coalesce(p_before_key, '') collate "C"))
    order by v.committed_at desc, ('p:' || pr.id) collate "C" desc
    limit (select n from member)
  ),
  withdrawn as (
    select pr.requested_at as at, 'u:' || pr.id as key, 'withdrawn' as kind, pr.requested_by as actor, pr.entry_id
    from cms.publish_requests pr
    join cms.entries e on e.tenant_id = pr.tenant_id and e.id = pr.entry_id
    where exists (select 1 from member) and pr.tenant_id = p_tenant_id and pr.status = 'committed' and pr.action = 'unpublish'
      and (p_types is null or e.type = any (p_types))
      and (p_before_at is null or (pr.requested_at, ('u:' || pr.id) collate "C") < (p_before_at, coalesce(p_before_key, '') collate "C"))
    order by pr.requested_at desc, ('u:' || pr.id) collate "C" desc
    limit (select n from member)
  ),
  saved as (
    -- Not what is published, as api.entry_detail says „draft“ or „changed“.
    select d.updated_at as at, 's:' || d.entry_id as key, 'saved' as kind, d.updated_by as actor, d.entry_id
    from cms.drafts d
    join cms.entries e on e.tenant_id = d.tenant_id and e.id = d.entry_id
    where exists (select 1 from member) and d.tenant_id = p_tenant_id and e.archived_at is null
      and (e.published_rev_id is null or (d.version > e.published_draft_version and not d.same_as_published))
      and (p_types is null or e.type = any (p_types))
      and (p_before_at is null or (d.updated_at, ('s:' || d.entry_id) collate "C") < (p_before_at, coalesce(p_before_key, '') collate "C"))
    order by d.updated_at desc, ('s:' || d.entry_id) collate "C" desc
    limit (select n from member)
  ),
  recorded as (
    select a.at, 'a:' || a.id as key,
           case a.kind when 'entry.moved' then 'moved' when 'entry.trashed' then 'trashed'
                       when 'entry.untrashed' then 'untrashed' else 'details' end as kind,
           a.actor_id as actor, a.entry_id, a.asset_id, a.ref -> 'fields' as fields
    from cms.activity a
    where exists (select 1 from member) and a.tenant_id = p_tenant_id
      and a.kind in ('entry.moved', 'entry.trashed', 'entry.untrashed', 'asset.details_changed')
      and (a.entry_type is null or p_types is null or a.entry_type = any (p_types))
      and (p_before_at is null or (a.at, ('a:' || a.id) collate "C") < (p_before_at, coalesce(p_before_key, '') collate "C"))
    order by a.at desc, ('a:' || a.id) collate "C" desc
    limit (select n from member)
  ),
  trashed_before as (
    select e.archived_at as at, 't:' || e.id as key, 'trashed' as kind, e.trashed_by as actor, e.id as entry_id
    from cms.entries e
    where exists (select 1 from member) and e.tenant_id = p_tenant_id and e.archived_at is not null
      and not exists (select 1 from cms.activity a
                      where a.tenant_id = e.tenant_id and a.entry_id = e.id and a.kind = 'entry.trashed')
      and (p_types is null or e.type = any (p_types))
      and (p_before_at is null or (e.archived_at, ('t:' || e.id) collate "C") < (p_before_at, coalesce(p_before_key, '') collate "C"))
    order by e.archived_at desc, ('t:' || e.id) collate "C" desc
    limit (select n from member)
  ),
  events as (
    select u.*
    from (
      select x.at, x.key, x.kind, x.actor, x.entry_id, x.title, x.revision_id, x.requested_at, x.id, null::uuid as asset_id, null::jsonb as fields from published x
      union all
      select x.at, x.key, x.kind, x.actor, x.entry_id, null, null, null, null, null, null from withdrawn x
      union all
      select x.at, x.key, x.kind, x.actor, x.entry_id, null, null, null, null, null, null from saved x
      union all
      select x.at, x.key, x.kind, x.actor, x.entry_id, null, null, null, null, x.asset_id, x.fields from recorded x
      union all
      select x.at, x.key, x.kind, x.actor, x.entry_id, null, null, null, null, null, null from trashed_before x
    ) as u
    order by u.at desc, u.key collate "C" desc
    limit (select n from member)
  )
  select event.at, event.key, event.kind, event.actor, event.entry_id, e.type, coalesce(event.title, d.title), e.slug,
         e.first_published_at, e.archived_at, later.latest, confirmed.at, event.asset_id, coalesce(f.display_name, f.filename), f.mime, event.fields
  from events event
  left join cms.entries e on e.tenant_id = p_tenant_id and e.id = event.entry_id
  left join cms.drafts d on d.tenant_id = p_tenant_id and d.entry_id = event.entry_id
  left join cms.assets f on f.tenant_id = p_tenant_id and f.id = event.asset_id
  left join lateral (
    select not exists (select 1 from cms.publish_requests n
                       where n.tenant_id = p_tenant_id and n.entry_id = event.entry_id and n.status = 'committed'
                         and n.action in ('publish', 'unpublish') and (n.requested_at, n.id) > (event.requested_at, event.id)) as latest
  ) as later on event.kind = 'published'
  left join lateral (
    -- The publication's own confirmation (rules 1 to 6 above), its own request's or a send again's of the
    -- same revision; null without the evidence.
    select pg_catalog.max(ok.at) as at
    from cms.publish_requests ev
    join cms.releases l on l.tenant_id = ev.tenant_id and l.id = ev.release_id and l.status = 'delivered'
                       and l.delivered_at >= timestamptz '2026-11-14 00:00:00+00'
    cross join lateral (
      select pg_catalog.max(sd.live_confirmed_at) as at
      from cms.site_deliveries sd
      where sd.tenant_id = ev.tenant_id and sd.release_id = l.id
      having pg_catalog.bool_and(sd.live_status = 'ok' and sd.live_confirmed_at is not null)
    ) as ok
    where ev.tenant_id = p_tenant_id and ev.entry_id = event.entry_id and ev.revision_id = event.revision_id
      and ev.status = 'committed' and ev.action in ('publish', 'redeliver')
      and not exists (select 1 from cms.publish_requests z
                      where z.tenant_id = ev.tenant_id and z.entry_id = ev.entry_id and z.release_id = ev.release_id
                        and z.status = 'committed' and (z.requested_at, z.id) > (ev.requested_at, ev.id))
      and not exists (select 1 from (values ('omitted'), ('fallback'), ('nothingChecked')) as k (key)
                      where pg_catalog.jsonb_typeof(l.error -> k.key) = 'array'
                        and l.error -> k.key @> pg_catalog.jsonb_build_array(
                              pg_catalog.jsonb_build_object('entryId', ev.entry_id::text)))
      and exists (select 1 from cms.sites s where s.tenant_id = ev.tenant_id and s.active)
      and not exists (select 1 from cms.sites s
                      where s.tenant_id = ev.tenant_id and s.active
                        and not exists (select 1 from cms.site_deliveries o where o.tenant_id = l.tenant_id and o.release_id = l.id and o.site_id = s.id))
      and not exists (select 1 from cms.publish_requests n
                      join cms.releases nl on nl.tenant_id = n.tenant_id and nl.id = n.release_id
                      where n.tenant_id = ev.tenant_id and n.entry_id = ev.entry_id and n.status = 'committed'
                        and n.action in ('publish', 'unpublish') and (n.requested_at, n.id) > (ev.requested_at, ev.id)
                        and nl.created_at <= ok.at)
      and not exists (select 1 from cms.releases later
                      where later.tenant_id = l.tenant_id and later.number > l.number and later.status = 'delivered'
                        and later.delivered_at <= ok.at)
  ) as confirmed on event.kind = 'published'
  order by event.at desc, event.key collate "C" desc;
$$;

-- ---------------------------------------------------------------------------
-- 5. The library by entry. search_text also has the entry's title, so a search finds a group by it.
create view api.asset_use_list with (security_invoker = true) as
select u.entry_id, u.type, u.title, u.in_draft, u.in_published,
       (select d.updated_at from cms.drafts d where d.tenant_id = u.tenant_id and d.entry_id = u.entry_id) as entry_updated_at,
       a.id, a.tenant_id, a.name, a.mime, a.kind, a.width, a.height, a.bytes, a.created_at, a.default_alt,
       a.missing_alt, a.thumb_path, a.archived_at,
       pg_catalog.concat_ws(E'\n', a.search_text, u.title) as search_text
from api.asset_usage u
join api.asset_list a on a.tenant_id = u.tenant_id and a.id = u.asset_id;

revoke all on api.asset_use_list from public, anon, service_role;
grant select on api.asset_use_list to authenticated;
