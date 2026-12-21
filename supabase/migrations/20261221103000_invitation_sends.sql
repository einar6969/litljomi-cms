-- The invitation limit's own record (decision 107's hardening; decision 94; spec §4.3, §4.4, §4.5).
-- Generic, every tenant.
--
-- api.invitation_create allows 10 invitation emails per tenant in 24 hours. It counted them in
-- cms.audit_log, through the column grant service_role has there (20261212110000_move_release.sql),
-- which the detection of moves also reads. From here the limit reads a table of its own, so that what
-- it needs no longer depends on that grant, and the grant can go once nothing else reads it.
--
--   1. cms.invitation_sends: one row per invitation email asked for, (tenant_id, invitation_id,
--      sent_at). RLS on and no policy, as cms.invitations: only service_role reaches it, which may read
--      it and insert (tenant_id, invitation_id); sent_at is the inserting transaction's now(), which no
--      role can set. No UPDATE or DELETE for anyone: a row older than a day counts for nothing and
--      harms nothing.
--   2. Two triggers on cms.invitations write a row exactly when private.audit_invitations writes
--      invitation.created (an insert) or invitation.renewed (an update that changes attempt), in the
--      same transaction, as the caller. So the record and those events stay in step whoever writes an
--      invitation. The audit events are written as before.
--   3. Every invitation.created and invitation.renewed event already in the audit log is copied in,
--      with its time, so each tenant's count over any window is what it was: a tenant at its limit
--      stays there. The triggers are created first; creating them waits for any invitation being
--      written, and holds back new ones until this transaction commits, so an event is either copied
--      here or recorded by the trigger, never both or neither.
--   4. api.invitation_create counts cms.invitation_sends instead of the audit log, with the same
--      window and limit, in this transaction, so nothing is counted from an empty record.
--
-- The grant on cms.audit_log stays: the detection of moves still reads it.
--
-- Deploy order and compatibility. This migration first; no code changes with it. Deployed code calls
-- api.invitation_create as before and reads the same answers.
--
-- Additive and forward-only: one new table and its index, two triggers and their function, and one
-- function replaced with the same signature and result (CREATE OR REPLACE keeps its grants). Every
-- function is SECURITY INVOKER with search_path = '' and schema-qualified names; the trigger function is
-- in private, granted to nobody.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The record.
create table cms.invitation_sends (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references cms.tenants (id),
  -- No foreign key: the record of a send outlives what becomes of the invitation.
  invitation_id uuid not null,
  sent_at timestamptz not null default now()
);
create index invitation_sends_tenant_sent on cms.invitation_sends (tenant_id, sent_at);

alter table cms.invitation_sends enable row level security;
revoke all on cms.invitation_sends from public, anon, authenticated, service_role;
grant select on cms.invitation_sends to service_role;
grant insert (tenant_id, invitation_id) on cms.invitation_sends to service_role;

-- ---------------------------------------------------------------------------
-- 2. Written with invitation.created and invitation.renewed (private.audit_invitations,
-- 20261215120000_editor_invitations.sql): keep the two triggers' conditions identical to its.
create function private.record_invitation_send()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into cms.invitation_sends (tenant_id, invitation_id) values (new.tenant_id, new.id);
  return null;
end;
$$;

revoke all on function private.record_invitation_send() from public, anon, authenticated, service_role;

create trigger invitations_send_insert
  after insert on cms.invitations
  for each row
  execute function private.record_invitation_send();

create trigger invitations_send_update
  after update on cms.invitations
  for each row
  when (new.attempt is distinct from old.attempt)
  execute function private.record_invitation_send();

-- ---------------------------------------------------------------------------
-- 3. The sends asked for until now, each at its event's time.
insert into cms.invitation_sends (tenant_id, invitation_id, sent_at)
select a.tenant_id, a.target_id, a.at
from cms.audit_log a
where a.action in ('invitation.created', 'invitation.renewed')
order by a.id;

-- ---------------------------------------------------------------------------
-- 4. api.invitation_create, as in 20261215120000_editor_invitations.sql but for what the limit counts.
-- Creates the invitation, or renews the open one, before its email is sent. { result } is:
--   created         with id and attempt: the caller now sends the email and reports it
--   revoked         the address is of someone whose editing of this tenant was ended
--   rate_limited    10 emails were asked for in the tenant in the last 24 hours, resends and cancelled
--                   invitations included (cms.invitation_sends); or the last one to this address was
--                   under a minute ago and didn't fail
--   tenant_inactive, not_found (no such tenant, or p_actor is no member of it)
create or replace function api.invitation_create(p_tenant_id uuid, p_email text, p_actor uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_email text := pg_catalog.lower(pg_catalog.btrim(p_email));
  v_status text;
  v_open cms.invitations;
  v_id uuid;
  v_attempt int;
begin
  if p_tenant_id is null or v_email is null or p_actor is null then
    raise exception 'p_tenant_id, p_email and p_actor are required' using errcode = '22023';
  end if;
  select t.status into v_status from cms.tenants t where t.id = p_tenant_id for no key update;
  if not found or not exists (select 1 from cms.memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor) then
    return pg_catalog.jsonb_build_object('result', 'not_found');
  end if;
  if v_status <> 'active' then
    return pg_catalog.jsonb_build_object('result', 'tenant_inactive');
  end if;
  if exists (select 1 from cms.revoked_editors r where r.tenant_id = p_tenant_id and r.email = v_email) then
    return pg_catalog.jsonb_build_object('result', 'revoked');
  end if;
  select * into v_open from cms.invitations i where i.tenant_id = p_tenant_id and i.email = v_email for update;
  if (v_open.id is not null and v_open.delivery <> 'failed' and v_open.requested_at > pg_catalog.now() - interval '1 minute')
     or (select pg_catalog.count(*) from cms.invitation_sends s
         where s.tenant_id = p_tenant_id and s.sent_at > pg_catalog.now() - interval '24 hours') >= 10 then
    return pg_catalog.jsonb_build_object('result', 'rate_limited');
  end if;
  if v_open.id is null then
    insert into cms.invitations (tenant_id, email, invited_by) values (p_tenant_id, v_email, p_actor)
    returning id, attempt into v_id, v_attempt;
  else
    update cms.invitations i
    set invited_by = p_actor, attempt = i.attempt + 1, requested_at = pg_catalog.now(), delivery = 'sending',
        expires_at = pg_catalog.now() + interval '7 days'
    where i.id = v_open.id
    returning i.id, i.attempt into v_id, v_attempt;
  end if;
  return pg_catalog.jsonb_build_object('result', 'created', 'id', v_id, 'attempt', v_attempt);
end;
$$;
