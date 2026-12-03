-- H2: trash and recovery (docs/plans/2026-12-03-trash.md, sections 1 to 6; spec §4.3, §4.5, §4.6,
-- §4.7, §5.6; Einar's approval of 2026-12-03). One „Eyða" for entries and library files: a deleted
-- item goes to the trash for 30 days, where an editor restores it or deletes it for good; after the
-- 30 days it is purged by the sweep. The archive retires into the trash. Every tenant; nothing
-- tenant-specific.
--
--   1. The trash is archived_at: from here on it means "trashed at", and every query that already
--      leaves archived rows out (the release snapshot, the lists, the picker, the library, slugs,
--      singletons, the manual order, the site checks) leaves trashed rows out unchanged. A new
--      column trashed_by on entries and assets, set by a BEFORE UPDATE trigger to auth.uid() when an
--      item goes into the trash and cleared when it comes back; no role is granted it. The window
--      is one constant, private.trash_window() (30 days). Rows archived before this migration move
--      into the trash with a fresh window (archived_at = now()); nothing is deleted.
--   2. cms.purged_items, the tombstone of a deleted item: (tenant_id, id, kind, purged_at,
--      purged_by). Members read their tenant's rows; only the purge writes them. Its trigger writes
--      the audit event entry.deleted or asset.deleted, before the row itself is deleted, so the
--      event still reads the row's type, slug and title, or filename and size.
--   3. Foreign keys into entries, assets and revisions cascade on delete (the design's table), so a
--      purge deletes one row and everything the item owns goes with it: its draft and draft
--      references, its revisions and their references, its publish requests and site checks.
--   4. private.drafts_sync_refs skips a reference whose target is a tombstone of the draft's own
--      tenant (and is not there): restoring an old revision, or a trashed entry whose draft named a
--      deleted item, saves normally and shows the reference as missing; a publish refuses it
--      (worker_commit_publish: not_found). Any other missing target, or another tenant's row, still
--      fails the save with 23503 (§4.1 rule 3). Revision references stay strict.
--   5. The editor's functions and view: api.trash_entry, api.restore_entry, api.trash_assets,
--      api.restore_assets and api.trash_list.
--   6. Permanent deletion, service_role only: api.purge_entry, api.purge_assets (the editor's „Eyða
--      endanlega", through privileged server code that passes the session's user as p_actor) and
--      api.worker_purge_expired (the sweep's step, p_actor null). One private predicate decides
--      both and the sweep only chooses items it would not refuse, so a blocked item never holds up
--      the rest. service_role gets DELETE on entries and assets, and nothing more on the tables the
--      cascade reaches (run by the table owner).
--   7. Audit: entry.trashed and asset.trashed replace entry.archived and asset.archived; new
--      entry.restored and asset.restored (here) and entry.deleted and asset.deleted (part 2). Past
--      events keep their names.
--   8. EXECUTE on api.archive_entry and api.archive_asset is revoked from authenticated. The
--      functions stay.
--
-- Why revision_refs cascades on its targets. Revisions are immutable and kept, so a reference in an
-- old revision of another entry would otherwise block a deletion for ever. The purge refuses while
-- any current published revision refers to the item, under the locks the worker's commit also takes
-- (the item FOR UPDATE; the commit locks its targets FOR SHARE), so the cascade only ever removes
-- references of old revisions and of the deleted entry's own revisions. The release build, the
-- snapshot and the live checks read only current revisions, so they never meet a missing row. The
-- old revision's JSON keeps its _ref; history is not rewritten.
--
-- Why a tombstone. A purged item's id can stay behind in JSON a draft can get back: an old revision
-- restored into the draft, or a trashed entry's draft whose reference was cascaded away. Without
-- the tombstone that draft could never be saved again (23503). The tombstone lets the save drop
-- exactly the references to a known deleted item of the same tenant; nothing else is loosened.
-- Asset ids are chosen by the uploader and the import derives them from the file's digest, so a
-- deleted file's id can be registered again: a reference then reaches the new row (sync_refs skips
-- only a target that is not there), and a second purge updates the tombstone and writes its own
-- event (the trigger fires on insert and update).
--
-- "In use", for trashing a file and for any purge: the current draft of a live (not trashed) entry
-- refers to the item, or the current published revision of any entry does (trashed ones included:
-- an unpublish may not have committed yet). It is api.asset_list's in_use for files, made one
-- function here (private.trash_uses) for both kinds.
--
-- A public copy is never stranded: a file is still_public while its public_path is set or an
-- uncleaned release lists it (retention finds the copy's filename by joining assets); an entry that
-- was ever published is still_public until its latest committed request is an unpublish a release
-- carries and every release of its tenant numbered below that release is cleaned (its withdrawal's
-- live checks and the housekeeping release are then over, so the purge never deletes the requests
-- the withdrawal confirmation still reads).
--
-- Additive and forward-only, because production has no backups and the app that is live when this
-- lands must keep working until the next one is deployed, with one exception: part 8 closes the
-- archive functions, so the live editor's „Setja í skjalasafn" fails (permission denied, nothing
-- written) until the editor change that replaces it is deployed. Deploy the two together.
--   - nothing is dropped and no function changes its signature; the foreign keys are dropped and
--     added again in one transaction, with the same columns, validated;
--   - the replaced functions and triggers (audit_entries, audit_assets, drafts_sync_refs) keep
--     their signatures and every other event and behaviour;
--   - the only row change is the move of archived rows' archived_at (part 1), which fires no audit
--     event (the audit triggers fire on going into or out of the trash only).
--
-- Every function is SECURITY INVOKER with search_path = '' and schema-qualified names; the view is
-- security_invoker. EXECUTE: the editor's functions and the view for authenticated only, the
-- purge functions for service_role only (PUBLIC has none through Task 4's global default
-- privileges; anon and the other role are revoked explicitly). Errors follow decision 3 (P0001
-- with not_found, tenant_inactive, forbidden, slug_taken, singleton_taken); 22023 for a bad
-- argument, as retention's functions answer.

-- Every lock below is held to the end of this migration's transaction, and while one waits, every
-- new request on that table queues behind it. So no wait may be long: past 5 s the migration
-- fails, whole, having changed nothing, and is simply run again (docs/runbooks/operations.md §8).
-- The foreign keys are re-added in the order the live app takes the same tables' locks (a draft
-- save writes draft_refs and then checks its keys into entries and assets; the worker's commit
-- locks entries and assets and then writes revisions and revision_refs). All tables are small, so
-- each validation scan is brief.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The trash: trashed_by, the window, and the move of archived rows.

alter table cms.entries add column trashed_by uuid;
alter table cms.assets add column trashed_by uuid;

-- No grant: authenticated's INSERT and UPDATE on both tables are per column, so nobody but the
-- owner names trashed_by, and the trigger below decides it on every update whatever was written.
-- auth.uid() is null for the service role and the owner, so their trashing records no one.
create function private.set_trashed_by()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.archived_at is null then
    new.trashed_by := null;
  elsif old.archived_at is null then
    new.trashed_by := auth.uid();
  else
    new.trashed_by := old.trashed_by;
  end if;
  return new;
end;
$$;

create trigger entries_set_trashed_by
  before update on cms.entries
  for each row
  execute function private.set_trashed_by();

create trigger assets_set_trashed_by
  before update on cms.assets
  for each row
  execute function private.set_trashed_by();

-- The window, in one place: an item's purge_after is archived_at + trash_window(). api.trash_list
-- reads it as the editor and worker_purge_expired as the service role.
create function private.trash_window()
returns interval
language sql
immutable
security invoker
set search_path = ''
as $$
  select interval '30 days'
$$;

-- Archived rows move into the trash with a fresh window, so nothing is purged before 30 days after
-- this deploy. The original archive time stays in the audit log (entry.archived, asset.archived).
-- trashed_by stays null (the trigger keeps it: the rows were already archived).
update cms.entries set archived_at = now() where archived_at is not null;
update cms.assets set archived_at = now() where archived_at is not null;

-- ---------------------------------------------------------------------------
-- 2. The tombstone.

create table cms.purged_items (
  tenant_id uuid not null references cms.tenants (id),
  id uuid not null,
  kind text not null check (kind in ('entry', 'asset')),
  purged_at timestamptz not null default now(),
  purged_by uuid,
  primary key (tenant_id, id)
);

-- RLS (§4.5): the membership policy of the other tenant tables, verbatim
-- (20261102000300_content.sql). Keep the predicate identical to theirs. No console policy.
alter table cms.purged_items enable row level security;

create policy purged_items_select_member on cms.purged_items
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = purged_items.tenant_id and m.user_id = (select auth.uid())
  ));

