-- supabase/tests/database/140_stage6_reads.test.sql
-- What the editor may read of shared state on its way to the site (20261228100000_stage6_reads.sql;
-- decision 107, stage 6): api.asset_publication and api.type_order_publication.
--   1. The definitions: SECURITY INVOKER, stable, search_path = '', executable by authenticated only.
--   2. A file's state, case by case: not read by a delivered release; read, and the proofs of the
--      entries that release changed (none opened, older, pending, unconfirmed, confirmed, absent, an
--      inactive site's, a site connected later); left out; a failed release; nothing to prove; the
--      five minutes, by the change's time moved back.
--   3. Which rows: the tenant's recent files without p_asset_id; any one file with it; not tracked
--      (unused, or a tenant with no active site).
--   4. A type's order, the same way.
--   5. Isolation: a member of another tenant, an outsider and a former member read nothing.
--
-- Every time is an offset in seconds from T = now(). The trigger that owns a file's version takes the
-- wall clock, so it is off here (owner, in this transaction) and the tests write versions and times.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx), tenant labak:
--   sites     5b01, 5b02 active, delivered #1 an hour ago; 5b03 inactive, delivered #1; 5b04 inactive
--             until section 2 makes it active, never delivered to, then first delivered to by #3
--   files     a801 used by published c801 (and c802), a802 used by a draft only, a803 used by published
--             c803 and not changed for a week; demo's a851 used by published c851 (demo has no site)
--   release   #1 delivered an hour ago, read every file at version 1 and `news` at 1
begin;
\ir _helpers.sql
select plan(74);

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
create function tests.at(p_seconds int) returns timestamptz
language sql
stable
set search_path = ''
as $$ select pg_catalog.now() + pg_catalog.make_interval(secs => p_seconds) $$;
-- What the caller reads of a801 (or another file): `<state>` ('-' for null).
create function tests.file_state(p_key text default 'a801') returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((select coalesce(p.state, '-') from api.asset_publication(tests.tenant('labak'), tests.k(p_key)) p), 'no row')
$$;
create function tests.order_state() returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((select coalesce(p.state, '-') from api.type_order_publication(tests.tenant('labak'), 'news') p), 'no row')
$$;
grant execute on function tests.k(text), tests.at(int), tests.file_state(text), tests.order_state() to authenticated;

-- A delivered (or other) release of labak's, numbered, delivered at T + p_seconds, with its inputs.
create function tests.release(p_key text, p_number int, p_status text, p_seconds int, p_inputs jsonb) returns void
language sql
set search_path = ''
as $$
  insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at, inputs, proofs_opened_at)
  values (tests.k(p_key), tests.tenant('labak'), p_number, p_status,
          case when p_status = 'delivered' then 'labak/releases/' || p_number || '.json' end,
          tests.at(p_seconds - 5), case when p_status = 'delivered' then tests.at(p_seconds) end, p_inputs,
          case when p_status = 'delivered' then tests.at(p_seconds) end)
$$;
-- a801's saved state: its version, and when it changed (and waits since, when p_pending).
create function tests.file(p_version int, p_changed int, p_pending boolean) returns void
language sql
set search_path = ''
as $$
  update cms.assets set details_version = p_version, details_changed_at = tests.at(p_changed),
                        details_pending_since = case when p_pending then tests.at(p_changed) end
  where id = tests.k('a801')
$$;
-- An entry's proof on a site, about release p_number.
create function tests.proof(p_site text, p_entry text, p_release text, p_number int, p_status text,
                            p_expect text default 'present', p_checked int default -10) returns void
language sql
set search_path = ''
as $$
  insert into cms.site_entry_proofs (site_id, entry_id, tenant_id, release_id, release_number, expect, content_hash,
                                     absent_checks, status, proven_by, attempts, checked_at)
  values (tests.k(p_site), tests.k(p_entry), tests.tenant('labak'), tests.k(p_release), p_number, p_expect,
          case when p_expect = 'present' then 'h' end,
          case when p_expect = 'absent' then '{"checks": [], "ownPath": null}'::jsonb end,
          p_status, case when p_status in ('confirmed', 'nothing_checked') then 'sweep' end, 1, tests.at(p_checked))
