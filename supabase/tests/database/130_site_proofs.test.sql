-- supabase/tests/database/130_site_proofs.test.sql
-- What each site was shown to hold (20261220110000_site_proofs.sql; decision 107;
-- docs/plans/publishing-architecture.md, sections 3.1 and 3.3, stage 2a; spec §4.3, §4.5, §7.4):
--   1. api.worker_open_proofs: a delivered release only, from its own record, one row per active site,
--      only ever forward.
--   2. api.worker_claim_proofs: what is due and where, the delivery's own entries left to it.
--   3. api.worker_record_proof and worker_record_order_proof: under the claim, for the same release
--      and hash; the schedule and its end.
--   4. api.worker_record_delivery_proofs: a delivery's outcomes.
--   5. The second look: called for by a delivery's pass only, after the pending proofs, one retry,
--      never in status.
--   6. An opening that was lost: which release the sweep opens, and that opening covers it.
--   7. RLS, the cascade, and that api.publication_status reads none of it while status_by_content is off.
-- The grants and policies are pinned exactly in 010_catalog. Two sessions at once, and the order in
-- which rows are locked, are in site-proofs.integration.test.ts.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx):
--   labak  sites 5c01 and 5c02 active, 5c03 not
--          entries c901..c904 news, c905 card; releases a9f1 #9001 and a9f2 #9002 delivered,
--          a9f3 #9003 failed, a9f4 #9004 building
--          #9001 added c901, c902 and removed c903; #9002 changed c901
--          #9003 recorded a change of c904 and was never delivered
--   demo   no site; entry c950; release a9f5 #9500 delivered, which added c950
begin;
\ir _helpers.sql
select plan(118);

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
-- One proof as text: release, expectation, hash, status, attempts.
create function tests.proof(p_site text, p_entry text) returns text
language sql
set search_path = ''
as $$
  select pg_catalog.concat_ws(' ', x.release_number, x.expect, coalesce(x.content_hash, '-'), x.status, x.attempts)
  from cms.site_entry_proofs x where x.site_id = tests.k(p_site) and x.entry_id = tests.k(p_entry)
$$;
create function tests.order_proof(p_site text, p_type text) returns text
language sql
set search_path = ''
as $$
  select pg_catalog.concat_ws(' ', x.release_number, 'v' || coalesce(x.order_version::text, '-'), x.status, x.attempts)
  from cms.site_order_proofs x where x.site_id = tests.k(p_site) and x.type = p_type
$$;
create function tests.gone(p_entry text) returns jsonb
language sql
set search_path = ''
as $$ select pg_catalog.jsonb_build_object('entry_id', tests.k(p_entry), 'absent_checks',
               '{"checks": [{"path": "/frettir", "expect": "absent"}], "ownPath": null}'::jsonb) $$;
grant execute on function tests.k(text), tests.outcome(text), tests.proof(text, text), tests.order_proof(text, text),
  tests.gone(text) to anon, authenticated, service_role;

select tests.seed();

insert into cms.entries (id, tenant_id, type, created_by)
select tests.k(k), tests.tenant(t), ty, tests.persona(case when t = 'labak' then 'editor_labak' else 'editor_demo' end)
from (values ('c901', 'labak', 'news'), ('c902', 'labak', 'news'), ('c903', 'labak', 'news'), ('c904', 'labak', 'news'),
             ('c905', 'labak', 'card'), ('c950', 'demo', 'news')) as v (k, t, ty);
insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
select tests.k(k), tests.tenant('labak'), 'https://' || k || '.example.is', 'https://' || k || '.example.is/api', gen_random_uuid(), a
from (values ('5c01', true), ('5c02', true), ('5c03', false)) as v (k, a);
insert into cms.releases (id, tenant_id, number, status, bundle_path, delivered_at, inputs)
select tests.k(k), tests.tenant(t), n, s, case when s = 'delivered' then 'b/' || n || '.json' end,
       case when s = 'delivered' then now() - interval '1 hour' end, '{"assets": {}, "order": {"card": 7}}'::jsonb
from (values ('a9f1', 'labak', 9001, 'delivered'), ('a9f2', 'labak', 9002, 'delivered'), ('a9f3', 'labak', 9003, 'failed'),
             ('a9f4', 'labak', 9004, 'building'), ('a9f5', 'demo', 9500, 'delivered')) as v (k, t, n, s);
insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash)
select tests.tenant(t), tests.k(r), tests.k(e), c, h
from (values ('labak', 'a9f1', 'c901', 'added', 'h901-1'), ('labak', 'a9f1', 'c902', 'added', 'h902-1'),
             ('labak', 'a9f1', 'c903', 'removed', null), ('labak', 'a9f2', 'c901', 'changed', 'h901-2'),
             ('labak', 'a9f3', 'c904', 'added', 'h904-3'), ('demo', 'a9f5', 'c950', 'added', 'h950')) as v (t, r, e, c, h);

