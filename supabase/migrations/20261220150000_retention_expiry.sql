-- Retention by expiry, in dry run (decision 107, point 7; docs/plans/publishing-architecture.md,
-- sections 2.4 (7), 3.4 and 3.10, stage 3a; spec §5.6, §7.2, §7.4). Generic, every tenant.
--
-- Today a release leaves public storage once the second newer delivered release is an hour old, so
-- what an editor replaced stays public until the tenant happens to release twice more, and a
-- housekeeping release is built to push a withdrawal out. The new rule needs no further release.
--
-- **The rule.** Release R of a tenant is expired when it is not building and a newer delivered
-- release exists, the first of which (its successor) was delivered at least an hour before p_now,
-- and
--   - settled:  every active site has an `ok` live status for some delivered release newer than R; or
--   - deadline: the successor was delivered at least two hours before p_now.
-- So the latest delivered release never expires, nor a building one; a failed release follows the
-- same rule. A tenant with no active site has nobody to wait for, and is settled. A file goes by
-- today's rule: only when no unexpired release of the tenant refers to it (a building one protects
-- everything it recorded).
--
-- **Dark.** The rule acts only for a tenant whose switch `retention_expiry` is on (cms.feature_switches,
-- asked inside the claim). No row is inserted here. Without one, what is claimed, and when, is
-- exactly today's, and the rule is only measured, by the preview.
--
--   1. cms.releases gets expiry_alerted_sites (the sites an alert was raised for at the deadline) and
--      kept_entries (what is kept of a deleted bundle, below).
--   2. private.release_expiry(p_now): both rules, for every release that is not building. The preview
--      and the claim read this one function, so what is measured is what would be claimed.
--   3. api.worker_release_expiry_preview(p_now): read-only. What the new rule names for every tenant,
--      whatever the switch.
--   4. api.worker_claim_release_cleanup_v2(p_now, p_limit): api.worker_claim_release_cleanup
--      (20261103200000_retention.sql, which stays as it is) with the new rule for a switched tenant.
--   5. api.worker_mark_expiry_alerted, api.worker_keep_release_entries: what the sweep records on a
--      release it has claimed, before it deletes anything.
--   6. Nothing may need a bundle that expiry has deleted. api.worker_previous_entries says what is
--      known of the release before one; api.worker_deliveries_to_retry,
--      api.worker_entry_check_candidates (and so api.worker_claim_entry_checks, which returns its
--      rows) and api.worker_claim_proofs are replaced in place to name no deleted bundle.
--   7. api.worker_unconfirmed_withdrawals and api.worker_mark_withdrawal_alerted: the alert of §7.4,
--      an hour after a withdrawing release, for every tenant and whatever its switches.
--
-- **What is kept of a deleted bundle** (6). Until now the release before the latest was never deleted,
-- and three checks read its bundle: a retry of the latest release, the checks of entries published
-- before their site, and the proofs. Not for a withdrawal only: a module may ask where a published
-- entry was listed before (it left a page), so such a check made without the previous release would
-- prove less than it says. A module's checks see an entry's id, slug and sortAt and nothing else, so
-- that is what the sweep stores, per type and in the bundle's order, just before it deletes the
-- bundle of the release before the latest. At most one release of a tenant holds it. The three
-- functions then give no path (null) from the moment the release is claimed, so code that knows
-- nothing of this, production's today, reads a missing previous release instead of failing on it.
--
-- **Locks.** The claim takes today's, in today's order: every building release, then the claimed
-- releases (SKIP LOCKED), then their files, now in id order, as a commit, a settling, the trash and a
-- purge lock a tenant's files (the review of #241). Nothing else here locks more than one row but
-- worker_keep_release_entries, in id order.
--
-- **Deploy order and compatibility.** This migration first, then the code. Code that knows none of
-- this goes on calling today's claim, which is untouched. New code on a database without it falls back
-- to today's functions.
--
-- Additive and forward-only: two nullable columns, new functions, and three functions replaced with
-- the same signature, result and grants. Every function is SECURITY INVOKER with search_path = '' and
-- schema-qualified names, for service_role only. Errors follow decision 3.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The columns.
alter table cms.releases
  add column expiry_alerted_sites uuid[],
  -- { "<type>": [{ "id", "slug", "sortAt" }, …] }, in the bundle's order.
  add column kept_entries jsonb constraint releases_kept_entries_object
    check (kept_entries is null or pg_catalog.jsonb_typeof(kept_entries) = 'object');

