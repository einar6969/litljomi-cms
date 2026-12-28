-- supabase/tests/database/141_history_reads.test.sql
-- What the editor reads for „Fyrri útgáfur“ and „Virkni“ (20261228120000_history_reads.sql; decision 111):
-- api.entry_history and api.tenant_activity.
--   1. The definitions: SECURITY INVOKER, stable, search_path = '', executable by authenticated only.
--   2. The history: what each row says, its order, and what has no row.
--   3. Restorations: only one published as it was restored.
--   4. Pages: nothing skipped or repeated, a run of identical publications never cut.
--   5. The confirmation, rule by rule; the activity says the same for every publication.
--   6. The site's state: api.publication_status's own columns, and behind a refused request.
--   7. The activity: its events, order, types, pages.
--   8. Isolation: a member of another tenant, an outsider, a former member, a platform admin at aal2
--      (whom RLS lets read every tenant's requests, releases and deliveries) and anon read nothing.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx), tenant labak, times
-- are minutes after 2026-12-01 12:00 UTC (tests.m). Request n is e9nn at minute 10n, its version d9nn
-- and its release b9nn (number n), delivered half a minute later and confirmed at 10n + 1 on the one
-- active site, 5c01. Entry c901 has 1 to 7, 8 (refused) and 9 (superseded).
-- tests.given(sql, query) makes a change, reads as the member, and undoes the change.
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
  select tests.nn('b', p_n), tests.tenant('labak'), p_n, 'delivered', 'x', tests.m(p_n * 10 + 0.2), tests.m(p_n * 10 + 0.5) where p_status = 'committed';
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

-- The history as the caller reads it, a page at a time from the newest: each row's key and what `p_say` picks.
create function tests.pages(p_limit int, p_entry text default 'c901') returns text
language plpgsql set search_path = '' as $$
declare v_page jsonb; v_at timestamptz; v_id uuid; v_out text := ''; v_i int := 0;
begin
  loop
    v_page := api.entry_history(tests.tenant('labak'), tests.k(p_entry), v_at, v_id, p_limit);
    exit when v_page is null;
    v_out := v_out || (select pg_catalog.string_agg(tests.short(i ->> 'id'), ' ' order by o) from pg_catalog.jsonb_array_elements(v_page -> 'items') with ordinality as x (i, o)) || '|';
    exit when v_page -> 'next' = 'null'::jsonb or v_i > 20;
    v_at := v_page -> 'next' ->> 'at'; v_id := v_page -> 'next' ->> 'id'; v_i := v_i + 1;
  end loop;
  return v_out;
end $$;
create function tests.item(p_key text, p_field text, p_entry text default 'c901') returns text
language sql set search_path = '' as $$
  select i ->> p_field from pg_catalog.jsonb_array_elements(api.entry_history(tests.tenant('labak'), tests.k(p_entry)) -> 'items') as i where tests.short(i ->> 'id') = p_key
$$;
-- Whether the first site's columns equal the view's, for an entry whose newest request is committed.
create function tests.parity(p_entry text default 'c901') returns boolean
language sql set search_path = '' as $$
  select (api.entry_history(tests.tenant('labak'), tests.k(p_entry)) -> 'site') = (select pg_catalog.to_jsonb(p) from api.publication_status p where p.entry_id = tests.k(p_entry))
$$;
-- Whether the two functions give every publication the same confirmation; false when there is none to compare.
create function tests.agree() returns boolean
language sql set search_path = '' as $$
  select pg_catalog.count(*) > 0 and pg_catalog.bool_and((i ->> 'confirmed_at')::timestamptz is not distinct from a.confirmed_at)
  from cms.entries e
  cross join lateral pg_catalog.jsonb_array_elements(api.entry_history(tests.tenant('labak'), e.id) -> 'items') as i
  left join api.tenant_activity(tests.tenant('labak'), null, null, null, 200) a on a.key = 'p:' || (i ->> 'id')
  where e.tenant_id = tests.tenant('labak') and i ->> 'action' = 'publish'
$$;
create function tests.confirmed(p_key text default 'e903', p_entry text default 'c901') returns text
language sql set search_path = '' as $$
  select coalesce(pg_catalog.round(pg_catalog.date_part('epoch', tests.item(p_key, 'confirmed_at', p_entry)::timestamptz - tests.m(0))::numeric / 60, 1)::text, '-')
         || case when tests.agree() then '' else ' (the activity disagrees)' end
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
-- 1. The definitions.
select is((select count(*)::int from pg_proc p
           where p.oid in ('api.entry_history(uuid, uuid, timestamptz, uuid, int)'::regprocedure, 'api.tenant_activity(uuid, text[], timestamptz, text, int)'::regprocedure)
             and not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=""']), 2,
  'both are SECURITY INVOKER, stable (they write nothing), with search_path = ''''');
select is_empty($$ select p.oid::regprocedure::text from pg_proc p
  where p.oid in ('api.entry_history(uuid, uuid, timestamptz, uuid, int)'::regprocedure, 'api.tenant_activity(uuid, text[], timestamptz, text, int)'::regprocedure)
    and (not has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute')
         or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 or a.grantee::regrole::text not in ('postgres', 'authenticated'))) $$,
  'both are executable by authenticated only (and the owner)');

-- ---------------------------------------------------------------------------
-- 2. The history.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.pages(100), 'e907 e906 e905 e904 e903 e902 e901|', 'every committed publication and withdrawal, newest first; the refused and the superseded have no row');
select is(tests.item('e901', 'first') || ' ' || coalesce(tests.item('e901', 'fields'), 'null'), 'true null', 'the first: no fields to name');
select is(tests.item('e902', 'fields'), '[]', 'the same content, its keys in another order: nothing changed');
select is(tests.item('e903', 'fields'), '["a", "c"]', 'a changed field and an added one, by key');
select is(tests.item('e904', 'fields'), '["a", "c"]', 'a removed field counts as changed');
select is(tests.item('e905', 'action') || ' ' || coalesce(tests.item('e905', 'revision_id'), 'null') || ' ' || coalesce(tests.item('e905', 'fields'), 'null'), 'unpublish null null', 'a withdrawal has no version and no fields');
select is(tests.item('e906', 'after_withdrawal') || ' ' || tests.item('e906', 'fields'), 'true []', 'the one after a withdrawal is compared with the publication before it');
select is(tests.item('e907', 'schema_changed') || ' ' || coalesce(tests.item('e907', 'fields'), 'null'), 'true null', 'across a schema version no field is named, even with equal data');
select is(tests.item('e907', 'published') || ' ' || tests.item('e906', 'published'), 'true false', 'only the pointer''s version is the published one');
select is(tests.item('e901', 'at')::timestamptz, tests.m(10.1), 'a publication''s time is its commit');
select is(tests.item('e905', 'at')::timestamptz, tests.m(50), 'a withdrawal''s is its request');
select is((api.entry_history(tests.tenant('labak'), tests.k('c901')) -> 'draft' ->> 'saved_by')::uuid, tests.persona('editor_labak'), 'and who last saved the draft');
select is(api.entry_history(tests.tenant('labak'), tests.k('c904')) #>> '{items}', '[]', 'an entry never published: an empty list, not null');

-- 3. Restorations.
select is(tests.item('e904', 'restored_from')::jsonb ->> 'revision_id', tests.k('d901')::text, 'published as it was restored: it says from which version');
select is((tests.item('e904', 'restored_from')::jsonb ->> 'at')::timestamptz, tests.m(10.1), 'and that version''s own time');
select is(tests.item('e907', 'restored_from'), null, 'restored as version 7 and saved again before version 8 was published: no claim');
select is(tests.item('e902', 'restored_from'), null, 'identical to an older one without a recorded restoration: no claim');

-- 4. Pages.
select is(tests.pages(1), 'e907|e906|e905|e904|e903|e902 e901|', 'one at a time: nothing skipped or repeated, and the identical run e902, e901 is not cut');
select is(tests.pages(3), 'e907 e906 e905|e904 e903 e902 e901|', 'three at a time');
select is((select string_agg(i ->> 'fields', ' ') from jsonb_array_elements(api.entry_history(tests.tenant('labak'), tests.k('c901'), null, null, 5) -> 'items') i where tests.short(i ->> 'id') = 'e903'),
  '["a", "c"]', 'the last row of a page is compared with the one on the next');
select tests.act_as_owner();
update cms.publish_requests set requested_at = tests.m(10) where id = tests.k('e902');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.pages(1), 'e907|e906|e905|e904|e903|e902 e901|', 'two requests at the same moment are ordered by id');
select tests.act_as_owner();
update cms.publish_requests set requested_at = tests.m(20) where id = tests.k('e902');

-- ---------------------------------------------------------------------------
-- 5. The confirmation of e903 (rule by rule; each also asks that the activity agrees).
select is(tests.given('select 1', 'tests.confirmed()'), '31.0', 'confirmed on the one active site before the next publication: that time');
select is(tests.given($$update cms.publish_requests set release_id = tests.k('b903') where id = tests.k('e904')$$, 'tests.confirmed()'), '-',
  'rule 1: a later publication of the entry went in the same release, so it carried that one');
select is(tests.given($$update cms.releases set error = jsonb_build_object('omitted', jsonb_build_array(jsonb_build_object('entryId', tests.k('c901')))) where id = tests.k('b903')$$, 'tests.confirmed()'), '-', 'rule 2: left out of the release');
select is(tests.given($$update cms.releases set error = jsonb_build_object('fallback', jsonb_build_array(jsonb_build_object('entryId', tests.k('c901')))) where id = tests.k('b903')$$, 'tests.confirmed()'), '-', 'rule 2: served from its older version');
select is(tests.given($$update cms.releases set error = jsonb_build_object('nothingChecked', jsonb_build_array(jsonb_build_object('entryId', tests.k('c901')))) where id = tests.k('b903')$$, 'tests.confirmed()'), '-', 'rule 2: no page was checked');
select is(tests.given($$update cms.releases set error = jsonb_build_object('omitted', jsonb_build_array(jsonb_build_object('entryId', tests.k('c902')))) where id = tests.k('b903')$$, 'tests.confirmed()'), '31.0', 'rule 2: another entry left out says nothing of this one');
select is(tests.given($$update cms.site_deliveries set live_status = 'not_confirmed' where release_id = tests.k('b903')$$, 'tests.confirmed()'), '-', 'rule 3: a time kept from an earlier attempt on a delivery no longer ok counts for nothing');
select is(tests.given($$insert into cms.site_deliveries (release_id, site_id, tenant_id, live_status) values (tests.k('b903'), tests.k('5c02'), tests.tenant('labak'), 'pending')$$, 'tests.confirmed()'), '-', 'rule 3: one site has not confirmed');
select is(tests.given($$insert into cms.site_deliveries (release_id, site_id, tenant_id, live_status, live_confirmed_at) values (tests.k('b903'), tests.k('5c02'), tests.tenant('labak'), 'ok', tests.m(33))$$, 'tests.confirmed()'), '33.0', 'rule 3: two sites: the later of the two times');
select is(tests.given($$update cms.sites set active = true where id = tests.k('5c02')$$, 'tests.confirmed()'), '-', 'rule 3: an active site the release was not delivered to');
select is(tests.given($$update cms.sites set active = false where tenant_id = tests.tenant('labak')$$, 'tests.confirmed()'), '-', 'rule 3: no active site');
select is(tests.given($$update cms.site_deliveries set live_confirmed_at = tests.m(41) where release_id = tests.k('b903')$$, 'tests.confirmed()'), '-', 'rule 4: confirmed after the release with the next publication began');
select is(tests.given($$update cms.site_deliveries set live_confirmed_at = tests.m(51) where release_id = tests.k('b904')$$, $$tests.confirmed('e904')$$), '-', 'rule 4: or with the withdrawal');
select is(tests.given($$update cms.releases set delivered_at = '2026-11-13 23:59:59+00' where id = tests.k('b903')$$, 'tests.confirmed()'), '-', 'rule 5: delivered before unchecked pages were surely recorded');
-- Release b903 also withdraws another entry, and a release with neither is delivered at 33.
select is(tests.given($$insert into cms.publish_requests (id, tenant_id, entry_id, action, requested_by, requested_at, status, release_id) values (tests.k('e930'), tests.tenant('labak'), tests.k('c902'), 'unpublish', tests.persona('editor_labak'), tests.m(30), 'committed', tests.k('b903')); insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at) values (tests.k('b930'), tests.tenant('labak'), 930, 'delivered', 'x', tests.m(32), tests.m(33))$$, 'tests.confirmed()'), '31.0', 'rule 6: with a withdrawal in the release, confirmed before the next release was delivered: that time');
select is(tests.given($$insert into cms.publish_requests (id, tenant_id, entry_id, action, requested_by, requested_at, status, release_id) values (tests.k('e930'), tests.tenant('labak'), tests.k('c902'), 'unpublish', tests.persona('editor_labak'), tests.m(30), 'committed', tests.k('b903')); insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at) values (tests.k('b930'), tests.tenant('labak'), 930, 'delivered', 'x', tests.m(32), tests.m(33)); update cms.site_deliveries set live_confirmed_at = tests.m(35) where release_id = tests.k('b903')$$, 'tests.confirmed()'), '-',
  'rule 6: after it only the withdrawal was checked again, so there is no time');
select is(tests.given($$insert into cms.publish_requests (id, tenant_id, entry_id, action, requested_by, requested_at, status, release_id) values (tests.k('e930'), tests.tenant('labak'), tests.k('c902'), 'unpublish', tests.persona('editor_labak'), tests.m(30), 'committed', tests.k('b903')); insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at) values (tests.k('b930'), tests.tenant('labak'), 930, 'delivered', 'x', tests.m(32), tests.m(33)); delete from cms.publish_requests where id = tests.k('e930'); update cms.site_deliveries set live_confirmed_at = tests.m(35) where release_id = tests.k('b903')$$, 'tests.confirmed()'), '35.0',
  'rule 6: without a withdrawal every entry was checked, whenever that ended');
select is(tests.given($$update cms.releases set status = 'failed', next_attempt_at = null where id = tests.k('b903')$$, 'tests.confirmed()'), '-', 'a release not delivered');
select is(tests.given($$update cms.publish_requests set release_id = null where id = tests.k('e903')$$, 'tests.confirmed()'), '-', 'committed, not in a release yet');
select is(tests.given($$update cms.site_deliveries set live_status = 'not_confirmed' where release_id = tests.k('b907'); select tests.request(10, 'c901', 'redeliver', 'd907')$$, $$tests.confirmed('e907')$$), '101.0', 'a send again of the same version is evidence of it');
select is(tests.given($$select tests.request(10, 'c901', 'redeliver', 'd907')$$, $$tests.confirmed('e906')$$), '61.0', 'and of no other');
select is(tests.given($$select tests.request(10, 'c901', 'redeliver', 'd907')$$, 'tests.pages(100)'), 'e907 e906 e905 e904 e903 e902 e901|', 'and has no row of its own');

-- ---------------------------------------------------------------------------
-- 6. The site's state. Without e908 and e909 the newest request is committed: the view's own columns.
create function tests.parity_given(p_sql text) returns text language sql set search_path = '' as $$
  select tests.given($q$delete from cms.publish_requests where id in (tests.k('e908'), tests.k('e909')); $q$ || p_sql, 'tests.parity()') $$;
select is(tests.parity_given(c.sql), 'true', 'the same as api.publication_status: ' || c.label)
from (values
  ('select 1', 'confirmed'),
  ($$update cms.site_deliveries set live_status = 'pending', live_confirmed_at = null where release_id = tests.k('b907')$$, 'being checked'),
  ($$update cms.site_deliveries set live_status = 'not_confirmed', first_failed_at = now(), next_attempt_at = now() where release_id = tests.k('b907')$$, 'tried again'),
  ($$update cms.site_deliveries set live_status = 'not_confirmed', first_failed_at = now() where release_id = tests.k('b907')$$, 'given up'),
  ($$update cms.site_deliveries set notify_status = 'failed', live_status = 'pending' where release_id = tests.k('b907')$$, 'not notified'),
  ($$update cms.releases set status = 'failed', next_attempt_at = null where id = tests.k('b907')$$, 'its release failed'),
  ($$update cms.releases set status = 'building', delivered_at = null where id = tests.k('b907')$$, 'its release is being built'),
  ($$update cms.publish_requests set release_id = null where id = tests.k('e907')$$, 'not in a release yet'),
  ($$update cms.releases set error = jsonb_build_object('omitted', jsonb_build_array(jsonb_build_object('entryId', tests.k('c901')))) where id = tests.k('b907')$$, 'left out'),
  ($$update cms.releases set error = jsonb_build_object('nothingChecked', jsonb_build_array(jsonb_build_object('entryId', tests.k('c901')))) where id = tests.k('b907')$$, 'no page checked'),
  ($$update cms.site_deliveries set live_status = 'pending' where release_id = tests.k('b907'); select tests.request(12, 'c902', 'unpublish', null)$$, 'a newer release superseded it'),
  ($$select tests.request(10, 'c901', 'redeliver', 'd907')$$, 'sent again'),
  ($$select tests.request(10, 'c901', 'unpublish', null)$$, 'withdrawn'),
  ($$select tests.request(10, 'c901', 'unpublish', null); update cms.site_deliveries set live_status = 'not_confirmed', last_error = jsonb_build_object('withdrawals', jsonb_build_array(jsonb_build_object('entryId', tests.k('c901')))) where release_id = tests.k('b910')$$, 'a withdrawal still checked'),
  ($$delete from cms.site_deliveries where release_id = tests.k('b907'); insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at) values (tests.k('b920'), tests.tenant('labak'), 20, 'delivered', 'x', tests.m(200), tests.m(200)); delete from cms.site_deliveries where tenant_id = tests.tenant('labak'); insert into cms.site_deliveries (release_id, site_id, tenant_id) values (tests.k('b920'), tests.k('5c01'), tests.tenant('labak'))$$, 'published before the site was connected'),
  ($$insert into cms.feature_switches (feature, tenant_id) select 'status_by_content', null where not exists (select 1 from cms.feature_switches where feature = 'status_by_content' and tenant_id is null); insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at) values (tests.k('b920'), tests.tenant('labak'), 20, 'delivered', 'x', tests.m(200), tests.m(200)); insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash) values (tests.tenant('labak'), tests.k('b920'), tests.k('c901'), 'changed', 'h')$$, 'content a later release changed')
) as c (sql, label);
select is(tests.given('select 1', $$(api.entry_history(tests.tenant('labak'), tests.k('c901')) #>> '{site,request_id}') || ' ' || (select p.status from api.publication_status p where p.entry_id = tests.k('c901'))$$),
  tests.k('e907') || ' superseded', 'behind a refused request the view shows the refusal, and the history the last committed one');
select is(tests.given($$delete from cms.publish_requests where id in (tests.k('e908'), tests.k('e909'))$$, $$api.entry_history(tests.tenant('labak'), tests.k('c901')) -> 'site'$$),
  tests.given('select 1', $$api.entry_history(tests.tenant('labak'), tests.k('c901')) -> 'site'$$), 'with the very same facts as if the refusal had not been made');
select is(tests.given('select 1', $$api.entry_history(tests.tenant('labak'), tests.k('c904')) ->> 'site'$$), 'null', 'nothing was ever committed: no state');
select is(tests.given($$insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at) values (tests.k('b920'), tests.tenant('labak'), 20, 'delivered', 'x', tests.m(200), tests.m(200)); delete from cms.site_deliveries where tenant_id = tests.tenant('labak'); insert into cms.site_deliveries (release_id, site_id, tenant_id) values (tests.k('b920'), tests.k('5c01'), tests.tenant('labak'))$$,
  $$(select (s ->> 'sites_check_pending') || ' ' || (s ->> 'sites_check_unconfirmed') from (select api.entry_history(tests.tenant('labak'), tests.k('c901')) -> 'site' as s) x)$$),
  '0 1', 'before the site, behind a refusal: a check nobody will make counts as run out, not as still to come');

-- ---------------------------------------------------------------------------
-- 7. The activity.
select tests.revise('d911', 'c902', 1, '{"a": 1}', 1, 110.1);
select tests.request(11, 'c902', 'publish', 'd911');
update cms.entries set published_rev_id = tests.k('d911'), published_draft_version = 12 where id = tests.k('c902');
update cms.entries set archived_at = tests.m(130), trashed_by = tests.persona('editor_labak') where id = tests.k('c903');
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by)
values (tests.k('a901'), tests.tenant('labak'), tests.tenant('labak') || '/' || tests.k('a901') || '/mynd.jpg', 'mynd.jpg', 'image/jpeg', 1000, 10, 10, repeat('a', 64), tests.persona('editor_labak'));
delete from cms.activity where kind <> 'draft.restored';
insert into cms.activity (tenant_id, at, actor_id, kind, entry_id, asset_id, entry_type, ref) values
  (tests.tenant('labak'), tests.m(140), tests.persona('editor_labak'), 'entry.moved', tests.k('c904'), null, 'news', null),
  (tests.tenant('labak'), tests.m(141), tests.persona('editor_labak'), 'entry.untrashed', tests.k('c904'), null, 'news', null),
  (tests.tenant('labak'), tests.m(142), tests.persona('editor_labak'), 'asset.details_changed', null, tests.k('a901'), null, '{"fields": ["caption"], "details_version": 2}');
create function tests.events(p_types text[] default null, p_limit int default 200) returns text
language plpgsql set search_path = '' as $$
declare v_at timestamptz; v_key text; v_out text := ''; v_rows int; v_i int := 0; r record;
begin
  loop
    v_rows := 0;
    for r in select * from api.tenant_activity(tests.tenant('labak'), p_types, v_at, v_key, p_limit) loop
      v_rows := v_rows + 1; v_at := r.at; v_key := r.key;
      v_out := v_out || r.kind || ':' || coalesce(tests.short(coalesce(r.entry_id, r.asset_id)::text), '-') || ' ';
    end loop;
    exit when v_rows < p_limit or v_i > 50;
    v_i := v_i + 1;
  end loop;
  return pg_catalog.rtrim(v_out);
end $$;
grant execute on function tests.events(text[], int) to authenticated;
select tests.act_as(tests.persona('editor_labak'));
select is(tests.events(), 'saved:c904 saved:c901 details:a901 untrashed:c904 moved:c904 trashed:c903 published:c902 published:c901 published:c901 withdrawn:c901 published:c901 published:c901 published:c901 published:c901',
  'every event newest first: the save of what is published as it is (c902) and of what is in the trash (c903) is not one, and a restoration into the draft neither');
select is(tests.events(null, 1), tests.events(), 'one at a time: the same, nothing skipped or repeated');
select is(tests.events(null, 3), tests.events(), 'three at a time');
select is(tests.events(array['page']), 'details:a901 published:c902', 'only the types asked for; a file has none');
select is((select string_agg(tests.short(a.key) || coalesce(a.latest::text, '-'), ' ' order by a.at desc) from api.tenant_activity(tests.tenant('labak')) a where a.kind = 'published'),
  'e911true e907true e906false e904false e903false e902false e901false', 'which publication is the entry''s newest');
select is((select a.title || ' ' || a.actor from api.tenant_activity(tests.tenant('labak')) a where a.key = 'p:' || tests.k('e903')), 'Td903 ' || tests.persona('editor_labak'), 'a publication has its own version''s title');
select is((select a.filename || ' ' || a.mime || ' ' || a.fields from api.tenant_activity(tests.tenant('labak')) a where a.kind = 'details'), 'mynd.jpg image/jpeg ["caption"]', 'a file''s change has its name and the fields'' names');
select tests.act_as_owner();
select is(tests.given($$insert into cms.activity (tenant_id, at, actor_id, kind, entry_id, entry_type) values (tests.tenant('labak'), tests.m(130), tests.persona('editor_labak'), 'entry.trashed', tests.k('c903'), 'news')$$,
  $$select count(*) from api.tenant_activity(tests.tenant('labak')) where kind = 'trashed'$$), '1', 'a trashing with a record is there once');
select is(tests.given($$update cms.publish_requests set release_id = null where id = tests.k('e911')$$, $$select a.latest::text || coalesce(a.confirmed_at::text, ' unconfirmed') from api.tenant_activity(tests.tenant('labak')) a where a.key = 'p:' || tests.k('e911')$$),
  'true unconfirmed', 'a committed publication is there before any release has it');
select is(tests.given($$update cms.drafts set same_as_published = true where entry_id = tests.k('c901')$$, 'tests.events()') !~ 'saved:c901', true, 'a draft saved back to what is published is no save to show');

-- ---------------------------------------------------------------------------
-- 8. Isolation.
create temp table who (label text, persona text, aal text, tenant text);
insert into who values ('a member of another tenant', 'editor_demo', 'aal1', 'labak'), ('an outsider', 'outsider', 'aal1', 'labak'), ('a former member', 'revoked', 'aal1', 'labak'),
  ('a platform admin at aal2', 'platform_admin', 'aal2', 'labak'), ('a member asking for another tenant', 'editor_labak', 'aal1', 'demo');
create function tests.seen(p_persona text, p_aal text, p_tenant text) returns text
language plpgsql set search_path = '' as $$
declare v text;
begin
  perform tests.act_as(tests.persona(p_persona), p_aal);
  select (select pg_catalog.count(*) from pg_catalog.unnest(array['c901', 'c902', 'c951']) k where api.entry_history(tests.tenant(p_tenant), tests.k(k)) is not null)
         || ' ' || (select pg_catalog.count(*) from api.tenant_activity(tests.tenant(p_tenant))) into v;
  perform tests.act_as_owner();
  return v;
end $$;
select is(tests.seen(w.persona, w.aal, w.tenant), '0 0', w.label || ' reads nothing from either') from who w;
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select isnt((select count(*)::int from cms.publish_requests), 0, 'though RLS alone lets that platform admin read the requests');
select tests.act_as(tests.persona('editor_labak'));
select is(api.entry_history(tests.tenant('labak'), tests.k('c951')), null, 'another tenant''s entry under one''s own tenant: null');
select is(api.entry_history(tests.tenant('demo'), tests.k('c901')), null, 'and one''s own entry under another');
select tests.act_as_owner();
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('demo'), tests.persona('platform_admin'));
select is(tests.seen('platform_admin', 'aal2', 'labak'), '0 0', 'a platform admin who edits one tenant reads nothing of another');
select tests.act_as_anon();
select throws_ok($$ select api.entry_history(tests.tenant('labak'), tests.k('c901')) $$, '42501', null, 'anon may not call the history');
select throws_ok($$ select * from api.tenant_activity(tests.tenant('labak')) $$, '42501', null, 'nor the activity');
select tests.act_as_owner();

select * from finish();
rollback;