-- ---------------------------------------------------------------------------
-- 1. Opening.
select tests.act_as_service();
select is(tests.outcome($$ select * from api.worker_open_proofs(null, '[]', '[]') $$),
  '22023 p_release_id, p_absent and p_orders (arrays) are required', 'open: a null release is refused');
select is(tests.outcome($$ select * from api.worker_open_proofs(tests.k('a9f1'), '{}', '[]') $$),
  '22023 p_release_id, p_absent and p_orders (arrays) are required', 'open: p_absent must be an array');
select is(tests.outcome($$ select * from api.worker_open_proofs(tests.k('a9f1'), '[]', null) $$),
  '22023 p_release_id, p_absent and p_orders (arrays) are required', 'open: p_orders must be an array');
select is(tests.outcome($$ select * from api.worker_open_proofs(tests.k('a9f1'), '[{"entry_id": "x", "absent_checks": {"checks": []}}]', '[]') $$),
  '22023 p_absent holds a malformed element', 'open: an entry id that is not a uuid is refused');
select is(tests.outcome($$ select * from api.worker_open_proofs(tests.k('a9f1'), jsonb_build_array(jsonb_build_object('entry_id', tests.k('c903'))), '[]') $$),
  '22023 p_absent holds a malformed element', 'open: an element without checks is refused');
select is(tests.outcome($$ select * from api.worker_open_proofs(tests.k('a9f1'), '[]', '[{"type": "card"}]') $$),
  '22023 p_orders holds a malformed element', 'open: an order without pages is refused');
select is(tests.outcome($$ select * from api.worker_open_proofs(tests.k('a9f1'), jsonb_build_array(tests.gone('c903'), tests.gone('c903')), '[]') $$),
  '22023 an entry or a type is named twice', 'open: an entry named twice is refused');
select is(tests.outcome($$ select * from api.worker_open_proofs(tests.k('ffff'), '[]', '[]') $$), 'P0001 not_found', 'open: no such release');
select is(tests.outcome($$ select * from api.worker_open_proofs(tests.k('a9f3'), '[]', '[]') $$), 'P0001 forbidden', 'open: a failed release opens nothing');
select is(tests.outcome($$ select * from api.worker_open_proofs(tests.k('a9f4'), '[]', '[]') $$), 'P0001 forbidden', 'open: nor does one still building');
select is((select count(*)::int from cms.site_entry_proofs), 0, 'open: the refusals wrote nothing');

select results_eq($$ select * from api.worker_open_proofs(tests.k('a9f1'), jsonb_build_array(tests.gone('c903'), tests.gone('c902')),
                       '[{"type": "card", "pages": [{"path": "/", "ids": []}]}]') $$,
  $$ values (6, 2) $$, 'open: three changed entries and one order, on each of the two active sites');
select is(tests.proof('5c01', 'c901'), '9001 present h901-1 pending 0', 'open: an added entry is expected present, with the recorded hash');
select is(tests.proof('5c02', 'c902'), '9001 present h902-1 pending 0', 'open: checks given for an entry the release did not remove are ignored');
select is(tests.proof('5c01', 'c903'), '9001 absent - pending 0', 'open: a removed entry is expected absent');
select is((select absent_checks from cms.site_entry_proofs where site_id = tests.k('5c01') and entry_id = tests.k('c903')),
  '{"checks": [{"path": "/frettir", "expect": "absent"}], "ownPath": null}'::jsonb, 'open: with its checks stored');
select is((select count(*)::int from cms.site_entry_proofs where site_id = tests.k('5c03')), 0, 'open: an inactive site gets no row');
select is(tests.order_proof('5c01', 'card'), '9001 v7 pending 0', 'open: the order names the version the release read');
select is((select count(distinct tenant_id)::int from cms.site_entry_proofs), 1, 'open: every row is the release''s own tenant''s');
select results_eq($$ select * from api.worker_open_proofs(tests.k('a9f5'), '[]', '[{"type": "card", "pages": []}]') $$,
  $$ values (0, 0) $$, 'open: a tenant with no active site gets no rows');

-- Progress on the rows, to see what opening again does to it.
select tests.act_as_owner();
update cms.site_entry_proofs set status = 'unconfirmed', attempts = 10, first_failed_at = now(), claimed_at = now(), checked_at = now(),
  last_error = '{"code": "x"}', next_attempt_at = now() where entry_id = tests.k('c901');
update cms.site_entry_proofs set status = 'confirmed', proven_by = 'sweep', attempts = 1 where entry_id = tests.k('c902');
update cms.site_order_proofs set status = 'confirmed', attempts = 1;
select tests.act_as_service();
select results_eq($$ select * from api.worker_open_proofs(tests.k('a9f1'), jsonb_build_array(tests.gone('c903')), '[{"type": "card", "pages": []}]') $$,
  $$ values (0, 0) $$, 'open: the same release again opens nothing');
