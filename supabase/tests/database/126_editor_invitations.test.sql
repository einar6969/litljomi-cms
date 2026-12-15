-- supabase/tests/database/126_editor_invitations.test.sql
-- Self-service editor invitations (20261215120000_editor_invitations.sql; decision 94; architecture
-- §4.3 to §4.7). Only service_role reaches the tables and functions; each function checks the acting
-- editor's membership itself. An invitation gives no access until it is accepted, and then to one
-- tenant only. A revoked editor is never reached by one. Races are in
-- tests/integration/src/editor-invitations.test.ts; the counts of api functions in 010 and 100.
begin;
\ir _helpers.sql
select plan(127);

select tests.seed();
-- A second editor of labak, and an invitee with an account in no tenant (outsider@test.local).
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at) values
  ('00000000-0000-4000-8000-0000000a0001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'second@test.local', now(), now(), now());
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), '00000000-0000-4000-8000-0000000a0001');

create temporary table ids (name text primary key, id uuid not null);
grant select, insert on ids to service_role;

-- Invites as `actor` and keeps the id under `name`; answers the result.
create function tests.invite(p_name text, p_tenant text, p_email text, p_actor uuid) returns text
language plpgsql set search_path = '' as $$
declare v jsonb := api.invitation_create(tests.tenant(p_tenant), p_email, p_actor);
begin
  if v ? 'id' then insert into pg_temp.ids values (p_name, (v ->> 'id')::uuid); end if;
  return v ->> 'result';
end $$;
create function tests.k(p_name text) returns uuid language sql set search_path = '' as $$ select id from pg_temp.ids where name = p_name $$;
grant execute on function tests.invite(text, text, text, uuid), tests.k(text) to service_role;

-- ---------------------------------------------------------------------------
-- Catalog: grants, RLS, signatures.
select is_empty($$ select t, p.privilege_type from unnest(array['cms.invitations', 'cms.revoked_editors']) t,
    pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) p
  where c.oid = t::regclass and p.grantee <> 'postgres'::regrole and p.grantee <> 'service_role'::regrole $$,
  'only service_role is granted anything on the two tables');
select is_empty($$ select * from tests.column_privs('authenticated', 'cms.invitations')
  union all select * from tests.column_privs('authenticated', 'cms.revoked_editors') $$, 'authenticated: no column of them either');
select table_privs_are('cms', 'invitations', 'service_role', array['SELECT'], 'service_role: select on invitations, no delete');
select set_eq($$ select col, priv from tests.column_privs('service_role', 'cms.invitations') $$,
  $$ values ('tenant_id', 'INSERT'), ('email', 'INSERT'), ('invited_by', 'INSERT'),
     ('email', 'UPDATE'), ('invited_by', 'UPDATE'), ('attempt', 'UPDATE'), ('requested_at', 'UPDATE'), ('delivery', 'UPDATE'),
     ('expires_at', 'UPDATE'), ('accepted_at', 'UPDATE'), ('accepted_by', 'UPDATE'), ('cancelled_at', 'UPDATE'), ('cancelled_by', 'UPDATE') $$,
  'service_role: insert and update on invitations by column; never the tenant of an existing one');
select table_privs_are('cms', 'revoked_editors', 'service_role', array['SELECT', 'DELETE'], 'service_role: select and delete on revoked_editors');
select set_eq($$ select col, priv from tests.column_privs('service_role', 'cms.revoked_editors') $$,
  $$ values ('tenant_id', 'INSERT'), ('user_id', 'INSERT'), ('email', 'INSERT') $$, 'service_role: insert on revoked_editors by column');
select is_empty($$ select 1 from pg_catalog.pg_policies where schemaname = 'cms' and tablename in ('invitations', 'revoked_editors') $$,
  'no policy: RLS lets no other role read a row even if one were granted');
