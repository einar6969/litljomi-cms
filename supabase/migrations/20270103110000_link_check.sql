-- „2 tenglar virka ekki“: the weekly link check (programme increment 11: ST-03; decisions 113, 117.9 and 118;
-- spec §4.3, §4.5, §4.6, §8.1, §8.3, §8.4). Generic, every tenant.
--
--   1. The switch `link_check`. No row is inserted: it is off.
--   2. cms.link_checks: the addresses in what a tenant has published, and what is known of each.
--      cms.link_reads: which release they were read from.
--   3. api.worker_begin_link_check, api.worker_store_links: the addresses of a tenant's latest delivered release.
--   4. api.worker_claim_link, api.worker_record_link: one address to ask, and what it answered.
--   5. api.link_list: what an editor is told.
--
-- **Results only.** The worker reads the addresses from the release's bundle and asks them itself
-- (apps/cms/src/privileged/links, where the rules for what may be asked are): the database makes no request. Of an
-- answer it holds a verdict, its status and when. Nothing here names a person.
--
-- **The rule.** An address is called broken only when it was said to be gone (404 or 410) twice, at least 20 hours
-- apart, with no working answer in between. Whatever else happens to a request says nothing of the link: it is
-- uncertain, also for one that was broken before. So:
--
--   state       means                                        asked again after
--   unchecked   not asked yet                                at once
--   works       it answered. `repaired_at` when it had been  7 days
--               called broken before
--   failing     gone, once. Not shown to anyone              20 hours
--   broken      gone, twice                                  7 days
--   uncertain   the last answer said nothing of the page     7 days
--
-- **The list follows the site.** A row stands for as long as its address is in the tenant's latest delivered
-- release, and nothing is asked for a tenant while a newer release has not been read. So a link that an editor has
-- taken out or corrected leaves the list with the next sweep after the delivery, without a request.
--
-- **One at a time.** At most one address is claimed at once, on the whole platform, so no host is asked twice at the
-- same time however many sweeps overlap. A claim whose result never came is over after five minutes, by the
-- database's clock, and its address is due as before.
--
-- Turning the switch off ends all of it: nothing is listed, claimed or shown, and the next sweep deletes the rows.
--
-- Deploy order and compatibility. This migration first, then the code. Deployed code calls none of it. Additive and
-- forward-only: two tables, four functions and a view, and one check replaced by a wider one. Every function is
-- SECURITY INVOKER with search_path = '' and schema-qualified names; PUBLIC has no EXECUTE through the global default
-- privileges, and the other API roles are revoked explicitly.

-- Past 5 s the migration fails, whole, having changed nothing, and is simply run again.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The switch. `scheduled_publishing` is timed publication's, which is released with this: whichever of the two
-- migrations runs last, the check knows both.
alter table cms.feature_switches
  drop constraint feature_switches_feature_known,
  add constraint feature_switches_feature_known check (feature in (
    'status_by_content', 'retention_expiry', 'housekeeping_off', 'shared_releases', 'send_again', 'asset_undo',
    'publish_mail', 'help_request', 'scheduled_withdrawal', 'scheduled_publishing', 'link_check'));

-- ---------------------------------------------------------------------------
-- 2. What is known of each address.
create table cms.link_checks (
  tenant_id uuid not null references cms.tenants (id) on delete cascade,
  address text not null constraint link_checks_address_http check (address ~ '^https?://' and octet_length(address) <= 2000),
  -- The entries of the tenant it is in. No foreign key: an entry deleted for good is in no later release, and the
  -- editor's page leaves out one it can't see.
  entry_ids uuid[] not null constraint link_checks_in_some_entry check (cardinality(entry_ids) between 1 and 1000),
  state text not null default 'unchecked' constraint link_checks_state_known check (state in ('unchecked', 'works', 'failing', 'broken', 'uncertain')),
  -- The last answer's HTTP status; null when there was no answer, whatever the reason.
  last_status int constraint link_checks_status_http check (last_status between 100 and 999),
  -- Said to be gone for the first time since it last worked.
  first_failed_at timestamptz,
  -- Called broken for the first time since it last worked.
  broken_at timestamptz,
  repaired_at timestamptz,
  last_checked_at timestamptz,
  claimed_at timestamptz,
  primary key (tenant_id, address),
  constraint link_checks_broken_since check (state <> 'broken' or (first_failed_at is not null and broken_at is not null)),
  constraint link_checks_failing_since check (state <> 'failing' or (first_failed_at is not null and broken_at is null)),
  constraint link_checks_works_now check (state <> 'works' or (first_failed_at is null and broken_at is null))
);
create index link_checks_claimed on cms.link_checks (claimed_at) where claimed_at is not null;

alter table cms.link_checks enable row level security;
create policy link_checks_select_member on cms.link_checks
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = link_checks.tenant_id and m.user_id = (select auth.uid())
  ));