-- authenticated: SELECT, which drafts_sync_refs needs as the saving editor. service_role: what the
-- purge writes (insert, or update when a re-registered file's id is deleted again; purged_at is the
-- database clock on insert and set to it on update). No DELETE or TRUNCATE for anyone.
revoke all on cms.purged_items from public, anon, authenticated, service_role;
grant select on cms.purged_items to authenticated;
grant select on cms.purged_items to service_role;
grant insert (tenant_id, id, kind, purged_by) on cms.purged_items to service_role;
grant update (kind, purged_at, purged_by) on cms.purged_items to service_role;

-- The audit event of a deletion (§4.7). The purge writes the tombstone and then deletes the row, in
-- one transaction, so this AFTER trigger still reads the row. The actor is purged_by: the editor
-- the privileged code names, or null for the sweep (audit_force_actor then makes it
-- system.entry.deleted). auth.uid() is null for the service role, so purged_by stands.
create function private.audit_purged_items()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.kind = 'entry' then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, new.purged_by, 'entry.deleted', 'entry', new.id,
            (select pg_catalog.jsonb_build_object('type', e.type, 'slug', e.slug, 'title', d.title)
             from cms.entries e
             left join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id
             where e.tenant_id = new.tenant_id and e.id = new.id));
  else
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, new.purged_by, 'asset.deleted', 'asset', new.id,
            (select pg_catalog.jsonb_build_object('filename', a.filename, 'bytes', a.bytes)
             from cms.assets a
             where a.tenant_id = new.tenant_id and a.id = new.id));
  end if;
  return null;
end;
$$;

create trigger purged_items_audit
  after insert or update on cms.purged_items
  for each row
  execute function private.audit_purged_items();

-- ---------------------------------------------------------------------------
-- 3. The cascades (design section 4). Same names, same columns.