select is(tests.proof('5c01', 'c902'), '9001 present h902-1 confirmed 1', 'open: and changes nothing');
select results_eq($$ select * from api.worker_open_proofs(tests.k('a9f2'), '[]', '[{"type": "card", "pages": [{"path": "/", "ids": []}]}]') $$,
  $$ values (2, 0) $$, 'open: a newer release opens what it changed, and no order whose sequences are the same');
select is(tests.order_proof('5c02', 'card'), '9002 v7 confirmed 1', 'open: such an order keeps its proof, and is about the newer release from now on');
select tests.act_as_owner();
update cms.site_order_proofs set release_id = tests.k('a9f1'), release_number = 9001;
select tests.act_as_service();
select is((select orders from api.worker_open_proofs(tests.k('a9f2'), '[]', '[{"type": "card", "pages": [{"path": "/", "ids": ["x"]}]}]')), 2,
  'open: other sequences do open it');
select is(tests.proof('5c01', 'c901'), '9002 present h901-2 pending 0', 'open: the row moves forward to the new hash and starts over');
select ok((select first_failed_at is null and next_attempt_at is null and claimed_at is null and checked_at is null and last_error is null
           from cms.site_entry_proofs where site_id = tests.k('5c01') and entry_id = tests.k('c901')), 'open: its schedule, claim and error are cleared');
select is(tests.proof('5c01', 'c902'), '9001 present h902-1 confirmed 1', 'open: an entry the newer release did not change keeps its proof');
select is(tests.order_proof('5c02', 'card'), '9002 v7 pending 0', 'open: the order starts over');
select results_eq($$ select * from api.worker_open_proofs(tests.k('a9f1'), jsonb_build_array(tests.gone('c903')), '[{"type": "card", "pages": []}]') $$,
  $$ values (0, 0) $$, 'open: an older release, opened late, moves nothing back');
select is(tests.proof('5c01', 'c901'), '9002 present h901-2 pending 0', 'open: the newer row stands');

-- A removed entry no checks were given for can never pass.
select tests.act_as_owner();
delete from cms.site_entry_proofs where entry_id = tests.k('c903');
select tests.act_as_service();
select is((select entries from api.worker_open_proofs(tests.k('a9f1'), '[]', '[]')), 2, 'open: a removed entry without checks is opened all the same');
select is((select absent_checks ->> 'unchecked' from cms.site_entry_proofs where site_id = tests.k('5c01') and entry_id = tests.k('c903')),
  'true', 'open: as unchecked');

-- ---------------------------------------------------------------------------
-- 2. The claim.
select is(tests.outcome($$ select * from api.worker_claim_proofs(null, 10) $$), '22023 p_now is required', 'claim: p_now is required');
select is(tests.outcome($$ select * from api.worker_claim_proofs(now(), 0) $$), '22023 p_limit must be at least 1', 'claim: p_limit is at least 1');
select is_empty($$ select * from api.worker_claim_proofs(now(), 10) $$, 'claim: nothing on a site that has not accepted the latest release');

select tests.act_as_owner();
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, live_status)
values (tests.k('a9f1'), tests.k('5c01'), tests.tenant('labak'), 'ok', 1, 'ok'),
       (tests.k('a9f2'), tests.k('5c01'), tests.tenant('labak'), 'failed', 1, 'pending');
select tests.act_as_service();
select is_empty($$ select * from api.worker_claim_proofs(now(), 10) $$, 'claim: an older release accepted, the latest not, is not enough');
select tests.act_as_owner();
update cms.site_deliveries set notify_status = 'ok' where release_id = tests.k('a9f2');
-- c901's own request is in the latest release; its delivery there has not been settled.
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, status, release_id)
values (tests.k('e901'), tests.tenant('labak'), tests.k('c901'), 'publish', 1, tests.persona('editor_labak'), 'committed', tests.k('a9f2'));
update cms.site_order_proofs set status = 'confirmed' where site_id = tests.k('5c02');
select tests.act_as_service();

create temporary table claimed on commit drop as select * from api.worker_claim_proofs(now(), 10);
select results_eq($$ select kind, site_id, coalesce(entry_id::text, type) from claimed order by 1, 3 $$,
  $$ values ('entry', tests.k('5c01'), tests.k('c903')::text), ('order', tests.k('5c01'), 'card') $$,
  'claim: the due rows of the site that accepted the latest release; a requested entry is left to its delivery');
select results_eq($$ select distinct current_release_number, bundle_path, previous_bundle_path, tenant_slug from claimed $$,
  $$ values (9002, 'b/9002.json', 'b/9001.json', 'labak') $$, 'claim: with the release the site serves, and the one before it');
select is_empty($$ select * from api.worker_claim_proofs(now(), 10) $$, 'claim: a claimed row is not claimed again');

