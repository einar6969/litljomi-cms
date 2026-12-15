-- Self-service editor invitations (decision 94; architecture §4.3 to §4.7).
--
--   1. cms.invitations: an editor's invitation of an address to their own tenant. It gives no
--      access: the membership is made when the invitation is accepted. One open invitation per
--      tenant and address. The address is kept only while the invitation is open.
--   2. cms.revoked_editors: whose editing of a tenant was ended, by account and by the address they
--      had then. An invitation never reaches them again; only api.admin_grant_editor (or a
--      membership inserted by an operator) takes the record away. It is a table of its own, not
--      read from the audit log, so that it holds when an account's address changes or the account
--      is deleted, and is put back after a restore (docs/operations.md, section 7). The address
--      comes from admin_revoke_editor's caller, or from auth.users where the owner ends the
--      membership: service_role can't read that table, so the older api.admin_remove_membership,
--      which isn't given the address, now refuses.
--   3. Triggers: a membership's end writes 2 and cancels the person's own open invitations,
--      whoever ends it (the CLI, an owner's SQL, the hold after a restore); a membership's start
--      clears 2 for that account. The audit events of an invitation (§4.7).
--   4. api.invitation_*: service_role only. Privileged code verifies the session and passes the
--      editor as p_actor; each function checks the membership itself, as the purge does.
--   5. api.admin_grant_editor, api.admin_revoke_editor: what `provision editor` and
--      `provision remove-editor` call from now on. admin_add_membership stays as it was;
--      admin_remove_membership keeps its signature and refuses, so that every revocation from now on
--      holds by account and by address.
--
-- Nothing is granted to authenticated or anon, on the tables or the functions. No SECURITY DEFINER.
--
-- Locks: every function that creates, accepts or cancels an invitation, or grants or revokes an
-- editor, first locks the tenant's row FOR NO KEY UPDATE, so they run one at a time in a tenant: the
-- limit can't be passed by two requests at once, and a revocation and an acceptance have an order.
-- NO KEY UPDATE doesn't hold up the foreign-key checks of ordinary writes; it does wait for, and hold up,
-- what locks the row FOR SHARE or FOR UPDATE (a commit, a trash, a release's start), all short.

set local lock_timeout = '5s';

create table cms.invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references cms.tenants (id),
  -- Lowercase; null once the invitation is accepted or cancelled.
  email text check (email = pg_catalog.lower(email) and pg_catalog.length(email) <= 254
                    and email ~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  -- The editor who sent it last. No foreign key, as memberships.created_by.
  invited_by uuid not null,
  created_at timestamptz not null default now(),
  -- The latest email: which one it is, when it was asked for, and how the sending went. 'sending'
  -- that is never answered (the server stopped) is shown as failed after a minute.
  attempt int not null default 1 check (attempt >= 1),
  requested_at timestamptz not null default now(),
  delivery text not null default 'sending' check (delivery in ('sending', 'sent', 'failed')),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid,
  cancelled_at timestamptz,
  -- Null when nobody cancelled it by hand: the inviter's membership ended, or an operator acted.
  cancelled_by uuid,
  constraint invitations_accepted check ((accepted_at is null) = (accepted_by is null)),
  constraint invitations_cancelled check (cancelled_by is null or cancelled_at is not null),
  constraint invitations_one_end check (accepted_at is null or cancelled_at is null),
  constraint invitations_open_has_address check ((accepted_at is null and cancelled_at is null) = (email is not null))
);

-- One open invitation per tenant and address; and what waits for an address, across tenants.
create unique index invitations_open on cms.invitations (tenant_id, email) where email is not null;
create index invitations_email on cms.invitations (email) where email is not null;

create table cms.revoked_editors (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references cms.tenants (id),
  -- No foreign key: the record outlives the account.
  user_id uuid,
  email text check (email = pg_catalog.lower(email) and pg_catalog.length(email) between 1 and 320),
  revoked_at timestamptz not null default now(),
  constraint revoked_editors_names_someone check (user_id is not null or email is not null),
  constraint revoked_editors_once unique nulls not distinct (tenant_id, user_id, email)
);
create index revoked_editors_email on cms.revoked_editors (tenant_id, email) where email is not null;

alter table cms.invitations enable row level security;
alter table cms.revoked_editors enable row level security;

-- Grants: service_role only, per column where it writes. No delete on invitations.
revoke all on cms.invitations, cms.revoked_editors from public, anon, authenticated, service_role;
grant select on cms.invitations to service_role;
grant insert (tenant_id, email, invited_by) on cms.invitations to service_role;
grant update (email, invited_by, attempt, requested_at, delivery, expires_at, accepted_at, accepted_by, cancelled_at, cancelled_by)
  on cms.invitations to service_role;
grant select, delete on cms.revoked_editors to service_role;
grant insert (tenant_id, user_id, email) on cms.revoked_editors to service_role;

-- ---------------------------------------------------------------------------
-- A membership's end and start.

create function private.memberships_revocation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_email text;
begin
  if tg_op = 'DELETE' then
    -- The owner may read the address; service_role may not, and then the account alone is recorded.
    if pg_catalog.has_table_privilege('auth.users', 'select') then
      select nullif(pg_catalog.lower(u.email), '') into v_email from auth.users u where u.id = old.user_id;
    end if;
    insert into cms.revoked_editors (tenant_id, user_id, email) values (old.tenant_id, old.user_id, v_email)
    on conflict on constraint revoked_editors_once do nothing;
    update cms.invitations set cancelled_at = pg_catalog.now(), email = null
    where tenant_id = old.tenant_id and invited_by = old.user_id and email is not null;
  else
    delete from cms.revoked_editors r where r.tenant_id = new.tenant_id and r.user_id = new.user_id;
  end if;
  return null;
end;
$$;

create trigger memberships_revocation
  after insert or delete on cms.memberships
  for each row
  execute function private.memberships_revocation();

-- The editors revoked until now, from the audit log: each account whose latest membership event in
-- a tenant is a removal and that has no membership there, with the address it has now. An account deleted
-- since has none to read, and is recorded by its id alone: an accepted limitation (decision 94).
insert into cms.revoked_editors (tenant_id, user_id, email, revoked_at)
select l.tenant_id, l.target_id, nullif(pg_catalog.lower(u.email), ''), l.at
from (
  select distinct on (a.tenant_id, a.target_id) a.tenant_id, a.target_id, a.action, a.at
  from cms.audit_log a
  where a.target_type = 'membership' and a.tenant_id is not null and a.target_id is not null
    and a.action in ('membership.added', 'system.membership.added', 'membership.removed', 'system.membership.removed')
  order by a.tenant_id, a.target_id, a.id desc
) l
join cms.tenants t on t.id = l.tenant_id
left join auth.users u on u.id = l.target_id
where l.action in ('membership.removed', 'system.membership.removed')
  and not exists (select 1 from cms.memberships m where m.tenant_id = l.tenant_id and m.user_id = l.target_id);

-- ---------------------------------------------------------------------------
-- Audit (§4.7). The actor is the person the row names: the inviter, who cancelled, who accepted. An
-- invitation cancelled with nobody named is a system event. No address goes into the log, which
-- nothing can be taken out of.

create function private.audit_invitations()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id)
    values (new.tenant_id, new.invited_by, 'invitation.created', 'invitation', new.id);
    return null;
  end if;
  if new.attempt is distinct from old.attempt then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, new.invited_by, 'invitation.renewed', 'invitation', new.id,
            pg_catalog.jsonb_build_object('attempt', new.attempt));
  elsif new.delivery is distinct from old.delivery and new.delivery in ('sent', 'failed') then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, new.invited_by, 'invitation.' || case new.delivery when 'sent' then 'sent' else 'send_failed' end,
            'invitation', new.id, pg_catalog.jsonb_build_object('attempt', new.attempt));
  end if;
  if old.cancelled_at is null and new.cancelled_at is not null then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id)
    values (new.tenant_id, new.cancelled_by, 'invitation.cancelled', 'invitation', new.id);
  end if;
  if old.accepted_at is null and new.accepted_at is not null then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, new.accepted_by, 'invitation.accepted', 'invitation', new.id,
            pg_catalog.jsonb_build_object('invited_by', new.invited_by));
  end if;
  return null;