grant update (expiry_alerted_sites, kept_entries) on cms.releases to service_role;

-- ---------------------------------------------------------------------------
-- 2. Both rules. One row per release that is not building:
--   today      today's rule names it: the second newer delivered release is an hour old (§7.2)
--   due        the new rule: 'settled' or 'deadline'; 'cleaned' once its files are gone, when it
--              protects nothing any more; null while it is public and not expired
--   unsettled  two hours after the successor: the active sites with no `ok` for any newer release,
--              in id order (null when there are none)
--   newer      how many delivered releases are newer
-- plpgsql with a generic plan, because the sweep asks twice a minute and a SQL function with a SET
-- clause is planned again at every call (20261204120000_entry_checks_claim_once.sql).
create function private.release_expiry(p_now timestamptz)
returns table (release_id uuid, tenant_id uuid, number int, today boolean, due text, unsettled uuid[], newer int)
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode = 'force_generic_plan'
as $$
#variable_conflict use_column
begin
  return query
  with placed as materialized (
    -- `place`: how many of the tenant's delivered releases are numbered up to this one. The next
    -- newer delivered release has place + 1, the second place + 2.
    select r.id, r.tenant_id, r.number, r.status, r.delivered_at, r.cleaned_at,
           pg_catalog.count(*) filter (where r.status = 'delivered') over (partition by r.tenant_id order by r.number) as place,
           pg_catalog.count(*) filter (where r.status = 'delivered') over (partition by r.tenant_id) as places
    from cms.releases r
  ), delivered as materialized (
    select p.tenant_id, p.place, p.delivered_at from placed p where p.status = 'delivered'
  ), confirmed as materialized (
    -- Each active site, and the newest delivered release it was confirmed on (0: none).
    select s.tenant_id, s.id as site_id,
           coalesce((select n.number
                     from cms.releases n
                     join cms.site_deliveries sd on sd.release_id = n.id and sd.site_id = s.id and sd.tenant_id = n.tenant_id
                     where n.tenant_id = s.tenant_id and n.status = 'delivered' and sd.live_status = 'ok'
                     order by n.number desc limit 1), 0) as number
    from cms.sites s
    where s.active
  )
  select p.id, p.tenant_id, p.number,
         coalesce(second.delivered_at <= p_now - interval '1 hour', false),
         case
           when p.cleaned_at is not null then 'cleaned'
           when successor.delivered_at <= p_now - interval '1 hour' and w.sites is null then 'settled'
           when successor.delivered_at <= p_now - interval '2 hours' then 'deadline'
         end,
         case when successor.delivered_at <= p_now - interval '2 hours' then w.sites end,
         (p.places - p.place)::int
  from placed p
  left join delivered successor on successor.tenant_id = p.tenant_id and successor.place = p.place + 1
  left join delivered second on second.tenant_id = p.tenant_id and second.place = p.place + 2
  left join lateral (
    select pg_catalog.array_agg(c.site_id order by c.site_id) as sites
    from confirmed c
    where p.cleaned_at is null and c.tenant_id = p.tenant_id and c.number <= p.number
  ) as w on true
  where p.status <> 'building';
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The preview: what the new rule names now, of every tenant, whatever its switch. Never anything
-- whose files are gone already. Columns:
--   reason              'settled' or 'deadline'
--   unsettled_site_ids  at the deadline, the sites it would be deleted without (never null)
--   media_count         the files it would delete with the bundle: those of the release that no
--                       release unexpired by the new rule refers to
--   today               whether today's rule names it too
-- 22023 when p_now is null.
create function api.worker_release_expiry_preview(p_now timestamptz)
returns table (release_id uuid, tenant_id uuid, tenant_slug text, release_number int, reason text, unsettled_site_ids uuid[],
               media_count int, today boolean)
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode = 'force_generic_plan'
as $$
#variable_conflict use_column
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  return query
  with expiry as materialized (
    select * from private.release_expiry(p_now)
  ), public_files as materialized (
    -- What the unexpired releases refer to, the building ones (which have no row in `expiry`) too.
    select distinct k.tenant_id, u as asset_id
    from cms.releases k
    left join expiry x on x.release_id = k.id
    cross join lateral pg_catalog.unnest(k.public_assets) as u
    where x.due is null
  )
  select x.release_id, x.tenant_id, t.slug, x.number, x.due, coalesce(x.unsettled, '{}'),
         (select pg_catalog.count(distinct u)::int
          from pg_catalog.unnest(r.public_assets) as u
          where not exists (select 1 from public_files f where f.tenant_id = x.tenant_id and f.asset_id = u)),
         x.today
  from expiry x
  join cms.releases r on r.id = x.release_id
  join cms.tenants t on t.id = x.tenant_id
  where x.due in ('settled', 'deadline')
  order by x.tenant_id, x.number;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The claim. As api.worker_claim_release_cleanup, whose header and comments hold here too, with
