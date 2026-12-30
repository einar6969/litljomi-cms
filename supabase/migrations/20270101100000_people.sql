-- People working together (programme increment 8: PP-04, PP-05, PP-06, PP-07, NV-07, TM-03, TM-04;
-- decision 117; spec §4.3, §4.4, §4.5, §4.6, §8.3). Generic, every tenant.
--
--   1. cms.entry_notes: a note on an entry or on one of its fields, with its author and day. With a date it
--      is a review reminder. Anyone who edits the tenant can remove one; only its author can change it.
--   2. cms.type_confirmations: „Allt rétt“, who last confirmed that a type's content is right, and when.
--      One row for each type: the latest, never a history.
--   3. cms.editor_visits and cms.editor_seen: for each editor, since when their present visit counts what is
--      new to them, and the draft versions they have seen in it.
--   4. cms.entry_presence: who has an entry open now. cms.presence_windows: which entries an editor has just asked
--      that about, for the limit below.
--   5. The functions and the two views that reach them.
--
-- **What is stored about people serves the editorial experience only (decision 117.3).** It must not become a
-- means of watching anyone's work, and that is kept by what can be asked, not by who promises what:
--   - Presence has no view. Its one reader, api.open_entry, answers for the one entry its caller says they have
--     open, and with accounts, never with a time. A row counts for 90 seconds and is deleted by the sweep after
--     five minutes, so there is nothing to look back on.
--   - Nor is it easily asked over and over about a whole site: in each window of ten minutes it answers for 10
--     different entries, whoever asks and whether or not they leave each at once, and for any other says nobody.
--     **What is left is inherent:** an editor who asks about one entry learns who is in it, so a script could
--     follow the 10 it chose, which on a site of 10 entries or fewer is all of them. No limit closes that; the
--     editor itself asks only about the entry on the screen.
--   - Nobody but the editor themselves can learn of their visits or what they have seen: the policies compare
--     the row's own account, no view shows them, and api.changes_since_visit answers for its caller. What a
--     visit saw is deleted when the next one begins.
--   - Notes and confirmations are shown by the day, never the time of day.
--   - service_role reads none of it: of presence and of the windows it may delete what is over, by the time alone,
--     and it has nothing on the other four tables. No admin_* function, no console policy.
--   - No audit event and no activity row is written for any of it.
--   - All of it goes with the membership or the entry it belongs to.
--   - To count those 10, cms.presence_windows holds the ids asked about in the editor's present window. **It is no
--     history** (Einar, 2026-12-30): one row an editor, written over when the next window begins, and deleted by the
--     sweep once its ten minutes are over, whether or not the editor ever comes back. Nothing but api.open_entry reads
--     it, for the count alone; no answer, view or count shows it.
-- A new reader of any of these is a new decision of Einar's, not a migration like another.
--
-- **Litljómi's account** (`litljomi_account` in the session's `app_metadata`, decision 94) is never named for
-- having an entry open, so its presence is not even stored. That mark decides nothing about access here: such
-- an account reads and writes what any editor of the tenant does, but for that one row.
--
-- **„Changed since your last visit“** is one rule, for the start page's list and the lists' dots alike: a draft
-- that somebody else was the last to save, after the visit's `since`, at a version the editor has not opened.
-- A visit ends after six hours without a sign of the editor, and the next one's `since` is that last sign.
-- Who changed it is the draft's last saver (`drafts.updated_by`), all that a draft records (decision 117.5);
-- a draft last written with no person behind it (the CLI's migration) is nobody's change and not listed.
--
-- Deploy order and compatibility. This migration first, then the code. Deployed code calls none of it.
-- Additive and forward-only: six tables with their policies and grants, ten functions and two views. Every
-- function is SECURITY INVOKER with search_path = '' and schema-qualified names; PUBLIC has no EXECUTE through
-- the global default privileges, and the other API roles are revoked explicitly.

-- The foreign keys lock cms.entries and cms.memberships for a moment. Past 5 s the migration fails, whole,
-- having changed nothing, and is simply run again.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Notes. Never part of the document: they are in no draft, revision, release, preview or search.
create table cms.entry_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  entry_id uuid not null,
  -- The field it is on, by its key in the type; null for the entry itself.
  field text constraint entry_notes_field_shape check (field ~ '^[A-Za-z0-9_-]{1,64}$'),
  text text not null constraint entry_notes_text_length check (pg_catalog.char_length(text) <= 1000 and pg_catalog.btrim(text, E' \t\r\n') <> ''),
  -- The day it asks to be looked at again (Iceland keeps UTC); null for a note that only stands there.
  remind_on date,
  -- No foreign key: a note outlives its author's membership, and then names nobody.
  author_id uuid not null default auth.uid(),
  -- When its text was last written: a note its author has gone over is as old as that.
  written_at timestamptz not null default now(),
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id) on delete cascade
);
create index entry_notes_entry on cms.entry_notes (tenant_id, entry_id, written_at);
create index entry_notes_due on cms.entry_notes (tenant_id, remind_on) where remind_on is not null;

