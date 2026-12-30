-- „Birta“ at a chosen time (programme increment 9: TM-02; decision 113, points 1 to 3; decision 118;
-- spec §4.3, §4.5, §4.6, §5.5, §6.1, §7.4). Generic, every tenant.
--
--   1. The switch `scheduled_publishing`. No row is inserted: it is off.
--   2. cms.entry_schedules takes a second action, `publish`, with the draft version it is for.
--   3. The draft is locked from then on, until the publication is decided or cancelled.
--   4. api.schedule_publish, api.unschedule_publish: set, change and cancel, by a member.
--   5. api.schedule_unpublish, api.worker_fire_schedules and the check of the requests, for both actions.
--   6. The mail when such a publication did not go through.
--
-- **The rule** is the withdrawal's (20270102100000_timed_withdrawal.sql): a row means that the publication is still to
-- come, and nothing else. It goes when its time came and the request was made, when an editor cancels it, when
-- the entry is published in any other way, when it is put in the trash, and with the entry.
--
-- **What was set is what is published.** From the moment a time is set, nothing changes the draft: any update of it is
-- refused (`draft_locked`), by whatever role and way, while the row waits and while the request made of it is
-- undecided. An editor who wants to change something cancels first, knowingly. So the version the row names is the
-- draft's all along, and nobody finds that an edit had silently ended the plan. No save slips by: setting a time
-- locks the draft's row and reads its version under that lock, so a save that came first is seen
-- (`version_conflict`), and one that comes after finds the row (the trigger below runs after the update, in a new
-- snapshot).
--
-- **Both can wait.** The publication comes first, always (`due_order`): an entry that is not on the site yet can
-- be given both, one after the other. Cancelling the publication of such an entry cancels the withdrawal with it, and
-- so does a publication that is decided without being carried out. An entry that is taken off its site takes both
-- with it: what was to be published was to change what is there. So a withdrawal waits only while the entry is on the
-- site or a publication of it is still to come.
--
-- **Two entries due together.** A publication waits while an entry its draft refers to is due itself, or on its way,
-- for ten minutes at most: then it is asked for, and refused like any other whose reference isn't on the site.
--
-- **Late.** A withdrawal happens however late. A publication does not: more than a day after its time it is asked
-- for and refused by the worker (`schedule_late`), so that what was meant for a day doesn't appear weeks after it.
--
-- Turning the switch off stops new times from being set. Those that wait still fire, and can be cancelled.
--
-- Deploy order and compatibility. This migration first, then the code. Deployed code sets no publication, so no draft is
-- locked until the switch is on. A rolled back app fires what waits, both actions, since the function is the
-- database's; it has no word for `draft_locked` and shows a save's general failure. So cancel what waits, or take
-- the switch back and let it pass, before rolling the code back past this (docs/operations.md, section 12).
-- Additive and forward-only: one nullable column, two checks and the column grants widened, one view given a column, five
-- functions replaced with the same signature, six functions and three triggers added.

-- Past 5 s the migration fails, whole, having changed nothing, and is simply run again.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The switch.
alter table cms.feature_switches
  drop constraint feature_switches_feature_known,
  add constraint feature_switches_feature_known check (feature in (
    'status_by_content', 'retention_expiry', 'housekeeping_off', 'shared_releases', 'send_again', 'asset_undo',
    'publish_mail', 'help_request', 'scheduled_withdrawal', 'scheduled_publishing'));

-- ---------------------------------------------------------------------------
-- 2. What waits. A withdrawal names no version: it takes down what is published by then.
alter table cms.entry_schedules
  add column draft_version int,
  drop constraint entry_schedules_action_known,
  add constraint entry_schedules_action_known check (action in ('publish', 'unpublish')),
  add constraint entry_schedules_version check ((action = 'publish') = (draft_version is not null));
grant insert (draft_version) on cms.entry_schedules to authenticated;
grant update (draft_version) on cms.entry_schedules to authenticated;
grant insert (draft_version) on cms.publish_requests to service_role;

-- ---------------------------------------------------------------------------
-- 3. The lock. One statement for both questions: firing deletes the row and makes the request in one transaction, and two
-- statements could each look on the wrong side of it.
create function private.check_draft_unlocked()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (select 1 from cms.entry_schedules s
             where s.tenant_id = new.tenant_id and s.entry_id = new.entry_id and s.action = 'publish')
     or exists (select 1 from cms.publish_requests r
                where r.tenant_id = new.tenant_id and r.entry_id = new.entry_id
                  and r.action = 'publish' and r.scheduled_for is not null and r.status in ('pending', 'validating')) then
    raise exception 'draft_locked' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
