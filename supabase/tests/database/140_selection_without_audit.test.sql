-- supabase/tests/database/140_selection_without_audit.test.sql
-- The selection stops reading the audit log (20261227110000_selection_without_audit.sql; decision 107,
-- points 5 and 7; decision 109, point 3; docs/plans/publishing-architecture.md, section 6, "Cleanup"):
-- api.worker_tenants_to_release_v3(p_now, p_quiet, p_max_wait, p_min_interval) is v2 less the audit
-- log's rule for moves.
--   1. The definition, its grants and its arguments.
--   2. Over every listing reason of 131_auto_releases, at every clock and with every switch: v3 lists
--      what v2 lists, except a move that only the audit log names; without those, row for row.
--   3. The rules of shared state (131's part 4): v3 lists what v2 lists in each case.
--   4. A move: with the switch off it waits for the next release; with it on, it is listed by its
--      order version, after the quiet period, until a release has read that version.
--   5. It runs for service_role with the grant on the audit log revoked (so it reads none of it).
--
-- Every time is an offset in seconds from T = now(). The triggers that own a file's and an order's
-- versions take the wall clock, so the tests write those times themselves (the file trigger is off,
-- as in 131).
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx):
--   part 2   tenants 7001 to 7016, 131's, one per listing reason (the list is at the inserts)
--   part 3   labak entry c701 (published, d701, uses a701; its older revision d700 uses a704), c702
--            (never published, its draft uses a702), c703 (published and in the trash, uses a703),
--            c704 (published, uses a705); demo entry c751 (published, uses a751)
begin;
\ir _helpers.sql
select plan(41);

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
-- Each selection at T + p_seconds with the sweep's own three numbers.
create function tests.v2(p_seconds int)
returns table (tenant_id uuid, unconfirmed_release_id uuid, unconfirmed_release_number int, unconfirmed_site_ids uuid[])
language sql
set search_path = ''
as $$
  select * from api.worker_tenants_to_release_v2(tests.at(p_seconds), interval '30 seconds', interval '120 seconds', interval '60 seconds')
$$;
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
-- Tenants by their names' last two characters (`jafn-03` is 03), as one string.
create function tests.names(p_ids uuid[]) returns text
language sql
set search_path = ''
as $$ select coalesce(pg_catalog.string_agg(right(t.slug, 2), ' ' order by t.slug), '') from cms.tenants t where t.id = any (p_ids) $$;
-- The rows one selection lists and the other doesn't, over a range of clocks, each with its tenant.
-- Empty: they list the same rows. p_in_place compares each row with its place in the list too, and
-- also the two with no intervals at all.
create function tests.differences(p_clocks int[] default null, p_in_place boolean default false)
returns table (seconds int, side text, tenant text)
language sql
set search_path = ''
as $$
  with clocks as (
    select s from unnest(coalesce(p_clocks,
      array[-60, 0, 9, 10, 29, 30, 31, 45, 60, 69, 70, 71, 119, 120, 121, 300, 3540, 3599, 3600, 3601, 7200, 86400])) as s
  ),
  v2 as (
    select s, t.tenant_id, case when p_in_place then (row_number() over (partition by s), t)::text else t::text end as listed
    from clocks, lateral tests.v2(s) as t
  ),
  v3 as (
    select s, t.tenant_id, case when p_in_place then (row_number() over (partition by s), t)::text else t::text end as listed
    from clocks, lateral tests.v3(s) as t
  ),
  v2_zero as (
    select s, t.tenant_id, (row_number() over (partition by s), t)::text as listed
    from clocks, lateral api.worker_tenants_to_release_v2(tests.at(s), interval '0', interval '0', interval '0') as t where p_in_place
  ),
  v3_zero as (
    select s, t.tenant_id, (row_number() over (partition by s), t)::text as listed
    from clocks, lateral api.worker_tenants_to_release_v3(tests.at(s), interval '0', interval '0', interval '0') as t where p_in_place
  ),
  d as (
    (select s, 'v2 only' as side, tenant_id from (select * from v2 except all select * from v3) as x)
    union all (select s, 'v3 only', tenant_id from (select * from v3 except all select * from v2) as x)
    union all (select s, 'v2 only, with no intervals', tenant_id from (select * from v2_zero except all select * from v3_zero) as x)
    union all (select s, 'v3 only, with no intervals', tenant_id from (select * from v3_zero except all select * from v2_zero) as x)
  )
  select d.s, d.side, right(t.slug, 2) from d join cms.tenants t on t.id = d.tenant_id
