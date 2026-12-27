-- supabase/tests/database/131_auto_releases.test.sql
-- Automatic releases (20261220130000_auto_releases.sql; decision 107; docs/plans/publishing-architecture.md,
-- sections 2.4, 3.5 and 3.10, stage 4a; spec §5.1, §7.1). Built in api.worker_tenants_to_release_v2;
-- since the cleanup (20261227110000_selection_without_audit.sql, 20261227120000_audit_log_grant.sql) the
-- sweep's selection is api.worker_tenants_to_release_v3(p_now, p_quiet, p_max_wait, p_min_interval), v2
-- less the audit log's moves, and v2 and the selection before it are gone.
--   1. The definition, its grants and its arguments.
--   2. Every listing reason, at 9 clocks: with no switch row, what v2 and the selection before it listed,
--      less a move (the first part's 138_selection_without_audit compared them row for row, at 22 clocks,
--      on its database, where all three existed; it went with them);
--      a row for one tenant changes that tenant only.
--   3. `housekeeping_off`: no housekeeping listing, and nothing else changes.
--   4. `shared_releases`: the quiet period, the maximum wait and the minimum interval, at a moving
--      clock; what counts as pending and what never does; a failed build; a move, by its order version.
-- The builds behind these listings run on the local stack in auto-release.integration.test.ts.
--
-- Every time is an offset in seconds from T = now(). The triggers that own a file's and an order's
-- versions take the wall clock, so the file's is off here (owner, in this transaction) and the tests
-- write versions and times themselves; 128_release_record tests the triggers.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx):
--   part 2   tenants 7001 to 7016, one per listing reason (the list is at the inserts)
--   part 4   labak entry c701 (published, d701, uses a701; its older revision d700 uses a704), c702
--            (never published, its draft uses a702), c703 (published and in the trash, uses a703),
--            c704 (published, uses a705); demo entry c751 (published, uses a751)
begin;
\ir _helpers.sql
select plan(55);

create function tests.k(p_key text) returns uuid
language plpgsql
set search_path = ''
as $$
begin
  if p_key is null or p_key !~ '^[0-9a-f]{4}$' then
    raise exception 'unknown key: %', coalesce(p_key, '<null>');
  end if;
  return ('00000000-0000-4000-8000-00000000' || p_key)::uuid;
end;
$$;
-- A statement's SQLSTATE and message, or 'ok'.
create function tests.outcome(p_sql text) returns text
language plpgsql
set search_path = ''
as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
create function tests.at(p_seconds int) returns timestamptz
language sql
stable
set search_path = ''
as $$ select pg_catalog.now() + pg_catalog.make_interval(secs => p_seconds) $$;
-- The selection at T + p_seconds with the sweep's own three numbers.
create function tests.v3(p_seconds int)
returns table (tenant_id uuid, unconfirmed_release_id uuid, unconfirmed_release_number int, unconfirmed_site_ids uuid[])
language sql
set search_path = ''
as $$
  select * from api.worker_tenants_to_release_v3(tests.at(p_seconds), interval '30 seconds', interval '120 seconds', interval '60 seconds')
$$;
create function tests.listed(p_seconds int, p_tenant text default 'labak') returns boolean
language sql
set search_path = ''
as $$ select exists (select 1 from tests.v3(p_seconds) as t where t.tenant_id = tests.tenant(p_tenant)) $$;
-- The tenants listed at T + p_seconds, by their names' last two characters (`jafn-07` is 07), each with
-- `!` and the number of its sites to alert when it has some; with the sweep's intervals, or none.
create function tests.listing(p_seconds int, p_intervals boolean default true) returns text
language sql
set search_path = ''
as $$
  select coalesce(pg_catalog.string_agg(right(x.slug, 2) || coalesce('!' || pg_catalog.cardinality(t.unconfirmed_site_ids), ''), ' ' order by x.slug), '')
  from api.worker_tenants_to_release_v3(tests.at(p_seconds), case when p_intervals then interval '30 seconds' else interval '0' end,
                                        case when p_intervals then interval '120 seconds' else interval '0' end,
                                        case when p_intervals then interval '60 seconds' else interval '0' end) as t
  join cms.tenants x on x.id = t.tenant_id
