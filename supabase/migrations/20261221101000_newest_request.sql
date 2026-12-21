-- Newest request wins, for a withdrawal as for a publish and a send again (Einar, 2026-12-21; decision
-- 107's hardening; spec §6.2, §7.4). Generic, every tenant.
--
-- The rule. Of two requests for an entry, the newer decides it, whichever the worker commits first. Newer
-- is later by requested_at, and at one requested_at by id: the order in which api.publication_status,
-- api.worker_deliveries_to_retry, api.worker_entry_check_candidates, private.purge_refusal, the
-- withdrawal's alerts and the release snapshots' list of requests take an entry's latest request. So, for
-- the requests the api.request_* calls make, the entry's latest committed request agrees with what the
-- entry is: published after a publish or a send again, withdrawn after an unpublish.
--
-- api.worker_commit_publish and api.worker_commit_redeliver already end when a newer request exists, of
-- any status: that one decides the entry when it commits. They stay as they are. api.worker_commit_unpublish
-- now ends `superseded`, with { code: 'superseded', newer_request_id } as the publish records it, when a
-- newer request has committed: that request decided the entry, and an older withdrawal committed after
-- it would take away what it published while the readers go on taking it for the latest. Only a committed
-- one: a newer request still pending or validating decides the entry when it commits after the
-- withdrawal, and one that ends without committing (refused, invalid) leaves the withdrawal to stand. A
-- withdrawal is therefore never lost to a publish that is refused later. The check runs after the
-- re-check of the tenant and the requester, which keep their answers.
--
-- Two requests share a requested_at only when one transaction inserted both, which no api.request_* call
-- does. The withdrawal orders those by id, as the readers do. The publish's and the send again's rule
-- count neither as newer than the other (20261212090000_publish_entry_lock.sql), and are left so.
--
-- What a superseded withdrawal shows. The editor's status already leaves out a superseded unpublish
-- (since 20261105130000_withdrawal_safety.sql), so it shows the publish that committed after it. The
-- worker reads `superseded` from the commit and links no release to the request, as for any superseded
-- request: the deployed worker treats a withdrawal ended this way as it treats a repeat with nothing to
-- withdraw (process-request.ts, pipeline.ts). Nothing reads the error's code to tell the two apart.
--
-- Deploy order and compatibility. This migration first; no code changes with it.
--
-- Additive and forward-only: one function replaced with the same signature and result (CREATE OR
-- REPLACE keeps its grants), from its latest definition (20261212090000_publish_entry_lock.sql) with only
-- this check added. SECURITY INVOKER, search_path = ''.

set local lock_timeout = '5s';

create or replace function api.worker_commit_unpublish(p_request_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_request cms.publish_requests;
  v_tenant_status text;
  v_published_rev_id uuid;
  v_newer uuid;
begin
  select * into v_request from cms.publish_requests r where r.id = p_request_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_request.action <> 'unpublish' or v_request.status <> 'validating' then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  select e.published_rev_id into v_published_rev_id from cms.entries e
  where e.tenant_id = v_request.tenant_id and e.id = v_request.entry_id
  for no key update;

  -- The same re-check as worker_commit_publish's step 4: keep identical.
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

  -- Newest request wins (20261221101000_newest_request.sql): a newer request for the entry, by
  -- (requested_at, id), that has committed decided it, and this older withdrawal never takes away
  -- what that request published. Read after the entry lock, so a commit that held it is visible. A
  -- newer request not decided yet doesn't stop it: the withdrawal commits, and the newer one decides
  -- the entry when it commits after it. So whichever commits first, the entry ends as the newer asks.
  select n.id into v_newer
  from cms.publish_requests n
  where n.tenant_id = v_request.tenant_id and n.entry_id = v_request.entry_id
    and n.status = 'committed'
    and (n.requested_at, n.id) > (v_request.requested_at, v_request.id)
  order by n.requested_at desc, n.id desc
  limit 1;
  if v_newer is not null then
    update cms.publish_requests r
    set status = 'superseded',
        error = pg_catalog.jsonb_build_object('code', 'superseded', 'newer_request_id', v_newer)
    where r.id = p_request_id;
    return 'superseded';
  end if;

  -- Nothing to withdraw and nothing on its way: the request ends here and no release links it.
  -- With a publish in flight it commits: an older publish cannot commit after it.
  if v_published_rev_id is null and not exists (
    select 1 from cms.publish_requests r
    where r.tenant_id = v_request.tenant_id and r.entry_id = v_request.entry_id
      and r.action = 'publish' and r.status in ('pending', 'validating')
  ) then
    update cms.publish_requests r
    set status = 'superseded', error = pg_catalog.jsonb_build_object('code', 'not_published')
    where r.id = p_request_id;
    return 'superseded';
  end if;

  update cms.entries e
  set published_rev_id = null, published_draft_version = null
  where e.tenant_id = v_request.tenant_id and e.id = v_request.entry_id
    and e.published_rev_id is not null;
  update cms.publish_requests r
  set status = 'committed', error = null
  where r.id = p_request_id;
  return 'committed';
end;
$$;

