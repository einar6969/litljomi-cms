-- One lock order for the writers of an entry (decision 107's hardening; spec §4.3 "The trash", §6.2
-- "How it locks"). Generic, every tenant. Six functions and the purge's two callers are replaced in
-- place; what each answers is unchanged.
--
--   1. api.restore_entry takes its locks in api.move_entry's order: it reads the entry's tenant and
--      type without a lock, locks the tenant row FOR SHARE, takes the (tenant, type) advisory lock, and
--      only then locks the entry and reads its state again. Every function that takes the type's lock
--      (move, restore, and the creation of an entry through private.entries_check_singleton) now takes
--      it before the entry's row, never after.
--   2. api.move_entry, api.restore_entry, api.trash_entry, api.set_slug and api.archive_entry lock the
--      entry FOR NO KEY UPDATE, as the worker's commits have since 20261212090000_publish_entry_lock.sql
--      and api.request_redeliver does. It conflicts with every other writer of the row exactly as FOR
--      UPDATE did (FOR NO KEY UPDATE, FOR UPDATE, FOR SHARE, an UPDATE or a DELETE), and not with the
--      FOR KEY SHARE that a foreign key into the entry takes: a save's draft_refs, a request, a
--      revision. So a save, whose draft row is locked before its references' foreign keys are checked,
--      never queues on the entry behind one of these. None of their updates writes a key column (slug,
--      archived_at and order_key are in no full unique index), so the lock is never raised to FOR UPDATE
--      within the transaction. What they decide doesn't depend on holding such an insert back: trash
--      and restore read the entry's requests in a statement after the lock, and a request inserted
--      after that read is the same as one inserted after their commit, which is what FOR UPDATE gave.
--   3. private.purge_item, in this order:
--        a. one purge at a time in a tenant: a transaction-scoped advisory lock with two keys,
--           (hashtext('cms.purge_item'), hashtext(tenant id)). Two-key locks are a key space of their
--           own, apart from the one-key locks of a type's order and of the release cleanup. So two
--           purges of entries that refer to each other never each hold the other's referrer;
--        b. the entries that refer to the item, FOR SHARE in id order, as before, but never the item
--           itself, which (d) locks once;
--        c. the drafts of those entries that name the item, FOR SHARE in the same order. A save of one
--           of them holds its draft before its foreign key asks for the item, so the purge waits for
--           that save here, holding nothing the save needs, and the save's references are committed
--           before the purge deletes (and the cascade removes) them;
--        d. the item FOR UPDATE, then the tenant FOR SHARE, as before.
--      api.worker_purge_expired, which purges items of several tenants in one transaction, and
--      api.purge_assets, which may be given files of several, take every tenant's purge lock first,
--      in the order of the lock's key, before they purge anything. Two such batches then never wait
--      for each other's tenants in opposite orders. Their choice, their order of work and their
--      answers are as before.
--
-- service_role gets nothing new: it already locks entries and drafts (UPDATE on some of their columns),
-- and never cms.draft_refs, which is why (c) locks the drafts.
--
-- Deploy order and compatibility. This migration first; no code changes with it. Deployed code calls
-- these functions with the same arguments and reads the same answers, and nothing deployed takes the
-- purge lock's key.
--
-- Additive and forward-only: CREATE OR REPLACE with the same signatures, results, defaults and
-- security, so every grant stays. Every function is SECURITY INVOKER with search_path = '' and
-- schema-qualified names, as before.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 2. api.move_entry, as in 20261112230000_manual_order.sql but for the entry's lock mode.
create or replace function api.move_entry(p_entry_id uuid, p_target_id uuid, p_place text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_type text;
  v_status text;
  v_archived_at timestamptz;
  v_position numeric;
  v_target_tenant_id uuid;
  v_target_type text;
  v_target_archived_at timestamptz;
  v_target_position numeric;
  v_lo numeric;
  v_hi numeric;
  v_mid numeric;
  v_quarter numeric;
  v_key numeric;
begin
  if p_place is null or p_place not in ('before', 'after') then
    raise exception 'p_place must be before or after' using errcode = '22023';
  end if;
  select e.tenant_id, e.type into v_tenant_id, v_type
  from cms.entries e
  where e.id = p_entry_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_tenant_id::text || '/' || v_type, 0));

  select e.archived_at,
         coalesce(e.order_key, - extract(epoch from e.created_at)
                               + ('x' || pg_catalog.right(e.id::text, 12))::bit(48)::bigint * 1e-22)
    into v_archived_at, v_position
  from cms.entries e
  where e.id = p_entry_id
  for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select e.tenant_id, e.type, e.archived_at,
         coalesce(e.order_key, - extract(epoch from e.created_at)
                               + ('x' || pg_catalog.right(e.id::text, 12))::bit(48)::bigint * 1e-22)
    into v_target_tenant_id, v_target_type, v_target_archived_at, v_target_position
  from cms.entries e
  where e.id = p_target_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_target_tenant_id <> v_tenant_id or v_target_type <> v_type or p_target_id = p_entry_id
     or v_archived_at is not null or v_target_archived_at is not null then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  -- The target's neighbour on the side the entry goes to, among the type's live entries other than
  -- the moved one, in list order (position, then id).
  if p_place = 'before' then
    v_hi := v_target_position;
    select n.pos into v_lo
    from (
      select e.id,
             coalesce(e.order_key, - extract(epoch from e.created_at)
                                   + ('x' || pg_catalog.right(e.id::text, 12))::bit(48)::bigint * 1e-22) as pos
      from cms.entries e
      where e.tenant_id = v_tenant_id and e.type = v_type and e.archived_at is null and e.id <> p_entry_id
    ) n
    where (n.pos, n.id) < (v_target_position, p_target_id)
    order by n.pos desc, n.id desc
    limit 1;
    if v_lo is null then
      v_lo := least(- extract(epoch from pg_catalog.clock_timestamp()), v_hi) - 1e-7;
    end if;
  else
    v_lo := v_target_position;
    select n.pos into v_hi
    from (
      select e.id,
             coalesce(e.order_key, - extract(epoch from e.created_at)
                                   + ('x' || pg_catalog.right(e.id::text, 12))::bit(48)::bigint * 1e-22) as pos
      from cms.entries e
      where e.tenant_id = v_tenant_id and e.type = v_type and e.archived_at is null and e.id <> p_entry_id
    ) n
    where (n.pos, n.id) > (v_target_position, p_target_id)
    order by n.pos, n.id
    limit 1;
    if v_hi is null then
      v_hi := v_lo + 1;
    end if;
  end if;

  -- Already there: strictly between the two neighbours.
  if v_position > v_lo and v_position < v_hi then
    return;
  end if;
  -- Two neighbours with the same position (see the header): no key fits between them.
  if not v_lo < v_hi then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  -- The shortest decimal in the middle half of the space between the two: short, so keys stay
  -- small, and in the middle half, so each move into the same space leaves at least a quarter of it
  -- on either side and a key needs about one more digit only every few moves there. The midpoint
  -- itself is exact (multiplying a numeric is) and is reached at its own scale, so the loop always
  -- ends with a key.
  v_mid := (v_lo + v_hi) * 0.5;
  v_quarter := (v_hi - v_lo) * 0.25;
  for v_scale in 0 .. pg_catalog.scale(v_mid) loop
    v_key := pg_catalog.round(v_mid, v_scale);
    exit when v_key > v_lo + v_quarter and v_key < v_hi - v_quarter;
  end loop;
  update cms.entries e set order_key = v_key where e.id = p_entry_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1 and 2. api.restore_entry, as in 20261203100000_trash.sql but for the order of its locks and the
