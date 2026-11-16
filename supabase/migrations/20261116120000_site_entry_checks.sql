-- Live checks of entries published before a site was connected (spec §4.3, §7.4; generic, every
-- tenant).
--
-- The runbook connects a tenant's site after its content is published. Every entry published before
-- that has a publish request whose release was delivered when the tenant had no site, so that
-- release has no site_deliveries row for the site. api.publication_status counts the sites as they
-- are now and reads only the request's own release (a newer release checked other requests, §7.4),
-- so each such entry showed "Ekki staðfest á vef", and the overview counted it as waiting, although
-- the site serves the tenant's latest release, which holds it. The same happens to every entry of a
-- live tenant when a second site is added. A later release's confirmation proves nothing about an
-- earlier entry: only the entry's own id and content hash on its own checked pages do.
--
-- So the sweep checks those entries itself (privileged/worker/entry-checks.ts), with the same
-- per-entry proof as a delivery's live check, against the release the site serves, and records the
-- result per site and entry here. Nothing is published again: no request, revision or release is
-- written, and no publication timestamp changes.
--
--   1. cms.site_entry_checks (new tenant table): one row per active site and entry, for the entry's
--      newest request (request_id). status is pending (not checked yet, or a check missed and the
--      next is scheduled), confirmed (every check passed), nothing_checked (A7: no page is checked
--      for the entry's type; its media answered) or unconfirmed (MAX_ENTRY_CHECK_ATTEMPTS = 10
--      checks missed, or 24 hours since the first miss: M3-02's schedule). The worker writes it
--      through the two functions below; editors read it through the view only.
--   2. api.worker_entry_check_candidates(p_site_id) (service_role): which (site, entry) pairs need
--      the check. The tenant is active, the site is active and has accepted the tenant's latest
--      delivered release (notify ok), and the entry is published, not archived, its newest request a
--      committed publish of the published revision, whose release was delivered before the site's
--      first recorded delivery and never to this site, more than 420 s ago (its worker's run is over:
--      a delivery still to be recorded is not missing). A delivery that went missing on a site that
--      already had one is not a candidate: it keeps "Ekki staðfest á vef".
--   3. api.worker_claim_entry_checks(p_now, p_limit) (service_role): inserts a pending row for each
--      new candidate, starts a row over (pending, no attempts) when the entry's newest request has
--      changed and it is a candidate again, then claims at most p_limit pending rows that are due and
--      still candidates (claimed_at, the claim token; a claim older than 420 s is stale, decision
--      37.1), FOR UPDATE SKIP LOCKED, so two sweeps never claim one row.
--   4. api.worker_record_entry_check(...) (service_role): records one check under its claim token.
--      In one statement it re-checks that the row is still a candidate for the same request and the
--      same latest release (the site still active, the tenant too, nothing published since). When
--      that fails, or for outcome 'released' (the check did not run), it only clears its own claim.
--      A miss counts one attempt and schedules the next on M3-02's schedule
--      (api.worker_next_attempt_at: 1, 2, 4 … minutes); the tenth miss, or one past the 24 hours,
--      makes the row unconfirmed. `alert` is true when that is the site's first unconfirmed row, so
--      the platform admin is alerted once per site (misses on one site take a transaction-scoped
--      advisory lock, so two records cannot both see themselves as the first).
--   5. api.publication_status (create or replace; two columns appended): for a site where the
--      request's own release has no delivery, when the request is the entry's newest, a committed
--      publish, and its release was delivered more than 420 s ago, before the site's first delivery
--      (`before_site`), the site's state comes from the entry's row for that request (none yet:
--      pending): confirmed and
--      nothing_checked count as live ok (nothing_checked also sets the view's nothing_checked), the
--      others as not confirmed, with no retry scheduled and not exhausted. sites_check_pending and
--      sites_check_unconfirmed say how many of the not-confirmed sites are such pending or
--      unconfirmed checks, so the editor can tell them from a failed delivery. Everything else is
--      as in 20261112220000_nothing_checked.sql.
--
-- Deploy order: this migration first, then the app. The old worker never touches these objects;
-- an old app reading the new view sees pending and unconfirmed checks as "Ekki staðfest á vef", as
-- before, and a confirmed one as "Birt á vef ✓", which its row proves. A new app on the old view
-- fails closed (its select names the new columns: "Ekki tókst að sækja stöðu birtingar"); a new
-- worker on the old schema skips the step (the functions are missing) and logs it.
--
-- Additive and forward-only. One new table, its member policy and grants; one unique index on
-- publish_requests (tenant_id, id), the target of the new table's composite foreign key (§4.1 rule
-- 3), and one index on site_deliveries (site_id, release_id) for the first-delivery lookups; both
-- tables are small, so the build's write lock is brief. Nothing existing is dropped, rewritten or
-- given a new signature. Every function is SECURITY INVOKER with search_path = '' and
-- schema-qualified names; EXECUTE is granted to service_role only (PUBLIC has none through Task 4's
-- global default privileges; anon and authenticated are revoked explicitly too).

-- ---------------------------------------------------------------------------
-- 1. The table.

create unique index publish_requests_tenant_id_id_key on cms.publish_requests (tenant_id, id);
create index site_deliveries_site_release_idx on cms.site_deliveries (site_id, release_id);

create table cms.site_entry_checks (
  site_id uuid not null,
  entry_id uuid not null,
  tenant_id uuid not null,
  -- The entry's newest request when the row was started: a committed publish of revision_id.
  request_id uuid not null,
  revision_id uuid not null,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'nothing_checked', 'unconfirmed')),
  -- The release the last check ran against, and the entry's content hash in it.
  release_id uuid,
  release_number int,
  content_hash text,
  attempts int not null default 0 check (attempts >= 0),
  first_failed_at timestamptz,
  next_attempt_at timestamptz,
  claimed_at timestamptz,
  last_error jsonb,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (site_id, entry_id),
  foreign key (tenant_id, site_id) references cms.sites (tenant_id, id),
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id),
  foreign key (tenant_id, entry_id, revision_id) references cms.revisions (tenant_id, entry_id, id),
  foreign key (tenant_id, release_id) references cms.releases (tenant_id, id),
  foreign key (tenant_id, request_id) references cms.publish_requests (tenant_id, id)
);

