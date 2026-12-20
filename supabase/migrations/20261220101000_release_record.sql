-- What a release read and what it changed (decision 107, points 3 to 5;
-- docs/plans/publishing-architecture.md, sections 2, 3.2, 3.3 and 3.9, stage 1; spec §4.3, §4.5,
-- §7.1). Generic, every tenant.
--
-- Shared state that reaches a site without a publish carries a version, and a release records the
-- versions it read, so "is this change delivered?" is answered from what is known and never from a
-- clock. Nothing reads the new records yet: this stage only writes them.
--
--   1. cms.assets gains details_version, details_changed_at and details_pending_since. A BEFORE
--      UPDATE trigger owns all three: a change to focal_x, focal_y, default_alt, caption or credit
--      raises the version by one; nothing else does, and no caller can set any of them. The worker
--      may clear details_pending_since, and nothing more.
--   2. cms.type_orders (new tenant table): a version per tenant and type, raised by a trigger on
--      cms.entries whenever a published entry outside the trash is moved, in the move's own
--      transaction. api.move_entry is untouched.
--   3. cms.releases gains inputs: { "assets": { "<asset id>": <details_version> },
--      "order": { "<type>": <version> } }, null for every release built before this.
--   4. api.worker_release_snapshot_v2(p_release_id): what api.worker_release_snapshot returns, plus
--      details_version on each asset and a top-level order_versions, all read by the one statement;
--      while the release is building it stores inputs from that statement's result.
--   5. cms.release_changes (new tenant table) and api.worker_record_release_changes: per release,
--      the entries whose delivered record was added, changed or removed, with the new content hash.
--   6. api.worker_settle_release_inputs(p_release_id): for a delivered release, clears the pending
--      marks of the state it recorded, at or below the version it recorded.
--
-- **Why the versions are exact.** The snapshot is one statement, so it sees one committed state: a
-- write is in it with its version, or it is not and its version is above what the release records.
-- The asset trigger raises the version in the row the write itself changes. A move writes the
-- entry's order_key and the type's version in one transaction, and the upsert's row lock makes the
-- moves of one type commit their versions in order. So for every asset and type, "the saved
-- version is at or below what a delivered release recorded" means exactly "that release read it".
--
-- **The pending marks** (details_pending_since, pending_since) are for batching only: when the
-- first change not yet settled was made. They are set with the version and cleared by step 6.
-- Whether a change is delivered is decided by the versions, never by these.
--
-- **Deploy order and compatibility.** This migration first, then the code. The code deployed when
-- it lands keeps calling api.worker_release_snapshot and api.move_entry, which are unchanged; its
-- writes fire the new triggers, which run as the writer:
--   - an editor's save of a file's details, trash or restore of a file, and the worker's writes of
--     public_path fire the assets trigger, which reads and writes nothing but the row itself;
--   - an editor's move of a published entry fires the type_orders upsert, for which authenticated
--     has SELECT, INSERT and UPDATE under the membership policies below. service_role has no route
--     to order_key (118_manual_order), so it never fires it, and gets no write beyond step 6's.
-- A release built by the old code records no inputs and no changes: both read as unknown.
--
-- Additive and forward-only: new columns (one with a constant default, so no row is rewritten), two
-- new tables, new functions and triggers. Nothing is dropped, no existing function or trigger is
-- replaced, no signature changes. Every function is SECURITY INVOKER with search_path = '' and
-- schema-qualified names; the worker's functions are for service_role only (PUBLIC has no EXECUTE
-- through the global default privileges; anon and authenticated are revoked explicitly). Errors
-- follow decision 3: P0001 with not_found or forbidden; 22023 for a bad argument.

-- Every lock below is held to the end of this migration's transaction, and while one waits, every
-- new request on that table queues behind it. So no wait may be long: past 5 s the migration
-- fails, whole, having changed nothing, and is simply run again (docs/operations.md, section 8).
-- The ALTERs are metadata changes; creating a trigger takes a lock that lets reads through.
set local lock_timeout = '5s';