revoke all on function private.check_draft_unlocked() from public, anon, authenticated, service_role;
create trigger drafts_check_unlocked
  after update on cms.drafts
  for each row
  execute function private.check_draft_unlocked();

-- Published, however it came about, or put in the trash: a publication that waits has nothing left to do. A withdrawal
-- that was to follow it, of an entry that isn't on the site, goes to the trash with it.
create function private.end_publish_schedule()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from cms.entry_schedules s
  where s.tenant_id = new.tenant_id and s.entry_id = new.id
    and (s.action = 'publish' or new.published_rev_id is null);
  return null;
end;
$$;
revoke all on function private.end_publish_schedule() from public, anon, authenticated, service_role;
create trigger entries_end_publish_schedule
  after update on cms.entries
  for each row
  when (new.published_rev_id is not null and new.published_rev_id is distinct from old.published_rev_id
        or new.archived_at is not null and old.archived_at is null)
  execute function private.end_publish_schedule();

-- As before (20270102100000_timed_withdrawal.sql, 2), for both: an entry that leaves the site takes with it what was to
-- be published, too. Only a withdrawal asked for by hand can come before a publication that waits, and the editor is
-- told so as they ask for it.
create or replace function private.end_schedule()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from cms.entry_schedules s
  where s.tenant_id = new.tenant_id and s.entry_id = new.id;
  return null;
end;
$$;

-- The same where a request decides it. A withdrawal of an entry that isn't on the site yet (a publication of it was on
-- its way) takes nothing down, but whoever asked for it wants the entry off the site: nothing waits after it.
-- And a publication that is decided and not carried out: the withdrawal that was to follow it has nothing left to
-- take down, unless the entry is on the site, or another publication of it is still to come.
create function private.end_following_schedule()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.action = 'unpublish' then
    delete from cms.entry_schedules s where s.tenant_id = new.tenant_id and s.entry_id = new.entry_id;
    return null;
  end if;
  delete from cms.entry_schedules s
  where s.tenant_id = new.tenant_id and s.entry_id = new.entry_id and s.action = 'unpublish'
    and exists (select 1 from cms.entries e
                where e.tenant_id = new.tenant_id and e.id = new.entry_id and e.published_rev_id is null)
    and not exists (select 1 from cms.entry_schedules p
                    where p.tenant_id = new.tenant_id and p.entry_id = new.entry_id and p.action = 'publish')
    and not exists (select 1 from cms.publish_requests r
                    where r.tenant_id = new.tenant_id and r.entry_id = new.entry_id
                      and r.action = 'publish' and r.status in ('pending', 'validating'));
  return null;
end;
$$;
revoke all on function private.end_following_schedule() from public, anon, authenticated, service_role;
create trigger publish_requests_end_following_schedule
  after update on cms.publish_requests
  for each row
  when (old.status in ('pending', 'validating')
        and (new.action = 'publish' and new.status not in ('pending', 'validating', 'committed')
             or new.action = 'unpublish' and (new.status = 'committed' or new.status = 'superseded' and new.error ->> 'code' = 'not_published')))
  execute function private.end_following_schedule();

-- ---------------------------------------------------------------------------
-- 4. Set, change, cancel. The entry's row first, then the draft's, as the commit of a publish does.
--   not_found, tenant_inactive, feature_off
--   trashed            the entry is in the trash
--   in_flight          a request of the entry is undecided
--   version_conflict   the draft is at another version than the one named
--   no_changes         that very version is on the site
--   due_past, due_far  as for a withdrawal
--   due_order          the entry is to leave the site at that time or before it
--   reference_waits    the draft refers to an entry that is not on the site and is not to be by then
-- A change of the time names the same version: the draft is locked. Answers the time as it was set.
create function api.schedule_publish(p_entry_id uuid, p_expected_version int, p_due_at timestamptz)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_entry record;
  v_status text;
  v_version int;
  v_due_at timestamptz := pg_catalog.date_trunc('minute', p_due_at);
