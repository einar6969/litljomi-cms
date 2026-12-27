-- The selection stops reading the audit log (decision 107, points 5 and 7; decision 109, point 3;
-- docs/plans/publishing-architecture.md, section 6, "Cleanup", and section 8, "Revised criteria"; spec
-- §5.1, §7.1). Generic, every tenant.
--
-- Since decision 89 (20261212110000_move_release.sql) the sweep's selection has found a move of a
-- published entry in cms.audit_log, with a 15-second margin, through a column grant to service_role.
-- Since stage 4a (20261220130000_auto_releases.sql) a move is also pending shared state: the trigger on
-- cms.entries raises the type's version in cms.type_orders, and api.worker_tenants_to_release_v2 lists
-- a tenant whose switch `shared_releases` is on for an order version that no delivered release has read.
-- Once that switch is on for every tenant, the audit log's rule finds nothing the versions don't.
--
--   api.worker_tenants_to_release_v3(p_now, p_quiet, p_max_wait, p_min_interval): v2's signature, result
--   and statement, less the audit log's rule, in its two places:
--     1. the `m` lateral and the reason `moved`: a move lists a tenant only as shared state, where the
--        switch is on, after the quiet period, the maximum wait and the minimum interval of any shared
--        change;
--     2. the failed build's exception for a move made after the build began: such a move is shared
--        state changed after it began, which the exception's last clause already lets build at once
--        (`c.shared and c.shared_last_change > latest.created_at`).
--   Nothing else changes: committed requests, housekeeping and its hold, `housekeeping_off`, the files'
--   details, the retry schedule, the order of the rows.
--
-- **With a tenant's switch off,** a move now waits for the tenant's next release, as it did before
-- decision 89. With it on, the move is released as pending shared state, as it already was with v2.
--
-- **It reads nothing of cms.audit_log.** 140_selection_without_audit runs it as service_role with the
-- grant on the audit log revoked. The grant itself goes in a later deploy
-- (20261227120000_audit_log_grant.sql), once no deployed code, the rollback target included, asks v2 or
-- api.worker_tenants_to_release.
--
-- Deploy order and compatibility. This migration first, then the code that asks v3 alone. The code
-- before it asks v2, which stays as it is, as does api.worker_tenants_to_release.
--
-- Additive and forward-only: one new function, read-only (stable), no lock on any table, nothing
-- existing touched. SECURITY INVOKER with search_path = '' and schema-qualified names, for service_role
-- alone. No new grant: it reads what v2 reads, the audit log excepted.

set local lock_timeout = '5s';

create function api.worker_tenants_to_release_v3(p_now timestamptz, p_quiet interval, p_max_wait interval, p_min_interval interval)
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
  where (c.committed or c.shared or (c.w_id is not null and not c.held and not c.housekeeping_off))
    and not exists (
      select 1
      from (select l.status, l.created_at, l.next_attempt_at from cms.releases l
            where l.tenant_id = c.id order by l.number desc limit 1) as latest
      where latest.status = 'failed'
        and (latest.next_attempt_at is null or latest.next_attempt_at > p_now)
        and not exists (select 1 from cms.publish_requests pr
                        where pr.tenant_id = c.id and pr.status = 'committed' and pr.release_id is null
                          and pr.requested_at > latest.created_at)
        -- Shared state changed after the failed build began, and is due: a file's details or a move.
        and not (c.shared and c.shared_last_change > latest.created_at))
  order by c.id;
end;
$$;

revoke all on function api.worker_tenants_to_release_v3(timestamptz, interval, interval, interval) from public, anon, authenticated;
grant execute on function api.worker_tenants_to_release_v3(timestamptz, interval, interval, interval) to service_role;