-- entry's lock mode. Takes an entry out of the trash. The entry's tenant and type are read first,
-- without a lock (not_found when the caller cannot see it; no API role may change either), then the tenant row
-- is locked FOR SHARE (tenant_inactive), then the (tenant, type) advisory lock that
-- private.entries_check_singleton and api.move_entry take is taken, so a creation or a move of the
-- type waits, and then the entry is locked and its state read (not_found if it was deleted for good
-- meanwhile). An entry that is not in the trash is left as it is. Then:
--   - singleton_taken when the type has a live entry that the restored one cannot live beside: a
--     singleton beside any other live entry of its type, or any entry beside a live singleton;
--   - its slug, if a live entry of its type now holds it: an entry never published gets slug null
--     (the next save derives one from the title); one published once (slug locked) is refused
--     with slug_taken.
-- If the entry is still withdrawable (an unpublish not committed yet, or a publish that slipped in
-- while it was trashed) and its newest request is not an unpublish in flight, an unpublish is
-- requested: a restored entry is never published by the restore.
create or replace function api.restore_entry(p_entry_id uuid)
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
  select e.tenant_id, e.type into v_tenant_id, v_type
  from cms.entries e
  where e.id = p_entry_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = v_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_tenant_id::text || '/' || v_type, 0));

  select e.slug, e.singleton, e.archived_at, e.first_published_at
    into v_slug, v_singleton, v_archived_at, v_first_published_at
  from cms.entries e
  where e.id = p_entry_id
  for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_archived_at is null then
    return;
  end if;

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

