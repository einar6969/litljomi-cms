-- supabase/tests/database/124_move_release.test.sql
-- A move reaches the site without a publish (decision 89; ED-32). Since the cleanup (decisions 107.5 and
-- 109.3; 20261227110000_selection_without_audit.sql, 20261227120000_audit_log_grant.sql) the sweep's
-- selection, api.worker_tenants_to_release_v3, finds a move by its type's order version, never in the
-- audit log: it lists an active tenant whose switch `shared_releases` is on once one of its published
-- entries was moved to a version above what its latest delivered release read, and the move is 30 s old.
-- No margin: a move a release didn't read is above what it recorded, however late it committed. The
-- version's trigger is in 128_release_record; the quiet period, the maximum wait and the minimum
-- interval over files and orders in 131_auto_releases. (Until the cleanup this file tested the audit
-- log's rule, its 15 s margin and service_role's grant there; 139_audit_log_grant shows the grant gone.)
--
-- The order version's trigger takes the wall clock, so each step sets the version's time itself, at
-- T = now(); the releases' created_at and p_now are set around T.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx):
--   labak entries c241 (published) and c242 (never published); release a241 delivered an hour ago,
--   having read `news` at no version. More releases are added per step.
begin;
\ir _helpers.sql
select plan(20);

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

-- Whether labak is listed at T + p_seconds, as the sweep asks (as service_role, with its intervals).
create function tests.listed(p_seconds int) returns boolean
language sql
set search_path = ''
as $$
  select exists (select 1 from api.worker_tenants_to_release_v3(now() + pg_catalog.make_interval(secs => p_seconds),
                                                                 interval '30 seconds', interval '120 seconds', interval '60 seconds') as t
                 where t.tenant_id = tests.tenant('labak'));
$$;
grant execute on function tests.listed(int) to service_role;

-- A release of labak's, created at T + p_seconds, that read `news` at p_order (null: read no order).
create function tests.release(p_key text, p_number int, p_status text, p_seconds int, p_order int default null,
                              p_next_attempt_seconds int default null)
returns void
language sql
set search_path = ''
as $$
  insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at, next_attempt_at, public_assets, inputs)
  values (tests.k(p_key), tests.tenant('labak'), p_number, p_status,
          case when p_status = 'delivered' then 'labak/releases/' || p_number || '.json' end,
          now() + pg_catalog.make_interval(secs => p_seconds),
          case when p_status = 'delivered' then now() + pg_catalog.make_interval(secs => p_seconds) end,
          case when p_next_attempt_seconds is not null then now() + pg_catalog.make_interval(secs => p_next_attempt_seconds) end,
          '{}',
          pg_catalog.jsonb_build_object('assets', '{}'::jsonb, 'order',
            case when p_order is null then '{}'::jsonb else pg_catalog.jsonb_build_object('news', p_order) end));
$$;
-- labak's `news` order: its version, last changed at T + p_seconds and waiting since then.
create function tests.order_at(p_seconds int) returns int
language sql
set search_path = ''
as $$
  update cms.type_orders set changed_at = now() + pg_catalog.make_interval(secs => p_seconds),
                             pending_since = now() + pg_catalog.make_interval(secs => p_seconds)
  where tenant_id = tests.tenant('labak') and type = 'news'
  returning version;
$$;