-- The release a tenant's addresses were last read from, by its number, which only rises (§8.4).
create table cms.link_reads (
  tenant_id uuid primary key references cms.tenants (id) on delete cascade,
  release_number int not null,
  read_at timestamptz not null default now()
);
alter table cms.link_reads enable row level security;

revoke all on cms.link_checks, cms.link_reads from public, anon, authenticated, service_role;
grant select on cms.link_checks to authenticated;
grant select, delete on cms.link_checks, cms.link_reads to service_role;
grant insert (tenant_id, address, entry_ids) on cms.link_checks to service_role;
grant update (entry_ids, state, last_status, first_failed_at, broken_at, repaired_at, last_checked_at, claimed_at) on cms.link_checks to service_role;
grant insert (tenant_id, release_number) on cms.link_reads to service_role;
grant update (release_number, read_at) on cms.link_reads to service_role;

-- ---------------------------------------------------------------------------
-- 3. The addresses.
--
-- First of all in a sweep. Forgets what is held for a tenant whose switch is off, and answers the releases to read:
-- for each active tenant with the switch on its latest delivered one, unless it has been read.
create function api.worker_begin_link_check(p_limit int default 10)
returns table (release_id uuid, tenant_slug text, release_number int, bundle_path text)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  delete from cms.link_checks c
  where not exists (select 1 from cms.feature_switches f
                    where f.feature = 'link_check' and (f.tenant_id is null or f.tenant_id = c.tenant_id));
  delete from cms.link_reads c
  where not exists (select 1 from cms.feature_switches f
                    where f.feature = 'link_check' and (f.tenant_id is null or f.tenant_id = c.tenant_id));
  return query
  select l.id, t.slug, l.number, l.bundle_path
  from cms.tenants t
  cross join lateral (
    select r.id, r.number, r.bundle_path, r.delivered_at from cms.releases r
    where r.tenant_id = t.id and r.status = 'delivered' order by r.number desc limit 1
  ) as l
  left join cms.link_reads d on d.tenant_id = t.id
  where t.status = 'active' and l.bundle_path is not null and (d.release_number is null or d.release_number < l.number)
    and exists (select 1 from cms.feature_switches f
                where f.feature = 'link_check' and (f.tenant_id is null or f.tenant_id = t.id))
  order by l.delivered_at, l.id
  limit least(greatest(coalesce(p_limit, 10), 1), 100);
end;
$$;

-- What that release holds, whole: `p_links` is [{"address": …, "entries": [ids]}]. An address that is no longer there
-- goes with all that was known of it, one that is new waits to be asked, and one that stays keeps its state. The
-- tenant is the release's. False, and nothing changed, when that release or a newer one was read already (the row of
-- link_reads is the lock: of two at once the second waits and then sees the first), when it was not delivered, or when
-- the switch is off by now. An id that is no entry of the tenant is left out.
create function api.worker_store_links(p_release_id uuid, p_links jsonb)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_number int;
begin
  if p_release_id is null or pg_catalog.jsonb_typeof(p_links) is distinct from 'array' then
    raise exception 'p_release_id and p_links, an array, are required' using errcode = '22023';
  end if;
  select r.tenant_id, r.number into v_tenant_id, v_number from cms.releases r where r.id = p_release_id and r.status = 'delivered';
  if not found or not exists (select 1 from cms.feature_switches f
                              where f.feature = 'link_check' and (f.tenant_id is null or f.tenant_id = v_tenant_id)) then
    return false;
  end if;
  insert into cms.link_reads as d (tenant_id, release_number) values (v_tenant_id, v_number)
  on conflict (tenant_id) do update set release_number = excluded.release_number, read_at = pg_catalog.now()
    where d.release_number < excluded.release_number;
  if not found then
    return false;
  end if;

  with given as (
    select l.address, l.entries from pg_catalog.jsonb_to_recordset(p_links) as l(address text, entries uuid[])
  ),
  held as (
    select g.address, (pg_catalog.array_agg(e.id order by e.id))[1:1000] as entry_ids
    from given g
    cross join lateral unnest(g.entries) as i(id)
    join cms.entries e on e.id = i.id and e.tenant_id = v_tenant_id
    group by g.address
  ),
  gone as (
    delete from cms.link_checks c
    where c.tenant_id = v_tenant_id and not exists (select 1 from held h where h.address = c.address)
  )
  insert into cms.link_checks as c (tenant_id, address, entry_ids)
  select v_tenant_id, h.address, h.entry_ids from held h
  on conflict (tenant_id, address) do update set entry_ids = excluded.entry_ids
    where c.entry_ids is distinct from excluded.entry_ids;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Asking. At most one row: an address that is due at p_now, in an active tenant with the switch on whose latest