-- The releases' new column first (section 3): a build's snapshot takes releases before assets, so
-- this migration does too, and the two can wait for each other only one way.
alter table cms.releases add column inputs jsonb;

-- ---------------------------------------------------------------------------
-- 1. A file's details version.

alter table cms.assets
  add column details_version int not null default 1,
  add column details_changed_at timestamptz,
  add column details_pending_since timestamptz;

-- The trigger decides the three columns on every update, whatever the statement named:
--   - a change to one of the five fields the build reads: the version rises by one, the change is
--     timed by the clock (not the transaction's start: batching counts from when it was made), and
--     the pending mark is kept if one is set;
--   - anything else: the version and its time keep their values, and the pending mark can only be
--     cleared (the worker's step 6), never set or moved.
-- authenticated's UPDATE is per column and names none of the three; service_role is granted
-- details_pending_since alone. The owner is held to the same rule.
create function private.assets_details_version()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz;
begin
  if (new.focal_x, new.focal_y, new.default_alt, new.caption, new.credit)
     is distinct from (old.focal_x, old.focal_y, old.default_alt, old.caption, old.credit) then
    v_now := pg_catalog.clock_timestamp();
    new.details_version := old.details_version + 1;
    new.details_changed_at := v_now;
    new.details_pending_since := coalesce(old.details_pending_since, v_now);
  else
    new.details_version := old.details_version;
    new.details_changed_at := old.details_changed_at;
    if new.details_pending_since is not null then
      new.details_pending_since := old.details_pending_since;
    end if;
  end if;
  return new;
end;
$$;

-- BEFORE triggers fire in name order, and this one must see the five fields as they will be
-- stored. `zz` puts it after every other BEFORE UPDATE trigger on the table (today
-- assets_set_trashed_by, which changes none of the five); a later one that changes a detail must
-- sort before it. The test 128_release_record holds the table to that.
create trigger assets_zz_details_version
  before update on cms.assets
  for each row
  execute function private.assets_details_version();

grant update (details_pending_since) on cms.assets to service_role;

-- ---------------------------------------------------------------------------
-- 2. A type's order version.

create table cms.type_orders (
  tenant_id uuid not null references cms.tenants (id),
  type text not null constraint type_orders_type_length check (pg_catalog.char_length(type) <= 100),
  version int not null default 0 constraint type_orders_version_range check (version >= 0),
  changed_at timestamptz,
  pending_since timestamptz,
  primary key (tenant_id, type)
);

-- RLS (§4.5): the membership policy of the other tenant tables, verbatim (20261102000300_content.sql),
-- for each command authenticated is granted. Keep every predicate identical to theirs. No console
-- policy.
alter table cms.type_orders enable row level security;

create policy type_orders_select_member on cms.type_orders
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = type_orders.tenant_id and m.user_id = (select auth.uid())
  ));

create policy type_orders_insert_member on cms.type_orders
  for insert to authenticated
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = type_orders.tenant_id and m.user_id = (select auth.uid())
  ));

create policy type_orders_update_member on cms.type_orders
  for update to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = type_orders.tenant_id and m.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = type_orders.tenant_id and m.user_id = (select auth.uid())
  ));

