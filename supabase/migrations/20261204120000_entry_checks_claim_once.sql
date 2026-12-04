-- The sweep's entry-check claim stops re-deriving settled checks (Phase 5, P3:
-- docs/plans/2026-12-04-phase5-plan.md §3; R11 item 2a in docs/king/OPEN-ISSUES.md).
--
-- api.worker_claim_entry_checks (20261116120000_site_entry_checks.sql) evaluated
-- api.worker_entry_check_candidates() twice per call. The sweep calls it every minute, and on
-- production (2026-12-04) the candidates were 121 pairs, every one already final (confirmed) for
-- its request, so each call re-derived them twice to find nothing to do. Over the month it was 43%
-- of all database time and 70% of all buffer reads (mean 92 ms, ~22,500 buffers per call).
--
-- Most of that is planning, not execution: on production one evaluation took 23–36 ms in a warm
-- session, against 5.6 ms to execute the query. A SQL function with a SET clause is never inlined,
-- and PostgreSQL 17 plans its body again at every call. On the local stack (PostgreSQL 17.11, as
-- production) the SQL function cost ~4 ms on every one of twelve calls in one session; the same
-- body as plpgsql with a generic plan cost ~0.03 ms from its second call. The API's connections
-- live for days, so a plan cached per connection is reused call after call.
--
-- So:
--   1. api.worker_entry_check_candidates: the same query, now in plpgsql (`return query`) with
--      plan_cache_mode = force_generic_plan, so each connection plans it once. Same signature,
--      result, volatility (stable, so it reads its caller's snapshot as before), security invoker,
--      search_path and grants. Its other caller, api.worker_record_entry_check, gains the same.
--   2. api.worker_claim_entry_checks, per call:
--      a. derives the candidates once, leaving out each pair whose row is final (confirmed,
--         nothing_checked or unconfirmed) for the same request: the "open" candidates;
--      b. returns at once when none is open (no row is written);
--      c. otherwise runs its two statements as before, both over the open candidates.
--
-- Why the claim's results are the same:
--   - A pair left out has a row (so the insert would skip it), with the same request (so the
--     start-over update would skip it), in a final status (so the claim, which takes pending rows
--     only, would skip it). A final status cannot become pending again for the same request: only
--     a request change starts a row over, and a record only updates pending rows.
--   - A pending row (new, missed and scheduled, or claimed and stale) is never left out.
--   - A row whose entry's newest request changed while it is a candidate again (a check reopened)
--     is never left out: its request differs, and it is started over as before.
--   - A pair that is no longer a candidate (superseded: published again since, unpublished, the
--     site inactive) is not in the candidates at all, as before, and its row is left as it is,
--     a pending one included (the stale pending row of 2026-11-23 on production stays as it is).
--   - The second statement used to derive the candidates again; it now uses the first's. A change
--     committed between the two (microseconds apart) is seen at the next sweep instead, and
--     api.worker_record_entry_check re-checks every claimed row under its own snapshot (the same
--     request, the same latest release) before it records anything: a claimed row that stopped
--     being a candidate only has its claim cleared, as before.
--
-- CREATE OR REPLACE keeps both functions' owners and grants (EXECUTE to service_role only).
-- Forward-only; reverting means replacing both with their previous bodies
-- (20261116120000_site_entry_checks.sql §2 and §3).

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
    -- The entry's newest request, whatever its status (as api.publication_status's `newest`).
    select pr.id, pr.action, pr.status, pr.revision_id, pr.release_id
    from cms.publish_requests pr
    where pr.tenant_id = e.tenant_id and pr.entry_id = e.id
    order by pr.requested_at desc, pr.id desc
    limit 1
  ) as n
  join cms.releases own on own.tenant_id = e.tenant_id and own.id = n.release_id and own.status = 'delivered'
  where n.action = 'publish' and n.status = 'committed' and n.revision_id = e.published_rev_id
    and own.number < first_delivery.number
    -- Past its worker's run (420 s, decision 37.1): a delivery still to be recorded is not missing.
    and own.delivered_at <= pg_catalog.now() - interval '420 seconds'
    and not exists (select 1 from cms.site_deliveries x
                    where x.site_id = s.id and x.release_id = own.id);