$$;
-- Back to: #1 only, a801 at version 1, no proofs, no order.
create function tests.fresh() returns void
language sql
set search_path = ''
as $$
  delete from cms.site_entry_proofs where tenant_id = tests.tenant('labak');
  delete from cms.site_order_proofs where tenant_id = tests.tenant('labak');
  delete from cms.release_changes where tenant_id = tests.tenant('labak');
  delete from cms.site_deliveries where tenant_id = tests.tenant('labak') and release_id <> tests.k('a101');
  delete from cms.releases where tenant_id = tests.tenant('labak') and id <> tests.k('a101');
  update cms.assets set details_version = 1, details_changed_at = null, details_pending_since = null
    where tenant_id = tests.tenant('labak');
  update cms.type_orders set version = 1, changed_at = null, pending_since = null where tenant_id = tests.tenant('labak');
$$;

select tests.seed();
alter table cms.assets disable trigger assets_zz_details_version;

insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
select tests.k(k), tests.tenant('labak'), 'https://' || k || '.example.is', 'https://' || k || '.example.is/api', gen_random_uuid(), a
from (values ('5b01', true), ('5b02', true), ('5b03', false), ('5b04', false)) as v (k, a);
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by)
select tests.k(k), tests.tenant(t), tests.tenant(t)::text || '/' || tests.k(k)::text || '/mynd.jpg', 'mynd.jpg', 'image/jpeg', 1000, 10, 10,
       repeat('a', 64), tests.persona(case when t = 'labak' then 'editor_labak' else 'editor_demo' end)
from (values ('a801', 'labak'), ('a802', 'labak'), ('a803', 'labak'), ('a851', 'demo')) as v (k, t);
insert into cms.entries (id, tenant_id, type, created_by)
select tests.k(k), tests.tenant(t), 'news', tests.persona(case when t = 'labak' then 'editor_labak' else 'editor_demo' end)
from (values ('c801', 'labak'), ('c802', 'labak'), ('c803', 'labak'), ('c804', 'labak'), ('c851', 'demo')) as v (k, t);
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
select e.id, e.tenant_id, 1,
       case when e.id = tests.k('c804') then jsonb_build_object('img', jsonb_build_object('_ref', tests.k('a802'), '_kind', 'asset')) else '{}' end,
       'T', e.created_by
from cms.entries e where e.id in (tests.k('c801'), tests.k('c802'), tests.k('c803'), tests.k('c804'), tests.k('c851'));
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by)
select tests.k(r), e.tenant_id, e.id, 1, 1, jsonb_build_object('img', jsonb_build_object('_ref', tests.k(a), '_kind', 'asset')), 'T', e.created_by
from (values ('d801', 'c801', 'a801'), ('d802', 'c802', 'a801'), ('d803', 'c803', 'a803'), ('d851', 'c851', 'a851')) as v (r, e, a)
join cms.entries e on e.id = tests.k(v.e);
update cms.entries e set published_rev_id = v.id, published_draft_version = 1, first_published_at = tests.at(-7200), last_published_at = tests.at(-7200)
from cms.revisions v where v.entry_id = e.id;
select tests.release('a101', 1, 'delivered', -3600, jsonb_build_object(
  'assets', (select jsonb_object_agg(a.id, 1) from cms.assets a where a.tenant_id = tests.tenant('labak')), 'order', '{"news": 1}'::jsonb));
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at)
select tests.k('a101'), tests.k(s), tests.tenant('labak'), 'ok', 1, tests.at(-3600), 'ok', tests.at(-3600)
from (values ('5b01'), ('5b02'), ('5b03')) as v (s);
-- a803 last changed a week ago; demo's a851 changed a minute ago and waits.
update cms.assets set details_version = 2, details_changed_at = tests.at(-604800) where id = tests.k('a803');
update cms.assets set details_version = 2, details_changed_at = tests.at(-60), details_pending_since = tests.at(-60) where id = tests.k('a851');
insert into cms.type_orders (tenant_id, type, version, changed_at, pending_since) values (tests.tenant('labak'), 'news', 1, null, null);

