-- The sweep's entry-check claim derives its candidates once per call and leaves out the checks that
-- are already final for the same request (Phase 5, P3: docs/plans/2026-12-04-phase5-plan.md §3;
-- R11 item 2a in docs/king/OPEN-ISSUES.md).
--
-- api.worker_claim_entry_checks (20261116120000_site_entry_checks.sql) evaluated
-- api.worker_entry_check_candidates() twice per call, once per statement. The sweep calls it every
-- minute, and on production (2026-12-04) the candidates were 121 pairs, every one already final
-- (confirmed) for its request, so each call re-derived them twice to find nothing to do. Over the
-- month it was 43% of all database time and 70% of all buffer reads (mean 92 ms, ~22,500 buffers).
-- Planning the candidates query dominates a call (≈ 20–30 ms each time; executing it ≈ 6 ms).
--
-- Now, per call:
--   1. The candidates are derived once, leaving out each pair whose row is final (confirmed,
--      nothing_checked or unconfirmed) for the same request: the "open" candidates.
--   2. No open candidate: nothing to do, return (no row is written).
--   3. Otherwise the two statements run as before, both over the open candidates.
--
-- Why the results are the same:
--   - A pair left out has a row (so step 3's insert would skip it), with the same request (so the
--     start-over update would skip it), in a final status (so the claim, which takes pending rows
--     only, would skip it). Leaving it out changes nothing it did.
--   - A pending row (new, missed and scheduled, or claimed and stale) is never left out.
--   - A row whose entry's newest request changed while it is a candidate again (a check reopened)
--     is never left out: its request differs, and it is started over as before.
--   - A pair that is no longer a candidate (superseded: published again since, unpublished, the
--     site inactive) is not in the candidates at all, as before, and its row is left as it is.
--   - Step 3's second statement used to derive the candidates again; it now uses step 1's. A
--     change committed between the two statements (microseconds apart) is seen at the next sweep
--     instead, and api.worker_record_entry_check re-checks every claimed row under its own
--     snapshot (the same request, the same latest release) before it records anything: a claimed
--     row that stopped being a candidate only has its claim cleared, as before.
--
-- Same signature, return type, security invoker, search_path and grants (CREATE OR REPLACE keeps
-- the grants: EXECUTE to service_role only). Nothing else changes. Forward-only; reverting means
-- replacing the function with the previous body (20261116120000_site_entry_checks.sql §3).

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
  -- The open candidates (step 1), as rows of api.worker_entry_check_candidates.
  v_open jsonb;
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 then
    raise exception 'p_limit must be at least 1' using errcode = '22023';
  end if;

  -- 1. The candidates, once, without the pairs whose check is final for the same request.
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c)), '[]'::jsonb)
  into v_open
  from api.worker_entry_check_candidates() c
  where not exists (
    select 1 from cms.site_entry_checks f
    where f.site_id = c.site_id and f.entry_id = c.entry_id and f.request_id = c.request_id
      and f.status in ('confirmed', 'nothing_checked', 'unconfirmed')
  );

  -- 2. Nothing open: nothing to start, start over or claim.
  if pg_catalog.jsonb_array_length(v_open) = 0 then
    return;
  end if;

  -- 3. New candidates get a pending row; a row whose entry's newest request changed starts over. A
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
