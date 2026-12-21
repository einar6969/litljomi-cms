-- One expiry alert per site per outage (Einar, 2026-12-21: "one expiry alert per site per outage, while
-- retaining individual expiration records internally"; decision 107, point 7; spec §7.2, §8.4). Generic,
-- every tenant; it acts only where the switch `retention_expiry` is on, since only there does the claim
-- name a release's unsettled sites (20261220150000_retention_expiry.sql).
--
-- The sweep raises `release.expired_unsettled` for every release deleted at its two-hour deadline and
-- every site not confirmed on anything newer, then marks the release (api.worker_mark_expiry_alerted).
-- That stays as it is: every alert is recorded (the server log and the audit log), every release is
-- marked, and cms.release_expiries is untouched. What changes is the email. The alert's email goes out
-- once per incident (api.worker_claim_alert_email, for ever per key), and the worker now keys this alert's
-- incident by the site and its outage instead of the release and the site. So a site that is down while
-- its tenant releases gets one email for the outage, not one per release replaced meanwhile.
--
-- An outage of site S begins after the newest release of its tenant that S confirmed (its delivery's
-- live_status 'ok') and ends when S confirms a newer one. api.worker_sites_last_confirmed(p_site_ids)
-- names that release for each site: the outage's key, the same for every alert of one outage and new for
-- the next. A site that has confirmed nothing has no release (null): its outage lasts until it confirms
-- one.
--
-- Because the alert comes before the mark, as before, a worker that stops between the two leaves the
-- release claimed; the claim is taken again later, the alert raised again, and its email claimed already:
-- nothing is lost and nothing is sent twice. Two sweeps at once meet on the same email claim.
--
-- Deploy order and compatibility. This migration first, then the code, which keys the incident by the
-- release and the site, as before, when this function is missing or fails.
--
-- Additive and forward-only: one new function, read-only (stable), service_role only, SECURITY INVOKER
-- with search_path = '' and schema-qualified names. No table, column or grant changes: service_role
-- already reads sites, releases and deliveries.

set local lock_timeout = '5s';

-- One row per distinct site given: its tenant's highest numbered release it confirmed, or nulls. 22023
-- for a null array or element. A site id that names no site is answered with nulls, as one that has
-- confirmed nothing.
create function api.worker_sites_last_confirmed(p_site_ids uuid[])
returns table (site_id uuid, release_id uuid, release_number int)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_site_ids is null or exists (select 1 from pg_catalog.unnest(p_site_ids) as u where u is null) then
    raise exception 'p_site_ids (without nulls) is required' using errcode = '22023';
  end if;
  return query
  select s.u, c.id, c.number
  from (select distinct u from pg_catalog.unnest(p_site_ids) as u) as s
  left join lateral (
    select r.id, r.number
    from cms.site_deliveries d
    join cms.releases r on r.tenant_id = d.tenant_id and r.id = d.release_id
    where d.site_id = s.u and d.live_status = 'ok'
    order by r.number desc
    limit 1
  ) as c on true
  order by s.u;
end;
$$;

revoke all on function api.worker_sites_last_confirmed(uuid[]) from public, anon, authenticated;
grant execute on function api.worker_sites_last_confirmed(uuid[]) to service_role;
