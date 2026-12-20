-- supabase/tests/database/132_retention_expiry.test.sql
-- Retention by expiry, in dry run (20261220150000_retention_expiry.sql; decision 107;
-- docs/plans/publishing-architecture.md, sections 2.4 (7), 3.4 and 3.10, stage 3a; spec §7.2, §7.4).
--   1. The definitions and their grants.
--   2. The rule, by the preview: one tenant per case, at moving clocks.
--   3. Dark: with no switch row the new claim is today's, rows and effects; a row for one tenant
--      changes that tenant only; with the switch for all, the claim takes what the preview named.
--   4. The alert at the deadline, once per release and site.
--   5. What is kept of a deleted bundle, and the functions that name no deleted one.
--   6. The withdrawal alert of §7.4 without the housekeeping listing.
-- The files, the sites and the worker run in retention-expiry.integration.test.ts.
--
-- Every time is an offset in minutes from T = now(). Ids are the md5 of a name (tests.id).
begin;
\ir _helpers.sql
select plan(85);

create function tests.id(p_name text) returns uuid language sql set search_path = ''
as $$ select pg_catalog.md5(p_name)::uuid $$;
create function tests.at(p_minutes numeric) returns timestamptz language sql stable set search_path = ''
as $$ select pg_catalog.now() + (p_minutes || ' minutes')::interval $$;

-- A tenant `lok-<key>`, its sites s1..sn (`<key>/s1`), and nothing else.
create function tests.tenant_of(p_key text, p_sites int default 1) returns void language sql set search_path = ''
as $$
  insert into cms.tenants (id, slug, name) values (tests.id(p_key), 'lok-' || p_key, 'Lok ' || p_key);
  insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref)
  select tests.id(p_key || '/s' || n), tests.id(p_key), 'https://' || p_key || n || '.example', 'https://' || p_key || n || '.example/r',
         tests.id(p_key || '/secret' || n)
  from pg_catalog.generate_series(1, p_sites) n;
$$;
-- Release <key>/<number>, with files named `<key>:<name>` (each made on its first use, and public).
create function tests.rel(p_key text, p_number int, p_status text, p_minutes numeric, p_files text[] default '{}') returns void
language sql set search_path = ''
as $$
  insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, public_path)
  select tests.id(p_key || ':' || f), tests.id(p_key), tests.id(p_key)::text || '/' || tests.id(p_key || ':' || f)::text || '/' || f || '.jpg',
         f || '.jpg', 'image/jpeg', 1000, 8, 6, repeat('a', 64), 'lok-' || p_key || '/' || tests.id(p_key || ':' || f)::text || '/' || f || '.jpg'
  from pg_catalog.unnest(p_files) f
  on conflict (id) do nothing;
  insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at, public_assets)
  values (tests.id(p_key || '/' || p_number), tests.id(p_key), p_number, p_status,
          case when p_status = 'delivered' then 'lok-' || p_key || '/releases/' || p_number || '.json' end, tests.at(p_minutes),
          case when p_status = 'delivered' then tests.at(p_minutes) end,
          (select pg_catalog.array_agg(tests.id(p_key || ':' || f)) from pg_catalog.unnest(p_files) f));
$$;
-- The delivery of a release to a site: 'ok', or 'not_confirmed' with a retry to come.
create function tests.dlv(p_key text, p_number int, p_site int, p_live text, p_error jsonb default null) returns void
language sql set search_path = ''
as $$
  insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, first_failed_at,
                                   next_attempt_at, last_error)
  values (tests.id(p_key || '/' || p_number), tests.id(p_key || '/s' || p_site), tests.id(p_key), 'ok', 1, tests.at(-600), p_live,
          case when p_live <> 'ok' then tests.at(-60) end, case when p_live <> 'ok' then tests.at(0) end, p_error);
$$;

-- The preview at T + p_minutes, as one line per release: `b#1 settled m1` (the files it counts), with
-- `!n` for n unsettled sites and `*` when today's rule names it too.
create function tests.preview(p_minutes numeric, p_key text default null) returns text
language sql set search_path = ''
as $$
  select pg_catalog.string_agg(pg_catalog.substr(p.tenant_slug, 5) || '#' || p.release_number || ' ' || p.reason || ' m' || p.media_count
           || case when p.unsettled_site_ids <> '{}' then '!' || pg_catalog.cardinality(p.unsettled_site_ids) else '' end
           || case when p.today then '*' else '' end, ', ' order by p.tenant_slug, p.release_number)
  from api.worker_release_expiry_preview(tests.at(p_minutes)) p
  where p.tenant_slug like 'lok-%' and (p_key is null or p.tenant_slug = 'lok-' || p_key)
