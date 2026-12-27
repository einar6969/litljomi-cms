-- supabase/tests/database/119_site_entry_checks.test.sql
-- Entries published before a site was connected (20261116120000_site_entry_checks.sql; spec §7.4):
-- api.publication_status reads the entry's own check on such a site, and the worker's candidates,
-- claim and record functions. Two sweeps claiming at once (SKIP LOCKED across connections) are in
-- entry-checks.integration.test.ts; a transaction here cannot hold a second one.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx):
--   labak sites  5a01 active (its first delivery is release #3), 5a02 inactive
--   releases     a001 #1, a002 #2 (before the site), a003 #3 (the site's first delivery),
--                a004 #4 (never delivered to the site: a gap), a005 #5 latest (delivered, notify ok)
--   entries, each with a revision d<same digits> and its publish request e<same digits> committed:
--     c101 in a001, no check row              -> check pending
--     c102 in a001, row pending, not due      -> check pending
--     c103 in a002, row confirmed             -> live ok
--     c104 in a001, row nothing_checked       -> live ok, nothing checked
--     c105 in a001, row unconfirmed           -> check unconfirmed
--     c106 in a005, own delivery ok           -> live ok (its own delivery)
--     c107 in a003, own delivery ok, a stray unconfirmed row -> live ok (its own delivery governs)
--     c108 in a004, the gap                   -> not confirmed, no check (today's "Ekki staðfest")
--     c109 e109 in a001 with a confirmed row, then e1f9 republished in a002 -> pending (row of e109 ignored)
--     c10a e10a in a001 with a confirmed row, then unpublished (e1fa in a002) -> no check
--     c10b in a001, no check row              -> check pending
--   5a02 holds a confirmed row for c101: an inactive site counts for nothing.
begin;
\ir _helpers.sql
select plan(57);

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
grant execute on function tests.k(text) to anon, authenticated, service_role;

-- A row of site 5a01 as `status attempts first_failed next_attempt claimed` (minutes after now(), '-' for null).
create function tests.check_row(p_entry text) returns text
language sql stable set search_path = ''
as $$
  select pg_catalog.concat_ws(' ', x.status, x.attempts,
                              coalesce((extract(epoch from x.first_failed_at - pg_catalog.now()) / 60)::int::text, '-'),
                              coalesce((extract(epoch from x.next_attempt_at - pg_catalog.now()) / 60)::int::text, '-'),
                              case when x.claimed_at is null then 'free' else 'claimed' end)
  from cms.site_entry_checks x
  where x.site_id = tests.k('5a01') and x.entry_id = tests.entry(p_entry)
$$;
-- The claim token of a row of site 5a01.
create function tests.token(p_entry text) returns timestamptz
language sql stable set search_path = ''
as $$
  select x.claimed_at from cms.site_entry_checks x where x.site_id = tests.k('5a01') and x.entry_id = tests.entry(p_entry)
$$;
-- Every row version of the table, to show that nothing was written.
create function tests.versions() returns text
language sql stable set search_path = ''
as $$ select pg_catalog.string_agg(x.ctid::text, ',' order by x.site_id, x.entry_id) from cms.site_entry_checks x $$;
grant execute on function tests.check_row(text), tests.token(text), tests.versions() to service_role;

select tests.seed();
insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active) values
  (tests.k('5a01'), tests.tenant('labak'), 'https://a.example', 'https://a.example/r', tests.k('5af1'), true),
  (tests.k('5a02'), tests.tenant('labak'), 'https://b.example', 'https://b.example/r', tests.k('5af2'), false);
insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at) values
  (tests.k('a001'), tests.tenant('labak'), 1, 'delivered', 'labak/releases/1.json', now() - interval '3 hours', now() - interval '3 hours'),
  (tests.k('a002'), tests.tenant('labak'), 2, 'delivered', 'labak/releases/2.json', now() - interval '3 hours', now() - interval '3 hours'),
  (tests.k('a003'), tests.tenant('labak'), 3, 'delivered', 'labak/releases/3.json', now() - interval '2 hours', now() - interval '2 hours'),
  (tests.k('a004'), tests.tenant('labak'), 4, 'delivered', 'labak/releases/4.json', now() - interval '2 hours', now() - interval '2 hours'),
  (tests.k('a005'), tests.tenant('labak'), 5, 'delivered', 'labak/releases/5.json', now() - interval '1 hour', now() - interval '1 hour');
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at) values
  (tests.k('a003'), tests.k('5a01'), tests.tenant('labak'), 'ok', 1, now() - interval '2 hours', 'ok', now() - interval '2 hours'),
  (tests.k('a005'), tests.k('5a01'), tests.tenant('labak'), 'ok', 1, now() - interval '1 hour', 'ok', now() - interval '1 hour');

