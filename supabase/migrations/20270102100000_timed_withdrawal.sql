-- „Taka af vef“ at a chosen time (programme increment 9: TM-01; decision 113, points 1 and 3; decision 118;
-- spec §4.3, §4.4, §4.5, §4.6, §6.1, §7.4, §8.3). Generic, every tenant.
--
--   1. The switch `scheduled_withdrawal`. No row is inserted: it is off.
--   2. cms.entry_schedules: what an editor has asked to happen to an entry at a time, while it waits.
--   3. cms.publish_requests.scheduled_for: the time a request was set for, when a schedule made it.
--   4. api.schedule_unpublish, api.unschedule_unpublish: set, change and cancel, by a member.
--   5. api.worker_fire_schedules: makes the ordinary request once the time has come.
--   6. api.entry_schedule_list and api.scheduled_request_list: what the editor reads.
--   7. The mail when such a withdrawal did not go through: a kind, what is due, and the claim.
--
-- **The rule.** A row here means one thing: the withdrawal is still to come. There are no states. The row
-- goes, in the transaction that ends the waiting, when
--   - its time came and the request was made (api.worker_fire_schedules);
--   - an editor cancelled it (api.unschedule_unpublish);
--   - the entry left the site before that, by whatever withdrawal (the trigger entries_end_schedule), so that
--     a time set for one publication never takes down a later one;
--   - the entry was deleted for good.
-- From then on the request is a request like any other, and all that is said of it is said by the readers of
-- requests. So nothing here can disagree with what the site shows, and nothing here claims an outcome.
-- An entry has at most one waiting. Setting a time again replaces it, whoever set it, and makes it the caller's.
-- It holds back nothing: the draft stays free to edit and to publish, and a new publication keeps the time.
--
-- **Firing decides nothing.** It makes an `unpublish` request in the name of the editor who set the time, and
-- api.worker_commit_unpublish does with it what it does with one asked for by hand (§6.2): it re-checks that
-- the tenant is active and that this editor is still a member, and the newest request wins. An editor who has
-- lost access withdraws nothing: the request is `rejected` as it is made, so it is never one that the trash or
-- anybody else takes to be on its way. The editors see it, and the operator is told of it.
-- While any request of the entry is undecided the row waits, so that firing cancels nobody's publication and
-- leaves nothing to a withdrawal that may yet be refused.
-- A tenant that is suspended when the time comes keeps the row, and it fires once the tenant is active again:
-- a withdrawal is never dropped for being late.
--
-- **service_role still can't ask for a publication or a withdrawal on its own.** It gains INSERT on
-- cms.publish_requests, on five columns, and private.check_scheduled_request refuses any row it inserts, as
-- the row finally stands, that doesn't match a waiting schedule whose time has come: the same entry, action,
-- editor and time. It has no INSERT or UPDATE on cms.entry_schedules, where only a member writes and
-- `set_by` is the session's.
--
-- Turning the switch off stops new times from being set. Those that wait still fire, and can be cancelled: an
-- editor has relied on them. To stop them all, see docs/operations.md, section 12.
--
-- Deploy order and compatibility. This migration first, then the code. Deployed code calls none of it, never
-- reads the new column, and calls api.editor_mail_claim with the kinds it has. A rolled back app doesn't fire: times
-- wait until the code is there again. Additive and forward-only: one table, one nullable column, four
-- functions and two views, two checks replaced by wider ones, and api.editor_mail_claim replaced with the
-- same signature. Every function is SECURITY INVOKER with search_path = '' and schema-qualified names; PUBLIC
-- has no EXECUTE through the global default privileges, and the other API roles are revoked explicitly.

-- Past 5 s the migration fails, whole, having changed nothing, and is simply run again.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The switch.
alter table cms.feature_switches
  drop constraint feature_switches_feature_known,
  add constraint feature_switches_feature_known check (feature in (
    'status_by_content', 'retention_expiry', 'housekeeping_off', 'shared_releases', 'send_again', 'asset_undo',
    'publish_mail', 'help_request', 'scheduled_withdrawal'));

