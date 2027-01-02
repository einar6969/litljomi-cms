-- An address an editor chooses before an entry's first publication (decision 122, point 6; the rule:
-- docs/plans/chosen-address.md; spec §4.3, §4.5, §4.6, §6.1). Generic, every tenant.
--
--   1. cms.entries.slug_chosen: the slug was chosen, so no save may replace it.
--   2. Triggers: a slug that is cleared takes the choice with it; the address stands still while a publication is set; and
--      the choice, like the slug, after the first publication; and choosing and giving up are audited.
--   3. api.choose_slug: chooses an address, or gives the choice up.
--   4. api.set_slug, which every save uses, is refused on a chosen slug.
--   5. api.entry_detail_by_id says whether the slug was chosen.
--
-- **Which types allow it is the module's to say, and the CMS's server asks it.** The database knows no module. What a
-- member can do by calling api.choose_slug themself is what they could do with api.set_slug (the slug of an unpublished
-- entry of their own tenant), and that it then stays. Everything else is refused here.
--
-- **The save's race.** A save reads the entry, saves, and then sets the slug the title gives. The choice may be
-- made in between, so it is api.set_slug that refuses (`slug_chosen`), under the entry's lock, and not the save that looks.
--
-- **The publication's lock** (20270103100000_timed_publication.sql) covered the draft and not the address, which no editor
-- was shown. Now one is. The check is a trigger on cms.entries, after the update and so in a new snapshot, for every writer:
-- api.schedule_publish and api.worker_fire_schedules hold the entry's lock, which the update waits for, so neither
-- slips past the other. A restore from the trash is let through: trashing has ended what was set (§4.3), and a request
-- still undecided then is followed by a withdrawal.
--
-- Deploy order and compatibility. This migration first, then the code. Deployed code calls set_slug with the same
-- arguments; until the new code is out nothing is chosen, so its answers are as before, but for an address that a member
-- calls for while a publication is set (`draft_locked`). Code rolled back past this leaves chosen addresses as they are: its
-- saves are refused the slug, log it, and go through.
-- Additive and forward-only: one column with a default, one check, one column grant, one function and three
-- triggers added, two functions replaced with the same signature, so their grants stay. No function is SECURITY
-- DEFINER; all have search_path = '' and schema-qualified names.

-- Past 5 s the migration fails, whole, having changed nothing, and is simply run again.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The mark. Not given at an insert by any API role: a new entry, and a copy, starts automatic.
alter table cms.entries
  add column slug_chosen boolean not null default false,
  add constraint entries_chosen_slug check (not slug_chosen or slug is not null);
comment on column cms.entries.slug_chosen is 'An editor chose the slug before the first publication, so no save replaces it (decision 122.6).';
grant update (slug_chosen) on cms.entries to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The triggers. A slug is cleared when an entry never published is restored and its address is taken
-- (api.restore_entry): it is then automatic again.
create function private.entries_clear_choice()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.slug_chosen := false;
  return new;
end;
$$;
revoke all on function private.entries_clear_choice() from public, anon, authenticated, service_role;
create trigger entries_clear_choice
  before update on cms.entries
  for each row
  when (new.slug is null and new.slug_chosen)
  execute function private.entries_clear_choice();

-- One statement for both questions, as in private.check_draft_unlocked: firing deletes the row and makes the request in one
-- transaction. The WHEN clause only avoids calling the function for updates that touch neither column.
create function private.entries_check_address()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.first_published_at is not null and new.slug_chosen is distinct from old.slug_chosen then
    raise exception 'slug_locked' using errcode = 'P0001';
  end if;
  if old.archived_at is null
     and (exists (select 1 from cms.entry_schedules s
                  where s.tenant_id = new.tenant_id and s.entry_id = new.id and s.action = 'publish')
          or exists (select 1 from cms.publish_requests r
                     where r.tenant_id = new.tenant_id and r.entry_id = new.id
                       and r.action = 'publish' and r.scheduled_for is not null and r.status in ('pending', 'validating'))) then
    raise exception 'draft_locked' using errcode = 'P0001';
  end if;
  return null;
end;
$$;
revoke all on function private.entries_check_address() from public, anon, authenticated, service_role;
create trigger entries_check_address
  after update on cms.entries
  for each row
  when (old.slug is distinct from new.slug or old.slug_chosen is distinct from new.slug_chosen)
  execute function private.entries_check_address();

-- Audited (§4.7), with who did it: a choice of the slug the entry has already changes no slug, so entry.slug_changed
-- (private.audit_entries) would say nothing of why the address stopped following the title. private.audit_force_actor sets
-- the actor from the session, as for every row.
create function private.audit_entry_choice()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
  values (new.tenant_id, null, case when new.slug_chosen then 'entry.slug_chosen' else 'entry.slug_given_up' end, 'entry', new.id,
          pg_catalog.jsonb_build_object('slug', new.slug));
  return null;
