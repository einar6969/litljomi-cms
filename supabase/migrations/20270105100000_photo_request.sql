-- The photo request link: somebody without an account sends photos into a tray that only the editors of one site see
-- (MD-10; decision 120; spec §4.3, §4.5, §4.6, §5.6, §8.1, §8.3). Generic, every tenant.
--
--   1. The switch `photo_request`. No row is inserted: it is off.
--   2. The bucket `media-inbox`: private, 20 MB, three image types, and **no policy on storage.objects at all**.
--   3. cms.photo_requests: a request, its last moment and the hash of its link's key.
--   4. cms.photo_request_places: a place for one file, from the first address to how it ended.
--   5. What holds a place's states, and what closing a request does: triggers.
--   6. api.open_photo_request, api.close_photo_request, api.claim_photo, api.finish_photo, api.decline_photo, by a member.
--   7. api.worker_photo_request: the one place that says whether a link is open, and what it shows.
--      api.worker_reserve_photo_place, api.worker_claim_photo_judging, api.worker_record_photo_verdict: a file's way in.
--   8. api.worker_tend_photo_requests, api.worker_unreported_photos, api.worker_inbox_orphans: the sweep's.
--   9. api.photo_request_list, api.photo_inbox_list, api.photo_inbox_counts: what the editor reads.
--
-- **The key** is 32 random bytes that the app makes and gives the editor once. Here is only its SHA-256, in hex, which
-- no editor can read: it is in no grant of authenticated's and in no view.
--
-- **A link works while all of this holds:** the request is not closed, its days are not over, the tenant is active, the
-- switch is on, and the person who made it is a member. api.worker_photo_request asks it, and answers null for every
-- kind of no, so that nothing in the answer says which. The end of the maker's membership closes the request for good.
--
-- **The limits are counted here, under locks:** 40 places to a request, whatever became of them, under the request's
-- row; ten requests to a tenant, under the tenant's. Three addresses and three judgings to a place.
--
-- **A place's states only go forward,** whatever is sent: reserved, then waiting or settled; waiting, then settled.
-- Settled, it says how it ended and nothing else: neither name, and nothing of the file. The times are the database's.
-- A place is settled as taken when, and only when, the library has the file with its id.
--
-- **Every function takes the request's row before the place's** (and the tenant's before both), so two never wait for
-- each other, and of two at once the second sees the first.
--
-- A request exists as long as it is open or a file of it waits. It is deleted, places and all, as it is closed with
-- nothing waiting, or as its last waiting file is settled after that.
--
-- An object in the bucket has no row here that points at it: a reserved or waiting place names it by its path. A signed
-- upload address can't be taken back, so what no such place names is what the sweep removes, by listing the bucket.
--
-- Turning the switch off closes nothing: no link opens meanwhile, nothing is shown, taken or declined, and what waits
-- goes on towards its end. Turned on again, what is left of it works again.
--
-- Deploy order and compatibility. This migration first, then the code. Deployed code calls none of it. A rolled back app
-- leaves the requests as they are, and its sweep leaves them and the bucket alone: nothing is deleted until the code is
-- back. Additive and forward-only: one bucket, two tables, twelve functions, three views, a trigger on cms.memberships,
-- and one check replaced by a wider one. Every function is SECURITY INVOKER with search_path = '' and schema-qualified
-- names; PUBLIC has no EXECUTE through the global default privileges, and the other API roles are revoked explicitly.

-- Past 5 s the migration fails, whole, having changed nothing, and is simply run again.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The switch.
alter table cms.feature_switches
  drop constraint feature_switches_feature_known,
  add constraint feature_switches_feature_known check (feature in (
    'status_by_content', 'retention_expiry', 'housekeeping_off', 'shared_releases', 'send_again', 'asset_undo',
    'publish_mail', 'help_request', 'scheduled_withdrawal', 'scheduled_publishing', 'link_check', 'shared_preview',
    'share_card', 'photo_request'));

-- ---------------------------------------------------------------------------
-- 2. The bucket. Without a policy no session reads, lists, writes or deletes in it, and none can sign an address into it:
-- the app's privileged code alone does. It holds a file to its size, and to a type only by what the upload says of itself.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media-inbox', 'media-inbox', false, 20971520, array['image/jpeg', 'image/png', 'image/webp']);

