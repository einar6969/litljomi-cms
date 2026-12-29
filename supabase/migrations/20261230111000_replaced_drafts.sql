-- A draft that something else replaces is kept for seven days (decision 113.7; spec §4.3, §4.5, §4.6,
-- §5.5, §8.3). Generic, every tenant.
--
-- An entry has one draft, and its only history is the published revisions. So a restore from a
-- publication, „Halda minni útgáfu“ after a conflict, a transform that drops a field, or the owner's own
-- SQL could destroy text that was saved and never published. Now the replaced document is copied
-- first, in the write's own transaction: both happen or neither.
--
--   1. cms.replaced_drafts: one row for each draft that was replaced, for its own seven days. Several
--      replacements within the week keep several rows, so a second one never destroys the first copy, and
--      taking a copy back is itself undoable. No account is stored.
--   2. The trigger drafts_keep_replaced on cms.drafts. **It copies unless the writer has declared an
--      ordinary edit,** so a future writer that forgets to declare gets a copy, not a loss. A change
--      of schema version is copied whatever was declared: that is where a transform drops a field.
--   3. The declaration in both signatures of api.save_draft and in api.restore_draft. Signatures, errors
--      and answers as before.
--   4. api.save_draft_over: „Halda minni útgáfu“, api.save_draft with the conflict declared.
--   5. api.take_back_draft: a copy becomes the draft again.
--   6. What an editor reads: the view api.replaced_draft_list (everything but the document) and
--      api.replaced_draft_by_id (one document, by id).
--   7. api.worker_delete_expired_replaced_drafts: the sweep deletes what has expired.
--
-- **The declaration** is the transaction-local setting cms.draft_write: 'edit', 'restore', 'conflict' or
-- 'take_back'. It is a safety net against forgetting, **not a security boundary:** an editor reaches
-- cms.drafts only through the functions in api (cms is not exposed, §4.2), and what they do is what
-- decides. Whoever could set it could only leave out a copy of a draft they may overwrite anyway. It is
-- set in the functions' bodies and not in a SET clause: a SET clause of a custom parameter is checked
-- when the function is created, and the hosted owner role need not be allowed to. A function that declares also takes its declaration back,
-- so nothing later in the same transaction inherits it; an error rolls it back with the write.
--
-- **When no copy is made,** though the write was not an ordinary edit: the document was empty and the
-- entry never published (one just created, say), or it is in the history already: the draft held the
-- published content (same_as_published), or a revision was made of exactly that draft: its version, its
-- schema version **and its document**, since after a restore of the whole project versions can repeat with
-- other content. The draft of
-- a published entry that somebody emptied is copied: it is an unpublished change like any other, and the
-- comparison before a restore says that such a change is kept.
--
-- **Who writes cms.drafts,** as of this migration: api.create_entry and api.create_singleton_entry
-- insert only. api.save_draft (both signatures) declares 'edit': the editor went on from what they saw.
-- api.restore_draft, api.save_draft_over and api.take_back_draft declare what they are: a copy.
-- api.admin_migrate_draft (both signatures) and the owner's SQL in docs/operations.md declare nothing: a
-- copy. api.admin_set_preview_detail does not touch the document, so the trigger does not fire.
-- api.purge_entry and the sweep's purge delete the entry, and the copies go with it: deleted is deleted.
--
-- **Who reads a copy** (§4.5). It is a document, so what holds for drafts holds here: the membership
-- policies, read from the table on every request; no console policy; no view with `data`; one document
-- by id. service_role writes one (api.admin_migrate_draft fires the trigger as the CLI) and deletes the
-- expired, but **cannot read `data`**.
--
-- **Files.** A copy's references are not recorded in cms.draft_refs, so a copy never keeps a file out of
-- the trash or from being deleted. Taken back, such a reference is skipped and shown as missing, as in any
-- draft (20261203100000_trash.sql).
--
-- Deploy order and compatibility. This migration first, then the code. Code deployed before it calls
-- api.save_draft and api.restore_draft exactly as it does; its restores are copied from here on.
--
-- Additive and forward-only: one table with its policies, indexes and grants, one trigger, five new
-- functions and one view; three functions replaced with the same signatures. Every function is SECURITY
-- INVOKER with search_path = '' and schema-qualified names; PUBLIC has no EXECUTE through the global
-- default privileges, and anon and the other API role are revoked explicitly.