-- authenticated: what the trigger below writes as the moving editor (cms is not exposed, so the
-- only route is api.move_entry's update of order_key). service_role: reads the versions for the
-- snapshot, and clears pending_since (step 6). No DELETE or TRUNCATE for anyone; the key columns
-- are updatable by nobody.
revoke all on cms.type_orders from public, anon, authenticated, service_role;
grant select, insert on cms.type_orders to authenticated;
grant update (version, changed_at, pending_since) on cms.type_orders to authenticated;
grant select on cms.type_orders to service_role;
grant update (pending_since) on cms.type_orders to service_role;

-- A move of an entry the release carries: published and not in the trash (the release lists
-- published entries only; a move of any other changes nothing on a site, and the publish that
-- later brings the entry in is a release of its own). The first move of a type inserts its row at
-- version 1; each later one raises it under the row's lock, which a concurrent move of the type
-- waits for, so versions are committed in the order they were given.
create function private.entries_bump_type_order()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz;
begin
  if new.order_key is distinct from old.order_key and new.published_rev_id is not null and new.archived_at is null then
    v_now := pg_catalog.clock_timestamp();
    insert into cms.type_orders as o (tenant_id, type, version, changed_at, pending_since)
    values (new.tenant_id, new.type, 1, v_now, v_now)
    on conflict (tenant_id, type) do update
      set version = o.version + 1,
          changed_at = excluded.changed_at,
          pending_since = coalesce(o.pending_since, excluded.pending_since);
  end if;
  return null;
end;
$$;

-- On every UPDATE, not `UPDATE OF order_key` (which looks only at the SET list), as
-- tenants_lock_slug is. Keep this WHEN clause identical to the function's IF condition above.
create trigger entries_bump_type_order
  after update on cms.entries
  for each row
  when (old.order_key is distinct from new.order_key and new.published_rev_id is not null and new.archived_at is null)
  execute function private.entries_bump_type_order();

-- ---------------------------------------------------------------------------
-- 3. What a release read: cms.releases.inputs, added at the top.

grant update (inputs) on cms.releases to service_role;

-- ---------------------------------------------------------------------------
-- 4. The snapshot, with versions. The statement is api.worker_release_snapshot's
-- (20261112230000_manual_order.sql) with two additions and nothing else changed: details_version
-- on each asset, and order_versions, the version of every type of the tenant that has one. Keep the
-- two functions' statements identical otherwise; the test 128_release_record compares their results.
--
-- Then, in a second statement and only while the release is building, the versions are stored on
-- the release, taken from the first statement's result and never read again: what is stored is
-- what the bundle is built from. A release that is not building is returned and left as it is.
create function api.worker_release_snapshot_v2(p_release_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  with rel as (
    select r.id, r.tenant_id, r.number, r.status from cms.releases r where r.id = p_release_id
  ),
  live as (
    select e.id as entry_id, e.tenant_id, e.type, e.slug, e.first_published_at, e.last_published_at,
           v.id as revision_id, v.schema_version, v.data, v.title, v.sort_at,
           coalesce(e.order_key, - extract(epoch from e.created_at)
                                 + ('x' || pg_catalog.right(e.id::text, 12))::bit(48)::bigint * 1e-22) as order_position
    from rel
    join cms.entries e on e.tenant_id = rel.tenant_id
    join cms.revisions v on v.tenant_id = e.tenant_id and v.entry_id = e.id and v.id = e.published_rev_id
    where e.published_rev_id is not null and e.archived_at is null
  ),
  published as (
    select l.*, pg_catalog.row_number() over (partition by l.type order by l.order_position, l.entry_id) as order_rank
    from live l
  ),
  refs as (
    select rr.revision_id, rr.path, rr.target_entry_id, rr.target_asset_id
    from published p
    join cms.revision_refs rr on rr.tenant_id = p.tenant_id and rr.revision_id = p.revision_id
  )
  select pg_catalog.jsonb_build_object(
           'release', pg_catalog.jsonb_build_object('id', rel.id, 'tenant_id', rel.tenant_id, 'number', rel.number,
                                                    'status', rel.status),
           'tenant', (select pg_catalog.jsonb_build_object('id', t.id, 'slug', t.slug)
                      from cms.tenants t where t.id = rel.tenant_id),
           'entries', coalesce((
             select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                      'entry_id', p.entry_id, 'type', p.type, 'slug', p.slug, 'revision_id', p.revision_id,
                      'schema_version', p.schema_version, 'data', p.data, 'title', p.title, 'sort_at', p.sort_at,
                      'first_published_at', p.first_published_at, 'last_published_at', p.last_published_at,
                      'order_rank', p.order_rank,
                      'refs', coalesce((
                        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                 'path', x.path,
                                 'kind', case when x.target_entry_id is not null then 'entry' else 'asset' end,
                                 'id', coalesce(x.target_entry_id, x.target_asset_id))
                               order by x.path)
                        from refs x where x.revision_id = p.revision_id), '[]'::jsonb))
                    order by p.type, p.entry_id)
             from published p), '[]'::jsonb),
           'assets', coalesce((
             select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                      'id', a.id, 'original_path', a.original_path, 'filename', a.filename, 'mime', a.mime,
                      'width', a.width, 'height', a.height, 'focal_x', a.focal_x, 'focal_y', a.focal_y,
                      'default_alt', a.default_alt, 'public_path', a.public_path,
                      'archived', a.archived_at is not null,
                      'caption', a.caption, 'credit', a.credit,
                      'details_version', a.details_version)
                    order by a.id)
             from cms.assets a
             where a.tenant_id = rel.tenant_id
               and a.id in (select x.target_asset_id from refs x where x.target_asset_id is not null)), '[]'::jsonb),
           'requests', coalesce((
             select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                      'id', pr.id, 'entry_id', pr.entry_id, 'action', pr.action, 'revision_id', pr.revision_id,
                      'was_delivered', api.worker_entry_was_delivered(rel.id, pr.entry_id))
                    order by pr.requested_at, pr.id)
             from cms.publish_requests pr
             where pr.tenant_id = rel.tenant_id and pr.status = 'committed' and pr.release_id is null), '[]'::jsonb),
           'order_versions', coalesce((
             select pg_catalog.jsonb_object_agg(o.type, o.version)
             from cms.type_orders o
             where o.tenant_id = rel.tenant_id), '{}'::jsonb))
    into v_result
  from rel;
  if v_result is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  update cms.releases r
  set inputs = pg_catalog.jsonb_build_object(
        'assets', coalesce((select pg_catalog.jsonb_object_agg(a ->> 'id', a -> 'details_version')
                            from pg_catalog.jsonb_array_elements(v_result -> 'assets') as a), '{}'::jsonb),
        'order', v_result -> 'order_versions')
  where r.id = p_release_id and r.status = 'building';

  return v_result;
