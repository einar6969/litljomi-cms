-- supabase/tests/database/137_expiry_alert_per_outage.test.sql
-- One expiry alert per site per outage (20261221120000_expiry_alert_per_outage.sql; Einar, 2026-12-21;
-- spec §7.2, §8.4). api.worker_sites_last_confirmed names each site's outage: the highest numbered release
-- of its tenant it confirmed (live_status 'ok'), or none. The worker keys the alert's email by it
-- (alert-email.ts, incidentOf); the emails themselves are counted in retention-expiry.integration.test.ts.
--
-- Fixtures (owner context; tests.id(name) = md5(name)): tenant `ao` with sites s1, s2, s3 and releases 1..4
-- delivered. s1 confirmed 1 and 3 (2 not confirmed, 4 pending); s2 confirmed nothing (2 not confirmed);
-- s3 has no delivery.
begin;
\ir _helpers.sql
select plan(9);

create function tests.id(p_name text) returns uuid language sql set search_path = ''
as $$ select pg_catalog.md5(p_name)::uuid $$;
-- The answer as `site:release number`, `-` for none, in site order.
create function tests.last(variadic p_sites text[]) returns text language sql set search_path = ''
as $$
  select pg_catalog.string_agg(s.name || ':' || coalesce(l.release_number::text, '-'), ' ' order by s.name)
  from api.worker_sites_last_confirmed((select pg_catalog.array_agg(tests.id(x)) from pg_catalog.unnest(p_sites) x)) l
  join (select distinct tests.id(x) as id, x as name from pg_catalog.unnest(p_sites) x) s on s.id = l.site_id
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.seed();
insert into cms.tenants (id, slug, name) values (tests.id('ao'), 'lok-ao', 'Lok ao');
insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref)
select tests.id('ao/s' || n), tests.id('ao'), 'https://ao' || n || '.example', 'https://ao' || n || '.example/r', tests.id('ao/secret' || n)
from generate_series(1, 3) n;
insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at)
select tests.id('ao/' || n), tests.id('ao'), n, 'delivered', 'lok-ao/releases/' || n || '.json', now(), now()
from generate_series(1, 4) n;
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, live_status)
values (tests.id('ao/1'), tests.id('ao/s1'), tests.id('ao'), 'ok', 'ok'),
       (tests.id('ao/2'), tests.id('ao/s1'), tests.id('ao'), 'ok', 'not_confirmed'),
       (tests.id('ao/3'), tests.id('ao/s1'), tests.id('ao'), 'ok', 'ok'),
       (tests.id('ao/4'), tests.id('ao/s1'), tests.id('ao'), 'ok', 'pending'),
       (tests.id('ao/2'), tests.id('ao/s2'), tests.id('ao'), 'ok', 'not_confirmed');

-- ---------------------------------------------------------------------------
-- The definition.
select is((select row(p.prosecdef, p.provolatile::text, p.proconfig, pg_get_function_result(p.oid))::text
           from pg_catalog.pg_proc p where p.oid = 'api.worker_sites_last_confirmed(uuid[])'::regprocedure),
  row(false, 's', array['search_path=""'], 'TABLE(site_id uuid, release_id uuid, release_number integer)')::text,
  'security invoker, stable (it writes nothing), search_path pinned');
select is_empty($$ select a.grantee from pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
  where p.oid = 'api.worker_sites_last_confirmed(uuid[])'::regprocedure
    and (a.grantee = 0 or a.grantee::regrole::text not in ('postgres', 'service_role')) $$, 'nobody but service_role and the owner may call it');
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ select * from api.worker_sites_last_confirmed('{}') $$, '42501', null, 'an editor cannot call it');
select tests.act_as_service();
select throws_ok($$ select * from api.worker_sites_last_confirmed(null) $$, '22023', null, 'a null array is refused');
select throws_ok($$ select * from api.worker_sites_last_confirmed(array[null::uuid]) $$, '22023', null, 'and a null site');

-- ---------------------------------------------------------------------------
-- The outages.
select is(tests.last('ao/s1', 'ao/s2', 'ao/s3'), 'ao/s1:3 ao/s2:- ao/s3:-',
  's1''s outage began after 3, the highest it confirmed (4 pending, 2 not confirmed); s2 and s3 never confirmed one');
select is((select release_id from api.worker_sites_last_confirmed(array[tests.id('ao/s1')])), tests.id('ao/3'), 'by the release''s id');
select tests.act_as_owner();
update cms.site_deliveries set live_status = 'ok' where release_id = tests.id('ao/4') and site_id = tests.id('ao/s1');
select tests.act_as_service();
select is(tests.last('ao/s1', 'ao/s1'), 'ao/s1:4', 's1 confirms 4: a new outage would begin after it; one row for a site named twice');
select is(tests.last('nobody'), 'nobody:-', 'an id that names no site: as one that confirmed nothing');

select * from finish();
rollback;
