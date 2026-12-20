-- What each site was shown to hold (decision 107, point 5; docs/plans/publishing-architecture.md,
-- sections 2.4 (5), 3.1, 3.3 and 3.9, stage 2a; spec §4.3, §4.5, §4.6, §7.4). Generic, every tenant.
--
-- A delivery proves the entries somebody asked to publish. A release changes others too: every
-- entry that shows a file whose caption changed, or refers to an entry whose title did. These
-- records follow what a release changed (cms.release_changes), whoever or whatever caused it, and
-- say per active site whether the site was shown to hold it.
--
-- **In shadow.** Nothing reads these tables: no view, no status an editor sees, no alert, and
-- nothing that exists today writes them or waits for them. api.publication_status is untouched.
--
--   1. cms.site_entry_proofs (new tenant table), one row per site and entry: the content the last
--      release that changed the entry gave it (expect 'present' and its hash), or that the release
--      holds it no more ('absent', with the checks its pages must pass, stored because the bundle
--      they are computed from is deleted), and how far its proof has come.
--   2. cms.site_order_proofs (new tenant table), one row per site and manually ordered type: the
--      exact sequences of entries a module declares for its pages, and how far their proof has come.
--   3. api.worker_open_proofs(p_release_id, p_absent, p_orders): opens the rows of a delivered
--      release on every active site of its tenant, with those an earlier release should have opened
--      and did not, and marks the release (cms.releases.proofs_opened_at, new) once that is complete.
--      api.worker_releases_to_open(p_now, p_limit): the tenants whose latest release has no mark.
--   4. api.worker_claim_proofs(p_now, p_limit): the sweep's claim of the rows that are due.
--   5. api.worker_record_proof(...), api.worker_record_order_proof(...): one check's outcome, under
--      its claim. api.worker_record_second_look(...): the same for a second look.
--   6. api.worker_record_delivery_proofs(...): the outcomes a delivery's own live check already has.
--
-- **The status of a row.** pending (not proven yet: not checked, or missed with the next check
-- scheduled), confirmed (every check passed), nothing_checked (what there is to check passed, and no
-- page is checked for it: never a confirmation) or unconfirmed (the tenth miss, or one 24 hours after
-- the first, on M3-02's schedule, api.worker_next_attempt_at).
--
-- **The second look.** A proof the delivery itself recorded repeats the delivery's own page look, so
-- that the two agree says nothing of the proofs. So the sweep looks at such an entry once more, on its
-- own and at least five minutes later, and records what it saw beside the first (second_*), never in
-- status: whether an independent look says the same is the evidence an activation is asked for on.
--
-- **An opening that was lost heals.** A worker can be killed, or the call can fail, between a release's
-- finish and its opening. The release then has no mark, which reads as unknown, and the sweep opens it
-- (with its changes' newest state, so no row is left about content a later release replaced).
--
-- **An older proof never overwrites a newer one.** A row names the release it is about. Opening only
-- moves it forward, to a release with a higher number, and starts it over (status, attempts, claim).
-- Every result is recorded in one statement, and only while the row still names the release (and the
-- hash) that was checked. So a worker that is late, at opening or at recording, changes nothing.
--
-- **A tenant with no active site** gets no rows. No row proves nothing, and neither does a row of a
-- site that is no longer active: "every active site" is never satisfied by there being none.
--
-- **Locks** (the security review of #241: writing several rows in no order deadlocked with a commit).
-- Every function that writes more than one row locks them in key order before or as it writes:
--   - opening key-locks the entries in id order, as the foreign key would, and so waits for an entry
--     being deleted for good before it holds any proof row; then it writes the proofs by (site,
--     entry) and the orders by (site, type);
--   - a delivery's outcomes are one site's, locked by entry, and only the locked rows are written;
--   - a check's result is one row.
-- Two places can still meet another transaction in the other order. Either way PostgreSQL ends one of
-- the two, nothing is half written, and it is made good:
--   - the claim locks by what is due, with SKIP LOCKED. That passes over a held row, but can wait for
--     one that was just written and is being written again. The next sweep claims again;
--   - a permanent deletion of several entries locks them by how long they have been in the trash. An
--     entry it may delete left every public release long ago, so opening names one only for a site that
--     was switched off all that time. Opening is tried once more, and then by the sweep.
--
-- **Deploy order and compatibility.** This migration first, then the code. The code deployed when it
-- lands never touches these objects. New code on a database without them logs that and goes on.
--
-- Additive and forward-only: two new tables, their policies and grants,
-- seven new functions. Nothing existing is replaced or dropped. Every function is SECURITY INVOKER with search_path = ''
-- and schema-qualified names, for service_role only (PUBLIC has no EXECUTE through the global default
-- privileges; anon and authenticated are revoked explicitly). Errors follow decision 3: P0001 with
-- not_found or forbidden; 22023 for a bad argument.

-- A foreign key briefly locks the table it refers to against writes. The constraints below name
-- them in the order running code takes them (releases, entries, sites), and no wait may be long:
-- past 5 s the migration fails, whole, having changed nothing, and is simply run again. The mark on
-- cms.releases, proofs_opened_at, is 20261220105000_release_proofs_opened's.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The entries.

create table cms.site_entry_proofs (
  site_id uuid not null,
  entry_id uuid not null,
  tenant_id uuid not null,
  -- The release the row is about: the last one opened that changed the entry.
  release_id uuid not null,
  release_number int not null,
  expect text not null constraint site_entry_proofs_expect_known check (expect in ('present', 'absent')),
  -- The entry's content hash in that release; none for an entry it does not hold.
  content_hash text,
  -- For 'absent' only: { "checks": [{ "path", "expect" }], "ownPath": "<path>" | null, "unchecked"?: true }.
  absent_checks jsonb,
  status text not null default 'pending'
    constraint site_entry_proofs_status_known check (status in ('pending', 'confirmed', 'nothing_checked', 'unconfirmed')),
  attempts int not null default 0 constraint site_entry_proofs_attempts_range check (attempts >= 0),
  first_failed_at timestamptz,
  next_attempt_at timestamptz,
  claimed_at timestamptz,
  checked_at timestamptz,
  last_error jsonb,
  -- Whose look proved it: the delivery's own live check, or the sweep's.
  proven_by text constraint site_entry_proofs_proven_by_known check (proven_by in ('delivery', 'sweep')),
  -- The second look (above): when it is due (none: not called for, or done), what it saw and when, and
  -- the failures of its last miss, kept when the retry passes.
  second_due_at timestamptz,
  second_status text constraint site_entry_proofs_second_known check (second_status in ('confirmed', 'missed')),
  second_checked_at timestamptz,
  second_error jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (site_id, entry_id),
  foreign key (tenant_id, release_id) references cms.releases (tenant_id, id),
  -- An entry's proofs go with its permanent deletion (§4.3 "The trash"). The cascade runs as the
  -- table's owner: no role is granted DELETE.
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id) on delete cascade,
  foreign key (tenant_id, site_id) references cms.sites (tenant_id, id),
  constraint site_entry_proofs_expected check (
    case expect
      when 'present' then content_hash is not null and pg_catalog.char_length(content_hash) between 1 and 200
                          and absent_checks is null
      else content_hash is null and pg_catalog.jsonb_typeof(absent_checks) is not distinct from 'object'
    end
  ),
  constraint site_entry_proofs_proven check ((status in ('confirmed', 'nothing_checked')) = (proven_by is not null)),
  constraint site_entry_proofs_second check (
    (status = 'confirmed' and proven_by = 'delivery' and expect = 'present') or (second_due_at is null and second_status is null)
  )
);

-- An entry's proofs on every site, and the cascade of its deletion.
create index site_entry_proofs_entry_idx on cms.site_entry_proofs (tenant_id, entry_id);
-- The claim: few rows are pending at a time.
create index site_entry_proofs_pending_idx on cms.site_entry_proofs (site_id, next_attempt_at) where status = 'pending';
create index site_entry_proofs_second_idx on cms.site_entry_proofs (second_due_at) where second_due_at is not null;

-- ---------------------------------------------------------------------------
-- 2. The orders.

create table cms.site_order_proofs (
  site_id uuid not null,
  type text not null constraint site_order_proofs_type_length check (pg_catalog.char_length(type) <= 100),
  tenant_id uuid not null,
  release_id uuid not null,
  release_number int not null,
  -- The version of the type's order that release read (releases.inputs); none when it read none.
  order_version int,
  -- What the module declares for that release: [{ "path": "/…", "ids": ["<entry id>", …] }].
  pages jsonb not null constraint site_order_proofs_pages_array check (pg_catalog.jsonb_typeof(pages) = 'array'),
  status text not null default 'pending'
    constraint site_order_proofs_status_known check (status in ('pending', 'confirmed', 'nothing_checked', 'unconfirmed')),
  attempts int not null default 0 constraint site_order_proofs_attempts_range check (attempts >= 0),
  first_failed_at timestamptz,
  next_attempt_at timestamptz,
  claimed_at timestamptz,
  checked_at timestamptz,
  last_error jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (site_id, type),
  foreign key (tenant_id, release_id) references cms.releases (tenant_id, id),
  foreign key (tenant_id, site_id) references cms.sites (tenant_id, id)
);

-- RLS (§4.5): the membership policy of the other tenant tables, verbatim (20261102000300_content.sql).
-- Keep the predicates identical to theirs. No console policy: §4.5 names the six tables platform
-- admins read.
alter table cms.site_entry_proofs enable row level security;
alter table cms.site_order_proofs enable row level security;

create policy site_entry_proofs_select_member on cms.site_entry_proofs
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = site_entry_proofs.tenant_id and m.user_id = (select auth.uid())
  ));

