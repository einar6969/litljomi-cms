-- „Send again“, the second of three migrations: the wider check is validated, then the old one goes.
--
-- What the drop breaks: nothing. publish_requests_action_check (20261102000600_publishing.sql) allows
-- 'publish' and 'unpublish'; publish_requests_action_known allows those and 'redeliver'. So every write
-- the deployed code makes passes as before, no row changes, and no code, test or function names the old
-- constraint. A constraint can't be widened in place. Deployed code can't be handed the new value
-- either: only api.request_redeliver (the next migration) asks for it, and it refuses while the switch
-- `send_again` has no row. What that code does with one all the same, after a rollback, is in
-- docs/operations.md, section 8, "Rolling back".
--
-- The validation reads the table before the drop takes ACCESS EXCLUSIVE, which then only lasts the drop.

set local lock_timeout = '5s';

alter table cms.publish_requests validate constraint publish_requests_action_known;
alter table cms.publish_requests drop constraint publish_requests_action_check;
