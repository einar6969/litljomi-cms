-- supabase/tests/database/148_history_on_site.test.sql
-- When a version was on the site (20261230112000_history_on_site.sql; TM-09, decision 111.3): the keys
-- `seen_at`, `seen_own` and `held` of api.entry_history. Every other key is 141's, which runs against the same function.
--   1. The definition is as it was: SECURITY INVOKER, stable, authenticated only.
--   2. `seen_at` of a publication: the earliest confirmation, by the very rules of `confirmed_at`.
--   3. `seen_at` of a withdrawal: its own request's, by the same rules; `confirmed_at` stays null.
--   4. `held`: what a release between this publication and the entry's next step recorded.
--   5. `seen_own`: that first confirmation is the item's own request's, within five minutes of its delivery. Read
--      with the version before it, in the sequences where that version's end is not proven.
--   6. Isolation: nobody but a member reads any of it.
--
-- Fixtures: 141's. Request n is e9nn at minute 10n, its version d9nn and its release b9nn (number 10n here),
-- delivered half a minute later and confirmed at 10n + 1 on the one active site. Entry c901 has 1 to 7, of
-- which 5 is a withdrawal; 2 repeats 1. A release of nobody's request is b930.
begin;
\ir _helpers.sql
select no_plan();

create function tests.k(p_key text) returns uuid language sql immutable set search_path = ''
as $$ select ('00000000-0000-4000-8000-00000000' || p_key)::uuid $$;
create function tests.short(p_id text) returns text language sql immutable set search_path = ''
as $$ select pg_catalog.right(p_id, 4) $$;
create function tests.m(p_minutes numeric) returns timestamptz language sql immutable set search_path = ''
as $$ select timestamptz '2026-12-01 12:00:00+00' + p_minutes * interval '1 minute' $$;

create function tests.nn(p_prefix text, p_n int) returns uuid language sql immutable set search_path = ''
as $$ select tests.k(p_prefix || '9' || pg_catalog.lpad(p_n::text, 2, '0')) $$;

select tests.seed();
alter table cms.publish_requests disable trigger user;
alter table cms.drafts disable trigger user;
alter table cms.activity disable trigger user;

create function tests.request(p_n int, p_entry text, p_action text, p_rev text, p_status text default 'committed') returns void
language sql set search_path = '' as $$
  insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at)
  select tests.nn('b', p_n), tests.tenant('labak'), p_n * 10, 'delivered', 'x', tests.m(p_n * 10 + 0.2), tests.m(p_n * 10 + 0.5) where p_status = 'committed';
  insert into cms.publish_requests (id, tenant_id, entry_id, action, requested_by, requested_at, status, revision_id, release_id)
  values (tests.nn('e', p_n), tests.tenant('labak'), tests.k(p_entry), p_action, tests.persona('editor_labak'), tests.m(p_n * 10), p_status,
          case when p_status = 'committed' then tests.k(p_rev) end, case when p_status = 'committed' then tests.nn('b', p_n) end);
  insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at)
  select tests.nn('b', p_n), s.id, s.tenant_id, 'ok', 1, tests.m(p_n * 10 + 0.5), 'ok', tests.m(p_n * 10 + 1)
  from cms.sites s where p_status = 'committed' and s.tenant_id = tests.tenant('labak') and s.active;
$$;
create function tests.revise(p_rev text, p_entry text, p_version int, p_data jsonb, p_schema int, p_minutes numeric) returns void
language sql set search_path = '' as $$
  insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by, committed_at)
  values (tests.k(p_rev), tests.tenant('labak'), tests.k(p_entry), p_version, p_schema, p_data, 'T' || p_rev, tests.persona('editor_labak'), tests.m(p_minutes))
$$;

insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
values (tests.k('5c01'), tests.tenant('labak'), 'https://a.example.is', 'https://a.example.is/api', gen_random_uuid(), true),
       (tests.k('5c02'), tests.tenant('labak'), 'https://b.example.is', 'https://b.example.is/api', gen_random_uuid(), false);
insert into cms.entries (id, tenant_id, type, created_by)
select tests.k(k), tests.tenant(t), ty, tests.persona(p)
from (values ('c901', 'labak', 'news', 'editor_labak'), ('c902', 'labak', 'page', 'editor_labak'), ('c903', 'labak', 'news', 'editor_labak'),
             ('c904', 'labak', 'news', 'editor_labak'), ('c951', 'demo', 'news', 'editor_demo')) as v (k, t, ty, p);
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by, updated_at, version)
select e.id, e.tenant_id, 1, '{}', 'Draft', e.created_by, tests.m(200), 12 from cms.entries e where e.id::text like '%c9__';