end;
$$;

revoke all on function api.worker_release_snapshot_v2(uuid) from public, anon, authenticated;
grant execute on function api.worker_release_snapshot_v2(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 5. What a release changed.

create table cms.release_changes (
  tenant_id uuid not null,
  release_id uuid not null,
  entry_id uuid not null,
  change text not null constraint release_changes_change_known check (change in ('added', 'changed', 'removed')),
  -- The entry's content hash in this release's bundle; none for an entry the release removed.
  content_hash text,
  primary key (release_id, entry_id),
  -- A release's change rows are its own and go with it; an entry's go with its permanent deletion
  -- (§4.3 "The trash"). Both cascades run as the table's owner: no role is granted DELETE.
  foreign key (tenant_id, release_id) references cms.releases (tenant_id, id) on delete cascade,
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id) on delete cascade,
  constraint release_changes_hash check (
    (change = 'removed') = (content_hash is null) and pg_catalog.char_length(content_hash) <= 200
  )
);

-- An entry's changes, newest release first is by joining releases; this serves that lookup and the
-- cascade of an entry's deletion.
create index release_changes_entry_idx on cms.release_changes (tenant_id, entry_id);

-- RLS (§4.5): the membership policy of the other tenant tables, verbatim. No console policy.
alter table cms.release_changes enable row level security;

create policy release_changes_select_member on cms.release_changes
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = release_changes.tenant_id and m.user_id = (select auth.uid())
  ));

-- authenticated: SELECT only. service_role: what the function below writes. No UPDATE, DELETE or
-- TRUNCATE for anyone: a release's record is written once.
revoke all on cms.release_changes from public, anon, authenticated, service_role;
grant select on cms.release_changes to authenticated;
grant select, insert on cms.release_changes to service_role;

