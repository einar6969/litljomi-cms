-- The activity record (decision 107, point 7; docs/plans/publishing-architecture.md, sections 2.4
-- point 8, 3.8 and 3.9, stage 1; spec §4.3, §4.5, §4.6, §4.7). Generic, every tenant.
--
-- What editors may read of their own tenant's operations: who created, moved, trashed, restored or
-- deleted an entry or a file, who changed a file's details, and who restored a draft from a
-- publication. It stands beside the audit log and never in its place: the audit log stays
-- console-only and is untouched here, triggers included. Publications are not copied into it; they
-- are read from cms.publish_requests, each one individually.
--
-- **It holds no content values.** A row names an entry or a file by id, an entry's type, and in
-- `ref` only ids, field names and small integers: which of a file's five detail fields changed and
-- the version reached, never the caption itself; the source revision of a restore, never its data.
--
--   1. cms.activity (new tenant table), append-only: no UPDATE, DELETE or TRUNCATE for any API
--      role. A BEFORE INSERT trigger sets the time from the database and, whenever a user is signed
--      in, the actor from the session, whatever the insert named (the audit log's rule, decision
--      11). The insert policy requires that actor and a membership of the row's tenant.
--   2. Triggers on cms.entries, cms.assets and cms.purged_items write one row per operation, in the
--      operation's own transaction, on the conditions the audit triggers use for the matching
--      events:
--        entry.created, entry.moved, entry.trashed, entry.untrashed   the entry and its type
--        entry.deleted                                                 the type only
--        asset.uploaded, asset.trashed, asset.untrashed                the file
--        asset.details_changed                                         the file; ref: { fields, details_version }
--        asset.deleted                                                 nothing but the tenant
--   3. api.restore_draft: a restore from a publication saves through api.save_draft and writes
--      draft.restored (ref: { revision_id, draft_version }) in the same transaction.
--
-- **Who the actor is.** The signed-in user, set by the database. For a permanent deletion the
-- editor's request runs in the privileged zone as service_role, with no session: the actor is then
-- the editor api.purge_entry and api.purge_assets were given and checked as a member, which
-- private.purge_item records on the tombstone (purged_by), exactly the person the audit log names.
-- The sweep's own purge has none: null means the system. That is why the deletion's trigger sits
-- on cms.purged_items and not on the deleted table: the tombstone is written before the row goes,
-- so the trigger still reads the entry's type, and it is the one row that carries the actor.
--
-- **Retention.** Kept for the tenant's life. An entry's or a file's rows go with its permanent
-- deletion (the foreign keys cascade), except the deletion's own row, which names neither.
--
-- **Deploy order and compatibility.** This migration first, then the code. The code deployed when
-- it lands writes through the same functions as before, and the new triggers fire inside those
-- writes, as the writer: creating an entry, moving it, trashing and restoring an entry or a file,
-- registering a file and saving its details as an editor (authenticated has INSERT on cms.activity
-- under the policy below), and the purge as service_role (INSERT, no policy needed). The worker's
-- own updates of entries (the publish pointer) and assets (public_path) meet no trigger of this
-- migration: each fires only on the transitions named in its WHEN clause. Restore keeps working
-- through api.save_draft until the new code calls api.restore_draft; a restore made by the old
-- code writes no activity row.
--
-- Additive and forward-only: one new table, new trigger functions and triggers, one new api
-- function. No existing function, trigger, policy or grant is changed. Every function is SECURITY
-- INVOKER with search_path = '' and schema-qualified names; the trigger functions are granted to
-- no role (triggers fire without an EXECUTE check); api.restore_draft is for authenticated only.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The table.

create table cms.activity (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references cms.tenants (id),
  at timestamptz not null default now(),
  -- The account that acted; null for the system. No foreign key: the record outlives an account.
  actor_id uuid,
  kind text not null constraint activity_kind_known check (kind in (
    'entry.created', 'entry.moved', 'entry.trashed', 'entry.untrashed', 'entry.deleted',
    'draft.restored',
    'asset.uploaded', 'asset.details_changed', 'asset.trashed', 'asset.untrashed', 'asset.deleted')),
  entry_id uuid,
  asset_id uuid,
  entry_type text constraint activity_entry_type_length check (pg_catalog.char_length(entry_type) <= 100),
  -- Ids, field names and small integers only; never a content value.
  ref jsonb constraint activity_ref_bounded check (
    pg_catalog.jsonb_typeof(ref) = 'object' and pg_catalog.octet_length(ref::text) <= 1000
  ),
  -- The subject of each kind: an entry with its type, a file, or (for a deletion) neither.
  constraint activity_subject check (
    case
      when kind = 'entry.deleted' then entry_id is null and asset_id is null and entry_type is not null
      when kind = 'asset.deleted' then entry_id is null and asset_id is null and entry_type is null
      when kind like 'asset.%' then asset_id is not null and entry_id is null and entry_type is null
      else entry_id is not null and asset_id is null and entry_type is not null
    end
  ),
  -- An item's rows go with its permanent deletion (run as the table's owner: no role has DELETE).
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id) on delete cascade,
  foreign key (tenant_id, asset_id) references cms.assets (tenant_id, id) on delete cascade
);

