-- „Send again“ (decision 107, point 4; docs/plans/publishing-architecture.md, sections 2.2 to 2.4 and
-- 3.6, stage 5), the first of three migrations: cms.publish_requests.action may hold a third value.
--
-- The wider check is added NOT VALID here and validated in the next migration, which runs in a
-- transaction of its own. Adding it needs ACCESS EXCLUSIVE on a table every publish writes, held to the
-- end of the transaction; NOT VALID reads no row under it. Validating reads the table, under SHARE
-- UPDATE EXCLUSIVE only, which lets every read and write go on.
--
-- Nothing may hold the value yet: the old check stands beside the new one until the next migration.

set local lock_timeout = '5s';

alter table cms.publish_requests
  add constraint publish_requests_action_known check (action in ('publish', 'unpublish', 'redeliver')) not valid;