alter table cms.draft_refs
  drop constraint draft_refs_tenant_id_target_entry_id_fkey,
  add constraint draft_refs_tenant_id_target_entry_id_fkey foreign key (tenant_id, target_entry_id)
    references cms.entries (tenant_id, id) on delete cascade,
  drop constraint draft_refs_tenant_id_target_asset_id_fkey,
  add constraint draft_refs_tenant_id_target_asset_id_fkey foreign key (tenant_id, target_asset_id)
    references cms.assets (tenant_id, id) on delete cascade;

alter table cms.drafts
  drop constraint drafts_tenant_id_entry_id_fkey,
  add constraint drafts_tenant_id_entry_id_fkey foreign key (tenant_id, entry_id)
    references cms.entries (tenant_id, id) on delete cascade;

alter table cms.revisions
  drop constraint revisions_tenant_id_entry_id_fkey,
  add constraint revisions_tenant_id_entry_id_fkey foreign key (tenant_id, entry_id)
    references cms.entries (tenant_id, id) on delete cascade;

alter table cms.revision_refs
  drop constraint revision_refs_tenant_id_revision_id_fkey,
  add constraint revision_refs_tenant_id_revision_id_fkey foreign key (tenant_id, revision_id)
    references cms.revisions (tenant_id, id) on delete cascade,
  drop constraint revision_refs_tenant_id_target_entry_id_fkey,
  add constraint revision_refs_tenant_id_target_entry_id_fkey foreign key (tenant_id, target_entry_id)
    references cms.entries (tenant_id, id) on delete cascade,
  drop constraint revision_refs_tenant_id_target_asset_id_fkey,
  add constraint revision_refs_tenant_id_target_asset_id_fkey foreign key (tenant_id, target_asset_id)
    references cms.assets (tenant_id, id) on delete cascade;

alter table cms.publish_requests
  drop constraint publish_requests_tenant_id_entry_id_fkey,
  add constraint publish_requests_tenant_id_entry_id_fkey foreign key (tenant_id, entry_id)
    references cms.entries (tenant_id, id) on delete cascade;

alter table cms.site_entry_checks
  drop constraint site_entry_checks_tenant_id_entry_id_fkey,
  add constraint site_entry_checks_tenant_id_entry_id_fkey foreign key (tenant_id, entry_id)
    references cms.entries (tenant_id, id) on delete cascade;

-- The other keys among these tables stay NO ACTION (entries_published_rev_fkey, publish_requests
-- and site_entry_checks to their revision, site_entry_checks to its request): the cascade deletes
-- their rows in the same statement, and NO ACTION is checked at its end.
--
-- References by entry, as media_library's indexes are by file: the cascade of an entry's deletion
-- and private.trash_uses look references up by their target entry, which no index led with.
create index draft_refs_target_entry_tenant_idx on cms.draft_refs (target_entry_id, tenant_id)
  where target_entry_id is not null;
create index revision_refs_target_entry_tenant_idx on cms.revision_refs (target_entry_id, tenant_id)
  where target_entry_id is not null;

-- ---------------------------------------------------------------------------
-- 4. A dangling reference to a deleted item stays editable. As in 20261102000400_refs.sql, plus
-- the one filter: a reference is skipped when its target is a tombstone of the draft's own tenant,
-- of the reference's kind, and the target row is not there. The tenant is the draft's, so another
-- tenant's tombstone never lets anything through; a re-registered file (same id) is there, so its
-- reference is kept. The editor reads purged_items under its member policy, the draft's tenant
-- being one of theirs (the draft's own policies).
create or replace function private.drafts_sync_refs()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.data is not distinct from old.data then
    return null;
  end if;
  delete from cms.draft_refs d
  where d.tenant_id = new.tenant_id and d.entry_id = new.entry_id;
  insert into cms.draft_refs (tenant_id, entry_id, path, target_entry_id, target_asset_id)
  select new.tenant_id, new.entry_id, x.path,
         case when x.kind = 'entry' then x.ref end,
         case when x.kind = 'asset' then x.ref end
  from private.extract_refs(new.data) as x
  where not (
    exists (select 1 from cms.purged_items p
            where p.tenant_id = new.tenant_id and p.id = x.ref and p.kind = x.kind)
    and not exists (select 1 from cms.entries e
                    where x.kind = 'entry' and e.tenant_id = new.tenant_id and e.id = x.ref)
    and not exists (select 1 from cms.assets a
                    where x.kind = 'asset' and a.tenant_id = new.tenant_id and a.id = x.ref));
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- The shared predicate: where an item is in use.

-- One row per entry and place that uses the item, as a JSON array ordered by entry and place:
-- [{ entry_id, type, title, where: 'draft' | 'published' }]. draft: the entry is not trashed and its
-- current draft refers to the item. published: the revision the entry's published_rev_id points
-- to refers to it, trashed or not. title is the draft's, as in api.asset_usage. '[]' when unused.
-- Runs as the caller: under RLS for an editor (the tenant is one of theirs), every row for the
-- service role. p_kind is 'entry' or 'asset'.
create function private.trash_uses(p_tenant_id uuid, p_kind text, p_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                    'entry_id', u.entry_id, 'type', e.type, 'title', d.title, 'where', u.place)
                  order by u.entry_id, u.place), '[]'::jsonb)
  from (
    select dr.entry_id, 'draft'::text as place
    from cms.draft_refs dr
    where p_kind = 'asset' and dr.target_asset_id = p_id and dr.tenant_id = p_tenant_id
    union
    select dr.entry_id, 'draft'
    from cms.draft_refs dr
    where p_kind = 'entry' and dr.target_entry_id = p_id and dr.tenant_id = p_tenant_id
    union
    select r.entry_id, 'published'
    from cms.revision_refs rr
    join cms.revisions r on r.tenant_id = rr.tenant_id and r.id = rr.revision_id
    join cms.entries p on p.tenant_id = r.tenant_id and p.id = r.entry_id and p.published_rev_id = r.id
    where p_kind = 'asset' and rr.target_asset_id = p_id and rr.tenant_id = p_tenant_id
    union
    select r.entry_id, 'published'
    from cms.revision_refs rr
    join cms.revisions r on r.tenant_id = rr.tenant_id and r.id = rr.revision_id
    join cms.entries p on p.tenant_id = r.tenant_id and p.id = r.entry_id and p.published_rev_id = r.id
    where p_kind = 'entry' and rr.target_entry_id = p_id and rr.tenant_id = p_tenant_id
  ) u
  join cms.entries e on e.tenant_id = p_tenant_id and e.id = u.entry_id
  left join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id
  where u.place = 'published' or e.archived_at is null
