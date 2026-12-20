-- When a release's proofs were opened (decision 107; docs/plans/publishing-architecture.md, section
-- 3.3, stage 2a; spec §7.4). The column of 20261220110000_site_proofs, in a migration of its own:
-- together with that one's foreign keys, the lock it takes on cms.releases could deadlock with an
-- editor's restore from the trash, and the editor's call was the one cancelled (the security review of
-- #242). Alone it holds one lock, for a moment.
--
-- Set once every proof the release calls for is opened; null while that is not so, also for every
-- release delivered before this migration. Only a tenant's latest delivered releases are ever looked at.
-- Additive: one nullable column, and the worker's right to set it.
set local lock_timeout = '5s';

alter table cms.releases add column proofs_opened_at timestamptz;
grant update (proofs_opened_at) on cms.releases to service_role;
