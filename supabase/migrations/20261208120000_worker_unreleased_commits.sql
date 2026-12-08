-- Whether a tenant has committed requests that no release carries yet, for the worker's follow-on
-- build (R13 in docs/king/OPEN-ISSUES.md; docs/plans/2026-12-04-phase5-plan.md §7.2).
--
-- A release links only the committed requests its snapshot saw (api.worker_finish_release links
-- the ids it is given, each committed and in no release). A request committed while its tenant's
-- build runs finds the tenant busy (api.worker_begin_release returns a row of nulls), and its
-- worker ends; the worker whose build was running never looked again, so the request waited for
-- the per-minute sweep. On production (2026-12-04) three publishes of one tenant within 0.15 s
-- went live in 2.6, 2.7 and 53.3 s: the third was committed 0.9 s after its tenant's build began.
--
-- So a worker that delivered a release asks this function whether anything committed is still
-- unreleased, and builds once more if so, at most a few times per run and only while the run has
-- time (followOnBuilds, apps/cms/src/privileged/worker/deliver.ts). Every follow-on goes through
-- api.worker_begin_release, so the one-build-per-tenant rule (releases_one_building_per_tenant) is
-- unchanged, and the sweep stays the backstop.
--
-- api.worker_has_unreleased_commits(p_tenant_id) is true when the tenant is active and has a
-- request with status 'committed' and no release: the `committed` column of
-- api.worker_tenants_to_release (20261104180000_withdrawal_confirmation.sql §3), for one tenant.
-- Stable and security invoker, search_path pinned; null p_tenant_id raises 22023; an unknown
-- tenant is false. EXECUTE for service_role only, as every worker_* function (010_catalog,
-- 100_escalation).
--
-- Additive. Reverting: remove the follow-on build from the worker (followOnBuilds and its two
-- callers, processAndDeliver and the sweep's step 2), then
-- `drop function api.worker_has_unreleased_commits(uuid);` in a new migration, and take the
-- function out of 010_catalog's and 100_escalation's counts and 090_api_worker's inventory.

create function api.worker_has_unreleased_commits(p_tenant_id uuid)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if p_tenant_id is null then
    raise exception 'p_tenant_id is required' using errcode = '22023';
  end if;
  return exists (
    select 1
    from cms.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      and exists (select 1 from cms.publish_requests pr
                  where pr.tenant_id = t.id and pr.status = 'committed' and pr.release_id is null));
end;
$$;

revoke execute on function api.worker_has_unreleased_commits(uuid) from public, anon, authenticated;
grant execute on function api.worker_has_unreleased_commits(uuid) to service_role;