insert into cms.entries (id, tenant_id, type, slug, created_by)
select tests.entry(k), tests.tenant('labak'), 'news', k, tests.persona('editor_labak')
from unnest(array['c101', 'c102', 'c103', 'c104', 'c105', 'c106', 'c107', 'c108', 'c109', 'c10a', 'c10b']) as k;
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by)
select tests.revision('d' || substr(k, 2)), tests.tenant('labak'), tests.entry(k), 1, 1, '{}', k, tests.persona('editor_labak')
from unnest(array['c101', 'c102', 'c103', 'c104', 'c105', 'c106', 'c107', 'c108', 'c109', 'c10a', 'c10b']) as k;
-- c109's republished revision.
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by) values
  (tests.revision('d1f9'), tests.tenant('labak'), tests.entry('c109'), 2, 1, '{}', 'c109 again', tests.persona('editor_labak'));
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, revision_id, release_id)
select tests.k('e' || substr(k, 2)), tests.tenant('labak'), tests.entry(k), 'publish', 1, tests.persona('editor_labak'),
       now() - interval '4 hours', 'committed', tests.revision('d' || substr(k, 2)), tests.k(rel)
from (values ('c101', 'a001'), ('c102', 'a001'), ('c103', 'a002'), ('c104', 'a001'), ('c105', 'a001'), ('c106', 'a005'),
             ('c107', 'a003'), ('c108', 'a004'), ('c109', 'a001'), ('c10a', 'a001'), ('c10b', 'a001')) as v (k, rel);
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, revision_id, release_id) values
  (tests.k('e1f9'), tests.tenant('labak'), tests.entry('c109'), 'publish', 2, tests.persona('editor_labak'), now() - interval '3 hours', 'committed', tests.revision('d1f9'), tests.k('a002')),
  (tests.k('e1fa'), tests.tenant('labak'), tests.entry('c10a'), 'unpublish', null, tests.persona('editor_labak'), now() - interval '3 hours', 'committed', null, tests.k('a002'));
update cms.entries e set published_rev_id = tests.revision('d' || substr(right(e.id::text, 4), 2)), published_draft_version = 1,
                         first_published_at = now() - interval '4 hours', last_published_at = now() - interval '4 hours'
where e.tenant_id = tests.tenant('labak');
update cms.entries set published_rev_id = tests.revision('d1f9'), published_draft_version = 2 where id = tests.entry('c109');
update cms.entries set published_rev_id = null, published_draft_version = null where id = tests.entry('c10a');

insert into cms.site_entry_checks (site_id, entry_id, tenant_id, request_id, revision_id, status, attempts, next_attempt_at)
select tests.k(s), tests.entry(k), tests.tenant('labak'), tests.k(req), tests.revision(rev), st, n, nxt
from (values ('5a01', 'c102', 'e102', 'd102', 'pending', 2, now() + interval '10 minutes'),
             ('5a01', 'c103', 'e103', 'd103', 'confirmed', 1, null),
             ('5a01', 'c104', 'e104', 'd104', 'nothing_checked', 1, null),
             ('5a01', 'c105', 'e105', 'd105', 'unconfirmed', 10, null),
             ('5a01', 'c107', 'e107', 'd107', 'unconfirmed', 10, null),
             ('5a01', 'c109', 'e109', 'd109', 'confirmed', 1, null),
             ('5a01', 'c10a', 'e10a', 'd10a', 'confirmed', 1, null),
             ('5a02', 'c101', 'e101', 'd101', 'confirmed', 1, null)) as v (s, k, req, rev, st, n, nxt);