-- ---------------------------------------------------------------------------
-- 2. What waits.
create table cms.entry_schedules (
  tenant_id uuid not null,
  entry_id uuid not null,
  action text not null default 'unpublish' constraint entry_schedules_action_known check (action = 'unpublish'),
  due_at timestamptz not null,
  -- Whose request it will be. No foreign key: whether they are still a member is asked at the commit.
  set_by uuid not null default auth.uid(),
  set_at timestamptz not null default now(),
  primary key (tenant_id, entry_id, action),
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id) on delete cascade
);
create index entry_schedules_due on cms.entry_schedules (due_at);

alter table cms.entry_schedules enable row level security;

-- The membership policy of the other tenant tables, verbatim, for each command.
create policy entry_schedules_select_member on cms.entry_schedules
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = entry_schedules.tenant_id and m.user_id = (select auth.uid())
  ));
create policy entry_schedules_insert_member on cms.entry_schedules
  for insert to authenticated
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = entry_schedules.tenant_id and m.user_id = (select auth.uid())
  ));
create policy entry_schedules_update_member on cms.entry_schedules
  for update to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = entry_schedules.tenant_id and m.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = entry_schedules.tenant_id and m.user_id = (select auth.uid())
  ));
create policy entry_schedules_delete_member on cms.entry_schedules
  for delete to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = entry_schedules.tenant_id and m.user_id = (select auth.uid())
  ));

-- service_role reads what is due and deletes what is over. It never makes one or changes one.
revoke all on cms.entry_schedules from public, anon, authenticated, service_role;
grant select, delete on cms.entry_schedules to authenticated, service_role;
grant insert (tenant_id, entry_id, action, due_at) on cms.entry_schedules to authenticated;
grant update (due_at, set_by, set_at) on cms.entry_schedules to authenticated;

-- Whoever set the time last is the session's user, whatever is sent (decision 11).
create trigger entry_schedules_force_actor
  before insert or update on cms.entry_schedules
  for each row execute function private.force_actor('set_by');
create trigger entry_schedules_check_actor
  after insert or update on cms.entry_schedules
  for each row execute function private.check_actor('set_by');

-- The entry has left the site: a withdrawal that waits has nothing left to do. In the transaction of the
-- commit that took it down, under the entry's lock.
create function private.end_schedule()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from cms.entry_schedules s where s.tenant_id = new.tenant_id and s.entry_id = new.id and s.action = 'unpublish';
  return null;
end;
$$;
revoke all on function private.end_schedule() from public, anon, authenticated, service_role;

create trigger entries_end_schedule
  after update on cms.entries
  for each row
  when (old.published_rev_id is not null and new.published_rev_id is null)
  execute function private.end_schedule();

-- ---------------------------------------------------------------------------
-- 3. The request a schedule made. Null for one asked for by hand, which no editor can set otherwise: the
-- column is in no grant of authenticated's.
alter table cms.publish_requests add column scheduled_for timestamptz;

grant insert (tenant_id, entry_id, action, requested_by, scheduled_for) on cms.publish_requests to service_role;

-- An AFTER trigger sees the row as it finally stands, whatever a BEFORE trigger did to it. By the database's clock.
create function private.check_scheduled_request()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (current_user = 'service_role' or new.scheduled_for is not null) and not exists (
    select 1 from cms.entry_schedules s
    where s.tenant_id = new.tenant_id and s.entry_id = new.entry_id and s.action = new.action
      and s.set_by = new.requested_by and s.due_at = new.scheduled_for
      and s.due_at <= pg_catalog.now()
  ) then
    raise exception 'publish_requests: no schedule asks for this' using errcode = '23514';
  end if;
  return null;
end;
$$;
revoke all on function private.check_scheduled_request() from public, anon, authenticated, service_role;

create trigger publish_requests_check_scheduled
  after insert on cms.publish_requests
  for each row
  execute function private.check_scheduled_request();

