-- A move reaches the site without a publish (spec §5.1, §7.1; ED-32, Einar 2026-12-12).
--
-- Before this, a manually ordered type's new order reached the site only with the tenant's next
-- release, which only a publish or a withdrawal started. Now the per-minute sweep also builds a
-- release for an active tenant whose published entries were moved since its latest release began,
-- once the moves have stopped for MOVE_QUIET (30 s). A run of moves gives one release, built about
-- 30 to 90 seconds after the last one. Nothing else changes: api.move_entry, the editor's move, the
-- publish flow and the build are as before; the build already lists a manually ordered type by the
-- order when it is built (20261112230000_manual_order), and already builds with nothing committed
-- (the housekeeping release, 20261104153000_housekeeping_release).
--
--   1. service_role may read four columns of cms.audit_log (tenant_id, action, target_id, at): the
--      selection runs as the worker, and the moves are recorded there by the entries trigger, in
--      the move's own transaction: `entry.moved` when an editor moved it, `system.entry.moved` when
--      no one was signed in (the CLI's import; private.audit_force_actor). Not actor_id or details;
--      still no UPDATE or DELETE.
--   2. A partial index on the moves.
--   3. api.worker_tenants_to_release lists a tenant with such moves (`moved`), in the same way as
--      one with committed requests in no release. Same signature, result, owner and grants
--      (CREATE OR REPLACE); everything else in it is unchanged.
--
-- **Which moves.** Moves of entries that are published now (an unpublished entry isn't on the site),
-- recorded after the tenant's latest release that is building or delivered began, less MOVE_MARGIN
-- (15 s). A failed release is not that release: the moves since the last good one are still owed,
-- and are built when the failed build's next attempt is due, as committed requests are. A move made
-- after a failure lets the tenant build at once, as a publish made after it does.
--
-- **Why a margin, and why it can't miss a move.** A move's `at` is its transaction's start, and the
-- release's `created_at` is api.worker_begin_release's; the build reads its snapshot in a later
-- transaction. A move missing from a release's snapshot committed after that snapshot was read, so
-- after the release began. Its transaction can't have started more than its statement timeout
-- earlier: 3 s for an editor (authenticated, 20261105140000_editor_limits) and 10 s for the CLI
-- (service_role, decision 34.1), lock waits included. So its `at` is later than created_at less
-- 10 s, inside the margin, and the tenant is listed again once that release is delivered or fails.
-- The test 124_move_release checks that the margin exceeds both roles' timeouts. The cost of the
-- margin: a move in the 15 s before a release began, which that release did include, gives one
-- more release. A release the moves start begins at least MOVE_QUIET after the last one, so it
-- never lists itself again.
--
-- While a release is building, the tenant may be listed (as with committed requests); the build is
-- busy, api.worker_begin_release returns null, and the next sweep tries again.

-- 1. -----------------------------------------------------------------------------------------------
grant select (tenant_id, action, target_id, at) on cms.audit_log to service_role;

-- 2. -----------------------------------------------------------------------------------------------
create index audit_log_entry_moved on cms.audit_log (tenant_id, at) where action in ('entry.moved', 'system.entry.moved');

-- 3. -----------------------------------------------------------------------------------------------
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
  where (c.committed or c.moved or (c.w_id is not null and not c.held))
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