begin
  if p_due_at is null or p_expected_version is null then
    raise exception 'p_expected_version and p_due_at are required' using errcode = '22023';
  end if;
  select e.tenant_id, e.published_rev_id, e.published_draft_version, e.archived_at into v_entry
  from cms.entries e
  where e.id = p_entry_id
  for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_entry.tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  if not exists (select 1 from cms.feature_switches f
                 where f.feature = 'scheduled_publishing' and (f.tenant_id is null or f.tenant_id = v_entry.tenant_id)) then
    raise exception 'feature_off' using errcode = 'P0001';
  end if;
  if v_entry.archived_at is not null then
    raise exception 'trashed' using errcode = 'P0001';
  end if;
  select d.version into v_version from cms.drafts d
  where d.tenant_id = v_entry.tenant_id and d.entry_id = p_entry_id
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if exists (select 1 from cms.publish_requests r
             where r.tenant_id = v_entry.tenant_id and r.entry_id = p_entry_id and r.status in ('pending', 'validating')) then
    raise exception 'in_flight' using errcode = 'P0001';
  end if;
  if v_version <> p_expected_version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  if v_entry.published_rev_id is not null and v_entry.published_draft_version = v_version then
    raise exception 'no_changes' using errcode = 'P0001';
  end if;
  if v_due_at <= pg_catalog.clock_timestamp() then
    raise exception 'due_past' using errcode = 'P0001';
  end if;
  if v_due_at > pg_catalog.clock_timestamp() + interval '5 years' then
    raise exception 'due_far' using errcode = 'P0001';
  end if;
  if exists (select 1 from cms.entry_schedules s
             where s.tenant_id = v_entry.tenant_id and s.entry_id = p_entry_id and s.action = 'unpublish' and s.due_at <= v_due_at) then
    raise exception 'due_order' using errcode = 'P0001';
  end if;
  -- The commit would refuse it. Said now, to somebody who can do something about it.
  if exists (select 1 from cms.draft_refs f
             join cms.entries o on o.tenant_id = f.tenant_id and o.id = f.target_entry_id
             where f.tenant_id = v_entry.tenant_id and f.entry_id = p_entry_id and o.id <> p_entry_id
               and (o.archived_at is not null or (o.published_rev_id is null and not exists (
                      select 1 from cms.entry_schedules w
                      where w.tenant_id = o.tenant_id and w.entry_id = o.id and w.action = 'publish' and w.due_at <= v_due_at)))) then
    raise exception 'reference_waits' using errcode = 'P0001';
  end if;
  insert into cms.entry_schedules (tenant_id, entry_id, action, due_at, draft_version)
  values (v_entry.tenant_id, p_entry_id, 'publish', v_due_at, v_version)
  on conflict (tenant_id, entry_id, action)
    do update set due_at = excluded.due_at, draft_version = excluded.draft_version,
                  set_by = (select auth.uid()), set_at = pg_catalog.now();
  return v_due_at;
end;
$$;