select set_eq($$ select p.oid::regprocedure::text, pg_catalog.pg_get_function_identity_arguments(p.oid), pg_catalog.pg_get_function_result(p.oid)
    from pg_catalog.pg_proc p where p.pronamespace = 'api'::regnamespace and (p.proname like 'invitation\_%' or p.proname in ('admin_grant_editor', 'admin_revoke_editor')) $$,
  $$ values ('api.invitation_list(uuid,uuid)', 'p_tenant_id uuid, p_actor uuid', 'jsonb'),
     ('api.invitation_create(uuid,text,uuid)', 'p_tenant_id uuid, p_email text, p_actor uuid', 'jsonb'),
     ('api.invitation_delivery(uuid,integer,boolean)', 'p_invitation_id uuid, p_attempt integer, p_sent boolean', 'void'),
     ('api.invitation_cancel(uuid,uuid,uuid)', 'p_tenant_id uuid, p_invitation_id uuid, p_actor uuid', 'text'),
     ('api.invitation_pending(uuid,text)', 'p_user_id uuid, p_email text', 'TABLE(id uuid, tenant_name text)'),
     ('api.invitation_accept(uuid,uuid,text)', 'p_invitation_id uuid, p_user_id uuid, p_email text', 'jsonb'),
     ('api.admin_grant_editor(uuid,uuid,text)', 'p_tenant_id uuid, p_user_id uuid, p_email text', 'void'),
     ('api.admin_revoke_editor(uuid,uuid,text)', 'p_tenant_id uuid, p_user_id uuid, p_email text', 'boolean') $$,
  'the eight functions, with their arguments and results');

-- An editor, a revoked editor, an admin at aal2 and anon: nothing, whatever they name.
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ select api.invitation_create(tests.tenant('labak'), 'x@test.local', tests.persona('editor_labak')) $$, '42501', null, 'an editor cannot call invitation_create');
select throws_ok($$ select api.invitation_accept(gen_random_uuid(), tests.persona('editor_labak'), 'editor-labak@test.local') $$, '42501', null, 'an editor cannot call invitation_accept');
select throws_ok($$ select api.invitation_list(tests.tenant('labak'), tests.persona('editor_labak')) $$, '42501', null, 'an editor cannot call invitation_list');
select throws_ok($$ select api.admin_grant_editor(tests.tenant('demo'), tests.persona('editor_labak'), null) $$, '42501', null, 'an editor cannot grant an editor');
select throws_ok($$ select 1 from cms.invitations $$, '42501', null, 'an editor cannot read invitations');
select throws_ok($$ insert into cms.revoked_editors (tenant_id, email) values (tests.tenant('labak'), 'x@test.local') $$, '42501', null, 'an editor cannot write a revocation');
select throws_ok($$ delete from cms.revoked_editors $$, '42501', null, 'an editor cannot delete a revocation');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select throws_ok($$ select 1 from cms.invitations $$, '42501', null, 'a platform admin cannot read invitations with their own session');
select tests.act_as_anon();
select throws_ok($$ select api.invitation_pending(gen_random_uuid(), 'x@test.local') $$, '42501', null, 'anon cannot call invitation_pending');

-- ---------------------------------------------------------------------------
-- Inviting.
select tests.act_as_service();
select is(tests.invite('cross', 'demo', 'cross@test.local', tests.persona('editor_labak')), 'not_found', 'an editor of labak cannot invite to demo');
select is(tests.invite('none', 'labak', 'x@test.local', tests.persona('outsider')), 'not_found', 'nor someone with no tenant');
select is(tests.invite('rev', 'labak', 'x@test.local', tests.persona('revoked')), 'not_found', 'nor a revoked editor');
select is(api.invitation_create(gen_random_uuid(), 'x@test.local', tests.persona('editor_labak')) ->> 'result', 'not_found', 'no such tenant');
select throws_ok($$ select api.invitation_create(tests.tenant('labak'), null, tests.persona('editor_labak')) $$, '22023', null, 'an address is required');
select throws_ok($$ select api.invitation_create(tests.tenant('labak'), 'not an address', tests.persona('editor_labak')) $$, '23514', null, 'a malformed address is refused');
select is(tests.invite('a', 'labak', ' Outsider@Test.local ', tests.persona('editor_labak')), 'created', 'an editor invites to their own tenant');
select is((select row(email, invited_by, attempt, delivery, expires_at = now() + interval '7 days')::text from cms.invitations where id = tests.k('a')),
  row('outsider@test.local', tests.persona('editor_labak'), 1, 'sending', true)::text, 'kept lowercase, valid for 7 days');