end;
$$;

create trigger invitations_audit
  after insert or update on cms.invitations
  for each row
  execute function private.audit_invitations();

-- As 20261102000700 wrote it, but for the actor of an added membership: the inviter, when this very
-- transaction accepted an invitation for the member (api.invitation_accept marks it first). Any
-- other addition is an operator's, with no actor, as before.
create or replace function private.audit_memberships()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id,
            (select i.invited_by from cms.invitations i
             where i.tenant_id = new.tenant_id and i.accepted_by = new.user_id and i.accepted_at = pg_catalog.now()
             limit 1),
            'membership.added', 'membership', new.user_id,
            pg_catalog.jsonb_build_object('role', new.role));
  else
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (old.tenant_id, null, 'membership.removed', 'membership', old.user_id,
            pg_catalog.jsonb_build_object('role', old.role));
  end if;
  return null;
end;
$$;

-- The limit's count reads these events (tenant_id, action and at, which service_role may read).
create index audit_log_invitation_emails on cms.audit_log (tenant_id, at)
  where action in ('invitation.created', 'invitation.renewed');

-- ---------------------------------------------------------------------------
-- The invitation functions.

-- What a tenant's editors see: its members' ids (their names and addresses are in Auth) and the open
-- invitations, expired ones included; and, for the privileged code alone, the accounts revoked.
-- Null when p_actor is no member of the tenant.
create function api.invitation_list(p_tenant_id uuid, p_actor uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'members', (select coalesce(pg_catalog.jsonb_agg(m.user_id order by m.created_at, m.user_id), '[]')
                from cms.memberships m where m.tenant_id = p_tenant_id),
    'invitations', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                      'id', i.id, 'email', i.email, 'requested_at', i.requested_at,
                      'delivery', case when i.delivery = 'sending' and i.requested_at < pg_catalog.now() - interval '1 minute'
                                       then 'failed' else i.delivery end,
                      'expired', i.expires_at <= pg_catalog.now()) order by i.created_at, i.id), '[]')
                    from cms.invitations i where i.tenant_id = p_tenant_id and i.email is not null),
    'revoked', (select coalesce(pg_catalog.jsonb_agg(distinct r.user_id), '[]')
                from cms.revoked_editors r where r.tenant_id = p_tenant_id and r.user_id is not null))
  where exists (select 1 from cms.memberships a where a.tenant_id = p_tenant_id and a.user_id = p_actor)
