-- Automatic releases, built dark (decision 107, points 2 and 10; docs/plans/publishing-architecture.md,
-- sections 2.4 (3, 4, 6), 3.2, 3.5 and 3.10, stage 4a; spec §5.1, §7.1). Generic, every tenant.
--
-- A change to a file's details that the build reads, and a move, are to reach the site by
-- themselves: the sweep builds a release once they have settled. This migration adds the selection
-- that lists a tenant for that, and nothing switches it on.
--
--   api.worker_tenants_to_release_v2(p_now, p_quiet, p_max_wait, p_min_interval): the body and the
--   result of api.worker_tenants_to_release (20261212110000_move_release.sql), which stays as it is,
--   plus two things, each only for a tenant whose switch is on (cms.feature_switches, asked inside
--   the statement through api.worker_feature_enabled):
--
--   1. `shared_releases`: the tenant is also listed for pending shared state (`shared`).
--   2. `housekeeping_off`: the tenant is not listed for a housekeeping release. It is listed for
--      everything else, with the same row as before. Built here because it is this function's;
--      stage 3c activates it. It counts only where `retention_expiry` is on too: without expiry the
--      housekeeping release is what takes withdrawn content out of public storage (§7.2). **What
--      goes with that listing today:** the alert that a withdrawal is unconfirmed an hour after the
--      latest release (§7.4) is raised from this row, so stage 3c must first have that alert from
--      somewhere else (the plan, stage 3c).
--
-- With no switch row it lists exactly what api.worker_tenants_to_release lists, row for row,
-- whatever the three intervals are. 131_auto_releases compares the two over every listing reason.
-- Whoever changes one changes the other, until the old one has no caller left.
--
-- **Pending** is decided by versions, never by time. D is the tenant's latest *delivered* release;
-- a failed or building release's record counts for nothing. Pending is:
--   - a file used by a published entry (a reference of its current published revision, the entry not
--     in the trash) whose details_version is above the version D recorded for it, in inputs.assets
--     (D delivered it) or in inputs.left_out (D tried it, and an entry in fallback or left out could
--     not carry it: that entry has its own alert, and listing the tenant for the same version again
--     would build every minute and change nothing);
--   - a type whose order version is above the one D recorded in inputs.order.
-- A version D did not record counts as above, so a tenant whose D has no inputs (built before
-- 20261220101000, or after a restore) is listed once for what is marked, and the release that
-- follows records it. And the pending mark must be set: it is set with every change and cleared
-- only once a delivered release has read that version, so a file never changed since versions began
-- lists nobody.
--
-- A file no published entry uses never lists a tenant, however long it waits: the publish that
-- brings it in is a release of its own, and reads it.
--
-- **When** (batching only): the last pending change is at least p_quiet old, or the oldest pending
-- mark is at least p_max_wait old; and the tenant's latest release, whatever became of it, began at
-- least p_min_interval ago. The interval holds back nothing but this reason: a committed request or
-- a move is listed as before. While a release builds, the interval also keeps the tenant off the
-- list in its first p_min_interval; after that it may be listed, and the build is busy.
--
-- **After a failed build** the existing schedule holds: the tenant waits for next_attempt_at, and
-- for good once the retries are exhausted. A change made after the failed build began may build at
-- once (when due, as above), as a move or a publish made after it does.
--
-- **An old mark shortens the wait.** The mark keeps the time of the first change not yet settled, so
-- a change on top of one that a release left out, or that waits on a failed build, has usually waited
-- p_max_wait already: it is due at once, held only by the interval. At most one build a minute, and
-- only while such changes go on.
--
-- **Moves** are found by two rules: the audit log's with its margin, unchanged for every tenant
-- until stage 4b has held, and the order version's here. A tenant is one row whichever rules hold,
-- and a build carries the move for both.
--
-- **Nothing is missed and nothing repeats.** The statement reads one committed state. A change is
-- either in D's snapshot, with its version, or above what D recorded, however late it committed. A
-- change saved back to its old value has a new version: one release reads it, changes nothing, and
-- records it.
--
-- Additive and forward-only: one new function, no lock on any table, nothing written by it, nothing
-- existing touched. SECURITY INVOKER with search_path = '' and schema-qualified names, for
-- service_role alone. No new grant: service_role reads cms.assets, cms.revision_refs, cms.entries
-- and cms.releases since the first migrations, and cms.type_orders and cms.feature_switches since
-- stage 1.