select is_empty($$ select 1 from cms.memberships where user_id = tests.persona('outsider') $$, 'an invitation gives no membership');

-- A second request: refused within a minute, then renews the same invitation, as whoever asks.
select is(api.invitation_create(tests.tenant('labak'), 'outsider@test.local', '00000000-0000-4000-8000-0000000a0001') ->> 'result', 'rate_limited', 'not twice within a minute');
select lives_ok($$ select api.invitation_delivery(tests.k('a'), 1, false) $$, 'the sending failed');
select is(api.invitation_create(tests.tenant('labak'), 'outsider@test.local', '00000000-0000-4000-8000-0000000a0001'),
  jsonb_build_object('result', 'created', 'id', tests.k('a'), 'attempt', 2), 'after a failure at once: the same invitation, its second email');
select is((select invited_by from cms.invitations where id = tests.k('a')), '00000000-0000-4000-8000-0000000a0001'::uuid, 'the inviter is who sent it last');
select lives_ok($$ select api.invitation_delivery(tests.k('a'), 1, true) $$, 'a late answer for the first email');
select is((select delivery from cms.invitations where id = tests.k('a')), 'sending', 'changes nothing');
select lives_ok($$ select api.invitation_delivery(tests.k('a'), 2, true) $$, 'the second was sent');
select is((select delivery from cms.invitations where id = tests.k('a')), 'sent', 'and is marked so');
select tests.act_as_owner();
select throws_ok($$ insert into cms.invitations (tenant_id, email, invited_by) values (tests.tenant('labak'), 'outsider@test.local', gen_random_uuid()) $$,
  '23505', null, 'the database holds one open invitation per tenant and address');

-- The list: members, open invitations, and nothing of another tenant.
select tests.act_as_service();
select is(api.invitation_list(tests.tenant('labak'), tests.persona('editor_demo')), null, 'an editor of demo gets no list of labak');
select is(api.invitation_list(tests.tenant('labak'), tests.persona('revoked')), null, 'nor does a revoked editor');
select is((select api.invitation_list(tests.tenant('labak'), tests.persona('editor_labak')) -> 'members'),
  (select jsonb_agg(user_id order by created_at, user_id) from cms.memberships where tenant_id = tests.tenant('labak')), 'the members'' ids');
select is((api.invitation_list(tests.tenant('labak'), tests.persona('editor_labak')) -> 'invitations' -> 0) - 'requested_at',
  jsonb_build_object('id', tests.k('a'), 'email', 'outsider@test.local', 'delivery', 'sent', 'expired', false), 'the open invitation');