$$;
-- The listing over nine clocks, as runs: `-60..30: 02 05 | 45: 02 05 09` (a clock alone when its run is one).
create function tests.listings(p_intervals boolean default true) returns text
language sql
set search_path = ''
as $$
  with l as (
    select s, n, tests.listing(s, p_intervals) as listed
    from unnest(array[-60, 0, 29, 30, 45, 69, 70, 3540, 86400]) with ordinality as c (s, n)
  ), runs as (
    select s, n, listed, n - row_number() over (partition by listed order by n) as run from l
  )
  select pg_catalog.string_agg(r.label, ' | ' order by r.first)
  from (select min(n) as first, case when min(s) = max(s) then min(s)::text else min(s) || '..' || max(s) end || ': ' || listed as label
        from runs group by listed, run) as r
$$;
grant execute on function tests.k(text), tests.outcome(text), tests.at(int), tests.v3(int), tests.listed(int, text),
  tests.listing(int, boolean), tests.listings(boolean)
  to anon, authenticated, service_role;

-- A release of a tenant's, begun at T + p_seconds (and delivered then, when it is).
create function tests.release(p_tenant uuid, p_number int, p_status text, p_seconds int, p_inputs jsonb default null,
                              p_assets uuid[] default '{}', p_next_seconds int default null)
returns uuid
language sql
set search_path = ''
as $$
  insert into cms.releases (tenant_id, number, status, bundle_path, created_at, delivered_at, next_attempt_at, public_assets, inputs)
  values (p_tenant, p_number, p_status, case when p_status = 'delivered' then 'x/releases/' || p_number || '.json' end,
          tests.at(p_seconds), case when p_status = 'delivered' then tests.at(p_seconds) end,
          case when p_next_seconds is not null then tests.at(p_next_seconds) end, p_assets, p_inputs)
  returning id
$$;
-- A committed request of a tenant's entry, linked to a release or waiting.
create function tests.request(p_entry text, p_action text, p_seconds int, p_release uuid default null)
returns void
language sql
set search_path = ''
as $$
  insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, release_id)
  select e.tenant_id, e.id, p_action, case when p_action = 'publish' then 1 end, tests.persona('editor_labak'),
         tests.at(p_seconds), 'committed', p_release
  from cms.entries e where e.id = tests.k(p_entry)
$$;
-- A file's saved state: its version, when it last changed, and since when it waits (null: nothing waits).
create function tests.file(p_key text, p_version int, p_changed int, p_pending int) returns void
language sql
set search_path = ''
as $$
  update cms.assets set details_version = p_version, details_changed_at = tests.at(p_changed), details_pending_since = tests.at(p_pending)
  where id = tests.k(p_key)
$$;
-- { "<asset id>": <version> } for a release's inputs.
create function tests.versions(p_key text, p_version int) returns jsonb
language sql
set search_path = ''
as $$ select pg_catalog.jsonb_build_object(tests.k(p_key)::text, p_version) $$;

select tests.seed();
update cms.publish_requests set status = 'failed' where status in ('pending', 'validating');
alter table cms.assets disable trigger assets_zz_details_version;

-- ---------------------------------------------------------------------------
-- 1. The definition.
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'api' and p.proname = 'worker_tenants_to_release_v3'), 1,
  'worker_tenants_to_release_v3 has one definition');