-- ---------------------------------------------------------------------------
-- 2. api.trash_entry, as in 20261203100000_trash.sql but for the entry's lock mode. Moves an entry
-- into the trash. The entry row is locked first, FOR NO KEY UPDATE as the worker's commits lock it,
-- then the tenant row FOR SHARE through the lock-only grant. A singleton is refused (forbidden): its
-- type's page would create a new one. If the entry is withdrawable (published, or a publish in flight:
-- api.request_unpublish's own test), the withdrawal is requested first, through api.request_unpublish,
-- unless the entry's newest request already is an unpublish in flight; trashing is never refused
-- because of references, as unpublishing never is. Returns { result: 'trashed' | 'already_trashed',
-- withdrawing }, where withdrawing is true when a withdrawal is under way after the call (requested now
-- or already in flight); always false for already_trashed, which changes nothing.
create or replace function api.trash_entry(p_entry_id uuid)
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
  for no key update;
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

-- ---------------------------------------------------------------------------
-- 2. api.set_slug, as in 20261102000800_api_editor.sql but for the entry's lock mode. Changes the slug
-- before first publish (§4.6). The entry row is locked and checked first, so a published entry gives
-- slug_locked even when the new slug is also taken; entries_lock_slug enforces the same rule for
-- every writer.
create or replace function api.set_slug(p_entry_id uuid, p_slug text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_first_published_at timestamptz;
  v_constraint text;
begin
  select e.first_published_at into v_first_published_at
  from cms.entries e
  where e.id = p_entry_id
  for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_first_published_at is not null then
    raise exception 'slug_locked' using errcode = 'P0001';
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
-- 2. api.archive_entry, as in 20261102000800_api_editor.sql but for the entry's lock mode (no role but
-- the owner may call it since 20261203100000_trash.sql). Archives an entry that is not published:
-- forbidden while it has a published revision. The row lock serialises this with the worker's commit.
-- Archiving an archived entry changes nothing.
create or replace function api.archive_entry(p_entry_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_published_rev_id uuid;
  v_archived_at timestamptz;
begin
  select e.published_rev_id, e.archived_at into v_published_rev_id, v_archived_at
  from cms.entries e
  where e.id = p_entry_id
  for no key update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_published_rev_id is not null then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  if v_archived_at is null then
    update cms.entries e set archived_at = pg_catalog.now() where e.id = p_entry_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. private.purge_item, as in 20261203100000_trash.sql but for its locks. Purges one item, as
-- { result, uses? }: 'deleted' or private.purge_refusal's answer. p_actor null is the sweep; otherwise
-- the editor the privileged code acts for, who must be a member of the item's tenant (not_found
-- otherwise, before anything is locked). Locks, in this order:
--   a. the tenant's purge lock (the header), so purges in a tenant run one at a time;
--   b. the entries other than the item that refer to it (their draft, or their current published
--      revision), FOR SHARE in id order, so a concurrent restore of one waits for the purge, and a
--      purge never deletes under an entry that has just come back;
--   c. the drafts of those entries that refer to it, FOR SHARE in the same order: a save of one holds
--      its draft before its foreign key asks for the item, so it finishes before the purge goes on,
--      or waits for the purge;
--   d. the item FOR UPDATE: the worker's commit locks its targets FOR SHARE after locking its own
--      entry, which (b) already holds, so the two wait for each other in one order; and a draft save
--      adding a reference takes FOR KEY SHARE on the item;
--   e. the tenant row FOR SHARE, so a suspension waits or is seen.
-- Then, in new statements, the refusal is checked; if none, the tombstone is written (its trigger
-- writes the audit event, reading the row) and the row deleted: everything it owns goes with it
-- through the cascades.
create or replace function private.purge_item(p_kind text, p_id uuid, p_actor uuid)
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

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('cms.purge_item'), pg_catalog.hashtext(v_tenant_id::text));
  if p_kind = 'entry' then
    perform 1 from cms.entries e
    where e.tenant_id = v_tenant_id and e.id <> p_id
      and (e.id in (select dr.entry_id from cms.draft_refs dr
                    where dr.target_entry_id = p_id and dr.tenant_id = v_tenant_id)
           or (e.id, e.published_rev_id) in (select r.entry_id, r.id
                                             from cms.revision_refs rr
                                             join cms.revisions r on r.tenant_id = rr.tenant_id and r.id = rr.revision_id
                                             where rr.target_entry_id = p_id and rr.tenant_id = v_tenant_id))
    order by e.id
    for share;
    perform 1 from cms.drafts d
    where d.tenant_id = v_tenant_id and d.entry_id <> p_id
      and d.entry_id in (select dr.entry_id from cms.draft_refs dr
                         where dr.target_entry_id = p_id and dr.tenant_id = v_tenant_id)
    order by d.entry_id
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
    perform 1 from cms.drafts d
    where d.tenant_id = v_tenant_id
      and d.entry_id in (select dr.entry_id from cms.draft_refs dr
                         where dr.target_asset_id = p_id and dr.tenant_id = v_tenant_id)
    order by d.entry_id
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