alter table cms.entry_notes enable row level security;

-- The membership policy of the other tenant tables, verbatim, for reading, adding and removing.
create policy entry_notes_select_member on cms.entry_notes
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = entry_notes.tenant_id and m.user_id = (select auth.uid())
  ));
create policy entry_notes_insert_member on cms.entry_notes
  for insert to authenticated
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = entry_notes.tenant_id and m.user_id = (select auth.uid())
  ));
create policy entry_notes_delete_member on cms.entry_notes
  for delete to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = entry_notes.tenant_id and m.user_id = (select auth.uid())
  ));
-- Changing one: its author, while they edit the tenant.
create policy entry_notes_update_author on cms.entry_notes
  for update to authenticated
  using (author_id = (select auth.uid()) and exists (
    select 1 from cms.memberships m
    where m.tenant_id = entry_notes.tenant_id and m.user_id = (select auth.uid())
  ))
  with check (author_id = (select auth.uid()));

revoke all on cms.entry_notes from public, anon, authenticated, service_role;
grant select, delete on cms.entry_notes to authenticated;
grant insert (tenant_id, entry_id, field, text, remind_on) on cms.entry_notes to authenticated;
grant update (text, remind_on, written_at) on cms.entry_notes to authenticated;

-- The author is the session's, whatever is sent (decision 11).
create trigger entry_notes_force_actor
  before insert on cms.entry_notes
  for each row execute function private.force_actor('author_id');
create trigger entry_notes_check_actor
  after insert on cms.entry_notes
  for each row execute function private.check_actor('author_id');

-- ---------------------------------------------------------------------------
-- 2. „Allt rétt“.
create table cms.type_confirmations (
  tenant_id uuid not null references cms.tenants (id),
  type text not null constraint type_confirmations_type_length check (pg_catalog.char_length(type) between 1 and 100),
  confirmed_by uuid not null default auth.uid(),
  confirmed_at timestamptz not null default now(),
  primary key (tenant_id, type)
);

alter table cms.type_confirmations enable row level security;

create policy type_confirmations_select_member on cms.type_confirmations
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = type_confirmations.tenant_id and m.user_id = (select auth.uid())
  ));
create policy type_confirmations_insert_member on cms.type_confirmations
  for insert to authenticated
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = type_confirmations.tenant_id and m.user_id = (select auth.uid())
  ));
create policy type_confirmations_update_member on cms.type_confirmations
  for update to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = type_confirmations.tenant_id and m.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = type_confirmations.tenant_id and m.user_id = (select auth.uid())
  ));

revoke all on cms.type_confirmations from public, anon, authenticated, service_role;
grant select on cms.type_confirmations to authenticated;
grant insert (tenant_id, type) on cms.type_confirmations to authenticated;
grant update (confirmed_by, confirmed_at) on cms.type_confirmations to authenticated;

create trigger type_confirmations_force_actor
  before insert or update on cms.type_confirmations
  for each row execute function private.force_actor('confirmed_by');
create trigger type_confirmations_check_actor
  after insert or update on cms.type_confirmations
  for each row execute function private.check_actor('confirmed_by');

