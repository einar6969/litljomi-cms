-- supabase/tests/database/124_move_release.test.sql
-- A move reaches the site without a publish (20261212110000_move_release.sql; ED-32):
-- api.worker_tenants_to_release(p_now) also lists an active tenant whose published entries were
-- moved since its latest building or delivered release began (less a 15 s margin), once the last
-- move is 30 s old. The rest of the selection is in 097_worker_sweep, 102_retry_backoff and
-- 109_housekeeping_release.
--
-- Every audit row's `at` is the transaction's now() (audit_force_actor), so the moves here are all
-- at T = now(); the releases' created_at and p_now are set around T instead.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx):
--   labak entries c241 (published) and c242 (never published); releases are added per step.
begin;
\ir _helpers.sql
select plan(24);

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

-- Whether labak is listed at T + p_seconds, as the sweep calls it (as service_role).
create function tests.listed(p_seconds int) returns boolean
language sql
set search_path = ''
as $$
  select exists (select 1 from api.worker_tenants_to_release(now() + pg_catalog.make_interval(secs => p_seconds)) as t
                 where t.tenant_id = tests.tenant('labak'));
$$;
grant execute on function tests.listed(int) to service_role;

-- A release of labak's, created at T + p_seconds.
create function tests.release(p_key text, p_number int, p_status text, p_seconds int, p_next_attempt_seconds int default null)
returns void
language sql
set search_path = ''
as $$
  insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at, next_attempt_at, public_assets)
  values (tests.k(p_key), tests.tenant('labak'), p_number, p_status,
          case when p_status = 'delivered' then 'labak/releases/' || p_number || '.json' end,
          now() + pg_catalog.make_interval(secs => p_seconds),
          case when p_status = 'delivered' then now() + pg_catalog.make_interval(secs => p_seconds) end,
          case when p_next_attempt_seconds is not null then now() + pg_catalog.make_interval(secs => p_next_attempt_seconds) end,
          '{}');
$$;

select tests.seed();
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

-- ---------------------------------------------------------------------------
-- 1. What the migration grants and builds.
select ok(has_column_privilege('service_role', 'cms.audit_log', 'tenant_id', 'select')
          and has_column_privilege('service_role', 'cms.audit_log', 'action', 'select')
          and has_column_privilege('service_role', 'cms.audit_log', 'target_id', 'select')
          and has_column_privilege('service_role', 'cms.audit_log', 'at', 'select'),
  'service_role may read the audit log''s tenant, action, target and time');
select ok(not has_column_privilege('service_role', 'cms.audit_log', 'details', 'select')
          and not has_column_privilege('service_role', 'cms.audit_log', 'actor_id', 'select'),
  'but not its details or actor');
select ok(not has_table_privilege('service_role', 'cms.audit_log', 'update')
          and not has_table_privilege('service_role', 'cms.audit_log', 'delete'),
  'and still may not update or delete it');
select ok(exists (select 1 from pg_indexes where schemaname = 'cms' and indexname = 'audit_log_entry_moved'),
  'the moves have their index');
-- The margin (15 s) covers the longest a move's transaction can last before it commits.
select ok((select coalesce(bool_and(pg_catalog.split_part(c, '=', 2)::interval < interval '15 seconds'), false)
           from pg_roles r, unnest(r.rolconfig) as c
           where r.rolname in ('authenticated', 'service_role') and c like 'statement_timeout=%')
          and (select count(*) from pg_roles r, unnest(r.rolconfig) as c
               where r.rolname in ('authenticated', 'service_role') and c like 'statement_timeout=%') = 2,
  'both roles that move entries have a statement timeout shorter than the 15 s margin');

-- ---------------------------------------------------------------------------
-- 2. Moves.
select tests.act_as_service();
select is(tests.listed(60), false, 'no move, nothing committed: not listed');
select tests.act_as_owner();
update cms.entries set order_key = 1 where id = tests.entry('c242');
select tests.act_as_service();
select is(tests.listed(60), false, 'a move of an entry that is not published: not listed');
select tests.act_as_owner();
update cms.entries set order_key = 2 where id = tests.entry('c241');
select tests.act_as_service();
select is((select count(*)::int from cms.audit_log where action = 'system.entry.moved' and target_id = tests.entry('c241')), 1,
  'a move with no one signed in (the CLI) is recorded as system.entry.moved');