$$;
-- What a claim returns, in order, and what it leaves behind, undone again: the rows' first six
-- columns, then every claimed release and every file's public path.
create function tests.claimed(p_function text, p_minutes numeric, p_limit int default 100) returns text[]
language plpgsql set search_path = ''
as $$
declare
  v_rows text[];
  v_after text[];
begin
  begin
    execute 'select array_agg(row(c.release_id, c.tenant_id, c.tenant_slug, c.release_number, c.asset_id, c.filename)::text) from api.'
            || p_function || '($1, $2) c' into v_rows using tests.at(p_minutes), p_limit;
    select pg_catalog.array_agg(x order by x) into v_after from (
      select row(r.id, r.cleanup_claimed_at, r.cleanup_assets, r.cleaned_at)::text from cms.releases r where r.cleanup_claimed_at is not null
      union all select row(a.id, a.public_path)::text from cms.assets a) as s (x);
    raise exception using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then
    null;
  end;
  return coalesce(v_rows, '{}') || 'after'::text || coalesce(v_after, '{}');
end;
$$;
-- The releases a claim takes, `b#1 c#2`, undone again.
create function tests.taken(p_function text, p_minutes numeric) returns text
language plpgsql set search_path = ''
as $$
declare
  v_taken text;
begin
  begin
    execute 'select string_agg(distinct substr(c.tenant_slug, 5) || ''#'' || c.release_number, '' '') from api.' || p_function
            || '($1, 100) c where c.tenant_slug like ''lok-%''' into v_taken using tests.at(p_minutes);
    raise exception using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then
    null;
  end;
  return v_taken;
end;
$$;
-- Rows of v2 that say anything in its two own columns, a day on.
create function tests.extras() returns bigint language plpgsql set search_path = ''
as $$
declare v_n bigint;
begin
  begin
    select pg_catalog.count(*) into v_n from api.worker_claim_release_cleanup_v2(tests.at(1440), 100) c where c.unsettled_site_ids is not null or c.keep_entries;
    raise exception using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then null;
  end;
  return v_n;
end;
$$;
-- Where a claim for every tenant and the preview disagree, at a clock: a release, or its count of files.
create function tests.mismatch(p_minutes numeric) returns text language plpgsql set search_path = ''
as $$
declare v_diff text;
begin
  begin
    with named as (select p.release_id, p.media_count from api.worker_release_expiry_preview(tests.at(p_minutes)) p),
    taken as (select c.release_id, pg_catalog.count(c.asset_id)::int as media_count from api.worker_claim_release_cleanup_v2(tests.at(p_minutes), 100) c group by 1)
    select pg_catalog.string_agg(row(n.*, t.*)::text, ' ') into v_diff
    from named n full join taken t on t.release_id = n.release_id
    where n.media_count is distinct from t.media_count and n.release_id <> tests.id('o/1');
    raise exception using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then null;
  end;
  return v_diff;
end;
$$;
-- The path a retry of the tenant's latest release is given for the release before it.
create function tests.before(p_key text) returns text language sql set search_path = ''
as $$ select coalesce(r.previous_bundle_path, 'none') from api.worker_deliveries_to_retry(tests.at(1)) r where r.tenant_id = tests.id(p_key) and r.withdrawal is null $$;
-- A tenant whose #2 withdrew something from #1, p_minutes ago: an entry, a file, or nothing.
create function tests.withdrawing(p_key text, p_minutes numeric, p_what text) returns void language plpgsql set search_path = ''
as $$
begin
  perform tests.tenant_of(p_key);
  perform tests.rel(p_key, 1, 'delivered', -600, array['old']), tests.dlv(p_key, 1, 1, 'ok');
  perform tests.rel(p_key, 2, 'delivered', p_minutes, case when p_what = 'file' then '{}' else array['old'] end);
  insert into cms.memberships (tenant_id, user_id) values (tests.id(p_key), tests.persona('editor_labak'));
  insert into cms.entries (id, tenant_id, type, created_by) values (tests.id(p_key || '/e'), tests.id(p_key), 'news', tests.persona('editor_labak'));
  if p_what = 'unpublish' then
    insert into cms.publish_requests (id, tenant_id, entry_id, action, requested_by, requested_at, status, release_id)
    values (tests.id(p_key || '/u'), tests.id(p_key), tests.id(p_key || '/e'), 'unpublish', tests.persona('editor_labak'), tests.at(p_minutes), 'committed', tests.id(p_key || '/2'));
  end if;