-- ---------------------------------------------------------------------------
-- 3. The requests.
create table cms.photo_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references cms.tenants (id) on delete cascade,
  -- No foreign key: that they are a member is asked, and the end of the membership closes the request.
  made_by uuid not null default auth.uid(),
  asked text not null constraint photo_requests_asked_length
    check (pg_catalog.char_length(asked) <= 500 and pg_catalog.btrim(asked, E' \t\r\n') <> ''),
  key_hash text not null constraint photo_requests_key_hash_shape check (key_hash ~ '^[0-9a-f]{64}$'),
  shape text constraint photo_requests_shape_known check (shape in ('landscape', 'portrait', 'square')),
  min_width int constraint photo_requests_min_width_range check (min_width between 1 and 20000),
  min_height int constraint photo_requests_min_height_range check (min_height between 1 and 20000),
  made_at timestamptz not null default now(),
  ends_at timestamptz not null default (now() + interval '14 days'),
  closed_at timestamptz,
  unique (tenant_id, id),
  constraint photo_requests_days check (ends_at > made_at and ends_at - made_at <= interval '30 days')
);
create unique index photo_requests_key on cms.photo_requests (key_hash);
create index photo_requests_maker on cms.photo_requests (tenant_id, made_by) where closed_at is null;
create index photo_requests_ending on cms.photo_requests (ends_at) where closed_at is null;

alter table cms.photo_requests enable row level security;

-- The membership policy of the other tenant tables, verbatim, for each command.
create policy photo_requests_select_member on cms.photo_requests
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = photo_requests.tenant_id and m.user_id = (select auth.uid())
  ));
create policy photo_requests_insert_member on cms.photo_requests
  for insert to authenticated
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = photo_requests.tenant_id and m.user_id = (select auth.uid())
  ));
create policy photo_requests_update_member on cms.photo_requests
  for update to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = photo_requests.tenant_id and m.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = photo_requests.tenant_id and m.user_id = (select auth.uid())
  ));
create policy photo_requests_delete_member on cms.photo_requests
  for delete to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = photo_requests.tenant_id and m.user_id = (select auth.uid())
  ));

-- authenticated: neither the hash nor who made it can be read, and nothing of a request can be changed but that it is
-- closed. service_role reads all of it, closes and deletes, and never makes one.
revoke all on cms.photo_requests from public, anon, authenticated, service_role;
grant select (id, tenant_id, asked, shape, min_width, min_height, made_at, ends_at, closed_at), delete on cms.photo_requests to authenticated;
grant insert (tenant_id, asked, key_hash, shape, min_width, min_height, ends_at) on cms.photo_requests to authenticated;
grant update (closed_at) on cms.photo_requests to authenticated;
grant select, delete on cms.photo_requests to service_role;
grant update (closed_at) on cms.photo_requests to service_role;

-- Whose it is, is the session's, whatever is sent (decision 11).
create trigger photo_requests_force_actor
  before insert on cms.photo_requests
  for each row execute function private.force_actor('made_by');
create trigger photo_requests_check_actor
  after insert on cms.photo_requests
  for each row execute function private.check_actor('made_by');

-- ---------------------------------------------------------------------------
-- 4. The places. The id is the server's, and becomes the library file's when it is taken. The names are as they were
-- given, and prove nothing. A claim is known by its number, of `judgings` or `takings`, and holds until its time.
create table cms.photo_request_places (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  request_id uuid not null,
  path text not null generated always as (tenant_id::text || '/' || request_id::text || '/' || id::text) stored,
  state text not null default 'reserved' constraint photo_request_places_state_known check (state in ('reserved', 'waiting', 'settled')),
  outcome text constraint photo_request_places_outcome_known check (outcome in ('taken', 'declined', 'refused', 'expired')),
  file_name text constraint photo_request_places_file_name_length
    check (pg_catalog.char_length(file_name) <= 200 and pg_catalog.btrim(file_name, E' \t\r\n') <> ''),
  sender_name text constraint photo_request_places_sender_name_length
    check (pg_catalog.char_length(sender_name) <= 80 and pg_catalog.btrim(sender_name, E' \t\r\n') <> ''),
  addresses int not null default 1 constraint photo_request_places_addresses_range check (addresses between 1 and 3),
  addressed_at timestamptz not null default now(),
  judgings int not null default 0 constraint photo_request_places_judgings_range check (judgings between 0 and 3),
  judging_until timestamptz,
  mime text constraint photo_request_places_mime_known check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes bigint constraint photo_request_places_bytes_range check (bytes between 1 and 20971520),
  width int constraint photo_request_places_width_range check (width > 0),
  height int constraint photo_request_places_height_range check (height > 0),
  sha256 text constraint photo_request_places_sha256_shape check (sha256 ~ '^[0-9a-f]{64}$'),
  waiting_since timestamptz,
  takings int not null default 0,
  taking_until timestamptz,
  foreign key (tenant_id, request_id) references cms.photo_requests (tenant_id, id) on delete cascade,
  constraint photo_request_places_whole check (case state
    when 'reserved' then outcome is null and sender_name is not null
      and pg_catalog.num_nonnulls(mime, bytes, width, height, sha256, waiting_since, taking_until) = 0
    when 'waiting' then outcome is null and sender_name is not null and judging_until is null
      and pg_catalog.num_nulls(mime, bytes, width, height, sha256, waiting_since) = 0
    else outcome is not null and pg_catalog.num_nonnulls(file_name, sender_name, judging_until, mime, bytes, width, height,
                                                         sha256, waiting_since, taking_until) = 0
  end)
);
create index photo_request_places_request on cms.photo_request_places (tenant_id, request_id);
create index photo_request_places_unsettled on cms.photo_request_places (path) where state <> 'settled';

