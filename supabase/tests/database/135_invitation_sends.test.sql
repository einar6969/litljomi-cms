-- supabase/tests/database/135_invitation_sends.test.sql
-- The invitation limit's own record (20261221103000_invitation_sends.sql; decision 94; architecture §4.3
-- to §4.5). One row per invitation email asked for, written with the audit events invitation.created and
-- invitation.renewed; api.invitation_create counts these rows, and no longer reads cms.audit_log. That the
-- migration keeps every tenant's count across its deploy is shown by its upgrade rehearsal (operations §8):
-- a test here runs after it.
begin;
\ir _helpers.sql
select plan(17);

select tests.seed();
create temporary table ids (name text primary key, id uuid not null);
grant select, insert on ids to service_role;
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
-- Catalog.
select is_empty($$ select p.privilege_type from pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) p
  where c.oid = 'cms.invitation_sends'::regclass and p.grantee <> 'postgres'::regrole and p.grantee <> 'service_role'::regrole $$,
  'invitation_sends: only service_role is granted anything');
select table_privs_are('cms', 'invitation_sends', 'service_role', array['SELECT'], 'service_role: select, and no update or delete');
select set_eq($$ select col, priv from tests.column_privs('service_role', 'cms.invitation_sends') $$,
  $$ values ('tenant_id', 'INSERT'), ('invitation_id', 'INSERT') $$,
  'service_role: insert of the tenant and the invitation only; sent_at is the transaction''s time');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'cms.invitation_sends'::regclass)
          and not exists (select 1 from pg_catalog.pg_policies where schemaname = 'cms' and tablename = 'invitation_sends'),
  'invitation_sends: RLS on, and no policy lets an API role past it');
select set_eq($$ select t.trigger_name::text, t.event_manipulation::text, t.action_timing::text, t.action_condition::text
    from information_schema.triggers t where t.event_object_schema = 'cms' and t.trigger_name like 'invitations\_send\_%' $$,
  $$ values ('invitations_send_insert', 'INSERT', 'AFTER', null), ('invitations_send_update', 'UPDATE', 'AFTER', '(new.attempt IS DISTINCT FROM old.attempt)') $$,
  'a send is recorded on an insert, and on an update that changes the attempt');
select is_empty($$ select g from unnest(array['anon', 'authenticated', 'service_role']) g
  where pg_catalog.has_function_privilege(g, 'private.record_invitation_send()', 'execute') $$,
  'the trigger function is granted to nobody');

-- ---------------------------------------------------------------------------
-- What is recorded, and when: with the audit events, by whoever writes the invitation.
select tests.act_as_service();
select is(tests.invite('a', 'labak', 'a@test.local', tests.persona('editor_labak')), 'created', 'an invitation');
select lives_ok($$ select api.invitation_delivery(tests.k('a'), 1, false) $$, 'its email failed');
select is(api.invitation_create(tests.tenant('labak'), 'a@test.local', tests.persona('editor_labak')) ->> 'attempt', '2', 'sent again');
select lives_ok($$ select api.invitation_delivery(tests.k('a'), 2, true) $$, 'and sent');
select is(api.invitation_cancel(tests.tenant('labak'), tests.k('a'), tests.persona('editor_labak')), 'cancelled', 'then cancelled');
select tests.act_as_owner();
insert into cms.invitations (tenant_id, email, invited_by) values (tests.tenant('demo'), 'owner@test.local', tests.persona('editor_demo'));
select results_eq(
  $$ select tenant_id, invitation_id, sent_at from cms.invitation_sends order by id $$,
  $$ select tenant_id, target_id, at from cms.audit_log where action in ('invitation.created', 'invitation.renewed') order by id $$,
  'one send for each invitation.created and invitation.renewed, at its time: the creation, the resend and the owner''s insert; none for the sending, the failure or the cancellation');

-- ---------------------------------------------------------------------------
-- The limit counts the record, and reads nothing of the audit log: without service_role's grant there,
-- it holds as before.
revoke select (tenant_id, action, target_id, at) on cms.audit_log from service_role;
select tests.act_as_service();
select is((select count(*)::int from generate_series(2, 9) n
           where tests.invite('l' || n, 'labak', 'l' || n || '@test.local', tests.persona('editor_labak')) = 'created'), 8,
  'eight more in labak, without reading the audit log: ten sends');
select is(tests.invite('l10', 'labak', 'l10@test.local', tests.persona('editor_labak')), 'rate_limited', 'not an eleventh');
select tests.act_as_owner();
update cms.invitation_sends set sent_at = now() - interval '24 hours' where id = (select min(id) from cms.invitation_sends where tenant_id = tests.tenant('labak'));
select tests.act_as_service();
select is(tests.invite('l11', 'labak', 'l11@test.local', tests.persona('editor_labak')), 'created', 'a day after the first there is room for one');
select tests.act_as_owner();
delete from cms.audit_log where action in ('invitation.created', 'invitation.renewed');
select tests.act_as_service();
select is(tests.invite('l12', 'labak', 'l12@test.local', tests.persona('editor_labak')), 'rate_limited',
  'the audit log''s events gone, the limit still holds');

-- service_role writes no send of its own choosing.
select throws_ok($$ insert into cms.invitation_sends (tenant_id, invitation_id, sent_at) values (tests.tenant('demo'), gen_random_uuid(), now() - interval '2 days') $$,
  '42501', null, 'service_role cannot date a send');

select * from finish();
rollback;