-- ---------------------------------------------------------------------------
-- The view.
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$
  select entry_id, site_count, sites_live_ok, sites_not_confirmed, sites_check_pending, sites_check_unconfirmed,
         nothing_checked, live_retrying, retries_exhausted
  from api.publication_status order by entry_id $$,
  $$ values
     (tests.entry('c101'), 1, 0, 1, 1, 0, false, false, false),
     (tests.entry('c102'), 1, 0, 1, 1, 0, false, false, false),
     (tests.entry('c103'), 1, 1, 0, 0, 0, false, false, false),
     (tests.entry('c104'), 1, 1, 0, 0, 0, true, false, false),
     (tests.entry('c105'), 1, 0, 1, 0, 1, false, false, false),
     (tests.entry('c106'), 1, 1, 0, 0, 0, false, false, false),
     (tests.entry('c107'), 1, 1, 0, 0, 0, false, false, false),
     (tests.entry('c108'), 1, 0, 1, 0, 0, false, false, false),
     (tests.entry('c109'), 1, 0, 1, 1, 0, false, false, false),
     (tests.entry('c10a'), 1, 0, 1, 0, 0, false, false, false),
     (tests.entry('c10b'), 1, 0, 1, 1, 0, false, false, false) $$,
  'before the site: no row or pending is a pending check, confirmed and nothing_checked are live, unconfirmed is final; own deliveries, the gap, a republish and an unpublish are as before');
select is((select sites_notified from api.publication_status where entry_id = tests.entry('c103')), 1,
  'a confirmed check counts the site as notified');
select is((select sites_notified from api.publication_status where entry_id = tests.entry('c101')), 0,
  'a pending check does not');

select is((select pg_catalog.array_agg(a.attname::text order by a.attnum)
           from pg_catalog.pg_attribute a
           where a.attrelid = to_regclass('api.publication_status') and a.attnum > 0 and not a.attisdropped),
  array['request_id', 'tenant_id', 'entry_id', 'action', 'status', 'error', 'requested_at', 'release_number',
        'release_status', 'omitted', 'missing_assets', 'site_count', 'sites_notified', 'sites_live_ok',
        'sites_not_confirmed', 'retries_exhausted', 'live_retrying', 'latest_request_id', 'latest_action', 'nothing_checked',
        'sites_check_pending', 'sites_check_unconfirmed', 'content_requested_at', 'content_proof'],
  'publication_status: the two columns are appended after nothing_checked (send again appends after them)');
select set_eq($$ select case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, a.privilege_type
     from pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) a
     where c.oid = to_regclass('api.publication_status') and a.grantee <> c.relowner $$,
  $$ values ('authenticated', 'SELECT') $$,
  'publication_status: still SELECT for authenticated only');

-- ---------------------------------------------------------------------------
-- The table: RLS and grants.
select is((select count(*)::int from cms.site_entry_checks), 8, 'a labak editor reads the labak rows');
select throws_ok($$ insert into cms.site_entry_checks (site_id, entry_id, tenant_id, request_id, revision_id)
                    values (tests.k('5a01'), tests.entry('c101'), tests.tenant('labak'), tests.k('e101'), tests.revision('d101')) $$,
  '42501', null, 'an editor cannot insert a check');
select throws_ok($$ update cms.site_entry_checks set status = 'confirmed' $$, '42501', null, 'an editor cannot update a check');
select throws_ok($$ select * from api.worker_claim_entry_checks(now(), 10) $$, '42501', null, 'an editor cannot claim');
select throws_ok($$ select * from api.worker_record_entry_check(tests.k('5a01'), tests.entry('c101'), now(), 'confirmed', tests.k('a005'), 'h', null, now()) $$,
  '42501', null, 'an editor cannot record');