end;
$$;
-- The withdrawals without a confirmation at a clock, `ua#2 ub#2` (`?`: not exactly the tenant's one site).
create function tests.unconfirmed(p_minutes numeric) returns text language sql set search_path = ''
as $$
  select pg_catalog.string_agg(pg_catalog.substr(t.slug, 5) || '#' || w.unconfirmed_release_number || case when w.unconfirmed_site_ids = array[tests.id(pg_catalog.substr(t.slug, 5) || '/s1')] then '' else '?' end, ' ' order by t.slug)
  from api.worker_unconfirmed_withdrawals(tests.at(p_minutes)) w join cms.tenants t on t.id = w.tenant_id where t.slug like 'lok-u%'
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.seed();
update cms.publish_requests set status = 'failed' where status in ('pending', 'validating');

-- ---------------------------------------------------------------------------
-- 1. The definitions.
create temporary table fns (sig text primary key, vol "char", plan text[]) on commit drop;
insert into fns values
  ('api.worker_release_expiry(timestamptz)', 's', array['search_path=""', 'plan_cache_mode=force_generic_plan']),
  ('api.worker_release_expiry_preview(timestamptz)', 's', array['search_path=""', 'plan_cache_mode=force_generic_plan']),
  ('api.worker_claim_release_cleanup_v2(timestamptz,integer)', 'v', array['search_path=""']),
  ('api.worker_mark_expiry_alerted(uuid,uuid[])', 'v', array['search_path=""']),
  ('api.worker_keep_release_entries(uuid,jsonb)', 'v', array['search_path=""']),
  ('api.worker_previous_entries(uuid)', 's', array['search_path=""']),
  ('api.worker_unconfirmed_withdrawals(timestamptz)', 's', array['search_path=""', 'plan_cache_mode=force_generic_plan']),
  ('api.worker_mark_withdrawal_alerted(uuid,uuid,timestamptz)', 'v', array['search_path=""']),
  ('api.worker_deliveries_to_retry(timestamptz)', 's', array['search_path=""']),
  ('api.worker_entry_check_candidates(uuid)', 's', array['search_path=""', 'plan_cache_mode=force_generic_plan']);
select is_empty($$ select f.sig from fns f left join pg_catalog.pg_proc p on p.oid = to_regprocedure(f.sig)
  where p.oid is null or p.prosecdef or p.provolatile <> f.vol or p.proconfig is distinct from f.plan $$,
  'the functions exist, security invoker, search_path pinned, the ones that only read stable');
select is_empty($$ select f.sig, a.grantee from fns f join pg_catalog.pg_proc p on p.oid = to_regprocedure(f.sig), pg_catalog.aclexplode(p.proacl) a
  where a.grantee = 0 or a.grantee::regrole::text not in ('postgres', 'service_role') $$, 'nobody but service_role and the owner may call them');
select is((select count(*)::int from fns f where has_function_privilege('service_role', f.sig, 'execute')), 10, 'and service_role may');
select set_eq($$ select a.attname::text from pg_catalog.pg_attribute a
  where a.attrelid = 'cms.releases'::regclass and a.attname in ('expiry_alerted_sites', 'kept_entries')
    and has_column_privilege('service_role', 'cms.releases', a.attname, 'update')
    and not has_column_privilege('authenticated', 'cms.releases', a.attname, 'update')
    and not has_column_privilege('anon', 'cms.releases', a.attname, 'select') $$,
  array['expiry_alerted_sites', 'kept_entries'], 'the two new columns are written by service_role alone');
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ select * from api.worker_release_expiry_preview(now()) $$, '42501', null, 'an editor cannot preview');
select throws_ok($$ select * from api.worker_claim_release_cleanup_v2(now()) $$, '42501', null, 'nor claim');
select throws_ok($$ select * from api.worker_unconfirmed_withdrawals(now()) $$, '42501', null, 'nor list withdrawals');
select tests.act_as_service();
select throws_ok($$ select * from api.worker_release_expiry_preview(null) $$, '22023', 'p_now is required', 'preview: a null clock is refused');
select throws_ok($$ select * from api.worker_claim_release_cleanup_v2(null) $$, '22023', 'p_now is required', 'claim: a null clock is refused');
select throws_ok($$ select * from api.worker_claim_release_cleanup_v2(now(), 0) $$, '22023', null, 'claim: p_limit 0 is refused');
select throws_ok($$ select * from api.worker_claim_release_cleanup_v2(now(), 101) $$, '22023', null, 'claim: p_limit 101 is refused');
select throws_ok($$ select * from api.worker_unconfirmed_withdrawals(null) $$, '22023', 'p_now is required', 'withdrawals: a null clock is refused');

