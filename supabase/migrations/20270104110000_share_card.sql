-- „Svona birtist færslan“ (ST-01) and „the quiet day“ (SI-02); spec §4.3, §4.6, §7.5. Generic, every tenant.
--
--   1. The switch `share_card`. No row is inserted: it is off.
--   2. api.link_check_days: when the link check last asked one of a tenant's addresses. The start page says it when
--      nothing waits, and api.link_list has no row then to say it with. A time and nothing else of any address.
--
-- Deploy order and compatibility. This migration first, then the code. Deployed code calls neither. Additive and
-- forward-only: one view, and one check replaced by a wider one. The view is security_invoker, so the policy on
-- cms.link_checks still decides what is read.

-- Past 5 s the migration fails, whole, having changed nothing, and is simply run again.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The switch. `shared_preview` is the shared preview's (20270104100000), which is released with this: whichever of
-- the two migrations runs last, the check knows both.
alter table cms.feature_switches
  drop constraint feature_switches_feature_known,
  add constraint feature_switches_feature_known check (feature in (
    'status_by_content', 'retention_expiry', 'housekeeping_off', 'shared_releases', 'send_again', 'asset_undo',
    'publish_mail', 'help_request', 'scheduled_withdrawal', 'scheduled_publishing', 'link_check', 'shared_preview',
    'share_card'));

-- ---------------------------------------------------------------------------
-- 2. When the links were last looked at, while the switch is on, for a member of the tenant.
create view api.link_check_days with (security_invoker = true) as
select c.tenant_id, pg_catalog.max(c.last_checked_at) as last_checked_at
from cms.link_checks c
where exists (select 1 from cms.feature_switches f
              where f.feature = 'link_check' and (f.tenant_id is null or f.tenant_id = c.tenant_id))
  and exists (select 1 from cms.memberships m
              where m.tenant_id = c.tenant_id and m.user_id = (select auth.uid()))
group by c.tenant_id;

revoke all on api.link_check_days from public, anon, authenticated, service_role;
grant select on api.link_check_days to authenticated;
