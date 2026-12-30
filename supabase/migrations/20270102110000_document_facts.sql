-- What a link to a document can say of it (MD-12; decision 113, point 6): the three reads that the
-- worker projects content from also give each file's size and, for a PDF, its number of pages.
--
-- Nothing else changes: the same signatures, the same callers (service_role alone; `create or
-- replace` keeps the grants), and the same rows. The code that is deployed before this one passes
-- over the two keys, and the code that reads them does without them, so this goes first and either
-- can be rolled back alone (docs/operations.md, section 8).
--
-- `bytes` is the size of the original. The public copy is written anew (docs/architecture.md §5.6),
-- its size is recorded nowhere, and it is as a rule a little smaller.

create or replace function api.worker_release_snapshot_v2(p_release_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  with rel as (
    select r.id, r.tenant_id, r.number, r.status from cms.releases r where r.id = p_release_id
  ),
  live as (
    select e.id as entry_id, e.tenant_id, e.type, e.slug, e.first_published_at, e.last_published_at,
           v.id as revision_id, v.schema_version, v.data, v.title, v.sort_at,
           coalesce(e.order_key, - extract(epoch from e.created_at)
                                 + ('x' || pg_catalog.right(e.id::text, 12))::bit(48)::bigint * 1e-22) as order_position
    from rel
    join cms.entries e on e.tenant_id = rel.tenant_id
    join cms.revisions v on v.tenant_id = e.tenant_id and v.entry_id = e.id and v.id = e.published_rev_id
    where e.published_rev_id is not null and e.archived_at is null
  ),
  published as (
    select l.*, pg_catalog.row_number() over (partition by l.type order by l.order_position, l.entry_id) as order_rank
    from live l
  ),
  refs as (
    select rr.revision_id, rr.path, rr.target_entry_id, rr.target_asset_id
    from published p
    join cms.revision_refs rr on rr.tenant_id = p.tenant_id and rr.revision_id = p.revision_id
  )
  select pg_catalog.jsonb_build_object(
           'release', pg_catalog.jsonb_build_object('id', rel.id, 'tenant_id', rel.tenant_id, 'number', rel.number,
                                                    'status', rel.status),
           'tenant', (select pg_catalog.jsonb_build_object('id', t.id, 'slug', t.slug)
                      from cms.tenants t where t.id = rel.tenant_id),
           'entries', coalesce((
             select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                      'entry_id', p.entry_id, 'type', p.type, 'slug', p.slug, 'revision_id', p.revision_id,
                      'schema_version', p.schema_version, 'data', p.data, 'title', p.title, 'sort_at', p.sort_at,
                      'first_published_at', p.first_published_at, 'last_published_at', p.last_published_at,
                      'order_rank', p.order_rank,
                      'refs', coalesce((
                        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                 'path', x.path,
                                 'kind', case when x.target_entry_id is not null then 'entry' else 'asset' end,
                                 'id', coalesce(x.target_entry_id, x.target_asset_id))
                               order by x.path)
                        from refs x where x.revision_id = p.revision_id), '[]'::jsonb))
                    order by p.type, p.entry_id)
             from published p), '[]'::jsonb),
           'assets', coalesce((
             select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                      'id', a.id, 'original_path', a.original_path, 'filename', a.filename, 'mime', a.mime,
                      'width', a.width, 'height', a.height, 'focal_x', a.focal_x, 'focal_y', a.focal_y,
                      'default_alt', a.default_alt, 'public_path', a.public_path,
                      'archived', a.archived_at is not null,
                      'caption', a.caption, 'credit', a.credit,
                      'bytes', a.bytes, 'pages', a.pages,
                      'details_version', a.details_version)
                    order by a.id)
             from cms.assets a
             where a.tenant_id = rel.tenant_id
               and a.id in (select x.target_asset_id from refs x where x.target_asset_id is not null)), '[]'::jsonb),
           'requests', coalesce((
             select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                      'id', pr.id, 'entry_id', pr.entry_id, 'action', pr.action, 'revision_id', pr.revision_id,
                      'was_delivered', api.worker_entry_was_delivered(rel.id, pr.entry_id))
                    order by pr.requested_at, pr.id)
             from cms.publish_requests pr
             where pr.tenant_id = rel.tenant_id and pr.status = 'committed' and pr.release_id is null), '[]'::jsonb),
           'order_versions', coalesce((
             select pg_catalog.jsonb_object_agg(o.type, o.version)
             from cms.type_orders o
             where o.tenant_id = rel.tenant_id), '{}'::jsonb))
    into v_result
  from rel;
  if v_result is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  update cms.releases r
  set inputs = pg_catalog.jsonb_build_object(
        'assets', coalesce((select pg_catalog.jsonb_object_agg(a ->> 'id', a -> 'details_version')
                            from pg_catalog.jsonb_array_elements(v_result -> 'assets') as a), '{}'::jsonb),
        'order', v_result -> 'order_versions')
  where r.id = p_release_id and r.status = 'building';

  return v_result;
