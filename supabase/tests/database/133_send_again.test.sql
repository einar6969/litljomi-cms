-- supabase/tests/database/133_send_again.test.sql
-- „Send again“ (20261220170000 to 20261220170200; decision 107, point 4;
-- docs/plans/publishing-architecture.md, sections 2.4 and 3.6, stage 5; spec §4.6, §6, §7.4):
--   1. The wider check, and the functions' form and grants.
--   2. Dark: refused with no switch row, with another tenant's row, for every role; nothing is written.
--   3. api.request_redeliver with the switch on: what it names and what it refuses.
--   4. api.worker_commit_redeliver: commits and writes nothing but its request; superseded; rejected; a
--      withdrawal wins whatever the times; the other two commits refuse the action.
--   5. api.publication_status and api.worker_entry_check_candidates with the third value.
--   6. api.worker_prove_again.
-- Two sessions at once are in concurrency.test.ts; the worker's path in send-again.integration.test.ts.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx), tenant labak:
--   c331  published at draft version 2 (revision d331), its draft at 4
--   c332  never published            c333  published, then withdrawn
--   c334  published and in the trash (its unpublish not committed yet)
--   c335  published before the site a331 was connected (sections 5 and 6)
begin;
\ir _helpers.sql
select plan(95);

create function tests.k(p_key text) returns uuid
language sql
set search_path = ''
as $$ select ('00000000-0000-4000-8000-00000000' || p_key)::uuid $$;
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
create function tests.ask(p_entry text, p_version int) returns text
language sql
set search_path = ''
as $$ select tests.outcome(pg_catalog.format('select api.request_redeliver(%L, %L)', tests.k(p_entry), p_version)) $$;
-- The state of everything a send again must not touch: the entry, its draft, how many revisions it has.
create function tests.untouched(p_entry text) returns text
language sql
set search_path = ''
as $$
  select pg_catalog.concat(pg_catalog.to_jsonb(e), pg_catalog.to_jsonb(d), (select pg_catalog.count(*) from cms.revisions r where r.entry_id = e.id))
  from cms.entries e join cms.drafts d on d.entry_id = e.id where e.id = tests.k(p_entry)
$$;
-- A request in the state the worker's commit takes it in, asked p_minutes ago.
create function tests.put(p_id text, p_entry text, p_action text, p_version int, p_minutes int, p_status text default 'validating')
returns void
language sql
set search_path = ''
as $$
  insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, claimed_at, attempts)
  values (tests.k(p_id), tests.tenant('labak'), tests.k(p_entry), case when p_action = 'redeliver' then 'publish' else p_action end, p_version, tests.persona('editor_labak'),
          pg_catalog.now() - pg_catalog.make_interval(mins => p_minutes), p_status,
          case when p_status <> 'pending' then pg_catalog.now() end, case when p_status = 'pending' then 0 else 1 end);
  -- The trigger on the insert of a send again (sections 2 and 3) refuses and dates it; a fixture is put past it.
  update cms.publish_requests r set action = p_action where r.id = tests.k(p_id) and p_action = 'redeliver';
$$;
create function tests.ended(p_id text) returns text
language sql
set search_path = ''
as $$ select pg_catalog.concat_ws(' ', r.status, r.error::text, r.revision_id, r.release_id) from cms.publish_requests r where r.id = tests.k(p_id) $$;
grant execute on function tests.k(text), tests.outcome(text), tests.ask(text, int), tests.ended(text)
  to anon, authenticated, service_role;

select tests.seed();
update cms.publish_requests set status = 'failed' where status in ('pending', 'validating');
insert into cms.entries (id, tenant_id, type, slug, created_by)
select tests.k(k), tests.tenant('labak'), 'news', k, tests.persona('editor_labak')
from unnest(array['c331', 'c332', 'c333', 'c334', 'c335']) as k;
insert into cms.drafts (entry_id, tenant_id, schema_version, data, updated_by)
select tests.k(k), tests.tenant('labak'), 1, '{}', tests.persona('editor_labak')
from unnest(array['c331', 'c332', 'c333', 'c334', 'c335']) as k;
update cms.drafts set data = '{"n": 2}' where entry_id = tests.k('c331');
update cms.drafts set data = '{"n": 3}' where entry_id = tests.k('c331');
update cms.drafts set data = '{"n": 4}' where entry_id = tests.k('c331');
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by, committed_at)
select tests.k(r), tests.tenant('labak'), tests.k(e), v, 1, '{}', 'Birt', tests.persona('editor_labak'), now() - interval '1 day'
from (values ('d331', 'c331', 2), ('d333', 'c333', 1), ('d334', 'c334', 1), ('d335', 'c335', 1)) as x (r, e, v);
update cms.entries e set published_rev_id = tests.k('d' || right(e.slug, 3)), published_draft_version = case when e.slug = 'c331' then 2 else 1 end,
                         first_published_at = '2026-01-01', last_published_at = '2026-02-01'