-- A tenant's record, newest first, and an entry's; the third serves the cascade of a file's deletion.
create index activity_tenant_at_idx on cms.activity (tenant_id, at);
create index activity_tenant_entry_at_idx on cms.activity (tenant_id, entry_id, at);
create index activity_tenant_asset_idx on cms.activity (tenant_id, asset_id);

-- The time and the actor are the database's, never the caller's (decision 11, as
-- private.audit_force_actor). Whenever auth.uid() is not null the actor is that user, whatever the
-- insert named. Otherwise (service_role, the owner) the writer names it: the purge's editor, or
-- null for the system.
--
-- A BEFORE trigger whose name sorts after this one could still change NEW; for editors the insert
-- policy's WITH CHECK (actor_id = auth.uid()) runs after every BEFORE trigger and refuses such a
-- row.
create function private.activity_force_actor()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is not null then
    new.actor_id := v_uid;
  end if;
  new.at := pg_catalog.now();
  return new;
end;
$$;

create trigger activity_force_actor
  before insert on cms.activity
  for each row
  execute function private.activity_force_actor();

-- RLS (§4.5): the membership policy of the other tenant tables, verbatim, for reading; for
-- writing, the audit log's (20261102000700_audit.sql): the row's actor is the signed-in user, who
-- is a member of its tenant. Keep the membership predicate identical to theirs. No console policy.
alter table cms.activity enable row level security;

create policy activity_select_member on cms.activity
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = activity.tenant_id and m.user_id = (select auth.uid())
  ));

create policy activity_insert_member on cms.activity
  for insert to authenticated
  with check (
    actor_id = (select auth.uid())
    and exists (
      select 1 from cms.memberships m
      where m.tenant_id = activity.tenant_id and m.user_id = (select auth.uid())
    )
  );