-- The delivery missed and will look again: still its own. Once it has given up, or passed, the row is claimed.
select tests.act_as_owner();
update cms.site_deliveries set live_status = 'not_confirmed', next_attempt_at = now() + interval '1 minute', first_failed_at = now()
where release_id = tests.k('a9f2');
select tests.act_as_service();
select is_empty($$ select * from api.worker_claim_proofs(now(), 10) $$, 'claim: a delivery with a retry scheduled keeps its entry');
select tests.act_as_owner();
update cms.site_deliveries set next_attempt_at = null where release_id = tests.k('a9f2');
select tests.act_as_service();
select results_eq($$ select entry_id from api.worker_claim_proofs(now(), 10) $$, $$ values (tests.k('c901')) $$, 'claim: an exhausted delivery does not');

-- A stale claim, a schedule, the limit, and whose sites count.
select tests.act_as_owner();
update cms.site_entry_proofs set claimed_at = now() - interval '421 seconds' where site_id = tests.k('5c01') and status = 'pending';
update cms.site_order_proofs set claimed_at = now() - interval '419 seconds' where site_id = tests.k('5c01');
select tests.act_as_service();
select is((select count(*)::int from api.worker_claim_proofs(now(), 1)), 1, 'claim: at most p_limit');
select is((select count(*)::int from api.worker_claim_proofs(now(), 10)), 1, 'claim: a claim older than 420 s is stale, a younger one is not');
select tests.act_as_owner();
update cms.site_entry_proofs set claimed_at = null, next_attempt_at = '2026-12-20 12:10+00' where site_id = tests.k('5c01');
select tests.act_as_service();
select is_empty($$ select * from api.worker_claim_proofs('2026-12-20 12:09+00', 10) $$, 'claim: not before the next attempt is due');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as_service();
select is_empty($$ select * from api.worker_claim_proofs('2026-12-20 12:10+00', 10) $$, 'claim: nothing of a suspended tenant');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('labak');
update cms.sites set active = false where id = tests.k('5c01');
select tests.act_as_service();
select is_empty($$ select * from api.worker_claim_proofs('2026-12-20 12:10+00', 10) $$, 'claim: nothing on a site that is no longer active');
select tests.act_as_owner();
update cms.sites set active = true where id = tests.k('5c01');

-- ---------------------------------------------------------------------------
-- 3. One check's outcome. The claim is set by hand here: T1 is the caller's.
update cms.site_entry_proofs set claimed_at = '2026-12-20 12:00+00', next_attempt_at = null where site_id = tests.k('5c01') and entry_id = tests.k('c901');
create function tests.record(p_hash text, p_outcome text, p_now timestamptz default '2026-12-20 12:01+00',
                             p_claim timestamptz default '2026-12-20 12:00+00', p_release text default 'a9f2')
returns setof text
language sql
set search_path = ''
as $$
  select r.status || ' ' || r.attempts
  from api.worker_record_proof(tests.k('5c01'), tests.k('c901'), p_claim, tests.k(p_release), p_hash, p_outcome, '{"code": "live_not_confirmed"}', p_now) r
$$;
create function tests.claim_again() returns void
language sql
set search_path = ''
as $$ update cms.site_entry_proofs set claimed_at = '2026-12-20 12:00+00' where site_id = tests.k('5c01') and entry_id = tests.k('c901') $$;
grant execute on function tests.record(text, text, timestamptz, timestamptz, text) to service_role;
select tests.act_as_service();
select is(tests.outcome($$ select tests.record('h901-2', 'fine') $$),
  '22023 p_outcome must be confirmed, nothing_checked, missed or outdated', 'record: an unknown outcome is refused');
select is_empty($$ select tests.record('h901-2', 'confirmed', p_claim => '2026-12-20 11:59+00') $$, 'record: nothing under another claim');
select is_empty($$ select tests.record('h901-1', 'confirmed') $$, 'record: nothing for another hash than the row''s');
select is_empty($$ select tests.record('h901-2', 'confirmed', p_release => 'a9f1') $$, 'record: nothing for another release than the row''s');
select is(tests.proof('5c01', 'c901'), '9002 present h901-2 pending 0', 'record: the row is as it was');
select results_eq($$ select tests.record('h901-2', 'missed') $$, array['pending 1'], 'record: a miss counts one attempt');
select is((select next_attempt_at from cms.site_entry_proofs where site_id = tests.k('5c01') and entry_id = tests.k('c901')),
  '2026-12-20 12:02+00'::timestamptz, 'record: the next is due a minute later');
select is_empty($$ select tests.record('h901-2', 'confirmed') $$, 'record: the claim is spent');
select tests.act_as_owner();
select tests.claim_again();
select tests.act_as_service();
select results_eq($$ select tests.record('h901-2', 'outdated', '2026-12-20 12:03+00') $$, array['pending 2'], 'record: content the site''s release no longer holds counts as a miss, so that it ends');
select is((select next_attempt_at from cms.site_entry_proofs where site_id = tests.k('5c01') and entry_id = tests.k('c901')),
  '2026-12-20 13:03+00'::timestamptz, 'record: and is looked at again in an hour, unless a release reopens it');