$$;

-- ---------------------------------------------------------------------------
-- 5. The editor's functions.

-- Moves an entry into the trash. The entry row is locked first (the worker's commit locks it FOR
-- UPDATE too), then the tenant row FOR SHARE through the lock-only grant, as in api.move_entry.
-- A singleton is refused (forbidden): its type's page would create a new one. If the entry is
-- withdrawable (published, or a publish in flight: api.request_unpublish's own test), the
-- withdrawal is requested first, through api.request_unpublish, unless the entry's newest request
-- already is an unpublish in flight; trashing is never refused because of references, as
-- unpublishing never is. Returns { result: 'trashed' | 'already_trashed', withdrawing }, where
-- withdrawing is true when a withdrawal is under way after the call (requested now or already in
-- flight); always false for already_trashed, which changes nothing.
create function api.trash_entry(p_entry_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_singleton boolean;
  v_archived_at timestamptz;
  v_status text;
  v_withdrawable boolean;
  v_unpublishing boolean;
begin
  select e.tenant_id, e.singleton, e.archived_at into v_tenant_id, v_singleton, v_archived_at
  from cms.entries e
  where e.id = p_entry_id
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  if v_singleton then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if v_archived_at is not null then
    return pg_catalog.jsonb_build_object('result', 'already_trashed', 'withdrawing', false);
  end if;

  -- Keep identical to api.restore_entry's. The withdrawable test is api.request_unpublish's.
  select e.published_rev_id is not null or exists (
           select 1 from cms.publish_requests r
           where r.tenant_id = e.tenant_id and r.entry_id = e.id
             and r.action = 'publish' and r.status in ('pending', 'validating')),
         coalesce((select l.action = 'unpublish' and l.status in ('pending', 'validating')
                   from cms.publish_requests l
                   where l.tenant_id = e.tenant_id and l.entry_id = e.id
                   order by l.requested_at desc, l.id desc
                   limit 1), false)
    into v_withdrawable, v_unpublishing
  from cms.entries e
  where e.id = p_entry_id;
  if v_withdrawable and not v_unpublishing then
    perform api.request_unpublish(p_entry_id);
  end if;

  update cms.entries e set archived_at = pg_catalog.now() where e.id = p_entry_id;
  return pg_catalog.jsonb_build_object('result', 'trashed', 'withdrawing', v_withdrawable);
end;
$$;

-- Takes an entry out of the trash. The entry row is locked, then the tenant row FOR SHARE. An entry
-- that is not in the trash is left as it is. Then, under the (tenant, type) advisory lock that
-- private.entries_check_singleton and api.move_entry take, so a creation of the type waits:
--   - singleton_taken when the type has a live entry that the restored one cannot live beside: a
--     singleton beside any other live entry of its type, or any entry beside a live singleton;
--   - its slug, if a live entry of its type now holds it: an entry never published gets slug null
--     (the next save derives one from the title); one published once (slug locked) is refused
--     with slug_taken.
-- If the entry is still withdrawable (an unpublish not committed yet, or a publish that slipped in
-- while it was trashed) and its newest request is not an unpublish in flight, an unpublish is
-- requested: a restored entry is never published by the restore.
create function api.restore_entry(p_entry_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_type text;
  v_slug text;
  v_singleton boolean;
  v_archived_at timestamptz;
  v_first_published_at timestamptz;
  v_status text;
  v_withdrawable boolean;
  v_unpublishing boolean;
  v_constraint text;
begin
  select e.tenant_id, e.type, e.slug, e.singleton, e.archived_at, e.first_published_at
    into v_tenant_id, v_type, v_slug, v_singleton, v_archived_at, v_first_published_at
  from cms.entries e
  where e.id = p_entry_id
  for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  if v_archived_at is null then
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_tenant_id::text || '/' || v_type, 0));
  if exists (
    select 1 from cms.entries e
    where e.tenant_id = v_tenant_id and e.type = v_type and e.archived_at is null and e.id <> p_entry_id
      and (v_singleton or e.singleton)
  ) then
    raise exception 'singleton_taken' using errcode = 'P0001';
  end if;
  if v_slug is not null and exists (
    select 1 from cms.entries e
    where e.tenant_id = v_tenant_id and e.type = v_type and e.slug = v_slug and e.archived_at is null
      and e.id <> p_entry_id
  ) then
    if v_first_published_at is not null then
      raise exception 'slug_taken' using errcode = 'P0001';
    end if;
    v_slug := null;
  end if;

  begin
    update cms.entries e set archived_at = null, slug = v_slug where e.id = p_entry_id;
  exception when unique_violation then
    -- A live entry took the slug after the check above (api.set_slug and api.create_entry take no
    -- advisory lock).
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint <> 'entries_tenant_type_slug_key' then
      raise;
    end if;
    if v_first_published_at is not null then
      raise exception 'slug_taken' using errcode = 'P0001';
    end if;
    update cms.entries e set archived_at = null, slug = null where e.id = p_entry_id;
  end;

  -- Keep identical to api.trash_entry's. The withdrawable test is api.request_unpublish's.
  select e.published_rev_id is not null or exists (
           select 1 from cms.publish_requests r
           where r.tenant_id = e.tenant_id and r.entry_id = e.id
             and r.action = 'publish' and r.status in ('pending', 'validating')),
         coalesce((select l.action = 'unpublish' and l.status in ('pending', 'validating')
                   from cms.publish_requests l
                   where l.tenant_id = e.tenant_id and l.entry_id = e.id
                   order by l.requested_at desc, l.id desc
                   limit 1), false)
    into v_withdrawable, v_unpublishing
  from cms.entries e
  where e.id = p_entry_id;
  if v_withdrawable and not v_unpublishing then
    perform api.request_unpublish(p_entry_id);
  end if;
end;
$$;

-- Moves files into the trash: at most 200 distinct ids (22023 for more, a null array or a null
-- id), one row per distinct id, in id order. The rows are locked FOR UPDATE in id order first: the
-- worker's commit locks the files it references FOR SHARE, so it serialises with this as it did
-- with api.archive_asset. result:
--   trashed          moved into the trash now
--   already_trashed  in the trash already; nothing changes
--   in_use           private.trash_uses is not empty; uses lists where (null for every other result)
--   not_found        no file the caller can see
--   tenant_inactive  the file's tenant is not active (its row locked FOR SHARE)
create function api.trash_assets(p_asset_ids uuid[])
returns table (asset_id uuid, result text, uses jsonb)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id uuid;
  v_tenant_id uuid;
  v_archived_at timestamptz;
  v_status text;
  v_uses jsonb;
begin
  if p_asset_ids is null or exists (select 1 from pg_catalog.unnest(p_asset_ids) as u where u is null)
     or (select pg_catalog.count(distinct u) from pg_catalog.unnest(p_asset_ids) as u) > 200 then
    raise exception 'p_asset_ids must hold at most 200 distinct ids and no null' using errcode = '22023';
  end if;
  perform 1 from cms.assets a where a.id = any (p_asset_ids) order by a.id for update;
  for v_id in select distinct u from pg_catalog.unnest(p_asset_ids) as u order by u loop
    asset_id := v_id;
    uses := null;
    select a.tenant_id, a.archived_at into v_tenant_id, v_archived_at from cms.assets a where a.id = v_id;
    if not found then
      result := 'not_found';
      return next;
      continue;
    end if;
    select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
    if v_status is distinct from 'active' then
      result := 'tenant_inactive';
    elsif v_archived_at is not null then
      result := 'already_trashed';
    else
      v_uses := private.trash_uses(v_tenant_id, 'asset', v_id);
      if v_uses <> '[]'::jsonb then
        result := 'in_use';
        uses := v_uses;
      else
        update cms.assets a set archived_at = pg_catalog.now() where a.id = v_id;
        result := 'trashed';
      end if;
    end if;
    return next;
  end loop;
end;
$$;

-- Takes files out of the trash: the same arguments and order as api.trash_assets. result:
-- restored, not_trashed (left as it is), not_found, tenant_inactive.
create function api.restore_assets(p_asset_ids uuid[])
returns table (asset_id uuid, result text)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id uuid;
  v_tenant_id uuid;
  v_archived_at timestamptz;
  v_status text;
begin
  if p_asset_ids is null or exists (select 1 from pg_catalog.unnest(p_asset_ids) as u where u is null)
     or (select pg_catalog.count(distinct u) from pg_catalog.unnest(p_asset_ids) as u) > 200 then
    raise exception 'p_asset_ids must hold at most 200 distinct ids and no null' using errcode = '22023';
  end if;
  perform 1 from cms.assets a where a.id = any (p_asset_ids) order by a.id for update;
  for v_id in select distinct u from pg_catalog.unnest(p_asset_ids) as u order by u loop
    asset_id := v_id;
    select a.tenant_id, a.archived_at into v_tenant_id, v_archived_at from cms.assets a where a.id = v_id;
    if not found then
      result := 'not_found';
      return next;
      continue;
    end if;
    select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
    if v_status is distinct from 'active' then
      result := 'tenant_inactive';
    elsif v_archived_at is null then
      result := 'not_trashed';
    else
      update cms.assets a set archived_at = null where a.id = v_id;
      result := 'restored';
    end if;
    return next;
  end loop;
end;
$$;

revoke all on function api.trash_entry(uuid), api.restore_entry(uuid), api.trash_assets(uuid[]),
  api.restore_assets(uuid[]) from public, anon, service_role;
grant execute on function api.trash_entry(uuid), api.restore_entry(uuid), api.trash_assets(uuid[]),
  api.restore_assets(uuid[]) to authenticated;

-- The trash: one row per trashed entry or file of the caller's tenants (RLS on entries, drafts and
-- assets, which carry no console policy). kind 'entry' or 'asset'; type is the entry's type, or
-- the file's kind as in api.asset_list ('image', 'document'); title is the draft's title or the
-- filename; trashed_at is archived_at; trashed_by is null for an item trashed before this
-- migration or by the service role; purge_after is when the sweep may delete it.
create view api.trash_list with (security_invoker = true) as
select 'entry'::text as kind, e.id, e.tenant_id, e.type, d.title, e.archived_at as trashed_at, e.trashed_by,
       e.archived_at + private.trash_window() as purge_after