-- the rule chosen per tenant. With no switch row it claims and returns exactly what that one does;
-- whoever changes one changes the other, until the old one has no caller left. Two columns are added,
-- and both speak on the bundle's row only:
--   unsettled_site_ids  claimed at the deadline: the sites still to alert for (null when there are none)
--   keep_entries        the release before the tenant's latest, whose entries the sweep keeps
--                       (worker_keep_release_entries) before it deletes the bundle. Never so by
--                       today's rule, which keeps that release.
create function api.worker_claim_release_cleanup_v2(p_now timestamptz, p_limit int default 20)
returns table (release_id uuid, tenant_id uuid, tenant_slug text, release_number int, asset_id uuid, filename text,
               unsettled_site_ids uuid[], keep_entries boolean)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_expired uuid[];
  v_claimed uuid[];
  v_previous uuid[];
  -- { "<release id>": ["<site id>", …] }, for the releases a switched tenant loses at the deadline.
  v_unsettled jsonb;
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'p_limit must be between 1 and 100' using errcode = '22023';
  end if;

  -- Serializes with worker_record_release_media: every building release is locked before anything it
  -- references is read.
  perform 1 from cms.releases b where b.status = 'building' order by b.id for update;

  with switched as materialized (
    select t.id, api.worker_feature_enabled('retention_expiry', t.id) as is_on from cms.tenants t
  )
  select pg_catalog.array_agg(x.release_id),
         pg_catalog.array_agg(x.release_id) filter (where s.is_on and x.newer = 1),
         pg_catalog.jsonb_object_agg(x.release_id, pg_catalog.to_jsonb(x.unsettled)) filter (where s.is_on and x.due = 'deadline')
  into v_expired, v_previous, v_unsettled
  from private.release_expiry(p_now) x
  join switched s on s.id = x.tenant_id
  where case when s.is_on then x.due is not null else x.today end;
  if v_expired is null then
    return;
  end if;

  select pg_catalog.array_agg(c.id) into v_claimed
  from (select r.id
        from cms.releases r
        where r.id = any (v_expired)
          and r.cleaned_at is null
          and (r.cleanup_claimed_at is null or r.cleanup_claimed_at <= pg_catalog.now() - interval '420 seconds')
        order by r.tenant_id, r.number
        limit p_limit
        for update skip locked) as c;
  if v_claimed is null then
    return;
  end if;

  -- The media of each claimed release that no unexpired release of its tenant references.
  update cms.releases r
  set cleanup_claimed_at = pg_catalog.now(),
      cleanup_assets = coalesce((select pg_catalog.array_agg(distinct u order by u)
                                 from pg_catalog.unnest(r.public_assets) as u
                                 where not exists (select 1 from cms.releases k
                                                   where k.tenant_id = r.tenant_id
                                                     and not (k.id = any (v_expired))
                                                     and u = any (k.public_assets))), '{}')
  where r.id = any (v_claimed);

  -- In id order, before any is written (see the header).
  perform 1
  from cms.assets a
  where a.public_path is not null
    and exists (select 1 from cms.releases r
                where r.id = any (v_claimed) and r.tenant_id = a.tenant_id and a.id = any (r.cleanup_assets))
  order by a.id
  for no key update;
  update cms.assets a
  set public_path = null
  where a.public_path is not null
    and exists (select 1 from cms.releases r
                where r.id = any (v_claimed) and r.tenant_id = a.tenant_id and a.id = any (r.cleanup_assets));

  return query
  select r.id, r.tenant_id, t.slug, r.number, null::uuid, null::text,
         (select pg_catalog.array_agg(u::uuid order by u)
          from pg_catalog.jsonb_array_elements_text(v_unsettled -> r.id::text) as u
          where not (u::uuid = any (coalesce(r.expiry_alerted_sites, '{}')))),
         r.status = 'delivered' and r.id = any (coalesce(v_previous, '{}'))
  from cms.releases r
  join cms.tenants t on t.id = r.tenant_id
  where r.id = any (v_claimed)
  union all
  select r.id, r.tenant_id, t.slug, r.number, a.id, a.filename, null::uuid[], false
  from cms.releases r
  join cms.tenants t on t.id = r.tenant_id
  join cms.assets a on a.tenant_id = r.tenant_id and a.id = any (r.cleanup_assets)
  where r.id = any (v_claimed)
  order by 2, 4, 5 nulls first;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. What the sweep records on a release, before it deletes its files.