select tests.seed();
update cms.publish_requests set status = 'failed' where status in ('pending', 'validating');
insert into cms.entries (id, tenant_id, type, slug, created_by) values
  (tests.entry('c241'), tests.tenant('labak'), 'news', 'a', tests.persona('editor_labak')),
  (tests.entry('c242'), tests.tenant('labak'), 'news', 'b', tests.persona('editor_labak'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
values (tests.entry('c241'), tests.tenant('labak'), 1, '{}', 'T', tests.persona('editor_labak'));
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by)
values (tests.revision('d241'), tests.tenant('labak'), tests.entry('c241'), 1, 1, '{}', 'T', tests.persona('editor_labak'));
update cms.entries set published_rev_id = tests.revision('d241'), published_draft_version = 1,
  first_published_at = now(), last_published_at = now() where id = tests.entry('c241');
select tests.release('a241', 1, 'delivered', -3600);
insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', tests.tenant('labak'));

-- ---------------------------------------------------------------------------
-- 1. Moves.
select tests.act_as_service();
select is(tests.listed(60), false, 'no move, nothing committed: not listed');
select tests.act_as_owner();
update cms.entries set order_key = 1 where id = tests.entry('c242');
select tests.act_as_service();
select is(tests.listed(60), false, 'a move of an entry that is not published: not listed');
select tests.act_as_owner();
update cms.entries set order_key = 2 where id = tests.entry('c241');
select is(tests.order_at(0), 1, 'a move of a published entry, with no one signed in (the CLI), raises the order version');
select tests.act_as_service();
select is(tests.listed(29), false, 'not while the moves may go on (under 30 s)');
select is(tests.listed(30), true, 'listed once the last move is 30 s old');
select is(tests.listed(86400), true, 'and still listed later, until a release reads the move');

-- 2. A release that read the version took the move, whenever it began; one that didn't, didn't.
select tests.act_as_owner();
select tests.release('a242', 2, 'delivered', 10, 1);
select tests.act_as_service();
select is(tests.listed(120), false, 'a release that began 10 s after the move and read its version took it: no margin');
select tests.act_as_owner();
update cms.releases set inputs = '{"assets": {}, "order": {}}' where id = tests.k('a242');
select tests.act_as_service();
select is(array[tests.listed(69), tests.listed(70)], array[false, true],
  'one that began then and read no version (the move committed after it read): listed again, 60 s after it began');

-- 3. While a release builds: not in its first 60 s; then listed, and the build is busy.
select tests.act_as_owner();
update cms.releases set created_at = now() - interval '1 hour', delivered_at = now() - interval '1 hour' where id = tests.k('a242');
select tests.release('a243', 3, 'building', 20);
select tests.act_as_service();
select is(array[tests.listed(79), tests.listed(80)], array[false, true], 'a release building since 20 s: listed when it is 60 s old');

-- 4. That release failed: the move is owed on the failed build's schedule.
select tests.act_as_owner();
update cms.releases set status = 'failed', created_at = now() where id = tests.k('a243');
-- The failure's own schedule (releases_schedule_retry) is set by the trigger; put it 5 minutes out.
update cms.releases set next_attempt_at = now() + interval '5 minutes' where id = tests.k('a243');
update cms.type_orders set changed_at = now() - interval '10 seconds', pending_since = now() - interval '10 seconds'
  where tenant_id = tests.tenant('labak');
select tests.act_as_service();
select is(tests.listed(120), false, 'after a failed build that began after the move, not before its next attempt is due');
select is(tests.listed(300), true, 'built again when it is due: a failed release never takes a move');
select tests.act_as_owner();
update cms.releases set next_attempt_at = null where id = tests.k('a243');
select tests.act_as_service();
select is(tests.listed(86400), false, 'retries exhausted: waits, as committed requests do');

-- 5. A move after the failure builds at once, as a publish after it does.
select tests.act_as_owner();
update cms.entries set order_key = 3 where id = tests.entry('c241');
select is(tests.order_at(30), 2, 'moved again, at 30 s');
select tests.act_as_service();
select is(array[tests.listed(59), tests.listed(60)], array[false, true],
  'a move made after the failed build began lists the tenant despite the schedule, once it is 30 s old');

-- 6. An editor's move counts the same.
select tests.act_as_owner();
select tests.release('a244', 4, 'delivered', 61, 2);
select tests.act_as_service();
select is(tests.listed(300), false, 'once a release read every move, nothing more');
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.move_entry(tests.entry('c241'), tests.entry('c242'), 'after') $$, 'an editor moves the entry');
select tests.act_as_owner();
update cms.type_orders set changed_at = now() + interval '100 seconds', pending_since = now() + interval '100 seconds'
  where tenant_id = tests.tenant('labak');
select tests.act_as_service();
select is(array[tests.listed(129), tests.listed(130)], array[false, true], 'and the tenant is listed 30 s after it');

-- 7. Elsewhere.
select tests.act_as_owner();
delete from cms.feature_switches;
select tests.act_as_service();
select is(tests.listed(86400), false, 'with the switch off, a move waits for the tenant''s next release');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', null);
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as_service();
select is(tests.listed(300), false, 'a suspended tenant is not built');
select is_empty($$ select * from api.worker_tenants_to_release_v3(now() + interval '300 seconds', '30 seconds', '120 seconds', '60 seconds') $$,
  'another tenant''s moves are its own: nobody else is listed');

select * from finish();
rollback;