-- ---------------------------------------------------------------------------
-- 4. Set, change, cancel. The entry's row is locked first in each, as the commits and the firing do, so of a
-- change and a firing at once, the second sees what the first did.
--   not_found        no such entry for the caller
--   tenant_inactive, feature_off
--   not_published    nothing of it is on the site, or it is in the trash
--   due_past         the time is not after now, to the minute
--   due_far          more than five years away: a slip of the year
-- Answers the time as it was set: to the minute.
create function api.schedule_unpublish(p_entry_id uuid, p_due_at timestamptz)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_published_rev_id uuid;
  v_archived_at timestamptz;
  v_status text;
  v_due_at timestamptz := pg_catalog.date_trunc('minute', p_due_at);
begin
  if p_due_at is null then
    raise exception 'p_due_at is required' using errcode = '22023';
  end if;
  select e.tenant_id, e.published_rev_id, e.archived_at into v_tenant_id, v_published_rev_id, v_archived_at
  from cms.entries e
  where e.id = p_entry_id
  for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  if not exists (select 1 from cms.feature_switches f
                 where f.feature = 'scheduled_withdrawal' and (f.tenant_id is null or f.tenant_id = v_tenant_id)) then
    raise exception 'feature_off' using errcode = 'P0001';
  end if;
  if v_published_rev_id is null or v_archived_at is not null then
    raise exception 'not_published' using errcode = 'P0001';
  end if;
  if v_due_at <= pg_catalog.clock_timestamp() then
    raise exception 'due_past' using errcode = 'P0001';
  end if;
  if v_due_at > pg_catalog.clock_timestamp() + interval '5 years' then
    raise exception 'due_far' using errcode = 'P0001';
  end if;
  insert into cms.entry_schedules (tenant_id, entry_id, action, due_at)
  values (v_tenant_id, p_entry_id, 'unpublish', v_due_at)
  on conflict (tenant_id, entry_id, action)
    do update set due_at = excluded.due_at, set_by = (select auth.uid()), set_at = pg_catalog.now();
  return v_due_at;
end;
$$;