-- That the alert was raised for these sites: a claim made again after a failed deletion does not
-- name them again. 22023 for a null argument or element; not_found for an unknown release.
create function api.worker_mark_expiry_alerted(p_release_id uuid, p_site_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_release_id is null or p_site_ids is null or exists (select 1 from pg_catalog.unnest(p_site_ids) as u where u is null) then
    raise exception 'p_release_id and p_site_ids (without nulls) are required' using errcode = '22023';
  end if;
  update cms.releases r
  set expiry_alerted_sites = (select pg_catalog.array_agg(distinct u order by u)
                              from pg_catalog.unnest(coalesce(r.expiry_alerted_sites, '{}') || p_site_ids) as u)
  where r.id = p_release_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

-- What is kept of the bundle about to be deleted (see the header). Only under a claim, and the first
-- record stays: a claim made again may find the bundle gone. What older releases of the tenant held is
-- dropped, since nothing asks for it any more. Returns whether the release holds a record now.
--   22023  a null argument, or p_entries not an object of arrays
create function api.worker_keep_release_entries(p_release_id uuid, p_entries jsonb)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_number int;
begin
  if p_release_id is null or pg_catalog.jsonb_typeof(p_entries) is distinct from 'object' then
    raise exception 'p_release_id and p_entries (an object) are required' using errcode = '22023';
  end if;
  if exists (select 1 from pg_catalog.jsonb_each(p_entries) as e where pg_catalog.jsonb_typeof(e.value) <> 'array') then
    raise exception 'p_entries must hold an array per type' using errcode = '22023';
  end if;
  update cms.releases r
  set kept_entries = coalesce(r.kept_entries, p_entries)
  where r.id = p_release_id and r.status = 'delivered' and r.cleanup_claimed_at is not null and r.cleaned_at is null
  returning r.tenant_id, r.number into v_tenant_id, v_number;
  if not found then
    return false;
  end if;
  with older as materialized (
    select r.id from cms.releases r
    where r.tenant_id = v_tenant_id and r.number < v_number and r.kept_entries is not null
    order by r.id
    for no key update
  )
  update cms.releases r set kept_entries = null from older o where r.id = o.id;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. What a check may know of the delivered release before p_release_id, asked when the functions
-- below give no path for it. No row: there is none, p_release_id is the tenant's first. Otherwise:
--   release_number  the release before it
--   entries         what was kept of it; null when its bundle is gone, or going, and nothing was kept
--   withdrawals     { "<site id>": { "withdrawals": [...], "withdrawn": [...] } }: the withdrawal
--                   checks p_release_id's own deliveries stored when they were first made (§7.4), and
--                   the entries each site was already shown without
create function api.worker_previous_entries(p_release_id uuid)
returns table (release_number int, entries jsonb, withdrawals jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.number, p.kept_entries,
         coalesce((select pg_catalog.jsonb_object_agg(sd.site_id, pg_catalog.jsonb_build_object(
                            'withdrawals', sd.last_error -> 'withdrawals',
                            'withdrawn', case when pg_catalog.jsonb_typeof(sd.last_error -> 'withdrawn') = 'array'
                                              then sd.last_error -> 'withdrawn' else '[]'::jsonb end))
                   from cms.site_deliveries sd
                   where sd.release_id = l.id and sd.tenant_id = l.tenant_id
                     and pg_catalog.jsonb_typeof(sd.last_error -> 'withdrawals') = 'array'), '{}'::jsonb)
  from cms.releases l
  cross join lateral (
    select r.number, r.kept_entries from cms.releases r
    where r.tenant_id = l.tenant_id and r.status = 'delivered' and r.number < l.number
    order by r.number desc limit 1
  ) as p
  where l.id = p_release_id;
$$;

-- The three functions that name the bundle of the release before, as they were, but with no path for
-- one that is deleted, claimed for deletion, or whose entries were kept (a deletion that failed half
-- way may have taken the bundle). By today's rule that release is none of these, so nothing changes.

-- As in 20261105130000_withdrawal_safety.sql.
create or replace function api.worker_deliveries_to_retry(p_now timestamptz)
returns table (release_id uuid, tenant_id uuid, tenant_slug text, release_number int, bundle_path text,
               previous_bundle_path text, site_id uuid, notify_status text, notify_attempts int,
               live_status text, requests jsonb, notify_release_number int, withdrawal jsonb)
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
  with latest as (
    select distinct on (r.tenant_id) r.id, r.tenant_id, r.number, r.bundle_path, r.delivered_at
    from cms.releases r
    join cms.tenants t on t.id = r.tenant_id and t.status = 'active'
    where r.status = 'delivered'
    order by r.tenant_id, r.number desc
  )
  -- The latest delivered release: as in 20261104180000_withdrawal_confirmation.sql, but a pending
  -- delivery whose next attempt is still to come is left to its run.
  select l.id, l.tenant_id, t.slug, l.number, l.bundle_path,
         (select case when p.cleaned_at is null and p.cleanup_claimed_at is null and p.kept_entries is null then p.bundle_path end
          from cms.releases p
          where p.tenant_id = l.tenant_id and p.status = 'delivered' and p.number < l.number
          order by p.number desc limit 1),
         s.id,
         coalesce(sd.notify_status, 'pending'),
         coalesce(sd.notify_attempts, 0),
         coalesce(sd.live_status, 'pending'),
         coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                            'id', pr.id, 'entry_id', pr.entry_id, 'action', pr.action,
                            'was_delivered', api.worker_entry_was_delivered(l.id, pr.entry_id))
                          order by pr.requested_at, pr.id)
                   from cms.publish_requests pr
                   where pr.tenant_id = l.tenant_id and pr.release_id = l.id), '[]'::jsonb),
         l.number,
         null::jsonb
  from latest l
  join cms.tenants t on t.id = l.tenant_id
  join cms.sites s on s.tenant_id = l.tenant_id and s.active
  left join cms.site_deliveries sd on sd.tenant_id = l.tenant_id and sd.release_id = l.id and sd.site_id = s.id
  where (sd.release_id is null and l.delivered_at < p_now - interval '5 minutes')
     or (sd.notify_status = 'failed' and sd.next_attempt_at <= p_now)
     or (sd.release_id is not null and sd.notify_status not in ('ok', 'failed')
         and (sd.next_attempt_at is null or sd.next_attempt_at <= p_now)
         and (sd.first_failed_at is null or p_now < sd.first_failed_at + interval '24 hours'))
     or (sd.notify_status = 'ok' and sd.live_status = 'pending'
         and sd.notified_at < p_now - interval '5 minutes'
         and (sd.first_failed_at is null or p_now < sd.first_failed_at + interval '24 hours'
              or sd.notified_at < sd.first_failed_at + interval '24 hours'))
     or (sd.notify_status = 'ok' and sd.live_status = 'not_confirmed' and sd.next_attempt_at <= p_now)
  union all
  -- An older (superseded) release's withdrawals that a site has not confirmed (W1).
  select d.id, d.tenant_id, t.slug, d.number, null::text, null::text, s.id,
         sd.notify_status, sd.notify_attempts, sd.live_status, '[]'::jsonb,
         l.number,
         pg_catalog.jsonb_build_object(
           'pending', pend.list,
           'withdrawn', case when pg_catalog.jsonb_typeof(sd.last_error -> 'withdrawn') = 'array'
                             then sd.last_error -> 'withdrawn' else '[]'::jsonb end,
           'others', coalesce(sd.last_error -> 'withdrawals_others' = 'true'::jsonb, false),
           'alerted', sd.last_error ? 'withdrawal_alerted',
           'hourOver', coalesce(d.delivered_at <= p_now - interval '1 hour', false),
           'expired', coalesce(sd.first_failed_at <= p_now - case when sd.live_status = 'pending' then interval '24 hours'
                                                                  else interval '25 hours' end, false))
  from latest l
  join cms.tenants t on t.id = l.tenant_id
  join cms.releases d on d.tenant_id = l.tenant_id and d.status = 'delivered' and d.number < l.number
  join cms.site_deliveries sd on sd.tenant_id = d.tenant_id and sd.release_id = d.id
  join cms.sites s on s.tenant_id = sd.tenant_id and s.id = sd.site_id and s.active
  cross join lateral (
    -- The stored withdrawals whose entry's latest committed request is still D's unpublish; one
    -- with no checks only until its alert, as it cannot pass.
    select pg_catalog.jsonb_agg(x.w order by x.ord) as list
    from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(sd.last_error -> 'withdrawals') = 'array'
                                              then sd.last_error -> 'withdrawals' else '[]'::jsonb end)
         with ordinality as x (w, ord)
    where exists (select 1
                  from (select pr.action, pr.release_id from cms.publish_requests pr
                        where pr.tenant_id = d.tenant_id and pr.entry_id::text = x.w ->> 'entryId'
                          and pr.status = 'committed'
                        order by pr.requested_at desc, pr.id desc limit 1) as lr
                  where lr.action = 'unpublish' and lr.release_id = d.id)
      and not (x.w ? 'unchecked' and sd.last_error ? 'withdrawal_alerted')
  ) as pend
  where sd.live_status <> 'ok'
    and sd.next_attempt_at is not null
    and pg_catalog.jsonb_typeof(sd.last_error -> 'withdrawals') = 'array'
    and pend.list is not null
    and (sd.next_attempt_at <= p_now
         or (d.delivered_at <= p_now - interval '1 hour' and not (sd.last_error ? 'withdrawal_alerted')))
  order by 2, 4, 7;
