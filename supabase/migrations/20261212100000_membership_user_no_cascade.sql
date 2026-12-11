-- R20, architecture §8.3: deleting an Auth user who still has a membership fails, whoever deletes.
--
-- Until now cms.memberships.user_id cascaded (20261102000200_tenancy.sql). A delete through the
-- Auth admin API failed only because the cascade fires the membership audit trigger as
-- supabase_auth_admin, which has no usage on cms (tests/integration/src/http-boundary.test.ts);
-- an owner's SQL delete removed the membership. A plain reference (no action, not deferrable)
-- refuses the delete itself, as cms.platform_admins' does. Revoke the membership first, then
-- delete the user (docs/operations.md, section 5).
--
-- One statement: the constraint is never absent. It checks the existing rows (a few) and briefly
-- locks cms.memberships and auth.users; the lock timeout makes it fail rather than queue behind a
-- long transaction, and a migration that fails on it has changed nothing.
set local lock_timeout = '5s';

alter table cms.memberships
  drop constraint memberships_user_id_fkey,
  add constraint memberships_user_id_fkey foreign key (user_id) references auth.users (id);