$$;
grant execute on function tests.k(text), tests.outcome(text), tests.at(int), tests.v2(int), tests.v3(int), tests.listed(int, text),
  tests.names(uuid[]), tests.differences(int[], boolean)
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
  pg_catalog.pg_get_function_result('api.worker_tenants_to_release_v2(timestamptz, interval, interval, interval)'::regprocedure),
  'it returns what v2 returns');
select is(pg_catalog.pg_get_function_arguments('api.worker_tenants_to_release_v3(timestamptz, interval, interval, interval)'::regprocedure),
  pg_catalog.pg_get_function_arguments('api.worker_tenants_to_release_v2(timestamptz, interval, interval, interval)'::regprocedure),
  'with v2''s arguments');
select ok((select p.prosrc not like '%audit_log%' from pg_proc p
           where p.oid = 'api.worker_tenants_to_release_v3(timestamptz, interval, interval, interval)'::regprocedure),
  'its statement names no audit log (part 5 runs it without the grant)');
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
-- 2. Every listing reason. One tenant per reason, as in 131 (the last two digits are the same in its
-- tenant, 70nn, its published entry, 71nn, that entry's revision, 72nn, and its file, 73nn):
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
-- The moves: recorded at T in the audit log, and in the types' order versions (at T too: their trigger
-- takes the wall clock, a little after T).
update cms.entries set order_key = 1 where id in (tests.k('7103'), tests.k('7104'), tests.k('7112'));
update cms.type_orders set changed_at = tests.at(0), pending_since = tests.at(0) where tenant_id in (tests.k('7003'), tests.k('7004'), tests.k('7012'));
select tests.file('7315', 2, 0, 0), tests.file('7316', 2, 0, 0);
update cms.tenants set status = 'suspended' where id = tests.k('7013');

select tests.act_as_service();
select is_empty($$ select 1 from cms.feature_switches $$, 'no switch is on');
select is((select count(*)::int from cms.audit_log a join cms.tenants t on t.id = a.tenant_id
           where t.slug like 'jafn-%' and a.action in ('entry.moved', 'system.entry.moved')), 3,
  'the three moves are in the audit log');
select is(tests.names(array(select tenant_id from tests.v2(30))), '02 03 04 05 06 11 12 14',
  'the fixtures are not vacuous: v2 at T + 30 s lists the requests, the withdrawals and the three moves');
select is(tests.names(array(select tenant_id from tests.v3(30))), '02 05 06 11 14', 'and v3 the same, less the moves');

-- No switch.
select is((select string_agg(distinct side || ': ' || tenant, ', ') from tests.differences()), 'v2 only: 03, v2 only: 04, v2 only: 12',
  'with no switch row, v3 lists every row v2 lists at every clock, except the three moves that only the audit log names');
select is_empty($$ select 1 from tests.v3(86400 * 30) where tenant_id in (tests.k('7003'), tests.k('7004'), tests.k('7012')) $$,
  'which wait for the tenant''s next release, however long');

-- housekeeping_off, where retention_expiry is on.
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('housekeeping_off', tests.k('7005')), ('retention_expiry', tests.k('7005'));
select tests.act_as_service();
select is((select string_agg(distinct side || ': ' || tenant, ', ') from tests.differences()), 'v2 only: 03, v2 only: 04, v2 only: 12',
  'housekeeping_off for tenant 05: the same, the moves alone differ');
select tests.act_as_owner();
update cms.feature_switches set tenant_id = null;
select tests.act_as_service();
select is((select string_agg(distinct side || ': ' || tenant, ', ') from tests.differences()), 'v2 only: 03, v2 only: 04, v2 only: 12',
  'and for all: the same');

-- shared_releases for all: a move is listed by its order version.
select tests.act_as_owner();
delete from cms.feature_switches;
insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', null);
select tests.act_as_service();
select is(tests.names(array(select tenant_id from tests.v3(30))), '02 03 05 06 11 12 14 15 16',
  'with shared_releases for all, v3 at T + 30 s lists 03 and 12 for their moves (12 despite its failed build), and the two files');
select is_empty($$ select * from tests.differences() where side <> 'v2 only' or tenant <> '04' or seconds not between 30 and 69 $$,
  'every other row v2 lists, at every clock, v3 lists too, and nothing more; the one v2 lists alone is 04 before its release is 60 s old');