select is((select count(*)::int from pg_proc p
           where p.oid = 'api.worker_tenants_to_release_v3(timestamptz, interval, interval, interval)'::regprocedure
             and not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=""']), 1,
  'it is SECURITY INVOKER, stable (it writes nothing), with search_path = ''''');
select is_empty($$ select 1 from pg_proc p
  where p.oid = 'api.worker_tenants_to_release_v3(timestamptz, interval, interval, interval)'::regprocedure
    and (not has_function_privilege('service_role', p.oid, 'execute')
         or has_function_privilege('authenticated', p.oid, 'execute')
         or has_function_privilege('anon', p.oid, 'execute')
         or exists (select 1 from aclexplode(p.proacl) a
                    where a.grantee = 0 or a.grantee::regrole::text not in ('postgres', 'service_role'))) $$,
  'it is executable by service_role only (and the owner)');
select is(pg_catalog.pg_get_function_result('api.worker_tenants_to_release_v3(timestamptz, interval, interval, interval)'::regprocedure),
  'TABLE(tenant_id uuid, unconfirmed_release_id uuid, unconfirmed_release_number integer, unconfirmed_site_ids uuid[])',
  'it returns the tenants, and the withdrawing release and sites to alert');
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ select * from tests.v3(0) $$, '42501', null, 'an editor cannot list tenants to release');
select tests.act_as_service();
select throws_ok($$ select * from api.worker_tenants_to_release_v3(null, '30 s', '120 s', '60 s') $$, '22023', 'p_now is required',
  'a null clock is refused');
select is_empty($$
  select i from unnest(array['null, ''1 s'', ''1 s''', '''1 s'', null, ''1 s''', '''1 s'', ''1 s'', null',
                             '''-1 s'', ''1 s'', ''1 s''', '''1 s'', ''-1 s'', ''1 s''', '''1 s'', ''1 s'', ''-1 s''']) as i
  where tests.outcome('select * from api.worker_tenants_to_release_v3(now(), ' || i || ')')
        <> '22023 p_quiet, p_max_wait and p_min_interval are required and not negative' $$,
  'a null or negative interval is refused, each of the three');


-- ---------------------------------------------------------------------------
-- 2. Dark. One tenant per listing reason (the last two digits are the same in its tenant, 70nn, its
-- published entry, 71nn, that entry's revision, 72nn, and its file, 73nn):
--   01 nothing is waiting                      02 a committed request in no release
--   03 an entry moved, long after its release  04 an entry moved just before its release began (the margin)
--   05 housekeeping: an unpublish              06 housekeeping: media dropped
--   07 housekeeping held by an unsettled site  08 the same, its site already alerted
--   09 a failed build, its next attempt later  10 a failed build, retries exhausted
--   11 as 10, with a newer request             12 as 10, with a newer move
--   13 suspended, with a request               14 building, with a request
--   15 only a file's details changed           16 the same
select tests.act_as_owner();
insert into cms.tenants (id, slug, name)
select tests.k('70' || n), 'jafn-' || n, 'Jafn ' || n from (select to_char(i, 'FM00') as n from generate_series(1, 16) i) x;
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by)
select tests.k('73' || n), t.id, t.id::text || '/' || tests.k('73' || n)::text || '/mynd.jpg', 'mynd.jpg', 'image/jpeg', 1000, 10, 10,
       repeat('a', 64), tests.persona('editor_labak')
from (select to_char(i, 'FM00') as n from generate_series(1, 16) i) x join cms.tenants t on t.id = tests.k('70' || x.n);
insert into cms.entries (id, tenant_id, type, created_by)
select tests.k('71' || right(t.slug, 2)), t.id, 'news', tests.persona('editor_labak') from cms.tenants t where t.slug like 'jafn-%';
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
select e.id, e.tenant_id, 1, '{}', 'T', e.created_by from cms.entries e;
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by)
select tests.k('72' || right(t.slug, 2)), t.id, tests.k('71' || right(t.slug, 2)), 1, 1,
       jsonb_build_object('img', jsonb_build_object('_ref', tests.k('73' || right(t.slug, 2)), '_kind', 'asset')), 'T', tests.persona('editor_labak')
from cms.tenants t where t.slug like 'jafn-%';
update cms.entries e set published_rev_id = v.id, published_draft_version = 1, first_published_at = tests.at(-7200), last_published_at = tests.at(-7200)
from cms.revisions v where v.entry_id = e.id;

create temp table made on commit drop as
  select right(t.slug, 2) as n, t.id as tenant_id,
         tests.release(t.id, 1, 'delivered', -7200, '{"assets": {}, "order": {}}',
                       case when t.slug = 'jafn-06' then array[tests.k('7306')] else '{}' end) as first_release,
         null::uuid as second_release
  from cms.tenants t where t.slug like 'jafn-%';
update made m set second_release = tests.release(m.tenant_id, 2, 'delivered', case when m.n = '04' then 10 else -60 end, '{"assets": {}, "order": {}}')
  where m.n in ('04', '05', '06', '07', '08');
update made m set second_release = tests.release(m.tenant_id, 2, 'failed', -30, null, '{}', case when m.n = '09' then 45 end)
  where m.n in ('09', '10', '11', '12');
update made m set second_release = tests.release(m.tenant_id, 2, 'building', -30) where m.n = '14';
select tests.request('7102', 'publish', -20), tests.request('7109', 'publish', -600), tests.request('7110', 'publish', -600),
       tests.request('7111', 'publish', -20), tests.request('7113', 'publish', -20), tests.request('7114', 'publish', -20);
select tests.request('71' || m.n, 'unpublish', -70, m.second_release) from made m where m.n in ('05', '07', '08');
insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
select tests.k('74' || m.n), m.tenant_id, 'https://' || m.n || '.example', 'https://' || m.n || '.example/r', tests.k('75' || m.n), true
from made m where m.n in ('07', '08');
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, live_status, next_attempt_at, last_error)
select m.second_release, tests.k('74' || m.n), m.tenant_id, 'ok', 'not_confirmed', tests.at(86400 * 2),
       case when m.n = '08' then '{"withdrawal_alerted": true}'::jsonb else '{}'::jsonb end
from made m where m.n in ('07', '08');
-- The moves: recorded at T in the audit log, and in the types' order versions.
update cms.entries set order_key = 1 where id in (tests.k('7103'), tests.k('7104'), tests.k('7112'));
update cms.type_orders set changed_at = tests.at(0), pending_since = tests.at(0) where tenant_id in (tests.k('7003'), tests.k('7004'), tests.k('7012'));
select tests.file('7315', 2, 0, 0), tests.file('7316', 2, 0, 0);
update cms.tenants set status = 'suspended' where id = tests.k('7013');

-- The listings below are what v2 listed at these clocks, less the three moves that only the audit log
-- named (03, 04, 12): the cleanup's first part compared v3 with v2, and v2 with the selection before it,
-- row for row (138_selection_without_audit, which went with them).
select tests.act_as_service();
select is_empty($$ select 1 from cms.feature_switches $$, 'no switch is on');
select is(tests.listings(), '-60..30: 02 05 06 11 14 | 45..70: 02 05 06 09 11 14 | 3540..86400: 02 05 06 07!1 08 09 11 14',
  'no switch: the requests, the two withdrawals and the request newer than a failed build; the retry that is due at 45 s; '
  'and an hour after the withdrawals, the holds that ended, one with a site to alert. No move: it waits for its switch');
select is(tests.listings(false), tests.listings(), 'whatever the intervals: they hold back shared state only');

-- One tenant's switch: that tenant only.
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', tests.k('7015'));
select tests.act_as_service();
select is(tests.listings(), '-60..29: 02 05 06 11 14 | 30: 02 05 06 11 14 15 | 45..70: 02 05 06 09 11 14 15 | 3540..86400: 02 05 06 07!1 08 09 11 14 15',
  'shared_releases for tenant 15: 15 is listed for its file once it is 30 s old, and every other row is as without it');
select is((select row(t.*)::text from tests.v3(60) t where t.tenant_id = tests.k('7015')), row(tests.k('7015'), null, null, null)::text,
  'with a row like any other: nothing to alert');
-- A switch that is not this function's changes nothing here.
select tests.act_as_owner();
update cms.feature_switches set feature = 'retention_expiry';
select tests.act_as_service();
select is(tests.listings(), '-60..30: 02 05 06 11 14 | 45..70: 02 05 06 09 11 14 | 3540..86400: 02 05 06 07!1 08 09 11 14',
  'another feature''s switch changes nothing');
-- The switch for all.
select tests.act_as_owner();
delete from cms.feature_switches;
insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', null);
select tests.act_as_service();
select is(tests.listings(),
  '-60..29: 02 05 06 11 14 | 30: 02 03 05 06 11 12 14 15 16 | 45..69: 02 03 05 06 09 11 12 14 15 16 | 70: 02 03 04 05 06 09 11 12 14 15 16 | '
  '3540..86400: 02 03 04 05 06 07!1 08 09 11 12 14 15 16',
  'the switch for all: both files, and the three moves by their order versions: 03 and 12 (after its failed build) at 30 s, '
  '04, whose release began 10 s after the move and recorded no order, once that release is 60 s old');

-- ---------------------------------------------------------------------------
-- 3. housekeeping_off.
select tests.act_as_owner();
delete from cms.feature_switches;
insert into cms.feature_switches (feature, tenant_id) values ('housekeeping_off', tests.k('7005'));
select tests.act_as_service();
select is(tests.listings(), '-60..30: 02 05 06 11 14 | 45..70: 02 05 06 09 11 14 | 3540..86400: 02 05 06 07!1 08 09 11 14',
  'housekeeping_off without retention_expiry changes nothing: something must take withdrawn content out of public storage');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('retention_expiry', tests.k('7005'));
select tests.act_as_service();
select is(tests.listings(), '-60..30: 02 06 11 14 | 45..70: 02 06 09 11 14 | 3540..86400: 02 06 07!1 08 09 11 14',
  'housekeeping_off for tenant 05: no housekeeping listing for it, and every other row as before');
select tests.act_as_owner();
update cms.feature_switches set tenant_id = null;
select tests.act_as_service();
select is(tests.listings(), '-60..30: 02 11 14 | 45..86400: 02 09 11 14',
  'for all: 05, 06, 07 and 08 are not listed; requests and retries are');
-- A switched tenant that is listed for another reason keeps its whole row.
select tests.act_as_owner();
select tests.request('7107', 'publish', 100);
select tests.act_as_service();
select is(tests.listings(), '-60..30: 02 07 11 14 | 45..70: 02 07 09 11 14 | 3540..86400: 02 07!1 09 11 14',
  'a tenant with housekeeping off and a request is listed, with the sites still to alert, as before');
select tests.act_as_owner();
delete from cms.feature_switches;
update cms.tenants set status = 'suspended' where slug like 'jafn-%';

-- ---------------------------------------------------------------------------
-- 4. shared_releases.
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by)
select tests.k(k), tests.tenant(t), tests.tenant(t)::text || '/' || tests.k(k)::text || '/mynd.jpg', 'mynd.jpg', 'image/jpeg', 1000, 10, 10,
       repeat('a', 64), tests.persona(case when t = 'labak' then 'editor_labak' else 'editor_demo' end)
from (values ('a701', 'labak'), ('a702', 'labak'), ('a703', 'labak'), ('a704', 'labak'), ('a705', 'labak'), ('a751', 'demo')) as v (k, t);
insert into cms.entries (id, tenant_id, type, created_by)
select tests.k(k), tests.tenant(t), 'news', tests.persona(case when t = 'labak' then 'editor_labak' else 'editor_demo' end)
from (values ('c701', 'labak'), ('c702', 'labak'), ('c703', 'labak'), ('c704', 'labak'), ('c751', 'demo')) as v (k, t);
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
select e.id, e.tenant_id, 1,
       case when e.id = tests.k('c702') then jsonb_build_object('img', jsonb_build_object('_ref', tests.k('a702'), '_kind', 'asset')) else '{}' end,
       'T', e.created_by
from cms.entries e where e.tenant_id in (tests.tenant('labak'), tests.tenant('demo'));
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by)
select tests.k(r), e.tenant_id, e.id, n, 1, jsonb_build_object('img', jsonb_build_object('_ref', tests.k(a), '_kind', 'asset')), 'T', e.created_by
from (values ('d700', 'c701', 1, 'a704'), ('d701', 'c701', 2, 'a701'), ('d703', 'c703', 1, 'a703'), ('d704', 'c704', 1, 'a705'),
             ('d751', 'c751', 1, 'a751')) as v (r, e, n, a)
join cms.entries e on e.id = tests.k(v.e);
update cms.entries e set published_rev_id = v.id, published_draft_version = v.draft_version, first_published_at = tests.at(-7200), last_published_at = tests.at(-7200)
from cms.revisions v where v.entry_id = e.id and v.id in (tests.k('d701'), tests.k('d703'), tests.k('d704'), tests.k('d751'));
update cms.entries set archived_at = tests.at(-3600) where id = tests.k('c703');
insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', tests.tenant('labak'));

-- One state at a time: labak's one delivered release began an hour ago and read every file at
-- version 1 and `news` at order version 1; nothing is waiting.
create function tests.fresh() returns void
language sql
set search_path = ''
as $$
  delete from cms.releases where tenant_id in (tests.tenant('labak'), tests.tenant('demo'));
  delete from cms.type_orders where tenant_id in (tests.tenant('labak'), tests.tenant('demo'));
  update cms.assets set details_version = 1, details_changed_at = null, details_pending_since = null
    where tenant_id in (tests.tenant('labak'), tests.tenant('demo'));
  select tests.release(t.id, 1, 'delivered', -3600, pg_catalog.jsonb_build_object(
           'assets', (select pg_catalog.jsonb_object_agg(a.id, 1) from cms.assets a where a.tenant_id = t.id), 'order', '{"news": 1}'::jsonb))
  from cms.tenants t where t.slug in ('labak', 'demo');
$$;
-- The first second from T on at which labak is listed, up to p_until; null when it never is.
create function tests.first_listed(p_until int default 600) returns int
language sql
set search_path = ''
as $$ select min(s) from generate_series(0, p_until) as s where tests.listed(s) $$;

-- The quiet period.
select tests.fresh();
select is(tests.first_listed(), null, 'nothing changed: never listed');
select tests.file('a701', 2, 0, 0);
select is(tests.first_listed(), 30, 'a caption changed at T: listed when it is 30 s old');
select tests.act_as_service();
select ok(tests.listed(30) and not tests.listed(29) and tests.listed(86400 * 18), 'as the worker, and for as long as no release takes it');
select tests.act_as_owner();
select tests.file('a701', 4, 40, 0);
select is(tests.first_listed(), 70, 'changed again at 40 s: 30 s after that, not after the first');
select tests.file('a701', 2, 0, 0), tests.file('a705', 2, 25, 25);
select is(tests.first_listed(), 55, 'another file changed at 25 s: the quiet period is the tenant''s, over all of it');

-- The maximum wait, under a change every 10 s that never stops.
create function tests.first_listed_under_changes(p_every int) returns int
language plpgsql
set search_path = ''
as $$
begin
  for s in 0..600 loop
    if s % p_every = 0 then
      perform tests.file('a701', 2 + s / p_every, s, 0);
    end if;
    if tests.listed(s) then
      return s;
    end if;
  end loop;
  return null;
end;
$$;
select tests.fresh();
select is(tests.first_listed_under_changes(10), 120, 'a change every 10 s: listed when the first of them has waited 120 s');
-- It counts from the oldest mark, whichever file or order holds it.
select tests.fresh();
select tests.file('a701', 2, 100, 100);
insert into cms.type_orders (tenant_id, type, version, changed_at, pending_since) values (tests.tenant('labak'), 'news', 2, tests.at(5), tests.at(5));
select is(tests.first_listed(), 125, 'an order changed at 5 s and a file at 100 s: the oldest has waited 120 s at 125 s');

-- The minimum interval.
select tests.fresh();
select tests.release(tests.tenant('labak'), 2, 'delivered', 0, tests.versions('a701', 1));
select tests.file('a701', 2, 1, 1);
delete from cms.releases where tenant_id = tests.tenant('labak') and number = 1;
select is((select s from generate_series(0, 600) s where tests.listed(s) order by s limit 1), 60,
  'a change just after a release began: quiet at 31 s, listed when that release is 60 s old');
select tests.fresh();
select tests.file('a701', 2, 0, 0);
select tests.release(tests.tenant('labak'), 2, 'building', 20);
select is(tests.first_listed(), 80, 'a release building since 20 s: not before it is 60 s old');
-- It holds back this reason only.
select tests.act_as_owner();
select tests.request('c701', 'publish', 10);
select is(tests.first_listed(), 0, 'a committed request is listed at once all the same');
delete from cms.publish_requests where entry_id = tests.k('c701');

-- The numbers are the caller's.
select tests.fresh();
select tests.file('a701', 2, 0, 0);
select results_eq($$ select (select min(s) from generate_series(0, 300) s where exists (select 1 from api.worker_tenants_to_release_v3(tests.at(s), q, w, i)))
                     from (values (1, interval '5 s', interval '200 s', interval '0'), (2, interval '200 s', interval '50 s', interval '0'),
                                  (3, interval '0', interval '0', interval '3700 s')) as v (n, q, w, i) order by n $$,
  $$ values (5), (50), (100) $$, 'quiet period, maximum wait and minimum interval are what the caller passes');

-- A delivered release that read the change takes it, whether or not it has settled the mark.
select tests.fresh();
select tests.file('a701', 2, 0, 0);
insert into cms.type_orders (tenant_id, type, version, changed_at, pending_since) values (tests.tenant('labak'), 'news', 2, tests.at(0), tests.at(0));
select tests.release(tests.tenant('labak'), 2, 'delivered', 10, jsonb_build_object('assets', tests.versions('a701', 2), 'order', '{"news": 2}'::jsonb));
select is(tests.first_listed(), null, 'a publish that built first read both changes: no second release follows, the marks still set');
-- A change that committed during that build is above what it read.
select tests.file('a701', 3, 12, 0);
select is(tests.first_listed(), 70, 'a file changed during that build, at 12 s: listed again, 60 s after that release began');
select tests.file('a701', 3, 5, 5);
select is(tests.first_listed(), 70, 'one made before that build began and committed after it had read: no margin is needed to find it');
select tests.file('a701', 2, 0, 0);
update cms.type_orders set version = 3, changed_at = tests.at(12) where tenant_id = tests.tenant('labak');
select is(tests.first_listed(), 70, 'an order changed during that build: the same');

-- Nothing recorded reads as unknown, so as below.
select tests.fresh();
select tests.file('a701', 1, 0, 0);
select is(tests.first_listed(), null, 'a version the release recorded is not pending, whatever its mark says');
update cms.releases set inputs = null where tenant_id = tests.tenant('labak');
select is(tests.first_listed(), 30, 'a latest release that recorded nothing (before stage 1, or a restored one): pending');
update cms.releases set inputs = '{"assets": {}, "order": {}}' where tenant_id = tests.tenant('labak');
select is(tests.first_listed(), 30, 'a file the release did not record: pending');
select tests.file('a701', 7, 0, null);
update cms.releases set inputs = null where tenant_id = tests.tenant('labak');
select is(tests.first_listed(), null, 'a file with no pending mark: nothing is waiting');
delete from cms.releases where tenant_id = tests.tenant('labak');
select tests.file('a701', 2, 0, 0);
select is(tests.first_listed(), 30, 'a tenant with no release at all: pending, and no interval to wait for');

-- What a release tried and left out: its entry has its own alert, and the same version never lists again.
select tests.fresh();
select tests.file('a701', 2, 0, 0);
select tests.release(tests.tenant('labak'), 2, 'delivered', 30, jsonb_build_object('assets', '{}'::jsonb, 'left_out', tests.versions('a701', 2), 'order', '{"news": 1}'::jsonb));
select ok(tests.first_listed() is null and not tests.listed(86400), 'a version the latest release left out (an entry in fallback) does not list the tenant again');
select is((select a.details_version > coalesce((r.inputs -> 'assets' ->> a.id::text)::int, 0) and a.details_pending_since is not null
           from cms.assets a, cms.releases r where a.id = tests.k('a701') and r.tenant_id = a.tenant_id and r.number = 2), true,
  'though it is still pending: no release delivered it');
-- The trigger keeps the first mark, so this change has waited p_max_wait already.
select tests.file('a701', 3, 200, 0);
select ok(tests.listed(200), 'a later change of the same file is tried, at once: its mark is old');

-- What never lists a tenant.
select tests.fresh();
select tests.file('a702', 2, 0, 0), tests.file('a703', 2, 0, 0), tests.file('a704', 2, 0, 0), tests.file('a751', 2, 0, 0);
update cms.releases set inputs = null where tenant_id in (tests.tenant('labak'), tests.tenant('demo'));
select ok(tests.first_listed() is null and not tests.listed(86400 * 30),
  'a file used only by a draft, by an entry in the trash, or by an older revision never lists the tenant, however long it waits');
select ok(not tests.listed(60, 'demo') and not tests.listed(86400, 'demo'), 'nor another tenant''s file, whose own switch is off');
update cms.entries set archived_at = null where id = tests.k('c703');
select is(tests.first_listed(), 30, '(out of the trash, its file does)');
update cms.entries set archived_at = tests.at(-3600) where id = tests.k('c703');
select tests.fresh();
select tests.file('a701', 2, 0, 0);
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select is(tests.first_listed(), null, 'a suspended tenant is not listed');
update cms.tenants set status = 'active' where id = tests.tenant('labak');
delete from cms.feature_switches;
select is(tests.first_listed(), null, 'nor one whose switch is off');
insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', tests.tenant('labak'));

-- A failed build: its record counts for nothing, and the change is built on its schedule.
select tests.fresh();
select tests.file('a701', 2, 0, 0);
select tests.release(tests.tenant('labak'), 2, 'failed', 30, jsonb_build_object('assets', tests.versions('a701', 2), 'order', '{"news": 1}'::jsonb), '{}', 300);
select is(tests.first_listed(), 300, 'after a failed build that had read the change: again when its next attempt is due');
update cms.releases set next_attempt_at = null where tenant_id = tests.tenant('labak') and number = 2;
select ok(not tests.listed(86400), 'and not again once its retries are exhausted');
select tests.file('a701', 3, 45, 0);
select is(tests.first_listed(), 90, 'a change made after that build began is built despite the schedule: quiet at 75 s, and 60 s after that build began');
select tests.file('a701', 2, 30, 0);
select ok(not tests.listed(86400), 'a change no later than that build''s start is not new');

-- A move is found by its order version alone, and is one row; the release that reads the version ends it.
select tests.fresh();
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.move_entry(tests.k('c701'), tests.k('c704'), 'after') $$, 'an editor moves a published entry');
select tests.act_as_owner();
update cms.type_orders set version = 2, changed_at = tests.at(0), pending_since = tests.at(0) where tenant_id = tests.tenant('labak');
select is((select count(*)::int from tests.v3(60) where tenant_id = tests.tenant('labak')), 1, 'a switched tenant''s move: one row');
select is(tests.first_listed(), 30, 'after the same 30 s');
delete from cms.audit_log where action = 'entry.moved';
select is(tests.first_listed(), 30, 'with no move in the audit log, the same: the audit log is not read');
select tests.release(tests.tenant('labak'), 2, 'delivered', 31, '{"assets": {}, "order": {"news": 2}}');
select is(tests.first_listed(), null, 'and the release that read the version ends it');

select * from finish();
rollback;