-- ---------------------------------------------------------------------------
-- 2. The rule. One tenant per case; #1 is ten hours old in each.
select tests.act_as_owner();
-- a  the successor is 59 minutes old          b  90 minutes, confirmed
-- c  90 minutes, not confirmed                d  130 minutes, not confirmed
select tests.tenant_of(k) from unnest(array['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'k', 'l', 'm', 'n', 'o', 'p', 'q']) k;
select tests.rel(k, 1, 'delivered', -600, array['old']) from unnest(array['a', 'b', 'c', 'd']) k;
select tests.rel('a', 2, 'delivered', -59), tests.rel('b', 2, 'delivered', -90), tests.rel('c', 2, 'delivered', -90), tests.rel('d', 2, 'delivered', -130);
select tests.dlv('a', 2, 1, 'ok'), tests.dlv('b', 2, 1, 'ok'), tests.dlv('c', 2, 1, 'not_confirmed'), tests.dlv('d', 2, 1, 'not_confirmed');
-- e  #2 never confirmed, #3 was: the site has proven something newer than both.
select tests.rel('e', 1, 'delivered', -600, array['old']), tests.rel('e', 2, 'delivered', -300, array['mid']), tests.rel('e', 3, 'delivered', -90);
select tests.dlv('e', 2, 1, 'not_confirmed'), tests.dlv('e', 3, 1, 'ok');
-- f  a failed release between two delivered ones, and one after them.
select tests.rel('f', 1, 'delivered', -600), tests.rel('f', 2, 'failed', -200, array['tried']), tests.rel('f', 3, 'delivered', -90), tests.rel('f', 4, 'failed', -80);
select tests.dlv('f', 3, 1, 'ok');
-- g  a build is running, and has recorded #1's file again.
select tests.rel('g', 1, 'delivered', -600, array['again', 'gone']), tests.rel('g', 2, 'delivered', -90), tests.rel('g', 3, 'building', -1, array['again']);
select tests.dlv('g', 2, 1, 'ok');
-- h  #1 and #2 share a file, and #3 is half an hour old.
select tests.rel('h', 1, 'delivered', -600, array['both', 'one']), tests.rel('h', 2, 'delivered', -300, array['both', 'two']), tests.rel('h', 3, 'delivered', -30, array['three']);
select tests.dlv('h', 2, 1, 'ok'), tests.dlv('h', 3, 1, 'ok');
-- i  no site at all.    j  three sites: one confirmed, one with no delivery, one switched off.
select tests.tenant_of('i', 0), tests.tenant_of('j', 3);
select tests.rel('i', 1, 'delivered', -600, array['old']), tests.rel('i', 2, 'delivered', -90);
select tests.rel('j', 1, 'delivered', -600), tests.rel('j', 2, 'delivered', -90), tests.dlv('j', 2, 1, 'ok');
update cms.sites set active = false where id = tests.id('j/s3');
-- k  #1 is cleaned already.   l  suspended.   m  one release.   n  nothing but failures.
select tests.rel('k', 1, 'delivered', -600, array['old']), tests.rel('k', 2, 'delivered', -90), tests.dlv('k', 2, 1, 'ok');
update cms.releases set cleanup_claimed_at = now() - interval '9 hours', cleaned_at = now() - interval '9 hours' where id = tests.id('k/1');
select tests.rel('l', 1, 'delivered', -600, array['old']), tests.rel('l', 2, 'delivered', -90), tests.dlv('l', 2, 1, 'ok');
update cms.tenants set status = 'suspended' where id = tests.id('l');
select tests.rel('m', 1, 'delivered', -600), tests.rel('n', 1, 'failed', -600), tests.rel('n', 2, 'failed', -500);
-- o  four releases and a running claim on the first, p  the same with a stale one.
select tests.rel(k, n, 'delivered', -600 + 60 * n, array['x' || n]) from unnest(array['o', 'p']) k, generate_series(1, 4) n;
select tests.dlv(k, 4, 1, 'ok') from unnest(array['o', 'p']) k;
update cms.releases set cleanup_claimed_at = now() - interval '60 seconds' where id = tests.id('o/1');
update cms.releases set cleanup_claimed_at = now() - interval '421 seconds' where id = tests.id('p/1');
-- q  a delivery that only got the webhook is no confirmation.
select tests.rel('q', 1, 'delivered', -600), tests.rel('q', 2, 'delivered', -90), tests.dlv('q', 2, 1, 'pending');

select tests.act_as_service();
select is_empty($$ select 1 from cms.feature_switches $$, 'no switch is on: the preview answers all the same');
select is(tests.preview(0, 'a'), null, 'a successor 59 minutes old: not expired, confirmed or not');
select is(tests.preview(1, 'a'), 'a#1 settled m1', 'at the hour, confirmed: settled, with its file');
select is(tests.preview(0, 'b'), 'b#1 settled m1', 'and after it');
select is(tests.preview(0, 'c'), null, 'past the hour with the site unsettled: it stays');
select is(tests.preview(29, 'c'), null, 'until a minute before the two hours');
select is(tests.preview(30, 'c'), 'c#1 deadline m1!1', 'at two hours it goes, and the site is named');
select results_eq($$ select unsettled_site_ids from api.worker_release_expiry_preview(tests.at(0)) where tenant_slug = 'lok-d' $$,
  $$ values (array[tests.id('d/s1')]) $$, 'by its id');
select is(tests.preview(0, 'e'), 'e#1 settled m1*, e#2 settled m1', 'an `ok` for any newer release settles every older one; today''s rule names #1 alone');
select is(tests.preview(0, 'f'), 'f#1 settled m0, f#2 settled m1', 'a failed release goes by the same rule; one newer than every delivered release stays');
select is(tests.preview(0, 'g'), 'g#1 settled m1', 'a building release is never named, and protects what it recorded');
select is(tests.preview(0, 'h'), 'h#1 settled m1', 'a file that the still public #2 shows is not among #1''s');
select is(tests.preview(30, 'h'), 'h#1 settled m2*, h#2 settled m2', 'and is once #2 has expired too');
select is(tests.preview(0, 'i'), 'i#1 settled m1', 'a tenant with no site waits for nobody');
select is(tests.preview(0, 'j'), null, 'a site with no delivery at all is unsettled');
select is(tests.preview(30, 'j'), 'j#1 deadline m0!1', 'and the only one named: a site switched off is not waited for');
select is(tests.preview(0, 'k'), null, 'a release already cleaned is never named');
select is(tests.preview(0, 'l'), 'l#1 settled m1', 'a suspended tenant''s releases expire as any other''s, as today');
select is(tests.preview(100000, 'm') is null and tests.preview(100000, 'n') is null, true, 'the latest delivered release never expires, nor a failed one with none newer');
select is(tests.preview(0, 'o'), 'o#1 settled m1*, o#2 settled m1*, o#3 settled m1', 'a claimed release is named until it is cleaned');
select is(tests.preview(0, 'q'), null, 'a site that was only notified is not settled');
select is((select string_agg(distinct release_number::text, '') from api.worker_release_expiry_preview(tests.at(100000)) p
           where exists (select 1 from cms.releases r where r.id = p.release_id and (r.status = 'building' or r.cleaned_at is not null
             or (r.status = 'delivered' and not exists (select 1 from cms.releases n where n.tenant_id = r.tenant_id and n.status = 'delivered' and n.number > r.number))))),
  null, 'however late the clock: no building, no cleaned and no current release, of any tenant');

-- ---------------------------------------------------------------------------
-- 3. Dark.
create temporary table clocks (m numeric) on commit drop;
insert into clocks values (-600), (-31), (-30), (-1), (0), (1), (29), (30), (59), (60), (120), (1440);
select ok(cardinality(tests.claimed('worker_claim_release_cleanup', 30)) > 30 and tests.taken('worker_claim_release_cleanup', 30) = 'e#1 h#1 o#2 p#1 p#2',
  'the fixtures are not vacuous: today''s claim takes releases and files at T + 30 minutes');
select is_empty($$ select m, l from clocks, unnest(array[1, 2, 20, 100]) l
  where tests.claimed('worker_claim_release_cleanup_v2', m, l) is distinct from tests.claimed('worker_claim_release_cleanup', m, l) $$,
  'with no switch row, v2 returns today''s rows in today''s order and leaves the same behind: 12 clocks, 4 limits');
select is(tests.extras(), 0::bigint, 'and its two columns of its own say nothing');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) select f, null from unnest(array['housekeeping_off', 'shared_releases']) f;
select tests.act_as_service();
select is(tests.claimed('worker_claim_release_cleanup_v2', 60), tests.claimed('worker_claim_release_cleanup', 60), 'another feature''s switch changes nothing');
select tests.act_as_owner();
delete from cms.feature_switches;
insert into cms.feature_switches (feature, tenant_id) values ('retention_expiry', tests.id('b'));
select tests.act_as_service();
select is_empty($$ select m, x from clocks, unnest(array(
    (select unnest(tests.claimed('worker_claim_release_cleanup_v2', m)) except all select unnest(tests.claimed('worker_claim_release_cleanup', m)))
    union all (select unnest(tests.claimed('worker_claim_release_cleanup', m)) except all select unnest(tests.claimed('worker_claim_release_cleanup_v2', m))))) x
  where x not like '%' || tests.id('b/1')::text || '%' and x not like '%' || tests.id('b:old')::text || '%' $$,
  'a row for one tenant: every other tenant''s rows and state are today''s, at every clock');
select is(tests.taken('worker_claim_release_cleanup_v2', 30), 'b#1 e#1 h#1 o#2 p#1 p#2', 'and that tenant''s replaced release is taken');
select is(tests.taken('worker_claim_release_cleanup_v2', -31), tests.taken('worker_claim_release_cleanup', -31), 'not before its hour');
select is(tests.taken('worker_claim_release_cleanup', 30), 'e#1 h#1 o#2 p#1 p#2', 'today''s claim, which code rolled back would call, reads no switch');
-- For all.
select tests.act_as_owner();
update cms.feature_switches set tenant_id = null;
select tests.act_as_service();
select is(tests.taken('worker_claim_release_cleanup_v2', 0), 'b#1 d#1 e#1 e#2 f#1 f#2 g#1 h#1 i#1 l#1 o#2 o#3 p#1 p#2 p#3',
  'the switch for all: what the preview names, but the running claim on o#1');
select is_empty($$ select m from clocks where tests.mismatch(m) is not null $$, 'and, at every clock, the same releases with as many files as the preview counted');

-- ---------------------------------------------------------------------------
-- 4. The alert at the deadline. Now the claims are made for good, at T + 30 minutes.
create temporary table first_claim on commit drop as select * from api.worker_claim_release_cleanup_v2(tests.at(30), 100);
select set_eq($$ select tenant_slug, release_number, unsettled_site_ids from first_claim where asset_id is null and unsettled_site_ids is not null $$,
  $$ values ('lok-c', 1, array[tests.id('c/s1')]), ('lok-d', 1, array[tests.id('d/s1')]), ('lok-j', 1, array[tests.id('j/s2')]), ('lok-q', 1, array[tests.id('q/s1')]) $$,
  'the releases taken at the deadline name their sites, and no other release does');
select is((select count(*)::int from first_claim where asset_id is not null and (unsettled_site_ids is not null or keep_entries)), 0, 'on the bundle''s row only');
select lives_ok($$ select api.worker_mark_expiry_alerted(tests.id('d/1'), array[tests.id('d/s1')]), api.worker_mark_expiry_alerted(tests.id('d/1'), array[tests.id('d/s1')]) $$,
  'the worker marks d''s');
select is((select expiry_alerted_sites from cms.releases where id = tests.id('d/1')), array[tests.id('d/s1')], 'each site is held once');
select is(api.worker_finish_release_cleanup(array[tests.id('c/1'), tests.id('d/1')], false), 2, 'both deletions fail, and the claims are released');
select set_eq($$ select tenant_slug, unsettled_site_ids from api.worker_claim_release_cleanup_v2(tests.at(31), 100) where asset_id is null $$,
  $$ values ('lok-c', array[tests.id('c/s1')]), ('lok-d', null::uuid[]) $$, 'claimed again: c was never marked and is named again, d is not');
select throws_ok($$ select api.worker_mark_expiry_alerted(tests.id('d/1'), null) $$, '22023', null, 'null sites are refused');
select throws_ok($$ select api.worker_mark_expiry_alerted(tests.id('none'), '{}') $$, 'P0001', 'not_found', 'an unknown release is not_found');

-- ---------------------------------------------------------------------------
-- 5. What is kept.
select is((select string_agg(substr(tenant_slug, 5) || release_number, ' ' order by tenant_slug) from first_claim where keep_entries),
  'a1 b1 c1 d1 e2 f1 g1 h2 i1 j1 l1 o3 p3 q1', 'the release before the latest is the one whose entries are kept: never an older or a failed one');
select is(api.worker_keep_release_entries(tests.id('e/1'), '{"news": [{"id": "e1", "slug": "a", "sortAt": null}]}'), true, 'kept for a claimed release');
select is(api.worker_keep_release_entries(tests.id('e/2'), '{"news": [{"id": "e2", "slug": "b", "sortAt": null}]}'), true, 'and for a newer one');
select results_eq($$ select number, kept_entries #>> '{news,0,id}' from cms.releases where tenant_id = tests.id('e') order by number $$,
  $$ values (1, null), (2, 'e2'), (3, null) $$, 'which is then the tenant''s only one');
select is(api.worker_keep_release_entries(tests.id('e/2'), '{}'), true, 'kept again ...');
select is((select kept_entries #>> '{news,0,id}' from cms.releases where id = tests.id('e/2')), 'e2', '... the first record stays');
select is(api.worker_keep_release_entries(tests.id('e/3'), '{}'), false, 'a release nobody claimed keeps nothing');
select throws_ok($$ select api.worker_keep_release_entries(tests.id('e/2'), '[]') $$, '22023', null, 'entries that are no object are refused');
select throws_ok($$ select api.worker_keep_release_entries(tests.id('e/2'), '{"news": 1}') $$, '22023', null, 'nor a type that is no list');
select results_eq($$ select * from api.worker_previous_entries(tests.id('e/3')) $$,
  $$ values (2, null::text, '{"news": [{"id": "e2", "slug": "b", "sortAt": null}]}'::jsonb, '{}'::jsonb) $$, 'what is known of the release before the latest');
select is_empty($$ select * from api.worker_previous_entries(tests.id('m/1')) $$, 'nothing before a tenant''s first release');
-- A retry of the latest release, at each step of the deletion of the one before it.
select tests.act_as_owner();
update cms.site_deliveries set last_error = '{"withdrawals": [{"entryId": "w1", "requestIds": [], "checks": [{"path": "/x", "expect": "absent"}], "ownPath": "/x"}], "withdrawn": ["w0"]}'
where release_id = tests.id('c/2');
select tests.act_as_service();
select is(tests.before('c'), 'none', 'the release before is claimed for deletion: a retry is given no path');
select results_eq($$ select bundle_path, entries, withdrawals from api.worker_previous_entries(tests.id('c/2')) $$,
  $$ values (null::text, null::jsonb, jsonb_build_object(tests.id('c/s1'), '{"withdrawals": [{"entryId": "w1", "requestIds": [], "checks": [{"path": "/x", "expect": "absent"}], "ownPath": "/x"}], "withdrawn": ["w0"]}'::jsonb)) $$,
  'nothing was kept of it, and the checks its successor''s delivery stored are there');
select is(api.worker_finish_release_cleanup(array[tests.id('c/1')], false), 1, 'the deletion fails with nothing kept');
select is(tests.before('c'), 'lok-c/releases/1.json', 'and its bundle, which no one touched, is named again');
select is((select bundle_path from api.worker_previous_entries(tests.id('c/2'))), 'lok-c/releases/1.json', 'to whoever asks');
select is(api.worker_finish_release_cleanup(array[tests.id('d/1')], true), 1, 'd''s is deleted');
select is(tests.before('d'), 'none', 'no path for a cleaned one either: never an older release''s in its place');
select tests.act_as_owner();
update cms.releases set kept_entries = '{}' where id = tests.id('c/1');
select is(tests.before('c'), 'none', 'nor for one whose entries were kept before a deletion that failed half way');

-- ---------------------------------------------------------------------------
-- 6. The withdrawal alert, whatever the switches (housekeeping_off is on for half of these tenants).
delete from cms.feature_switches;
update cms.tenants set status = 'suspended' where slug like 'lok-%';
select tests.withdrawing('ua', -60, 'unpublish'), tests.withdrawing('ub', -60, 'unpublish'), tests.withdrawing('uc', -59, 'unpublish'),
       tests.withdrawing('ud', -60, 'file'), tests.withdrawing('ue', -60, 'nothing'), tests.withdrawing('uf', -60, 'unpublish'),
       tests.withdrawing('ug', -60, 'unpublish'), tests.withdrawing('uh', -60, 'unpublish');
select tests.dlv(k, 2, 1, 'not_confirmed', '{"code": "live_not_confirmed", "withdrawals": [{"entryId": "kept", "requestIds": [], "checks": [], "ownPath": null}]}')
from unnest(array['ua', 'ub', 'uc', 'ud', 'ue']) k;
select tests.dlv('uf', 2, 1, 'ok');
-- ug's site has no record of #2; uh's neither, and it was connected after it: nothing ever reached it.
delete from cms.site_deliveries where tenant_id = tests.id('uh');
insert into cms.feature_switches (feature, tenant_id) values ('housekeeping_off', tests.id('ua')), ('housekeeping_off', tests.id('ug')), ('housekeeping_off', tests.id('uh'));
select tests.act_as_service();
select is(tests.unconfirmed(-1), null, 'nothing before the hour');
select is(tests.unconfirmed(0), 'ua#2 ub#2 ud#2 ug#2',
  'at the hour: an unsettled site of a release that withdrew an entry or a file, housekeeping or not; not one that withdrew nothing, is confirmed, or whose site came later');
select is(tests.unconfirmed(1), 'ua#2 ub#2 uc#2 ud#2 ug#2', 'each at its own hour');
select results_eq($$ select * from api.worker_unconfirmed_withdrawals(tests.at(0)) where tenant_id = tests.id('ub') $$,
  $$ select * from api.worker_tenants_to_release_v2(tests.at(0), '30 s', '120 s', '60 s') where tenant_id = tests.id('ub') $$, 'and the very row the housekeeping listing names');
select is((select bool_and(api.worker_mark_withdrawal_alerted(tests.id(k || '/2'), tests.id(k || '/s1'), tests.at(0))) from unnest(array['ua', 'ub', 'ud', 'ug']) k), true, 'marked');
select is(tests.unconfirmed(1), 'uc#2', 'a marked site is not named again');
select is((select count(*)::int from api.worker_tenants_to_release_v2(tests.at(1), '30 s', '120 s', '60 s')
           where tenant_id in (tests.id('ub'), tests.id('ud')) and unconfirmed_site_ids is null), 2, 'nor by the housekeeping listing, which goes on listing the tenants');
select is((select last_error -> 'withdrawals' #>> '{0,entryId}' from cms.site_deliveries where release_id = tests.id('ua/2')), 'kept', 'the mark leaves the stored checks as they were');
select results_eq($$ select notify_status, live_status, notify_attempts, next_attempt_at, last_error - 'withdrawal_alerted' from cms.site_deliveries where release_id = tests.id('ug/2') $$,
  $$ values ('pending', 'pending', 0, null::timestamptz, jsonb_build_object('withdrawals', jsonb_build_array(jsonb_build_object(
       'entryId', tests.id('ug/e'), 'requestIds', jsonb_build_array(tests.id('ug/u')), 'checks', '[]'::jsonb, 'ownPath', null, 'unchecked', true)))) $$,
  'a site with no record gets one that says nothing was checked');
select is((select count(*)::int from api.worker_deliveries_to_retry(tests.at(1)) where release_id = tests.id('ug/2')), 1, 'and is still delivered to');
select is(api.worker_mark_withdrawal_alerted(tests.id('uf/2'), tests.id('uf/s1'), now()), false, 'a confirmed delivery is left alone');
select throws_ok($$ select api.worker_mark_withdrawal_alerted(tests.id('ua/2'), tests.id('ub/s1'), now()) $$, 'P0001', 'forbidden', 'another tenant''s site is refused');
select throws_ok($$ select api.worker_mark_withdrawal_alerted(tests.id('f/2'), tests.id('f/s1'), now()) $$, 'P0001', 'not_found', 'and a release that was not delivered');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.id('uc');
select tests.act_as_service();
select is(tests.unconfirmed(1), null, 'a suspended tenant is skipped, as by every listing');

select * from finish();
rollback;