-- delivered release has been read. The tenant that was asked for longest ago comes first, so that one with many links
-- keeps no other waiting; within it, what was never asked and then what was asked longest ago. None while another
-- is out (above).
create function api.worker_claim_link(p_now timestamptz)
returns table (tenant_id uuid, address text, claimed_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_row cms.link_checks;
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  -- Two claims at once: the second waits, and then sees the first's.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('link_check/claim', 0));
  if exists (select 1 from cms.link_checks c where c.claimed_at > pg_catalog.now() - interval '5 minutes') then
    return;
  end if;
  select c.* into v_row
  from cms.link_checks c
  join (
    select x.tenant_id, pg_catalog.max(x.last_checked_at) as asked_at from cms.link_checks x group by x.tenant_id
  ) turn on turn.tenant_id = c.tenant_id
  join cms.tenants t on t.id = c.tenant_id and t.status = 'active'
  join cms.link_reads d on d.tenant_id = c.tenant_id
  where (c.last_checked_at is null
         or c.last_checked_at <= p_now - case when c.state = 'failing' then interval '20 hours' else interval '7 days' end)
    and exists (select 1 from cms.feature_switches f
                where f.feature = 'link_check' and (f.tenant_id is null or f.tenant_id = c.tenant_id))
    and not exists (select 1 from cms.releases r
                    where r.tenant_id = c.tenant_id and r.status = 'delivered' and r.number > d.release_number)
  order by turn.asked_at nulls first, c.tenant_id, c.last_checked_at nulls first, c.address
  limit 1
  for update of c skip locked;
  if not found then
    return;
  end if;
  update cms.link_checks c set claimed_at = pg_catalog.now()
  where c.tenant_id = v_row.tenant_id and c.address = v_row.address
  returning c.tenant_id, c.address, c.claimed_at into tenant_id, address, claimed_at;
  return next;
end;
$$;

-- What the address answered: `works`, `gone` (404 or 410) or `unclear`. Under the claim alone, so an answer that comes
-- after its claim ended, or after the address left the site, changes nothing. Answers the state, or null for that.
create function api.worker_record_link(p_tenant_id uuid, p_address text, p_claimed_at timestamptz, p_verdict text, p_status int, p_now timestamptz)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row cms.link_checks;
  v_state text;
begin
  if p_tenant_id is null or p_address is null or p_claimed_at is null or p_now is null then
    raise exception 'p_tenant_id, p_address, p_claimed_at and p_now are required' using errcode = '22023';
  end if;
  if p_verdict is null or p_verdict not in ('works', 'gone', 'unclear') then
    raise exception 'p_verdict must be works, gone or unclear' using errcode = '22023';
  end if;
  select c.* into v_row from cms.link_checks c
  where c.tenant_id = p_tenant_id and c.address = p_address and c.claimed_at = p_claimed_at
  for update;
  if not found then
    return null;
  end if;
  v_state := case p_verdict
    when 'works' then 'works'
    when 'unclear' then 'uncertain'
    else case when v_row.first_failed_at <= p_now - interval '20 hours' then 'broken' else 'failing' end
  end;
  update cms.link_checks c
  set state = v_state,
      last_status = p_status,
      last_checked_at = p_now,
      claimed_at = null,
      first_failed_at = case p_verdict when 'works' then null when 'gone' then coalesce(c.first_failed_at, p_now) else c.first_failed_at end,
      broken_at = case when v_state = 'works' then null when v_state = 'broken' then coalesce(c.broken_at, p_now) else c.broken_at end,
      -- Only a link that was called broken is said to be repaired; and no longer once it is said to be gone again.
      repaired_at = case when v_state = 'works' and c.broken_at is not null then p_now when p_verdict = 'gone' then null else c.repaired_at end
  where c.tenant_id = p_tenant_id and c.address = p_address;
  return v_state;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. What an editor is told, while the switch is on: what is broken, what was broken and has worked again for less
-- than a week, and what couldn't be judged. An address that failed once is not in it.
create view api.link_list with (security_invoker = true) as
select c.tenant_id, c.address, case c.state when 'works' then 'repaired' else c.state end as state,
       c.last_status, c.first_failed_at, c.broken_at, c.repaired_at, c.last_checked_at, c.entry_ids
from cms.link_checks c
where (c.state in ('broken', 'uncertain') or (c.state = 'works' and c.repaired_at > pg_catalog.now() - interval '7 days'))
  and exists (select 1 from cms.feature_switches f
              where f.feature = 'link_check' and (f.tenant_id is null or f.tenant_id = c.tenant_id))
  and exists (select 1 from cms.memberships m
              where m.tenant_id = c.tenant_id and m.user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 6. Grants.
revoke all on api.link_list from public, anon, authenticated, service_role;
grant select on api.link_list to authenticated;

revoke all on function api.worker_begin_link_check(int), api.worker_store_links(uuid, jsonb), api.worker_claim_link(timestamptz),
  api.worker_record_link(uuid, text, timestamptz, text, int, timestamptz) from public, anon, authenticated;
grant execute on function api.worker_begin_link_check(int), api.worker_store_links(uuid, jsonb), api.worker_claim_link(timestamptz),
  api.worker_record_link(uuid, text, timestamptz, text, int, timestamptz) to service_role;
