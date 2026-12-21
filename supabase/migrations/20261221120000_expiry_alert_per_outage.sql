-- One expiry alert per site per outage (Einar, 2026-12-21: "one expiry alert per site per outage, while
-- retaining individual expiration records internally"; decision 107, point 7; spec §7.2, §8.4). Generic,
-- every tenant; it acts only where the switch `retention_expiry` is on, since only there does the claim
-- name a release's unsettled sites (20261220150000_retention_expiry.sql).
--
-- Today the sweep raises `release.expired_unsettled` once for every release deleted at its two-hour
-- deadline and every site not confirmed on anything newer, then marks the release
-- (api.worker_mark_expiry_alerted). A site that is down while its tenant releases gets one email per
-- release replaced meanwhile.
--
-- An outage of site S begins after the newest release of its tenant that S confirmed (its delivery's
-- live_status 'ok') and ends when S confirms a newer one. A release deleted without S is marked for S only
-- while S has confirmed nothing newer than it, so a mark on that newest confirmed release or on any newer
-- one was made in the current outage, and a mark on an older one in an outage that has ended. api.worker_mark_expiry_alerted_v2(p_release_id,
-- p_site_ids) marks the release for every site given, as api.worker_mark_expiry_alerted does (every
-- individual record stays: the mark, and cms.release_expiries, which nothing here touches), and answers
-- per site which release of the same outage was alerted for already:
--   site_id                 one row per distinct site given, in id order
--   alerted_release_id,     the release of S's tenant numbered at or above S's newest confirmed release (or
--   alerted_release_number  any release, if S never confirmed one), other than p_release_id, that has S in
--                           expiry_alerted_sites, the lowest numbered; null when there is none, and then
--                           the caller raises the outage's one alert for S
-- A site is S's tenant's when the release is; a site of another tenant never confirmed this tenant's
-- releases and is answered as such.
--
-- Two calls at once (two sweeps, or two releases of one tenant claimed by one sweep) are taken one after
-- the other per site: a transaction-scoped advisory lock with two keys, (hashtext('cms.expiry_alert'),
-- hashtext(site id)), in site id order, before anything is read. Two-key locks are a key space apart from
-- the one-key locks of a type's order and of the release cleanup; the first key differs from the purge's
-- and the site checks'. Under it, the answer is read and the mark written in new statements, so a call
-- that waited sees the other's mark, and only the first of an outage answers null.
--
-- The mark is written before the alert is raised, so that no two alerts are sent for one outage; a worker
-- that stops between the two loses that one email (alert() records it in the audit log and sends it at
-- once after the mark). 22023 for a null argument or element; not_found for an unknown release, as the
-- first version.
--
-- Deploy order and compatibility. This migration first, then the code, which falls back to
-- api.worker_mark_expiry_alerted and one alert per release and site when this function is missing. The
-- deployed code keeps calling the first version, unchanged.
--
-- Additive and forward-only: one new function, service_role only, SECURITY INVOKER with search_path = ''
-- and schema-qualified names. No table, column or grant changes: service_role already reads releases,
-- sites and deliveries, and updates expiry_alerted_sites.

set local lock_timeout = '5s';

create function api.worker_mark_expiry_alerted_v2(p_release_id uuid, p_site_ids uuid[])
returns table (site_id uuid, alerted_release_id uuid, alerted_release_number int)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_tenant_id uuid;
  v_site uuid;
begin
  if p_release_id is null or p_site_ids is null or exists (select 1 from pg_catalog.unnest(p_site_ids) as u where u is null) then
    raise exception 'p_release_id and p_site_ids (without nulls) are required' using errcode = '22023';
  end if;
  select r.tenant_id into v_tenant_id from cms.releases r where r.id = p_release_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  for v_site in select distinct u from pg_catalog.unnest(p_site_ids) as u order by u loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('cms.expiry_alert'), pg_catalog.hashtext(v_site::text));
  end loop;

  -- The answer before this call's mark, so that a site already marked on this release counts only by
  -- another release.
  return query
  select s.u,
         a.id,
         a.number
  from (select distinct u from pg_catalog.unnest(p_site_ids) as u) as s
  left join lateral (
    select r.id, r.number
    from cms.releases r
    where r.tenant_id = v_tenant_id and r.id <> p_release_id
      and s.u = any (coalesce(r.expiry_alerted_sites, '{}'))
      and r.number >= coalesce((select pg_catalog.max(c.number)
                               from cms.site_deliveries d
                               join cms.releases c on c.tenant_id = d.tenant_id and c.id = d.release_id
                               where d.tenant_id = v_tenant_id and d.site_id = s.u and d.live_status = 'ok'), -1)
    order by r.number
    limit 1
  ) as a on true
  order by s.u;

  update cms.releases r
  set expiry_alerted_sites = (select pg_catalog.array_agg(distinct u order by u)
                              from pg_catalog.unnest(coalesce(r.expiry_alerted_sites, '{}') || p_site_ids) as u)
  where r.id = p_release_id;
end;
$$;

revoke all on function api.worker_mark_expiry_alerted_v2(uuid, uuid[]) from public, anon, authenticated;
grant execute on function api.worker_mark_expiry_alerted_v2(uuid, uuid[]) to service_role;
