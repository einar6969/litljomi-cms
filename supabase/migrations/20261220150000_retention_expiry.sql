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
--      kept_entries (what is kept of a deleted bundle, below), and an index of the releases whose
--      files are not deleted yet.
--   2. api.worker_release_expiry(p_now): both rules, for every release that is still public. The
--      preview and the claim read this one function, so what is measured is what would be claimed.
--   3. api.worker_release_expiry_preview(p_now): read-only. What the new rule names for every tenant,
--      whatever the switch.
--      cms.release_expiries (new tenant table) and api.worker_record_release_expiry(p_now): what the
--      preview named, once per release, when it first did. The evidence of the dry run: stage 3b is
--      asked for on what these rows show against the other tables (the plan, section 8).
--   4. api.worker_claim_release_cleanup_v2(p_now, p_limit): api.worker_claim_release_cleanup
--      (20261103200000_retention.sql, which stays as it is) with the new rule for a switched tenant.
--   5. api.worker_mark_expiry_alerted, api.worker_keep_release_entries: what the sweep records on a
--      release it has claimed, before it deletes anything.
--   6. api.worker_previous_entries: what is known of the release before one, when its bundle can't be
--      read any more.
--      An entry deleted for good leaves what was kept too (a trigger on its tombstone).
--   7. api.worker_unconfirmed_withdrawals and api.worker_mark_withdrawal_alerted: the alert of §7.4,
--      an hour after a withdrawing release, for every tenant and whatever its switches. And
--      api.worker_record_delivery, replaced in place with one condition wider: the checks a run stores
--      replace a state that says only that nothing was checked, which is what the mark may have left.
--
-- **What is kept of a deleted bundle** (6). Until now the release before the latest was never deleted,
-- and three checks read its bundle: a retry of the latest release, the checks of entries published
-- before their site, and the proofs. Not for a withdrawal only: a module may ask where a published
-- entry was listed before (it left a page), so such a check made without the previous release would
-- prove less than it says. A module's checks see an entry's id, slug and sortAt and nothing else, so
-- that is what the sweep stores, per type and in the bundle's order, just before it deletes the
-- bundle of the release before the latest. At most one release of a tenant holds it.
--
-- **The functions that name that bundle are left as they are** (api.worker_deliveries_to_retry,
-- api.worker_entry_check_candidates, api.worker_claim_proofs): they give its path also once it is
-- deleted. New code fails to read it and asks what was kept. Code that knows nothing of this, after a
-- rollback, fails to read it and confirms nothing. Given no path instead, it would take the release
-- for a tenant's first and confirm with a check missing (decision 107, point 4).
--
-- **What a sweep reads is bounded** by what is still public, a few releases a tenant, and not by how
-- many there ever were: a release whose files are gone protects nothing and is not read.
--
-- **Locks.** The claim takes today's, in today's order: every building release, then the claimed
-- releases (SKIP LOCKED), then their files, now in id order, as a commit, a settling, the trash and a
-- purge lock a tenant's files (the review of #241). Then, which today's does not, the building releases
-- again. A build may begin while the claim waits for a file: it records the file, is told that it is
-- public and that nobody is deleting it, and relies on it. So the claim writes nothing until it has
-- every lock: the files', then the tenants' FOR KEY SHARE, which only a beginning build conflicts with
-- (worker_begin_release holds its tenant FOR UPDATE, and waits for nothing the claim holds), then the
-- building releases'. A build that began before is therefore seen here: what it has recorded stays, and
-- if it records later it waits for this claim and is told that the file is being deleted. One that
-- begins after waits for this claim, and is told the same. The claim and its files are then written in
-- one update, which waits for nobody. One claim runs at a time (a lock tried, never waited for), since
-- two of them could otherwise each wait for what the other holds.
-- worker_keep_release_entries locks in id order; nothing else here writes more than one row that
-- another writer also locks.
--
-- **Deploy order and compatibility.** This migration first, then the code. Code that knows none of
-- this goes on calling today's claim, which is untouched. New code on a database without it falls back
-- to today's functions.
--
-- Additive and forward-only: one new table, two nullable columns, one index, a trigger, new functions,
-- and one function replaced with the same signature, result and grants. Every function is SECURITY
-- INVOKER with search_path = '' and schema-qualified names, for service_role only (the trigger's is
-- in private, granted to nobody). Errors follow decision 3.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The columns.
alter table cms.releases
  add column expiry_alerted_sites uuid[],
  -- { "<type>": [{ "id", "slug", "sortAt" }, …] }, in the bundle's order.
  add column kept_entries jsonb constraint releases_kept_entries_object
    check (kept_entries is null or pg_catalog.jsonb_typeof(kept_entries) = 'object');