end;
$$;

-- As in 20261204120000_entry_checks_claim_once.sql; api.worker_claim_entry_checks returns its rows.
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
         (select case when p.cleaned_at is null and p.cleanup_claimed_at is null and p.kept_entries is null then p.bundle_path end
          from cms.releases p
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

-- As in 20261220110000_site_proofs.sql.
create or replace function api.worker_claim_proofs(p_now timestamptz, p_limit int default 10)
returns table (kind text, tenant_id uuid, tenant_slug text, site_id uuid, entry_id uuid, type text, release_id uuid,
               release_number int, expect text, content_hash text, absent_checks jsonb, order_version int, pages jsonb,
               attempts int, claimed_at timestamptz, current_release_id uuid, current_release_number int,
               bundle_path text, previous_bundle_path text)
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
  -- The usual minute: nothing is pending, and nothing more is read.
  if not exists (select 1 from cms.site_entry_proofs x where x.status = 'pending')
     and not exists (select 1 from cms.site_order_proofs x where x.status = 'pending') then
    return;
  end if;

  return query
  with serving as materialized (
    select t.id as tenant_id, t.slug, s.id as site_id, l.id as release_id, l.number, l.bundle_path, p.bundle_path as previous_bundle_path,
           (d.live_status = 'pending' or (d.live_status = 'not_confirmed' and d.next_attempt_at is not null)) as delivery_checks
    from cms.tenants t
    join cms.sites s on s.tenant_id = t.id and s.active
    cross join lateral (
      select r.id, r.number, r.bundle_path from cms.releases r
      where r.tenant_id = t.id and r.status = 'delivered' order by r.number desc limit 1
    ) as l
    left join lateral (
      select case when r.cleaned_at is null and r.cleanup_claimed_at is null and r.kept_entries is null then r.bundle_path end as bundle_path
      from cms.releases r
      where r.tenant_id = t.id and r.status = 'delivered' and r.number < l.number order by r.number desc limit 1
    ) as p on true
    join cms.site_deliveries d on d.tenant_id = t.id and d.release_id = l.id and d.site_id = s.id and d.notify_status = 'ok'
    where t.status = 'active'
  ), due_orders as (
    select x.site_id, x.type
    from cms.site_order_proofs x
    join serving v on v.site_id = x.site_id
    where x.status = 'pending'
      and (x.next_attempt_at is null or x.next_attempt_at <= p_now)
      and (x.claimed_at is null or x.claimed_at <= pg_catalog.now() - interval '420 seconds')
    order by x.next_attempt_at nulls first, x.site_id, x.type
    limit (p_limit + 1) / 2
    for update of x skip locked
  ), claimed_orders as (
    update cms.site_order_proofs x
    set claimed_at = v_token
    from due_orders k
    where x.site_id = k.site_id and x.type = k.type
    returning x.*
  ), ranked as (
    select x.site_id, x.entry_id,
           pg_catalog.row_number() over (partition by x.site_id order by x.next_attempt_at nulls first, x.entry_id) as place
    from cms.site_entry_proofs x
    join serving v on v.site_id = x.site_id
    where x.status = 'pending'
      and (x.next_attempt_at is null or x.next_attempt_at <= p_now)
      and (x.claimed_at is null or x.claimed_at <= pg_catalog.now() - interval '420 seconds')
      and not (v.delivery_checks and x.release_id = v.release_id
               and exists (select 1 from cms.publish_requests q
                           where q.tenant_id = x.tenant_id and q.entry_id = x.entry_id and q.release_id = x.release_id))
  ), due_entries as (
    -- The conditions again, on the row itself: one claimed or settled since `ranked` read it is
    -- re-read under its lock and left out.
    select x.site_id, x.entry_id
    from cms.site_entry_proofs x
    join ranked k on k.site_id = x.site_id and k.entry_id = x.entry_id
    where x.status = 'pending'
      and (x.next_attempt_at is null or x.next_attempt_at <= p_now)
      and (x.claimed_at is null or x.claimed_at <= pg_catalog.now() - interval '420 seconds')
    order by k.place, x.site_id, x.entry_id
    limit (select greatest(p_limit - pg_catalog.count(*), 0) from claimed_orders)
    for update of x skip locked
  ), claimed_entries as (
    update cms.site_entry_proofs x
    set claimed_at = v_token
    from due_entries k
    where x.site_id = k.site_id and x.entry_id = k.entry_id
    returning x.*
  )
  select 'order'::text, x.tenant_id, v.slug, x.site_id, null::uuid, x.type, x.release_id, x.release_number, null::text,
         null::text, null::jsonb, x.order_version, x.pages, x.attempts, v_token, v.release_id, v.number, v.bundle_path,
         v.previous_bundle_path
  from claimed_orders x join serving v on v.site_id = x.site_id
  union all
  select 'entry'::text, x.tenant_id, v.slug, x.site_id, x.entry_id, null::text, x.release_id, x.release_number, x.expect,
         x.content_hash, x.absent_checks, null::int, null::jsonb, x.attempts, v_token, v.release_id, v.number, v.bundle_path,
         v.previous_bundle_path
  from claimed_entries x join serving v on v.site_id = x.site_id
  order by 4, 1, 5, 6;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. The alert of §7.4: a site that has not confirmed a withdrawing release an hour after it. While
-- that release is the tenant's latest, only the listing for a housekeeping release named such sites
-- (api.worker_tenants_to_release and its v2), so a tenant that is not listed (`housekeeping_off`, or a
-- failed build waiting for its next attempt) had no alert. Once a newer release supersedes it, the
-- withdrawal's own checks raise it (api.worker_deliveries_to_retry, `hourOver`), as before. The sweep
-- asks this first and marks what it raised, so neither of the two names it again.

-- Every active tenant whose latest delivered release withdrew something (an unpublish, or a file the
-- release before it had) at least an hour before p_now, with the active sites whose delivery of it is
-- unsettled and not alerted for: the listing's own conditions and its columns' names. It lists no
-- tenant for a build. One condition is narrower than the listing's: a site with no record of the
-- release counts only if an earlier release reached it. Without housekeeping a withdrawing release can
-- stay the latest for weeks, and a site connected then never held what was withdrawn.
-- 22023 when p_now is null.
create function api.worker_unconfirmed_withdrawals(p_now timestamptz)
returns table (tenant_id uuid, unconfirmed_release_id uuid, unconfirmed_release_number int, unconfirmed_site_ids uuid[])
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode = 'force_generic_plan'
as $$
#variable_conflict use_column
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  return query
  select t.id, d.id, d.number, u.site_ids
  from cms.tenants t
  cross join lateral (
    select r.id, r.number, r.delivered_at, r.public_assets from cms.releases r
    where r.tenant_id = t.id and r.status = 'delivered'
    order by r.number desc limit 1
  ) as d
  cross join lateral (
    select r.public_assets from cms.releases r
    where r.tenant_id = t.id and r.status = 'delivered' and r.number < d.number
    order by r.number desc limit 1
  ) as p
  cross join lateral (
    select pg_catalog.array_agg(s.id order by s.id) as site_ids
    from cms.sites s
    left join cms.site_deliveries sd on sd.tenant_id = s.tenant_id and sd.release_id = d.id and sd.site_id = s.id
    where s.tenant_id = t.id and s.active
      and not coalesce(sd.last_error ? 'withdrawal_alerted', false)
      and case
            when sd.release_id is null then exists (
              select 1 from cms.site_deliveries x
              join cms.releases o on o.tenant_id = x.tenant_id and o.id = x.release_id
              where x.site_id = s.id and x.tenant_id = s.tenant_id and o.number < d.number)
            else (sd.live_status <> 'ok' and sd.next_attempt_at is not null)
                 or (sd.live_status = 'pending' and sd.notify_status <> 'failed')
          end
  ) as u
  where t.status = 'active'
    and d.delivered_at <= p_now - interval '1 hour'
    and u.site_ids is not null
    and (exists (select 1 from cms.publish_requests q
                 where q.tenant_id = t.id and q.release_id = d.id and q.action = 'unpublish')
         or not (coalesce(p.public_assets, '{}') <@ coalesce(d.public_assets, '{}')))
  order by t.id;
end;
$$;

-- Marks on a delivery that the alert was raised (`withdrawal_alerted`, which every reader knows).
-- Until now only a delivery that had a row could be marked, and the housekeeping release ended the
-- matter. So: a site with no record of the release gets one, pending and untried, and the sweep still
-- delivers to it. And a delivery that stored no withdrawal state (no run got that far) gets one that
-- says nothing was checked, so that the editor reads that the withdrawal isn't confirmed
-- (api.publication_status) and not that the site is still being waited for; the next run that misses
-- replaces it. A delivery live ok meanwhile is left alone. Returns whether the mark is there.
--   22023  a null argument    not_found  no such delivered release    forbidden  another tenant's site
create function api.worker_mark_withdrawal_alerted(p_release_id uuid, p_site_id uuid, p_now timestamptz)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_mark jsonb;
  v_unchecked jsonb;
begin
  if p_release_id is null or p_site_id is null or p_now is null then
    raise exception 'p_release_id, p_site_id and p_now are required' using errcode = '22023';
  end if;
  select r.tenant_id into v_tenant_id from cms.releases r where r.id = p_release_id and r.status = 'delivered';
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not exists (select 1 from cms.sites s where s.tenant_id = v_tenant_id and s.id = p_site_id) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  v_mark := pg_catalog.jsonb_build_object('withdrawal_alerted', p_now);
  -- The entries whose last request in the release is an unpublish, as the worker stores them
  -- (deliver.ts, StoredWithdrawal); nothing when the release only dropped files.
  select pg_catalog.jsonb_build_object('withdrawals', pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'entryId', e.entry_id, 'requestIds', e.ids, 'checks', '[]'::jsonb, 'ownPath', null, 'unchecked', true) order by e.entry_id))
  into v_unchecked
  from (select q.entry_id, pg_catalog.jsonb_agg(q.id order by q.requested_at, q.id) as ids,
               (pg_catalog.array_agg(q.action order by q.requested_at desc, q.id desc))[1] as last_action
        from cms.publish_requests q
        where q.tenant_id = v_tenant_id and q.release_id = p_release_id
        group by q.entry_id) as e
  where e.last_action = 'unpublish'
  having pg_catalog.count(*) > 0;

  insert into cms.site_deliveries as sd (release_id, site_id, tenant_id, last_error)
  values (p_release_id, p_site_id, v_tenant_id, coalesce(v_unchecked, '{}'::jsonb) || v_mark)
  on conflict (release_id, site_id) do update
  set last_error = coalesce(v_unchecked, '{}'::jsonb)
                   || case when pg_catalog.jsonb_typeof(sd.last_error) = 'object' then sd.last_error else '{}'::jsonb end
                   || v_mark
  where sd.live_status <> 'ok';
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: service_role only (PUBLIC has no EXECUTE through the global default privileges).
revoke all on function private.release_expiry(timestamptz), api.worker_release_expiry_preview(timestamptz),
  api.worker_claim_release_cleanup_v2(timestamptz, int), api.worker_mark_expiry_alerted(uuid, uuid[]),
  api.worker_keep_release_entries(uuid, jsonb), api.worker_previous_entries(uuid),
  api.worker_unconfirmed_withdrawals(timestamptz), api.worker_mark_withdrawal_alerted(uuid, uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function private.release_expiry(timestamptz), api.worker_release_expiry_preview(timestamptz),
  api.worker_claim_release_cleanup_v2(timestamptz, int), api.worker_mark_expiry_alerted(uuid, uuid[]),
  api.worker_keep_release_entries(uuid, jsonb), api.worker_previous_entries(uuid),
  api.worker_unconfirmed_withdrawals(timestamptz), api.worker_mark_withdrawal_alerted(uuid, uuid, timestamptz)
  to service_role;