select tests.act_as_owner();
update cms.site_entry_proofs set attempts = 9 where site_id = tests.k('5c01') and entry_id = tests.k('c901');
select tests.claim_again();
select tests.act_as_service();
select results_eq($$ select tests.record('h901-2', 'outdated', '2026-12-20 12:04+00') $$, array['unconfirmed 10'], 'record: the tenth time ends it');
select tests.act_as_owner();
update cms.site_entry_proofs set status = 'pending' where site_id = tests.k('5c01') and entry_id = tests.k('c901');
update cms.site_entry_proofs set attempts = 9 where site_id = tests.k('5c01') and entry_id = tests.k('c901');
select tests.claim_again();
select tests.act_as_service();
select results_eq($$ select tests.record('h901-2', 'missed', '2026-12-20 12:04+00') $$, array['unconfirmed 10'], 'record: the tenth miss ends it');
select tests.act_as_owner();
update cms.site_entry_proofs set attempts = 3, status = 'pending' where site_id = tests.k('5c01') and entry_id = tests.k('c901');
select tests.claim_again();
select tests.act_as_service();
select results_eq($$ select tests.record('h901-2', 'missed', '2026-12-21 12:01+00') $$, array['unconfirmed 4'], 'record: and so does one 24 hours after the first');
select tests.act_as_owner();
update cms.site_entry_proofs set attempts = 3, status = 'pending' where site_id = tests.k('5c01') and entry_id = tests.k('c901');
select tests.claim_again();
select tests.act_as_service();
select results_eq($$ select tests.record('h901-2', 'confirmed') $$, array['confirmed 4'], 'record: a pass confirms it');

select tests.act_as_owner();
update cms.site_order_proofs set claimed_at = '2026-12-20 12:00+00' where site_id = tests.k('5c01');
select tests.act_as_service();
select is_empty($$ select * from api.worker_record_order_proof(tests.k('5c01'), 'card', '2026-12-20 12:00+00', tests.k('a9f1'), 'confirmed', null, now()) $$,
  'record order: nothing for another release than the row''s');
select results_eq($$ select * from api.worker_record_order_proof(tests.k('5c01'), 'card', '2026-12-20 12:00+00', tests.k('a9f2'), 'missed', '{"code": "x"}', '2026-12-20 12:01+00') $$,
  $$ values ('pending', 1) $$, 'record order: a miss is scheduled');
select is_empty($$ select * from api.worker_record_order_proof(tests.k('5c01'), 'card', '2026-12-20 12:00+00', tests.k('a9f2'), 'confirmed', null, now()) $$,
  'record order: the claim is spent');

-- ---------------------------------------------------------------------------
-- 4. A delivery's outcomes, on site 5c02 (c901 pending of #9002, c902 confirmed and c903 pending of #9001).
select tests.act_as_owner();
create function tests.delivered(p_release text, p_entry text, p_outcome text, p_hash text, p_site text default '5c02')
returns table (entry_id uuid, release_number int, status text, attempts int)
language sql
set search_path = ''
as $$
  select * from api.worker_record_delivery_proofs(tests.k(p_release), tests.k(p_site),
    pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('entry_id', tests.k(p_entry), 'outcome', p_outcome, 'content_hash', p_hash, 'error', null)),
    '2026-12-20 12:00+00')
$$;
grant execute on function tests.delivered(text, text, text, text, text) to service_role;
select tests.act_as_service();
select is(tests.outcome($$ select * from tests.delivered('a9f2', 'c901', 'released', 'h901-2') $$), '22023 p_results holds a malformed element',
  'delivery: only an outcome of a check is taken');
select is(tests.outcome($$ select * from tests.delivered('a9f3', 'c904', 'confirmed', 'h904-3') $$), 'P0001 forbidden', 'delivery: a delivered release only');
select is(tests.outcome($$ select * from tests.delivered('a9f5', 'c950', 'confirmed', 'h950') $$), 'P0001 forbidden', 'delivery: a site of the release''s tenant only');
select results_eq($$ select * from tests.delivered('a9f1', 'c901', 'confirmed', 'h901-1') $$, $$ values (tests.k('c901'), 9002, 'pending', 0) $$,
  'delivery: an older release''s late result leaves the newer row as it is, and says which release it is about');
select results_eq($$ select * from tests.delivered('a9f2', 'c901', 'confirmed', 'h901-1') $$, $$ values (tests.k('c901'), 9002, 'pending', 0) $$,
  'delivery: a pass for another hash is not recorded');
select results_eq($$ select * from tests.delivered('a9f2', 'c901', 'missed', null) $$, $$ values (tests.k('c901'), 9002, 'pending', 1) $$,
  'delivery: a miss counts one attempt');
select results_eq($$ select * from tests.delivered('a9f2', 'c901', 'confirmed', 'h901-2') $$, $$ values (tests.k('c901'), 9002, 'confirmed', 2) $$,
  'delivery: the retry that passes confirms it');