end;
$$;

create or replace function api.worker_claim_entry_checks(p_now timestamptz, p_limit int default 10)
returns table (tenant_id uuid, tenant_slug text, site_id uuid, entry_id uuid, request_id uuid, revision_id uuid,
               release_id uuid, release_number int, bundle_path text, previous_bundle_path text, attempts int,
               claimed_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- The claim token: unique per call in practice (the clock, not the transaction start).
  v_token timestamptz := pg_catalog.clock_timestamp();
  -- The open candidates (step a), as rows of api.worker_entry_check_candidates.
  v_open jsonb;
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 then
    raise exception 'p_limit must be at least 1' using errcode = '22023';
  end if;

  -- a. The candidates, once, without the pairs whose check is final for the same request.
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c)), '[]'::jsonb)
  into v_open
  from api.worker_entry_check_candidates() c
  where not exists (
    select 1 from cms.site_entry_checks f
    where f.site_id = c.site_id and f.entry_id = c.entry_id and f.request_id = c.request_id
      and f.status in ('confirmed', 'nothing_checked', 'unconfirmed')
  );

  -- b. Nothing open: nothing to start, start over or claim.
  if pg_catalog.jsonb_array_length(v_open) = 0 then
    return;
  end if;

  -- c. New candidates get a pending row; a row whose entry's newest request changed starts over. A
  -- row that is final for the same request is not among the open candidates, so it is left alone.
  -- (A data-modifying CTE always runs; the update does not see the rows it inserts, which need none.)
  with c as (
    select * from pg_catalog.jsonb_to_recordset(v_open) as c (
      tenant_id uuid, tenant_slug text, site_id uuid, entry_id uuid, request_id uuid, revision_id uuid,
      release_id uuid, release_number int, bundle_path text, previous_bundle_path text)
  ), started as (
    insert into cms.site_entry_checks (site_id, entry_id, tenant_id, request_id, revision_id)
    select c.site_id, c.entry_id, c.tenant_id, c.request_id, c.revision_id
    from c
    where not exists (select 1 from cms.site_entry_checks x where x.site_id = c.site_id and x.entry_id = c.entry_id)
    on conflict (site_id, entry_id) do nothing
  )
  update cms.site_entry_checks x
  set request_id = c.request_id, revision_id = c.revision_id, status = 'pending', release_id = null,
      release_number = null, content_hash = null, attempts = 0, first_failed_at = null, next_attempt_at = null,
      claimed_at = null, last_error = null, checked_at = null, updated_at = pg_catalog.now()
  from c
  where x.site_id = c.site_id and x.entry_id = c.entry_id and x.request_id <> c.request_id;

  return query
  with c as (
    select * from pg_catalog.jsonb_to_recordset(v_open) as c (
      tenant_id uuid, tenant_slug text, site_id uuid, entry_id uuid, request_id uuid, revision_id uuid,
      release_id uuid, release_number int, bundle_path text, previous_bundle_path text)
  ), claimable as (
    select x.site_id, x.entry_id
    from cms.site_entry_checks x
    join c on c.site_id = x.site_id and c.entry_id = x.entry_id and c.request_id = x.request_id
    where x.status = 'pending'
      and (x.next_attempt_at is null or x.next_attempt_at <= p_now)
      and (x.claimed_at is null or x.claimed_at <= pg_catalog.now() - interval '420 seconds')
    order by x.tenant_id, x.site_id, x.created_at, x.entry_id
    limit p_limit
    for update of x skip locked
  ), claimed as (
    update cms.site_entry_checks x
    set claimed_at = v_token
    from claimable k
    where x.site_id = k.site_id and x.entry_id = k.entry_id
    returning x.site_id, x.entry_id, x.tenant_id, x.created_at, x.attempts
  )
  select c.tenant_id, c.tenant_slug, c.site_id, c.entry_id, c.request_id, c.revision_id, c.release_id,
         c.release_number, c.bundle_path, c.previous_bundle_path, k.attempts, v_token
  from claimed k
  join c on c.site_id = k.site_id and c.entry_id = k.entry_id
  order by k.tenant_id, k.site_id, k.created_at, k.entry_id;
end;
$$;
