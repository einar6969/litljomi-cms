-- The grant on the audit log and the old selections go (decision 107, points 5 and 7; decision 109,
-- point 3; docs/plans/publishing-architecture.md, section 6, "Cleanup", and section 8, "Revised
-- criteria"; spec §4.5, §7.1). Generic, every tenant. The cleanup's second part: pushed only once the
-- code of its first part (20261227110000_selection_without_audit.sql), which asks
-- api.worker_tenants_to_release_v3 alone, is deployed.
--
--   1. service_role no longer reads cms.audit_log. It has read four columns (tenant_id, action,
--      target_id, at) since decision 89 (20261212110000_move_release.sql), for the moves that
--      api.worker_tenants_to_release and its _v2 found there. Nothing that service_role runs reads
--      them any more: the limit on invitation emails counts cms.invitation_sends
--      (20261221103000_invitation_sends.sql), v3 reads nothing of the audit log, and the two functions
--      that do are dropped below. What service_role keeps of the table is what it had before decision
--      89: INSERT on every column but id, for the audit triggers and the alerts
--      (api.worker_record_alert; api.worker_claim_alert_email, whose ON CONFLICT DO NOTHING needs no
--      SELECT), and no UPDATE or DELETE. 139_audit_log_grant runs both as service_role.
--   2. api.worker_tenants_to_release (v1) and api.worker_tenants_to_release_v2 are dropped. Deployed code
--      asks neither. No function, view, policy or trigger calls them: their callers would be plpgsql,
--      which pg_depend doesn't record, so the bodies of every function in the database, the migrations
--      and the code under apps/, tools/, packages/ and modules/ were searched too, and named them only
--      in their own definitions, grants and tests. Both read the audit log's moves, so neither could
--      run after 1.
--
-- The partial index audit_log_entry_moved (20261212110000) stays: nothing reads it now, and dropping it
-- changes no behaviour.
--
-- **The rollback floor.** Code from before the first part asks v2 or, before stage 4a, v1. On this
-- database its sweep can't list tenants to release: that step fails every minute, and the sweep builds
-- nothing (no request the fast path missed, no housekeeping release, no retry of a failed build). So
-- code is never rolled back past the first part's release (docs/operations.md, section 8, "Rolling
-- back"). That includes the repair release that 20261221104000_rollback_release.sql put into v1 for
-- code older than stage 3a: such code can't run on this database at all.
--
-- Deploy order and compatibility. The first part's code deployed and checked; then this migration; no
-- code changes with it.
--
-- Forward-only, and within the additive rule's own order: the old objects are dropped in a later deploy
-- than the code that stopped using them. Nothing is added. lock_timeout keeps it from queueing behind a
-- long statement on the table.

set local lock_timeout = '5s';

revoke select (tenant_id, action, target_id, at) on cms.audit_log from service_role;

drop function api.worker_tenants_to_release(timestamptz);
drop function api.worker_tenants_to_release_v2(timestamptz, interval, interval, interval);