from cms.entries e
left join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id
where e.archived_at is not null
union all
select 'asset'::text, a.id, a.tenant_id, case when a.mime like 'image/%' then 'image' else 'document' end,
       a.filename, a.archived_at, a.trashed_by, a.archived_at + private.trash_window()
from cms.assets a
where a.archived_at is not null;

revoke all on api.trash_list from public, anon, service_role;
grant select on api.trash_list to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Permanent deletion.

-- Why an item cannot be purged now, as { result, uses? }, or null when it can. One predicate for
-- the editor's purge and the sweep (which chooses only items this returns null for). In order:
--   not_found        no such item in the tenant
--   tenant_inactive  the tenant is not active
--   not_trashed      the item is not in the trash
--   in_flight        an entry with a request pending or validating
--   in_use           private.trash_uses is not empty (uses lists where)
--   still_public     a file whose public_path is set or that an uncleaned release lists in
--                    public_assets; an entry ever published, until its latest committed request is
--                    an unpublish carried by a release and every release of its tenant numbered
--                    below that release is cleaned
-- The caller holds the locks (private.purge_item); the sweep's choice re-runs it under them.
create function private.purge_refusal(p_kind text, p_tenant_id uuid, p_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_archived_at timestamptz;
  v_first_published_at timestamptz;
  v_public_path text;
  v_uses jsonb;
begin
  if p_kind = 'entry' then
    select e.archived_at, e.first_published_at into v_archived_at, v_first_published_at
    from cms.entries e where e.tenant_id = p_tenant_id and e.id = p_id;
  else
    select a.archived_at, a.public_path into v_archived_at, v_public_path
    from cms.assets a where a.tenant_id = p_tenant_id and a.id = p_id;
  end if;
  if not found then
    return pg_catalog.jsonb_build_object('result', 'not_found');
  end if;
  if not exists (select 1 from cms.tenants t where t.id = p_tenant_id and t.status = 'active') then
    return pg_catalog.jsonb_build_object('result', 'tenant_inactive');
  end if;
  if v_archived_at is null then
    return pg_catalog.jsonb_build_object('result', 'not_trashed');
  end if;
  if p_kind = 'entry' and exists (
    select 1 from cms.publish_requests r
    where r.tenant_id = p_tenant_id and r.entry_id = p_id and r.status in ('pending', 'validating')
  ) then
    return pg_catalog.jsonb_build_object('result', 'in_flight');
  end if;
  v_uses := private.trash_uses(p_tenant_id, p_kind, p_id);
  if v_uses <> '[]'::jsonb then
    return pg_catalog.jsonb_build_object('result', 'in_use', 'uses', v_uses);
  end if;
  if p_kind = 'asset' then
    if v_public_path is not null or exists (
      select 1 from cms.releases r
      where r.tenant_id = p_tenant_id and r.cleaned_at is null and p_id = any (r.public_assets)
    ) then
      return pg_catalog.jsonb_build_object('result', 'still_public');
    end if;
  elsif v_first_published_at is not null and not exists (
    select 1
    from (select l.action, l.release_id
          from cms.publish_requests l
          where l.tenant_id = p_tenant_id and l.entry_id = p_id and l.status = 'committed'
          order by l.requested_at desc, l.id desc
          limit 1) latest
    join cms.releases w on w.tenant_id = p_tenant_id and w.id = latest.release_id
    where latest.action = 'unpublish'
      and not exists (select 1 from cms.releases b
                      where b.tenant_id = p_tenant_id and b.number < w.number and b.cleaned_at is null)
  ) then
    return pg_catalog.jsonb_build_object('result', 'still_public');
  end if;
  return null;
end;
$$;

-- Purges one item, as { result, uses? }: 'deleted' or private.purge_refusal's answer. p_actor
-- null is the sweep; otherwise the editor the privileged code acts for, who must be a member of
-- the item's tenant (not_found otherwise, before anything is locked). Locks, in this order:
--   1. the entries that refer to the item (their draft, or their current published revision),
--      FOR SHARE in id order, so a concurrent restore of one (FOR UPDATE) waits for the purge, and
--      a purge never deletes under an entry that has just come back;
--   2. the item FOR UPDATE: the worker's commit locks its targets FOR SHARE after locking its own
--      entry, which step 1 already holds, so the two wait for each other in one order; and a draft
--      save adding a reference takes FOR KEY SHARE on the item;
--   3. the tenant row FOR SHARE, so a suspension waits or is seen.
-- Then, in new statements, the refusal is checked; if none, the tombstone is written (its trigger
-- writes the audit event, reading the row) and the row deleted: everything it owns goes with it
-- through the cascades.
create function private.purge_item(p_kind text, p_id uuid, p_actor uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_refusal jsonb;
begin
  if p_kind = 'entry' then
    select e.tenant_id into v_tenant_id from cms.entries e where e.id = p_id;
  else
    select a.tenant_id into v_tenant_id from cms.assets a where a.id = p_id;
  end if;
  if not found or (p_actor is not null and not exists (
    select 1 from cms.memberships m where m.tenant_id = v_tenant_id and m.user_id = p_actor
  )) then
    return pg_catalog.jsonb_build_object('result', 'not_found');
  end if;

  if p_kind = 'entry' then
    perform 1 from cms.entries e
    where e.tenant_id = v_tenant_id
      and (e.id in (select dr.entry_id from cms.draft_refs dr
                    where dr.target_entry_id = p_id and dr.tenant_id = v_tenant_id)
           or (e.id, e.published_rev_id) in (select r.entry_id, r.id
                                             from cms.revision_refs rr
                                             join cms.revisions r on r.tenant_id = rr.tenant_id and r.id = rr.revision_id
                                             where rr.target_entry_id = p_id and rr.tenant_id = v_tenant_id))
    order by e.id
    for share;
    perform 1 from cms.entries e where e.tenant_id = v_tenant_id and e.id = p_id for update;
  else
    perform 1 from cms.entries e
    where e.tenant_id = v_tenant_id
      and (e.id in (select dr.entry_id from cms.draft_refs dr
                    where dr.target_asset_id = p_id and dr.tenant_id = v_tenant_id)
           or (e.id, e.published_rev_id) in (select r.entry_id, r.id
                                             from cms.revision_refs rr
                                             join cms.revisions r on r.tenant_id = rr.tenant_id and r.id = rr.revision_id
                                             where rr.target_asset_id = p_id and rr.tenant_id = v_tenant_id))
    order by e.id
    for share;
    perform 1 from cms.assets a where a.tenant_id = v_tenant_id and a.id = p_id for update;
  end if;
  perform 1 from cms.tenants t where t.id = v_tenant_id for share;

  v_refusal := private.purge_refusal(p_kind, v_tenant_id, p_id);
  if v_refusal is not null then
    return v_refusal;
  end if;

  insert into cms.purged_items (tenant_id, id, kind, purged_by)
  values (v_tenant_id, p_id, p_kind, p_actor)
  on conflict (tenant_id, id) do update
    set kind = excluded.kind, purged_at = pg_catalog.now(), purged_by = excluded.purged_by;
  if p_kind = 'entry' then
    delete from cms.entries e where e.tenant_id = v_tenant_id and e.id = p_id;
  else
    delete from cms.assets a where a.tenant_id = v_tenant_id and a.id = p_id;
  end if;
  return pg_catalog.jsonb_build_object('result', 'deleted');
end;
$$;

-- The editor's „Eyða endanlega" for an entry, through privileged server code (p_actor: the
-- session's user). 22023 for a null id.
create function api.purge_entry(p_entry_id uuid, p_actor uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_entry_id is null then
    raise exception 'p_entry_id is required' using errcode = '22023';
  end if;
  return private.purge_item('entry', p_entry_id, p_actor);
end;
$$;

-- The same for files: at most 200 distinct ids (22023 for more, a null array or a null id), one row
-- per distinct id, in id order; uses is set for in_use only.
create function api.purge_assets(p_asset_ids uuid[], p_actor uuid)
returns table (asset_id uuid, result text, uses jsonb)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id uuid;
  v_outcome jsonb;
begin
  if p_asset_ids is null or exists (select 1 from pg_catalog.unnest(p_asset_ids) as u where u is null)
     or (select pg_catalog.count(distinct u) from pg_catalog.unnest(p_asset_ids) as u) > 200 then
    raise exception 'p_asset_ids must hold at most 200 distinct ids and no null' using errcode = '22023';
  end if;
  for v_id in select distinct u from pg_catalog.unnest(p_asset_ids) as u order by u loop
    v_outcome := private.purge_item('asset', v_id, p_actor);
    asset_id := v_id;
    result := v_outcome ->> 'result';
    uses := v_outcome -> 'uses';
    return next;
  end loop;
end;
$$;

-- The sweep's step (design section 5): purges up to p_limit items whose purge_after is at or before
-- p_now, in active tenants, oldest first (then kind, id), choosing only items purge_refusal does
-- not refuse, so a blocked item never holds up the rest. Each goes through private.purge_item with
-- a null actor, which re-checks under its locks; a row per item chosen, with its result (deleted,
-- or the refusal if it changed between the choice and the lock). An item already gone is not
-- chosen again. 22023 when p_now is null or p_limit is not between 1 and 100.
create function api.worker_purge_expired(p_now timestamptz, p_limit int default 50)
returns table (kind text, id uuid, tenant_id uuid, result text)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_item record;
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'p_limit must be between 1 and 100' using errcode = '22023';
  end if;
  for v_item in
    select c.kind, c.id, c.tenant_id
    from (
      select 'entry'::text as kind, e.id, e.tenant_id, e.archived_at
      from cms.entries e
      join cms.tenants t on t.id = e.tenant_id and t.status = 'active'
      where e.archived_at is not null and e.archived_at + private.trash_window() <= p_now
      union all
      select 'asset'::text, a.id, a.tenant_id, a.archived_at
      from cms.assets a
      join cms.tenants t on t.id = a.tenant_id and t.status = 'active'
      where a.archived_at is not null and a.archived_at + private.trash_window() <= p_now
    ) c
    where private.purge_refusal(c.kind, c.tenant_id, c.id) is null
    order by c.archived_at, c.kind, c.id
    limit p_limit
  loop
    kind := v_item.kind;
    id := v_item.id;
    tenant_id := v_item.tenant_id;
    result := private.purge_item(v_item.kind, v_item.id, null) ->> 'result';
    return next;
  end loop;
end;
$$;

revoke all on function api.purge_entry(uuid, uuid), api.purge_assets(uuid[], uuid),
  api.worker_purge_expired(timestamptz, int) from public, anon, authenticated;
grant execute on function api.purge_entry(uuid, uuid), api.purge_assets(uuid[], uuid),
  api.worker_purge_expired(timestamptz, int) to service_role;

-- The private functions the api functions call run as their caller, so the caller needs EXECUTE
-- (as for private.extract_refs, decision 26): trash_window for the view (authenticated) and the
-- sweep (service_role); trash_uses for api.trash_assets (authenticated) and the purge
-- (service_role); purge_refusal and purge_item for the purge only. All are invoker functions
-- under RLS for an editor, and private is not exposed. The trigger functions need no grant.
revoke all on function private.trash_window(), private.trash_uses(uuid, text, uuid),
  private.purge_refusal(text, uuid, uuid), private.purge_item(text, uuid, uuid) from public, anon;
grant execute on function private.trash_window(), private.trash_uses(uuid, text, uuid) to authenticated, service_role;
grant execute on function private.purge_refusal(text, uuid, uuid), private.purge_item(text, uuid, uuid) to service_role;

-- DELETE on the two tables a purge deletes from, and on nothing the cascade reaches: the cascade
-- runs as the table owner. service_role still holds no DELETE on revisions, revision_refs, drafts,
-- publish_requests, site_entry_checks, audit_log or purged_items (§4.5).
grant delete on cms.entries, cms.assets to service_role;

-- ---------------------------------------------------------------------------
-- 7. Audit (§4.7): into the trash and out of it. Each function is as in its newest definition
-- (20261112230000_manual_order.sql, 20261112200000_media_library.sql) otherwise; the triggers are
-- replaced in place, which touches no row.
create or replace function private.audit_entries()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, null, 'entry.created', 'entry', new.id,
            pg_catalog.jsonb_build_object('type', new.type, 'slug', new.slug));
    return null;
  end if;
  if new.slug is distinct from old.slug then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, null, 'entry.slug_changed', 'entry', new.id,
            pg_catalog.jsonb_build_object('from', old.slug, 'to', new.slug));
  end if;
  if old.archived_at is null and new.archived_at is not null then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, null, 'entry.trashed', 'entry', new.id, null);
  end if;
  if old.archived_at is not null and new.archived_at is null then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, null, 'entry.restored', 'entry', new.id, null);
  end if;
  if new.order_key is distinct from old.order_key then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, null, 'entry.moved', 'entry', new.id,
            pg_catalog.jsonb_build_object('from', old.order_key, 'to', new.order_key));
  end if;
  return null;