end;
$$;

create or replace function api.worker_read_request(p_request_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  select pg_catalog.jsonb_build_object(
           'request', pg_catalog.to_jsonb(r),
           'entry', pg_catalog.to_jsonb(e),
           'tenant', pg_catalog.jsonb_build_object('id', t.id, 'slug', t.slug, 'status', t.status),
           'draft', pg_catalog.jsonb_build_object('data', d.data, 'version', d.version,
                                                  'schema_version', d.schema_version),
           'refs', coalesce((
             select pg_catalog.jsonb_agg(
                      pg_catalog.jsonb_build_object(
                        'path', x.path, 'kind', x.kind, 'id', x.ref,
                        'published', case when x.kind = 'entry' then te.published_rev_id is not null
                                          else ta.public_path is not null end,
                        'archived', case when x.kind = 'entry' then te.archived_at is not null
                                         else ta.archived_at is not null end)
                      || case when x.kind = 'entry' then
                           pg_catalog.jsonb_build_object('type', te.type, 'slug', te.slug, 'title', tr.title)
                         else
                           pg_catalog.jsonb_build_object('filename', ta.filename, 'mime', ta.mime,
                                                         'width', ta.width, 'height', ta.height,
                                                         'focal_x', ta.focal_x, 'focal_y', ta.focal_y,
                                                         'default_alt', ta.default_alt,
                                                         'public_path', ta.public_path,
                                                         'caption', ta.caption, 'credit', ta.credit,
                                                         'bytes', ta.bytes, 'pages', ta.pages)
                         end
                    order by x.path)
             from private.extract_refs(d.data) as x
             left join cms.entries te on x.kind = 'entry' and te.tenant_id = r.tenant_id and te.id = x.ref
             left join cms.revisions tr on tr.tenant_id = te.tenant_id and tr.entry_id = te.id
                                       and tr.id = te.published_rev_id
             left join cms.assets ta on x.kind = 'asset' and ta.tenant_id = r.tenant_id and ta.id = x.ref
           ), '[]'::jsonb))
    into v_result
  from cms.publish_requests r
  join cms.tenants t on t.id = r.tenant_id
  join cms.entries e on e.tenant_id = r.tenant_id and e.id = r.entry_id
  join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id
  where r.id = p_request_id;
  if v_result is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return v_result;
end;
$$;

create or replace function api.worker_preview_draft(p_tenant_id uuid, p_entry_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
           'entry', pg_catalog.jsonb_build_object(
                      'id', e.id, 'type', e.type, 'slug', e.slug, 'archived', e.archived_at is not null,
                      'first_published_at', e.first_published_at, 'last_published_at', e.last_published_at),
           'draft', pg_catalog.jsonb_build_object('data', d.data, 'version', d.version,
                                                  'schema_version', d.schema_version),
           'assets', coalesce((
             select pg_catalog.jsonb_agg(
                      pg_catalog.jsonb_build_object(
                        'id', a.id, 'filename', a.filename, 'mime', a.mime, 'width', a.width,
                        'height', a.height, 'focal_x', a.focal_x, 'focal_y', a.focal_y,
                        'default_alt', a.default_alt, 'original_path', a.original_path,
                        'archived', a.archived_at is not null,
                        'caption', a.caption, 'credit', a.credit,
                        'bytes', a.bytes, 'pages', a.pages)
                    order by a.id)
             from cms.assets a
             where a.tenant_id = e.tenant_id
               and a.id in (select x.ref from private.extract_refs(d.data) as x where x.kind = 'asset')
           ), '[]'::jsonb))
  from cms.entries e
  join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id
  where e.tenant_id = p_tenant_id and e.id = p_entry_id
$$;