-- False when none waited: it was cancelled already, or its time came.
create function api.unschedule_unpublish(p_entry_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
begin
  select e.tenant_id into v_tenant_id from cms.entries e where e.id = p_entry_id for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  delete from cms.entry_schedules s
  where s.tenant_id = v_tenant_id and s.entry_id = p_entry_id and s.action = 'unpublish';
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The sweep, before it processes the pending requests. Each schedule whose time has come, by the
-- database's clock, in an active tenant: makes the request and deletes the row, both or neither.
-- At most p_limit (1 to 200) in one call and three a tenant, the tenants in turn. That is what
-- api.worker_claim_requests takes in one: a request not taken within the hour fails, and a row waits as long as it must.
-- Left for the next run: an entry that something else holds (skip locked), so this waits for nobody, and one with
-- a request undecided, which has an hour at most itself.
-- No request is made where there is nothing to withdraw. `rejected`: whoever set the time is no longer a member.
create function api.worker_fire_schedules(p_limit int default 50)
returns table (request_id uuid, tenant_id uuid, entry_id uuid, action text, scheduled_for timestamptz, rejected boolean)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_next record;
  v_schedule cms.entry_schedules;
begin
  for v_next in
    select d.tenant_id, d.entry_id
    from (
      select s.tenant_id, s.entry_id, s.due_at,
             pg_catalog.row_number() over (partition by s.tenant_id order by s.due_at, s.entry_id) as turn
      from cms.entry_schedules s
      join cms.tenants t on t.id = s.tenant_id
      where s.due_at <= pg_catalog.now() and t.status = 'active'
        and not exists (select 1 from cms.publish_requests r
                        where r.tenant_id = s.tenant_id and r.entry_id = s.entry_id and r.status in ('pending', 'validating'))
    ) d
    where d.turn <= 3
    order by d.turn, d.due_at, d.entry_id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  loop
    perform 1 from cms.entries e
    where e.tenant_id = v_next.tenant_id and e.id = v_next.entry_id
    for no key update skip locked;
    continue when not found;
    -- Read again under the entry's lock: it may have been cancelled, or set to another time.
    select s.* into v_schedule from cms.entry_schedules s
    where s.tenant_id = v_next.tenant_id and s.entry_id = v_next.entry_id and s.action = 'unpublish'
      and s.due_at <= pg_catalog.now();
    continue when not found;
    -- Asked for while this waited its turn: asked again now.
    continue when exists (select 1 from cms.publish_requests r
                          where r.tenant_id = v_next.tenant_id and r.entry_id = v_next.entry_id
                            and r.status in ('pending', 'validating'));
    if exists (select 1 from cms.entries e
               where e.tenant_id = v_next.tenant_id and e.id = v_next.entry_id and e.published_rev_id is not null) then
      tenant_id := v_schedule.tenant_id;
      entry_id := v_schedule.entry_id;
      insert into cms.publish_requests (tenant_id, entry_id, action, requested_by, scheduled_for)
      values (v_schedule.tenant_id, v_schedule.entry_id, 'unpublish', v_schedule.set_by, v_schedule.due_at)
      returning id into request_id;
      action := v_schedule.action;
      scheduled_for := v_schedule.due_at;
      -- As the commits ask it, and with their answer.
      rejected := not exists (select 1 from cms.memberships m
                              where m.tenant_id = v_schedule.tenant_id and m.user_id = v_schedule.set_by);
      if rejected then
        update cms.publish_requests r
        set status = 'rejected', error = pg_catalog.jsonb_build_object('code', 'forbidden')
        where r.id = request_id;
      end if;
      return next;
    end if;
    delete from cms.entry_schedules s
    where s.tenant_id = v_schedule.tenant_id and s.entry_id = v_schedule.entry_id and s.action = 'unpublish';
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. What waits, for the entry's page and „Á dagskrá“; and which requests a schedule made, for the history.
create view api.entry_schedule_list with (security_invoker = true) as
select s.tenant_id, s.entry_id, s.action, s.due_at, s.set_by
from cms.entry_schedules s
where exists (
  select 1 from cms.memberships m
  where m.tenant_id = s.tenant_id and m.user_id = (select auth.uid())
);

create view api.scheduled_request_list with (security_invoker = true) as
select r.id as request_id, r.tenant_id, r.entry_id, r.action, r.status, r.scheduled_for
from cms.publish_requests r
where r.scheduled_for is not null and exists (
  select 1 from cms.memberships m
  where m.tenant_id = r.tenant_id and m.user_id = (select auth.uid())
);
create index publish_requests_scheduled on cms.publish_requests (requested_at) where scheduled_for is not null;

-- ---------------------------------------------------------------------------
-- 7. The mail (decision 113, point 3: a failed scheduled withdrawal is mailed to whoever set it). Sent as the
-- publish mails are, behind the same switch, `publish_mail`.
alter table cms.editor_mails
  drop constraint editor_mails_kind_known,
  add constraint editor_mails_kind_known check (kind in (
    'publish_unconfirmed', 'publish_resolved', 'help_request', 'help_receipt', 'withdrawal_failed'));

-- The withdrawals a schedule made that somebody has to be told of at p_now, the tenants in turn. Each is its entry's newest
-- request, in an active tenant with the switch on, set by an account that is still a member, and
--   failed        it ended without being carried out (`failed`); or
--   unconfirmed   it was carried out here, and an hour after its time some active site has not confirmed that
--                 the entry is gone.
-- „Confirmed“ is as api.publication_status has it for a withdrawal on one site: the site's delivery lists the
-- entry among those it saw gone, or passed its live check with none of its own still open. That the two agree is
-- tested (tests/database/153_timed_withdrawal.test.sql).
-- Asked for the first time within three hours of the request, so that an old one is never mailed about, and
-- again for a mail whose sending failed, as in api.editor_mail_due.
create function api.editor_mail_withdrawals_due(p_now timestamptz, p_limit int default 20)
returns table (request_id uuid, outcome text)
language sql
stable
security invoker
set search_path = ''
as $$
  with candidate as (
    select r.id, r.tenant_id, r.entry_id, r.status, r.requested_at, r.release_id
    from cms.publish_requests r
    join cms.tenants t on t.id = r.tenant_id and t.status = 'active'
    left join cms.editor_mails m on m.kind = 'withdrawal_failed' and m.subject_id = r.id and m.user_id = r.requested_by
    where r.scheduled_for is not null and r.action = 'unpublish' and r.status in ('failed', 'committed')
      and r.requested_at > p_now - interval '72 hours'
      and case when m.id is null then r.requested_at > p_now - interval '3 hours'
               else m.state = 'failed' and m.attempts < 3 and m.attempted_at <= p_now - m.attempts * interval '10 minutes' end
      and exists (select 1 from cms.feature_switches f
                  where f.feature = 'publish_mail' and (f.tenant_id is null or f.tenant_id = r.tenant_id))
      and exists (select 1 from cms.memberships mb where mb.tenant_id = r.tenant_id and mb.user_id = r.requested_by)
      and not exists (select 1 from cms.publish_requests x
                      where x.tenant_id = r.tenant_id and x.entry_id = r.entry_id
                        and (x.requested_at, x.id) > (r.requested_at, r.id))
  ),
  due as (
    select c.id, c.tenant_id, c.requested_at, 'failed'::text as outcome
    from candidate c
    where c.status = 'failed'
    union all
    select c.id, c.tenant_id, c.requested_at, 'unconfirmed'
    from candidate c
    where c.status = 'committed' and c.requested_at <= p_now - interval '60 minutes'
      and exists (
        select 1
        from cms.sites s
        left join cms.site_deliveries d on d.tenant_id = s.tenant_id and d.site_id = s.id and d.release_id = c.release_id
        where s.tenant_id = c.tenant_id and s.active
          and not coalesce(
            (pg_catalog.jsonb_typeof(d.last_error -> 'withdrawn') = 'array' and d.last_error -> 'withdrawn' ? c.entry_id::text)
            or (d.live_status = 'ok'
                and not coalesce(pg_catalog.jsonb_typeof(d.last_error -> 'withdrawals') = 'array'
                                 and d.last_error -> 'withdrawals' @> pg_catalog.jsonb_build_array(
                                       pg_catalog.jsonb_build_object('entryId', c.entry_id::text)), false)),
            false)
      )
  )
  select o.id, o.outcome
  from (select d.*, pg_catalog.row_number() over (partition by d.tenant_id order by d.requested_at, d.id) as turn from due d) o
  order by o.turn, o.requested_at, o.id
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

-- The claim, from its one definition (20261229120000_editor_mail.sql) with only this kind added: `withdrawal_failed`,
-- with the id of a request a schedule made. The answers are the same.
create or replace function api.editor_mail_claim(p_kind text, p_subject_id uuid, p_now timestamptz)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_request cms.publish_requests;
  v_tenant cms.tenants;
  v_tenant_id uuid;
  v_user_id uuid;
  v_feature text;
  v_entry_type text;
  v_entry_title text;
  v_id uuid;
  v_attempt int;
begin
  if p_kind is null or p_subject_id is null or p_now is null then
    raise exception 'p_kind, p_subject_id and p_now are required' using errcode = '22023';
  end if;
  if p_kind in ('publish_unconfirmed', 'publish_resolved') then
    select * into v_request from cms.publish_requests r
    where r.id = p_subject_id and r.action = 'publish' and r.status = 'committed';
    if not found then
      return pg_catalog.jsonb_build_object('result', 'not_found');
    end if;
    v_tenant_id := v_request.tenant_id;
    v_user_id := v_request.requested_by;
    v_feature := 'publish_mail';
  elsif p_kind = 'withdrawal_failed' then
    select * into v_request from cms.publish_requests r
    where r.id = p_subject_id and r.action = 'unpublish' and r.scheduled_for is not null and r.status in ('failed', 'committed');
    if not found then
      return pg_catalog.jsonb_build_object('result', 'not_found');
    end if;
    v_tenant_id := v_request.tenant_id;
    v_user_id := v_request.requested_by;
    v_feature := 'publish_mail';
  elsif p_kind = 'help_receipt' then
    select m.tenant_id, m.user_id into v_tenant_id, v_user_id from cms.editor_mails m
    where m.kind = 'help_request' and m.subject_id = p_subject_id and m.state = 'sent';
    if not found then
      return pg_catalog.jsonb_build_object('result', 'not_found');
    end if;
    v_feature := 'help_request';
  else
    raise exception 'p_kind must be publish_unconfirmed, publish_resolved, withdrawal_failed or help_receipt' using errcode = '22023';
  end if;

  if not exists (select 1 from cms.feature_switches f
                 where f.feature = v_feature and (f.tenant_id is null or f.tenant_id = v_tenant_id)) then
    return pg_catalog.jsonb_build_object('result', 'feature_off');
  end if;
  select * into v_tenant from cms.tenants t where t.id = v_tenant_id;
  if v_tenant.status is distinct from 'active' then
    return pg_catalog.jsonb_build_object('result', 'tenant_inactive');
  end if;
  if not exists (select 1 from cms.memberships mb where mb.tenant_id = v_tenant_id and mb.user_id = v_user_id) then
    return pg_catalog.jsonb_build_object('result', 'not_member');
  end if;

  if v_feature = 'publish_mail' then
    if exists (select 1 from cms.publish_requests x
               where x.tenant_id = v_request.tenant_id and x.entry_id = v_request.entry_id
                 and (x.requested_at, x.id) > (v_request.requested_at, v_request.id)) then
      return pg_catalog.jsonb_build_object('result', 'superseded');
    end if;
    if p_kind = 'publish_resolved' and not exists (
         select 1 from cms.editor_mails m
         where m.kind = 'publish_unconfirmed' and m.subject_id = p_subject_id and m.user_id = v_user_id and m.state = 'sent') then
      return pg_catalog.jsonb_build_object('result', 'no_first_mail');
    end if;
    select e.type into v_entry_type from cms.entries e
    where e.tenant_id = v_request.tenant_id and e.id = v_request.entry_id;
    -- A withdrawal names no version: what it took down, or was to, is the last one published.
    select v.title into v_entry_title from cms.revisions v
    where v.tenant_id = v_request.tenant_id and v.entry_id = v_request.entry_id
      and (v.id = v_request.revision_id or p_kind = 'withdrawal_failed')
    order by v.committed_at desc, v.id desc
    limit 1;
  end if;

  -- The first claim inserts. Of two at once, one inserts; the other waits for it and inserts nothing.
  insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, attempted_at)
  values (v_tenant_id, v_user_id, p_kind, p_subject_id, p_now)
  on conflict (kind, subject_id, user_id) do nothing
  returning id, attempts into v_id, v_attempt;
  if v_id is null then
    -- Claimed before: only a definite failure with attempts left, and due, is taken again. Two at once:
    -- the second finds the row `sending`.
    update cms.editor_mails m
    set state = 'sending', attempts = m.attempts + 1, attempted_at = p_now
    where m.kind = p_kind and m.subject_id = p_subject_id and m.user_id = v_user_id
      and m.state = 'failed' and m.attempts < 3
      and m.attempted_at <= p_now - m.attempts * interval '10 minutes'
    returning m.id, m.attempts into v_id, v_attempt;
    if v_id is null then
      return pg_catalog.jsonb_build_object('result', 'duplicate');
    end if;
  end if;
  return pg_catalog.jsonb_build_object(
    'result', 'claimed', 'id', v_id, 'attempt', v_attempt,
    'tenant_id', v_tenant_id, 'tenant_slug', v_tenant.slug, 'tenant_name', v_tenant.name, 'user_id', v_user_id)
    || case when v_feature = 'publish_mail' then pg_catalog.jsonb_build_object(
         'entry_id', v_request.entry_id, 'entry_type', v_entry_type, 'entry_title', v_entry_title)
       else '{}'::jsonb end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Grants.
revoke all on api.entry_schedule_list, api.scheduled_request_list from public, anon, authenticated, service_role;
grant select on api.entry_schedule_list, api.scheduled_request_list to authenticated;

revoke all on function api.schedule_unpublish(uuid, timestamptz), api.unschedule_unpublish(uuid) from public, anon, service_role;
grant execute on function api.schedule_unpublish(uuid, timestamptz), api.unschedule_unpublish(uuid) to authenticated;
revoke all on function api.worker_fire_schedules(int), api.editor_mail_withdrawals_due(timestamptz, int) from public, anon, authenticated;
grant execute on function api.worker_fire_schedules(int), api.editor_mail_withdrawals_due(timestamptz, int) to service_role;