select is((select min(s) from generate_series(0, 600) as s where exists (select 1 from tests.v3(s) where tenant_id = tests.k('7004'))), 70,
  '04, whose move came 10 s before a release that recorded no order: listed when that release is 60 s old (v2''s margin listed it at 30 s)');

-- Without the audit log's moves, v3 and v2 are the same function: row for row, in place, at every clock.
select tests.act_as_owner();
delete from cms.audit_log a using cms.tenants t where t.id = a.tenant_id and t.slug like 'jafn-%' and a.action in ('entry.moved', 'system.entry.moved');
delete from cms.feature_switches;
select tests.act_as_service();
select is_empty($$ select * from tests.differences(null, true) $$,
  'no switch, and no move in the audit log: v3 lists exactly what v2 lists, row for row, whatever the intervals');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', tests.k('7015'));
select tests.act_as_service();
select is_empty($$ select * from tests.differences(null, true) $$, 'the same with shared_releases for one tenant');
select tests.act_as_owner();
update cms.feature_switches set tenant_id = null;
select tests.act_as_service();
select is_empty($$ select * from tests.differences(null, true) $$, 'and for all');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('housekeeping_off', null), ('retention_expiry', null);
select tests.act_as_service();
select is_empty($$ select * from tests.differences(null, true) $$, 'and with housekeeping off for all as well');
select tests.act_as_owner();
delete from cms.feature_switches;
update cms.tenants set status = 'suspended' where slug like 'jafn-%';

-- ---------------------------------------------------------------------------
-- 3. Shared state: 131's cases, v3 against v2. Clocks: every second to 130 s, every five to 600 s,
-- then an hour, a day and 18 days.
create function tests.same() returns table (seconds int, side text, tenant text)
language sql
set search_path = ''
as $$
  select * from tests.differences(array(select generate_series(0, 130) union all select generate_series(135, 600, 5)
                                        union all select unnest(array[3600, 86400, 86400 * 18])), true)
$$;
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
  delete from cms.publish_requests where tenant_id in (tests.tenant('labak'), tests.tenant('demo'));
  update cms.assets set details_version = 1, details_changed_at = null, details_pending_since = null
    where tenant_id in (tests.tenant('labak'), tests.tenant('demo'));
  select tests.release(t.id, 1, 'delivered', -3600, pg_catalog.jsonb_build_object(
           'assets', (select pg_catalog.jsonb_object_agg(a.id, 1) from cms.assets a where a.tenant_id = t.id), 'order', '{"news": 1}'::jsonb))
  from cms.tenants t where t.slug in ('labak', 'demo');
$$;

-- Each case is a state; the two must list the same at every clock.
select tests.fresh();
select tests.file('a701', 2, 0, 0), tests.file('a705', 4, 40, 25);
insert into cms.type_orders (tenant_id, type, version, changed_at, pending_since) values (tests.tenant('labak'), 'news', 2, tests.at(100), tests.at(5));
select is_empty($$ select * from tests.same() $$, 'the quiet period and the maximum wait: two files and an order, at their times');
select tests.fresh();
select tests.release(tests.tenant('labak'), 2, 'delivered', 0, tests.versions('a701', 1));
select tests.file('a701', 2, 1, 1);
delete from cms.releases where tenant_id = tests.tenant('labak') and number = 1;
select tests.release(tests.tenant('labak'), 3, 'building', 20);
select tests.request('c701', 'publish', 10);
select is_empty($$ select * from tests.same() $$, 'the minimum interval, a release building, and a request listed at once');
select tests.fresh();
select tests.file('a701', 3, 12, 0);
insert into cms.type_orders (tenant_id, type, version, changed_at, pending_since) values (tests.tenant('labak'), 'news', 3, tests.at(12), tests.at(0));
select tests.release(tests.tenant('labak'), 2, 'delivered', 10, jsonb_build_object('assets', tests.versions('a701', 2), 'order', '{"news": 2}'::jsonb));
select is_empty($$ select * from tests.same() $$, 'a release that read a version, and changes made during its build');
select tests.fresh();
select tests.file('a701', 2, 0, 0), tests.file('a705', 7, 0, null);
update cms.releases set inputs = null where tenant_id = tests.tenant('labak');
select is_empty($$ select * from tests.same() $$, 'a latest release that recorded nothing, and a file with no pending mark');
select tests.fresh();
select tests.file('a701', 2, 0, 0);
select tests.release(tests.tenant('labak'), 2, 'delivered', 30, jsonb_build_object('assets', '{}'::jsonb, 'left_out', tests.versions('a701', 2), 'order', '{"news": 1}'::jsonb));
select tests.file('a705', 2, 200, 0);
select is_empty($$ select * from tests.same() $$, 'a version a release left out, and a later change of another file with an old mark');
select tests.fresh();
select tests.file('a702', 2, 0, 0), tests.file('a703', 2, 0, 0), tests.file('a704', 2, 0, 0), tests.file('a751', 2, 0, 0);
update cms.releases set inputs = null where tenant_id in (tests.tenant('labak'), tests.tenant('demo'));
select is_empty($$ select * from tests.same() $$, 'files only a draft, the trash, an older revision or a tenant whose switch is off uses');
select tests.fresh();
select tests.file('a701', 3, 45, 0);
select tests.release(tests.tenant('labak'), 2, 'failed', 30, jsonb_build_object('assets', tests.versions('a701', 2), 'order', '{"news": 1}'::jsonb), '{}', 300);
select tests.release(tests.tenant('demo'), 2, 'failed', 30, null, '{}', null);
select is_empty($$ select * from tests.same() $$, 'a failed build: on its schedule, exhausted, and a change made after it began');
select tests.fresh();
select tests.file('a701', 2, 0, 0);
delete from cms.releases where tenant_id = tests.tenant('labak');
update cms.tenants set status = 'suspended' where id = tests.tenant('demo');
select is_empty($$ select * from tests.same() $$, 'a tenant with no release at all, and a suspended one');
update cms.tenants set status = 'active' where id = tests.tenant('demo');