end;
$$;

-- Keep this WHEN clause identical to the function's IF conditions above.
create or replace trigger entries_audit_update
  after update on cms.entries
  for each row
  when (old.slug is distinct from new.slug or (old.archived_at is null and new.archived_at is not null)
        or (old.archived_at is not null and new.archived_at is null)
        or old.order_key is distinct from new.order_key)
  execute function private.audit_entries();

create or replace function private.audit_assets()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, null, 'asset.registered', 'asset', new.id,
            pg_catalog.jsonb_build_object('filename', new.filename, 'mime', new.mime, 'bytes', new.bytes));
    return null;
  end if;
  if (new.focal_x, new.focal_y, new.default_alt, new.caption, new.credit)
     is distinct from (old.focal_x, old.focal_y, old.default_alt, old.caption, old.credit) then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, null, 'asset.updated', 'asset', new.id,
            pg_catalog.jsonb_build_object('focal_x', new.focal_x, 'focal_y', new.focal_y,
                                          'default_alt', new.default_alt, 'caption', new.caption,
                                          'credit', new.credit));
  end if;
  if old.archived_at is null and new.archived_at is not null then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, null, 'asset.trashed', 'asset', new.id, null);
  end if;
  if old.archived_at is not null and new.archived_at is null then
    insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, null, 'asset.restored', 'asset', new.id, null);
  end if;
  return null;
end;
$$;

-- Keep this WHEN clause identical to the function's IF conditions above.
create or replace trigger assets_audit_update
  after update on cms.assets
  for each row
  when ((old.focal_x, old.focal_y, old.default_alt, old.caption, old.credit)
          is distinct from (new.focal_x, new.focal_y, new.default_alt, new.caption, new.credit)
        or (old.archived_at is null and new.archived_at is not null)
        or (old.archived_at is not null and new.archived_at is null))
  execute function private.audit_assets();

-- ---------------------------------------------------------------------------
-- 8. The archive retires: its functions stay, and no editor can call them.
revoke execute on function api.archive_entry(uuid), api.archive_asset(uuid) from authenticated;
