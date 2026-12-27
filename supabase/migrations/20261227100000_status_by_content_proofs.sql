-- The editor's status by proof of content (decision 107, point 5; docs/plans/publishing-architecture.md,
-- sections 3.3 and 3.10, stage 2b; spec §7.4). Generic, every tenant.
--
-- A delivery proves the entries somebody asked to publish. A later release can change an entry nobody
-- asked to publish again (a caption, a referenced entry's title, shared state), and since stage 2a
-- (20261220110000_site_proofs) each active site's proof of that content is recorded in
-- cms.site_entry_proofs. This migration lets the status an editor sees read it.
--
-- **Dark.** api.publication_status gains one column, content_proof, which is null for every row until
-- the switch `status_by_content` (cms.feature_switches) has a row for the row's tenant or for all. No
-- row is inserted here. The view reads the table itself, as its caller: api.feature_enabled is for
-- authenticated only, and the view runs as whoever reads it. A member reads the rows for all and those
-- of their own tenants (20261220100000_feature_switches), which is every row that can turn it on.
--
-- content_proof is 'pending', 'unconfirmed' or null. It is null unless the row shows a committed
-- publish or send again whose own release was delivered, and the switch is on. Then, over the tenant's
-- delivered releases later than that one, the latest that added or changed the entry
-- (cms.release_changes) is the content to prove. None: null, nothing later changed it. On every active
-- site that was delivered to by that release or an earlier one, the entry's proof:
--   no row, or one about an earlier release: not proven ('pending': a proof not opened yet, an opening
--     that was lost, or a site that was away; see "Which sites" for how long);
--   one that expects the entry absent: says nothing of this content, and is passed over;
--   pending: 'pending'; unconfirmed: 'unconfirmed'; confirmed or nothing_checked: proven.
-- Any site's 'unconfirmed' wins over another's 'pending'.
--
-- **What a delivered release changed is always known.** The build records a release's changes
-- (api.worker_record_release_changes, build-release.ts) after the bundle is verified and before the
-- pointer is written; a failure there, the pointer deadline after it, a failed pointer write or a
-- refused finish leaves the release failed, never delivered. So the view needs no notion of an
-- "unknown" release, and doesn't read proofs_opened_at: an entry the latest release changed has no
-- row about it until its proofs are opened, and reads pending by the rule above; an entry it didn't
-- change is not held up. A release built by code from before stage 1 has no inputs and no change rows,
-- and so is passed over: the tick stands, as before 2b. Every such release there is is older than any
-- proof; only a rollback past stage 1's code could build another (docs/operations.md section 8, "Rolling
-- back", never goes past stage 3a's code once retention by expiry has been on).
--
-- **Which sites.** A site whose first delivery came after that release was connected later: its own
-- check is site_entry_checks' business, as before. A site delivered to earlier counts even before its
-- delivery of that release is recorded (the moment its notification takes, or a record that failed) or
-- if it was switched off then: its proof names an earlier release, or none, so it is pending. The
-- tenant's next opening brings the row up to date when the change is among the hundred releases it
-- looks back over (api.worker_open_proofs). A change further back is never opened for that site: the
-- entry stays pending there until a later release changes it again (a publish, or a change it shows).
-- Not proven is what it is; it never reads as proven.
-- A send again's own release changes no content: a proof from before it, still being tried, names an
-- earlier release and is not read; the send again's own delivery decides, as a publish's does.
--
-- The editor (apps/cms/src/editor/publish/status.ts) reads it only where every site confirmed the
-- request's own delivery: it can turn „Birt á vef“ into „Bíður eftir vefnum“ or „Ekki staðfest á
-- vef“, never the reverse.
--
-- **Deploy order and compatibility.** This migration first, then the code that reads the column. The
-- code deployed when it lands names the columns it reads and never this one.
--
-- Additive and forward-only: the view is replaced from 20261220170200_send_again.sql, which no
-- migration since has replaced, with every column as it was, in order, and one appended, so create or
-- replace keeps its grants (SELECT for authenticated only) and security_invoker. Nothing else changes.

-- Replacing the view locks it for a moment against every read. Past 5 s the migration fails, whole,
-- having changed nothing, and is simply run again.
set local lock_timeout = '5s';

-- 4b of 20261220170200_send_again.sql, and content_proof.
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
       else r.requested_at end as content_requested_at,
       -- Stage 2b (above): whether the content a later release gave the entry is proven on its sites.
       case
         when r.action in ('publish', 'redeliver') and r.status = 'committed' and rel.status = 'delivered'
              and exists (select 1 from cms.feature_switches f
                          where f.feature = 'status_by_content' and (f.tenant_id is null or f.tenant_id = r.tenant_id)) then
           (select case when pg_catalog.bool_or(x.proof = 'unconfirmed') then 'unconfirmed'
                        when pg_catalog.bool_or(x.proof = 'pending') then 'pending' end
            from (
              -- The latest delivered release since the request's own that added or changed the entry.
              select n.number
              from cms.release_changes c
              join cms.releases n on n.tenant_id = c.tenant_id and n.id = c.release_id
              where c.tenant_id = r.tenant_id and c.entry_id = r.entry_id and c.change in ('added', 'changed')
                and n.status = 'delivered' and n.number > rel.number
              order by n.number desc
              limit 1
            ) as changed
            cross join lateral (
              -- Each active site delivered to by it or an earlier release, and the entry's proof there.
              select case
                       when p.site_id is null or p.release_number < changed.number then 'pending'
                       when p.expect <> 'present' then null
                       when p.status = 'pending' then 'pending'
                       when p.status = 'unconfirmed' then 'unconfirmed'
                     end as proof
              from cms.sites s
              left join cms.site_entry_proofs p on p.site_id = s.id and p.entry_id = r.entry_id
              where s.tenant_id = r.tenant_id and s.active
                and (first_delivery.by_site ->> s.id::text)::bigint <= changed.number
            ) as x)
       end as content_proof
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