create policy site_order_proofs_select_member on cms.site_order_proofs
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = site_order_proofs.tenant_id and m.user_id = (select auth.uid())
  ));

-- authenticated: SELECT only. service_role: what the functions below write; never the key or the
-- tenant of a row. No DELETE or TRUNCATE for anyone.
revoke all on cms.site_entry_proofs, cms.site_order_proofs from public, anon, authenticated, service_role;
grant select on cms.site_entry_proofs, cms.site_order_proofs to authenticated;
grant select, insert on cms.site_entry_proofs, cms.site_order_proofs to service_role;
grant update (release_id, release_number, expect, content_hash, absent_checks, status, attempts, first_failed_at,
              next_attempt_at, claimed_at, checked_at, last_error, proven_by, second_due_at, second_status,
              second_checked_at, second_error, updated_at)
  on cms.site_entry_proofs to service_role;
grant update (release_id, release_number, order_version, pages, status, attempts, first_failed_at,
              next_attempt_at, claimed_at, checked_at, last_error, updated_at)
  on cms.site_order_proofs to service_role;

-- ---------------------------------------------------------------------------
-- 3. Opening. What changed, and to which hash, is read from cms.release_changes, never taken from
-- the caller, and so are the tenant (the release's own) and the order's version (what the release
-- read). The caller, who has the bundles and the module, gives only what the database cannot know:
--   p_absent  [{ "entry_id": "<uuid>", "absent_checks": { "checks": [...], "ownPath": ... } }], the
--             checks of the entries the release removed. A removed entry the caller names no checks
--             for is opened as `unchecked`, which can never pass; an element for an entry the release
--             did not remove is ignored.
--   p_orders  [{ "type": "<name>", "pages": [{ "path", "ids" }] | null }], every type the module
--             declares ordered pages for, with the sequences it declares for this release. A row is
--             opened when there is none, or it holds other sequences. One that holds the same moves
--             forward to this release, so that an opening of a release in between, made late, finds a
--             newer row. It keeps what was shown of it only when every release in between reached the
--             site and was opened: one that was not may have shown another order meanwhile, and the row
--             then starts over. So does an unconfirmed one: the site rendered its pages again.
--             null: the module could not say.
-- Returns how many rows it opened. A call repeated, or made after a newer release opened a row,
-- leaves that row as it is.
--
-- **What earlier releases left unopened is opened too.** For every entry that the tenant's last hundred
-- releases changed, the newest change counts, and a site whose row is older than it, or missing, gets
-- it. So an opening that was lost, or made while the site was switched off, leaves no row behind about
-- content a later release replaced. Past a hundred releases it can: a site switched off for longer keeps
-- older rows, though the release is marked opened. A site has no part in the releases before its first delivery: an
-- entry from before it was connected is cms.site_entry_checks' (§7.4). An entry an earlier release
-- removed has no checks here any more, so it is opened as `unchecked`.
--
-- The release is marked opened unless a type's sequences were null: then the sweep opens it again.
--   22023      a null argument; not arrays; a malformed element; an entry or a type named twice
--   not_found  no such release
--   forbidden  the release is not delivered (only a delivered release's record counts)
create function api.worker_open_proofs(p_release_id uuid, p_absent jsonb, p_orders jsonb)
returns table (entries int, orders int)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_release cms.releases%rowtype;
  v_entries int;
  v_orders int;
begin
  if p_release_id is null or pg_catalog.jsonb_typeof(p_absent) is distinct from 'array'
     or pg_catalog.jsonb_typeof(p_orders) is distinct from 'array' then
    raise exception 'p_release_id, p_absent and p_orders (arrays) are required' using errcode = '22023';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_absent) as e
    where pg_catalog.jsonb_typeof(e) is distinct from 'object'
       or pg_catalog.jsonb_typeof(e -> 'entry_id') is distinct from 'string'
       or (e ->> 'entry_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or pg_catalog.jsonb_typeof(e -> 'absent_checks') is distinct from 'object'
       or pg_catalog.jsonb_typeof(e -> 'absent_checks' -> 'checks') is distinct from 'array'
  ) then
    raise exception 'p_absent holds a malformed element' using errcode = '22023';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_orders) as o
    where pg_catalog.jsonb_typeof(o) is distinct from 'object'
       or pg_catalog.jsonb_typeof(o -> 'type') is distinct from 'string'
       or pg_catalog.char_length(o ->> 'type') not between 1 and 100
       or coalesce(pg_catalog.jsonb_typeof(o -> 'pages'), '') not in ('array', 'null')
  ) then
    raise exception 'p_orders holds a malformed element' using errcode = '22023';
  end if;
  if (select pg_catalog.count(*) <> pg_catalog.count(distinct e ->> 'entry_id') from pg_catalog.jsonb_array_elements(p_absent) as e)
     or (select pg_catalog.count(*) <> pg_catalog.count(distinct o ->> 'type') from pg_catalog.jsonb_array_elements(p_orders) as o) then
    raise exception 'an entry or a type is named twice' using errcode = '22023';
  end if;

  select * into v_release from cms.releases r where r.id = p_release_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_release.status <> 'delivered' then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  -- The entries are key-locked in id order, before any proof row is: one being deleted for good at
  -- this moment is waited for, and then gone, so it is left out instead of failing the insert. A
  -- conflict is written in the same (site, entry) order the rows are inserted in.
  -- The hundred releases first, then each one's changes by its own key, in that order whatever the
  -- planner expects: with a tenant's rows newer than its statistics it read all of the tenant's
  -- releases again for every change. (A change row is of its release's tenant: the foreign key.)
  with recent as materialized (
    select r.id, r.number
    from cms.releases r
    where r.tenant_id = v_release.tenant_id and r.status = 'delivered'
      and r.number <= v_release.number and r.number > v_release.number - 100
  ), newest as (
    select distinct on (c.entry_id) c.entry_id, c.change, c.content_hash, r.id as release_id, r.number
    from recent r
    cross join lateral (
      select k.entry_id, k.change, k.content_hash from cms.release_changes k where k.release_id = r.id offset 0
    ) as c
    order by c.entry_id, r.number desc
  ), served as materialized (
    -- Once per site: worked out for each entry, it read the site's whole history every time.
    select s.id as site_id,
           (select pg_catalog.min(f.number) from cms.site_deliveries d
            join cms.releases f on f.tenant_id = d.tenant_id and f.id = d.release_id
            where d.tenant_id = s.tenant_id and d.site_id = s.id) as first_number
    from cms.sites s
    where s.tenant_id = v_release.tenant_id and s.active
  ), changed as materialized (
    select e.id as entry_id, v.site_id, n.change, n.content_hash, n.release_id, n.number
    from newest n
    join cms.entries e on e.tenant_id = v_release.tenant_id and e.id = n.entry_id
    join served v on n.release_id = v_release.id or n.number >= v.first_number
    where not exists (select 1 from cms.site_entry_proofs x
                      where x.site_id = v.site_id and x.entry_id = n.entry_id and x.release_number >= n.number)
    order by e.id, v.site_id
    for key share of e
  ), opened as (
    insert into cms.site_entry_proofs as x (site_id, entry_id, tenant_id, release_id, release_number, expect, content_hash, absent_checks)
    select c.site_id, c.entry_id, v_release.tenant_id, c.release_id, c.number,
           case when c.change = 'removed' then 'absent' else 'present' end,
           c.content_hash,
           case when c.change = 'removed'
                then coalesce(a.absent_checks, '{"checks": [], "ownPath": null, "unchecked": true}'::jsonb) end
    from changed c
    left join (select (e ->> 'entry_id')::uuid as entry_id, e -> 'absent_checks' as absent_checks
               from pg_catalog.jsonb_array_elements(p_absent) as e) as a
      on a.entry_id = c.entry_id and c.release_id = v_release.id
    order by c.site_id, c.entry_id
    on conflict (site_id, entry_id) do update
      set release_id = excluded.release_id, release_number = excluded.release_number, expect = excluded.expect,
          content_hash = excluded.content_hash, absent_checks = excluded.absent_checks, status = 'pending', attempts = 0,
          first_failed_at = null, next_attempt_at = null, claimed_at = null, checked_at = null, last_error = null,
          proven_by = null, second_due_at = null, second_status = null, second_checked_at = null, second_error = null,
          updated_at = pg_catalog.now()
      where x.release_number < excluded.release_number
    returning 1
  )
  select pg_catalog.count(*)::int into v_entries from opened;

  -- The rows there are, locked in (site, type) order, before the two writes below. (A row another
  -- opening inserts just after this is met by the insert, in the same order.)
  perform 1 from cms.site_order_proofs k
  where k.tenant_id = v_release.tenant_id and k.release_number < v_release.number
    and k.type in (select o ->> 'type' from pg_catalog.jsonb_array_elements(p_orders) as o)
    and exists (select 1 from cms.sites s where s.id = k.site_id and s.active)
  order by k.site_id, k.type
  for update;

  with same as materialized (
    select k.site_id, k.type,
           k.status <> 'unconfirmed'
             and not exists (select 1 from cms.releases b
                             where b.tenant_id = k.tenant_id and b.status = 'delivered'
                               and b.number > k.release_number and b.number < v_release.number
                               and (b.proofs_opened_at is null
                                    or not exists (select 1 from cms.site_deliveries d
                                                   where d.release_id = b.id and d.site_id = k.site_id))) as keeps
    from cms.site_order_proofs k
    join pg_catalog.jsonb_array_elements(p_orders) as o on o ->> 'type' = k.type and o -> 'pages' = k.pages
    join cms.sites s on s.id = k.site_id and s.active
    where k.tenant_id = v_release.tenant_id and k.release_number < v_release.number
  )
  update cms.site_order_proofs x
  set release_id = v_release.id, release_number = v_release.number,
      order_version = (v_release.inputs -> 'order' ->> x.type)::int,
      status = case when m.keeps then x.status else 'pending' end,
      attempts = case when m.keeps then x.attempts else 0 end,
      first_failed_at = case when m.keeps then x.first_failed_at end,
      next_attempt_at = case when m.keeps then x.next_attempt_at end,
      checked_at = case when m.keeps then x.checked_at end,
      last_error = case when m.keeps then x.last_error end,
      -- A check under way was of the older release: its result is refused, and the row is claimed again.
      claimed_at = null,
      updated_at = pg_catalog.now()
  from same m
  where x.site_id = m.site_id and x.type = m.type and x.release_number < v_release.number;

  with opened as (
    insert into cms.site_order_proofs as x (site_id, type, tenant_id, release_id, release_number, order_version, pages)
    select s.id, o ->> 'type', v_release.tenant_id, v_release.id, v_release.number,
           (v_release.inputs -> 'order' ->> (o ->> 'type'))::int, o -> 'pages'
    from pg_catalog.jsonb_array_elements(p_orders) as o
    cross join cms.sites s
    where s.tenant_id = v_release.tenant_id and s.active and pg_catalog.jsonb_typeof(o -> 'pages') = 'array'
      and not exists (select 1 from cms.site_order_proofs k
                      where k.site_id = s.id and k.type = o ->> 'type'
                        and (k.release_number >= v_release.number or k.pages = o -> 'pages'))
    order by s.id, o ->> 'type'
    on conflict (site_id, type) do update
      set release_id = excluded.release_id, release_number = excluded.release_number, order_version = excluded.order_version,
          pages = excluded.pages, status = 'pending', attempts = 0, first_failed_at = null, next_attempt_at = null,
          claimed_at = null, checked_at = null, last_error = null, updated_at = pg_catalog.now()
      where x.release_number < excluded.release_number and x.pages <> excluded.pages
    returning 1
  )
  select pg_catalog.count(*)::int into v_orders from opened;

  -- Last, so that the release's row is held for a moment only (the delivery writes to it meanwhile).
  if not exists (select 1 from pg_catalog.jsonb_array_elements(p_orders) as o where pg_catalog.jsonb_typeof(o -> 'pages') <> 'array') then
    update cms.releases r set proofs_opened_at = pg_catalog.now() where r.id = v_release.id and r.proofs_opened_at is null;
  end if;

  return query select v_entries, v_orders;
end;
$$;

-- The releases whose opening was lost or is not complete: the latest delivered release of each active
-- tenant with an active site, when it has no mark and its own worker's run is over (420 s, decision
-- 37.1). Newest first, so that one that keeps failing does not hold up the others. An older release
-- needs none: the latest one's opening covers it. Listed every minute for an hour after the release
-- was delivered, and from then on in the first five minutes of each hour: one that can't be opened
-- (a bundle that can't be read, a module that throws) is not read and logged every minute for ever.
create function api.worker_releases_to_open(p_now timestamptz, p_limit int default 5)
returns table (release_id uuid, tenant_slug text, release_number int, bundle_path text, previous_bundle_path text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 then
    raise exception 'p_limit must be at least 1' using errcode = '22023';
  end if;
  return query
  select l.id, t.slug, l.number, l.bundle_path,
         (select r.bundle_path from cms.releases r
          where r.tenant_id = t.id and r.status = 'delivered' and r.number < l.number order by r.number desc limit 1)
  from cms.tenants t
  cross join lateral (
    select r.id, r.number, r.bundle_path, r.delivered_at, r.proofs_opened_at from cms.releases r
    where r.tenant_id = t.id and r.status = 'delivered' order by r.number desc limit 1
  ) as l
  where t.status = 'active' and l.proofs_opened_at is null and l.bundle_path is not null
    and l.delivered_at <= p_now - interval '420 seconds'
    and (l.delivered_at > p_now - interval '1 hour' or extract(minute from p_now) < 5)
    and exists (select 1 from cms.sites s where s.tenant_id = t.id and s.active)
  order by l.delivered_at desc, l.id
  limit p_limit;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The claim: at most p_limit pending rows that are due: orders for up to half of it, then entries,
-- each site in turn, so that neither kind holds up the other and one release that changed many entries
-- of one site does not hold up another's. A row is claimed only on an active site of an active tenant
-- that accepted the tenant's latest delivered release (notify ok): that release is what the site
-- serves, and the caller checks against it (current_*).
--
-- An entry whose own request is in that latest release is left to the delivery for as long as the
-- delivery will still check it (its live check has not been recorded, or missed and is scheduled):
-- the delivery records the outcome here itself (section 6), so nothing is fetched twice. Once the
-- delivery is settled, has given up, or is superseded, a row still pending is claimed like any other.
--
-- FOR UPDATE SKIP LOCKED and the token claimed_at: two sweeps never claim one row. A claim older than
-- 420 s is stale (decision 37.1). kind is 'entry' (entry_id, expect, content_hash, absent_checks),
-- 'order' (type, order_version, pages) or 'second': a second look that is due, at an entry already
-- proven. Second looks take only what is left of p_limit, so they never hold up a pending proof.
create function api.worker_claim_proofs(p_now timestamptz, p_limit int default 10)
returns table (kind text, tenant_id uuid, tenant_slug text, site_id uuid, entry_id uuid, type text, release_id uuid,
               release_number int, expect text, content_hash text, absent_checks jsonb, order_version int, pages jsonb,
               attempts int, claimed_at timestamptz, current_release_id uuid, current_release_number int,
               bundle_path text, previous_bundle_path text)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- The claim token: unique per call in practice (the clock, not the transaction start).
  v_token timestamptz := pg_catalog.clock_timestamp();
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 then
    raise exception 'p_limit must be at least 1' using errcode = '22023';
  end if;
  -- The usual minute: nothing is pending or due, and nothing more is read.
  if not exists (select 1 from cms.site_entry_proofs x where x.status = 'pending')
     and not exists (select 1 from cms.site_order_proofs x where x.status = 'pending')
     and not exists (select 1 from cms.site_entry_proofs x where x.second_due_at <= p_now) then
    return;
  end if;

  return query
  with serving as materialized (
    select t.id as tenant_id, t.slug, s.id as site_id, l.id as release_id, l.number, l.bundle_path, p.bundle_path as previous_bundle_path,
           (d.live_status = 'pending' or (d.live_status = 'not_confirmed' and d.next_attempt_at is not null)) as delivery_checks
    from cms.tenants t
    join cms.sites s on s.tenant_id = t.id and s.active
    cross join lateral (
      select r.id, r.number, r.bundle_path from cms.releases r
      where r.tenant_id = t.id and r.status = 'delivered' order by r.number desc limit 1
    ) as l
    left join lateral (
      select r.bundle_path from cms.releases r
      where r.tenant_id = t.id and r.status = 'delivered' and r.number < l.number order by r.number desc limit 1
    ) as p on true
    join cms.site_deliveries d on d.tenant_id = t.id and d.release_id = l.id and d.site_id = s.id and d.notify_status = 'ok'
    where t.status = 'active'
  ), due_orders as (
    select x.site_id, x.type
    from cms.site_order_proofs x
    join serving v on v.site_id = x.site_id
    where x.status = 'pending'
      and (x.next_attempt_at is null or x.next_attempt_at <= p_now)
      and (x.claimed_at is null or x.claimed_at <= pg_catalog.now() - interval '420 seconds')
    order by x.next_attempt_at nulls first, x.site_id, x.type
    limit (p_limit + 1) / 2
    for update of x skip locked
  ), claimed_orders as (
    update cms.site_order_proofs x
    set claimed_at = v_token
    from due_orders k
    where x.site_id = k.site_id and x.type = k.type
    returning x.*
  ), ranked as (
    select x.site_id, x.entry_id,
           pg_catalog.row_number() over (partition by x.site_id order by x.next_attempt_at nulls first, x.entry_id) as place
    from cms.site_entry_proofs x
    join serving v on v.site_id = x.site_id
    where x.status = 'pending'
      and (x.next_attempt_at is null or x.next_attempt_at <= p_now)
      and (x.claimed_at is null or x.claimed_at <= pg_catalog.now() - interval '420 seconds')
      and not (v.delivery_checks and x.release_id = v.release_id
               and exists (select 1 from cms.publish_requests q
                           where q.tenant_id = x.tenant_id and q.entry_id = x.entry_id and q.release_id = x.release_id))
  ), due_entries as (
    -- The conditions again, on the row itself: one claimed or settled since `ranked` read it is
    -- re-read under its lock and left out.
    select x.site_id, x.entry_id
    from cms.site_entry_proofs x
    join ranked k on k.site_id = x.site_id and k.entry_id = x.entry_id
    where x.status = 'pending'
      and (x.next_attempt_at is null or x.next_attempt_at <= p_now)
      and (x.claimed_at is null or x.claimed_at <= pg_catalog.now() - interval '420 seconds')
    order by k.place, x.site_id, x.entry_id
    limit (select greatest(p_limit - pg_catalog.count(*), 0) from claimed_orders)
    for update of x skip locked
  ), claimed_entries as (
    update cms.site_entry_proofs x
    set claimed_at = v_token
    from due_entries k
    where x.site_id = k.site_id and x.entry_id = k.entry_id
    returning x.*
  ), due_seconds as (
    select x.site_id, x.entry_id
    from cms.site_entry_proofs x
    join serving v on v.site_id = x.site_id
    where x.status = 'confirmed' and x.second_due_at <= p_now
      and (x.claimed_at is null or x.claimed_at <= pg_catalog.now() - interval '420 seconds')
    order by x.second_due_at, x.site_id, x.entry_id
    limit (select greatest(p_limit - (select pg_catalog.count(*) from claimed_orders) - (select pg_catalog.count(*) from claimed_entries), 0))
    for update of x skip locked
  ), claimed_seconds as (
    update cms.site_entry_proofs x
    set claimed_at = v_token
    from due_seconds k
    where x.site_id = k.site_id and x.entry_id = k.entry_id
    returning x.*
  )
  select 'order'::text, x.tenant_id, v.slug, x.site_id, null::uuid, x.type, x.release_id, x.release_number, null::text,
         null::text, null::jsonb, x.order_version, x.pages, x.attempts, v_token, v.release_id, v.number, v.bundle_path,
         v.previous_bundle_path
  from claimed_orders x join serving v on v.site_id = x.site_id
  union all
  select 'entry'::text, x.tenant_id, v.slug, x.site_id, x.entry_id, null::text, x.release_id, x.release_number, x.expect,
         x.content_hash, x.absent_checks, null::int, null::jsonb, x.attempts, v_token, v.release_id, v.number, v.bundle_path,
         v.previous_bundle_path
  from claimed_entries x join serving v on v.site_id = x.site_id
  union all
  select 'second'::text, x.tenant_id, v.slug, x.site_id, x.entry_id, null::text, x.release_id, x.release_number, x.expect,
         x.content_hash, null::jsonb, null::int, null::jsonb, x.attempts, v_token, v.release_id, v.number, v.bundle_path,
         v.previous_bundle_path
  from claimed_seconds x join serving v on v.site_id = x.site_id
  order by 4, 1, 5, 6;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. One check's outcome, in one statement: recorded only while the claim is the caller's and the row
-- still names the release (and, for an entry, the hash) that was checked. Otherwise nothing changes
-- and no row is returned: a newer release reopened the row, which cleared the claim, or another sweep
-- took it over.
--   confirmed        every check passed
--   nothing_checked  what there is passed, and no page is checked for it
--   missed           one attempt; the next on M3-02's schedule, or unconfirmed after the tenth or 24 hours.
--                    Also a check that could not be made (a bundle that can't be read, a module that
--                    throws): it confirms nothing, and it must end
--   outdated         the release the site serves holds something else than the row is about. The
--                    release that made it so reopens the row when its proofs are opened, as a rule at
--                    once. Until then it counts as a miss, the next look an hour later, so that a row
--                    nothing reopens (a release built by code from before the release record) ends too
create function api.worker_record_proof(p_site_id uuid, p_entry_id uuid, p_claimed_at timestamptz, p_release_id uuid,
                                        p_content_hash text, p_outcome text, p_error jsonb, p_now timestamptz)
returns table (status text, attempts int)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- The tenth miss ends the checks, as a before-site check's (20261116120000_site_entry_checks).
  v_max int := 10;
begin
  if p_site_id is null or p_entry_id is null or p_claimed_at is null or p_release_id is null or p_now is null then
    raise exception 'p_site_id, p_entry_id, p_claimed_at, p_release_id and p_now are required' using errcode = '22023';
  end if;
  if p_outcome is null or p_outcome not in ('confirmed', 'nothing_checked', 'missed', 'outdated') then
    raise exception 'p_outcome must be confirmed, nothing_checked, missed or outdated' using errcode = '22023';
  end if;
  return query
  update cms.site_entry_proofs x
  set status = case
                 when p_outcome in ('confirmed', 'nothing_checked') then p_outcome
                 when p_outcome in ('missed', 'outdated')
                      and (x.attempts + 1 >= v_max
                           or api.worker_next_attempt_at(coalesce(x.first_failed_at, p_now), x.attempts + 1, p_now) is null)
                   then 'unconfirmed'
                 else 'pending'
               end,
      attempts = x.attempts + 1,
      first_failed_at = case when p_outcome in ('missed', 'outdated') then coalesce(x.first_failed_at, p_now) else x.first_failed_at end,
      next_attempt_at = case
                          when p_outcome = 'missed' and x.attempts + 1 < v_max
                            then api.worker_next_attempt_at(coalesce(x.first_failed_at, p_now), x.attempts + 1, p_now)
                          when p_outcome = 'outdated' and x.attempts + 1 < v_max and p_now < coalesce(x.first_failed_at, p_now) + interval '24 hours'
                            then p_now + interval '1 hour'
                        end,
      last_error = case when p_outcome in ('missed', 'outdated') then p_error end,
      claimed_at = null,
      checked_at = p_now,
      proven_by = case when p_outcome in ('confirmed', 'nothing_checked') then 'sweep' end,
      updated_at = pg_catalog.now()
  where x.site_id = p_site_id and x.entry_id = p_entry_id and x.claimed_at = p_claimed_at and x.status = 'pending'
    and x.release_id = p_release_id and x.content_hash is not distinct from p_content_hash
  returning x.status, x.attempts;
end;
$$;

-- The same for a type's order. What was checked is the row's own sequences, which a release opens once.
create function api.worker_record_order_proof(p_site_id uuid, p_type text, p_claimed_at timestamptz, p_release_id uuid,
                                              p_outcome text, p_error jsonb, p_now timestamptz)
returns table (status text, attempts int)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_max int := 10;
begin
  if p_site_id is null or p_type is null or p_claimed_at is null or p_release_id is null or p_now is null then
    raise exception 'p_site_id, p_type, p_claimed_at, p_release_id and p_now are required' using errcode = '22023';
  end if;
  if p_outcome is null or p_outcome not in ('confirmed', 'nothing_checked', 'missed', 'outdated') then
    raise exception 'p_outcome must be confirmed, nothing_checked, missed or outdated' using errcode = '22023';
  end if;
  return query
  update cms.site_order_proofs x
  set status = case
                 when p_outcome in ('confirmed', 'nothing_checked') then p_outcome
                 when p_outcome in ('missed', 'outdated')
                      and (x.attempts + 1 >= v_max
                           or api.worker_next_attempt_at(coalesce(x.first_failed_at, p_now), x.attempts + 1, p_now) is null)
                   then 'unconfirmed'
                 else 'pending'
               end,
      attempts = x.attempts + 1,
      first_failed_at = case when p_outcome in ('missed', 'outdated') then coalesce(x.first_failed_at, p_now) else x.first_failed_at end,
      next_attempt_at = case
                          when p_outcome = 'missed' and x.attempts + 1 < v_max
                            then api.worker_next_attempt_at(coalesce(x.first_failed_at, p_now), x.attempts + 1, p_now)
                          when p_outcome = 'outdated' and x.attempts + 1 < v_max and p_now < coalesce(x.first_failed_at, p_now) + interval '24 hours'
                            then p_now + interval '1 hour'
                        end,
      last_error = case when p_outcome in ('missed', 'outdated') then p_error end,
      claimed_at = null,
      checked_at = p_now,
      updated_at = pg_catalog.now()
  where x.site_id = p_site_id and x.type = p_type and x.claimed_at = p_claimed_at and x.status = 'pending'
    and x.release_id = p_release_id
  returning x.status, x.attempts;
end;
$$;

-- What a second look saw, under its claim and for the row's own release and hash; status is never
-- touched. Returns whether it was recorded, and nothing when the row has moved on.
--   confirmed  the look said the same: done
--   missed     it did not. One retry, five minutes later; a second miss stands
--   released   no look could be made: it is due again in an hour, until a day after the proof
--   moved      the site's release holds other content by now: nothing is recorded, and no look is
--              due any more (the release that changed the entry reopens the row)
create function api.worker_record_second_look(p_site_id uuid, p_entry_id uuid, p_claimed_at timestamptz, p_release_id uuid,
                                              p_content_hash text, p_outcome text, p_error jsonb, p_now timestamptz)
returns table (second_status text, retried boolean)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_site_id is null or p_entry_id is null or p_claimed_at is null or p_release_id is null or p_content_hash is null or p_now is null then
    raise exception 'p_site_id, p_entry_id, p_claimed_at, p_release_id, p_content_hash and p_now are required' using errcode = '22023';
  end if;
  if p_outcome is null or p_outcome not in ('confirmed', 'missed', 'released', 'moved') then
    raise exception 'p_outcome must be confirmed, missed, released or moved' using errcode = '22023';
  end if;
  return query
  update cms.site_entry_proofs x
  set second_status = case when p_outcome in ('confirmed', 'missed') then p_outcome else x.second_status end,
      second_checked_at = case when p_outcome in ('confirmed', 'missed') then p_now else x.second_checked_at end,
      second_error = case when p_outcome = 'missed' then p_error else x.second_error end,
      second_due_at = case
                        when p_outcome = 'missed' and x.second_status is null then p_now + interval '5 minutes'
                        when p_outcome = 'released' and p_now < x.checked_at + interval '24 hours' then p_now + interval '1 hour'
                      end,
      claimed_at = null,
      updated_at = pg_catalog.now()
  where x.site_id = p_site_id and x.entry_id = p_entry_id and x.claimed_at = p_claimed_at and x.status = 'confirmed'
    and x.second_due_at is not null and x.release_id = p_release_id and x.content_hash = p_content_hash
  -- Whether this look was the retry.
  returning x.second_status, case when p_outcome = 'missed' then x.second_due_at is null else x.second_error is not null end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. What a delivery's own live check found, per entry of its requests, on one site:
-- p_results is [{ "entry_id", "outcome": "confirmed" | "nothing_checked" | "missed", "content_hash",
-- "error" }]. Recorded only onto rows that still name this release, and only:
--   - a pass, on a row not proven yet (also one whose checks had run out), with the row's own hash;
--   - a miss, on a pending row: one attempt on the schedule of section 5. A proof made earlier stays:
--     what the site was shown to hold is not undone by a page that does not answer now.
-- A pass for an entry expected on the site calls for a second look, five minutes later at the earliest.
-- The delivery needs no claim; a sweep's claim on a row it settles is cleared, so that check's result
-- changes nothing. Returns, for each entry asked about, the row as it is afterwards (the release it is
-- about and its status; nulls when there is none), in entry order, so that the worker can tell an
-- outcome that was not recorded.
--   22023      a null argument; p_results not an array, malformed, or naming an entry twice
--   not_found  no such release
--   forbidden  the release is not delivered, or the site is another tenant's
create function api.worker_record_delivery_proofs(p_release_id uuid, p_site_id uuid, p_results jsonb, p_now timestamptz)
returns table (entry_id uuid, release_number int, status text, attempts int)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_max int := 10;
  v_tenant_id uuid;
  v_status text;
  v_locked uuid[];
begin
  if p_release_id is null or p_site_id is null or p_now is null or pg_catalog.jsonb_typeof(p_results) is distinct from 'array' then
    raise exception 'p_release_id, p_site_id, p_results (an array) and p_now are required' using errcode = '22023';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_results) as e
    where pg_catalog.jsonb_typeof(e) is distinct from 'object'
       or pg_catalog.jsonb_typeof(e -> 'entry_id') is distinct from 'string'
       or (e ->> 'entry_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(e ->> 'outcome', '') not in ('confirmed', 'nothing_checked', 'missed')
  ) then
    raise exception 'p_results holds a malformed element' using errcode = '22023';
  end if;
  if (select pg_catalog.count(*) <> pg_catalog.count(distinct e ->> 'entry_id') from pg_catalog.jsonb_array_elements(p_results) as e) then
    raise exception 'p_results names an entry twice' using errcode = '22023';
  end if;
  select r.tenant_id, r.status into v_tenant_id, v_status from cms.releases r where r.id = p_release_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_status <> 'delivered' or not exists (select 1 from cms.sites s where s.tenant_id = v_tenant_id and s.id = p_site_id) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  -- In entry order, as opening writes a site's rows. Only these are written below: the update is a
  -- statement of its own, and would otherwise also take, in no order, a row opened for this release
  -- between the two.
  select pg_catalog.array_agg(k.entry_id) into v_locked
  from (select x.entry_id from cms.site_entry_proofs x
        where x.site_id = p_site_id and x.release_id = p_release_id
          and x.entry_id in (select (e ->> 'entry_id')::uuid from pg_catalog.jsonb_array_elements(p_results) as e)
        order by x.entry_id
        for no key update) as k;

  update cms.site_entry_proofs x
  set status = case
                 when i.outcome <> 'missed' then i.outcome
                 when x.attempts + 1 >= v_max
                      or api.worker_next_attempt_at(coalesce(x.first_failed_at, p_now), x.attempts + 1, p_now) is null
                   then 'unconfirmed'
                 else 'pending'
               end,
      attempts = x.attempts + 1,
      first_failed_at = case when i.outcome = 'missed' then coalesce(x.first_failed_at, p_now) else x.first_failed_at end,
      next_attempt_at = case
                          when i.outcome = 'missed' and x.attempts + 1 < v_max
                            then api.worker_next_attempt_at(coalesce(x.first_failed_at, p_now), x.attempts + 1, p_now)
                        end,
      last_error = case when i.outcome = 'missed' then i.error end,
      claimed_at = null,
      checked_at = p_now,
      proven_by = case when i.outcome <> 'missed' then 'delivery' end,
      second_due_at = case when i.outcome = 'confirmed' and x.expect = 'present' then p_now + interval '5 minutes' end,
      updated_at = pg_catalog.now()
  from (select (e ->> 'entry_id')::uuid as entry_id, e ->> 'outcome' as outcome, e ->> 'content_hash' as content_hash,
               nullif(e -> 'error', 'null'::jsonb) as error
        from pg_catalog.jsonb_array_elements(p_results) as e) as i
  where x.site_id = p_site_id and x.entry_id = i.entry_id and x.release_id = p_release_id
    and x.entry_id = any (v_locked)
    and case
          when i.outcome = 'missed' then x.status = 'pending'
          else x.status in ('pending', 'unconfirmed') and x.content_hash is not distinct from i.content_hash
        end;

  return query
  select i.entry_id, x.release_number, x.status, x.attempts
  from (select (e ->> 'entry_id')::uuid as entry_id from pg_catalog.jsonb_array_elements(p_results) as e) as i
  left join cms.site_entry_proofs x on x.site_id = p_site_id and x.tenant_id = v_tenant_id and x.entry_id = i.entry_id
  order by i.entry_id;
end;
$$;

revoke all on function api.worker_open_proofs(uuid, jsonb, jsonb), api.worker_releases_to_open(timestamptz, int),
  api.worker_claim_proofs(timestamptz, int),
  api.worker_record_second_look(uuid, uuid, timestamptz, uuid, text, text, jsonb, timestamptz),
  api.worker_record_proof(uuid, uuid, timestamptz, uuid, text, text, jsonb, timestamptz),
  api.worker_record_order_proof(uuid, text, timestamptz, uuid, text, jsonb, timestamptz),
  api.worker_record_delivery_proofs(uuid, uuid, jsonb, timestamptz)
  from public, anon, authenticated;
grant execute on function api.worker_open_proofs(uuid, jsonb, jsonb), api.worker_releases_to_open(timestamptz, int),
  api.worker_claim_proofs(timestamptz, int),
  api.worker_record_second_look(uuid, uuid, timestamptz, uuid, text, text, jsonb, timestamptz),
  api.worker_record_proof(uuid, uuid, timestamptz, uuid, text, text, jsonb, timestamptz),
  api.worker_record_order_proof(uuid, text, timestamptz, uuid, text, jsonb, timestamptz),
  api.worker_record_delivery_proofs(uuid, uuid, jsonb, timestamptz)
  to service_role;