select is(api.invitation_list(tests.tenant('labak'), tests.persona('editor_labak')) -> 'revoked', jsonb_build_array(tests.persona('revoked')), 'the accounts revoked');
select is(jsonb_array_length(api.invitation_list(tests.tenant('demo'), tests.persona('editor_demo')) -> 'invitations'), 0, 'demo has none');
select tests.act_as_owner();
update cms.invitations set delivery = 'sending', requested_at = now() - interval '2 minutes' where id = tests.k('a');
select tests.act_as_service();
select is(api.invitation_list(tests.tenant('labak'), tests.persona('editor_labak')) #>> '{invitations,0,delivery}', 'failed', 'an email never answered for reads as failed after a minute');

-- ---------------------------------------------------------------------------
-- Accepting: one invitation, one tenant.
select is(tests.invite('b', 'demo', 'outsider@test.local', tests.persona('editor_demo')), 'created', 'demo invites the same address');
select set_eq($$ select id, tenant_name from api.invitation_pending(tests.persona('outsider'), 'Outsider@test.local') $$,
  $$ values (tests.k('a'), 'Landssamband bakarameistara'), (tests.k('b'), 'Demo') $$, 'both wait for the account, by name');
select is_empty($$ select 1 from api.invitation_pending(tests.persona('editor_demo'), 'editor-demo@test.local') $$, 'none for another address');
select is(api.invitation_accept(tests.k('a'), tests.persona('editor_demo'), 'editor-demo@test.local') ->> 'result', 'not_found', 'another account cannot accept it');
select is(api.invitation_accept(gen_random_uuid(), tests.persona('outsider'), 'outsider@test.local') ->> 'result', 'not_found', 'no such invitation');
select is(api.invitation_accept(tests.k('a'), tests.persona('outsider'), 'outsider@test.local'),
  jsonb_build_object('result', 'accepted', 'tenant_id', tests.tenant('labak'), 'tenant_slug', 'labak', 'tenant_name', 'Landssamband bakarameistara',
    'invited_by', '00000000-0000-4000-8000-0000000a0001', 'accepted_at', now()), 'the invited account accepts');
select results_eq($$ select tenant_id, role::text, created_by from cms.memberships where user_id = tests.persona('outsider') $$,
  $$ values (tests.tenant('labak'), 'editor', '00000000-0000-4000-8000-0000000a0001'::uuid) $$, 'an editor of labak, and of nothing else');
select is((select email from cms.invitations where id = tests.k('a')), null, 'the address is gone from the invitation');
select is(api.invitation_accept(tests.k('a'), tests.persona('outsider'), 'outsider@test.local') ->> 'result', 'not_found', 'it is accepted once');
select is(api.invitation_cancel(tests.tenant('labak'), tests.k('a'), tests.persona('editor_labak')), 'accepted', 'cancelling it afterwards says so');
select isnt_empty($$ select 1 from cms.memberships where user_id = tests.persona('outsider') $$, 'and leaves the membership');

-- Cancelling.
select is(api.invitation_cancel(tests.tenant('labak'), tests.k('b'), tests.persona('editor_labak')), 'not_found', 'labak cannot cancel demo''s');
select is(api.invitation_cancel(tests.tenant('demo'), tests.k('b'), tests.persona('editor_labak')), 'not_found', 'nor naming demo');
select is(api.invitation_cancel(tests.tenant('demo'), tests.k('b'), tests.persona('editor_demo')), 'cancelled', 'demo cancels its own');
select is(api.invitation_cancel(tests.tenant('demo'), tests.k('b'), tests.persona('editor_demo')), 'cancelled', 'twice is the same');
select is(api.invitation_accept(tests.k('b'), tests.persona('outsider'), 'outsider@test.local') ->> 'result', 'not_found', 'a cancelled one cannot be accepted');

-- Expiry, a suspended tenant.
select is(tests.invite('c', 'demo', 'outsider@test.local', tests.persona('editor_demo')), 'created', 'invited again after the cancellation');
select tests.act_as_owner();
update cms.invitations set expires_at = now() where id = tests.k('c');
select tests.act_as_service();
select is(api.invitation_accept(tests.k('c'), tests.persona('outsider'), 'outsider@test.local') ->> 'result', 'not_found', 'an expired one cannot be accepted');
select is_empty($$ select 1 from api.invitation_pending(tests.persona('outsider'), 'outsider@test.local') $$, 'nor does it wait');
select is(api.invitation_list(tests.tenant('demo'), tests.persona('editor_demo')) #>> '{invitations,0,expired}', 'true', 'its tenant sees that it expired');
select tests.act_as_owner();
update cms.invitations set expires_at = now() + interval '1 day' where id = tests.k('c');
update cms.tenants set status = 'suspended' where slug = 'demo';
select tests.act_as_service();
select is(api.invitation_accept(tests.k('c'), tests.persona('outsider'), 'outsider@test.local') ->> 'result', 'not_found', 'a suspended tenant accepts nobody');
select is(tests.invite('s', 'demo', 'new@test.local', tests.persona('editor_demo')), 'tenant_inactive', 'nor invites anybody');
select tests.act_as_owner();
update cms.tenants set status = 'active' where slug = 'demo';

-- An account that became an editor meanwhile: nothing is added, and the invitation ends.
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('demo'), tests.persona('outsider'));
select tests.act_as_service();
select is(api.invitation_accept(tests.k('c'), tests.persona('outsider'), 'outsider@test.local'),
  jsonb_build_object('result', 'already_member', 'tenant_slug', 'demo'), 'already a member: not accepted a second time');
select is((select row(email is null, accepted_at is null, cancelled_at is not null)::text from cms.invitations where id = tests.k('c')), '(t,t,t)', 'and the invitation is closed');

-- ---------------------------------------------------------------------------
-- The inviter's membership ends: their open invitations with it.
select is(tests.invite('d', 'labak', 'dora@test.local', '00000000-0000-4000-8000-0000000a0001'), 'created', 'the second editor invites dora');
select is(tests.invite('e', 'labak', 'egill@test.local', tests.persona('editor_labak')), 'created', 'the first invites egill');
select is(api.admin_revoke_editor(tests.tenant('labak'), '00000000-0000-4000-8000-0000000a0001', 'second@test.local'), true, 'the second editor is revoked');
select is((select row(cancelled_at is not null, cancelled_by, email)::text from cms.invitations where id = tests.k('d')), '(t,,)', 'dora''s invitation is cancelled');
select is((select cancelled_at from cms.invitations where id = tests.k('e')), null, 'egill''s is not');
-- The check at acceptance, were one left open (a membership removed past the trigger).
select tests.act_as_owner();
alter table cms.memberships disable trigger memberships_revocation;
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), '00000000-0000-4000-8000-0000000a0001');
insert into cms.invitations (tenant_id, email, invited_by) values (tests.tenant('demo'), 'second@test.local', tests.persona('outsider'));
insert into ids select 'orphan', id from cms.invitations where email = 'second@test.local';
delete from cms.memberships where tenant_id = tests.tenant('demo') and user_id = tests.persona('outsider');
alter table cms.memberships enable trigger memberships_revocation;
select tests.act_as_service();
select is(api.invitation_accept(tests.k('orphan'), '00000000-0000-4000-8000-0000000a0001', 'second@test.local') ->> 'result', 'not_found', 'an invitation whose inviter edits the tenant no longer is not accepted');
select is_empty($$ select 1 from api.invitation_pending('00000000-0000-4000-8000-0000000a0001', 'second@test.local') $$, 'nor does it wait');