-- ---------------------------------------------------------------------------
-- 3. An editor's own visit, and what they have seen in it. Only the editor's own rows, for every command.
-- What was seen, and presence and its windows below, hang on the visit and not on the membership: api.open_entry holds the
-- visit's row when it writes them, and one that then waited for the membership would deadlock its revocation,
-- which holds the membership and waits for the visit. So a revocation meets one row, and only waits.
create table cms.editor_visits (
  tenant_id uuid not null,
  user_id uuid not null default auth.uid(),
  -- What others saved after this is new to the editor: the last sign of them before the present visit.
  since timestamptz not null default now(),
  -- The last sign of them.
  last_at timestamptz not null default now(),
  primary key (tenant_id, user_id),
  foreign key (tenant_id, user_id) references cms.memberships (tenant_id, user_id) on delete cascade
);

create table cms.editor_seen (
  tenant_id uuid not null,
  user_id uuid not null default auth.uid(),
  entry_id uuid not null,
  draft_version int not null,
  primary key (tenant_id, user_id, entry_id),
  foreign key (tenant_id, user_id) references cms.editor_visits (tenant_id, user_id) on delete cascade,
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id) on delete cascade
);
create index editor_seen_entry on cms.editor_seen (tenant_id, entry_id);

alter table cms.editor_visits enable row level security;
alter table cms.editor_seen enable row level security;

create policy editor_visits_own on cms.editor_visits
  for all to authenticated
  using (user_id = (select auth.uid()) and exists (
    select 1 from cms.memberships m
    where m.tenant_id = editor_visits.tenant_id and m.user_id = (select auth.uid())
  ))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from cms.memberships m
    where m.tenant_id = editor_visits.tenant_id and m.user_id = (select auth.uid())
  ));
create policy editor_seen_own on cms.editor_seen
  for all to authenticated
  using (user_id = (select auth.uid()) and exists (
    select 1 from cms.memberships m
    where m.tenant_id = editor_seen.tenant_id and m.user_id = (select auth.uid())
  ))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from cms.memberships m
    where m.tenant_id = editor_seen.tenant_id and m.user_id = (select auth.uid())
  ));

revoke all on cms.editor_visits, cms.editor_seen from public, anon, authenticated, service_role;
grant select on cms.editor_visits to authenticated;
grant insert (tenant_id) on cms.editor_visits to authenticated;
grant update (since, last_at) on cms.editor_visits to authenticated;
grant select, delete on cms.editor_seen to authenticated;
grant insert (tenant_id, entry_id, draft_version) on cms.editor_seen to authenticated;
grant update (draft_version) on cms.editor_seen to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Who has an entry open now.
create table cms.entry_presence (
  tenant_id uuid not null,
  user_id uuid not null default auth.uid(),
  entry_id uuid not null,
  seen_at timestamptz not null default now(),
  primary key (tenant_id, user_id, entry_id),
  foreign key (tenant_id, user_id) references cms.editor_visits (tenant_id, user_id) on delete cascade,
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id) on delete cascade
);
create index entry_presence_entry on cms.entry_presence (tenant_id, entry_id);
create index entry_presence_stale on cms.entry_presence (seen_at);

alter table cms.entry_presence enable row level security;

-- Read by a member, through api.open_entry alone; written and deleted by the editor it is about.
create policy entry_presence_select_member on cms.entry_presence
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = entry_presence.tenant_id and m.user_id = (select auth.uid())
  ));
create policy entry_presence_insert_own on cms.entry_presence
  for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (
    select 1 from cms.memberships m
    where m.tenant_id = entry_presence.tenant_id and m.user_id = (select auth.uid())
  ));
create policy entry_presence_update_own on cms.entry_presence
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy entry_presence_delete_own on cms.entry_presence
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- service_role: the sweep's delete, and the one column that finds the stale. It can't read who or what.
revoke all on cms.entry_presence from public, anon, authenticated, service_role;
grant select, delete on cms.entry_presence to authenticated;
grant insert (tenant_id, entry_id) on cms.entry_presence to authenticated;
grant update (seen_at) on cms.entry_presence to authenticated;
grant select (seen_at), delete on cms.entry_presence to service_role;