-- Records what a building release changed: p_changes is
-- [{ "entry_id": "<uuid>", "change": "added" | "changed" | "removed", "content_hash": "<text>" | null }],
-- one element per entry whose record differs from the previous delivered release's. The tenant is
-- the release's own, never a parameter. Returns how many of the elements the release now records.
--   22023      a null argument; p_changes not an array; an element that is not an object, whose
--              entry_id is not a canonical lowercase uuid, whose change is not one of the three,
--              whose content_hash is missing or over 200 characters for added or changed, or set
--              for removed; an entry named twice
--   not_found  no such release
--   forbidden  the release is not building, or an added or changed entry is another tenant's
-- An entry that no longer exists is skipped: it was deleted for good, before or during this build,
-- its rows went with it (the cascade above), and refusing would fail a build that can be delivered.
--
-- p_left_out names the files whose saved details this release did not carry for every entry that
-- uses them: the files of an entry served from the previous release's projection, which keeps the
-- details that projection held, or left out altogether (§7.1). Their versions move from the
-- release's inputs.assets to inputs.left_out, in this same transaction. inputs.assets then holds
-- only what the release delivered, so such a change stays pending, which is what is known of it;
-- left_out says that a release has tried that version. A file the snapshot did not record is
-- ignored. The order needs none of this: an order is of the entries a release does hold.
-- A call repeated with the same elements records nothing twice (the worker's retry of a call
-- whose answer was lost).
create function api.worker_record_release_changes(p_release_id uuid, p_changes jsonb, p_left_out uuid[] default '{}')
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_status text;
  v_count int;
begin
  if p_release_id is null or p_changes is null or pg_catalog.jsonb_typeof(p_changes) <> 'array' or p_left_out is null then
    raise exception 'p_release_id, p_changes (an array) and p_left_out are required' using errcode = '22023';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_changes) as e
    where pg_catalog.jsonb_typeof(e) is distinct from 'object'
       or pg_catalog.jsonb_typeof(e -> 'entry_id') is distinct from 'string'
       or (e ->> 'entry_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or pg_catalog.jsonb_typeof(e -> 'change') is distinct from 'string'
       or (e ->> 'change') not in ('added', 'changed', 'removed')
       or case
            when (e ->> 'change') = 'removed'
              then coalesce(pg_catalog.jsonb_typeof(e -> 'content_hash'), 'null') <> 'null'
            else pg_catalog.jsonb_typeof(e -> 'content_hash') is distinct from 'string'
                 or pg_catalog.char_length(e ->> 'content_hash') not between 1 and 200
          end
  ) then
    raise exception 'p_changes holds a malformed element' using errcode = '22023';
  end if;
  if (select pg_catalog.count(*) <> pg_catalog.count(distinct e ->> 'entry_id')
      from pg_catalog.jsonb_array_elements(p_changes) as e) then
    raise exception 'p_changes names an entry twice' using errcode = '22023';
  end if;

  -- Locked: the sweep's failing of a stale release waits for this record, or is seen by it.
  select r.tenant_id, r.status into v_tenant_id, v_status from cms.releases r where r.id = p_release_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_status <> 'building' then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_changes) as e
    join cms.entries x on x.id = (e ->> 'entry_id')::uuid
    where (e ->> 'change') <> 'removed' and x.tenant_id <> v_tenant_id
  ) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  -- Key-locked as the foreign key would: an entry being deleted for good at this moment is waited
  -- for, and then gone, so it is skipped instead of failing the insert.
  insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash)
  select v_tenant_id, p_release_id, x.id, e ->> 'change', e ->> 'content_hash'
  from pg_catalog.jsonb_array_elements(p_changes) as e
  join cms.entries x on x.tenant_id = v_tenant_id and x.id = (e ->> 'entry_id')::uuid
  order by x.id
  for key share of x
  on conflict (release_id, entry_id) do nothing;

  -- A repeated call finds the versions already moved and changes nothing.
  update cms.releases r
  set inputs = pg_catalog.jsonb_set(r.inputs, '{assets}', (r.inputs -> 'assets') - p_left_out::text[])
               || pg_catalog.jsonb_build_object('left_out', coalesce(r.inputs -> 'left_out', '{}'::jsonb) || m.moved)
  from (select pg_catalog.jsonb_object_agg(i.key, i.value) as moved
        from cms.releases s
        cross join lateral pg_catalog.jsonb_each(s.inputs -> 'assets') as i
        where s.id = p_release_id and pg_catalog.jsonb_typeof(s.inputs -> 'assets') = 'object'
          and i.key = any (p_left_out::text[])) as m
  where r.id = p_release_id and m.moved is not null;

  select pg_catalog.count(*)::int into v_count
  from cms.release_changes c
  where c.release_id = p_release_id
    and c.entry_id in (select (e ->> 'entry_id')::uuid from pg_catalog.jsonb_array_elements(p_changes) as e);
  return v_count;