alter table cms.photo_request_places enable row level security;

create policy photo_request_places_select_member on cms.photo_request_places
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = photo_request_places.tenant_id and m.user_id = (select auth.uid())
  ));
create policy photo_request_places_update_member on cms.photo_request_places
  for update to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = photo_request_places.tenant_id and m.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = photo_request_places.tenant_id and m.user_id = (select auth.uid())
  ));

-- An editor claims and settles, and makes no place. The server makes them and writes what it judged. Neither deletes one:
-- a place goes with its request.
revoke all on cms.photo_request_places from public, anon, authenticated, service_role;
grant select on cms.photo_request_places to authenticated, service_role;
grant update (state, outcome, takings, taking_until) on cms.photo_request_places to authenticated;
grant insert (tenant_id, request_id, file_name, sender_name) on cms.photo_request_places to service_role;
grant update (state, outcome, addresses, judgings, mime, bytes, width, height, sha256) on cms.photo_request_places to service_role;

-- ---------------------------------------------------------------------------
-- 5. A place's rules, whoever writes and whatever is sent. The numbers go up by one at a time, and each brings its time:
-- an address the moment it was given, a claim the five minutes it holds.
create function private.keep_photo_place()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.state = 'settled' then
    raise exception 'photo_request_places: a settled place stays settled' using errcode = '23514';
  end if;
  if old.state = 'waiting' and new.state = 'reserved' then
    raise exception 'photo_request_places: a place only goes forward' using errcode = '23514';
  end if;

  if new.addresses is distinct from old.addresses then
    new.addresses := old.addresses + 1;
    new.addressed_at := pg_catalog.now();
  end if;
  if new.judgings is distinct from old.judgings then
    if old.judging_until > pg_catalog.now() then
      raise exception 'photo_request_places: it is being judged' using errcode = '23514';
    end if;
    new.judgings := old.judgings + 1;
    new.judging_until := pg_catalog.now() + interval '5 minutes';
  end if;
  if new.takings is distinct from old.takings then
    if old.taking_until > pg_catalog.now() then
      raise exception 'photo_request_places: it is being taken' using errcode = '23514';
    end if;
    new.takings := old.takings + 1;
    new.taking_until := pg_catalog.now() + interval '5 minutes';
  elsif new.taking_until is not null then
    new.taking_until := old.taking_until;
  end if;

  if new.state = 'settled' then
    if old.state = 'reserved' and new.outcome in ('taken', 'declined') or old.state = 'waiting' and new.outcome = 'refused' then
      raise exception 'photo_request_places: % is no end of a % place', new.outcome, old.state using errcode = '23514';
    end if;
    -- The library has the file or it doesn't, and that is what is said: a taking that was cut short after the file was
    -- registered is a taking, however the place is settled afterwards.
    if old.state = 'waiting' then
      if exists (select 1 from cms.assets a where a.tenant_id = old.tenant_id and a.id = old.id) then
        new.outcome := 'taken';
      elsif new.outcome = 'taken' then
        raise exception 'not_in_library' using errcode = 'P0001';
      end if;
    end if;
    new.file_name := null;
    new.sender_name := null;
    new.judging_until := null;
    new.mime := null;
    new.bytes := null;
    new.width := null;
    new.height := null;
    new.sha256 := null;
    new.waiting_since := null;
    new.taking_until := null;
  elsif old.state = 'reserved' and new.state = 'waiting' then
    new.judging_until := null;
    new.waiting_since := pg_catalog.now();
  elsif (new.mime, new.bytes, new.width, new.height, new.sha256) is distinct from (old.mime, old.bytes, old.width, old.height, old.sha256) then
    raise exception 'photo_request_places: a file is judged once' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.keep_photo_place() from public, anon, authenticated, service_role;
create trigger photo_request_places_keep
  before update on cms.photo_request_places
  for each row execute function private.keep_photo_place();

-- The one change of a request is that it is closed, once, now.
create function private.keep_photo_request()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.closed_at is not null then
    raise exception 'photo_requests: a closed request stays closed' using errcode = '23514';
  end if;
  if new.closed_at is null then
    return old;
  end if;
  new := old;
  new.closed_at := pg_catalog.now();
  return new;
end;
$$;
revoke all on function private.keep_photo_request() from public, anon, authenticated, service_role;
create trigger photo_requests_keep
  before update on cms.photo_requests
  for each row execute function private.keep_photo_request();