-- False when none waited: it was cancelled already, or its time came. Of an entry that is not on the site, the
-- withdrawal that was to follow goes with it.
create function api.unschedule_publish(p_entry_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_published_rev_id uuid;
begin
  select e.tenant_id, e.published_rev_id into v_tenant_id, v_published_rev_id from cms.entries e where e.id = p_entry_id for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  delete from cms.entry_schedules s
  where s.tenant_id = v_tenant_id and s.entry_id = p_entry_id and s.action = 'publish';
  if not found then
    return false;
  end if;
  if v_published_rev_id is null then
    delete from cms.entry_schedules s where s.tenant_id = v_tenant_id and s.entry_id = p_entry_id;
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The withdrawal's functions, for both. A withdrawal can be set for an entry whose publication waits, after it.
create or replace function api.schedule_unpublish(p_entry_id uuid, p_due_at timestamptz)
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
  v_publish_at timestamptz;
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
  select s.due_at into v_publish_at from cms.entry_schedules s
  where s.tenant_id = v_tenant_id and s.entry_id = p_entry_id and s.action = 'publish';
  if v_archived_at is not null or (v_published_rev_id is null and v_publish_at is null) then
    raise exception 'not_published' using errcode = 'P0001';
  end if;
  if v_due_at <= pg_catalog.clock_timestamp() then
    raise exception 'due_past' using errcode = 'P0001';
  end if;
  if v_due_at <= v_publish_at then
    raise exception 'due_order' using errcode = 'P0001';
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

-- As before, and the version is the one the time was set for.
create or replace function private.check_scheduled_request()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (current_user = 'service_role' or new.scheduled_for is not null) and not exists (
    select 1 from cms.entry_schedules s
    where s.tenant_id = new.tenant_id and s.entry_id = new.entry_id and s.action = new.action
      and s.draft_version is not distinct from new.draft_version
      and s.set_by = new.requested_by and s.due_at = new.scheduled_for
      and s.due_at <= pg_catalog.now()
  ) then
    raise exception 'publish_requests: no schedule asks for this' using errcode = '23514';
  end if;
  return null;
end;
$$;

-- The sweep, as before (20270102100000_timed_withdrawal.sql, 5), for both actions: at most p_limit in one call and
-- three a tenant, the tenants in turn, and nothing of an entry with a request undecided. So of an entry with both due,
-- the publication is asked for first, and the withdrawal once that is decided. A publication whose draft refers to an
-- entry that is itself due or on its way, and not on the site, is left for the next run for ten minutes.
create or replace function api.worker_fire_schedules(p_limit int default 50)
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
      select s.tenant_id, s.entry_id, min(s.due_at) as due_at,
             pg_catalog.row_number() over (partition by s.tenant_id order by min(s.due_at), s.entry_id) as turn
      from cms.entry_schedules s
      join cms.tenants t on t.id = s.tenant_id
      where s.due_at <= pg_catalog.now() and t.status = 'active'
        and not exists (select 1 from cms.publish_requests r
                        where r.tenant_id = s.tenant_id and r.entry_id = s.entry_id and r.status in ('pending', 'validating'))
        -- While its publication waits, for its own time or below, a withdrawal waits with it.
        and not (s.action = 'unpublish' and exists (
              select 1 from cms.entry_schedules p
              where p.tenant_id = s.tenant_id and p.entry_id = s.entry_id and p.action = 'publish'))
        and not (s.action = 'publish' and s.due_at > pg_catalog.now() - interval '10 minutes' and exists (
              select 1
              from cms.draft_refs f
              join cms.entries o on o.tenant_id = f.tenant_id and o.id = f.target_entry_id
              where f.tenant_id = s.tenant_id and f.entry_id = s.entry_id
                and o.id <> s.entry_id and o.published_rev_id is null
                and (exists (select 1 from cms.entry_schedules w
                             where w.tenant_id = o.tenant_id and w.entry_id = o.id and w.action = 'publish' and w.due_at <= pg_catalog.now())
                     or exists (select 1 from cms.publish_requests w
                                where w.tenant_id = o.tenant_id and w.entry_id = o.id and w.action = 'publish'
                                  and w.status in ('pending', 'validating')))))
      group by s.tenant_id, s.entry_id
    ) d
    where d.turn <= 3
    order by d.turn, d.due_at, d.entry_id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  loop
    perform 1 from cms.entries e
    where e.tenant_id = v_next.tenant_id and e.id = v_next.entry_id
    for no key update skip locked;
    continue when not found;
    -- Read again under the entry's lock: it may have been cancelled, or set to another time. The publication
    -- first: its time is always before the withdrawal's.
    select s.* into v_schedule from cms.entry_schedules s
    where s.tenant_id = v_next.tenant_id and s.entry_id = v_next.entry_id and s.due_at <= pg_catalog.now()
    order by s.due_at, s.action
    limit 1;
    continue when not found;
    -- Asked for while this waited its turn: asked again now.
    continue when exists (select 1 from cms.publish_requests r
                          where r.tenant_id = v_next.tenant_id and r.entry_id = v_next.entry_id
                            and r.status in ('pending', 'validating'));
    if v_schedule.action = 'publish' or exists (
         select 1 from cms.entries e
         where e.tenant_id = v_next.tenant_id and e.id = v_next.entry_id and e.published_rev_id is not null) then
      tenant_id := v_schedule.tenant_id;
      entry_id := v_schedule.entry_id;
      insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, scheduled_for)
      values (v_schedule.tenant_id, v_schedule.entry_id, v_schedule.action, v_schedule.draft_version, v_schedule.set_by, v_schedule.due_at)
      returning id into request_id;
      action := v_schedule.action;
      scheduled_for := v_schedule.due_at;
      -- As the commits ask it, and with their answer.
      rejected := not exists (select 1 from cms.memberships m
                              where m.tenant_id = v_schedule.tenant_id and m.user_id = v_schedule.set_by);
    else
      request_id := null;
    end if;
    -- Before the refusal, which ends the withdrawal that was to follow only once no publication waits.
    delete from cms.entry_schedules s
    where s.tenant_id = v_schedule.tenant_id and s.entry_id = v_schedule.entry_id and s.action = v_schedule.action;
    if request_id is not null then
      if rejected then
        update cms.publish_requests r
        set status = 'rejected', error = pg_catalog.jsonb_build_object('code', 'forbidden')
        where r.id = request_id;
      end if;
      return next;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- What waits and what became of it, as before, with the version and the reason.
