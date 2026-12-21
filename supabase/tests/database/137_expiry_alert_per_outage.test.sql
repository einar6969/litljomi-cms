-- supabase/tests/database/137_expiry_alert_per_outage.test.sql
-- One expiry alert per site per outage (20261221120000_expiry_alert_per_outage.sql; Einar, 2026-12-21;
-- spec §7.2, §8.4). api.worker_mark_expiry_alerted_v2 marks a release for every site given, as the first
-- version does, and answers per site the release of the same outage already alerted for: one at or above
-- the newest release the site confirmed, or any if it never confirmed one. Two calls at once are in
-- retention-expiry.integration.test.ts.
--
-- Fixtures (owner context; tests.id(name) = md5(name)): tenant `ao` with sites s1, s2 and releases 1..6
-- delivered; s1 confirmed release 2 (and not 3..6), s2 confirmed nothing. Tenant `ox` with site s1 and
-- release 1, its own.
begin;
\ir _helpers.sql
select plan(15);

create function tests.id(p_name text) returns uuid language sql set search_path = ''
as $$ select pg_catalog.md5(p_name)::uuid $$;
-- The answer of one call as `site:alerted release number`, `-` for none, in site order.
create function tests.mark(p_release text, variadic p_sites text[]) returns text language sql set search_path = ''
as $$
  select pg_catalog.string_agg(coalesce(s.name, '?') || ':' || coalesce(m.alerted_release_number::text, '-'), ' ' order by s.name)
  from api.worker_mark_expiry_alerted_v2(tests.id(p_release), (select pg_catalog.array_agg(tests.id(x)) from pg_catalog.unnest(p_sites) x)) m
  left join (select distinct tests.id(x) as id, x as name from pg_catalog.unnest(p_sites) x) s on s.id = m.site_id
$$;
create function tests.marked(p_release text) returns text[] language sql set search_path = ''
as $$
  select pg_catalog.array_agg(s.name order by s.name)
  from cms.releases r, pg_catalog.unnest(r.expiry_alerted_sites) u
  join (values ('ao/s1'), ('ao/s2'), ('ox/s1')) as s (name) on tests.id(s.name) = u
  where r.id = tests.id(p_release)
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

select tests.seed();
insert into cms.tenants (id, slug, name) values (tests.id('ao'), 'lok-ao', 'Lok ao'), (tests.id('ox'), 'lok-ox', 'Lok ox');
insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref)
values (tests.id('ao/s1'), tests.id('ao'), 'https://ao1.example', 'https://ao1.example/r', tests.id('ao/secret1')),
       (tests.id('ao/s2'), tests.id('ao'), 'https://ao2.example', 'https://ao2.example/r', tests.id('ao/secret2')),
       (tests.id('ox/s1'), tests.id('ox'), 'https://ox1.example', 'https://ox1.example/r', tests.id('ox/secret1'));
insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at)
select tests.id('ao/' || n), tests.id('ao'), n, 'delivered', 'lok-ao/releases/' || n || '.json', now(), now()
from generate_series(1, 6) n;
insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at)
values (tests.id('ox/1'), tests.id('ox'), 1, 'delivered', 'lok-ox/releases/1.json', now(), now());
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, live_status)
values (tests.id('ao/2'), tests.id('ao/s1'), tests.id('ao'), 'ok', 'ok'),
       (tests.id('ao/3'), tests.id('ao/s1'), tests.id('ao'), 'ok', 'not_confirmed');

-- ---------------------------------------------------------------------------
-- The definition.
select is((select row(p.prosecdef, p.provolatile::text, p.proconfig, pg_get_function_result(p.oid))::text
           from pg_catalog.pg_proc p where p.oid = 'api.worker_mark_expiry_alerted_v2(uuid, uuid[])'::regprocedure),
  row(false, 'v', array['search_path=""'], 'TABLE(site_id uuid, alerted_release_id uuid, alerted_release_number integer)')::text,
  'security invoker, search_path pinned, one row per site');
select is_empty($$ select a.grantee from pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
  where p.oid = 'api.worker_mark_expiry_alerted_v2(uuid, uuid[])'::regprocedure
    and (a.grantee = 0 or a.grantee::regrole::text not in ('postgres', 'service_role')) $$, 'nobody but service_role and the owner may call it');
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ select * from api.worker_mark_expiry_alerted_v2(gen_random_uuid(), '{}') $$, '42501', null, 'an editor cannot call it');
select tests.act_as_service();
select throws_ok($$ select * from api.worker_mark_expiry_alerted_v2(null, '{}') $$, '22023', null, 'a null release is refused');
select throws_ok($$ select * from api.worker_mark_expiry_alerted_v2(tests.id('ao/1'), array[null::uuid]) $$, '22023', null, 'and a null site');
select throws_ok($$ select * from api.worker_mark_expiry_alerted_v2(gen_random_uuid(), '{}') $$, 'P0001', 'not_found', 'an unknown release is not_found');

-- ---------------------------------------------------------------------------
-- The outage of s1 began after release 2, its newest confirmed; s2 never confirmed one.
select is(tests.mark('ao/1', 'ao/s1', 'ao/s2'), 'ao/s1:- ao/s2:-', 'release 1: no alert yet for either site');
select is(tests.marked('ao/1'), array['ao/s1', 'ao/s2'], 'and it is marked for both');
select is(tests.mark('ao/3', 'ao/s1', 'ao/s2'), 'ao/s1:- ao/s2:1', 'release 3: s1''s mark on 1 is of an outage that ended when it confirmed 2; s2''s is of this one');
select is(tests.marked('ao/3'), array['ao/s1', 'ao/s2'], 'marked for both all the same');
select is(tests.mark('ao/4', 'ao/s1', 'ao/s1'), 'ao/s1:3', 'release 4: s1 was alerted for on 3, in this outage; one row for a site named twice');
select is(tests.mark('ao/3', 'ao/s1'), 'ao/s1:4', 'the release itself does not count, another of the outage does');
select tests.act_as_owner();
update cms.releases set expiry_alerted_sites = null where tenant_id = tests.id('ao') and number in (3, 4);
update cms.releases set expiry_alerted_sites = array[tests.id('ao/s1')] where id = tests.id('ao/2');
select tests.act_as_service();
select is(tests.mark('ao/5', 'ao/s1'), 'ao/s1:2', 'a mark on the release the site last confirmed is of this outage too');
-- Another tenant's release and site: neither counts for the other.
select is(tests.mark('ox/1', 'ao/s1'), 'ao/s1:-', 'a site of another tenant, as if it never confirmed this tenant''s releases: no alert of this tenant counts');
select is(tests.mark('ao/6', 'ox/s1'), 'ox/s1:-', 'and a site with no delivery here is answered by this tenant''s marks alone');

select * from finish();
rollback;