-- The claim's order and the view's per-entry lookup are served by the primary key and this.
create index site_entry_checks_tenant_idx on cms.site_entry_checks (tenant_id, site_id, created_at);

-- RLS (§4.5): the membership policy of the other tenant tables, verbatim
-- (20261102000600_publishing.sql). Keep the predicate identical to theirs. No console policy: §4.5
-- names the six tables platform admins read, and no console view reads this one.
alter table cms.site_entry_checks enable row level security;

create policy site_entry_checks_select_member on cms.site_entry_checks
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = site_entry_checks.tenant_id and m.user_id = (select auth.uid())
  ));

-- authenticated: SELECT only, for the security_invoker view (cms is not exposed; no write path).
-- service_role: what the two functions write. No DELETE or TRUNCATE for anyone.
revoke all on cms.site_entry_checks from public, anon, authenticated, service_role;
grant select on cms.site_entry_checks to authenticated;
grant select, insert on cms.site_entry_checks to service_role;
grant update (request_id, revision_id, status, release_id, release_number, content_hash, attempts, first_failed_at,
              next_attempt_at, claimed_at, last_error, checked_at, updated_at)
  on cms.site_entry_checks to service_role;

-- ---------------------------------------------------------------------------
-- 2. The candidates.

create function api.worker_entry_check_candidates(p_site_id uuid default null)
returns table (tenant_id uuid, tenant_slug text, site_id uuid, entry_id uuid, request_id uuid, revision_id uuid,
               release_id uuid, release_number int, bundle_path text, previous_bundle_path text)
language sql
stable
security invoker
set search_path = ''
as $$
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
                    where x.site_id = s.id and x.release_id = own.id)
$$;

-- ---------------------------------------------------------------------------
-- 3. The claim.