-- ---------------------------------------------------------------------------
-- 4. A move, by an editor, of a published entry.
select tests.fresh();
delete from cms.feature_switches;
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.move_entry(tests.k('c701'), tests.k('c704'), 'after') $$, 'an editor moves a published entry');
select tests.act_as_owner();
-- Above the version 1 that fresh()'s release recorded, at T.
update cms.type_orders set version = 2, changed_at = tests.at(0), pending_since = tests.at(0) where tenant_id = tests.tenant('labak');
select tests.act_as_service();
select ok(exists (select 1 from tests.v2(30) where tenant_id = tests.tenant('labak')), '(v2 lists it from the audit log)');
select ok(not tests.listed(30) and not tests.listed(86400 * 30), 'with the switch off, v3 does not: the move waits for the next release');
select tests.act_as_owner();
select tests.request('c704', 'publish', 40);
select tests.act_as_service();
select ok(tests.listed(40), 'which the next publish starts, as it starts any release');
select tests.act_as_owner();
delete from cms.publish_requests where entry_id = tests.k('c704');
insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', tests.tenant('labak'));
select tests.act_as_service();
select is((select min(s) from generate_series(0, 600) as s where tests.listed(s)), 30,
  'with the switch on, listed by its order version once it is 30 s old');
select tests.act_as_owner();
select tests.release(tests.tenant('labak'), 2, 'delivered', 31,
                     jsonb_build_object('assets', (select jsonb_object_agg(a.id, 1) from cms.assets a where a.tenant_id = tests.tenant('labak')),
                                        'order', (select jsonb_object_agg(o.type, o.version) from cms.type_orders o where o.tenant_id = tests.tenant('labak'))));
select tests.act_as_service();
select ok(not tests.listed(300) and not tests.listed(86400), 'and no more once a delivered release has read that version');

-- ---------------------------------------------------------------------------
-- 5. Without the grant on the audit log. A move waits again, unread.
select tests.act_as_owner();
delete from cms.releases where tenant_id = tests.tenant('labak') and number = 2;
revoke select (tenant_id, action, target_id, at) on cms.audit_log from service_role;
select tests.act_as_service();
select ok(not has_column_privilege('service_role', 'cms.audit_log', 'tenant_id', 'select')
          and not has_column_privilege('service_role', 'cms.audit_log', 'action', 'select')
          and not has_column_privilege('service_role', 'cms.audit_log', 'target_id', 'select')
          and not has_column_privilege('service_role', 'cms.audit_log', 'at', 'select'),
  'service_role reads no column of the audit log now (revoked in this transaction)');
select throws_ok($$ select * from tests.v2(30) $$, '42501', null, 'v2, which reads it, is refused');
select is((select min(s) from generate_series(0, 600) as s where tests.listed(s)), 30,
  'v3 runs, and lists the switched tenant''s move as before');

select * from finish();
rollback;