-- ---------------------------------------------------------------------------
-- 1. The definitions.
select is((select count(*)::int from pg_proc p
           where p.oid in ('api.asset_publication(uuid, uuid)'::regprocedure, 'api.type_order_publication(uuid, text)'::regprocedure)
             and not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=""']), 2,
  'both are SECURITY INVOKER, stable (they write nothing), with search_path = ''''');
select is_empty($$ select p.oid::regprocedure::text from pg_proc p
  where p.oid in ('api.asset_publication(uuid, uuid)'::regprocedure, 'api.type_order_publication(uuid, text)'::regprocedure)
    and (not has_function_privilege('authenticated', p.oid, 'execute')
         or has_function_privilege('anon', p.oid, 'execute')
         or has_function_privilege('service_role', p.oid, 'execute')
         or exists (select 1 from aclexplode(p.proacl) a
                    where a.grantee = 0 or a.grantee::regrole::text not in ('postgres', 'authenticated'))) $$,
  'both are executable by authenticated only (and the owner)');
select is(pg_catalog.pg_get_function_result('api.asset_publication(uuid, uuid)'::regprocedure),
  'TABLE(asset_id uuid, version integer, tracked boolean, state text, changed_at timestamp with time zone, read_at timestamp with time zone, confirmed_at timestamp with time zone)',
  'asset_publication returns the version, tracked, the state and two times');
select is(pg_catalog.pg_get_function_result('api.type_order_publication(uuid, text)'::regprocedure),
  'TABLE(type text, version integer, tracked boolean, state text, changed_at timestamp with time zone, read_at timestamp with time zone, confirmed_at timestamp with time zone)',
  'type_order_publication returns the same per type');

-- ---------------------------------------------------------------------------
-- 2. A file's state (read as editor_labak).
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), '-', 'a801 unchanged since versions began: no state');
select tests.act_as_owner();
select tests.file(2, -60, true);
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'pending', 'changed a minute ago, no delivered release has read it: pending');
select is((select p.read_at from api.asset_publication(tests.tenant('labak'), tests.k('a801')) p), null, 'and no read_at');
select tests.act_as_owner();
select tests.file(2, -301, true);
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'problem', 'the same, changed five minutes ago: a problem');

-- Read by #2, which changed c801 (c802 uses the file too, but #2 did not change it).
select tests.act_as_owner();
select tests.file(2, -60, false);
select tests.release('a102', 2, 'delivered', -30, jsonb_build_object('assets', jsonb_build_object(tests.k('a801'), 2)));
insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash) values (tests.tenant('labak'), tests.k('a102'), tests.k('c801'), 'changed', 'h');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'pending', 'read by #2, which changed c801; no proof opened yet: pending');
select is((select p.read_at from api.asset_publication(tests.tenant('labak'), tests.k('a801')) p), tests.at(-30),
  'read_at is #2''s delivery');
select tests.act_as_owner();
select tests.proof('5b01', 'c801', 'a102', 2, 'confirmed');
select tests.proof('5b02', 'c801', 'a101', 1, 'confirmed');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'pending', 'one site confirmed #2, the other only #1''s content: pending');
select tests.act_as_owner();
delete from cms.site_entry_proofs where site_id = tests.k('5b02');
select tests.proof('5b02', 'c801', 'a102', 2, 'pending');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'pending', 'one site confirmed, the other pending: pending');
select tests.act_as_owner();
select tests.file(2, -301, false);
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'problem', 'the same, five minutes after the change: a problem');
select tests.act_as_owner();
select tests.file(2, -60, false);
update cms.site_entry_proofs set status = 'unconfirmed' where site_id = tests.k('5b02');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'unconfirmed', 'a proof unconfirmed (its checks ran out): unconfirmed at once, final');
select tests.act_as_owner();
update cms.site_entry_proofs set status = 'nothing_checked', proven_by = 'sweep', checked_at = tests.at(-5) where site_id = tests.k('5b02');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), '-', 'confirmed on one site, nothing checked on the other: on the site, by the one confirmation');
select is((select p.confirmed_at from api.asset_publication(tests.tenant('labak'), tests.k('a801')) p), tests.at(-10),
  'confirmed_at is the latest real confirmation, never a nothing_checked');
-- The file's own alt text is on no site (20261231110000_image_use_alts): its version is not waited for.
-- (The details' trigger is off in this file, so both numbers are set by hand; 151 has the trigger's side.)
select tests.act_as_owner();
update cms.assets set details_version = 3, details_shown_version = 2 where id = tests.k('a801');
select tests.act_as(tests.persona('editor_labak'));
select is((select p.version || '/' || coalesce(p.state, '-') || '/' || p.confirmed_at::text from api.asset_publication(tests.tenant('labak'), tests.k('a801')) p),
  '3/-/' || tests.at(-10)::text, 'the file''s own alt text changed since: a new version, and still on the site');
select tests.act_as_owner();
update cms.assets set details_version = 2, details_shown_version = null where id = tests.k('a801');
select tests.act_as_owner();
update cms.site_entry_proofs set status = 'nothing_checked' where site_id = tests.k('5b01');
select tests.act_as(tests.persona('editor_labak'));
select is((select coalesce(p.state, '-') || '/' || coalesce(p.confirmed_at::text, '-') from api.asset_publication(tests.tenant('labak'), tests.k('a801')) p),
  'unchecked/-', 'nothing checked on every site: unchecked, never on the site, and no confirmed_at');
select tests.act_as_owner();
update cms.site_entry_proofs set status = 'confirmed', checked_at = tests.at(-10) where site_id = tests.k('5b01');
select tests.act_as(tests.persona('editor_labak'));
select is((select p.changed_at from api.asset_publication(tests.tenant('labak'), tests.k('a801')) p), tests.at(-60),
  'changed_at is the change''s');
select tests.act_as_owner();
-- The inactive site's unconfirmed proof, and a proof that expects c801 absent, say nothing.
insert into cms.site_entry_proofs (site_id, entry_id, tenant_id, release_id, release_number, expect, content_hash, status, attempts)
values (tests.k('5b03'), tests.k('c801'), tests.tenant('labak'), tests.k('a102'), 2, 'present', 'h', 'unconfirmed', 10);
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), '-', 'an inactive site''s unconfirmed proof is not read');
select tests.act_as_owner();
delete from cms.site_entry_proofs where site_id = tests.k('5b02');
select tests.proof('5b02', 'c801', 'a102', 2, 'confirmed', 'absent');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'pending', 'a confirmed proof that the entry, still published, is absent: not proven, pending');
select tests.act_as_owner();
select tests.file(2, -301, false);
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'problem', 'and five minutes after the change, a problem');
select tests.act_as_owner();
select tests.file(2, -60, false);
delete from cms.site_entry_proofs where site_id = tests.k('5b02');
select tests.proof('5b02', 'c801', 'a102', 2, 'confirmed');
-- An active site no release has been delivered to yet should hold it too.
update cms.sites set active = true where id = tests.k('5b04');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'pending', 'an active site never delivered to, with no proof: pending');
-- A site first delivered to after #2 is site_entry_checks' business.
select tests.act_as_owner();
select tests.release('a103', 3, 'delivered', -10, jsonb_build_object('assets', jsonb_build_object(tests.k('a801'), 2)));
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at)
values (tests.k('a103'), tests.k('5b04'), tests.tenant('labak'), 'ok', 1, tests.at(-10), 'ok', tests.at(-10));
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), '-', 'a site connected after #2, with no proof, is not waited for');
select tests.act_as_owner();
update cms.sites set active = false where id = tests.k('5b04');

-- Left out, a failed release, and nothing to prove.
select tests.act_as_owner();
select tests.fresh();
select tests.file(2, -60, true);
select tests.release('a102', 2, 'delivered', -30, jsonb_build_object('assets', '{}'::jsonb, 'left_out', jsonb_build_object(tests.k('a801'), 2)));
select tests.release('a103', 3, 'failed', -20, jsonb_build_object('assets', jsonb_build_object(tests.k('a801'), 2)));
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'unconfirmed', 'left out by #2 (and read only by #3, which failed): unconfirmed, final');
select tests.act_as_owner();
update cms.releases set inputs = jsonb_build_object('assets', '{}'::jsonb) where id = tests.k('a102');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'pending', 'read by no delivered release, left out by none: pending (a failed release counts for nothing)');
select tests.act_as_owner();
select tests.release('a104', 4, 'delivered', -10, jsonb_build_object('assets', jsonb_build_object(tests.k('a801'), 2)));
select tests.act_as(tests.persona('editor_labak'));
select is((select coalesce(p.state, '-') || '/' || coalesce(p.read_at::text, '-') || '/' || coalesce(p.confirmed_at::text, '-')
           from api.asset_publication(tests.tenant('labak'), tests.k('a801')) p),
  'unchecked/' || tests.at(-10)::text || '/-',
  'read by #4, which changed no entry that shows it (a default alt text, say): unchecked, nothing claimed of the site');
select tests.act_as_owner();
select tests.file(3, -5, true);
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'pending', 'a later change, at version 3, that #4 did not read: pending');
-- A release delivered before the change cannot have read it, whatever it records.
select tests.act_as_owner();
update cms.releases set inputs = jsonb_build_object('assets', jsonb_build_object(tests.k('a801'), 3)) where id = tests.k('a104');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.file_state(), 'pending', 'a release delivered before the change is not taken to have read it');

-- ---------------------------------------------------------------------------
-- 3. Which rows.
select tests.act_as_owner();
select tests.fresh();
select tests.file(2, -60, true);
update cms.assets set details_version = 2, details_changed_at = tests.at(-30), details_pending_since = tests.at(-30) where id = tests.k('a802');
update cms.assets set details_version = 2, details_changed_at = tests.at(-604800) where id = tests.k('a803');
select tests.act_as(tests.persona('editor_labak'));
select is((select string_agg(right(p.asset_id::text, 4) || '=' || p.tracked || '/' || coalesce(p.state, '-'), ' ' order by p.asset_id)
           from api.asset_publication(tests.tenant('labak')) p),
  'a801=true/pending a802=false/-',
  'without a file: the tenant''s recent files; one only a draft uses is not tracked and claims nothing');
select is((select p.version || '/' || p.tracked || '/' || coalesce(p.state, '-') || '/' || coalesce(p.changed_at::text, '-')
           from api.asset_publication(tests.tenant('labak'), tests.k('a803')) p),
  '2/true/-/-', 'one file named, changed a week ago: its version, tracked, no state and no time');
select tests.act_as_owner();
update cms.assets set details_changed_at = tests.at(-3 * 86400) where id = tests.k('a801');
select tests.act_as(tests.persona('editor_labak'));
select is((select string_agg(right(p.asset_id::text, 4) || '=' || coalesce(p.state, '-'), ' ' order by p.asset_id) from api.asset_publication(tests.tenant('labak')) p),
  'a801=problem a802=-', 'a change three days old that no release has read stays listed, as a problem');
select tests.act_as_owner();
update cms.assets set details_pending_since = null where id = tests.k('a801');
select tests.act_as(tests.persona('editor_labak'));
select is((select coalesce(p.state, '-') from api.asset_publication(tests.tenant('labak')) p where p.asset_id = tests.k('a801')),
  'problem', 'and so without its pending mark, within the seven days: the marks decide nothing');
select is((select count(*)::int from api.asset_publication(tests.tenant('labak'), tests.k('a851'))), 0,
  'another tenant''s file named under this tenant: no row');
select tests.act_as(tests.persona('editor_demo'));
select is((select p.tracked::text || '/' || coalesce(p.state, '-') from api.asset_publication(tests.tenant('demo'), tests.k('a851')) p),
  'false/-', 'a tenant with no active site: not tracked, and no state');

-- ---------------------------------------------------------------------------
-- 4. A type's order.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.order_state(), '-', 'an order never moved: no state');
select is((select count(*)::int from api.type_order_publication(tests.tenant('labak'))), 0,
  'without a type: no recent order, no row');
select tests.act_as_owner();
update cms.type_orders set version = 2, changed_at = tests.at(-60), pending_since = tests.at(-60) where tenant_id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.order_state(), 'pending', 'moved a minute ago, not read: pending');
select is((select string_agg(p.type || '=' || coalesce(p.state, '-'), ' ') from api.type_order_publication(tests.tenant('labak')) p),
  'news=pending', 'without a type: the recent orders');
select tests.act_as_owner();
update cms.type_orders set changed_at = tests.at(-301), pending_since = tests.at(-301) where tenant_id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.order_state(), 'problem', 'the same, five minutes after: a problem');
select tests.act_as_owner();
update cms.type_orders set changed_at = tests.at(-60), pending_since = null where tenant_id = tests.tenant('labak');
select tests.release('a102', 2, 'delivered', -30, jsonb_build_object('assets', '{}'::jsonb, 'order', '{"news": 2}'::jsonb));
select tests.act_as(tests.persona('editor_labak'));
select is(tests.order_state(), 'pending', 'read by #2, no order proof: pending');
select tests.act_as_owner();
insert into cms.site_order_proofs (site_id, type, tenant_id, release_id, release_number, order_version, pages, status, attempts, checked_at)
values (tests.k('5b01'), 'news', tests.tenant('labak'), tests.k('a102'), 2, 2, '[]', 'confirmed', 1, tests.at(-8)),
       (tests.k('5b02'), 'news', tests.tenant('labak'), tests.k('a101'), 1, 1, '[]', 'confirmed', 1, tests.at(-3000));
select tests.act_as(tests.persona('editor_labak'));
select is(tests.order_state(), 'pending', 'one site proved version 2, the other only version 1: pending');
select tests.act_as_owner();
update cms.site_order_proofs set release_id = tests.k('a102'), release_number = 2, order_version = 2, status = 'pending'
where site_id = tests.k('5b02');
update cms.type_orders set changed_at = tests.at(-301) where tenant_id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.order_state(), 'problem', 'version 2 pending on one site five minutes after the move: a problem');
select tests.act_as_owner();
update cms.type_orders set changed_at = tests.at(-60) where tenant_id = tests.tenant('labak');
update cms.site_order_proofs set status = 'unconfirmed' where site_id = tests.k('5b02');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.order_state(), 'unconfirmed', 'an unconfirmed order proof: unconfirmed at once, final');
select tests.act_as_owner();
update cms.site_order_proofs set status = 'confirmed', checked_at = tests.at(-4) where site_id = tests.k('5b02');
select tests.act_as(tests.persona('editor_labak'));
select is((select coalesce(p.state, '-') || '/' || (p.confirmed_at = tests.at(-4)) from api.type_order_publication(tests.tenant('labak'), 'news') p),
  '-/true', 'confirmed on both sites: on the site, at the latest check');
select tests.act_as_owner();
update cms.site_order_proofs set status = 'nothing_checked' where tenant_id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select is((select coalesce(p.state, '-') || '/' || coalesce(p.confirmed_at::text, '-') from api.type_order_publication(tests.tenant('labak'), 'news') p),
  'unchecked/-', 'nothing checked on both sites: unchecked, no confirmed_at');
select tests.act_as_owner();
update cms.site_order_proofs set status = 'confirmed' where tenant_id = tests.tenant('labak');
update cms.sites set active = true where id = tests.k('5b04');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.order_state(), 'pending', 'an active site never delivered to, with no order proof: pending');
select tests.act_as_owner();
update cms.sites set active = false where id = tests.k('5b04');

-- ---------------------------------------------------------------------------
-- 5. Isolation: the rows above, as others.
select tests.act_as(tests.persona('editor_demo'));
select is((select count(*)::int from api.asset_publication(tests.tenant('labak'))), 0, 'editor_demo reads none of labak''s files');
select is((select count(*)::int from api.asset_publication(tests.tenant('labak'), tests.k('a801'))), 0, 'nor one named');
select is((select count(*)::int from api.type_order_publication(tests.tenant('labak'))), 0, 'nor labak''s orders');
select tests.act_as(tests.persona('outsider'));
select is((select count(*)::int from api.asset_publication(tests.tenant('labak'))) + (select count(*)::int from api.asset_publication(tests.tenant('demo'))),
  0, 'an outsider reads no file of either tenant');
select is((select count(*)::int from api.type_order_publication(tests.tenant('labak'), 'news')), 0, 'nor an order');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is((select count(*)::int from api.asset_publication(tests.tenant('labak'))) + (select count(*)::int from api.asset_publication(tests.tenant('labak'), tests.k('a801')))
          + (select count(*)::int from api.type_order_publication(tests.tenant('labak'))),
  0, 'a platform admin at aal2, no member of the tenant, reads nothing of either');
select tests.act_as(tests.persona('revoked'));
select is((select count(*)::int from api.asset_publication(tests.tenant('labak'), tests.k('a801'))), 0, 'a former member reads nothing');
select tests.act_as_anon();
select throws_ok($$ select * from api.asset_publication(null, null) $$, '42501', null, 'anon cannot call asset_publication');
select tests.act_as_service();
select throws_ok($$ select * from api.type_order_publication(null, null) $$, '42501', null, 'service_role cannot call type_order_publication');

-- ---------------------------------------------------------------------------
-- 6. The panel's partial save, api.save_asset_detail_fields (the version trigger on again here).
select tests.act_as_owner();
alter table cms.assets enable trigger assets_zz_details_version;
select is((select count(*)::int from pg_proc p
           where p.oid = 'api.save_asset_detail_fields(uuid, text[], real, real, text, text, text)'::regprocedure
             and not p.prosecdef and p.provolatile = 'v' and p.proconfig = array['search_path=""']), 1,
  'save_asset_detail_fields is SECURITY INVOKER with search_path = ''''');
select is_empty($$ select 1 from pg_proc p
  where p.oid = 'api.save_asset_detail_fields(uuid, text[], real, real, text, text, text)'::regprocedure
    and (not has_function_privilege('authenticated', p.oid, 'execute')
         or has_function_privilege('anon', p.oid, 'execute')
         or has_function_privilege('service_role', p.oid, 'execute')
         or exists (select 1 from aclexplode(p.proacl) a
                    where a.grantee = 0 or a.grantee::regrole::text not in ('postgres', 'authenticated'))) $$,
  'it is executable by authenticated only (and the owner)');
update cms.assets set caption = 'Fyrri', credit = 'Þóra', focal_x = null, focal_y = null where id = tests.k('a803');
create temp table v0 as select details_version as v from cms.assets where id = tests.k('a803');
grant select on v0 to authenticated;
-- Another editor's focal point lands after this editor's panel read the file, before its caption save.
update cms.assets set focal_x = 0.2, focal_y = 0.8 where id = tests.k('a803');
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_asset_detail_fields(tests.k('a803'), array['caption'], null, null, null, 'Ný', null), (select v + 2 from v0),
  'a caption saved alone returns the version it made (two above what the panel read: the other save came between)');