create or replace view api.entry_schedule_list with (security_invoker = true) as
select s.tenant_id, s.entry_id, s.action, s.due_at, s.set_by, s.draft_version
from cms.entry_schedules s
where exists (
  select 1 from cms.memberships m
  where m.tenant_id = s.tenant_id and m.user_id = (select auth.uid())
);

-- ---------------------------------------------------------------------------
-- 6. The mail (decision 113, point 3: a failed scheduled publication is mailed to whoever set it), behind `publish_mail`.
-- One that was carried out and not seen on the site within the hour has its mail already (`publish_unconfirmed`).
alter table cms.editor_mails
  drop constraint editor_mails_kind_known,
  add constraint editor_mails_kind_known check (kind in (
    'publish_unconfirmed', 'publish_resolved', 'help_request', 'help_receipt', 'withdrawal_failed', 'publication_failed'));

-- The publications a schedule made that ended without being carried out, by the rules of
-- api.editor_mail_withdrawals_due: its entry's newest request, an active tenant with the switch on, set by an account that
-- is still a member; asked for the first time within three hours, and again for a mail whose sending failed.
create function api.editor_mail_publications_due(p_now timestamptz, p_limit int default 20)
returns table (request_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select o.id
  from (
    select r.id, r.requested_at, pg_catalog.row_number() over (partition by r.tenant_id order by r.requested_at, r.id) as turn
    from cms.publish_requests r
    join cms.tenants t on t.id = r.tenant_id and t.status = 'active'
    left join cms.editor_mails m on m.kind = 'publication_failed' and m.subject_id = r.id and m.user_id = r.requested_by
    where r.scheduled_for is not null and r.action = 'publish' and r.status in ('failed', 'failed_validation')
      and r.requested_at > p_now - interval '72 hours'
      and case when m.id is null then r.requested_at > p_now - interval '3 hours'
               else m.state = 'failed' and m.attempts < 3 and m.attempted_at <= p_now - m.attempts * interval '10 minutes' end
      and exists (select 1 from cms.feature_switches f
                  where f.feature = 'publish_mail' and (f.tenant_id is null or f.tenant_id = r.tenant_id))
      and exists (select 1 from cms.memberships mb where mb.tenant_id = r.tenant_id and mb.user_id = r.requested_by)
      and not exists (select 1 from cms.publish_requests x
                      where x.tenant_id = r.tenant_id and x.entry_id = r.entry_id
                        and (x.requested_at, x.id) > (r.requested_at, r.id))
  ) o
  order by o.turn, o.requested_at, o.id
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;

-- The claim, from its one definition (20270102100000_timed_withdrawal.sql) with only this kind added. Nothing was
-- published by the request, so the title is the draft's, which the editor saw when setting the time.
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
  elsif p_kind = 'publication_failed' then
    select * into v_request from cms.publish_requests r
    where r.id = p_subject_id and r.action = 'publish' and r.scheduled_for is not null and r.status in ('failed', 'failed_validation');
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
    raise exception 'p_kind must be publish_unconfirmed, publish_resolved, withdrawal_failed, publication_failed or help_receipt' using errcode = '22023';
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
    if p_kind = 'publication_failed' then
      select d.title into v_entry_title from cms.drafts d
      where d.tenant_id = v_request.tenant_id and d.entry_id = v_request.entry_id;
    end if;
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
-- 7. Grants.
revoke all on function api.schedule_publish(uuid, int, timestamptz), api.unschedule_publish(uuid) from public, anon, service_role;
grant execute on function api.schedule_publish(uuid, int, timestamptz), api.unschedule_publish(uuid) to authenticated;
revoke all on function api.editor_mail_publications_due(timestamptz, int) from public, anon, authenticated;
grant execute on function api.editor_mail_publications_due(timestamptz, int) to service_role;
