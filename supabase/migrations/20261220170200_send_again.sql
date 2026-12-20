-- „Send again“ (decision 107, point 4; docs/plans/publishing-architecture.md, sections 2.2 to 2.4, 3.6
-- and 3.10, stage 5; spec §4.5, §4.6, §6, §7.4). Generic, every tenant.
--
-- An editor asks for what is published of an entry to be delivered again and proven. Nothing is
-- published: no revision is written, the entry's pointer and its publication times do not change, and
-- an entry with unpublished changes goes out as it is on the site.
--
-- **Dark.** Refused for everyone until the switch `send_again` (cms.feature_switches) has a row for the
-- entry's tenant or for all. No row is inserted here. It is asked by the function, by a trigger on every
-- insert of the action, whoever makes it (authenticated may insert a request without the function), and
-- again at the commit, so that one that waited while the switch was taken back ends `rejected`.
--
--   1. api.request_redeliver(p_entry_id, p_expected_draft_version) for authenticated: the request. It
--      names the *published* draft version, which the caller read; the draft is never looked at.
--   2. api.worker_commit_redeliver(p_request_id) for service_role: the commit, with the locks, their
--      order and the re-checks of api.worker_commit_publish, but for the draft's. It writes the request's own row only.
--   3. api.worker_prove_again(p_release_id) for service_role: the proofs (20261220110000_site_proofs) of
--      what a delivered release sent again, when their checks had run out.
--   4. api.publication_status and api.worker_entry_check_candidates know the third value. The view is
--      replaced from 20261211120000_status_first_delivery.sql. The function is replaced from the
--      deployed definition, 20261204120000_entry_checks_claim_once.sql, which no migration since has
--      replaced (20261220150000_retention_expiry leaves it alone, and so does this one leave what that
--      migration relies on: it gives the previous bundle's path also once that is deleted, and the worker
--      asks api.worker_previous_entries). It is replaced and not given a second version beside it because its two callers, api.worker_claim_entry_checks and
--      api.worker_record_entry_check, call it by name: a second version would need a copy of both. With
--      no send again in the database both return what they returned (122_status_first_delivery compares
--      them with the deployed definitions over a generated history).
--
-- **A withdrawal always wins.** A send again requested before an unpublish finds that newer request at
-- its commit and ends `superseded`. One requested after an unpublish still on its way is refused, and at
-- its commit any unpublish of the entry not yet decided ends it, whatever the two requests' times: were
-- it to commit first, it would be the entry's latest committed request, and the withdrawal's checks
-- (§7.4) go by that.
--
-- **It never cancels a publish.** §6.2's commit ends a publish that has a newer request, whatever that
-- one asks, and stays as it is. So a send again is refused while any request of the entry is undecided.
-- It loses nothing, since a publish on its way delivers the entry anyway. A publish that is being
-- requested at the same moment can't be seen. It must not find itself older than the send again, though
-- its transaction (and so its requested_at) began first. So a send again is never dated later than such
-- a publish, and the same for a withdrawal: section 1.
--
-- **Every other reader of `action`** was checked and needs no change: the claims, api.worker_read_request
-- and api.worker_reject_request pass it through or never read it; both snapshots and
-- api.worker_deliveries_to_retry hand it to the worker's code; the audit trigger records it; the trash,
-- the purge, the selections of tenants and the withdrawal's alerts ask about 'publish' in flight or
-- 'unpublish' committed, which a send again never is. api.worker_entry_was_delivered and
-- api.revision_list's `delivered` ask for the publish that committed the revision: a release that links
-- a send again was preceded by, or also links, that publish.
--
-- **Deploy order and compatibility.** This migration first, then the code. The code deployed when it
-- lands never creates a request of this kind, and reads the view by its columns' names.
--
-- Additive and forward-only: three new functions in api; one in private with its trigger, which fires for
-- a send again alone; one view with a column appended; one function
-- replaced with the same signature. Every function is SECURITY INVOKER with search_path = '' and
-- schema-qualified names. No table grant changes: authenticated may already insert (tenant_id, entry_id,
-- action, draft_version) and lock an entry it may update, and service_role already updates the worker's
-- columns of a request and the proofs. Errors follow decision 3: P0001 with one of its names, and
-- two new ones, feature_off and in_flight.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The request.
--   not_found         no such entry, for this caller
--   feature_off       the switch is off for the entry's tenant
--   tenant_inactive   as api.request_publish
--   not_published     nothing of the entry is on the site, or it is in the trash
--   version_conflict  another version is published than the one the caller saw (null included)
--   in_flight         a request of the entry is not decided yet
-- The entry is locked FOR NO KEY UPDATE, as the commits lock it: two send agains of one entry are taken
-- one after the other, and what is published can't change between the checks and the insert. It holds
-- back no insert of a request and no save of a draft, whose foreign keys take FOR KEY SHARE on the entry
-- (20261212090000_publish_entry_lock.sql). That is also so while it waits for a commit: it then keeps its
-- place in the row's queue, and only who needs a conflicting lock on the entry waits behind it, never a
-- save or a request. The trash's FOR UPDATE would hold those back, could so end in a cycle of waits, and
-- is not needed: what orders a send again and a publish is the date below.
--
-- **Its requested_at.** Two requests of an entry are ordered by requested_at, and §6.2's commit ends a
-- publish that has a newer one. requested_at is the inserting transaction's start. So a publish P that
-- began before this transaction and is not visible to it would be the older of the two, and end for a
-- request that publishes nothing. The trigger below therefore dates a send again at the later of:
--   a. one microsecond after the entry's newest request. So nothing it can see is newer than it, and any
--      P that is newer than that newest request is not older than the send again either (at a tie
--      neither is newer: worker_commit_publish). An older one, that request ends already, as ever. Only
--      one begun in the very microsecond of that request is a microsecond older than the send again;
--   b. five seconds before now (the clock, not the transaction's start). By (a) alone the request of an
--      entry last published a month ago would be dated then, and a claim fails one older than an hour.
-- That (b) keeps the promise is not a guess. The trigger reads the clock, and then, in one statement, the
-- entry's newest request and whether any is undecided. A P that statement does not see had not committed
-- when the clock was read. It is one statement in a transaction of its own; an editor's statement runs
-- for at most 3 s (authenticated's statement_timeout, 20261105140000_editor_limits); so P began less
-- than 3 s, and the moments PostgREST takes to send the statement and the COMMIT, which the limit does
-- not cover, before that reading. Those moments have the other two seconds: were they longer, P would be
-- the older again, and end, and the editor would publish once more. The test 133_send_again holds the
-- five seconds above that limit, as 124_move_release does for its margin. A P it does see is undecided, and refuses the send again, or decided, and (a) covers it.
-- The same holds for an unpublish that began first and was inserted last: it is the newer of the two,
-- and so ends a send again not yet committed, and is the entry's latest committed request after one that
-- is (§7.4). Both are tested with two sessions (concurrency.test.ts).
--
-- What the up to five seconds do to the readers of requested_at: the sweep may claim it before requests
-- made in those seconds; its hour runs out that much sooner; the console shows that time. A tenant whose
-- build failed is built before its next attempt only for a request dated after that build began, so one
-- asked within five seconds of the build's beginning waits for that attempt, and the editor's
-- retries_exhausted compares the same two times. Every "newest request" of an entry reads (a).
create function api.request_redeliver(p_entry_id uuid, p_expected_draft_version int)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_published_rev_id uuid;
  v_version int;
  v_archived_at timestamptz;
  v_id uuid;
begin
  select e.tenant_id into v_tenant_id from cms.entries e where e.id = p_entry_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not api.feature_enabled('send_again', v_tenant_id) then
    raise exception 'feature_off' using errcode = 'P0001';
  end if;
  if not exists (select 1 from cms.tenants t where t.id = v_tenant_id and t.status = 'active') then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  select e.published_rev_id, e.published_draft_version, e.archived_at into v_published_rev_id, v_version, v_archived_at
  from cms.entries e where e.id = p_entry_id
  for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_published_rev_id is null or v_archived_at is not null then
    raise exception 'not_published' using errcode = 'P0001';
  end if;
  if p_expected_draft_version is distinct from v_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  -- The trigger below refuses it while a request of the entry is undecided, and dates it.
  insert into cms.publish_requests (tenant_id, entry_id, action, draft_version)
  values (v_tenant_id, p_entry_id, 'redeliver', p_expected_draft_version)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function api.request_redeliver(uuid, int) from public, anon, service_role;
grant execute on function api.request_redeliver(uuid, int) to authenticated;

-- Every insert of the action, by whichever role and with or without the function above: refused while
-- the switch is off (feature_off) and while a request of the entry is undecided (in_flight), and dated.
-- It runs as its caller, who reads the switches and the requests of their own tenants.
create function private.redeliver_requested()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_earliest timestamptz;
  v_newest timestamptz;
  v_undecided boolean;
begin
  if not exists (select 1 from cms.feature_switches s
                 where s.feature = 'send_again' and (s.tenant_id is null or s.tenant_id = new.tenant_id)) then
    raise exception 'feature_off' using errcode = 'P0001';
  end if;
  -- The clock first: what the next statement does not see had not committed then.
  v_earliest := pg_catalog.clock_timestamp() - interval '5 seconds';
  select pg_catalog.max(r.requested_at), pg_catalog.bool_or(r.status in ('pending', 'validating'))
    into v_newest, v_undecided
  from cms.publish_requests r
  where r.tenant_id = new.tenant_id and r.entry_id = new.entry_id;
  if v_undecided then
    raise exception 'in_flight' using errcode = 'P0001';
  end if;
  new.requested_at := greatest(v_earliest, v_newest + interval '1 microsecond');
  return new;
end;
$$;

create trigger publish_requests_redeliver
  before insert on cms.publish_requests
  for each row
  when (new.action = 'redeliver')
  execute function private.redeliver_requested();

-- ---------------------------------------------------------------------------
-- 2. The commit. It takes a part of api.worker_commit_publish's locks, in the same order and modes
-- (20261212090000_publish_entry_lock.sql): the request, the entry FOR NO KEY UPDATE, the tenant FOR
-- SHARE. Never the draft or what it refers to, which it does not read. Returns the request's final status:
--   superseded  a newer request for the entry, or an unpublish not decided yet, decides it; or what is
--               published is not the version the request names any more
--   rejected    the tenant is not active, the requester is no member of it any more, or the switch is off
--   committed   linked by the next release, as any committed request. revision_id names the published
--               revision. Nothing is written but the request.
--   not_found, forbidden (another action, or not validating): as the other two commits
create function api.worker_commit_redeliver(p_request_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_request cms.publish_requests;
  v_published_rev_id uuid;
  v_version int;
  v_archived_at timestamptz;
  v_other uuid;
  v_tenant_status text;
begin
  select * into v_request from cms.publish_requests r where r.id = p_request_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_request.action <> 'redeliver' or v_request.status <> 'validating' then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  select e.published_rev_id, e.published_draft_version, e.archived_at into v_published_rev_id, v_version, v_archived_at
  from cms.entries e
  where e.tenant_id = v_request.tenant_id and e.id = v_request.entry_id
  for no key update;

  -- As worker_commit_publish: a newer request for the entry (any action, any status) decides it. Read
  -- after the entry's lock, so a commit that held it is visible.
  select n.id into v_other
  from cms.publish_requests n
  where n.tenant_id = v_request.tenant_id and n.entry_id = v_request.entry_id
    and n.requested_at > v_request.requested_at
  order by n.requested_at desc, n.id desc
  limit 1;
  if v_other is not null then
    update cms.publish_requests r
    set status = 'superseded',
        error = pg_catalog.jsonb_build_object('code', 'superseded', 'newer_request_id', v_other)
    where r.id = p_request_id;
    return 'superseded';
  end if;
  -- Beyond it: an unpublish on its way wins whatever its time.
  select u.id into v_other
  from cms.publish_requests u
  where u.tenant_id = v_request.tenant_id and u.entry_id = v_request.entry_id
    and u.action = 'unpublish' and u.status in ('pending', 'validating')
  order by u.requested_at desc, u.id desc
  limit 1;
  if v_other is not null then
    update cms.publish_requests r
    set status = 'superseded',
        error = pg_catalog.jsonb_build_object('code', 'superseded', 'unpublish_request_id', v_other)
    where r.id = p_request_id;
    return 'superseded';
  end if;

  -- Still published, at the version the request names.
  if v_published_rev_id is null or v_archived_at is not null or v_version is distinct from v_request.draft_version then
    update cms.publish_requests r
    set status = 'superseded',
        error = pg_catalog.jsonb_build_object('code', 'superseded', 'requested_version', v_request.draft_version,
                                              'published_version', v_version)
    where r.id = p_request_id;
    return 'superseded';
  end if;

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
  if not api.worker_feature_enabled('send_again', v_request.tenant_id) then
    update cms.publish_requests r
    set status = 'rejected', error = pg_catalog.jsonb_build_object('code', 'feature_off')
    where r.id = p_request_id;
    return 'rejected';
  end if;

  update cms.publish_requests r
  set status = 'committed', revision_id = v_published_rev_id, error = null
  where r.id = p_request_id;
  return 'committed';
end;
$$;

revoke all on function api.worker_commit_redeliver(uuid) from public, anon, authenticated;
grant execute on function api.worker_commit_redeliver(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 3. The proofs of what a release sent again.
--
-- A proof is about the release that last changed the entry, and a send again changes nothing: the row
-- keeps its release and its hash, which is the one the site must show. Whether the site shows it now is
-- the delivery's own live check, and that is the state the editor reads. What is left is a row whose
-- checks had run out: nothing would look at it again, and after 2b it would hold the entry back for
-- good. So it starts over, due at once, and the sweep proves it. One still being tried is left to its
-- schedule and its count: otherwise a page that always fails would never end `unconfirmed` while somebody
-- sends it again.
-- Once for a release: only a row not touched since the release was delivered. So the worker may call it
-- again, as it does when a release's proofs are opened late (proofs.ts).
--   - A row already proven is left alone. The same hash seen again is no new evidence, and would only
--     call for another second look.
--   - So is one that this release opened or a newer one: the delivery, or that release, sees to it.
--   - An entry with no row gets none: no release since the release record changed it.
-- Because the row doesn't name the sending release, that delivery records nothing on it, and no proof of
-- a send again is ever counted as one a delivery made. Rows are locked by (site, entry), as opening
-- writes them. Returns how many rows start over.
--   22023  no release named    not_found  no such release    forbidden  the release is not delivered
create function api.worker_prove_again(p_release_id uuid)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_release cms.releases%rowtype;
  v_again int;
begin
  if p_release_id is null then
    raise exception 'p_release_id is required' using errcode = '22023';
  end if;
  select * into v_release from cms.releases r where r.id = p_release_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_release.status <> 'delivered' then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  -- The release's send agains once, then each entry's rows by their own index, whatever the planner expects.
  with sent as materialized (
    select distinct q.entry_id from cms.publish_requests q
    where q.tenant_id = v_release.tenant_id and q.release_id = v_release.id and q.action = 'redeliver'
  ), due as materialized (
    select x.site_id, x.entry_id
    from sent
    join cms.site_entry_proofs x on x.tenant_id = v_release.tenant_id and x.entry_id = sent.entry_id
    where x.entry_id = any (array(select s.entry_id from sent s)) and x.expect = 'present' and x.status = 'unconfirmed' and x.release_number < v_release.number
      and x.updated_at < v_release.delivered_at
    order by x.site_id, x.entry_id
    for no key update of x
  ), again as (
    update cms.site_entry_proofs x
    set status = 'pending', attempts = 0, first_failed_at = null, next_attempt_at = null, claimed_at = null,
        last_error = null, updated_at = pg_catalog.now()
    from due
    where x.site_id = due.site_id and x.entry_id = due.entry_id
    returning 1
  )
  select pg_catalog.count(*)::int into v_again from again;
  return v_again;
end;
$$;

revoke all on function api.worker_prove_again(uuid) from public, anon, authenticated;
grant execute on function api.worker_prove_again(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 4a. The candidates for the checks of an entry published before a site was connected: as in
-- 20261204120000_entry_checks_claim_once.sql, but that a committed send again counts as the publish it repeats
-- (it names the published revision), and a superseded one is passed over, so that neither ends the
-- checks of an entry that is still published.
create or replace function api.worker_entry_check_candidates(p_site_id uuid default null)
returns table (tenant_id uuid, tenant_slug text, site_id uuid, entry_id uuid, request_id uuid, revision_id uuid,
               release_id uuid, release_number int, bundle_path text, previous_bundle_path text)
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode = 'force_generic_plan'
as $$
#variable_conflict use_column
begin
  return query
  with latest as (
    -- Each active tenant's latest delivered release: what its sites serve.
    select distinct on (r.tenant_id) r.id, r.tenant_id, r.number, r.bundle_path
    from cms.releases r
    join cms.tenants t on t.id = r.tenant_id and t.status = 'active'
    where r.status = 'delivered'
    order by r.tenant_id, r.number desc
  )
  select l.tenant_id, t.slug, s.id, e.id, n.id, n.revision_id, l.id, l.number, l.bundle_path,
         (select p.bundle_path from cms.releases p
          where p.tenant_id = l.tenant_id and p.status = 'delivered' and p.number < l.number
          order by p.number desc limit 1)
  from latest l
  join cms.tenants t on t.id = l.tenant_id
  join cms.sites s on s.tenant_id = l.tenant_id and s.active and (p_site_id is null or s.id = p_site_id)
  -- The site accepted the latest release.
  join cms.site_deliveries ld on ld.tenant_id = l.tenant_id and ld.release_id = l.id and ld.site_id = s.id
                             and ld.notify_status = 'ok'
  cross join lateral (
    -- The site's first recorded delivery: when it was connected, as far as the releases tell.
    select pg_catalog.min(fr.number) as number
    from cms.site_deliveries fd
    join cms.releases fr on fr.tenant_id = fd.tenant_id and fr.id = fd.release_id
    where fd.tenant_id = s.tenant_id and fd.site_id = s.id
  ) as first_delivery
  join cms.entries e on e.tenant_id = l.tenant_id and e.published_rev_id is not null and e.archived_at is null
  cross join lateral (
    -- The entry's newest request, whatever its status (as api.publication_status's `newest`), but for a
    -- superseded send again, which changed nothing.
    select pr.id, pr.action, pr.status, pr.revision_id, pr.release_id
    from cms.publish_requests pr
    where pr.tenant_id = e.tenant_id and pr.entry_id = e.id
      and not (pr.action = 'redeliver' and pr.status = 'superseded')
    order by pr.requested_at desc, pr.id desc
    limit 1
  ) as n
  join cms.releases own on own.tenant_id = e.tenant_id and own.id = n.release_id and own.status = 'delivered'
  where n.action in ('publish', 'redeliver') and n.status = 'committed' and n.revision_id = e.published_rev_id
    and own.number < first_delivery.number
    -- Past its worker's run (420 s, decision 37.1): a delivery still to be recorded is not missing.
    and own.delivered_at <= pg_catalog.now() - interval '420 seconds'
    and not exists (select 1 from cms.site_deliveries x
                    where x.site_id = s.id and x.release_id = own.id);
end;
$$;

-- 4b. The status the editor sees: as in 20261211120000_status_first_delivery.sql, with the same two
-- rules, a superseded send again never shown (it changed nothing), and one column appended,
-- content_requested_at. A send again that is shown reads its own delivery, as a publish does.
create or replace view api.publication_status with (security_invoker = true) as
select r.id as request_id, r.tenant_id, r.entry_id, r.action, r.status, r.error, r.requested_at,
       rel.number as release_number, rel.status as release_status,
       coalesce(failed.in_request_release
                or (rel.status = 'delivered' and latest_delivered.number > rel.number and failed.in_latest_release),
                false) as omitted,
       case
         when r.status = 'failed_validation' and r.error ->> 'code' = 'asset_missing'
              and pg_catalog.jsonb_typeof(r.error -> 'assetIds') = 'array' then
           (select pg_catalog.array_agg(a.filename order by ids.ord)
            from pg_catalog.jsonb_array_elements_text(r.error -> 'assetIds') with ordinality as ids (id, ord)
            join cms.assets a on a.tenant_id = r.tenant_id and a.id::text = ids.id)
       end as missing_assets,
       d.site_count, d.sites_notified, d.sites_live_ok, d.sites_not_confirmed,
       (d.notify_exhausted
        or d.live_exhausted
        or (r.status = 'committed' and r.release_id is null
            and exists (select 1
                        from (select l.status, l.created_at, l.next_attempt_at from cms.releases l
                              where l.tenant_id = r.tenant_id order by l.number desc limit 1) as latest
                        where latest.status = 'failed' and latest.next_attempt_at is null
                          and latest.created_at >= r.requested_at))) as retries_exhausted,
       coalesce(d.live_pending_retry and rel.status = 'delivered', false) as live_retrying,
       newest.id as latest_request_id, newest.action as latest_action,
       -- A7: the request's own delivered release recorded that no page is checked for the entry, or a
       -- before-site check found that (its media answered, no page is checked).
       (coalesce(rel.status = 'delivered'
                 and pg_catalog.jsonb_typeof(rel.error -> 'nothingChecked') = 'array'
                 and rel.error -> 'nothingChecked' @> pg_catalog.jsonb_build_array(
                       pg_catalog.jsonb_build_object('entryId', r.entry_id::text)),
                 false)
        or d.check_nothing_checked) as nothing_checked,
       d.sites_check_pending, d.sites_check_unconfirmed,
       -- When the content this row speaks of was asked to be published: a send again publishes nothing,
       -- so it is the publish that committed the revision it names. Null until it has committed.
       case when r.action = 'redeliver' then
         (select pg_catalog.max(p.requested_at) from cms.publish_requests p
          where p.tenant_id = r.tenant_id and p.entry_id = r.entry_id and p.revision_id = r.revision_id and p.action = 'publish')
       else r.requested_at end as content_requested_at
from (
  select distinct on (pr.tenant_id, pr.entry_id) pr.*
  from cms.publish_requests pr
  where exists (
    select 1 from cms.memberships m
    where m.tenant_id = pr.tenant_id and m.user_id = (select auth.uid())
  )
    -- A repeat changed nothing: the state to show is the request before it.
    and not (pr.action = 'unpublish' and pr.status = 'superseded')
    -- Nor did a send again that another request, or the entry's own state, ended: the state to show is
    -- still that of the publish or the withdrawal beside it.
    and not (pr.action = 'redeliver' and pr.status = 'superseded')
    -- Nor did a publish a newer request cancelled, when the unpublish before it still applies.
    and not (pr.action = 'publish' and pr.status = 'superseded' and pr.error ? 'newer_request_id'
             and coalesce((select c.action = 'unpublish' from cms.publish_requests c
                           where c.tenant_id = pr.tenant_id and c.entry_id = pr.entry_id
                             and c.status = 'committed' and c.requested_at < pr.requested_at
                           order by c.requested_at desc, c.id desc
                           limit 1), false))
  order by pr.tenant_id, pr.entry_id, pr.requested_at desc, pr.id desc
) as r
cross join lateral (
  -- The entry's newest request, shown or not: a panel waits for it, and it says why a publish ended.
  select n.id, n.action, n.status
  from cms.publish_requests n
  where n.tenant_id = r.tenant_id and n.entry_id = r.entry_id
  order by n.requested_at desc, n.id desc
  limit 1
) as newest
left join cms.releases rel on rel.tenant_id = r.tenant_id and rel.id = r.release_id
left join lateral (
  -- The tenant's latest delivered release (for `omitted` only).
  select lr.id, lr.number, lr.error
  from cms.releases lr
  where lr.tenant_id = r.tenant_id and lr.status = 'delivered'
  order by lr.number desc
  limit 1
) as latest_delivered on true
cross join lateral (
  -- Whether a release's error records the entry under `omitted` or `fallback` (each an array of
  -- objects carrying entryId). Inline: the view runs as the caller, who has no access to private.
  select bool_or(rr.which = 'request' and k.list @> pg_catalog.jsonb_build_array(
                   pg_catalog.jsonb_build_object('entryId', r.entry_id::text))) as in_request_release,
         bool_or(rr.which = 'latest' and k.list @> pg_catalog.jsonb_build_array(
                   pg_catalog.jsonb_build_object('entryId', r.entry_id::text))) as in_latest_release
  from (values ('request', rel.error), ('latest', latest_delivered.error)) as rr (which, error)
  cross join lateral (
    select rr.error -> key as list
    from (values ('omitted'), ('fallback')) as keys (key)
    where pg_catalog.jsonb_typeof(rr.error -> key) = 'array'
  ) as k
) as failed
cross join lateral (
  -- Whether a newer delivered release superseded the request's delivered release, whether the
  -- request's release is still within its worker's run (SUPERSEDED_GRACE, 420 s since its
  -- delivery), and whether the hour after its delivery ended (W1).
  select coalesce(rel.status = 'delivered' and latest_delivered.number > rel.number, false) as superseded,
         coalesce(rel.delivered_at > pg_catalog.now() - interval '420 seconds', false) as in_run,
         not coalesce(rel.delivered_at > pg_catalog.now() - interval '1 hour', false) as hour_over
) as sup
left join (
  -- Each site's first delivered-to release number, once per tenant and not once per entry and
  -- site: `before_site` below compares the request's release with it.
  select per_site.tenant_id, pg_catalog.jsonb_object_agg(per_site.site_id::text, per_site.first_number) as by_site
  from (select fd.tenant_id, fd.site_id, pg_catalog.min(fr.number) as first_number
        from cms.site_deliveries fd
        join cms.releases fr on fr.tenant_id = fd.tenant_id and fr.id = fd.release_id
        group by fd.tenant_id, fd.site_id) as per_site
  group by per_site.tenant_id
) as first_delivery on first_delivery.tenant_id = r.tenant_id
cross join lateral (
  -- Every active site of the tenant, with the request's own release's delivery for it (none
  -- before the worker has recorded the site). Never the newer release's: it did not check this
  -- entry. When superseded, a site that did not confirm the entry live counts as not_confirmed
  -- with no retry pending and not exhausted (the editor sees "Ekki staðfest á vef"), unless its own
  -- check may still be running (in_run, pending or not recorded yet, notify not failed), or (W1)
  -- the entry is an unpublish the site's delivery still checks (`withdrawals`, kept within the
  -- hour) or confirmed (`withdrawn`, live), or the entry was published before the site was
  -- connected (`before_site`): then the entry's own check on that site decides.
  select pg_catalog.count(*)::int as site_count,
         pg_catalog.count(*) filter (where sd.notify_status = 'ok')::int as sites_notified,
         pg_catalog.count(*) filter (where sd.live_status = 'ok')::int as sites_live_ok,
         pg_catalog.count(*) filter (where sd.live_status = 'not_confirmed')::int as sites_not_confirmed,
         coalesce(pg_catalog.bool_or(sd.kept and sd.notify_status = 'failed' and own.next_attempt_at is null), false) as notify_exhausted,
         coalesce(pg_catalog.bool_or(sd.live_status = 'not_confirmed' and sd.first_failed_at is not null
                                     and sd.next_attempt_at is null), false) as live_exhausted,
         coalesce(pg_catalog.bool_or(sd.live_status = 'not_confirmed' and sd.next_attempt_at is not null), false) as live_pending_retry,
         pg_catalog.count(*) filter (where bs.before_site and coalesce(ec.status, 'pending') = 'pending')::int as sites_check_pending,
         pg_catalog.count(*) filter (where bs.before_site and ec.status = 'unconfirmed')::int as sites_check_unconfirmed,
         coalesce(pg_catalog.bool_or(bs.before_site and ec.status = 'nothing_checked'), false) as check_nothing_checked
  from cms.sites s
  left join cms.site_deliveries own
    on own.tenant_id = s.tenant_id and own.site_id = s.id and own.release_id = r.release_id
  cross join lateral (
    -- Published before the site was connected: the newest request, a committed publish or send again,
    -- whose delivered release the site never had, past its worker's run (a delivery not recorded yet is
    -- in progress, as before), and which came before the site's first delivery. A superseded send again
    -- after it is passed over, as api.worker_entry_check_candidates does.
    select coalesce(own.release_id is null and r.action in ('publish', 'redeliver') and r.status = 'committed'
                    and (r.id = newest.id
                         or (newest.action = 'redeliver' and newest.status = 'superseded'
                             and not exists (select 1 from cms.publish_requests x
                                             where x.tenant_id = r.tenant_id and x.entry_id = r.entry_id
                                               and (x.requested_at, x.id) > (r.requested_at, r.id)
                                               and not (x.action = 'redeliver' and x.status = 'superseded'))))
                    and rel.status = 'delivered' and not sup.in_run
                    and rel.number < (first_delivery.by_site ->> s.id::text)::bigint,
                    false) as before_site
  ) as bs
  left join cms.site_entry_checks ec
    on bs.before_site and ec.tenant_id = s.tenant_id and ec.site_id = s.id and ec.entry_id = r.entry_id
       and ec.request_id = r.id
  cross join lateral (
    -- The unpublish's own withdrawal state on this site (W1).
    select coalesce(r.action = 'unpublish' and pg_catalog.jsonb_typeof(own.last_error -> 'withdrawn') = 'array'
                    and own.last_error -> 'withdrawn' ? r.entry_id::text, false) as confirmed,
           coalesce(r.action = 'unpublish' and pg_catalog.jsonb_typeof(own.last_error -> 'withdrawals') = 'array'
                    and own.last_error -> 'withdrawals' @> pg_catalog.jsonb_build_array(
                          pg_catalog.jsonb_build_object('entryId', r.entry_id::text)), false) as checking
  ) as w
  cross join lateral (
    select (not sup.superseded
            or own.live_status is not distinct from 'ok'
            or (sup.in_run and coalesce(own.live_status, 'pending') = 'pending'
                and own.notify_status is distinct from 'failed')) as keep_own
  ) as pick
  cross join lateral (
    -- Still checked past the hour: a failure, its retries unseen; exhausted once they ran out.
    -- Before the site: the entry's check, never scheduled or exhausted as a delivery is.
    select (not bs.before_site and (w.confirmed or w.checking or pick.keep_own)) as kept,
           case
             when bs.before_site then case when ec.status in ('confirmed', 'nothing_checked') then 'ok' end
             when w.confirmed then 'ok'
             else own.notify_status
           end as notify_status,
           case
             when bs.before_site then case when ec.status in ('confirmed', 'nothing_checked') then 'ok' else 'not_confirmed' end
             when w.confirmed then 'ok'
             when w.checking and sup.hour_over then 'not_confirmed'
             when w.checking or pick.keep_own then own.live_status
             else 'not_confirmed'
           end as live_status,
           case
             when bs.before_site or w.confirmed then null
             when w.checking and sup.hour_over then case when own.next_attempt_at is null then own.first_failed_at end
             when w.checking or pick.keep_own then own.first_failed_at
           end as first_failed_at,
           case
             when bs.before_site or w.confirmed or (w.checking and sup.hour_over) then null
             when w.checking or pick.keep_own then own.next_attempt_at
           end as next_attempt_at
  ) as sd
  where s.tenant_id = r.tenant_id and s.active
) as d;