-- As a request closes, every place still reserved is settled. Closed, it is there for the files that wait: with none,
-- as it closes or as the last of them is settled, it is deleted with all it holds.
create function private.forget_photo_request()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid := old.tenant_id;
  v_id uuid;
begin
  if tg_table_name = 'photo_requests' then
    v_id := old.id;
    update cms.photo_request_places p set state = 'settled', outcome = 'expired'
    where p.tenant_id = v_tenant_id and p.request_id = v_id and p.state = 'reserved';
  else
    v_id := old.request_id;
  end if;
  delete from cms.photo_requests r
  where r.tenant_id = v_tenant_id and r.id = v_id and r.closed_at is not null
    and not exists (select 1 from cms.photo_request_places p
                    where p.tenant_id = r.tenant_id and p.request_id = r.id and p.state <> 'settled');
  return null;
end;
$$;
revoke all on function private.forget_photo_request() from public, anon, authenticated, service_role;
create trigger photo_requests_forget
  after update on cms.photo_requests
  for each row when (old.closed_at is null and new.closed_at is not null)
  execute function private.forget_photo_request();
create trigger photo_request_places_forget
  after update on cms.photo_request_places
  for each row when (old.state = 'waiting' and new.state = 'settled')
  execute function private.forget_photo_request();

-- The person who made it is no longer a member: it is closed, in that transaction, and stays closed. What waits is still
-- the tenant's to take or decline.
create function private.close_photo_requests()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update cms.photo_requests r set closed_at = pg_catalog.now()
  where r.tenant_id = old.tenant_id and r.made_by = old.user_id and r.closed_at is null;
  return null;
end;
$$;
revoke all on function private.close_photo_requests() from public, anon, authenticated, service_role;
create trigger memberships_close_photo_requests
  after delete on cms.memberships
  for each row execute function private.close_photo_requests();