create function api.worker_tenants_to_release_v2(p_now timestamptz, p_quiet interval, p_max_wait interval, p_min_interval interval)
returns table (tenant_id uuid, unconfirmed_release_id uuid, unconfirmed_release_number int, unconfirmed_site_ids uuid[])
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  if p_quiet is null or p_max_wait is null or p_min_interval is null
     or least(p_quiet, p_max_wait, p_min_interval) < interval '0' then
    raise exception 'p_quiet, p_max_wait and p_min_interval are required and not negative' using errcode = '22023';
  end if;
  return query
  select c.id,
         case when c.hold_over and c.to_alert is not null then c.w_id end,
         case when c.hold_over and c.to_alert is not null then c.w_number end,
         case when c.hold_over then c.to_alert end
  from (
    select t.id,
           exists (select 1 from cms.publish_requests pr
                   where pr.tenant_id = t.id and pr.status = 'committed' and pr.release_id is null) as committed,
           -- Moves of published entries since the latest building or delivered release began (less
           -- the margin), the last of them at least 30 s ago.
           (m.last_move is not null and m.last_move <= p_now - interval '30 seconds') as moved,
           -- Pending shared state that has settled or waited long enough, and no release just begun.
           (sh.last_change is not null
            and (sh.last_change <= p_now - p_quiet or sh.first_pending <= p_now - p_max_wait)
            and not exists (select 1
                            from (select l.created_at from cms.releases l
                                  where l.tenant_id = t.id order by l.number desc limit 1) as latest
                            where latest.created_at > p_now - p_min_interval)) as shared,
           sh.last_change as shared_last_change,
           f.housekeeping_off,
           w.id as w_id,
           w.number as w_number,
           u.to_alert,
           -- The hold: D withdrew something and a site is unsettled, less than an hour after D.
           (w.id is not null and u.site_ids is not null and w.delivered_at > p_now - interval '1 hour') as held,
           -- The hold ended by the hour with sites still unsettled.
           (w.id is not null and u.site_ids is not null
            and not (w.delivered_at > p_now - interval '1 hour')) as hold_over
    from cms.tenants t
    cross join lateral (
      select api.worker_feature_enabled('shared_releases', t.id) as shared_releases,
             api.worker_feature_enabled('housekeeping_off', t.id)
               and api.worker_feature_enabled('retention_expiry', t.id) as housekeeping_off
    ) as f
    left join lateral (
      select pg_catalog.max(a.at) as last_move
      from cms.audit_log a
      join cms.entries e on e.id = a.target_id and e.tenant_id = t.id
      where a.tenant_id = t.id and a.action in ('entry.moved', 'system.entry.moved')
        and e.published_rev_id is not null
        and a.at > coalesce((select r.created_at from cms.releases r
                             where r.tenant_id = t.id and r.status in ('building', 'delivered')
                             order by r.number desc limit 1), '-infinity'::timestamptz)
                   - interval '15 seconds'
    ) as m on true
    left join lateral (
      -- What D recorded (no row, or null, when there is no delivered release or it recorded nothing).
      select r.inputs from cms.releases r
      where f.shared_releases and r.tenant_id = t.id and r.status = 'delivered'
      order by r.number desc limit 1
    ) as rec on true
    left join lateral (
      -- The pending shared state: when it last changed, and since when the oldest of it has waited.
      select pg_catalog.max(x.changed_at) as last_change, pg_catalog.min(x.pending_since) as first_pending
      from (
        select a.details_changed_at as changed_at, a.details_pending_since as pending_since
        from cms.assets a
        -- D's two records, opened once per tenant: looked up in the document for each file, the cost
        -- grew with the square of the files (the security review measured seconds at thousands).
        left join (
          select k.key, pg_catalog.max(k.value::int) as version
          from (select i.key, i.value from pg_catalog.jsonb_each_text(coalesce(rec.inputs -> 'assets', '{}'::jsonb)) as i
                union all
                select i.key, i.value from pg_catalog.jsonb_each_text(coalesce(rec.inputs -> 'left_out', '{}'::jsonb)) as i) as k
          group by k.key
        ) as tried on tried.key = a.id::text
        where f.shared_releases and a.tenant_id = t.id and a.details_pending_since is not null
          and a.details_version > coalesce(tried.version, 0)
          -- Through the revision to its entry, by their keys: entries has no index on
          -- published_rev_id, and a join on it alone read all of a tenant's entries for each
          -- reference when the planner's statistics were behind.
          and exists (select 1 from cms.revision_refs rr
                      join cms.revisions v on v.tenant_id = rr.tenant_id and v.id = rr.revision_id
                      join cms.entries e on e.tenant_id = v.tenant_id and e.id = v.entry_id and e.published_rev_id = v.id
                      where rr.tenant_id = a.tenant_id and rr.target_asset_id = a.id and e.archived_at is null)
        union all
        select o.changed_at, o.pending_since
        from cms.type_orders o
        where f.shared_releases and o.tenant_id = t.id and o.pending_since is not null
          and o.version > coalesce((rec.inputs -> 'order' ->> o.type)::int, 0)
      ) as x
    ) as sh on true
    left join lateral (
      -- D: the latest delivered release, when it withdrew something from the delivered release
      -- before it (an unpublish linked to it, or media that release referenced and it does not).
      select d.id, d.number, d.delivered_at
      from (select d.id, d.number, d.delivered_at, d.public_assets from cms.releases d
            where d.tenant_id = t.id and d.status = 'delivered'
            order by d.number desc limit 1) as d
      join lateral (select p.public_assets from cms.releases p
                    where p.tenant_id = t.id and p.status = 'delivered' and p.number < d.number
                    order by p.number desc limit 1) as p on true
      where exists (select 1 from cms.publish_requests u
                    where u.tenant_id = t.id and u.release_id = d.id and u.action = 'unpublish')
         or not (coalesce(p.public_assets, '{}') <@ coalesce(d.public_assets, '{}'))
    ) as w on true
    left join lateral (
      -- D's active sites whose delivery is unsettled (null when there are none), and those of them
      -- not alerted yet (null when there are none).
      select pg_catalog.array_agg(s.id order by s.id) as site_ids,
             pg_catalog.array_agg(s.id order by s.id)
               filter (where not coalesce(sd.last_error ? 'withdrawal_alerted', false)) as to_alert
      from cms.sites s
      left join cms.site_deliveries sd on sd.tenant_id = s.tenant_id and sd.release_id = w.id and sd.site_id = s.id
      where w.id is not null
        and s.tenant_id = t.id and s.active
        and (sd.release_id is null
             or (sd.live_status <> 'ok' and sd.next_attempt_at is not null)
             or (sd.live_status = 'pending' and sd.notify_status <> 'failed'))
    ) as u on true
    where t.status = 'active'
  ) as c
  where (c.committed or c.moved or c.shared or (c.w_id is not null and not c.held and not c.housekeeping_off))
    and not exists (
      select 1
      from (select l.status, l.created_at, l.next_attempt_at from cms.releases l
            where l.tenant_id = c.id order by l.number desc limit 1) as latest
      where latest.status = 'failed'
        and (latest.next_attempt_at is null or latest.next_attempt_at > p_now)
        and not exists (select 1 from cms.publish_requests pr
                        where pr.tenant_id = c.id and pr.status = 'committed' and pr.release_id is null
                          and pr.requested_at > latest.created_at)
        and not exists (select 1 from cms.audit_log a
                        join cms.entries e on e.id = a.target_id and e.tenant_id = c.id
                        where a.tenant_id = c.id and a.action in ('entry.moved', 'system.entry.moved')
                          and e.published_rev_id is not null
                          and a.at > latest.created_at
                          and a.at <= p_now - interval '30 seconds')
        -- Shared state changed after the failed build began, and is due.
        and not (c.shared and c.shared_last_change > latest.created_at))
  order by c.id;
end;
$$;

revoke all on function api.worker_tenants_to_release_v2(timestamptz, interval, interval, interval) from public, anon, authenticated;
grant execute on function api.worker_tenants_to_release_v2(timestamptz, interval, interval, interval) to service_role;