select throws_ok($$ select * from api.worker_entry_check_candidates() $$, '42501', null, 'an editor cannot list candidates');
select tests.act_as(tests.persona('editor_demo'));
select is((select count(*)::int from cms.site_entry_checks), 0, 'a demo editor reads no labak row');
select is((select count(*)::int from api.publication_status where tenant_id = tests.tenant('labak')), 0, 'nor any labak status');
select tests.act_as_anon();
select throws_ok($$ select 1 from cms.site_entry_checks $$, '42501', null, 'anon reads nothing');
select tests.act_as_service();
select throws_ok($$ delete from cms.site_entry_checks $$, '42501', null, 'service_role cannot delete a check');
select tests.act_as_owner();
select set_eq($$ select a.grantee::regrole::text, a.privilege_type
     from pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) a
     where c.oid = 'cms.site_entry_checks'::regclass and a.grantee <> c.relowner $$,
  $$ values ('authenticated', 'SELECT'), ('service_role', 'SELECT'), ('service_role', 'INSERT') $$,
  'table grants: SELECT for authenticated; SELECT and INSERT for service_role (UPDATE is per column)');
select set_eq($$ select col from tests.column_privs('service_role', 'cms.site_entry_checks') where priv = 'UPDATE' $$,
  array['request_id', 'revision_id', 'status', 'release_id', 'release_number', 'content_hash', 'attempts', 'first_failed_at',
        'next_attempt_at', 'claimed_at', 'last_error', 'checked_at', 'updated_at'],
  'service_role updates the state columns only, never the key, tenant or created_at');
select is_empty($$ select col from tests.column_privs('authenticated', 'cms.site_entry_checks') $$,
  'authenticated has no INSERT, UPDATE or REFERENCES on any column');

-- ---------------------------------------------------------------------------
-- The candidates.
select tests.act_as_service();
select results_eq($$ select entry_id, request_id, release_id, release_number, bundle_path, previous_bundle_path
                     from api.worker_entry_check_candidates() order by entry_id $$,
  $$ select tests.entry(k), tests.k(req), tests.k('a005'), 5, 'labak/releases/5.json', 'labak/releases/4.json'
     from (values ('c101', 'e101'), ('c102', 'e102'), ('c103', 'e103'), ('c104', 'e104'), ('c105', 'e105'),
                  ('c109', 'e1f9'), ('c10b', 'e10b')) as v (k, req) order by 1 $$,
  'candidates: published before the site''s first delivery, on the active site, at the latest release; never an own delivery, the gap, or an unpublished entry');
select is((select count(*)::int from api.worker_entry_check_candidates(tests.k('5a02'))), 0, 'an inactive site has no candidates');

-- ---------------------------------------------------------------------------
-- The claim.
select results_eq($$ select entry_id, request_id, attempts from api.worker_claim_entry_checks(now(), 10) order by entry_id $$,
  $$ values (tests.entry('c101'), tests.k('e101'), 0), (tests.entry('c109'), tests.k('e1f9'), 0), (tests.entry('c10b'), tests.k('e10b'), 0) $$,
  'the claim starts rows for new candidates and for a republished entry, and claims the pending rows that are due');
select is(tests.check_row('c109'), 'pending 0 - - claimed', 'the republished entry''s row started over');
select is((select request_id from cms.site_entry_checks where site_id = tests.k('5a01') and entry_id = tests.entry('c109')), tests.k('e1f9'),
  'for its newest request');
select is(tests.check_row('c102'), 'pending 2 - 10 free', 'a row not due is not claimed');
-- Phase 5, P3 (20261204120000_entry_checks_claim_once.sql): final rows for the same request are left
-- out of the claim's open candidates, and left exactly as they were.
select is(tests.check_row('c103'), 'confirmed 1 - - free', 'a confirmed check of the same request is left as it was');
select is(tests.check_row('c104'), 'nothing_checked 1 - - free', 'a nothing_checked check of the same request is left as it was');
select is(tests.check_row('c105'), 'unconfirmed 10 - - free', 'an unconfirmed check of the same request is not started over');
select is(tests.check_row('c10a'), 'confirmed 1 - - free', 'a superseded check (the entry unpublished since) is left as it was');
select is((select request_id from cms.site_entry_checks where site_id = tests.k('5a01') and entry_id = tests.entry('c10a')), tests.k('e10a'),
  'with its own request');
select is_empty($$ select * from api.worker_claim_entry_checks(now(), 10) $$, 'a second claim at once finds nothing: the rows are claimed');
select results_eq($$ select entry_id from api.worker_claim_entry_checks(now() + interval '10 minutes', 10) $$,
  $$ values (tests.entry('c102')) $$, 'the row not due is claimed once due');