select tests.revise('d901', 'c901', 1, '{"a": 1, "b": 1}', 1, 10.1);
select tests.revise('d902', 'c901', 2, '{"b": 1, "a": 1}', 1, 20.1);
select tests.revise('d903', 'c901', 3, '{"a": 2, "b": 1, "c": 1}', 1, 30.1);
select tests.revise('d904', 'c901', 5, '{"a": 1, "b": 1}', 1, 40.1);
select tests.revise('d906', 'c901', 6, '{"a": 1, "b": 1}', 1, 60.1);
select tests.revise('d907', 'c901', 8, '{"a": 1, "b": 1}', 2, 70.1);
select tests.request(1, 'c901', 'publish', 'd901');
select tests.request(2, 'c901', 'publish', 'd902');
select tests.request(3, 'c901', 'publish', 'd903');
select tests.request(4, 'c901', 'publish', 'd904');
select tests.request(5, 'c901', 'unpublish', null);
select tests.request(6, 'c901', 'publish', 'd906');
select tests.request(7, 'c901', 'publish', 'd907');
select tests.request(8, 'c901', 'publish', null, 'failed_validation');
select tests.request(9, 'c901', 'publish', null, 'superseded');
update cms.entries set published_rev_id = tests.k('d907'), published_draft_version = 8, first_published_at = tests.m(10.1) where id = tests.k('c901');
insert into cms.activity (tenant_id, at, actor_id, kind, entry_id, entry_type, ref) values
  (tests.tenant('labak'), tests.m(35), tests.persona('editor_labak'), 'draft.restored', tests.k('c901'), 'news', jsonb_build_object('revision_id', tests.k('d901'), 'draft_version', 5)),
  (tests.tenant('labak'), tests.m(65), tests.persona('editor_labak'), 'draft.restored', tests.k('c901'), 'news', jsonb_build_object('revision_id', tests.k('d903'), 'draft_version', 7));

create function tests.item(p_key text, p_field text, p_entry text default 'c901') returns text
language sql set search_path = '' as $$
  select i ->> p_field from pg_catalog.jsonb_array_elements(api.entry_history(tests.tenant('labak'), tests.k(p_entry)) -> 'items') as i where tests.short(i ->> 'id') = p_key
$$;
-- A time of an item, in minutes after tests.m(0); '-' without one.
create function tests.seen(p_key text, p_field text default 'seen_at') returns text
language sql set search_path = '' as $$
  select coalesce(pg_catalog.round(pg_catalog.date_part('epoch', tests.item(p_key, p_field)::timestamptz - tests.m(0))::numeric / 60, 1)::text, '-')
$$;
-- A release of nobody's request for the entry, by its number, with what it recorded.
create function tests.release(p_number int, p_error jsonb default null, p_status text default 'delivered') returns void
language sql set search_path = '' as $$
  insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at, error)
  values (tests.k('b930'), tests.tenant('labak'), p_number, p_status, 'x', tests.m(300), case when p_status = 'delivered' then tests.m(300) end, p_error)
$$;
create function tests.records(p_key text, p_entry text default 'c901') returns jsonb
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(p_key, pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('entryId', tests.k(p_entry))))
$$;
grant execute on all functions in schema tests to authenticated;
create function tests.given(p_sql text, p_query text) returns text
language plpgsql set search_path = '' as $$
declare v text;
begin
  execute p_sql;
  perform tests.act_as(tests.persona('editor_labak'));
  execute 'select (' || p_query || ')::text' into v;
  raise exception using errcode = 'ZZ001', message = coalesce(v, 'null');
exception when sqlstate 'ZZ001' then
  return sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- 1. The definition.