-- ---------------------------------------------------------------------------
-- 6. By a member.
--   not_found, tenant_inactive, feature_off
--   last_day        before today, or more than 29 days ahead: with that day whole, the 30 days would be over
--   too_many        the tenant has its ten requests
-- Answers the request's id. The last day is open to its end, in Iceland's time, which is UTC. None given: 14 days from today.
create function api.open_photo_request(p_tenant_id uuid, p_asked text, p_last_day date, p_shape text, p_min_width int,
                                       p_min_height int, p_key_hash text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_today date := (pg_catalog.now() at time zone 'UTC')::date;
  v_last_day date := coalesce(p_last_day, v_today + 14);
  v_id uuid;
begin
  if p_asked is null or p_key_hash is null then
    raise exception 'p_asked and p_key_hash are required' using errcode = '22023';
  end if;
  if not exists (select 1 from cms.memberships m where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = p_tenant_id for no key update;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  if not exists (select 1 from cms.feature_switches f
                 where f.feature = 'photo_request' and (f.tenant_id is null or f.tenant_id = p_tenant_id)) then
    raise exception 'feature_off' using errcode = 'P0001';
  end if;
  if v_last_day < v_today or v_last_day > v_today + 29 then
    raise exception 'last_day' using errcode = 'P0001';
  end if;
  if (select count(*) from cms.photo_requests r where r.tenant_id = p_tenant_id) >= 10 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  insert into cms.photo_requests (tenant_id, asked, key_hash, shape, min_width, min_height, ends_at)
  values (p_tenant_id, p_asked, p_key_hash, p_shape, p_min_width, p_min_height, (v_last_day + 1)::timestamp at time zone 'UTC')
  returning id into v_id;
  return v_id;
end;
$$;

-- False when it was closed already, or is gone. Never refused for the switch or a suspended tenant: ending one is always allowed.
create function api.close_photo_request(p_request_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_closed_at timestamptz;
begin
  select r.closed_at into v_closed_at from cms.photo_requests r where r.id = p_request_id for no key update;
  if not found or v_closed_at is not null then
    return false;
  end if;
  update cms.photo_requests r set closed_at = pg_catalog.now() where r.id = p_request_id;
  return true;
end;
$$;

-- „Taka í safn“: the place is the caller's for five minutes, held with its request's row and the tenant's.
--   not_found (the tenant isn't the caller's), tenant_inactive, feature_off
-- Otherwise { result }:
--   claimed    with claim (its number), path, file_name, mime and sha256, as judged
--   busy       somebody else's five minutes, or a taking that was cut short and whose five are not over
--   taken      the library has it already
--   gone       it doesn't wait
create function api.claim_photo(p_tenant_id uuid, p_place_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_place cms.photo_request_places;
  v_claim int;
begin
  if not exists (select 1 from cms.memberships m where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = p_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  if not exists (select 1 from cms.feature_switches f
                 where f.feature = 'photo_request' and (f.tenant_id is null or f.tenant_id = p_tenant_id)) then
    raise exception 'feature_off' using errcode = 'P0001';
  end if;
  perform 1 from cms.photo_requests r
  where r.tenant_id = p_tenant_id
    and r.id = (select p.request_id from cms.photo_request_places p where p.tenant_id = p_tenant_id and p.id = p_place_id)
  for no key update;
  select * into v_place from cms.photo_request_places p
  where p.tenant_id = p_tenant_id and p.id = p_place_id and p.state = 'waiting'
  for no key update;
  if not found then
    return pg_catalog.jsonb_build_object('result', case when exists (
      select 1 from cms.assets a where a.tenant_id = p_tenant_id and a.id = p_place_id) then 'taken' else 'gone' end);
  end if;
  if v_place.taking_until > pg_catalog.now() then
    return pg_catalog.jsonb_build_object('result', 'busy');
  end if;
  update cms.photo_request_places p set takings = p.takings + 1 where p.id = v_place.id returning p.takings into v_claim;
  return pg_catalog.jsonb_build_object('result', 'claimed', 'claim', v_claim, 'path', v_place.path,
                                       'file_name', v_place.file_name, 'mime', v_place.mime, 'sha256', v_place.sha256);
end;
$$;

-- The end of a taking, by the claim it was made under: the place is settled as taken, or given back to wait. Not refused
-- for the switch or a suspended tenant, since the file is in the library by then. False when the claim is another's by now
-- or the place is settled.
--   not_in_library   there is no such file, so nothing was taken
create function api.finish_photo(p_place_id uuid, p_claim int, p_taken boolean)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_claim is null or p_taken is null then
    raise exception 'p_claim and p_taken are required' using errcode = '22023';
  end if;
  perform 1 from cms.photo_requests r
  where r.id = (select p.request_id from cms.photo_request_places p where p.id = p_place_id)
  for no key update;
  if p_taken then
    update cms.photo_request_places p set state = 'settled', outcome = 'taken'
    where p.id = p_place_id and p.state = 'waiting' and p.takings = p_claim;
  else
    update cms.photo_request_places p set taking_until = null
    where p.id = p_place_id and p.state = 'waiting' and p.takings = p_claim;
  end if;
  return found;
end;
$$;

-- „Hafna“, refused for the same three. Otherwise { result }: declined, with the path of the file to delete; taken, with it too, when an earlier taking had
-- put the file in the library; busy, while somebody takes it; gone.
create function api.decline_photo(p_tenant_id uuid, p_place_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_place cms.photo_request_places;
  v_outcome text;
begin
  if not exists (select 1 from cms.memberships m where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select t.status into v_status from cms.tenants t where t.id = p_tenant_id for share;
  if v_status is distinct from 'active' then
    raise exception 'tenant_inactive' using errcode = 'P0001';
  end if;
  if not exists (select 1 from cms.feature_switches f
                 where f.feature = 'photo_request' and (f.tenant_id is null or f.tenant_id = p_tenant_id)) then
    raise exception 'feature_off' using errcode = 'P0001';
  end if;
  perform 1 from cms.photo_requests r
  where r.tenant_id = p_tenant_id
    and r.id = (select p.request_id from cms.photo_request_places p where p.tenant_id = p_tenant_id and p.id = p_place_id)
  for no key update;
  select * into v_place from cms.photo_request_places p
  where p.tenant_id = p_tenant_id and p.id = p_place_id and p.state = 'waiting'
  for no key update;
  if not found then
    return pg_catalog.jsonb_build_object('result', 'gone');
  end if;
  if v_place.taking_until > pg_catalog.now() then
    return pg_catalog.jsonb_build_object('result', 'busy');
  end if;
  update cms.photo_request_places p set state = 'settled', outcome = 'declined' where p.id = v_place.id returning p.outcome into v_outcome;
  return pg_catalog.jsonb_build_object('result', v_outcome, 'path', v_place.path);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. For the app's privileged code, by the hash of the key somebody holds. What the page shows, or null, for any of the
-- reasons in the head of this file and for a key there never was: nothing says which.
create function api.worker_photo_request(p_key_hash text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'workspace', t.name, 'asked', r.asked, 'last_day', ((r.ends_at - interval '1 microsecond') at time zone 'UTC')::date,
    'shape', r.shape, 'min_width', r.min_width, 'min_height', r.min_height,
    'places_left', 40 - (select count(*) from cms.photo_request_places p where p.tenant_id = r.tenant_id and p.request_id = r.id))
  from cms.photo_requests r
  join cms.tenants t on t.id = r.tenant_id and t.status = 'active'
  where r.key_hash = p_key_hash and r.closed_at is null and r.ends_at > pg_catalog.now()
    and exists (select 1 from cms.feature_switches f
                where f.feature = 'photo_request' and (f.tenant_id is null or f.tenant_id = r.tenant_id))
    and exists (select 1 from cms.memberships m where m.tenant_id = r.tenant_id and m.user_id = r.made_by)
$$;

-- A place, before any address is given: a new one, or another address for one that is still reserved. { result }:
--   closed      the link is not open, or there is none with this key
--   full        the request has had its 40 places
--   reserved    with place and path: an address may be made for that path
--   there       the place's file has come, so it needs no address
--   gone        this request has no such place still reserved, or it has had its three addresses
create function api.worker_reserve_photo_place(p_key_hash text, p_place_id uuid, p_sender_name text, p_file_name text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_request record;
  v_place cms.photo_request_places;
begin
  select r.id, r.tenant_id into v_request from cms.photo_requests r where r.key_hash = p_key_hash for no key update;
  if not found or api.worker_photo_request(p_key_hash) is null then
    return pg_catalog.jsonb_build_object('result', 'closed');
  end if;
  if p_place_id is null then
    if (select count(*) from cms.photo_request_places p where p.tenant_id = v_request.tenant_id and p.request_id = v_request.id) >= 40 then
      return pg_catalog.jsonb_build_object('result', 'full');
    end if;
    insert into cms.photo_request_places (tenant_id, request_id, file_name, sender_name)
    values (v_request.tenant_id, v_request.id, p_file_name, p_sender_name)
    returning * into v_place;
  else
    select * into v_place from cms.photo_request_places p
    where p.tenant_id = v_request.tenant_id and p.request_id = v_request.id and p.id = p_place_id
    for no key update;
    if v_place.state = 'waiting' or v_place.state = 'reserved' and exists (
         select 1 from storage.objects o where o.bucket_id = 'media-inbox' and o.name = v_place.path) then
      return pg_catalog.jsonb_build_object('result', 'there', 'place', v_place.id);
    end if;
    if v_place.state is distinct from 'reserved' or v_place.addresses >= 3 then
      return pg_catalog.jsonb_build_object('result', 'gone');
    end if;
    update cms.photo_request_places p set addresses = p.addresses + 1 where p.id = v_place.id;
  end if;
  return pg_catalog.jsonb_build_object('result', 'reserved', 'place', v_place.id, 'path', v_place.path);
end;
$$;

-- One caller at a time judges a place's file, for five minutes, and at most three times: by the person's page, with
-- the key, or by the sweep, without one. { result }:
--   closed      with a key: the link is not open
--   claimed     with claim (its number) and path
--   busy        it is being judged
--   missing     no file has come. No judging is used up
--   received    it was judged and let in; what an editor did with it since is not said
--   refused     it was judged and refused
--   gone        no such place of this request, one that ended otherwise, or one that has been judged three times to no end
create function api.worker_claim_photo_judging(p_place_id uuid, p_key_hash text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_request cms.photo_requests;
  v_place cms.photo_request_places;
  v_claim int;
begin
  if p_key_hash is not null then
    select * into v_request from cms.photo_requests r where r.key_hash = p_key_hash for no key update;
    if not found or api.worker_photo_request(p_key_hash) is null then
      return pg_catalog.jsonb_build_object('result', 'closed');
    end if;
  else
    select * into v_request from cms.photo_requests r
    where r.id = (select p.request_id from cms.photo_request_places p where p.id = p_place_id)
    for no key update;
  end if;
  select * into v_place from cms.photo_request_places p
  where p.tenant_id = v_request.tenant_id and p.request_id = v_request.id and p.id = p_place_id
  for no key update;
  if v_place.state = 'waiting' or v_place.outcome in ('taken', 'declined') then
    return pg_catalog.jsonb_build_object('result', 'received');
  elsif v_place.outcome = 'refused' then
    return pg_catalog.jsonb_build_object('result', 'refused');
  elsif v_place.state is distinct from 'reserved' or v_request.closed_at is not null or v_request.ends_at <= pg_catalog.now() then
    return pg_catalog.jsonb_build_object('result', 'gone');
  elsif v_place.judging_until > pg_catalog.now() then
    return pg_catalog.jsonb_build_object('result', 'busy');
  elsif v_place.judgings >= 3 then
    return pg_catalog.jsonb_build_object('result', 'gone');
  elsif not exists (select 1 from storage.objects o where o.bucket_id = 'media-inbox' and o.name = v_place.path) then
    return pg_catalog.jsonb_build_object('result', 'missing');
  end if;
  update cms.photo_request_places p set judgings = p.judgings + 1 where p.id = v_place.id returning p.judgings into v_claim;
  return pg_catalog.jsonb_build_object('result', 'claimed', 'claim', v_claim, 'path', v_place.path);
end;
$$;

-- What the judging found, under its claim: the file's facts, or no type for one that is refused. 'waiting' or 'refused';
-- 'ended': the request was closed or its days ran out meanwhile, so the link is not open and the file is nobody's;
-- 'late': the claim is another's by now, and nothing is written. A place that another judging has refused says 'refused'.
create function api.worker_record_photo_verdict(p_place_id uuid, p_claim int, p_mime text, p_bytes bigint, p_width int,
                                                p_height int, p_sha256 text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_open boolean;
begin
  if p_claim is null then
    raise exception 'p_claim is required' using errcode = '22023';
  end if;
  select r.closed_at is null and r.ends_at > pg_catalog.now() into v_open from cms.photo_requests r
  where r.id = (select p.request_id from cms.photo_request_places p where p.id = p_place_id)
  for no key update;
  if v_open is distinct from true then
    return 'ended';
  end if;
  if p_mime is null then
    update cms.photo_request_places p set state = 'settled', outcome = 'refused'
    where p.id = p_place_id and p.state = 'reserved' and p.judgings = p_claim;
  else
    update cms.photo_request_places p
    set state = 'waiting', mime = p_mime, bytes = p_bytes, width = p_width, height = p_height, sha256 = p_sha256
    where p.id = p_place_id and p.state = 'reserved' and p.judgings = p_claim;
  end if;
  if not found then
    return case when exists (select 1 from cms.photo_request_places p
                             where p.id = p_place_id and p.state = 'settled' and p.outcome = 'refused')
                then 'refused' else 'late' end;
  end if;
  return case when p_mime is null then 'refused' else 'waiting' end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. The sweep's, whatever became of the switch and the tenant. By the database's clock:
--   ended      requests whose days are over are closed, and what was reserved in them is settled
--   lapsed     a place reserved 26 hours after its last address, with no file or one that three judgings did not settle.
--              An address lives for two hours, and an upload begun in parts may finish up to 24 hours after that
--   expired    a file that has waited until 30 days after its request was over: closed, or its last day past, whichever came first
-- What something else holds waits for the next run, and so does a file that is being judged or taken.
create function api.worker_tend_photo_requests(p_limit int default 200)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_ended int;
  v_lapsed int;
  v_expired int;
begin
  select pg_catalog.array_agg(x.id) into v_ids from (
    select r.id from cms.photo_requests r
    where r.closed_at is null and r.ends_at <= pg_catalog.now()
      or least(r.closed_at, r.ends_at) <= pg_catalog.now() - interval '30 days'
      or r.closed_at is not null and not exists (
           select 1 from cms.photo_request_places p where p.tenant_id = r.tenant_id and p.request_id = r.id and p.state <> 'settled')
      or exists (
           select 1 from cms.photo_request_places p
           where p.tenant_id = r.tenant_id and p.request_id = r.id and p.state = 'reserved'
             and p.addressed_at <= pg_catalog.now() - interval '26 hours')
    order by r.ends_at, r.id
    limit least(greatest(coalesce(p_limit, 200), 1), 1000)
    for no key update skip locked) x;

  update cms.photo_requests r set closed_at = pg_catalog.now()
  where r.id = any (v_ids) and r.closed_at is null and r.ends_at <= pg_catalog.now();
  get diagnostics v_ended = row_count;

  update cms.photo_request_places p set state = 'settled', outcome = 'expired'
  where p.request_id = any (v_ids) and p.state = 'reserved' and p.addressed_at <= pg_catalog.now() - interval '26 hours'
    and (p.judging_until is null or p.judging_until <= pg_catalog.now())
    and (p.judgings >= 3 or not exists (select 1 from storage.objects o where o.bucket_id = 'media-inbox' and o.name = p.path));
  get diagnostics v_lapsed = row_count;

  update cms.photo_request_places p set state = 'settled', outcome = 'expired'
  from cms.photo_requests r
  where r.id = any (v_ids) and p.tenant_id = r.tenant_id and p.request_id = r.id and p.state = 'waiting'
    and least(r.closed_at, r.ends_at) <= pg_catalog.now() - interval '30 days'
    and (p.taking_until is null or p.taking_until <= pg_catalog.now());
  get diagnostics v_expired = row_count;

  -- Whatever the triggers left: nothing, unless a request was closed by another way.
  delete from cms.photo_requests r
  where r.id = any (v_ids) and r.closed_at is not null
    and not exists (select 1 from cms.photo_request_places p where p.tenant_id = r.tenant_id and p.request_id = r.id and p.state <> 'settled');
  return pg_catalog.jsonb_build_object('ended', v_ended, 'lapsed', v_lapsed, 'expired', v_expired);
end;
$$;

-- The reserved places of open requests that have a file, were given their last address at least ten minutes ago, and are
-- not being judged now: a file nobody said had arrived, or one whose judging was cut short. Those judged least often
-- first, then the longest since their address.
create function api.worker_unreported_photos(p_limit int default 5)
returns table (place_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id
  from cms.photo_request_places p
  join cms.photo_requests r on r.tenant_id = p.tenant_id and r.id = p.request_id and r.closed_at is null and r.ends_at > pg_catalog.now()
  join storage.objects o on o.bucket_id = 'media-inbox' and o.name = p.path
  where p.state = 'reserved' and p.addressed_at <= pg_catalog.now() - interval '10 minutes'
    and p.judgings < 3 and (p.judging_until is null or p.judging_until <= pg_catalog.now())
  order by p.judgings, p.addressed_at, p.id
  limit least(greatest(coalesce(p_limit, 5), 1), 100)
$$;

-- The objects in the bucket that no reserved or waiting place names, from the bucket's own list. A place is there before an
-- address is given for it, and never leaves `settled`, so what is in this list once belongs in it for good.
create function api.worker_inbox_orphans(p_limit int default 100)
returns table (name text)
language sql
stable
security invoker
set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'media-inbox'
    and not exists (select 1 from cms.photo_request_places p where p.path = o.name and p.state <> 'settled')
  order by o.created_at, o.name
  limit least(greatest(coalesce(p_limit, 100), 1), 1000)
$$;

-- ---------------------------------------------------------------------------
-- 9. What the editor reads, while the switch is on. The requests that are open or have files that wait, never the key's hash
-- or who made one. `deleted_on`: the day the files that still wait are deleted.
create view api.photo_request_list with (security_invoker = true) as
select r.id, r.tenant_id, r.asked, r.shape, r.min_width, r.min_height,
  (r.made_at at time zone 'UTC')::date as made_on,
  ((r.ends_at - interval '1 microsecond') at time zone 'UTC')::date as last_day,
  r.closed_at is null and r.ends_at > pg_catalog.now() as open,
  n.waiting, 40 - n.places as places_left,
  ((least(r.closed_at, r.ends_at) + interval '30 days') at time zone 'UTC')::date as deleted_on
from cms.photo_requests r
cross join lateral (
  select count(*)::int as places, count(*) filter (where p.state = 'waiting')::int as waiting
  from cms.photo_request_places p where p.tenant_id = r.tenant_id and p.request_id = r.id
) n
where (n.waiting > 0 or (r.closed_at is null and r.ends_at > pg_catalog.now()))
  and exists (select 1 from cms.feature_switches f
              where f.feature = 'photo_request' and (f.tenant_id is null or f.tenant_id = r.tenant_id))
  and exists (select 1 from cms.memberships m
              where m.tenant_id = r.tenant_id and m.user_id = (select auth.uid()));

-- The files that wait. The names are as they were given. `width` and `height` are the stored ones, before any turning.
create view api.photo_inbox_list with (security_invoker = true) as
select p.id, p.tenant_id, p.request_id, p.file_name, p.sender_name, p.mime, p.bytes, p.width, p.height, p.waiting_since,
  coalesce(p.taking_until > pg_catalog.now(), false) as being_taken
from cms.photo_request_places p
where p.state = 'waiting'
  and exists (select 1 from cms.feature_switches f
              where f.feature = 'photo_request' and (f.tenant_id is null or f.tenant_id = p.tenant_id))
  and exists (select 1 from cms.memberships m
              where m.tenant_id = p.tenant_id and m.user_id = (select auth.uid()));

-- How many wait in a tenant; no row for none.
create view api.photo_inbox_counts with (security_invoker = true) as
select l.tenant_id, count(*)::int as waiting
from api.photo_inbox_list l
group by l.tenant_id;

-- ---------------------------------------------------------------------------
-- 10. Grants.
revoke all on api.photo_request_list, api.photo_inbox_list, api.photo_inbox_counts from public, anon, authenticated, service_role;
grant select on api.photo_request_list, api.photo_inbox_list, api.photo_inbox_counts to authenticated;

revoke all on function api.open_photo_request(uuid, text, date, text, int, int, text), api.close_photo_request(uuid),
  api.claim_photo(uuid, uuid), api.finish_photo(uuid, int, boolean), api.decline_photo(uuid, uuid) from public, anon, service_role;
grant execute on function api.open_photo_request(uuid, text, date, text, int, int, text), api.close_photo_request(uuid),
  api.claim_photo(uuid, uuid), api.finish_photo(uuid, int, boolean), api.decline_photo(uuid, uuid) to authenticated;
revoke all on function api.worker_photo_request(text), api.worker_reserve_photo_place(text, uuid, text, text),
  api.worker_claim_photo_judging(uuid, text), api.worker_record_photo_verdict(uuid, int, text, bigint, int, int, text),
  api.worker_tend_photo_requests(int), api.worker_unreported_photos(int), api.worker_inbox_orphans(int)
  from public, anon, authenticated;
grant execute on function api.worker_photo_request(text), api.worker_reserve_photo_place(text, uuid, text, text),
  api.worker_claim_photo_judging(uuid, text), api.worker_record_photo_verdict(uuid, int, text, bigint, int, int, text),
  api.worker_tend_photo_requests(int), api.worker_unreported_photos(int), api.worker_inbox_orphans(int)
  to service_role;