-- The entries api.open_entry has answered an editor for in their present window of ten minutes, at most 10 (the
-- head of this file). Gone minutes after the window is over.
create table cms.presence_windows (
  tenant_id uuid not null,
  user_id uuid not null default auth.uid(),
  began_at timestamptz not null default now(),
  asked uuid[] not null constraint presence_windows_asked_count check (pg_catalog.cardinality(asked) between 1 and 10),
  primary key (tenant_id, user_id),
  foreign key (tenant_id, user_id) references cms.editor_visits (tenant_id, user_id) on delete cascade
);
create index presence_windows_over on cms.presence_windows (began_at);

alter table cms.presence_windows enable row level security;

create policy presence_windows_own on cms.presence_windows
  for all to authenticated
  using (user_id = (select auth.uid()) and exists (
    select 1 from cms.memberships m
    where m.tenant_id = presence_windows.tenant_id and m.user_id = (select auth.uid())
  ))
  with check (user_id = (select auth.uid()) and exists (
    select 1 from cms.memberships m
    where m.tenant_id = presence_windows.tenant_id and m.user_id = (select auth.uid())
  ));

-- service_role as for presence: the sweep's delete, and the one column that finds what is over.
revoke all on cms.presence_windows from public, anon, authenticated, service_role;
grant select on cms.presence_windows to authenticated;
grant insert (tenant_id, asked) on cms.presence_windows to authenticated;
grant update (began_at, asked) on cms.presence_windows to authenticated;
grant select (began_at), delete on cms.presence_windows to service_role;

-- ---------------------------------------------------------------------------
-- 5. Notes: add, change, remove. An entry or a note the caller can't see is not_found (RLS), and so is a
-- note of somebody else's to change. An entry holds 100 (give or take what is added at the same moment).
create function api.add_entry_note(p_entry_id uuid, p_field text, p_text text, p_remind_on date)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_id uuid;
begin
  select e.tenant_id into v_tenant_id from cms.entries e where e.id = p_entry_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select count(*) from cms.entry_notes n where n.tenant_id = v_tenant_id and n.entry_id = p_entry_id) >= 100 then
    raise exception 'too_many_notes' using errcode = 'P0001';
  end if;
  insert into cms.entry_notes (tenant_id, entry_id, field, text, remind_on)
  values (v_tenant_id, p_entry_id, p_field, p_text, p_remind_on)
  returning id into v_id;
  return v_id;
end;
$$;