where e.id in (tests.k('c331'), tests.k('c333'), tests.k('c334'), tests.k('c335'));
update cms.entries set published_rev_id = null, published_draft_version = null where id = tests.k('c333');
update cms.entries set archived_at = now() where id = tests.k('c334');
create temporary table before on commit drop as select tests.untouched('c331') as state;

-- ---------------------------------------------------------------------------
-- 1. The check, the functions.
select set_eq($$ select conname::text, convalidated from pg_catalog.pg_constraint
                 where conrelid = 'cms.publish_requests'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ 'action' $$,
  $$ values ('publish_requests_action_known', true) $$, 'one check on action, validated; the narrower one is gone');
select is(tests.outcome($$ insert into cms.publish_requests (tenant_id, entry_id, action, requested_by)
                           values (tests.tenant('labak'), tests.k('c331'), 'republish', tests.persona('editor_labak')) $$) ~ '^23514', true,
  'a fourth action is still refused');
select is_empty($$ select p.oid::regprocedure from pg_catalog.pg_proc p
                   where p.oid in ('private.redeliver_requested()'::regprocedure, 'api.request_redeliver(uuid, int)'::regprocedure, 'api.worker_commit_redeliver(uuid)'::regprocedure,
                                   'api.worker_prove_again(uuid)'::regprocedure, 'api.worker_entry_check_candidates(uuid)'::regprocedure)
                     and (p.prosecdef or not p.proconfig @> array['search_path=""']) $$,
  'every function is SECURITY INVOKER with search_path = ''''');
select set_eq($$ select p.proname::text, case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end
                 from pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
                 where p.oid in ('api.request_redeliver(uuid, int)'::regprocedure, 'api.worker_commit_redeliver(uuid)'::regprocedure,
                                 'api.worker_prove_again(uuid)'::regprocedure, 'api.worker_entry_check_candidates(uuid)'::regprocedure) $$,
  $$ values ('request_redeliver', 'postgres'), ('request_redeliver', 'authenticated'),
            ('worker_commit_redeliver', 'postgres'), ('worker_commit_redeliver', 'service_role'),
            ('worker_prove_again', 'postgres'), ('worker_prove_again', 'service_role'),
            ('worker_entry_check_candidates', 'postgres'), ('worker_entry_check_candidates', 'service_role') $$,
  'the request is authenticated''s, the others service_role''s, nobody else''s');

-- ---------------------------------------------------------------------------
-- 2. Dark.
select is_empty($$ select 1 from cms.feature_switches $$, 'no migration turned the switch on');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.ask('c331', 2), 'P0001 feature_off', 'no switch row: a member is refused');
select is(tests.ask('c332', null), 'P0001 feature_off', 'whatever the entry''s state');
select is(tests.ask('cfff', 1), 'P0001 not_found', 'an unknown entry');
select tests.act_as(tests.persona('editor_demo'));
select is(tests.ask('c331', 2), 'P0001 not_found', 'another tenant''s editor learns nothing');
select tests.act_as(tests.persona('outsider'));
select is(tests.ask('c331', 2), 'P0001 not_found', 'nor someone with no tenant');
select tests.act_as(tests.persona('revoked'));
select is(tests.ask('c331', 2), 'P0001 not_found', 'nor an editor whose membership ended');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is(tests.ask('c331', 2), 'P0001 not_found', 'nor a platform admin');
select tests.act_as_anon();
select is(tests.ask('c331', 2) ~ '^42501', true, 'anon may not call it');
select tests.act_as_service();
select is(tests.ask('c331', 2) ~ '^42501', true, 'nor may the worker');

select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('send_again', tests.tenant('demo')), ('asset_undo', null);
select tests.act_as(tests.persona('editor_labak'));
select is(tests.ask('c331', 2), 'P0001 feature_off', 'another tenant''s row, and another feature for all: still refused');
select tests.act_as_owner();
select is_empty($$ select 1 from cms.publish_requests where action = 'redeliver' $$, 'nothing was requested');
-- Past the function: authenticated holds INSERT on the table (the Data API doesn't reach it). Refused as well,
-- for every role, so that no such row ever stands beside a publish as its newer request.
create function tests.insert_one() returns text
language sql
set search_path = ''
as $$ select tests.outcome(pg_catalog.format('insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by) values (%L, %L, %L, 2, %L)',
                                             tests.tenant('labak'), tests.k('c331'), 'redeliver', tests.persona('editor_labak'))) $$;
grant execute on function tests.insert_one() to anon, authenticated, service_role;
select is(tests.insert_one(), 'P0001 feature_off', 'a row inserted past the function: refused, for the owner too');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.insert_one(), 'P0001 feature_off', 'for a member');
select tests.act_as_service();
select is(tests.insert_one(), 'P0001 feature_off', 'and for the worker');
select tests.act_as_owner();
select is_empty($$ select 1 from cms.publish_requests where action = 'redeliver' $$, 'none is there');

-- ---------------------------------------------------------------------------
-- 3. The request, with the switch on for labak.
update cms.feature_switches set tenant_id = tests.tenant('labak') where feature = 'send_again';
select tests.act_as_service();
select is(tests.insert_one(), '23514 publish_requests: no schedule asks for this', 'on: the worker still asks for none');
select tests.act_as(tests.persona('editor_demo'));
select is(tests.ask('c331', 2), 'P0001 not_found', 'on for labak: demo''s editor is refused as before');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.ask('c332', 1), 'P0001 not_published', 'an entry never published');
select is(tests.ask('c333', 1), 'P0001 not_published', 'an entry withdrawn');
select is(tests.ask('c334', 1), 'P0001 not_published', 'an entry in the trash, its withdrawal still to come');
select is(tests.ask('c331', 4), 'P0001 version_conflict', 'the draft''s version is not the published one');
select is(tests.ask('c331', null), 'P0001 version_conflict', 'no version');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.ask('c331', 2), 'P0001 tenant_inactive', 'a suspended tenant');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('labak');

create function tests.while_waiting(p_action text, p_status text) returns text
language plpgsql
set search_path = ''
as $$
declare v_result text;
begin
  perform tests.put('e301', 'c331', p_action, 4, 1, p_status);
  perform tests.act_as(tests.persona('editor_labak'));
  v_result := tests.ask('c331', 2);
  perform tests.act_as_owner();
  delete from cms.publish_requests r where r.id = tests.k('e301');
  return v_result;
end;
$$;
select is(tests.while_waiting(a, s), 'P0001 in_flight', format('refused while a %s is %s', a, s))
from unnest(array['publish', 'unpublish', 'redeliver']) a, unnest(array['pending', 'validating']) s;
select is_empty($$ select 1 from cms.publish_requests where entry_id = tests.k('c331') $$, 'none of the refusals wrote a request');

select tests.put('e302', 'c331', 'publish', 2, 60, 'committed');
update cms.publish_requests set revision_id = tests.k('d331') where id = tests.k('e302');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.ask('c331', 2), 'ok', 'a published entry with unpublished changes can be sent again as it is on the site');
select is(tests.ask('c331', 2), 'P0001 in_flight', 'twice: the second is refused while the first waits');
select is(tests.insert_one(), 'P0001 in_flight', 'also past the function');
select tests.act_as_owner();
select results_eq($$ select draft_version, requested_by, status, revision_id, attempts from cms.publish_requests where action = 'redeliver' $$,
  $$ values (2, tests.persona('editor_labak'), 'pending', null::uuid, 0) $$, 'the request names the published version and its requester');
select is((select details ->> 'action' from cms.audit_log where action = 'publish_request.created' and target_id = (select id from cms.publish_requests where action = 'redeliver')),
  'redeliver', 'and the audit log records it as what it is');
update cms.publish_requests set id = tests.k('e310') where action = 'redeliver';

-- Its date: never later than a publish that began before it ended and could not be seen.
select ok((select r.requested_at between clock_timestamp() - interval '15 seconds' and clock_timestamp() - interval '5 seconds'
           from cms.publish_requests r where r.id = tests.k('e310')),
  'the entry''s newest request is an hour old: dated five seconds ago, by the clock');
select ok((select coalesce(bool_and(pg_catalog.split_part(c, '=', 2)::interval < interval '5 seconds'), false) and count(*) = 1
           from pg_roles r, unnest(r.rolconfig) as c where r.rolname = 'authenticated' and c like 'statement_timeout=%'),
  'the role that asks has a statement timeout shorter than those five seconds');
select is((select count(*)::int from cms.publish_requests r, pg_catalog.pg_trigger g
           where r.id = tests.k('e302') and g.tgrelid = 'cms.publish_requests'::regclass
             and g.tgname = 'publish_requests_redeliver' and pg_get_triggerdef(g.oid) ~ 'WHEN .*redeliver'), 1,
  'and only a send again goes through that trigger');
-- The entry's newest request decided p_seconds ago by the clock: the send again is refused, or 'dated'
-- when it is dated five seconds before the clock, after that request (20261221110000_send_again_dating).
create function tests.asked_after(p_seconds int) returns text
language plpgsql
set search_path = ''
as $$
declare v_outcome text; v_ok boolean;
begin
  insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, claimed_at, attempts)
  values (tests.k('e303'), tests.tenant('labak'), tests.k('c335'), 'publish', 1, tests.persona('editor_labak'),
          pg_catalog.clock_timestamp() - pg_catalog.make_interval(secs => p_seconds), 'committed', pg_catalog.now(), 1);
  perform tests.act_as(tests.persona('editor_labak'));
  v_outcome := tests.ask('c335', 1);
  perform tests.act_as_owner();
  select b.requested_at > a.requested_at and b.requested_at <= pg_catalog.clock_timestamp() - interval '5 seconds' into v_ok
  from cms.publish_requests a, cms.publish_requests b
  where a.id = tests.k('e303') and b.entry_id = a.entry_id and b.action = 'redeliver';
  delete from cms.publish_requests r where r.entry_id = tests.k('c335');
  return case when v_outcome = 'ok' and v_ok then 'dated' else v_outcome end;
end;
$$;
select is(tests.asked_after(1), 'P0001 in_flight', 'the entry''s newest request is a second old: refused, as while it was on its way');
select is(tests.asked_after(4), 'P0001 in_flight', 'and four seconds old');
select is(tests.asked_after(7), 'dated', 'seven seconds old: dated five seconds ago by the clock, after it');

-- ---------------------------------------------------------------------------
-- 4. The commit.
select tests.act_as_service();
select is(tests.outcome($$ select api.worker_commit_redeliver(tests.k('e310')) $$), 'P0001 forbidden', 'one not claimed');
select is((api.worker_claim_request(tests.k('e310'))).status, 'validating', 'the claim takes it as any request');
select is(api.worker_read_request(tests.k('e310')) -> 'request' ->> 'action', 'redeliver', 'and the read hands its action over');
select is(tests.outcome($$ select api.worker_commit_publish(tests.k('e310'), 2, 1, 'T', null) $$), 'P0001 forbidden', 'the publish''s commit refuses it');
select is(tests.outcome($$ select api.worker_commit_unpublish(tests.k('e310')) $$), 'P0001 forbidden', 'and the unpublish''s');
select is(tests.outcome($$ select api.worker_commit_redeliver(tests.k('e302')) $$), 'P0001 forbidden', 'and this one refuses a publish');
select is(tests.outcome($$ select api.worker_commit_redeliver(tests.k('effe')) $$), 'P0001 not_found', 'an unknown request');
select is(api.worker_commit_redeliver(tests.k('e310')), 'committed', 'it commits');
select is(tests.ended('e310'), 'committed ' || tests.k('d331'), 'naming the published revision, in no release yet');
select ok(api.worker_has_unreleased_commits(tests.tenant('labak')), 'the next build carries it');
select is(tests.outcome($$ select api.worker_commit_redeliver(tests.k('e310')) $$), 'P0001 forbidden', 'once');
select tests.act_as_owner();
select is(tests.untouched('c331'), (select state from before), 'the entry, its pointer and times, its draft and its revisions are as they were');
delete from cms.publish_requests where id = tests.k('e310');

-- Each case: a request beside it, then its own (asked 10 minutes ago).
create function tests.commit_beside(p_other_action text, p_other_minutes int, p_other_status text, p_version int default 2) returns text
language plpgsql
set search_path = ''
as $$
declare v_result text;
begin
  if p_other_action is not null then perform tests.put('e321', 'c331', p_other_action, 4, p_other_minutes, p_other_status); end if;
  perform tests.put('e320', 'c331', 'redeliver', p_version, 10);
  perform tests.act_as_service();
  perform api.worker_commit_redeliver(tests.k('e320'));
  perform tests.act_as_owner();
  v_result := tests.ended('e320');
  delete from cms.publish_requests r where r.id in (tests.k('e320'), tests.k('e321'));
  return v_result;
end;
$$;
select is(tests.commit_beside(a, 5, s), format('superseded {"code": "superseded", "newer_request_id": "%s"}', tests.k('e321')),
          format('a newer %s (%s) decides it', a, s))
from (values ('publish', 'pending'), ('publish', 'failed_validation'), ('unpublish', 'pending'), ('unpublish', 'committed'), ('redeliver', 'committed')) as v (a, s);
select is(tests.commit_beside('unpublish', 20, s), format('superseded {"code": "superseded", "unpublish_request_id": "%s"}', tests.k('e321')),
          format('an older unpublish still %s wins too', s))
from unnest(array['pending', 'validating']) as s;
select is(tests.commit_beside('unpublish', 20, 'rejected'), 'committed ' || tests.k('d331'), 'one that ended without committing doesn''t');
select is(tests.commit_beside(null, 0, null, 1), 'superseded {"code": "superseded", "published_version": 2, "requested_version": 1}',
  'published anew meanwhile: the version it names is not the published one');
update cms.entries set published_rev_id = null, published_draft_version = null where id = tests.k('c331');
select is(tests.commit_beside(null, 0, null), 'superseded {"code": "superseded", "published_version": null, "requested_version": 2}',
  'withdrawn meanwhile');
select is((select published_rev_id from cms.entries where id = tests.k('c331')), null::uuid, 'and the entry is not brought back');
update cms.entries set published_rev_id = tests.k('d331'), published_draft_version = 2, archived_at = now() where id = tests.k('c331');
select is(tests.commit_beside(null, 0, null) ~ '^superseded ', true, 'in the trash');
update cms.entries set archived_at = null where id = tests.k('c331');

update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select is(tests.commit_beside(null, 0, null), 'rejected {"code": "tenant_inactive"}', 'a tenant suspended meanwhile');
update cms.tenants set status = 'active' where id = tests.tenant('labak');
delete from cms.memberships where user_id = tests.persona('editor_labak');
select is(tests.commit_beside(null, 0, null), 'rejected {"code": "forbidden"}', 'a requester whose membership ended meanwhile');
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('editor_labak'));
delete from cms.feature_switches where feature = 'send_again';
select is(tests.commit_beside(null, 0, null), 'rejected {"code": "feature_off"}', 'the switch taken back meanwhile');
insert into cms.feature_switches (feature, tenant_id) values ('send_again', null);
select is(tests.commit_beside(null, 0, null), 'committed ' || tests.k('d331'), 'on for all tenants: it commits');

-- ---------------------------------------------------------------------------
-- 5. What an editor and the before-site checks read. The site a331 had its first delivery at #9303;
-- c331 and c335 were published in #9301 and #9302, before it.
delete from cms.publish_requests where tenant_id = tests.tenant('labak');
update cms.sites set active = false where tenant_id = tests.tenant('labak');
insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref) values
  (tests.k('a331'), tests.tenant('labak'), 'https://a.example', 'https://a.example/api', gen_random_uuid());
insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at)
select tests.k('b' || right(n::text, 3)), tests.tenant('labak'), n, 'delivered', n || '.json', now() - h, now() - h
from (values (9301, interval '9 hours'), (9302, interval '8 hours'), (9303, interval '7 hours'), (9304, interval '6 hours')) as v (n, h);
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notified_at, live_status)
select tests.k(r), tests.k('a331'), tests.tenant('labak'), 'ok', now(), 'ok' from unnest(array['b303', 'b304']) as r;
select tests.put('e331', 'c331', 'publish', 2, 560, 'committed');
select tests.put('e335', 'c335', 'publish', 1, 500, 'committed');
update cms.publish_requests set revision_id = tests.k('d331'), release_id = tests.k('b301') where id = tests.k('e331');
update cms.publish_requests set revision_id = tests.k('d335'), release_id = tests.k('b302') where id = tests.k('e335');

-- The request shown, the newest, the counts (live ok, check pending, not confirmed), and how many
-- minutes ago the content was asked for.
create function tests.shown(p_entry text) returns text
language sql
set search_path = ''
as $$
  select pg_catalog.concat_ws(' ', right(s.request_id::text, 4), s.action, s.status, right(s.latest_request_id::text, 4), s.latest_action,
                              s.sites_live_ok, s.sites_check_pending, s.sites_not_confirmed,
                              (extract(epoch from pg_catalog.now() - s.content_requested_at) / 60)::int)
  from api.publication_status s where s.entry_id = tests.k(p_entry)
$$;
create function tests.candidate(p_entry text) returns text
language sql
set search_path = ''
as $$ select right(c.request_id::text, 4) from api.worker_entry_check_candidates(tests.k('a331')) c where c.entry_id = tests.k(p_entry) $$;
grant execute on function tests.shown(text), tests.candidate(text) to authenticated, service_role;

select tests.act_as(tests.persona('editor_labak'));
select is(tests.shown('c335'), 'e335 publish committed e335 publish 0 1 1 500', 'published before the site: its own check decides');
select tests.act_as_owner();
select tests.put('e336', 'c335', 'redeliver', 1, 30, 'superseded');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.shown('c335'), 'e335 publish committed e336 redeliver 0 1 1 500', 'a superseded send again hides nothing, ends no check, and is still the newest request');
select tests.act_as_service();
select is(tests.candidate('c335'), 'e335', 'and the publish is still the sweep''s candidate');
select tests.act_as_owner();
select tests.put('e337', 'c335', 'publish', 1, 20, 'failed');
select tests.put('e338', 'c335', 'redeliver', 1, 10, 'superseded');
select tests.act_as_service();
select is(tests.candidate('c335'), null, 'a failed publish between them: no candidate, as before');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.shown('c335'), 'e337 publish failed e338 redeliver 0 0 0 20', 'and the failed publish is what is shown');
select tests.act_as_owner();
delete from cms.publish_requests where id in (tests.k('e336'), tests.k('e337'), tests.k('e338'));
select tests.put('e339', 'c335', 'redeliver', 1, 30, 'pending');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.shown('c335'), 'e339 redeliver pending e339 redeliver 0 0 0', 'on its way: no publication''s time yet');
select tests.act_as_owner();
update cms.publish_requests set status = 'committed', revision_id = tests.k('d335'), release_id = tests.k('b302') where id = tests.k('e339');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.shown('c335'), 'e339 redeliver committed e339 redeliver 0 1 1 500', 'sent again before the site was connected: its own check, and the publish''s time');
select is((select count(*)::int from api.revision_list where entry_id = tests.k('c335') and delivered), 1, 'one publication in the history, delivered, not two');
select tests.act_as_service();
select is(tests.candidate('c335'), 'e339', 'and it is the sweep''s candidate');
select tests.act_as_owner();
update cms.publish_requests set release_id = tests.k('b304') where id = tests.k('e339');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.shown('c335'), 'e339 redeliver committed e339 redeliver 1 0 0 500', 'delivered to the site: its own delivery is the state');
select tests.act_as_service();
select is(tests.candidate('c335'), null, 'and nothing is left to check');
select tests.act_as_owner();
select tests.put('e340', 'c335', 'unpublish', null, 5, 'committed');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.shown('c335') ~ '^e340 unpublish committed e340 unpublish', true, 'a withdrawal after it is what is shown');
select tests.act_as_owner();
delete from cms.publish_requests where id = tests.k('e340');

-- ---------------------------------------------------------------------------
-- 6. The proofs. #9304 carries c335's send again and c331's publish; c331 was sent again in #9303.
-- tests.prove(state of c335's proof, its release): how many rows start over, and the row afterwards.
insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref) values
  (tests.k('a332'), tests.tenant('labak'), 'https://b.example', 'https://b.example/api', gen_random_uuid());
update cms.publish_requests set release_id = tests.k('b304') where id = tests.k('e331');
select tests.put('e341', 'c331', 'redeliver', 2, 400, 'committed');
update cms.publish_requests set revision_id = tests.k('d331'), release_id = tests.k('b303') where id = tests.k('e341');
insert into cms.releases (id, tenant_id, number, status) values (tests.k('b305'), tests.tenant('labak'), 9305, 'building');
insert into cms.site_entry_proofs (site_id, entry_id, tenant_id, release_id, release_number, expect, content_hash, status, attempts, first_failed_at, next_attempt_at, claimed_at, last_error, updated_at)
select tests.k(s), tests.k(e), tests.tenant('labak'), tests.k('b302'), 9302, 'present', 'h-' || e, st, n, now(), due, now(), '{"code": "live_not_confirmed"}', now() - interval '7 hours'
from (values ('a331', 'c335', 'unconfirmed', 10, null::timestamptz), ('a332', 'c335', 'pending', 4, now() + interval '8 minutes'),
             ('a331', 'c331', 'unconfirmed', 10, null)) as v (s, e, st, n, due);
create function tests.proofs(p_entry text) returns text
language sql
set search_path = ''
as $$
  select pg_catalog.string_agg(pg_catalog.concat_ws(' ', right(x.site_id::text, 4), x.release_number, x.content_hash, x.status, x.attempts,
           case when pg_catalog.num_nonnulls(x.first_failed_at, x.next_attempt_at, x.claimed_at, x.last_error) > 0 then 'kept' end), ' / ' order by x.site_id)
  from cms.site_entry_proofs x where x.entry_id = tests.k(p_entry)
$$;
grant execute on function tests.proofs(text) to service_role;

select tests.act_as_service();
select is(tests.outcome($$ select api.worker_prove_again(null) $$) ~ '^22023', true, 'no release named');
select is(tests.outcome($$ select api.worker_prove_again(tests.k('bfff')) $$), 'P0001 not_found', 'an unknown release');
select is(tests.outcome($$ select api.worker_prove_again(tests.k('b305')) $$), 'P0001 forbidden', 'one still building');
select is(api.worker_prove_again(tests.k('b301')), 0, 'a release that sent nothing again');
select is(api.worker_prove_again(tests.k('b304')), 1, 'what this release sent again and had run out');
select is(tests.proofs('c335'), 'a331 9302 h-c335 pending 0 / a332 9302 h-c335 pending 4 kept',
  'it starts over, due now, about the same release and hash; on the other site one still being tried keeps its count and its schedule');
select is(api.worker_prove_again(tests.k('b304')), 0, 'asked again for the release: it has started over once');
select is(tests.proofs('c331'), 'a331 9302 h-c331 unconfirmed 10 kept', 'what it published, or another release sent again, is not its to touch');
select tests.act_as_owner();
delete from cms.site_entry_proofs;
insert into cms.site_entry_proofs (site_id, entry_id, tenant_id, release_id, release_number, expect, content_hash, absent_checks, status, attempts, last_error, updated_at)
select tests.k(s), tests.k('c335'), tests.tenant('labak'), tests.k(r), n, case when a is null then 'present' else 'absent' end, case when a is null then 'h' end, a, st, 3, '{}', now() - interval '7 hours'
from (values ('a331', 'b304', 9304, null::jsonb, 'unconfirmed'), ('a332', 'b302', 9302, '{"checks": []}', 'unconfirmed')) as v (s, r, n, a, st);
select tests.act_as_service();
select is(api.worker_prove_again(tests.k('b304')), 0, 'a row this release opened is its delivery''s, and one about a removal is another matter');
select tests.act_as_owner();

select * from finish();
rollback;