grant update (expiry_alerted_sites, kept_entries) on cms.releases to service_role;

-- The releases still public: few, however many there have been.
create index releases_public_idx on cms.releases (tenant_id, number) where cleaned_at is null;

-- ---------------------------------------------------------------------------
-- 2. Both rules. One row per release whose files are not deleted and that is not building:
--   today      today's rule names it: the second newer delivered release is an hour old (§7.2)
--   due        the new rule: 'settled' or 'deadline'; null while it is not expired
--   unsettled  at the deadline: the active sites with no `ok` for any newer release, in id order
--   successor_number, successor_delivered_at   the next newer delivered release; null when there is none
--   previous   it is the delivered release just before the tenant's latest
--   public_assets   the files it refers to, as recorded
-- plpgsql with a generic plan, because the sweep asks twice a minute and a SQL function with a SET
-- clause is planned again at every call (20261204120000_entry_checks_claim_once.sql).
create function api.worker_release_expiry(p_now timestamptz)
returns table (release_id uuid, tenant_id uuid, number int, today boolean, due text, unsettled uuid[], successor_number int,
               successor_delivered_at timestamptz, previous boolean, public_assets uuid[])
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode = 'force_generic_plan'
as $$
#variable_conflict use_column
begin
  return query
  select r.id, r.tenant_id, r.number,
         coalesce(second.delivered_at <= p_now - interval '1 hour', false),
         case
           when successor.delivered_at <= p_now - interval '1 hour' and w.sites is null then 'settled'
           when successor.delivered_at <= p_now - interval '2 hours' then 'deadline'
         end,
         case when successor.delivered_at <= p_now - interval '2 hours' then w.sites end,
         successor.number, successor.delivered_at,
         r.status = 'delivered' and successor.number is not null and second.number is null,
         r.public_assets
  from cms.releases r
  left join lateral (
    select d.number, d.delivered_at from cms.releases d
    where d.tenant_id = r.tenant_id and d.status = 'delivered' and d.number > r.number
    order by d.number limit 1
  ) as successor on true
  left join lateral (
    select d.number, d.delivered_at from cms.releases d
    where d.tenant_id = r.tenant_id and d.status = 'delivered' and d.number > successor.number
    order by d.number limit 1
  ) as second on true
  left join lateral (
    select pg_catalog.array_agg(s.id order by s.id) as sites
    from cms.sites s
    where s.tenant_id = r.tenant_id and s.active
      -- The newest first, release by release (the limits keep the planner to it): nearly always the
      -- latest settles it, and no release older than this one is read.
      and (select n.number
           from cms.releases n
           cross join lateral (
             select 1 from cms.site_deliveries sd
             where sd.release_id = n.id and sd.site_id = s.id and sd.live_status = 'ok' limit 1
           ) as ok
           where n.tenant_id = r.tenant_id and n.status = 'delivered' and n.number > r.number
           order by n.number desc limit 1) is null
  ) as w on successor.number is not null
  where r.cleaned_at is null and r.status <> 'building';
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The preview: what the new rule names now, of every tenant, whatever its switch. Never anything
-- whose files are gone already. Columns:
--   reason              'settled' or 'deadline'
--   unsettled_site_ids  at the deadline, the sites it would be deleted without (never null)
--   asset_ids           the files it would delete with the bundle, in id order: those of the release
--                       that no release unexpired by the new rule refers to (never null)
--   today               whether today's rule names it too
-- 22023 when p_now is null.
create function api.worker_release_expiry_preview(p_now timestamptz)
returns table (release_id uuid, tenant_id uuid, tenant_slug text, release_number int, successor_number int,
               successor_delivered_at timestamptz, reason text, unsettled_site_ids uuid[], asset_ids uuid[], today boolean)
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
    select * from api.worker_release_expiry(p_now)
  ), public_files as materialized (
    -- What the unexpired releases refer to, the building ones (which have no row in `expiry`) too.
    select distinct k.tenant_id, u as asset_id
    from cms.releases k
    left join expiry x on x.release_id = k.id
    cross join lateral pg_catalog.unnest(k.public_assets) as u
    where k.cleaned_at is null and x.due is null
  )
  select x.release_id, x.tenant_id, t.slug, x.number, x.successor_number, x.successor_delivered_at, x.due,
         coalesce(x.unsettled, '{}'),
         coalesce((select pg_catalog.array_agg(distinct u order by u)
                   from pg_catalog.unnest(x.public_assets) as u
                   where not exists (select 1 from public_files f where f.tenant_id = x.tenant_id and f.asset_id = u)), '{}'),
         x.today
  from expiry x
  join cms.tenants t on t.id = x.tenant_id
  where x.due is not null
  order by x.tenant_id, x.number;