select tests.act_as_owner();
update cms.site_entry_checks set claimed_at = clock_timestamp() - interval '421 seconds'
where site_id = tests.k('5a01') and entry_id = tests.entry('c10b');
select tests.act_as_service();
select results_eq($$ select entry_id from api.worker_claim_entry_checks(now(), 1) $$,
  $$ values (tests.entry('c10b')) $$, 'a claim older than 420 seconds is stale and claimed again, at most p_limit');

-- ---------------------------------------------------------------------------
-- The record.
select is_empty($$ select * from api.worker_record_entry_check(tests.k('5a01'), tests.entry('c101'), tests.token('c101') - interval '1 second',
                                                                'confirmed', tests.k('a005'), 'h1', null, now()) $$,
  'another token records nothing');
select is(tests.check_row('c101'), 'pending 0 - - claimed', 'and leaves the claim alone');
select is_empty($$ select * from api.worker_record_entry_check(tests.k('5a01'), tests.entry('c101'), tests.token('c101'),
                                                                'confirmed', tests.k('a003'), 'h1', null, now()) $$,
  'a check against a release that is not the latest records nothing');
select is(tests.check_row('c101'), 'pending 0 - - free', 'and only clears its own claim');
select is((select count(*)::int from api.worker_claim_entry_checks(now(), 10) where entry_id = tests.entry('c101')), 1, 'claimed again');
select results_eq($$ select status, attempts, alert from api.worker_record_entry_check(tests.k('5a01'), tests.entry('c101'), tests.token('c101'),
                                                                'missed', tests.k('a005'), 'h1', '{"code":"live_not_confirmed"}', now()) $$,
  $$ values ('pending', 1, false) $$, 'a miss counts one attempt and stays pending');
select is(tests.check_row('c101'), 'pending 1 0 1 free', 'its first failure is now, the next attempt a minute later (M3-02)');
select is_empty($$ select * from api.worker_claim_entry_checks(now() + interval '30 seconds', 10) where entry_id = tests.entry('c101') $$,
  'not due 30 seconds later');
select is((select count(*)::int from api.worker_claim_entry_checks(now() + interval '1 minute', 10) where entry_id = tests.entry('c101')), 1, 'due a minute later');
select results_eq($$ select status, attempts, alert from api.worker_record_entry_check(tests.k('5a01'), tests.entry('c101'), tests.token('c101'),
                                                                'confirmed', tests.k('a005'), 'h1', null, now() + interval '1 minute') $$,
  $$ values ('confirmed', 2, false) $$, 'a check that passes confirms the entry');
select is((select pg_catalog.concat_ws(' ', release_number, content_hash, last_error is null, next_attempt_at is null)
           from cms.site_entry_checks where site_id = tests.k('5a01') and entry_id = tests.entry('c101')), '5 h1 t t',
  'with the release and the hash it was proven by');

-- The tenth miss ends the checks; the alert only for the site's first unconfirmed row.
select tests.act_as_owner();
update cms.site_entry_checks set attempts = 9 where site_id = tests.k('5a01') and entry_id = tests.entry('c102');
select tests.act_as_service();
select results_eq($$ select status, attempts, alert from api.worker_record_entry_check(tests.k('5a01'), tests.entry('c102'), tests.token('c102'),
                                                                'missed', tests.k('a005'), 'h2', '{"code":"live_not_confirmed"}', now() + interval '10 minutes') $$,
  $$ values ('unconfirmed', 10, false) $$, 'the tenth miss is final; c105 was unconfirmed already, so no alert');
select tests.act_as_owner();
update cms.site_entry_checks set status = 'confirmed' where site_id = tests.k('5a01') and entry_id in (tests.entry('c102'), tests.entry('c105'), tests.entry('c107'));
update cms.site_entry_checks set first_failed_at = now() - interval '25 hours', attempts = 3
where site_id = tests.k('5a01') and entry_id = tests.entry('c109');
select tests.act_as_service();
select results_eq($$ select status, attempts, alert from api.worker_record_entry_check(tests.k('5a01'), tests.entry('c109'), tests.token('c109'),
                                                                'missed', tests.k('a005'), 'h9', '{"code":"status 500"}', now()) $$,
  $$ values ('unconfirmed', 4, true) $$, 'a miss past 24 hours is final, and the site''s first unconfirmed row alerts');