select is((select count(*)::int from pg_proc p where p.pronamespace = 'api'::regnamespace and p.proname = 'entry_history'), 1, 'one function, not an overload beside the old one');
select ok((select not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=""'] from pg_proc p
           where p.oid = 'api.entry_history(uuid, uuid, timestamptz, uuid, int)'::regprocedure), 'SECURITY INVOKER, stable, search_path = ''''');
select set_eq($$ select a.grantee::regrole::text from pg_proc p, aclexplode(p.proacl) a where p.oid = 'api.entry_history(uuid, uuid, timestamptz, uuid, int)'::regprocedure $$,
  array['postgres', 'authenticated'], 'executable by authenticated only');

-- 2. A publication.
select is(tests.given('select 1', $$tests.seen('e903')$$), '31.0', 'confirmed once: seen_at is that time');
select is(tests.given('select 1', $$select string_agg(tests.seen(k) || '=' || tests.seen(k, 'confirmed_at'), ' ' order by k) from unnest(array['e901', 'e902', 'e903', 'e904', 'e906', 'e907']) k$$),
  '11.0=11.0 21.0=21.0 31.0=31.0 41.0=41.0 61.0=61.0 71.0=71.0', 'and confirmed_at''s, for every publication not sent again');
select is(tests.given($$select tests.request(10, 'c901', 'redeliver', 'd907')$$, $$tests.seen('e907') || ' ' || tests.seen('e907', 'confirmed_at')$$), '71.0 101.0', 'sent again: the earliest beside the latest');
select is(tests.given($$update cms.site_deliveries set live_status = 'not_confirmed' where release_id = tests.k('b907'); select tests.request(10, 'c901', 'redeliver', 'd907')$$, $$tests.seen('e907')$$), '101.0',
  'its own delivery not confirmed: the send again is the first evidence there is');
select is(tests.given(c.sql, $$tests.seen('e903') || tests.seen('e903', 'confirmed_at')$$), '--', 'no evidence, no time: ' || c.label)
from (values
  ($$update cms.site_deliveries set live_status = 'not_confirmed' where release_id = tests.k('b903')$$, 'not confirmed'),
  ($$update cms.releases set error = tests.records('nothingChecked') where id = tests.k('b903')$$, 'no page checked'),
  ($$update cms.releases set error = tests.records('fallback') where id = tests.k('b903')$$, 'served from an older version'),
  ($$update cms.sites set active = true where id = tests.k('5c02')$$, 'an active site it was not delivered to'),
  ($$update cms.site_deliveries set live_confirmed_at = tests.m(41) where release_id = tests.k('b903')$$, 'confirmed after the next publication''s release began'),
  ($$update cms.publish_requests set release_id = null where id = tests.k('e903')$$, 'in no release yet')) as c (sql, label);

-- 3. A withdrawal.
select is(tests.given('select 1', $$tests.seen('e905') || ' ' || coalesce(tests.item('e905', 'confirmed_at'), 'null') || ' ' || coalesce(tests.item('e905', 'held'), 'null')$$), '51.0 null null',
  'when it was seen to be carried out; confirmed_at stays null, and held says nothing of it');
select is(tests.given(c.sql, $$tests.seen('e905')$$), '-', 'a withdrawal without evidence has no time: ' || c.label)
from (values
  ($$update cms.site_deliveries set live_status = 'not_confirmed', last_error = '{"withdrawals": []}' where release_id = tests.k('b905')$$, 'not confirmed'),
  ($$update cms.releases set error = tests.records('nothingChecked') where id = tests.k('b905')$$, 'no page checked'),
  ($$update cms.site_deliveries set live_confirmed_at = tests.m(61) where release_id = tests.k('b905')$$, 'confirmed after the next publication''s release began'),
  ($$update cms.releases set status = 'failed', next_attempt_at = null where id = tests.k('b905')$$, 'its release failed')) as c (sql, label);
select is(tests.given($$update cms.site_deliveries set live_status = 'not_confirmed' where release_id = tests.k('b905')$$, $$tests.seen('e904')$$), '41.0', 'the version before it keeps its own time');

-- 4. Held. Publication 3 (release 30) is followed by 4 (release 40), the last, 7 (release 70), by nothing.
select is(tests.given('select 1', $$select string_agg(tests.item(k, 'held'), ' ' order by k) from unnest(array['e901', 'e902', 'e903', 'e904', 'e906', 'e907']) k$$), 'true true true true true true', 'nothing recorded against any of them');
select is(tests.given(c.sql, $$tests.item('e903', 'held')$$), c.held, c.label)
from (values
  ($$select tests.release(35, tests.records('omitted'))$$, 'false', 'left out by a release before the next publication'),
  ($$update cms.releases set error = tests.records('omitted') where id = tests.k('b903')$$, 'false', 'left out by its own release'),
  ($$select tests.release(35, tests.records('fallback'))$$, 'false', 'served from an older version by one'),
  ($$select tests.release(35); insert into cms.release_changes (tenant_id, release_id, entry_id, change) values (tests.tenant('labak'), tests.k('b930'), tests.k('c901'), 'removed')$$, 'false', 'removed by one'),
  ($$select tests.release(35); insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash) values (tests.tenant('labak'), tests.k('b930'), tests.k('c901'), 'changed', 'h')$$, 'true', 'changed by one (a caption, say): the version is still there'),
  ($$select tests.release(35, tests.records('omitted', 'c902'))$$, 'true', 'another entry left out says nothing of this one'),
  ($$select tests.release(35, tests.records('omitted'), 'failed')$$, 'true', 'a release that was never delivered changed nothing'),
  ($$select tests.release(45, tests.records('omitted'))$$, 'true', 'one after the next publication is not this version''s'),
  ($$select tests.release(25, tests.records('omitted'))$$, 'true', 'nor is one before its own'),
  ($$update cms.publish_requests set release_id = null where id = tests.k('e903')$$, 'null', 'in no release yet: nothing is known')) as c (sql, held, label);
select is(tests.given($$select tests.release(95, tests.records('omitted'))$$, $$tests.item('e907', 'held') || ' ' || tests.item('e906', 'held')$$), 'false true', 'the last publication is held to every release since, the one before it only to its own');
select is(tests.given($$select tests.release(47, tests.records('omitted'))$$, $$tests.item('e904', 'held')$$), 'false', 'before a withdrawal too');
select is(tests.given($$update cms.publish_requests set release_id = null where id = tests.k('e904'); select tests.release(95, tests.records('omitted'))$$, $$tests.item('e903', 'held')$$), 'false',
  'while the next publication is in no release, every release since counts');

-- 5. Seen by its own request, promptly. Publication 3 is A, and 4 is B, delivered at 40.5. `tests.last_is_b` takes
-- away what came after B, so that a send again at 100 can be of it.
create function tests.last_is_b() returns void language sql set search_path = '' as $$
  update cms.entries set published_rev_id = tests.k('d904'), published_draft_version = 5 where id = tests.k('c901');
  delete from cms.site_deliveries where release_id in (tests.k('b905'), tests.k('b906'), tests.k('b907'));
  delete from cms.publish_requests where id in (tests.k('e905'), tests.k('e906'), tests.k('e907'));
  delete from cms.releases where id in (tests.k('b905'), tests.k('b906'), tests.k('b907'));
$$;
select is(tests.given('select 1', $$select string_agg(tests.item(k, 'seen_own'), ' ' order by k) from unnest(array['e901', 'e902', 'e903', 'e904', 'e905', 'e906', 'e907']) k$$), 'true true true true true true true',
  'every one confirmed by its own request at once, the withdrawal included');
select is(tests.given(c.sql, $$concat_ws(' ', 'A', tests.seen('e903'), tests.item('e903', 'held'), 'B', tests.seen('e904'), tests.item('e904', 'seen_own'))$$), c.answer, c.label)
from (values
  ('select 1', 'A 31.0 true B 41.0 true', 'A seen and held, and B seen by its own request: A''s end is known'),
  ($$select tests.last_is_b(); update cms.site_deliveries set live_status = 'not_confirmed' where release_id = tests.k('b904'); select tests.request(10, 'c901', 'redeliver', 'd904')$$,
   'A 31.0 true B 101.0 false', 'B not confirmed until it was sent again later: only that it had come by then'),
  ($$update cms.site_deliveries set live_confirmed_at = tests.m(46) where release_id = tests.k('b904')$$, 'A 31.0 true B 46.0 false', 'B confirmed by a retry, more than five minutes after its delivery'),
  ($$update cms.site_deliveries set live_confirmed_at = tests.m(45.5) where release_id = tests.k('b904')$$, 'A 31.0 true B 45.5 true', 'at five minutes it is still prompt'),
  ($$select tests.last_is_b(); update cms.releases set error = tests.records('omitted') where id = tests.k('b904'); select tests.request(10, 'c901', 'redeliver', 'd904')$$,
   'A 31.0 true B 101.0 false', 'B left out of its own release and sent again later: A''s held says nothing of the time between'),
  ($$update cms.releases set error = tests.records('fallback') where id = tests.k('b904')$$, 'A 31.0 true B - false', 'B''s release served its older version'),
  ($$update cms.site_deliveries set live_status = 'not_confirmed' where release_id = tests.k('b904')$$, 'A 31.0 true B - false', 'B never seen')) as c (sql, answer, label);
select is(tests.given($$select tests.request(10, 'c901', 'redeliver', 'd907')$$, $$tests.item('e907', 'seen_own')$$), 'true', 'sent again after its own prompt confirmation: that one still stands');
select is(tests.given($$update cms.site_deliveries set live_confirmed_at = tests.m(56) where release_id = tests.k('b905')$$, $$tests.seen('e905') || ' ' || tests.item('e905', 'seen_own')$$), '56.0 false', 'a withdrawal seen to be carried out later than that proves no end either');

-- 6. Isolation, as 141 has it for the whole answer.
select tests.act_as(tests.persona('editor_demo'));
select is(api.entry_history(tests.tenant('labak'), tests.k('c901')), null, 'another tenant''s editor reads nothing');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is(api.entry_history(tests.tenant('labak'), tests.k('c901')), null, 'nor a platform admin at aal2');
select tests.act_as_owner();

select * from finish();
rollback;
