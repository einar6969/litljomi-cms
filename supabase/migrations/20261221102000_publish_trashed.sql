-- A publish never commits while its entry is in the trash (decision 107's hardening; spec §4.3 "The
-- trash", §6.2, §7.1, §7.4). Generic, every tenant.
--
-- A request to publish can reach its commit while the entry is in the trash: an editor's panel that was
-- open when another editor (or another tab) trashed the entry asks for it after the trash, or the request
-- was inserted by a transaction the trash's own look for requests could not see yet. The release leaves a
-- trashed entry out whatever its pointer says (§7.1), so such a commit would publish nothing a site can
-- show, and would make the publish the entry's latest committed request: what the delivery checks would
-- then look for is the publish, which can't be found, and not the trash's withdrawal.
--
-- api.worker_commit_publish therefore reads the entry's trash time under the entry's lock, after the
-- newer-request check, and ends a request for an entry in the trash `superseded`, with { code: 'trashed' },
-- before it locks the draft. The trash and the restore lock the same row (FOR NO KEY UPDATE), so either
-- the commit sees the trash, or the trash waits for the commit and then withdraws what it published
-- (api.trash_entry requests the withdrawal of a published entry). The entry's latest committed request is
-- then the trash's withdrawal, or nothing new, and the withdrawal is checked and proven as any other. A
-- restored entry is never published by the restore: api.restore_entry still asks a withdrawal while a
-- publish of it is pending. api.worker_commit_redeliver already refuses an entry in the trash.
--
-- What the editor sees of such a request: a superseded publish, as for one whose draft moved on. The
-- deployed worker links no release to it, as for any superseded request.
--
-- Deploy order and compatibility. This migration first; no code changes with it.
--
-- Additive and forward-only: one function replaced with the same signature and result (CREATE OR REPLACE
-- keeps its grants), from its latest definition (20261212090000_publish_entry_lock.sql) with only this
-- check added. SECURITY INVOKER, search_path = ''.

set local lock_timeout = '5s';

create or replace function api.worker_commit_publish(p_request_id uuid, p_validated_draft_version int,
                                                     p_validated_schema_version int, p_title text,
                                                     p_sort_at timestamptz)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_request cms.publish_requests;
  v_newer uuid;
  v_archived_at timestamptz;
  v_draft_version int;
  v_draft_schema_version int;
  v_draft_data jsonb;
  v_tenant_status text;
  v_paths text[];
  v_refs uuid[];
  v_kinds text[];
  v_entry_ids uuid[];
  v_asset_ids uuid[];
  v_bad jsonb;
  v_revision_id uuid;
begin
  select * into v_request from cms.publish_requests r where r.id = p_request_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_request.action <> 'publish' or v_request.status <> 'validating' then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  -- FOR NO KEY UPDATE, not FOR UPDATE: api.save_draft's foreign-key check on draft_refs takes
  -- FOR KEY SHARE on this row after locking the draft, and FOR UPDATE would deadlock with it
  -- (20261212090000_publish_entry_lock.sql).
  select e.archived_at into v_archived_at from cms.entries e
  where e.tenant_id = v_request.tenant_id and e.id = v_request.entry_id
  for no key update;

  -- A newer request for the entry (any action, any status) decides it: this older publish never
  -- commits over it (a withdrawal committed meanwhile wins). Read after the entry lock, so a
  -- commit of the newer request that held the lock is visible. Newer is a later requested_at:
  -- requested_at is the inserting transaction's now() and no API role can set it, so two
  -- requests share one only when one transaction inserted both (a multi-row insert; each
  -- api.request_* call inserts one). Such a tie is not "newer"; if the publish then commits over
  -- an unpublish, the live check fails it (deliver.ts, liveTargets: still_published).
  select n.id into v_newer
  from cms.publish_requests n
  where n.tenant_id = v_request.tenant_id and n.entry_id = v_request.entry_id
    and n.requested_at > v_request.requested_at
  order by n.requested_at desc, n.id desc
  limit 1;
  if v_newer is not null then
    update cms.publish_requests r
    set status = 'superseded',
        error = pg_catalog.jsonb_build_object('code', 'superseded', 'newer_request_id', v_newer)
    where r.id = p_request_id;
    return 'superseded';
  end if;

  -- An entry in the trash is never published (§4.3, §7.1): the request ends here, and the trash's
  -- own withdrawal, if it asked one, decides the entry (20261221102000_publish_trashed.sql). Read
  -- under the entry's lock, which the trash and the restore also take, so the trash either waits for
  -- this commit and then withdraws what it published, or is seen here.
  if v_archived_at is not null then
    update cms.publish_requests r
    set status = 'superseded', error = pg_catalog.jsonb_build_object('code', 'trashed')
    where r.id = p_request_id;
    return 'superseded';
  end if;

  select d.version, d.schema_version, d.data into v_draft_version, v_draft_schema_version, v_draft_data
  from cms.drafts d
  where d.tenant_id = v_request.tenant_id and d.entry_id = v_request.entry_id
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  -- Step 2.
  if v_draft_version is distinct from v_request.draft_version
     or p_validated_draft_version is distinct from v_request.draft_version then
    update cms.publish_requests r
    set status = 'superseded',
        error = pg_catalog.jsonb_build_object('code', 'superseded', 'requested_version', v_request.draft_version,
                                              'validated_version', p_validated_draft_version,
                                              'draft_version', v_draft_version)
    where r.id = p_request_id;
    return 'superseded';
  end if;

  -- Step 3.
  if p_validated_schema_version is distinct from v_draft_schema_version then
    update cms.publish_requests r
    set status = 'failed_validation',
        error = pg_catalog.jsonb_build_object('code', 'schema_version',
                                              'validated_schema_version', p_validated_schema_version,
                                              'draft_schema_version', v_draft_schema_version)
    where r.id = p_request_id;
    return 'failed_validation';
  end if;

  -- Step 4. The same re-check as in worker_commit_unpublish: keep identical.
  -- The tenant row is locked FOR SHARE (decision 33); the membership is read
  -- unlocked (the accepted race, 20261102001100_worker_phase3.sql).
  select t.status into v_tenant_status from cms.tenants t where t.id = v_request.tenant_id for share;
  if v_tenant_status is distinct from 'active' then
    update cms.publish_requests r
    set status = 'rejected', error = pg_catalog.jsonb_build_object('code', 'tenant_inactive')
    where r.id = p_request_id;
    return 'rejected';
  end if;
  if not exists (
    select 1 from cms.memberships m
    where m.tenant_id = v_request.tenant_id and m.user_id = v_request.requested_by
  ) then
    update cms.publish_requests r
    set status = 'rejected', error = pg_catalog.jsonb_build_object('code', 'forbidden')
    where r.id = p_request_id;
    return 'rejected';
  end if;

  -- Step 5: extract once, lock the targets, then check them in a new statement.
  -- (unnest with several arrays is special FROM syntax and cannot be
  -- schema-qualified; with search_path = '' it still resolves to pg_catalog.)
  select pg_catalog.array_agg(x.path order by x.path), pg_catalog.array_agg(x.ref order by x.path),
         pg_catalog.array_agg(x.kind order by x.path)
    into v_paths, v_refs, v_kinds
  from private.extract_refs(v_draft_data) as x;
  select pg_catalog.array_agg(x.ref) filter (where x.kind = 'entry'),
         pg_catalog.array_agg(x.ref) filter (where x.kind = 'asset')
    into v_entry_ids, v_asset_ids
  from unnest(v_refs, v_kinds) as x (ref, kind);
  perform 1 from cms.entries t
  where t.tenant_id = v_request.tenant_id and t.id = any (v_entry_ids)
  order by t.id
  for share;
  perform 1 from cms.assets a
  where a.tenant_id = v_request.tenant_id and a.id = any (v_asset_ids)
  order by a.id
  for share;
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('path', x.path, 'kind', x.kind, 'id', x.ref,
           'reason', case
                       when x.kind = 'entry' and te.id is null then 'not_found'
                       when x.kind = 'entry' and te.archived_at is not null then 'archived'
                       when x.kind = 'entry' then 'unpublished'
                       when ta.id is null then 'not_found'
                       else 'archived'
                     end)
         order by x.path)
    into v_bad
  from unnest(v_paths, v_refs, v_kinds) as x (path, ref, kind)
  left join cms.entries te on x.kind = 'entry' and te.tenant_id = v_request.tenant_id and te.id = x.ref
  left join cms.assets ta on x.kind = 'asset' and ta.tenant_id = v_request.tenant_id and ta.id = x.ref
  where case
          when x.kind = 'entry' then
            te.id is null
            or (te.id <> v_request.entry_id and (te.published_rev_id is null or te.archived_at is not null))
          else ta.id is null or ta.archived_at is not null
        end;
  if v_bad is not null then
    update cms.publish_requests r
    set status = 'failed_validation',
        error = pg_catalog.jsonb_build_object('code', 'invalid_reference', 'refs', v_bad)
    where r.id = p_request_id;
    return 'failed_validation';
  end if;

  -- Step 6: copy from the locked draft row.
  insert into cms.revisions (tenant_id, entry_id, draft_version, schema_version, data, title, sort_at, requested_by)
  select d.tenant_id, d.entry_id, d.version, d.schema_version, d.data, p_title, p_sort_at, v_request.requested_by
  from cms.drafts d
  where d.tenant_id = v_request.tenant_id and d.entry_id = v_request.entry_id
  returning id into v_revision_id;

  -- Step 7.
  update cms.entries e
  set published_rev_id = v_revision_id,
      published_draft_version = v_draft_version,
      first_published_at = coalesce(e.first_published_at, pg_catalog.now()),
      last_published_at = pg_catalog.now()
  where e.tenant_id = v_request.tenant_id and e.id = v_request.entry_id;

  -- Step 8.
  update cms.publish_requests r
  set status = 'committed', revision_id = v_revision_id, error = null
  where r.id = p_request_id;
  return 'committed';
end;
$$;