-- authenticated: SELECT under the member policy, and INSERT so the triggers and api.restore_draft
-- can write as the editor (cms is not exposed: there is no other route). service_role: INSERT, for
-- the purge. INSERT is per column and leaves out id (generated always, so OVERRIDING SYSTEM VALUE
-- is refused too) and at (the trigger's). Never UPDATE, DELETE or TRUNCATE for any API role.
revoke all on cms.activity from public, anon, authenticated, service_role;
grant select on cms.activity to authenticated;
grant insert (tenant_id, actor_id, kind, entry_id, asset_id, entry_type, ref)
  on cms.activity to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The triggers. New functions beside the audit triggers, which are not touched. Each names no
-- actor: activity_force_actor sets the signed-in user, and without one the row is the system's.

-- Entries: created; into the trash and out of it; moved (the condition of the audit log's
-- entry.moved: any change of order_key, published or not).
create function private.activity_entries()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into cms.activity (tenant_id, actor_id, kind, entry_id, entry_type)
    values (new.tenant_id, null, 'entry.created', new.id, new.type);
    return null;
  end if;
  if old.archived_at is null and new.archived_at is not null then
    insert into cms.activity (tenant_id, actor_id, kind, entry_id, entry_type)
    values (new.tenant_id, null, 'entry.trashed', new.id, new.type);
  end if;
  if old.archived_at is not null and new.archived_at is null then
    insert into cms.activity (tenant_id, actor_id, kind, entry_id, entry_type)
    values (new.tenant_id, null, 'entry.untrashed', new.id, new.type);
  end if;
  if new.order_key is distinct from old.order_key then
    insert into cms.activity (tenant_id, actor_id, kind, entry_id, entry_type)
    values (new.tenant_id, null, 'entry.moved', new.id, new.type);
  end if;
  return null;
end;
$$;

create trigger entries_activity_insert
  after insert on cms.entries
  for each row
  execute function private.activity_entries();

-- Keep this WHEN clause identical to the function's IF conditions above.
create trigger entries_activity_update
  after update on cms.entries
  for each row
  when ((old.archived_at is null and new.archived_at is not null)
        or (old.archived_at is not null and new.archived_at is null)
        or old.order_key is distinct from new.order_key)
  execute function private.activity_entries();

-- Files: registered; details changed (the audit log's asset.updated: one of the five fields), with
-- the names of the fields that changed and the version the change reached, which
-- assets_zz_details_version has set by the time this AFTER trigger runs; into the trash and out.
create function private.activity_assets()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into cms.activity (tenant_id, actor_id, kind, asset_id)
    values (new.tenant_id, null, 'asset.uploaded', new.id);
    return null;
  end if;
  if (new.focal_x, new.focal_y, new.default_alt, new.caption, new.credit)
     is distinct from (old.focal_x, old.focal_y, old.default_alt, old.caption, old.credit) then
    insert into cms.activity (tenant_id, actor_id, kind, asset_id, ref)
    values (new.tenant_id, null, 'asset.details_changed', new.id,
            pg_catalog.jsonb_build_object(
              'fields', pg_catalog.to_jsonb(pg_catalog.array_remove(array[
                case when new.focal_x is distinct from old.focal_x then 'focal_x' end,
                case when new.focal_y is distinct from old.focal_y then 'focal_y' end,
                case when new.default_alt is distinct from old.default_alt then 'default_alt' end,
                case when new.caption is distinct from old.caption then 'caption' end,
                case when new.credit is distinct from old.credit then 'credit' end], null)),
              'details_version', new.details_version));
  end if;
  if old.archived_at is null and new.archived_at is not null then
    insert into cms.activity (tenant_id, actor_id, kind, asset_id)
    values (new.tenant_id, null, 'asset.trashed', new.id);
  end if;
  if old.archived_at is not null and new.archived_at is null then
    insert into cms.activity (tenant_id, actor_id, kind, asset_id)
    values (new.tenant_id, null, 'asset.untrashed', new.id);
  end if;
  return null;
end;
$$;

create trigger assets_activity_insert
  after insert on cms.assets
  for each row
  execute function private.activity_assets();

-- Keep this WHEN clause identical to the function's IF conditions above.
create trigger assets_activity_update
  after update on cms.assets
  for each row
  when ((old.focal_x, old.focal_y, old.default_alt, old.caption, old.credit)
          is distinct from (new.focal_x, new.focal_y, new.default_alt, new.caption, new.credit)
        or (old.archived_at is null and new.archived_at is not null)
        or (old.archived_at is not null and new.archived_at is null))
  execute function private.activity_assets();

-- Permanent deletion, at the tombstone (see the header): the same trigger events as
-- private.audit_purged_items, and its actor, purged_by. The row is written only while the item is
-- still there, which it always is for the purge (private.purge_item writes the tombstone, then
-- deletes); a tombstone written for an item this database does not hold (the owner's recovery
-- procedure) deleted nothing here and records nothing.
create function private.activity_purged_items()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_type text;
begin
  if new.kind = 'entry' then
    select e.type into v_type from cms.entries e where e.tenant_id = new.tenant_id and e.id = new.id;
    if found then
      insert into cms.activity (tenant_id, actor_id, kind, entry_type)
      values (new.tenant_id, new.purged_by, 'entry.deleted', v_type);
    end if;
  elsif exists (select 1 from cms.assets a where a.tenant_id = new.tenant_id and a.id = new.id) then
    insert into cms.activity (tenant_id, actor_id, kind)
    values (new.tenant_id, new.purged_by, 'asset.deleted');
  end if;
  return null;
end;
$$;

create trigger purged_items_activity
  after insert or update on cms.purged_items
  for each row
  execute function private.activity_purged_items();

-- ---------------------------------------------------------------------------
-- 3. Restore from a publication: api.save_draft's seven arguments and answer, plus the revision
-- the data came from. The revision must be visible to the caller (RLS: a member of its tenant) and
-- a revision of this entry; not_found otherwise, before anything is written. Then the save, whose
-- errors pass through unchanged (version_conflict, not_found, the draft's own checks), and the
-- activity row, in this one transaction: both happen or neither.
--
-- The data is the caller's, as in api.save_draft: the application upcasts the revision's data to
-- the type's current version before saving it, so the database cannot compare the two. The row is
-- attribution inside a tenant (who restored from which publication), not proof of what was saved.
create function api.restore_draft(p_entry_id uuid, p_revision_id uuid, p_expected_version int, p_data jsonb,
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

  v_version := api.save_draft(p_entry_id, p_expected_version, p_data, p_schema_version, p_title, p_sort_at,
                              p_preview_detail);

  insert into cms.activity (tenant_id, actor_id, kind, entry_id, entry_type, ref)
  values (v_tenant_id, null, 'draft.restored', p_entry_id, v_type,
          pg_catalog.jsonb_build_object('revision_id', p_revision_id, 'draft_version', v_version));
  return v_version;
end;
$$;

revoke all on function api.restore_draft(uuid, uuid, int, jsonb, int, text, timestamptz, text) from public, anon, service_role;
grant execute on function api.restore_draft(uuid, uuid, int, jsonb, int, text, timestamptz, text) to authenticated;