select results_eq($$ select * from tests.delivered('a9f2', 'c901', 'missed', null) $$, $$ values (tests.k('c901'), 9002, 'confirmed', 2) $$,
  'delivery: a later miss does not undo a proof');
select results_eq($$ select * from tests.delivered('a9f2', 'c905', 'confirmed', 'h905') $$, $$ values (tests.k('c905'), null::int, null::text, null::int) $$,
  'delivery: an entry the release did not change has no proof, and gets none');

-- ---------------------------------------------------------------------------
-- 5. The second look, at c901 on 5c02 (just confirmed by its delivery at 12:00).
select tests.act_as_owner();
create function tests.second(p_entry text default 'c901', p_site text default '5c02') returns text
language sql
set search_path = ''
as $$
  select pg_catalog.concat_ws(' ', x.status, x.proven_by, coalesce(x.second_status, '-'),
           coalesce(pg_catalog.to_char(x.second_due_at at time zone 'UTC', 'HH24:MI'), '-'))
  from cms.site_entry_proofs x where x.site_id = tests.k(p_site) and x.entry_id = tests.k(p_entry)
$$;
create function tests.look(p_outcome text, p_now timestamptz, p_hash text default 'h901-2') returns setof text
language sql
set search_path = ''
as $$
  select coalesce(r.second_status, '-') || ' ' || r.retried
  from api.worker_record_second_look(tests.k('5c02'), tests.k('c901'), '2026-12-20 12:05+00', tests.k('a9f2'), p_hash, p_outcome, '{"code": "live_not_confirmed"}', p_now) r
$$;
create function tests.claim_second() returns void
language sql
set search_path = ''
as $$ update cms.site_entry_proofs set claimed_at = '2026-12-20 12:05+00' where site_id = tests.k('5c02') and entry_id = tests.k('c901') $$;
grant execute on function tests.second(text, text), tests.look(text, timestamptz, text) to service_role;
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, live_status)
values (tests.k('a9f2'), tests.k('5c02'), tests.tenant('labak'), 'ok', 1, 'ok');
select is(tests.second(), 'confirmed delivery - 12:05', 'second look: a delivery''s pass calls for one five minutes later');
select is(tests.second('c901', '5c01'), 'confirmed sweep - -', 'second look: the sweep''s own pass calls for none');

-- Pending and due: c903 on 5c02 alone.
update cms.site_order_proofs set status = 'confirmed';
update cms.site_entry_proofs set status = 'confirmed', proven_by = 'sweep' where status = 'pending' and site_id = tests.k('5c01');
update cms.site_entry_proofs set claimed_at = null, next_attempt_at = null;
select tests.act_as_service();
select is_empty($$ select * from api.worker_claim_proofs('2026-12-20 12:04+00', 10) where kind = 'second' $$, 'second look: not before it is due');
select tests.act_as_owner();
update cms.site_entry_proofs set claimed_at = null;
select tests.act_as_service();
select results_eq($$ select kind, entry_id from api.worker_claim_proofs('2026-12-20 12:05+00', 1) $$, $$ values ('entry', tests.k('c903')) $$,
  'second look: a pending proof comes first');
select results_eq($$ select kind, entry_id, expect, content_hash, current_release_number from api.worker_claim_proofs('2026-12-20 12:05+00', 10) $$,
  $$ values ('second', tests.k('c901'), 'present', 'h901-2', 9002) $$, 'second look: and then it is claimed');

select tests.act_as_owner();
select tests.claim_second();
select tests.act_as_service();
select is(tests.outcome($$ select tests.look('nothing_checked', now()) $$), '22023 p_outcome must be confirmed, missed, released or moved',
  'second look: an unknown outcome is refused');
select is_empty($$ select tests.look('confirmed', now(), 'h901-1') $$, 'second look: nothing for another hash than the row''s');
select is_empty($$ select * from api.worker_record_proof(tests.k('5c02'), tests.k('c901'), '2026-12-20 12:05+00', tests.k('a9f2'), 'h901-2', 'missed', null, now()) $$,
  'second look: its claim records no check on a proof that is settled');