create function api.worker_claim_entry_checks(p_now timestamptz, p_limit int default 10)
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
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 then
    raise exception 'p_limit must be at least 1' using errcode = '22023';
  end if;

  -- New candidates get a pending row; a row whose entry's newest request changed starts over. A row
  -- that is final for the same request is left alone, so a sweep with nothing to do writes nothing.
  -- (A data-modifying CTE always runs; the update does not see the rows it inserts, which need none.)
  with c as (
    select * from api.worker_entry_check_candidates()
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
    select * from api.worker_entry_check_candidates()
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

-- ---------------------------------------------------------------------------
-- 4. The record.

create function api.worker_record_entry_check(p_site_id uuid, p_entry_id uuid, p_claimed_at timestamptz,
                                              p_outcome text, p_release_id uuid, p_content_hash text,
                                              p_error jsonb, p_now timestamptz)
returns table (status text, attempts int, alert boolean)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- MAX_ENTRY_CHECK_ATTEMPTS: the tenth miss ends the checks (entry-checks.ts holds the same number).
  v_max int := 10;
  v_row cms.site_entry_checks%rowtype;
  v_next timestamptz;
  v_alert boolean := false;
begin
  if p_site_id is null or p_entry_id is null or p_claimed_at is null or p_now is null then
    raise exception 'p_site_id, p_entry_id, p_claimed_at and p_now are required' using errcode = '22023';
  end if;
  if p_outcome is null or p_outcome not in ('confirmed', 'nothing_checked', 'missed', 'released') then
    raise exception 'p_outcome must be confirmed, nothing_checked, missed or released' using errcode = '22023';
  end if;
  if p_outcome <> 'released' and p_release_id is null then
    raise exception 'p_release_id is required' using errcode = '22023';
  end if;

  if p_outcome <> 'released' then
    -- A miss may end the site's checks: misses on one site record one at a time (until commit), so
    -- the site's first unconfirmed row is seen by the next and the alert is raised once.
    if p_outcome = 'missed' then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('cms.site_entry_checks'), pg_catalog.hashtext(p_site_id::text));
    end if;
    -- One statement: the claim is ours, the row is pending, and it is still a candidate for the same
    -- request on the same latest release (the tenant and site active, nothing published since).
    update cms.site_entry_checks x
    set status = case
                   when p_outcome = 'confirmed' then 'confirmed'
                   when p_outcome = 'nothing_checked' then 'nothing_checked'
                   when x.attempts + 1 >= v_max
                        or api.worker_next_attempt_at(coalesce(x.first_failed_at, p_now), x.attempts + 1, p_now) is null
                     then 'unconfirmed'
                   else 'pending'
                 end,
        attempts = x.attempts + 1,
        release_id = p_release_id,
        release_number = (select r.number from cms.releases r where r.id = p_release_id),
        content_hash = p_content_hash,
        first_failed_at = case when p_outcome = 'missed' then coalesce(x.first_failed_at, p_now) else x.first_failed_at end,
        next_attempt_at = case
                            when p_outcome = 'missed' and x.attempts + 1 < v_max
                              then api.worker_next_attempt_at(coalesce(x.first_failed_at, p_now), x.attempts + 1, p_now)
                          end,
        last_error = case when p_outcome = 'missed' then p_error end,
        claimed_at = null,
        checked_at = p_now,
        updated_at = pg_catalog.now()
    where x.site_id = p_site_id and x.entry_id = p_entry_id and x.claimed_at = p_claimed_at and x.status = 'pending'
      and exists (select 1 from api.worker_entry_check_candidates(p_site_id) c
                  where c.entry_id = x.entry_id and c.request_id = x.request_id and c.release_id = p_release_id)
    returning x.* into v_row;
    if found then
      if v_row.status = 'unconfirmed' then
        v_alert := not exists (select 1 from cms.site_entry_checks o
                               where o.site_id = v_row.site_id and o.entry_id <> v_row.entry_id and o.status = 'unconfirmed');
      end if;
      return query select v_row.status, v_row.attempts, v_alert;
      return;
    end if;
  end if;

  -- Not recorded: only the caller's own claim is cleared.
  update cms.site_entry_checks x
  set claimed_at = null
  where x.site_id = p_site_id and x.entry_id = p_entry_id and x.claimed_at = p_claimed_at;
end;
$$;

revoke all on function api.worker_entry_check_candidates(uuid), api.worker_claim_entry_checks(timestamptz, int),
  api.worker_record_entry_check(uuid, uuid, timestamptz, text, uuid, text, jsonb, timestamptz)
  from public, anon, authenticated;
grant execute on function api.worker_entry_check_candidates(uuid), api.worker_claim_entry_checks(timestamptz, int),
  api.worker_record_entry_check(uuid, uuid, timestamptz, text, uuid, text, jsonb, timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------
-- 5. The view: as in 20261112220000_nothing_checked.sql, with the before-site checks.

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
       d.sites_check_pending, d.sites_check_unconfirmed
from (
  select distinct on (pr.tenant_id, pr.entry_id) pr.*
  from cms.publish_requests pr
  where exists (
    select 1 from cms.memberships m
    where m.tenant_id = pr.tenant_id and m.user_id = (select auth.uid())
  )
    -- A repeat changed nothing: the state to show is the request before it.
    and not (pr.action = 'unpublish' and pr.status = 'superseded')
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
  select n.id, n.action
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
    -- Published before the site was connected: the newest request, a committed publish, whose
    -- delivered release the site never had, past its worker's run (a delivery not recorded yet is
    -- in progress, as before), and which came before the site's first delivery.
    select coalesce(own.release_id is null and r.id = newest.id and r.action = 'publish' and r.status = 'committed'
                    and rel.status = 'delivered' and not sup.in_run
                    and rel.number < (select pg_catalog.min(fr.number)
                                      from cms.site_deliveries fd
                                      join cms.releases fr on fr.tenant_id = fd.tenant_id and fr.id = fd.release_id
                                      where fd.tenant_id = s.tenant_id and fd.site_id = s.id),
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