select is(tests.check_row('c109'), 'unconfirmed 4 -1500 - free', 'with no next attempt');

-- Guards: a site deactivated, then an entry published again during the check.
select tests.act_as_owner();
update cms.sites set active = false where id = tests.k('5a01');
select tests.act_as_service();
select is_empty($$ select * from api.worker_record_entry_check(tests.k('5a01'), tests.entry('c10b'), tests.token('c10b'),
                                                                'nothing_checked', tests.k('a005'), 'hb', null, now()) $$,
  'a check on a site deactivated meanwhile records nothing');
select is(tests.check_row('c10b'), 'pending 0 - - free', 'only the claim is cleared');
select tests.act_as_owner();
update cms.sites set active = true where id = tests.k('5a01');
select tests.act_as_service();
select is((select count(*)::int from api.worker_claim_entry_checks(now(), 10) where entry_id = tests.entry('c10b')), 1, 'claimed again');
select results_eq($$ select status, attempts from api.worker_record_entry_check(tests.k('5a01'), tests.entry('c10b'), tests.token('c10b'),
                                                                'nothing_checked', tests.k('a005'), 'hb', null, now()) $$,
  $$ values ('nothing_checked', 1) $$, 'a check with no page to look at, its media answering, is nothing_checked');
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select sites_live_ok, sites_not_confirmed, nothing_checked from api.publication_status where entry_id = tests.entry('c10b') $$,
  $$ values (1, 0, true) $$, 'the view shows it live with nothing checked, never confirmed');

-- Idempotent: everything is final, so a claim writes nothing.
select tests.act_as_owner();
create temporary table before_versions as select tests.versions() as v;
select tests.act_as_service();
select is_empty($$ select * from api.worker_claim_entry_checks(now() + interval '2 days', 10) $$, 'everything final: nothing to claim');
select tests.act_as_owner();
select is(tests.versions(), (select v from before_versions), 'and no row was written');

-- Phase 5, P3: a pending row whose entry is no longer a candidate (production's stale row of
-- 2026-11-23: published again before the sweep checked it) is neither claimed nor changed, and does
-- not keep the claim from finding nothing to do.
update cms.site_entry_checks set status = 'pending', attempts = 0, next_attempt_at = null, claimed_at = null
where site_id = tests.k('5a01') and entry_id = tests.entry('c10a');
drop table before_versions;
create temporary table before_versions as select tests.versions() as v;
select tests.act_as_service();
select is_empty($$ select * from api.worker_claim_entry_checks(now() + interval '2 days', 10) $$,
  'a pending row of an entry that is no longer a candidate is not claimed');
select tests.act_as_owner();
select is(tests.versions(), (select v from before_versions), 'and nothing was written');
select is(tests.check_row('c10a'), 'pending 0 - - free', 'the row is left as it was');

-- Two sites: a genuine failure on the second keeps today's error; a check pending there is a check.
insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active) values
  (tests.k('5a03'), tests.tenant('labak'), 'https://c.example', 'https://c.example/r', tests.k('5af3'), true);
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, first_failed_at, next_attempt_at) values
  (tests.k('a005'), tests.k('5a03'), tests.tenant('labak'), 'ok', 1, now(), 'not_confirmed', now(), now() + interval '1 minute');
select tests.act_as(tests.persona('editor_labak'));
select results_eq($$
  select entry_id, site_count, sites_live_ok, sites_not_confirmed, sites_check_pending, sites_check_unconfirmed, live_retrying
  from api.publication_status where entry_id in (tests.entry('c103'), tests.entry('c106')) order by entry_id $$,
  $$ values (tests.entry('c103'), 2, 1, 1, 1, 0, false), (tests.entry('c106'), 2, 1, 1, 0, 0, true) $$,
  'a second site: the before-site entry is pending there; the entry whose own delivery missed there is retrying, as before');

select * from finish();
rollback;