-- ---------------------------------------------------------------------------
-- Revocation holds: through cancellation, renewal, a changed address, a deleted account.
select is(api.admin_revoke_editor(tests.tenant('labak'), '00000000-0000-4000-8000-0000000a0001', 'Second@test.local'), true, 'revoked with the address: a membership was removed');
select is(api.admin_revoke_editor(tests.tenant('labak'), '00000000-0000-4000-8000-0000000a0001', 'second@test.local'), false, 'again: none was left');
select is(tests.invite('r1', 'labak', 'second@test.local', tests.persona('editor_labak')), 'revoked', 'the address cannot be invited');
select is(tests.invite('r2', 'labak', 'SECOND@test.local', tests.persona('editor_labak')), 'revoked', 'in any case of letters');
-- The account's address has changed since: the new one is invited before anyone can tell, but the account is known.
select is(tests.invite('r3', 'labak', 'renamed@test.local', tests.persona('editor_labak')), 'created', 'another address is another address to the database');
select is_empty($$ select 1 from api.invitation_pending('00000000-0000-4000-8000-0000000a0001', 'renamed@test.local') $$, 'it does not wait for the revoked account');
select is(api.invitation_accept(tests.k('r3'), '00000000-0000-4000-8000-0000000a0001', 'renamed@test.local') ->> 'result', 'not_found', 'and the revoked account cannot accept it');
select is(api.invitation_cancel(tests.tenant('labak'), tests.k('r3'), tests.persona('editor_labak')), 'cancelled', 'cancelled');
select is(tests.invite('r4', 'labak', 'second@test.local', tests.persona('editor_labak')), 'revoked', 'the first address stays refused');
-- A new account under the revoked address, with an invitation that should not be open: the address alone refuses it.
select tests.act_as_owner();
insert into cms.invitations (tenant_id, email, invited_by) values (tests.tenant('labak'), 'second@test.local', tests.persona('editor_labak'));
insert into ids select 'past', id from cms.invitations where email = 'second@test.local' and tenant_id = tests.tenant('labak');
select tests.act_as_service();
select is_empty($$ select 1 from api.invitation_pending(tests.persona('platform_admin'), 'second@test.local') where id = tests.k('past') $$, 'an open invitation to a revoked address does not wait for a new account there');
select is(api.invitation_accept(tests.k('past'), tests.persona('platform_admin'), 'second@test.local') ->> 'result', 'not_found', 'nor can that account accept it');
-- The owner's SQL ends a membership and deletes the account: the address was recorded, so it stays refused.
select tests.act_as_owner();
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at) values
  ('00000000-0000-4000-8000-0000000a0002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'Gone@test.local', now(), now(), now());
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), '00000000-0000-4000-8000-0000000a0002');
delete from cms.memberships where user_id = '00000000-0000-4000-8000-0000000a0002';
delete from auth.users where id = '00000000-0000-4000-8000-0000000a0002';
select results_eq($$ select email from cms.revoked_editors where user_id = '00000000-0000-4000-8000-0000000a0002' $$, array['gone@test.local'], 'a membership ended by the owner is recorded with its address');
select tests.act_as_service();
select is(tests.invite('gone', 'labak', 'gone@test.local', tests.persona('editor_labak')), 'revoked', 'which stays refused when the account is deleted');
-- Their shared address passes to someone else, whom an operator gives access: the first person, who has another
-- address now, is still revoked. An address recorded with no account is cleared with it.
select is(api.admin_revoke_editor(tests.tenant('labak'), null, 'gone@test.local'), false, 'the same address, recorded on its own too');
select lives_ok($$ select api.admin_grant_editor(tests.tenant('labak'), tests.persona('platform_admin'), 'gone@test.local') $$, 'another account gets access with that address');
select results_eq($$ select user_id from cms.revoked_editors where tenant_id = tests.tenant('labak') and email = 'gone@test.local' $$,
  array['00000000-0000-4000-8000-0000000a0002'::uuid], 'only the record that named no account is gone');