end;
$$;
revoke all on function private.audit_entry_choice() from public, anon, authenticated, service_role;
create trigger entries_audit_choice
  after update on cms.entries
  for each row
  when (old.slug_chosen is distinct from new.slug_chosen)
  execute function private.audit_entry_choice();

-- ---------------------------------------------------------------------------
-- 3. Chooses the address (p_chosen), or gives the choice up (not p_chosen), with the slug that follows from the title, which the
-- caller works out, or null when the title gives none. Under api.set_slug's lock. A change of the slug is audited as any, and so is that it was chosen or given up.
--   not_found     no such entry for the caller
--   slug_locked   it has been published
--   trashed       it is in the trash, where it holds no address
--   in_flight     a publication is undecided, asked for by hand or come due: nothing is left to cancel
--   draft_locked  a time is set for a publication, which can be cancelled. Said here, before slug_taken, so that nobody is asked for
--                 another address first; the trigger above holds both for every writer
--   slug_taken    a live entry of the type has that slug
-- What is as asked already is left as it is, once none of these holds. Like api.set_slug, it isn't refused for a suspended tenant.
create function api.choose_slug(p_entry_id uuid, p_slug text, p_chosen boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_entry record;
  v_constraint text;
begin
  if p_chosen is null then
    raise exception 'p_chosen is required' using errcode = '22023';
  end if;
  if p_chosen and p_slug is null then
    raise exception 'p_slug is required to choose an address' using errcode = '22023';
  end if;
  select e.tenant_id, e.first_published_at, e.archived_at into v_entry
  from cms.entries e
  where e.id = p_entry_id
  for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_entry.first_published_at is not null then
    raise exception 'slug_locked' using errcode = 'P0001';
  end if;
  if v_entry.archived_at is not null then
    raise exception 'trashed' using errcode = 'P0001';
  end if;
  if exists (select 1 from cms.publish_requests r
             where r.tenant_id = v_entry.tenant_id and r.entry_id = p_entry_id
               and r.action = 'publish' and r.status in ('pending', 'validating')) then
    raise exception 'in_flight' using errcode = 'P0001';
  end if;
  if exists (select 1 from cms.entry_schedules s
             where s.tenant_id = v_entry.tenant_id and s.entry_id = p_entry_id and s.action = 'publish') then
    raise exception 'draft_locked' using errcode = 'P0001';
  end if;
  begin
    update cms.entries e set slug = p_slug, slug_chosen = p_chosen
    where e.id = p_entry_id and (e.slug is distinct from p_slug or e.slug_chosen is distinct from p_chosen);
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'entries_tenant_type_slug_key' then
      raise exception 'slug_taken' using errcode = 'P0001';
    end if;
    -- Deliberate pass-through: any other unique violation keeps its 23505.
    raise;
  end;
end;
$$;
revoke all on function api.choose_slug(uuid, text, boolean) from public, anon, authenticated, service_role;
grant execute on function api.choose_slug(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. api.set_slug, as in 20261221100000_lock_order.sql but for the chosen slug, which it leaves alone: `slug_chosen`, said
-- before `slug_taken`, so that a save doesn't go on to try the next number.
create or replace function api.set_slug(p_entry_id uuid, p_slug text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_first_published_at timestamptz;
  v_slug_chosen boolean;
  v_constraint text;
begin
  select e.first_published_at, e.slug_chosen into v_first_published_at, v_slug_chosen
  from cms.entries e
  where e.id = p_entry_id
  for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_first_published_at is not null then
    raise exception 'slug_locked' using errcode = 'P0001';
  end if;
  if v_slug_chosen then
    raise exception 'slug_chosen' using errcode = 'P0001';
  end if;
  begin
    update cms.entries e set slug = p_slug where e.id = p_entry_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'entries_tenant_type_slug_key' then
      raise exception 'slug_taken' using errcode = 'P0001';
    end if;
    -- Deliberate pass-through: any other unique violation keeps its 23505.
    raise;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. api.entry_detail_by_id, as in 20261211120100_entry_detail_singleton.sql, with `slug_chosen`. Code from before it
-- ignores the key.
create or replace function api.entry_detail_by_id(p_entry_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.to_jsonb(v) || pg_catalog.jsonb_build_object('data', d.data, 'singleton', e.singleton, 'slug_chosen', e.slug_chosen)
  from api.entry_detail v
  join cms.drafts d on d.tenant_id = v.tenant_id and d.entry_id = v.id
  join cms.entries e on e.tenant_id = v.tenant_id and e.id = v.id
  where v.id = p_entry_id
$$;