select results_eq($$ select tests.look('missed', '2026-12-20 12:06+00') $$, array['missed false'], 'second look: a miss is recorded');
select is(tests.second(), 'confirmed delivery missed 12:11', 'second look: beside the proof, which stands, with one retry due');
select tests.act_as_owner();
select tests.claim_second();
select tests.act_as_service();
select is((select count(*)::int from tests.look('released', '2026-12-20 12:11+00')), 1, 'second look: one that was not made is released');
select is(tests.second(), 'confirmed delivery missed 13:11', 'second look: and is due again in an hour');
select tests.act_as_owner();
select tests.claim_second();
select tests.act_as_service();
select is((select count(*)::int from tests.look('released', '2026-12-21 12:01+00')), 1, 'second look: not for ever');
select is(tests.second(), 'confirmed delivery missed -', 'second look: a day after the proof, none is due');
select tests.act_as_owner();
update cms.site_entry_proofs set second_due_at = '2026-12-20 12:11+00' where site_id = tests.k('5c02') and entry_id = tests.k('c901');
select tests.claim_second();
select tests.act_as_service();
select results_eq($$ select tests.look('missed', '2026-12-20 12:12+00') $$, array['missed true'], 'second look: the retry''s miss');
select is(tests.second(), 'confirmed delivery missed -', 'second look: stands, and no more are due');
select tests.act_as_owner();
update cms.site_entry_proofs set second_due_at = '2026-12-20 12:11+00' where site_id = tests.k('5c02') and entry_id = tests.k('c901');
select tests.claim_second();
select tests.act_as_service();
select results_eq($$ select tests.look('confirmed', '2026-12-20 12:12+00') $$, array['confirmed true'], 'second look: a retry that passes says that it was one');
select tests.act_as_owner();
update cms.site_entry_proofs set second_due_at = '2026-12-20 12:11+00', second_status = null, second_error = null
where site_id = tests.k('5c02') and entry_id = tests.k('c901');
select tests.claim_second();
select tests.act_as_service();
select is((select count(*)::int from tests.look('moved', '2026-12-20 12:12+00')), 1, 'second look: where the content has moved on');
select is(tests.second(), 'confirmed delivery - -', 'second look: nothing is recorded, and none is due');

-- ---------------------------------------------------------------------------
-- 6. An opening that was lost: #9006 changed c904 and removed c902 and was never opened; #9007, the
-- latest, changed nothing. 5c01's first delivery is #9001, 5c02's is #9002.
select tests.act_as_owner();
select ok((select bool_and(proofs_opened_at is not null) from cms.releases where number in (9001, 9002, 9500)), 'opened: a release whose proofs were opened says so');
insert into cms.releases (id, tenant_id, number, status, bundle_path, delivered_at)
values (tests.k('a9f6'), tests.tenant('labak'), 9006, 'delivered', 'b/9006.json', '2026-12-20 12:00+00'),
       (tests.k('a9f7'), tests.tenant('labak'), 9007, 'delivered', 'b/9007.json', '2026-12-20 12:00+00'),
       (tests.k('a9f8'), tests.tenant('demo'), 9508, 'delivered', 'b/9508.json', '2026-12-20 12:00+00');
insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash)
values (tests.tenant('labak'), tests.k('a9f6'), tests.k('c904'), 'added', 'h904-6'),
       (tests.tenant('labak'), tests.k('a9f6'), tests.k('c902'), 'removed', null);
update cms.site_entry_proofs set status = 'confirmed', proven_by = 'sweep' where entry_id = tests.k('c902');
select tests.act_as_service();
select is(tests.outcome($$ select * from api.worker_releases_to_open(null) $$), '22023 p_now is required', 'to open: p_now is required');
select is_empty($$ select * from api.worker_releases_to_open('2026-12-20 12:06+00') $$, 'to open: not while its own worker may still run');
select results_eq($$ select release_id, tenant_slug, release_number, bundle_path, previous_bundle_path from api.worker_releases_to_open('2026-12-20 12:07+00') $$,
  $$ values (tests.k('a9f7'), 'labak', 9007, 'b/9007.json', 'b/9006.json') $$,
  'to open: the latest release of a tenant with an active site, and no other');
select results_eq($$ select * from api.worker_open_proofs(tests.k('a9f7'), jsonb_build_array(tests.gone('c902')), '[{"type": "card", "pages": null}]') $$,
  $$ values (4, 0) $$, 'open: what an earlier release should have opened is opened, on each site');
select is(tests.proof('5c01', 'c904'), '9006 present h904-6 pending 0', 'open: about the release that changed it');
select is(tests.proof('5c02', 'c902'), '9006 absent - pending 0', 'open: a proof of content that was replaced meanwhile does not stay confirmed');
select is((select absent_checks ->> 'unchecked' from cms.site_entry_proofs where site_id = tests.k('5c01') and entry_id = tests.k('c902')), 'true',
  'open: an entry an earlier release removed has no checks, whatever the caller names for it');
select is(tests.proof('5c01', 'c901'), '9002 present h901-2 confirmed 4', 'open: a row at its entry''s newest change is left alone');
select isnt_empty($$ select * from api.worker_releases_to_open('2026-12-20 12:07+00') $$, 'to open: a release with an order the module could not say stays to be opened');
select is_empty($$ select * from api.worker_releases_to_open('2026-12-20 13:05+00') $$, 'to open: after an hour no longer every minute');
select isnt_empty($$ select * from api.worker_releases_to_open('2026-12-20 14:04+00') $$, 'to open: but early in each hour');
select results_eq($$ select * from api.worker_open_proofs(tests.k('a9f7'), '[]', '[]') $$, $$ values (0, 0) $$, 'open: again, with nothing left to open');
select is_empty($$ select * from api.worker_releases_to_open('2026-12-20 12:07+00') $$, 'to open: and then it is done');
select tests.act_as_owner();
insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
values (tests.k('5c04'), tests.tenant('labak'), 'https://5c04.example.is', 'https://5c04.example.is/api', gen_random_uuid(), true);
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, live_status)
values (tests.k('a9f7'), tests.k('5c04'), tests.tenant('labak'), 'ok', 1, 'ok');
select tests.act_as_service();
select is((select entries from api.worker_open_proofs(tests.k('a9f7'), '[]', '[]')), 0, 'open: nothing from before a site''s first delivery');
select tests.act_as_owner();