end;
$$;

revoke all on function api.worker_record_release_changes(uuid, jsonb, uuid[]) from public, anon, authenticated;
grant execute on function api.worker_record_release_changes(uuid, jsonb, uuid[]) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Settling: a delivered release's inputs are on the site's pointer, so state at or below the
-- versions it recorded is no longer waiting. Clears details_pending_since on the tenant's files and
-- pending_since on its types' orders, each only where the saved version is at most the recorded
-- one. A version above it was saved after the snapshot: it stays pending, with the time of its
-- first unsettled change. A write racing this one is safe either way: each row is re-read under
-- its lock, so a version raised just before is seen and left alone, and one raised just after
-- finds no mark and sets its own.
-- The rows are locked in id order (and type order) before any is written, as
-- worker_commit_publish, trash_assets, restore_assets and purge_assets lock a tenant's files: one
-- unordered UPDATE deadlocked with a commit that used the same files (the security review of #241).
--   22023      a null argument
--   not_found  no such release
--   forbidden  the release is not delivered (only a delivered release's record counts)
-- A release with no inputs (built before this migration, or by the previous worker) settles
-- nothing.
create function api.worker_settle_release_inputs(p_release_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_status text;
  v_inputs jsonb;
begin
  if p_release_id is null then
    raise exception 'p_release_id is required' using errcode = '22023';
  end if;
  select r.tenant_id, r.status, r.inputs into v_tenant_id, v_status, v_inputs
  from cms.releases r where r.id = p_release_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_status <> 'delivered' then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  if pg_catalog.jsonb_typeof(v_inputs -> 'assets') = 'object' then
    perform 1 from cms.assets a
    where a.tenant_id = v_tenant_id and a.details_pending_since is not null
      and a.id in (select k.key::uuid from pg_catalog.jsonb_object_keys(v_inputs -> 'assets') as k (key))
    order by a.id
    for no key update;
    update cms.assets a
    set details_pending_since = null
    from pg_catalog.jsonb_each(v_inputs -> 'assets') as i
    where a.tenant_id = v_tenant_id and a.id = (i.key)::uuid
      and a.details_pending_since is not null
      and a.details_version <= (i.value)::int;
  end if;
  if pg_catalog.jsonb_typeof(v_inputs -> 'order') = 'object' then
    perform 1 from cms.type_orders o
    where o.tenant_id = v_tenant_id and o.pending_since is not null and v_inputs -> 'order' ? o.type
    order by o.type
    for no key update;
    update cms.type_orders o
    set pending_since = null
    from pg_catalog.jsonb_each(v_inputs -> 'order') as i
    where o.tenant_id = v_tenant_id and o.type = i.key
      and o.pending_since is not null
      and o.version <= (i.value)::int;
  end if;
end;
$$;

revoke all on function api.worker_settle_release_inputs(uuid) from public, anon, authenticated;
grant execute on function api.worker_settle_release_inputs(uuid) to service_role;
