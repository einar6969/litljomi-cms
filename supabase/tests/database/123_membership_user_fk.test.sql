-- supabase/tests/database/123_membership_user_fk.test.sql
-- R20, architecture §8.3: deleting an Auth user who still has a membership fails, whoever deletes
-- (20261212100000_membership_user_no_cascade.sql). This runs as the owner, the path the old
-- cascade let through; the Auth admin API's refusal is in tests/integration/src/http-boundary.test.ts.
-- Removing the membership first, then the user, works, and is audited once.
begin;
\ir _helpers.sql
select plan(9);

select tests.seed();

-- Neither reference to auth.users cascades, and neither can be deferred.
select results_eq(
  $$ select conrelid::regclass::text, confdeltype::text, condeferrable
       from pg_constraint
      where confrelid = 'auth.users'::regclass and contype = 'f'
        and connamespace = 'cms'::regnamespace
      order by 1 $$,
  $$ values ('cms.memberships', 'a', false), ('cms.platform_admins', 'a', false) $$,
  'cms''s references to auth.users take no action on delete and are not deferrable');

-- An editor of demo: the owner's delete is refused, and nothing changes.
select throws_ok(
  $$ delete from auth.users where id = tests.persona('editor_demo') $$,
  '23503', null,
  'the owner cannot delete an Auth user who still has a membership');
select isnt_empty(
  $$ select 1 from auth.users where id = tests.persona('editor_demo') $$,
  'the user is still there');
select isnt_empty(
  $$ select 1 from cms.memberships where user_id = tests.persona('editor_demo') $$,
  'the membership is still there');
select is_empty(
  $$ select 1 from cms.audit_log where action = 'system.membership.removed' and target_id = tests.persona('editor_demo') $$,
  'the refused delete recorded no removal');

-- As an operator does: the membership first, then the user.
select lives_ok(
  $$ delete from cms.memberships where user_id = tests.persona('editor_demo') $$,
  'the membership can be removed');
select lives_ok(
  $$ delete from auth.users where id = tests.persona('editor_demo') $$,
  'then the user can be deleted');
select is(
  (select count(*) from cms.audit_log where action = 'system.membership.removed' and target_id = tests.persona('editor_demo')),
  1::bigint,
  'the removal is audited once');

-- A platform admin, as before: refused while listed.
select throws_ok(
  $$ delete from auth.users where id = tests.persona('platform_admin') $$,
  '23503', null,
  'the owner cannot delete a listed platform admin');

select * from finish();
rollback;