create function api.change_entry_note(p_note_id uuid, p_text text, p_remind_on date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update cms.entry_notes n set text = p_text, remind_on = p_remind_on, written_at = pg_catalog.now() where n.id = p_note_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

-- True when it was there: removing one that is gone already is no error.
create function api.remove_entry_note(p_note_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from cms.entry_notes n where n.id = p_note_id;
  return found;
end;
$$;

-- The notes of entries outside the trash; one in the trash keeps its own until it is deleted for good. The day
-- each was written, and `place`, its order within the entry, in place of the time.
create view api.entry_note_list with (security_invoker = true) as
select n.id, n.tenant_id, n.entry_id, n.field, n.text, n.remind_on, n.author_id,
  (n.written_at at time zone 'UTC')::date as written_on,
  pg_catalog.row_number() over (partition by n.tenant_id, n.entry_id order by n.written_at, n.id)::int as place
from cms.entry_notes n
join cms.entries e on e.tenant_id = n.tenant_id and e.id = n.entry_id
where e.archived_at is null;

-- ---------------------------------------------------------------------------
-- 6. „Allt rétt“, for a type the tenant has an entry of. That it is one of the tenant's module is the
-- application's check, as for an entry.
create function api.confirm_type(p_tenant_id uuid, p_type text)
returns date
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_on date;
begin
  if not exists (
    select 1 from cms.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
  ) or not exists (select 1 from cms.entries e where e.tenant_id = p_tenant_id and e.type = p_type) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into cms.type_confirmations (tenant_id, type) values (p_tenant_id, p_type)
  on conflict (tenant_id, type) do update set confirmed_by = (select auth.uid()), confirmed_at = pg_catalog.now()
  returning (confirmed_at at time zone 'UTC')::date into v_on;
  return v_on;
end;
$$;

create view api.type_confirmation_list with (security_invoker = true) as
select c.tenant_id, c.type, c.confirmed_by, (c.confirmed_at at time zone 'UTC')::date as confirmed_on
from cms.type_confirmations c;

-- ---------------------------------------------------------------------------
-- 7. A sign of the editor: begins their first visit, goes on with the present one, or, after six hours
-- without a sign, begins the next, whose `since` is the last sign before it. What the visit before had seen
-- is deleted then. Within a minute of the last sign it writes nothing.
create function api.note_visit(p_tenant_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_last timestamptz;
begin
  if not exists (
    select 1 from cms.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into cms.editor_visits (tenant_id) values (p_tenant_id) on conflict (tenant_id, user_id) do nothing;
  if found then
    return;
  end if;
  -- The row's lock: of two first signs of a visit at once, the second finds the visit begun.
  select v.last_at into v_last from cms.editor_visits v
  where v.tenant_id = p_tenant_id and v.user_id = (select auth.uid())
  for update;
  if v_last < pg_catalog.now() - interval '6 hours' then
    delete from cms.editor_seen s where s.tenant_id = p_tenant_id and s.user_id = (select auth.uid());
    update cms.editor_visits v set since = v_last, last_at = pg_catalog.now()
    where v.tenant_id = p_tenant_id and v.user_id = (select auth.uid());
  elsif v_last < pg_catalog.now() - interval '1 minute' then
    update cms.editor_visits v set last_at = pg_catalog.now()
    where v.tenant_id = p_tenant_id and v.user_id = (select auth.uid());
  end if;
end;
$$;

-- What others have changed since the caller's last visit, newest first: the rule in the head of this file. It
-- writes nothing, and answers the same whether the visit's first sign has been noted yet or not. An editor
-- with no visit yet has nothing new.
create function api.changes_since_visit(p_tenant_id uuid, p_limit int default 100)
returns table (entry_id uuid, saved_by uuid, saved_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.entry_id, d.updated_by, d.updated_at
  from cms.editor_visits v
  join cms.drafts d on d.tenant_id = v.tenant_id
  join cms.entries e on e.tenant_id = d.tenant_id and e.id = d.entry_id
  left join cms.editor_seen s on s.tenant_id = v.tenant_id and s.user_id = v.user_id and s.entry_id = d.entry_id
  where v.tenant_id = p_tenant_id and v.user_id = (select auth.uid())
    and e.archived_at is null
    and d.updated_by is not null and d.updated_by <> v.user_id
    and d.updated_at > case when v.last_at < pg_catalog.now() - interval '6 hours' then v.last_at else v.since end
    and (s.draft_version is null or s.draft_version < d.version)
  order by d.updated_at desc, d.entry_id
  limit least(greatest(coalesce(p_limit, 100), 1), 1000)
$$;

-- ---------------------------------------------------------------------------
-- 8. An entry is open: called when its page is shown and every 30 seconds while it is in view. It notes the
-- visit, the version the editor has before them (never above the draft's own), and, but for Litljómi's
-- account, that they have it open. It answers with the other accounts that have this entry open now, for 10
-- different entries in a window of ten minutes and then with none (the head of this file; leaving an entry
-- doesn't give one back, and Litljómi's account is counted like any).
create function api.open_entry(p_entry_id uuid, p_version int)
returns uuid[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_version int;
  v_asked uuid[];
begin
  select e.tenant_id, d.version into v_tenant_id, v_version
  from cms.entries e
  join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id
  where e.id = p_entry_id and e.archived_at is null;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_version is null or p_version < 1 then
    raise exception 'p_version is 1 or more' using errcode = '22023';
  end if;

  -- From here the caller holds their visit's row, whose lock note_visit took.
  perform api.note_visit(v_tenant_id);
  select w.asked into v_asked from cms.presence_windows w
  where w.tenant_id = v_tenant_id and w.user_id = (select auth.uid()) and w.began_at > pg_catalog.now() - interval '10 minutes';
  if not found then
    v_asked := array[p_entry_id];
    insert into cms.presence_windows (tenant_id, asked) values (v_tenant_id, v_asked)
    on conflict (tenant_id, user_id) do update set began_at = pg_catalog.now(), asked = excluded.asked;
  elsif p_entry_id <> all (v_asked) and pg_catalog.cardinality(v_asked) < 10 then
    v_asked := v_asked || p_entry_id;
    update cms.presence_windows w set asked = v_asked
    where w.tenant_id = v_tenant_id and w.user_id = (select auth.uid());
  end if;

  insert into cms.editor_seen as s (tenant_id, entry_id, draft_version)
  values (v_tenant_id, p_entry_id, least(p_version, v_version))
  on conflict (tenant_id, user_id, entry_id) do update set draft_version = excluded.draft_version
  where s.draft_version < excluded.draft_version;

  if coalesce((select auth.jwt()) -> 'app_metadata' -> 'litljomi_account', 'false'::jsonb) <> 'true'::jsonb then
    insert into cms.entry_presence (tenant_id, entry_id) values (v_tenant_id, p_entry_id)
    on conflict (tenant_id, user_id, entry_id) do update set seen_at = pg_catalog.now();
  end if;

  if p_entry_id <> all (v_asked) then
    return '{}'::uuid[];
  end if;
  return coalesce((
    select pg_catalog.array_agg(p.user_id order by p.user_id)
    from cms.entry_presence p
    where p.tenant_id = v_tenant_id and p.entry_id = p_entry_id and p.user_id <> (select auth.uid())
      and p.seen_at > pg_catalog.now() - interval '90 seconds'
  ), '{}'::uuid[]);
end;
$$;

-- The page was left. Another tab of the same editor's says so again within 30 seconds.
create function api.close_entry(p_entry_id uuid)
returns void
language sql
volatile
security invoker
set search_path = ''
as $$
  delete from cms.entry_presence p where p.entry_id = p_entry_id and p.user_id = (select auth.uid())
$$;

-- The sweep: presence older than five minutes, by the database's clock. Answers how many. **It gives way:** the end of
-- a membership and the deletion of an entry take the same rows in an order of their own, and of two that wait for each
-- other it should be this that yields, not they. So it waits half a second, less than Postgres takes to end a deadlock
-- (1 s), and then leaves everything to the next minute's sweep.
create function api.worker_delete_stale_presence()
returns int
language plpgsql
security invoker
set search_path = ''
set lock_timeout = '500ms'
as $$
declare
  v_count int;
begin
  delete from cms.entry_presence p where p.seen_at < pg_catalog.now() - interval '5 minutes';
  get diagnostics v_count = row_count;
  return v_count;
exception when lock_not_available then
  return 0;
end;
$$;

-- The sweep: the windows that are over, by the database's clock. Answers how many. **A transaction of its own, not a
-- second statement above:** one that held an editor's stale presence while it waited for their window would deadlock
-- api.open_entry, which holds the window and then writes the presence.
create function api.worker_delete_ended_presence_windows()
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count int;
begin
  delete from cms.presence_windows w where w.began_at <= pg_catalog.now() - interval '10 minutes';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Grants.
revoke all on api.entry_note_list, api.type_confirmation_list from public, anon, authenticated, service_role;
grant select on api.entry_note_list, api.type_confirmation_list to authenticated;

revoke all on function
  api.add_entry_note(uuid, text, text, date),
  api.change_entry_note(uuid, text, date),
  api.remove_entry_note(uuid),
  api.confirm_type(uuid, text),
  api.note_visit(uuid),
  api.changes_since_visit(uuid, int),
  api.open_entry(uuid, int),
  api.close_entry(uuid)
  from public, anon, service_role;
grant execute on function
  api.add_entry_note(uuid, text, text, date),
  api.change_entry_note(uuid, text, date),
  api.remove_entry_note(uuid),
  api.confirm_type(uuid, text),
  api.note_visit(uuid),
  api.changes_since_visit(uuid, int),
  api.open_entry(uuid, int),
  api.close_entry(uuid)
  to authenticated;
revoke all on function api.worker_delete_stale_presence(), api.worker_delete_ended_presence_windows() from public, anon, authenticated;
grant execute on function api.worker_delete_stale_presence(), api.worker_delete_ended_presence_windows() to service_role;