end;
$$;

-- What the preview named, once per release, at the moment it first did. The worker adds a row and
-- nobody changes or deletes one, so the dry run can be judged afterwards from the tables alone. It
-- goes on once the switch is on: then it says when each release fell due, beside releases.cleaned_at.
-- Nothing an editor has reads it, so `authenticated` has nothing on it.
create table cms.release_expiries (
  release_id uuid primary key,
  tenant_id uuid not null,
  release_number int not null,
  successor_number int not null,
  successor_delivered_at timestamptz not null,
  -- The clock the rule was read at (the sweep's), and the database's own when the row was written.
  named_at timestamptz not null,
  created_at timestamptz not null default now(),
  reason text not null constraint release_expiries_reason_known check (reason in ('settled', 'deadline')),
  unsettled_site_ids uuid[] not null,
  asset_ids uuid[] not null,
  foreign key (tenant_id, release_id) references cms.releases (tenant_id, id)
);
alter table cms.release_expiries enable row level security;
revoke all on cms.release_expiries from public, anon, authenticated, service_role;
grant select, insert on cms.release_expiries to service_role;

-- Records what the preview names for the first time, and returns those rows; nothing on every later
-- call. Rows are written in key order, so two sweeps at once wait for each other and record once.
create function api.worker_record_release_expiry(p_now timestamptz)
returns table (release_id uuid, tenant_id uuid, tenant_slug text, release_number int, successor_number int,
               successor_delivered_at timestamptz, reason text, unsettled_site_ids uuid[], asset_ids uuid[], today boolean)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  with named as materialized (
    select p.* from api.worker_release_expiry_preview(p_now) p
    where not exists (select 1 from cms.release_expiries e where e.release_id = p.release_id)
  ), recorded as (
    insert into cms.release_expiries (release_id, tenant_id, release_number, successor_number, successor_delivered_at, named_at,
                                      reason, unsettled_site_ids, asset_ids)
    select n.release_id, n.tenant_id, n.release_number, n.successor_number, n.successor_delivered_at, p_now,
           n.reason, n.unsettled_site_ids, n.asset_ids
    from named n
    order by n.release_id
    on conflict (release_id) do nothing
    returning release_id
  )
  select n.* from named n join recorded r on r.release_id = n.release_id
  order by n.tenant_id, n.release_number;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The claim. As api.worker_claim_release_cleanup, whose header and comments hold here too, with
-- the rule chosen per tenant. With no switch row it claims and returns exactly what that one does;
-- whoever changes one changes the other, until the old one has no caller left. Two columns are added,
-- and both speak on the bundle's row only:
--   unsettled_site_ids  claimed at the deadline: the sites still to alert for (null when there are none)
--   keep_entries        the release before the tenant's latest, whose entries the sweep keeps
--                       (worker_keep_release_entries) before it deletes the bundle, unless an earlier
--                       claim did. Never so by today's rule, which keeps that release.
-- One thing is read less: a release whose files are gone protects no file. Today's claim passes over
-- it for another reason, that it has expired.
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
  v_files uuid[];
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

  -- Another claim is running: the next sweep takes what it leaves.
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('cms.releases:cleanup', 0)) then
    return;
  end if;

  -- Serializes with worker_record_release_media: every building release is locked before anything it
  -- references is read.
  perform 1 from cms.releases b where b.status = 'building' order by b.id for update;

  with switched as materialized (
    select t.id, api.worker_feature_enabled('retention_expiry', t.id) as is_on from cms.tenants t
  )
  select pg_catalog.array_agg(x.release_id),
         pg_catalog.array_agg(x.release_id) filter (where s.is_on and x.previous),
         pg_catalog.jsonb_object_agg(x.release_id, pg_catalog.to_jsonb(x.unsettled)) filter (where s.is_on and x.due = 'deadline')
  into v_expired, v_previous, v_unsettled
  from api.worker_release_expiry(p_now) x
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

  -- The files that may go: of the claimed releases, and referred to by no release that stays. Locked in
  -- id order before anything is written, and every one: a file without a public path now may be given
  -- one by a build before the update below, which must not be the first to lock it.
  select pg_catalog.array_agg(distinct u) into v_files
  from cms.releases r
  cross join lateral pg_catalog.unnest(r.public_assets) as u
  where r.id = any (v_claimed)
    and not exists (select 1 from cms.releases k
                    where k.tenant_id = r.tenant_id and k.cleaned_at is null
                      and not (k.id = any (v_expired)) and u = any (k.public_assets));
  perform 1 from cms.assets a where a.id = any (v_files) order by a.id for no key update;

  -- From here on no build of these tenants can begin, and those made while this waited are seen (see
  -- the header): what they refer to stays. The releases are written once: a second update of a row this
  -- transaction has written would check its foreign key again.
  perform 1 from cms.tenants t
  where t.id in (select r.tenant_id from cms.releases r where r.id = any (v_claimed))
  order by t.id
  for key share;
  perform 1 from cms.releases b where b.status = 'building' order by b.id for update;
  update cms.releases r
  set cleanup_claimed_at = pg_catalog.now(),
      cleanup_assets = coalesce((select pg_catalog.array_agg(distinct u order by u)
                                 from pg_catalog.unnest(r.public_assets) as u
                                 where u = any (v_files)
                                   and not exists (select 1 from cms.releases k
                                                   where k.tenant_id = r.tenant_id
                                                     and k.cleaned_at is null
                                                     and not (k.id = any (v_expired))
                                                     and u = any (k.public_assets))), '{}')
  where r.id = any (v_claimed);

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
         r.id = any (coalesce(v_previous, '{}')) and r.kept_entries is null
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
-- 6. What a check may know of the delivered release before p_release_id. No row: there is none,
-- p_release_id is the tenant's first. Otherwise:
--   release_number  the release before it
--   bundle_path     its bundle; null once that is deleted, claimed for deletion, or its entries were
--                   kept (a deletion that failed half way may have taken it)
--   entries         what was kept of it; with neither, nothing is known of it any more
--   withdrawals     { "<site id>": { "withdrawals": [...], "withdrawn": [...] } }: the withdrawal
--                   checks p_release_id's own deliveries stored when they were first made (§7.4), and
--                   the entries each site was already shown without
create function api.worker_previous_entries(p_release_id uuid)
returns table (release_number int, bundle_path text, entries jsonb, withdrawals jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.number, case when p.cleaned_at is null and p.cleanup_claimed_at is null and p.kept_entries is null then p.bundle_path end,
         p.kept_entries,
         coalesce((select pg_catalog.jsonb_object_agg(sd.site_id, pg_catalog.jsonb_build_object(
                            'withdrawals', sd.last_error -> 'withdrawals',
                            'withdrawn', case when pg_catalog.jsonb_typeof(sd.last_error -> 'withdrawn') = 'array'
                                              then sd.last_error -> 'withdrawn' else '[]'::jsonb end))
                   from cms.site_deliveries sd
                   where sd.release_id = l.id and sd.tenant_id = l.tenant_id
                     and pg_catalog.jsonb_typeof(sd.last_error -> 'withdrawals') = 'array'), '{}'::jsonb)
  from cms.releases l
  cross join lateral (
    select r.number, r.bundle_path, r.cleaned_at, r.cleanup_claimed_at, r.kept_entries from cms.releases r
    where r.tenant_id = l.tenant_id and r.status = 'delivered' and r.number < l.number
    order by r.number desc limit 1
  ) as p
  where l.id = p_release_id;
$$;

-- An entry deleted for good leaves what was kept: its id, slug and date. With the tombstone, in the
-- purge's own transaction, whoever purges (the purge itself is untouched). By then the release that
-- held the entry is cleaned (private.purge_refusal), so nothing keeps it again. At most one row.
create function private.forget_kept_entry()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update cms.releases r
  set kept_entries = (
    select pg_catalog.jsonb_object_agg(k.type, coalesce((
             select pg_catalog.jsonb_agg(e.item order by e.ord)
             from pg_catalog.jsonb_array_elements(k.list) with ordinality as e (item, ord)
             where e.item ->> 'id' is distinct from new.id::text), '[]'::jsonb))
    from pg_catalog.jsonb_each(r.kept_entries) as k (type, list))
  where r.tenant_id = new.tenant_id and r.kept_entries is not null and r.kept_entries <> '{}'::jsonb;
  return null;
end;
$$;
create trigger purged_items_kept_entries
  after insert or update on cms.purged_items
  for each row when (new.kind = 'entry')
  execute function private.forget_kept_entry();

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
-- delivers to it. Only a site an earlier release reached, as above: for one connected since, the row
-- would pass for its first delivery, and an entry published before it would never be checked there. And a delivery that stored no withdrawal state (no run got that far) gets one that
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
  v_number int;
  v_mark jsonb;
  v_unchecked jsonb;
begin
  if p_release_id is null or p_site_id is null or p_now is null then
    raise exception 'p_release_id, p_site_id and p_now are required' using errcode = '22023';
  end if;
  select r.tenant_id, r.number into v_tenant_id, v_number from cms.releases r where r.id = p_release_id and r.status = 'delivered';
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
  select p_release_id, p_site_id, v_tenant_id, coalesce(v_unchecked, '{}'::jsonb) || v_mark
  where exists (select 1 from cms.site_deliveries x where x.site_id = p_site_id and x.release_id = p_release_id)
     or exists (select 1 from cms.site_deliveries x
                join cms.releases o on o.tenant_id = x.tenant_id and o.id = x.release_id
                where x.site_id = p_site_id and x.tenant_id = v_tenant_id and o.number < v_number)
  on conflict (release_id, site_id) do update
  set last_error = coalesce(v_unchecked, '{}'::jsonb)
                   || case when pg_catalog.jsonb_typeof(sd.last_error) = 'object' then sd.last_error else '{}'::jsonb end
                   || v_mark
  where sd.live_status <> 'ok';
  return found;
end;
$$;

-- As in 20261105130000_withdrawal_safety.sql, but for the condition marked below: a run's first record
-- of the withdrawals it can check (before its pointer poll and live window) was refused once the
-- delivery held any state, and so also where the mark above had left `unchecked`. A run killed after
-- that would have left a withdrawal that nothing could confirm any more.
create or replace function api.worker_record_delivery(p_release_id uuid, p_site_id uuid, p_notify_status text,
                                                      p_live_status text, p_error jsonb, p_now timestamptz)
returns table (notify_attempts int, next_attempt_at timestamptz, retries_exhausted boolean)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_tenant_id uuid;
  v_attempt int := case when p_notify_status is not null and p_notify_status <> 'pending' then 1 else 0 end;
  v_failed boolean := p_notify_status is not distinct from 'failed';
  v_missed boolean := p_live_status is not distinct from 'not_confirmed';
  v_row cms.site_deliveries;
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  select r.tenant_id into v_tenant_id from cms.releases r where r.id = p_release_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not exists (select 1 from cms.sites s where s.tenant_id = v_tenant_id and s.id = p_site_id) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  -- The withdrawal state, stored before the run's pointer poll and live window: a pending delivery
  -- whose first attempt is due once the run cannot be alive any more. A delivery that already has
  -- the state, or a record of its own, keeps them (a retry starts here too).
  if p_notify_status = 'pending' and p_live_status is null
     and pg_catalog.jsonb_typeof(p_error -> 'withdrawals') = 'array' then
    insert into cms.site_deliveries as sd (release_id, site_id, tenant_id, notify_status, notify_attempts, live_status,
                                           last_error, first_failed_at, next_attempt_at)
    values (p_release_id, p_site_id, v_tenant_id, 'pending', 0, 'pending', p_error, p_now, p_now + interval '5 minutes')
    on conflict (release_id, site_id) do update
    set last_error = case when pg_catalog.jsonb_typeof(sd.last_error) = 'object' then sd.last_error else '{}'::jsonb end || p_error,
        first_failed_at = coalesce(sd.first_failed_at, p_now),
        next_attempt_at = coalesce(sd.next_attempt_at, p_now + interval '5 minutes')
    where sd.live_status <> 'ok'
      and (not coalesce(sd.last_error ? 'withdrawals', false)
           -- Or a state that says only that nothing was checked: what this run can check replaces it.
           or (pg_catalog.jsonb_typeof(sd.last_error -> 'withdrawals') = 'array' and sd.last_error -> 'withdrawals' <> '[]'::jsonb
               and not exists (select 1 from pg_catalog.jsonb_array_elements(sd.last_error -> 'withdrawals') as w where not (w ? 'unchecked'))))
    returning sd.* into v_row;
    if not found then
      return;
    end if;
    return query select v_row.notify_attempts, v_row.next_attempt_at, false;
    return;
  end if;

  -- An annotation: neither status, p_error merged into an existing row's last_error.
  if p_notify_status is null and p_live_status is null then
    if p_error is null or pg_catalog.jsonb_typeof(p_error) <> 'object' then
      raise exception 'p_error must be an object when no status is recorded' using errcode = '22023';
    end if;
    update cms.site_deliveries as sd
    set last_error = case when pg_catalog.jsonb_typeof(sd.last_error) = 'object' then sd.last_error else '{}'::jsonb end || p_error
    where sd.release_id = p_release_id and sd.site_id = p_site_id
    returning sd.* into v_row;
    if not found then
      return;
    end if;
    return query
    select v_row.notify_attempts, v_row.next_attempt_at,
           (v_row.notify_status = 'failed' or v_row.live_status = 'not_confirmed') and v_row.next_attempt_at is null;
    return;
  end if;

  insert into cms.site_deliveries as sd (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at,
                                         live_status, live_confirmed_at, last_error, first_failed_at, next_attempt_at)
  values (p_release_id, p_site_id, v_tenant_id, coalesce(p_notify_status, 'pending'), v_attempt,
          case when p_notify_status = 'ok' then p_now end,
          coalesce(p_live_status, 'pending'),
          case when p_live_status = 'ok' then p_now end,
          p_error,
          case when v_failed or v_missed then p_now end,
          case when v_failed or v_missed then api.worker_next_attempt_at(p_now, greatest(v_attempt, 1), p_now) end)
  on conflict (release_id, site_id) do update
  set notify_status = coalesce(p_notify_status, sd.notify_status),
      notify_attempts = sd.notify_attempts + v_attempt,
      notified_at = case when p_notify_status = 'ok' then p_now else sd.notified_at end,
      live_status = coalesce(p_live_status, sd.live_status),
      live_confirmed_at = case when p_live_status = 'ok' then p_now else sd.live_confirmed_at end,
      -- The withdrawal state outlives every record but a live ok one (W1).
      last_error = case
                     when p_live_status = 'ok'
                          or pg_catalog.jsonb_typeof(sd.last_error) is distinct from 'object'
                          or (p_error is not null and pg_catalog.jsonb_typeof(p_error) <> 'object') then p_error
                     else (select nullif(coalesce(pg_catalog.jsonb_object_agg(k.key, sd.last_error -> k.key), '{}'::jsonb)
                                           || coalesce(p_error, '{}'::jsonb), '{}'::jsonb)
                           from pg_catalog.unnest(array['withdrawals', 'withdrawn', 'withdrawals_others', 'withdrawal_alerted']) as k (key)
                           where sd.last_error ? k.key)
                   end,
      first_failed_at = case
                          when v_failed or v_missed then coalesce(sd.first_failed_at, p_now)
                          -- A first run that passed: nothing failed, the bound was only held for it.
                          when p_live_status = 'ok' and sd.live_status = 'pending' and sd.notify_attempts <= 1 then null
                          else sd.first_failed_at
                        end,
      next_attempt_at = case
                          when v_failed or v_missed then
                            api.worker_next_attempt_at(coalesce(sd.first_failed_at, p_now),
                                                       greatest(sd.notify_attempts + v_attempt, 1), p_now)
                          when p_live_status is not null then null
                          when p_notify_status = 'ok' and sd.live_status = 'not_confirmed' then sd.next_attempt_at
                          -- Notified, with withdrawals to confirm: a run killed in the live window is retried.
                          when p_notify_status = 'ok' and sd.last_error ? 'withdrawals' then
                            least(p_now + interval '5 minutes', coalesce(sd.first_failed_at, p_now) + interval '24 hours')
                          when p_notify_status is not null then null
                          else sd.next_attempt_at
                        end
  returning sd.* into v_row;
  return query
  select v_row.notify_attempts, v_row.next_attempt_at,
         (v_row.notify_status = 'failed' or v_row.live_status = 'not_confirmed') and v_row.next_attempt_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: service_role only (PUBLIC has no EXECUTE through the global default privileges).
revoke all on function api.worker_release_expiry(timestamptz), api.worker_release_expiry_preview(timestamptz),
  api.worker_record_release_expiry(timestamptz),
  api.worker_claim_release_cleanup_v2(timestamptz, int), api.worker_mark_expiry_alerted(uuid, uuid[]),
  api.worker_keep_release_entries(uuid, jsonb), api.worker_previous_entries(uuid),
  api.worker_unconfirmed_withdrawals(timestamptz), api.worker_mark_withdrawal_alerted(uuid, uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function api.worker_release_expiry(timestamptz), api.worker_release_expiry_preview(timestamptz),
  api.worker_record_release_expiry(timestamptz),
  api.worker_claim_release_cleanup_v2(timestamptz, int), api.worker_mark_expiry_alerted(uuid, uuid[]),
  api.worker_keep_release_entries(uuid, jsonb), api.worker_previous_entries(uuid),
  api.worker_unconfirmed_withdrawals(timestamptz), api.worker_mark_withdrawal_alerted(uuid, uuid, timestamptz)
  to service_role;