-- The trigger locks cms.drafts against writes for a moment. Past 5 s the migration fails, whole, having
-- changed nothing, and is simply run again.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The copies.
create table cms.replaced_drafts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  entry_id uuid not null,
  -- The replaced draft's own version, schema version and document, and when it was last saved.
  draft_version int not null,
  schema_version int not null,
  data jsonb not null,
  reason text not null
    constraint replaced_drafts_reason_known check (reason in ('restore', 'conflict', 'take_back', 'schema', 'other')),
  saved_at timestamptz not null,
  -- The database's own clock, which no role can set.
  replaced_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id) on delete cascade
);
create index replaced_drafts_entry on cms.replaced_drafts (tenant_id, entry_id, replaced_at desc);
create index replaced_drafts_expiry on cms.replaced_drafts (expires_at);

-- RLS (§4.5): the membership policy of the other tenant tables, verbatim. Keep the predicate identical to
-- theirs. No console policy: a platform admin has no implicit access to content.
alter table cms.replaced_drafts enable row level security;

create policy replaced_drafts_select_member on cms.replaced_drafts
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = replaced_drafts.tenant_id and m.user_id = (select auth.uid())
  ));

create policy replaced_drafts_insert_member on cms.replaced_drafts
  for insert to authenticated
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = replaced_drafts.tenant_id and m.user_id = (select auth.uid())
  ));

-- authenticated: SELECT, and INSERT for the trigger, which runs as the editor who saves. Nobody updates
-- one, no editor deletes one, and neither time can be set. service_role: the same INSERT, and DELETE of
-- what has expired with the two columns that finds; never the document.
revoke all on cms.replaced_drafts from public, anon, authenticated, service_role;
grant select on cms.replaced_drafts to authenticated;
grant insert (tenant_id, entry_id, draft_version, schema_version, data, reason, saved_at) on cms.replaced_drafts to authenticated, service_role;
grant select (id, expires_at), delete on cms.replaced_drafts to service_role;

-- ---------------------------------------------------------------------------
-- 2. The trigger. AFTER the update, so a write that a check refuses makes no copy, and in its
-- transaction. An ordinary autosave never enters the function. It relies on no other trigger.
create function private.drafts_keep_replaced()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_declared text := pg_catalog.current_setting('cms.draft_write', true);
begin
  if old.same_as_published
     or exists (select 1 from cms.revisions r
                where r.tenant_id = old.tenant_id and r.entry_id = old.entry_id and r.draft_version = old.version
                  and r.schema_version = old.schema_version and r.data = old.data)
     or (old.data = '{}'::jsonb
         and not exists (select 1 from cms.revisions r where r.tenant_id = old.tenant_id and r.entry_id = old.entry_id)) then
    return null;
  end if;
  insert into cms.replaced_drafts (tenant_id, entry_id, draft_version, schema_version, data, reason, saved_at)
  values (old.tenant_id, old.entry_id, old.version, old.schema_version, old.data,
          case when v_declared in ('restore', 'conflict', 'take_back') then v_declared
               when old.schema_version is distinct from new.schema_version then 'schema'
               else 'other' end,
          old.updated_at);
  return null;
end;
$$;

create trigger drafts_keep_replaced
  after update on cms.drafts
  for each row
  when (old.schema_version is distinct from new.schema_version
        or (coalesce(pg_catalog.current_setting('cms.draft_write', true), '') <> 'edit' and old.data is distinct from new.data))
  execute function private.drafts_keep_replaced();