-- ---------------------------------------------------------------------------
-- 3. api.purge_assets, as in 20261203100000_trash.sql, but it first takes the purge lock of every
-- tenant among the files it may purge (those of the caller's tenants), in the order of the lock's
-- key. The editor's „Eyða endanlega" for files: at most 200 distinct ids (22023 for more, a null array
-- or a null id), one row per distinct id, in id order; uses is set for in_use only.
create or replace function api.purge_assets(p_asset_ids uuid[], p_actor uuid)
returns table (asset_id uuid, result text, uses jsonb)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id uuid;
  v_key int;
  v_outcome jsonb;
begin
  if p_asset_ids is null or exists (select 1 from pg_catalog.unnest(p_asset_ids) as u where u is null)
     or (select pg_catalog.count(distinct u) from pg_catalog.unnest(p_asset_ids) as u) > 200 then
    raise exception 'p_asset_ids must hold at most 200 distinct ids and no null' using errcode = '22023';
  end if;
  for v_key in
    select distinct pg_catalog.hashtext(a.tenant_id::text)
    from cms.assets a
    where a.id = any (p_asset_ids)
      and (p_actor is null or exists (select 1 from cms.memberships m where m.tenant_id = a.tenant_id and m.user_id = p_actor))
    order by 1
  loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('cms.purge_item'), v_key);
  end loop;
  for v_id in select distinct u from pg_catalog.unnest(p_asset_ids) as u order by u loop
    v_outcome := private.purge_item('asset', v_id, p_actor);
    asset_id := v_id;
    result := v_outcome ->> 'result';
    uses := v_outcome -> 'uses';
    return next;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. api.worker_purge_expired, as in 20261203100000_trash.sql, but it chooses its items first and takes
-- the purge lock of each of their tenants, in the order of the lock's key, before it purges any. The
-- sweep's step (design section 5): purges up to p_limit items whose purge_after is at or before p_now,
-- in active tenants, oldest first (then kind, id), choosing only items purge_refusal does not refuse,
-- so a blocked item never holds up the rest. Each goes through private.purge_item with a null actor,
-- which re-checks under its locks; a row per item chosen, with its result (deleted, or the refusal if
-- it changed between the choice and the lock). An item already gone is not chosen again. 22023 when
-- p_now is null or p_limit is not between 1 and 100.
create or replace function api.worker_purge_expired(p_now timestamptz, p_limit int default 50)
returns table (kind text, id uuid, tenant_id uuid, result text)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_kinds text[];
  v_ids uuid[];
  v_tenants uuid[];
  v_key int;
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'p_limit must be between 1 and 100' using errcode = '22023';
  end if;
  select pg_catalog.array_agg(x.kind order by x.n), pg_catalog.array_agg(x.id order by x.n),
         pg_catalog.array_agg(x.tenant_id order by x.n)
    into v_kinds, v_ids, v_tenants
  from (
    select c.kind, c.id, c.tenant_id, pg_catalog.row_number() over (order by c.archived_at, c.kind, c.id) as n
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
  ) x;
  if v_ids is null then
    return;
  end if;
  for v_key in select distinct pg_catalog.hashtext(u::text) from pg_catalog.unnest(v_tenants) as u order by 1 loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('cms.purge_item'), v_key);
  end loop;
  for i in 1 .. pg_catalog.array_length(v_ids, 1) loop
    kind := v_kinds[i];
    id := v_ids[i];
    tenant_id := v_tenants[i];
    result := private.purge_item(v_kinds[i], v_ids[i], null) ->> 'result';
    return next;
  end loop;
end;
$$;