select is(tests.invite('moved', 'labak', 'moved@test.local', tests.persona('editor_labak')), 'created', 'the first person''s present address is invited');
select is(api.invitation_accept(tests.k('moved'), '00000000-0000-4000-8000-0000000a0002', 'moved@test.local') ->> 'result', 'not_found', 'and they cannot accept it');
-- Every revocation holds by address: service_role, which can't read it, has to give it, and the older function,
-- which isn't given it, refuses.
select throws_ok($$ select api.admin_revoke_editor(tests.tenant('labak'), tests.persona('editor_labak'), null) $$, '22023', null, 'a revocation without the address is refused');
select throws_ok($$ select api.admin_remove_membership(tests.tenant('labak'), tests.persona('editor_labak')) $$, 'P0001', 'use_admin_revoke_editor', 'and so is the older function');
select isnt_empty($$ select 1 from cms.memberships where tenant_id = tests.tenant('labak') and user_id = tests.persona('editor_labak') $$, 'neither ended the membership');
-- A revocation of an address with an open invitation ends it; an address alone is enough (after a restore).
select is(api.admin_revoke_editor(tests.tenant('labak'), null, 'Egill@test.local'), false, 'an address with no account is revoked');
select is((select email from cms.invitations where id = tests.k('e')), null, 'its open invitation is cancelled');
select is(tests.invite('r5', 'labak', 'egill@test.local', tests.persona('editor_labak')), 'revoked', 'and it cannot be invited');
select is(tests.invite('r6', 'demo', 'egill@test.local', tests.persona('editor_demo')), 'created', 'a revocation is of one tenant');
select throws_ok($$ select api.admin_revoke_editor(tests.tenant('labak'), null, ' ') $$, '22023', null, 'an empty address is none');
select throws_ok($$ select api.admin_revoke_editor(gen_random_uuid(), null, 'x@test.local') $$, 'P0001', 'not_found', 'no such tenant');