select tests.act_as_service();
select is(tests.listed(29), false, 'a published entry moved: not while the moves may go on (under 30 s)');
select is(tests.listed(30), true, 'listed once the last move is 30 s old');
select is(tests.listed(86400), true, 'and still listed later, until a release takes the move');

-- 3. A release that began well after the move took it: not listed again.
select tests.act_as_owner();
select tests.release('a242', 2, 'delivered', 31);
select tests.act_as_service();
select is(tests.listed(120), false, 'a release that began 31 s after the move took it');

-- 4. A release that began within the margin of the move may not have read it: listed again.
select tests.act_as_owner();
update cms.releases set created_at = now() + interval '10 seconds', delivered_at = now() + interval '10 seconds'
where id = tests.k('a242');
select tests.act_as_service();
select is(tests.listed(120), true, 'a release that began 10 s after the move is not trusted with it (the margin)');

-- 5. While a release builds: listed (the build is busy and the next sweep tries again) when it began
--    within the margin; not when it began after.
select tests.act_as_owner();
update cms.releases set created_at = now() - interval '1 hour', delivered_at = now() - interval '1 hour' where id = tests.k('a242');
select tests.release('a243', 3, 'building', 5);
select tests.act_as_service();
select is(tests.listed(60), true, 'a release building since 5 s after the move: still listed');
select tests.act_as_owner();
update cms.releases set created_at = now() + interval '20 seconds' where id = tests.k('a243');
select tests.act_as_service();
select is(tests.listed(60), false, 'a release building since 20 s after the move: not listed');

-- 6. That release failed: the move is owed again, on the failed build's schedule.
select tests.act_as_owner();
update cms.releases set status = 'failed' where id = tests.k('a243');
-- The failure's own schedule (releases_schedule_retry) is set by the trigger; put it 2 minutes out.
update cms.releases set next_attempt_at = now() + interval '2 minutes' where id = tests.k('a243');
select tests.act_as_service();
select is(tests.listed(60), false, 'after a failed build, not before its next attempt is due');
select is(tests.listed(120), true, 'built again when the next attempt is due: a failed release never takes a move');
select tests.act_as_owner();
update cms.releases set next_attempt_at = null where id = tests.k('a243');
select tests.act_as_service();
select is(tests.listed(86400), false, 'retries exhausted: waits, as committed requests do');

-- 7. A move after the failure builds at once, as a publish after it does.
select tests.act_as_owner();
update cms.releases set created_at = now() - interval '10 seconds' where id = tests.k('a243');
select tests.act_as_service();
select is(tests.listed(30), true, 'a move made after the failed build began lists the tenant despite the schedule');
select is(tests.listed(29), false, 'once the moves have stopped for 30 s');

-- 8. An editor's move (entry.moved, with the editor as actor) counts the same.
select tests.act_as_owner();
update cms.releases set status = 'delivered', created_at = now() + interval '31 seconds', bundle_path = 'labak/releases/3.json',
  delivered_at = now() + interval '31 seconds', next_attempt_at = null where id = tests.k('a243');
select tests.act_as_service();
select is(tests.listed(120), false, 'once a release took every move, nothing more');
select tests.act_as_owner();
insert into cms.audit_log (tenant_id, actor_id, action, target_type, target_id)
values (tests.tenant('labak'), tests.persona('editor_labak'), 'entry.moved', 'entry', tests.entry('c241'));
update cms.releases set created_at = now() - interval '1 minute', delivered_at = now() - interval '1 minute' where id = tests.k('a243');
delete from cms.audit_log where action = 'system.entry.moved';
select tests.act_as_service();
select is(tests.listed(30), true, 'an editor''s move lists the tenant');

-- 9. Elsewhere unchanged.
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as_service();
select is(tests.listed(60), false, 'a suspended tenant is not built');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('labak');
select tests.act_as_service();
select is_empty($$ select * from api.worker_tenants_to_release(now() + interval '60 seconds')
                   where tenant_id <> tests.tenant('labak') $$,
  'another tenant''s moves are its own: nobody else is listed');

select * from finish();
rollback;