-- An order that went there and back: #9101 and #9103 have the same one, #9102 another, opened last.
insert into cms.releases (id, tenant_id, number, status, bundle_path, delivered_at)
select tests.k(k), tests.tenant('labak'), n, 'delivered', 'b/' || n || '.json', now()
from (values ('a9e1', 9101), ('a9e2', 9102), ('a9e3', 9103), ('a9e4', 9104), ('a9e5', 9105), ('a9e6', 9106), ('a9e7', 9107)) as v (k, n);
create function tests.open_tile(p_release text, p_id text) returns int
language sql
set search_path = ''
as $$ select orders from api.worker_open_proofs(tests.k(p_release), '[]', pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'type', 'tile', 'pages', pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('path', '/t', 'ids', pg_catalog.jsonb_build_array(p_id)))))) $$;
grant execute on function tests.open_tile(text, text) to service_role;
select tests.act_as_service();
select is(tests.open_tile('a9e1', 'a'), 3, 'open: a new order on each of the three active sites');
select tests.act_as_owner();
update cms.site_order_proofs set status = 'confirmed', attempts = 1 where type = 'tile';
select tests.act_as_service();
select tests.open_tile('a9e3', 'a');
select is(tests.order_proof('5c01', 'tile'), '9103 v- pending 0',
  'open: the same order after a release that was not opened: shown before, but maybe not since, so it starts over');
select is(tests.open_tile('a9e2', 'b'), 0, 'open: the release in between, opened last, opens nothing');
select is(tests.order_proof('5c01', 'tile'), '9103 v- pending 0', 'open: and the newer release''s row stands');
select tests.act_as_owner();
update cms.site_order_proofs set status = 'confirmed', attempts = 1, claimed_at = now() where type = 'tile';
select tests.act_as_service();
select tests.open_tile('a9e4', 'a');
select is((select tests.order_proof('5c01', 'tile') || ' ' || (claimed_at is null) from cms.site_order_proofs where site_id = tests.k('5c01') and type = 'tile'),
  '9104 v- confirmed 1 true', 'open: the same order in the very next release keeps its proof, and a check under way no longer counts');
select tests.act_as_owner();
update cms.releases set proofs_opened_at = now() where number = 9105;
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, live_status)
values (tests.k('a9e5'), tests.k('5c01'), tests.tenant('labak'), 'ok', 1, 'ok');
select tests.act_as_service();
select tests.open_tile('a9e6', 'a');
select is(tests.order_proof('5c01', 'tile') || ', ' || tests.order_proof('5c02', 'tile'), '9106 v- confirmed 1, 9106 v- pending 0',
  'open: over a release in between it keeps its proof only where that release reached the site');
select tests.act_as_owner();
update cms.site_order_proofs set status = 'unconfirmed', attempts = 10 where type = 'tile';
select tests.act_as_service();
select tests.open_tile('a9e7', 'a');
select is(tests.order_proof('5c01', 'tile'), '9107 v- pending 0', 'open: an unconfirmed order is tried again with the next release');
select tests.act_as_owner();
delete from cms.site_order_proofs where type = 'tile';

-- ---------------------------------------------------------------------------
-- 7. RLS, the status an editor sees, and the cascade.
select tests.act_as(tests.persona('editor_labak'));
select is((select count(*)::int from cms.site_entry_proofs) + (select count(*)::int from cms.site_order_proofs), 10, 'an editor reads their own tenant''s proofs');
select tests.act_as(tests.persona('editor_demo'));
select is((select count(*)::int from cms.site_entry_proofs) + (select count(*)::int from cms.site_order_proofs), 0, 'and another tenant''s editor none');
-- Stage 2b's content_proof reads the proofs only behind its switch, which no migration turns on
-- (20261227100000_status_by_content_proofs; 138_status_by_content_proofs).
select tests.act_as(tests.persona('editor_labak'));
select is((select count(*)::int from api.publication_status where content_proof is not null), 0,
  'no status an editor sees reads a proof while status_by_content is off');
select tests.act_as_owner();
delete from cms.publish_requests where entry_id = tests.k('c901');
delete from cms.entries where id = tests.k('c901');
select is((select count(*)::int from cms.site_entry_proofs where entry_id = tests.k('c901')), 0, 'an entry''s proofs go with its permanent deletion');

select * from finish();
rollback;
