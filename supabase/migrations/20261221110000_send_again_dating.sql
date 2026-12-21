-- A send again is never dated in the microsecond of a request it could not see (decision 108's newest
-- request wins; decision 107, point 4; spec §6.2). Generic, every tenant. Dark as before: the trigger
-- refuses every send again until the switch `send_again` has a row.
--
-- private.redeliver_requested (20261220170200_send_again.sql, section 1) dated a send again at the later of
-- one microsecond after the entry's newest request and five seconds before the clock. Since
-- 20261221105000_newest_request_ties.sql the commits order two requests at one requested_at by id, so a
-- request the trigger could not see that began in exactly the microsecond after the newest one it saw
-- shared the send again's date, and the id decided between them where the date was meant to.
--
-- Now it reads the clock first, as before, then the entry's requests in one statement, and:
--   - refuses it (in_flight, as while a request of the entry is undecided) when a request is undecided, or
--     when the entry's newest request is dated at or after the clock less five seconds;
--   - otherwise dates it at the clock less five seconds, as before.
-- So every request it saw is older than it by requested_at alone. Every request it could not see had not
-- committed when that statement began, after the clock was read; its transaction is one editor's request,
-- whose statement runs at most 3 s (authenticated's statement_timeout, 20261105140000_editor_limits), so it
-- began less than five seconds before the clock was read (the other two seconds are for what the limit
-- doesn't cover: PostgREST sending the statement and the commit), and its requested_at is later than the
-- send again's. No request can share the send again's date, and the newer of two is the newer by time.
-- 133_send_again holds the five seconds above that limit, as before.
--
-- What changes for an editor, once the switch is on: a send again asked within five seconds of the entry's
-- newest request (a publish just decided, say) is refused as one asked while a request is on its way, and
-- can be asked again a moment later. Nothing else reads the trigger's date: every other path is as in
-- 20261220170200_send_again.sql.
--
-- Deploy order and compatibility. This migration first; no code changes with it. No deployed code asks for
-- a send again.
--
-- Additive and forward-only: the trigger function is replaced with the same signature (CREATE OR REPLACE
-- keeps its grants, none); the trigger itself is unchanged. SECURITY INVOKER, search_path = ''.

set local lock_timeout = '5s';

create or replace function private.redeliver_requested()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_earliest timestamptz;
  v_newest timestamptz;
  v_undecided boolean;
begin
  if not exists (select 1 from cms.feature_switches s
                 where s.feature = 'send_again' and (s.tenant_id is null or s.tenant_id = new.tenant_id)) then
    raise exception 'feature_off' using errcode = 'P0001';
  end if;
  -- The clock first: what the next statement does not see had not committed then.
  v_earliest := pg_catalog.clock_timestamp() - interval '5 seconds';
  select pg_catalog.max(r.requested_at), pg_catalog.bool_or(r.status in ('pending', 'validating'))
    into v_newest, v_undecided
  from cms.publish_requests r
  where r.tenant_id = new.tenant_id and r.entry_id = new.entry_id;
  -- Undecided, or decided less than five seconds ago: the send again would not be the newer of the two
  -- by time alone.
  if v_undecided or v_newest >= v_earliest then
    raise exception 'in_flight' using errcode = 'P0001';
  end if;
  new.requested_at := v_earliest;
  return new;
end;
$$;