select tests.act_as_owner();
select is((select row(focal_x, focal_y, caption, credit)::text from cms.assets where id = tests.k('a803')), '(0.2,0.8,Ný,Þóra)',
  'the other editor''s focal point, and the credit, are kept: only the caption was written');
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_asset_detail_fields(tests.k('a803'), array['caption'], 0.9, 0.9, 'x', 'Ný', 'x'), null,
  'naming only the caption, which is already so, changes nothing (the other values sent are not written): null');
select is(api.save_asset_detail_fields(tests.k('a803'), array['focal', 'credit'], null, null, null, null, null), (select v + 3 from v0),
  'a field named with null clears it');
select tests.act_as_owner();
select is((select row(focal_x, focal_y, caption, credit)::text from cms.assets where id = tests.k('a803')), '(,,Ný,)',
  'the focal point and the credit cleared, the caption kept');
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ select api.save_asset_detail_fields(tests.k('a803'), array[]::text[], null, null, null, 'x', null) $$, 'P0001', 'no_fields', 'an empty list is refused');
select throws_ok($$ select api.save_asset_detail_fields(tests.k('a803'), null, null, null, null, 'x', null) $$, 'P0001', 'no_fields', 'a null list is refused');
select throws_ok($$ select api.save_asset_detail_fields(tests.k('a803'), array['caption', 'title'], null, null, null, 'x', null) $$, 'P0001', 'unknown_field', 'an unknown field is refused');
select throws_ok($$ select api.save_asset_detail_fields(tests.k('a803'), array[null]::text[], null, null, null, 'x', null) $$, 'P0001', 'unknown_field', 'a null field is refused');
select throws_ok($$ select api.save_asset_detail_fields(tests.k('a803'), array['focal'], 2, 2, null, null, null) $$, '23514', null, 'a value out of range is refused by the column''s check');
select tests.act_as(tests.persona('editor_demo'));
select throws_ok($$ select api.save_asset_detail_fields(tests.k('a803'), array['caption'], null, null, null, 'Annars', null) $$, 'P0001', 'not_found', 'another tenant''s editor: not_found');
select tests.act_as(tests.persona('outsider'));
select throws_ok($$ select api.save_asset_detail_fields(tests.k('a803'), array['caption'], null, null, null, 'Annars', null) $$, 'P0001', 'not_found', 'an outsider: not_found');
select tests.act_as_anon();
select throws_ok($$ select api.save_asset_detail_fields(null, null, null, null, null, null, null) $$, '42501', null, 'anon cannot call it');
select tests.act_as_service();
select throws_ok($$ select api.save_asset_detail_fields(null, null, null, null, null, null, null) $$, '42501', null, 'nor service_role');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ select api.save_asset_detail_fields(tests.k('a803'), array['caption'], null, null, null, 'Annars', null) $$, 'P0001', 'tenant_inactive', 'a suspended tenant: tenant_inactive');
select tests.act_as_owner();
select is((select caption from cms.assets where id = tests.k('a803')), 'Ný', 'no refused call changed anything');

select * from finish();
rollback;