-- ---------------------------------------------------------------------------
-- 3. api.save_draft, both signatures, as in 20261213020000_preview_detail.sql, with the declaration: an
-- ordinary edit, unless the caller has declared something else.
create or replace function api.save_draft(p_entry_id uuid, p_expected_version int, p_data jsonb, p_schema_version int,
                                          p_title text, p_sort_at timestamptz)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version int;
  v_declares constant boolean := coalesce(pg_catalog.current_setting('cms.draft_write', true), '') = '';
begin
  if v_declares then
    perform pg_catalog.set_config('cms.draft_write', 'edit', true);
  end if;
  update cms.drafts d
  set data = p_data, schema_version = p_schema_version, title = p_title, sort_at = p_sort_at, preview_detail = null
  where d.entry_id = p_entry_id and d.version = p_expected_version
  returning d.version into v_version;
  if found then
    if v_declares then
      perform pg_catalog.set_config('cms.draft_write', '', true);
    end if;
    return v_version;
  end if;
  if exists (select 1 from cms.drafts d where d.entry_id = p_entry_id) then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  raise exception 'not_found' using errcode = 'P0001';
end;
$$;

create or replace function api.save_draft(p_entry_id uuid, p_expected_version int, p_data jsonb, p_schema_version int,
                                          p_title text, p_sort_at timestamptz, p_preview_detail text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version int;
  v_declares constant boolean := coalesce(pg_catalog.current_setting('cms.draft_write', true), '') = '';
begin
  if v_declares then
    perform pg_catalog.set_config('cms.draft_write', 'edit', true);
  end if;
  update cms.drafts d
  set data = p_data, schema_version = p_schema_version, title = p_title, sort_at = p_sort_at,
      preview_detail = p_preview_detail
  where d.entry_id = p_entry_id and d.version = p_expected_version
  returning d.version into v_version;
  if found then
    if v_declares then
      perform pg_catalog.set_config('cms.draft_write', '', true);
    end if;
    return v_version;
  end if;
  if exists (select 1 from cms.drafts d where d.entry_id = p_entry_id) then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;
  raise exception 'not_found' using errcode = 'P0001';
end;
$$;

-- api.restore_draft, as in 20261220102000_activity.sql, with its declaration.
create or replace function api.restore_draft(p_entry_id uuid, p_revision_id uuid, p_expected_version int, p_data jsonb,
                                             p_schema_version int, p_title text, p_sort_at timestamptz, p_preview_detail text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_type text;
  v_version int;
begin
  select e.tenant_id, e.type into v_tenant_id, v_type
  from cms.revisions r
  join cms.entries e on e.tenant_id = r.tenant_id and e.id = r.entry_id
  where r.id = p_revision_id and r.entry_id = p_entry_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  perform pg_catalog.set_config('cms.draft_write', 'restore', true);
  v_version := api.save_draft(p_entry_id, p_expected_version, p_data, p_schema_version, p_title, p_sort_at,
                              p_preview_detail);
  perform pg_catalog.set_config('cms.draft_write', '', true);

  insert into cms.activity (tenant_id, actor_id, kind, entry_id, entry_type, ref)
  values (v_tenant_id, null, 'draft.restored', p_entry_id, v_type,
          pg_catalog.jsonb_build_object('revision_id', p_revision_id, 'draft_version', v_version));
  return v_version;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. „Halda minni útgáfu“: the editor's own text over a newer save they were shown. api.save_draft's
-- arguments, version rule, errors and answer; the draft it replaces is copied.
create function api.save_draft_over(p_entry_id uuid, p_expected_version int, p_data jsonb, p_schema_version int,
                                    p_title text, p_sort_at timestamptz, p_preview_detail text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version int;
begin
  perform pg_catalog.set_config('cms.draft_write', 'conflict', true);
  v_version := api.save_draft(p_entry_id, p_expected_version, p_data, p_schema_version, p_title, p_sort_at,
                              p_preview_detail);
  perform pg_catalog.set_config('cms.draft_write', '', true);
  return v_version;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. A copy becomes the draft again. not_found unless the copy is this entry's, visible to the caller
-- (RLS: a member of its tenant) and not expired; then api.save_draft, whose errors pass through
-- unchanged. The data is the caller's, as in api.restore_draft: the application brings the copy to the
-- type's current version before saving it. No activity row: the history says „Endurheimt frá“ of a
-- publication only (§4.7), and this is none.
create function api.take_back_draft(p_entry_id uuid, p_replaced_id uuid, p_expected_version int, p_data jsonb,
                                    p_schema_version int, p_title text, p_sort_at timestamptz, p_preview_detail text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version int;
begin
  if not exists (select 1 from cms.replaced_drafts r
                 where r.id = p_replaced_id and r.entry_id = p_entry_id and r.expires_at > pg_catalog.now()) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform pg_catalog.set_config('cms.draft_write', 'take_back', true);
  v_version := api.save_draft(p_entry_id, p_expected_version, p_data, p_schema_version, p_title, p_sort_at,
                              p_preview_detail);
  perform pg_catalog.set_config('cms.draft_write', '', true);
  return v_version;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. What an editor reads. The list never carries `data` (§4.5, decision 65), and leaves out the copies
-- a schema change made: taking one back would run the same transform and drop the same text. Those are
-- for recovery, once a wrong transform is corrected (docs/operations.md, section 10).
create view api.replaced_draft_list with (security_invoker = true) as
select r.id, r.tenant_id, r.entry_id, r.draft_version, r.schema_version, r.reason, r.saved_at, r.replaced_at, r.expires_at
from cms.replaced_drafts r
where r.expires_at > pg_catalog.now() and r.reason <> 'schema';

revoke all on api.replaced_draft_list from public, anon, authenticated, service_role;
grant select on api.replaced_draft_list to authenticated;

create function api.replaced_draft_by_id(p_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', r.id, 'tenant_id', r.tenant_id, 'entry_id', r.entry_id, 'draft_version', r.draft_version,
    'schema_version', r.schema_version, 'reason', r.reason, 'saved_at', r.saved_at,
    'replaced_at', r.replaced_at, 'expires_at', r.expires_at, 'data', r.data)
  from cms.replaced_drafts r
  where r.id = p_id and r.expires_at > pg_catalog.now()
$$;

-- ---------------------------------------------------------------------------
-- 7. The sweep: deletes at most p_limit copies that have expired at p_now, the longest expired first, and
-- answers how many. **By the database's clock too:** a p_now that has not come counts as now, so a caller
-- with a wrong clock deletes no copy that is still kept. SKIP LOCKED needs UPDATE, which nobody has, so two sweeps at once may choose the same
-- rows: the second then deletes none of them, which is right.
create function api.worker_delete_expired_replaced_drafts(p_now timestamptz, p_limit int)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count int;
begin
  if p_now is null or p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'p_now is required and p_limit is 1 to 1000' using errcode = '22023';
  end if;
  delete from cms.replaced_drafts r
  where r.id in (select x.id from cms.replaced_drafts x where x.expires_at <= least(p_now, pg_catalog.now()) order by x.expires_at, x.id limit p_limit);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function
  api.save_draft_over(uuid, int, jsonb, int, text, timestamptz, text),
  api.take_back_draft(uuid, uuid, int, jsonb, int, text, timestamptz, text),
  api.replaced_draft_by_id(uuid)
  from public, anon, service_role;
grant execute on function
  api.save_draft_over(uuid, int, jsonb, int, text, timestamptz, text),
  api.take_back_draft(uuid, uuid, int, jsonb, int, text, timestamptz, text),
  api.replaced_draft_by_id(uuid)
  to authenticated;
revoke all on function api.worker_delete_expired_replaced_drafts(timestamptz, int) from public, anon, authenticated;
grant execute on function api.worker_delete_expired_replaced_drafts(timestamptz, int) to service_role;