-- Only an operator gives access again, and that clears it, by account and address.
select lives_ok($$ select api.admin_grant_editor(tests.tenant('labak'), '00000000-0000-4000-8000-0000000a0001', 'second@test.local') $$, 'an operator gives the access back');
select is_empty($$ select 1 from cms.revoked_editors where user_id = '00000000-0000-4000-8000-0000000a0001' or email = 'second@test.local' $$, 'the revocation is gone');
select isnt_empty($$ select 1 from cms.memberships where tenant_id = tests.tenant('labak') and user_id = '00000000-0000-4000-8000-0000000a0001' $$, 'and the membership is there');
select throws_ok($$ select api.admin_grant_editor(tests.tenant('labak'), gen_random_uuid(), null) $$, '23503', null, 'an unknown user fails the foreign key');
select throws_ok($$ select api.admin_grant_editor(gen_random_uuid(), tests.persona('outsider'), null) $$, 'P0001', 'not_found', 'no such tenant to grant');
-- The older function still works for an operator, and clears the account's record.
select lives_ok($$ select api.admin_add_membership(tests.tenant('labak'), tests.persona('revoked')) $$, 'admin_add_membership still adds');
select is_empty($$ select 1 from cms.revoked_editors where user_id = tests.persona('revoked') $$, 'and clears the account''s revocation');

-- The hold after a restore (docs/operations.md, section 7): every membership goes, so every open
-- invitation is cancelled and everyone counts as revoked until given access again.
select tests.act_as_owner();
delete from cms.memberships;
select is_empty($$ select 1 from cms.invitations where email is not null and invited_by <> tests.persona('outsider') $$, 'the hold leaves no open invitation of an editor');
select is((select count(*)::int from cms.revoked_editors where user_id = tests.persona('editor_demo')), 1, 'and records each editor as revoked');
insert into cms.memberships (tenant_id, user_id, created_by) values (tests.tenant('demo'), tests.persona('editor_demo'), tests.persona('editor_labak'));
select is_empty($$ select 1 from cms.revoked_editors where user_id = tests.persona('editor_demo') $$, 'who is put back is cleared');
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('editor_labak'));

