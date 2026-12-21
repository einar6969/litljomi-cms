-- Recovery after a rollback once retention by expiry has deleted a bundle (decision 107's hardening;
-- docs/plans/publishing-architecture.md, section 5.5; spec §7.2; docs/operations.md, section 8, "Rolling
-- back"). Generic, every tenant.
--
-- Code from before stage 3a (20261220150000_retention_expiry.sql) asks api.worker_tenants_to_release, not
-- its _v2, which tenants to build. Its retry of the latest delivered release and its checks of entries
-- published before their site read the bundle of the delivered release just before the latest. Once the
-- switch `retention_expiry` has let the sweep delete that bundle, that code can't read it, and those two
-- steps of its sweep fail until the tenant's next release, whose predecessor is the latest, never deleted.
--
-- So api.worker_tenants_to_release lists a tenant for one more reason: the delivered release just before
-- its latest delivered one has cleaned_at, cleanup_claimed_at or kept_entries set (deleted, being
-- deleted, or kept just before deletion). That code then builds one release, a repair: what it delivers is
-- the tenant's current content, as any release; its own delivery and checks read the release before it,
-- which is the previous latest and still whole. Once it is delivered, the reason is gone. A failed build
-- is tried again on the selection's usual schedule, as for any other reason.
--
-- Without retention by expiry nothing sets those columns on that release: today's retention deletes a
-- release only once the second delivered release after it is an hour old (api.worker_claim_release_cleanup),
-- and only code that deletes by expiry writes kept_entries. So until a bundle has been deleted by expiry,
-- the selection lists exactly what it listed before (136_rollback_release compares the two over generated
-- histories). api.worker_tenants_to_release_v2, which today's code asks, doesn't get this reason: its
-- sweep reads what was kept of a deleted bundle (api.worker_previous_entries) and needs no repair.
--
-- Deploy order and compatibility. This migration first; no code changes with it. Today's code never calls
-- this function while _v2 exists.
--
-- Additive and forward-only: the function is replaced from its latest definition
-- (20261212110000_move_release.sql) with the same signature, result, volatility and grants (CREATE OR
-- REPLACE), and only the reason above added. SECURITY INVOKER, search_path = ''.

set local lock_timeout = '5s';

create or replace function api.worker_tenants_to_release(p_now timestamptz)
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
           -- The repair: the delivered release just before the latest delivered one has been
           -- deleted, or claimed for deletion, by retention by expiry (the header).
           exists (select 1
                   from (select l.number from cms.releases l
                         where l.tenant_id = t.id and l.status = 'delivered'
                         order by l.number desc limit 1) as l
                   join lateral (select p.cleaned_at, p.cleanup_claimed_at, p.kept_entries from cms.releases p
                                 where p.tenant_id = t.id and p.status = 'delivered' and p.number < l.number
                                 order by p.number desc limit 1) as p on true
                   where p.cleaned_at is not null or p.cleanup_claimed_at is not null
                      or p.kept_entries is not null) as repair,
           w.id as w_id,
           w.number as w_number,
           u.to_alert,
           -- The hold: D withdrew something and a site is unsettled, less than an hour after D.
           (w.id is not null and u.site_ids is not null and w.delivered_at > p_now - interval '1 hour') as held,
           -- The hold ended by the hour with sites still unsettled.
           (w.id is not null and u.site_ids is not null
            and not (w.delivered_at > p_now - interval '1 hour')) as hold_over
    from cms.tenants t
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
  where (c.committed or c.moved or (c.w_id is not null and not c.held) or c.repair)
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
                          and a.at <= p_now - interval '30 seconds'))
  order by c.id;
end;
$$;