$$;

-- Creates the invitation, or renews the open one, before its email is sent. { result } is:
--   created         with id and attempt: the caller now sends the email and reports it
--   revoked         the address is of someone whose editing of this tenant was ended
--   rate_limited    10 emails were asked for in the tenant in the last 24 hours, resends and cancelled
--                   invitations included; or the last one to this address was under a minute ago and
--                   didn't fail
--   tenant_inactive, not_found (no such tenant, or p_actor is no member of it)
create function api.invitation_create(p_tenant_id uuid, p_email text, p_actor uuid)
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
     or (select pg_catalog.count(*) from cms.audit_log a
         where a.tenant_id = p_tenant_id and a.action in ('invitation.created', 'invitation.renewed')
           and a.at > pg_catalog.now() - interval '24 hours') >= 10 then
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

-- How the sending of one email went. Only the latest attempt counts, and only its first answer. It checks
-- nobody: the caller passes the id and attempt that invitation_create just gave it, never a request's.
create function api.invitation_delivery(p_invitation_id uuid, p_attempt int, p_sent boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_invitation_id is null or p_attempt is null or p_sent is null then
    raise exception 'p_invitation_id, p_attempt and p_sent are required' using errcode = '22023';
  end if;
  update cms.invitations i set delivery = case when p_sent then 'sent' else 'failed' end
  where i.id = p_invitation_id and i.attempt = p_attempt and i.delivery = 'sending';
end;
$$;

-- Cancels an open invitation, expired or not: 'cancelled' (again when it already was), 'accepted' when
-- it was accepted first, 'not_found' for none in this tenant or when p_actor is no member of it. It
-- never touches a membership.
create function api.invitation_cancel(p_tenant_id uuid, p_invitation_id uuid, p_actor uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_invitation cms.invitations;
begin
  if p_tenant_id is null or p_invitation_id is null or p_actor is null then
    raise exception 'p_tenant_id, p_invitation_id and p_actor are required' using errcode = '22023';
  end if;
  perform 1 from cms.tenants t where t.id = p_tenant_id for no key update;
  if not exists (select 1 from cms.memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor) then
    return 'not_found';
  end if;
  select * into v_invitation from cms.invitations i where i.id = p_invitation_id and i.tenant_id = p_tenant_id for update;
  if not found then
    return 'not_found';
  end if;
  if v_invitation.accepted_at is not null then
    return 'accepted';
  end if;
  if v_invitation.cancelled_at is null then
    update cms.invitations i set cancelled_at = pg_catalog.now(), cancelled_by = p_actor, email = null where i.id = p_invitation_id;
  end if;
  return 'cancelled';
end;
$$;

-- What waits for an account to accept: only what api.invitation_accept would accept. p_email is the
-- account's address as Auth has verified it.
create function api.invitation_pending(p_user_id uuid, p_email text)
returns table (id uuid, tenant_name text)
language sql
stable
security invoker
set search_path = ''
as $$
  select i.id, t.name
  from cms.invitations i
  join cms.tenants t on t.id = i.tenant_id and t.status = 'active'
  where p_user_id is not null and i.email = pg_catalog.lower(p_email) and i.expires_at > pg_catalog.now()
    and exists (select 1 from cms.memberships b where b.tenant_id = i.tenant_id and b.user_id = i.invited_by)
    and not exists (select 1 from cms.memberships m where m.tenant_id = i.tenant_id and m.user_id = p_user_id)
    and not exists (select 1 from cms.revoked_editors r
                    where r.tenant_id = i.tenant_id and (r.user_id = p_user_id or r.email = i.email))
  order by i.created_at, i.id
$$;

-- Accepts one invitation, and so one tenant: the membership is made here and nowhere else in the
-- self-service path. p_user_id and p_email are the account as Auth has verified it. { result } is:
--   accepted        with tenant_id, tenant_slug, tenant_name, invited_by and accepted_at. Once only: the
--                   caller sends the one notification on it
--   already_member  the account edits the tenant already; the invitation is cancelled
--   not_found       anything else, without saying what: no such invitation, another address's, accepted,
--                   cancelled or expired, the tenant suspended, the inviter no longer an editor there,
--                   or an account or address that was revoked
-- The membership is read before the revocations, each in its own statement: a revocation that commits
-- between them is then seen, so it can't be undone by an acceptance running beside it.
create function api.invitation_accept(p_invitation_id uuid, p_user_id uuid, p_email text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_email text := pg_catalog.lower(p_email);
  v_tenant cms.tenants;
  v_invitation cms.invitations;
  v_not_found constant jsonb := pg_catalog.jsonb_build_object('result', 'not_found');
begin
  if p_invitation_id is null or p_user_id is null or v_email is null then
    raise exception 'p_invitation_id, p_user_id and p_email are required' using errcode = '22023';
  end if;
  select t.* into v_tenant from cms.tenants t
  where t.id = (select i.tenant_id from cms.invitations i where i.id = p_invitation_id)
  for no key update;
  if not found or v_tenant.status <> 'active' then
    return v_not_found;
  end if;
  select * into v_invitation from cms.invitations i where i.id = p_invitation_id for update;
  if v_invitation.email is distinct from v_email or v_invitation.expires_at <= pg_catalog.now() then
    return v_not_found;
  end if;
  if exists (select 1 from cms.memberships m where m.tenant_id = v_tenant.id and m.user_id = p_user_id) then
    update cms.invitations i set cancelled_at = pg_catalog.now(), cancelled_by = p_user_id, email = null where i.id = p_invitation_id;
    return pg_catalog.jsonb_build_object('result', 'already_member', 'tenant_slug', v_tenant.slug);
  end if;
  if exists (select 1 from cms.revoked_editors r
             where r.tenant_id = v_tenant.id and (r.user_id = p_user_id or r.email = v_email)) then
    return v_not_found;
  end if;
  if not exists (select 1 from cms.memberships m where m.tenant_id = v_tenant.id and m.user_id = v_invitation.invited_by) then
    return v_not_found;
  end if;
  update cms.invitations i set accepted_at = pg_catalog.now(), accepted_by = p_user_id, email = null where i.id = p_invitation_id;
  insert into cms.memberships (tenant_id, user_id, created_by) values (v_tenant.id, p_user_id, v_invitation.invited_by);
  return pg_catalog.jsonb_build_object('result', 'accepted', 'tenant_id', v_tenant.id, 'tenant_slug', v_tenant.slug,
    'tenant_name', v_tenant.name, 'invited_by', v_invitation.invited_by, 'accepted_at', pg_catalog.now());
end;
$$;

-- ---------------------------------------------------------------------------
-- The operator's two: `provision editor` and `provision remove-editor`.

-- Gives an account an editor's membership and takes away what was recorded of its revocation: by that
-- account, and by its address where no account is named. Another account's record stays, also when it has
-- this address (a shared one, used by someone else before), or giving one person access would undo
-- another's revocation. An open invitation to the address has then no purpose and is cancelled. An
-- existing membership stays. not_found for no such tenant; an unknown user fails the foreign key (23503).
create function api.admin_grant_editor(p_tenant_id uuid, p_user_id uuid, p_email text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_email text := nullif(pg_catalog.lower(pg_catalog.btrim(p_email)), '');
begin
  if p_user_id is null then
    raise exception 'p_user_id is required' using errcode = '22023';
  end if;
  perform 1 from cms.tenants t where t.id = p_tenant_id for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  delete from cms.revoked_editors r
  where r.tenant_id = p_tenant_id and (r.user_id = p_user_id or (r.user_id is null and r.email = v_email));
  update cms.invitations i set cancelled_at = pg_catalog.now(), email = null where i.tenant_id = p_tenant_id and i.email = v_email;
  insert into cms.memberships (tenant_id, user_id) values (p_tenant_id, p_user_id)
  on conflict (tenant_id, user_id) do nothing;
end;
$$;

-- Ends an editor's membership and records the revocation, by account and by address; an open
-- invitation to the address is cancelled. With no account (one that is deleted, or was made and
-- revoked after the backup a restore brought back) it records the address alone. True when a
-- membership was removed. The address is required (22023): without it a revocation would hold only until
-- the account is deleted or its address changes. not_found for no such tenant.
create function api.admin_revoke_editor(p_tenant_id uuid, p_user_id uuid, p_email text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_email text := nullif(pg_catalog.lower(pg_catalog.btrim(p_email)), '');
  v_removed boolean := false;
begin
  if v_email is null then
    raise exception 'p_email is required' using errcode = '22023';
  end if;
  perform 1 from cms.tenants t where t.id = p_tenant_id for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_user_id is not null then
    delete from cms.memberships m where m.tenant_id = p_tenant_id and m.user_id = p_user_id;
    v_removed := found;
  end if;
  insert into cms.revoked_editors (tenant_id, user_id, email) values (p_tenant_id, p_user_id, v_email)
  on conflict on constraint revoked_editors_once do nothing;
  update cms.invitations i set cancelled_at = pg_catalog.now(), email = null where i.tenant_id = p_tenant_id and i.email = v_email;
  return v_removed;
end;
$$;

-- Retired: it isn't given the address, so a revocation it made would not hold for one. The signature and the
-- grant stay, so an older CLI is told instead of finding nothing.
create or replace function api.admin_remove_membership(p_tenant_id uuid, p_user_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  raise exception 'use_admin_revoke_editor' using errcode = 'P0001';
end;
$$;

grant execute on function
  api.invitation_list(uuid, uuid),
  api.invitation_create(uuid, text, uuid),
  api.invitation_delivery(uuid, int, boolean),
  api.invitation_cancel(uuid, uuid, uuid),
  api.invitation_pending(uuid, text),
  api.invitation_accept(uuid, uuid, text),
  api.admin_grant_editor(uuid, uuid, text),
  api.admin_revoke_editor(uuid, uuid, text)
  to service_role;