-- ---------------------------------------------------------------------------
-- Ten emails in 24 hours, whatever became of the invitations. Demo has asked for four above
-- (b, c, r6 and none other): count from the log, then fill up.
delete from cms.audit_log where action in ('invitation.created', 'invitation.renewed');
select tests.act_as_service();
select is((select count(*)::int from generate_series(1, 9) n where tests.invite('l' || n, 'labak', 'l' || n || '@test.local', tests.persona('editor_labak')) = 'created'), 9, 'nine invitations');
select is((select count(*)::int from generate_series(1, 9) n where api.invitation_cancel(tests.tenant('labak'), tests.k('l' || n), tests.persona('editor_labak')) = 'cancelled'), 9, 'all cancelled');
select is(tests.invite('l10', 'labak', 'l1@test.local', tests.persona('editor_labak')), 'created', 'the tenth');
select is(tests.invite('l11', 'labak', 'l11@test.local', tests.persona('editor_labak')), 'rate_limited', 'not an eleventh, though nine were cancelled');
select lives_ok($$ select api.invitation_delivery(tests.k('l10'), 1, false) $$, 'the tenth''s sending failed');
select is(api.invitation_create(tests.tenant('labak'), 'l1@test.local', tests.persona('editor_labak')) ->> 'result', 'rate_limited', 'nor a resend');
select is(tests.invite('l12', 'demo', 'l12@test.local', tests.persona('editor_demo')), 'created', 'another tenant has its own ten');
select tests.act_as_owner();
update cms.audit_log set at = now() - interval '24 hours' where id = (select min(id) from cms.audit_log where action = 'invitation.created');
select tests.act_as_service();
select is(tests.invite('l13', 'labak', 'l13@test.local', tests.persona('editor_labak')), 'created', 'a day later there is room for one');
select is(tests.invite('l14', 'labak', 'l14@test.local', tests.persona('editor_labak')), 'rate_limited', 'and no more');
-- Resends count: demo has asked for one (l12); nine resends of it make ten.
select is((select count(*)::int from generate_series(1, 9) n, lateral (select api.invitation_delivery(tests.k('l12'), n, false)) d,
    lateral (select api.invitation_create(tests.tenant('demo'), 'l12@test.local', tests.persona('editor_demo')) ->> 'attempt' as attempt where d is not null) c
  where c.attempt = (n + 1)::text), 9, 'one invitation, sent again nine times');
select is(tests.invite('l15', 'demo', 'l15@test.local', tests.persona('editor_demo')), 'rate_limited', 'leaves no email for another');

-- ---------------------------------------------------------------------------
-- The audit log (§4.7): who did what, and never an address.
select tests.act_as_owner();
select results_eq($$ select action, actor_id, details from cms.audit_log where target_id = tests.k('a') and action not in ('invitation.created', 'invitation.renewed') order by id $$,
  $$ values ('invitation.send_failed', tests.persona('editor_labak'), '{"attempt": 1}'::jsonb),
     ('invitation.sent', '00000000-0000-4000-8000-0000000a0001'::uuid, '{"attempt": 2}'),
     ('invitation.accepted', tests.persona('outsider'), '{"invited_by": "00000000-0000-4000-8000-0000000a0001"}') $$,
  'an invitation''s sending and acceptance, by the person behind each') ;
select results_eq($$ select action, actor_id from cms.audit_log where action like '%membership.added' and target_id = tests.persona('outsider') order by id $$,
  $$ values ('membership.added', '00000000-0000-4000-8000-0000000a0001'::uuid), ('system.membership.added', null) $$,
  'the membership it made names the inviter; an operator''s has no actor');
select results_eq($$ select action, actor_id from cms.audit_log where target_id in (tests.k('b'), tests.k('d')) and action like '%cancelled' order by id $$,
  $$ values ('invitation.cancelled', tests.persona('editor_demo')), ('system.invitation.cancelled', null) $$,
  'a cancellation names its editor; one that follows a revocation is the system''s');
select is((select action from cms.audit_log where target_id = tests.k('l1') order by id limit 1), 'invitation.created', 'a creation is recorded');
select is_empty($$ select 1 from cms.audit_log where target_type = 'invitation' and details::text like '%@%' $$, 'no address is in the log');
select is_empty($$ select id from cms.invitations where (accepted_at is not null or cancelled_at is not null) and email is not null $$, 'no closed invitation keeps its address');

select * from finish();
rollback;
