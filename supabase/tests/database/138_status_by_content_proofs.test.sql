-- supabase/tests/database/138_status_by_content_proofs.test.sql
-- The editor's status by proof of content (20261227100000_status_by_content_proofs.sql; decision 107;
-- docs/plans/publishing-architecture.md, sections 3.3 and 3.10, stage 2b): api.publication_status's
-- content_proof, which says whether what a later release gave an entry is proven on its sites.
--   1. The column: appended last, text, the view's grants unchanged.
--   2. Dark: null in every case with no switch row, and with another tenant's row only.
--   3. With the switch on for the tenant, and then for all, each case below.
--   4. Which sites count: one delivered to by the change's release or earlier, its delivery of that
--      release recorded or not; not one connected later, never delivered to, or inactive. Whether the
--      release's proofs are opened is not read.
--   5. RLS: the rows are a member's only.
--   6. An entry left out of a release (releases.error, `omitted` or `fallback`): the view's `omitted`
--      says so, for the request's own release and for the latest, as before; content_proof beside it
--      is what the changes say. The editor shows „Birting á vef mistókst“ for `omitted` before it reads
--      content_proof (status.test.ts). One left out by a release (recorded removed) and back in a later
--      one is pending on that later release's proof.
-- That the view is otherwise unchanged, over a generated history, is 122_status_first_delivery's.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx), tenant labak:
--   sites     5b01, 5b02 active, each delivered #1, #2 and #4; 5b03 inactive, delivered #2;
--             5b04 active, never delivered to; 5b05 active, connected later: first delivered #4
--             (5b04 and 5b05 are site_entry_checks' business, and hold no proofs)
--   releases  a101 #1 delivered, a102 #2 delivered, a103 #3 failed, a104 #4 delivered (the latest,
--             changing nothing here); each with inputs and its proofs opened
--   entries   each with a request committed in #1 (e2xx) unless said otherwise; what #2 did to it, its
--             proofs on 5b01 / 5b02 (release, expectation, status), and content_proof with the switch on:
--     c201  changed in #2; confirmed / confirmed; an unconfirmed row on 5b03  -> null
--     c202  changed in #2; no row / no row                                   -> pending
--     c203  changed in #2; #1 confirmed (older) / confirmed                  -> pending
--     c204  changed in #2; pending / confirmed                               -> pending
--     c205  changed in #2; unconfirmed / pending                             -> unconfirmed
--     c206  changed in #2; nothing_checked / nothing_checked                 -> null
--     c207  nothing after #1; no rows                                        -> null
--     c208  removed in #2 (no added or changed row); no rows                 -> null
--     c209  changed in #2, no rows, and its latest request a committed unpublish -> null
--     c20a  changed in #2, no rows, and its latest request still validating  -> null
--     c20b  its request a send again committed in #1; changed in #2; no rows -> pending
--     c20c  a send again committed in #2, which changed it; a #1 row still pending -> null
--     c20d  its change recorded by #3, which failed; no rows                 -> null
--     c20e  changed in #2; both rows expect it absent at #2                  -> null
--     c20f  published in #2 itself (its own request); no rows                -> null
--     c210  changed in #2; confirmed / no row                                -> pending
--   left out (section 6; tests.proofs() lists c201..c210 only):
--     c211  published in #2, which left it out (#2's error lists it under omitted) -> omitted, null
--     c212  changed in #2, pending on 5b01; #4 served its previous projection (fallback) -> omitted, pending
--     c213  left out by #2 (omitted, recorded removed), back in #4 (added); no rows -> not omitted, pending
begin;
\ir _helpers.sql
select plan(16);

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
-- Every labak row the caller reads, as `<entry key>=<content_proof>` ('-' for null), in entry order.
create function tests.proofs() returns text
language sql
stable
set search_path = ''
as $$
  select pg_catalog.string_agg(pg_catalog.right(s.entry_id::text, 4) || '=' || coalesce(s.content_proof, '-'), ' ' order by s.entry_id)
  from api.publication_status s where s.tenant_id = tests.tenant('labak') and s.entry_id <= tests.k('c210')
$$;
-- The entries left out (section 6), as `<entry key>=<omitted>/<content_proof>`.
create function tests.left_out() returns text
language sql
stable
set search_path = ''
as $$
  select pg_catalog.string_agg(pg_catalog.right(s.entry_id::text, 4) || '=' || s.omitted || '/' || coalesce(s.content_proof, '-'), ' ' order by s.entry_id)
  from api.publication_status s where s.entry_id in (tests.k('c211'), tests.k('c212'), tests.k('c213'))
$$;
grant execute on function tests.k(text), tests.proofs(), tests.left_out() to authenticated;

select tests.seed();

insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
select tests.k(k), tests.tenant('labak'), 'https://' || k || '.example.is', 'https://' || k || '.example.is/api', gen_random_uuid(), a
from (values ('5b01', true), ('5b02', true), ('5b03', false), ('5b04', true), ('5b05', true)) as v (k, a);
insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at, inputs, proofs_opened_at)
select tests.k(k), tests.tenant('labak'), n, s, case when s = 'delivered' then 'labak/releases/' || n || '.json' end,
       now() - make_interval(hours => 5 - n), case when s = 'delivered' then now() - make_interval(hours => 5 - n) end,
       '{"assets": {}, "order": {}}'::jsonb, case when s = 'delivered' then now() - make_interval(hours => 5 - n) end
from (values ('a101', 1, 'delivered'), ('a102', 2, 'delivered'), ('a103', 3, 'failed'), ('a104', 4, 'delivered')) as v (k, n, s);
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at)
select tests.k(r), tests.k(s), tests.tenant('labak'), 'ok', 1, now() - interval '1 hour', 'ok', now() - interval '1 hour'
from (values ('a101', '5b01'), ('a101', '5b02'), ('a102', '5b01'), ('a102', '5b02'), ('a102', '5b03'),
             ('a104', '5b01'), ('a104', '5b02'), ('a104', '5b05')) as v (r, s);

insert into cms.entries (id, tenant_id, type, slug, created_by)
select tests.k(k), tests.tenant('labak'), 'news', k, tests.persona('editor_labak')
from unnest(array['c201', 'c202', 'c203', 'c204', 'c205', 'c206', 'c207', 'c208', 'c209', 'c20a', 'c20b', 'c20c',
                  'c20d', 'c20e', 'c20f', 'c210', 'c211', 'c212', 'c213']) as k;
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by)
select tests.revision('d' || substr(k, 2)), tests.tenant('labak'), tests.k(k), 1, 1, '{}', k, tests.persona('editor_labak')
from unnest(array['c201', 'c202', 'c203', 'c204', 'c205', 'c206', 'c207', 'c208', 'c209', 'c20a', 'c20b', 'c20c',
                  'c20d', 'c20e', 'c20f', 'c210', 'c211', 'c212', 'c213']) as k;
-- Each entry's publish, committed in #1 (c20f's in #2), four hours ago (c20f's two).
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, revision_id, release_id)
select tests.k('e' || substr(k, 2)), tests.tenant('labak'), tests.k(k), 'publish', 1, tests.persona('editor_labak'),
       now() - make_interval(hours => case when k = 'c20f' then 2 else 4 end), 'committed', tests.revision('d' || substr(k, 2)),
       tests.k(case when k in ('c20c', 'c20f', 'c211') then 'a102' else 'a101' end)
from unnest(array['c201', 'c202', 'c203', 'c204', 'c205', 'c206', 'c207', 'c208', 'c209', 'c20a', 'c20b', 'c20c',
                  'c20d', 'c20e', 'c20f', 'c210', 'c211', 'c212', 'c213']) as k;
-- c20b's and c20c's are sends again (put past the trigger that refuses one while the switch is off,
-- as 133_send_again does); c209 is then withdrawn in #1, and c20a asked again, not decided yet.
update cms.publish_requests set action = 'redeliver' where id in (tests.k('e20b'), tests.k('e20c'));
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, revision_id, release_id) values
  (tests.k('e309'), tests.tenant('labak'), tests.k('c209'), 'unpublish', null, tests.persona('editor_labak'), now() - interval '3 hours 30 minutes',
   'committed', null, tests.k('a101')),
  (tests.k('e30a'), tests.tenant('labak'), tests.k('c20a'), 'publish', 1, tests.persona('editor_labak'), now() - interval '1 minute',
   'validating', null, null);

insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash)
select tests.tenant('labak'), tests.k(r), tests.k(e), c, case when c <> 'removed' then 'h-' || e || '-' || r end
from (values ('a102', 'c201', 'changed'), ('a102', 'c202', 'changed'), ('a102', 'c203', 'changed'), ('a102', 'c204', 'changed'),
             ('a102', 'c205', 'changed'), ('a102', 'c206', 'changed'), ('a102', 'c208', 'removed'), ('a102', 'c209', 'changed'),
             ('a102', 'c20a', 'changed'), ('a102', 'c20b', 'changed'), ('a102', 'c20c', 'changed'), ('a103', 'c20d', 'changed'),
             ('a102', 'c20e', 'changed'), ('a102', 'c20f', 'added'), ('a102', 'c210', 'changed'),
             ('a102', 'c212', 'changed'), ('a102', 'c213', 'removed'), ('a104', 'c213', 'added')) as v (r, e, c);
-- What #2 and #4 left out (§7.1), as the build records it.
update cms.releases set error = jsonb_build_object('omitted', jsonb_build_array(jsonb_build_object('entryId', tests.k('c211')::text),
                                                                                 jsonb_build_object('entryId', tests.k('c213')::text)))
where id = tests.k('a102');
update cms.releases set error = jsonb_build_object('fallback', jsonb_build_array(jsonb_build_object('entryId', tests.k('c212')::text)))
where id = tests.k('a104');

insert into cms.site_entry_proofs (site_id, entry_id, tenant_id, release_id, release_number, expect, content_hash, absent_checks,
                                   status, proven_by, attempts)
select tests.k(s), tests.k(e), tests.tenant('labak'), tests.k(r), case r when 'a101' then 1 else 2 end, x,
       case when x = 'present' then 'h-' || e || '-' || r end,
       case when x = 'absent' then '{"checks": [], "ownPath": null}'::jsonb end,
       st, case when st in ('confirmed', 'nothing_checked') then 'sweep' end, case when st = 'pending' then 0 else 1 end
from (values ('5b01', 'c201', 'a102', 'present', 'confirmed'), ('5b02', 'c201', 'a102', 'present', 'confirmed'),
             ('5b03', 'c201', 'a102', 'present', 'unconfirmed'),
             ('5b01', 'c203', 'a101', 'present', 'confirmed'), ('5b02', 'c203', 'a102', 'present', 'confirmed'),
             ('5b01', 'c204', 'a102', 'present', 'pending'), ('5b02', 'c204', 'a102', 'present', 'confirmed'),
             ('5b01', 'c205', 'a102', 'present', 'unconfirmed'), ('5b02', 'c205', 'a102', 'present', 'pending'),
             ('5b01', 'c206', 'a102', 'present', 'nothing_checked'), ('5b02', 'c206', 'a102', 'present', 'nothing_checked'),
             ('5b01', 'c20c', 'a101', 'present', 'pending'),
             ('5b01', 'c20e', 'a102', 'absent', 'pending'), ('5b02', 'c20e', 'a102', 'absent', 'unconfirmed'),
             ('5b01', 'c210', 'a102', 'present', 'confirmed'),
             ('5b01', 'c212', 'a102', 'present', 'pending'), ('5b02', 'c212', 'a102', 'present', 'confirmed')) as v (s, e, r, x, st);

-- ---------------------------------------------------------------------------
-- 1. The column.
select is((select (pg_catalog.array_agg(a.attname::text order by a.attnum desc))[1:2]
           from pg_catalog.pg_attribute a
           where a.attrelid = to_regclass('api.publication_status') and a.attnum > 0 and not a.attisdropped),
  array['content_proof', 'content_requested_at'], 'publication_status: content_proof is appended after content_requested_at');
select is((select pg_catalog.format_type(a.atttypid, a.atttypmod) from pg_catalog.pg_attribute a
           where a.attrelid = to_regclass('api.publication_status') and a.attname = 'content_proof'),
  'text', 'content_proof is text');
select set_eq($$ select case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end, a.privilege_type
     from pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) a
     where c.oid = to_regclass('api.publication_status') and a.grantee <> c.relowner $$,
  $$ values ('authenticated', 'SELECT') $$,
  'publication_status: still SELECT for authenticated only');

-- ---------------------------------------------------------------------------
-- 2. Dark.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.proofs(),
  'c201=- c202=- c203=- c204=- c205=- c206=- c207=- c208=- c209=- c20a=- c20b=- c20c=- c20d=- c20e=- c20f=- c210=-',
  'no switch row: content_proof is null for every entry');
select is(tests.left_out(), 'c211=true/- c212=true/- c213=false/-', 'left out: omitted as before, and no content_proof, with the switch off');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('status_by_content', tests.tenant('demo'));
-- Another switch on for the tenant turns nothing of this on.
insert into cms.feature_switches (feature, tenant_id) values ('send_again', tests.tenant('labak'));
select tests.act_as(tests.persona('editor_labak'));
select is(tests.proofs(),
  'c201=- c202=- c203=- c204=- c205=- c206=- c207=- c208=- c209=- c20a=- c20b=- c20c=- c20d=- c20e=- c20f=- c210=-',
  'another tenant''s row, and another feature''s: still null for every entry');

-- ---------------------------------------------------------------------------
-- 3. On for the tenant.
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('status_by_content', tests.tenant('labak'));
select tests.act_as(tests.persona('editor_labak'));
select is(tests.proofs(),
  'c201=- c202=pending c203=pending c204=pending c205=unconfirmed c206=- c207=- c208=- c209=- c20a=- c20b=pending c20c=- c20d=- c20e=- c20f=- c210=pending',
  'on for the tenant: pending without a row, with an older one or a pending one; unconfirmed when a site''s ran out; '
  'null when proven or nothing checked, with no later change, for a withdrawal, an undecided request, a failed release, '
  'an absent expectation, and on a site never delivered to, connected later or not active');
select is((select s.content_proof from api.publication_status s where s.entry_id = tests.k('c20b')), 'pending',
  'a send again reads a later change as a publish does');
select is((select s.content_proof from api.publication_status s where s.entry_id = tests.k('c20c')), null,
  'a proof from before a send again''s own release is not read: the send again''s delivery decides');
select is(tests.left_out(), 'c211=true/- c212=true/pending c213=false/pending',
  'left out of its own release or served from its previous projection by the latest: omitted, which the editor reads first; '
  'left out and back in a later release: pending on that release''s proof');

-- ---------------------------------------------------------------------------
-- 4. Which sites, and the opening.
-- #2's delivery to 5b02 not recorded yet (its notification still under way): 5b02 was delivered #1, so
-- it counts, and c210, which has no row there, stays pending; c201, confirmed there, stays proven.
select tests.act_as_owner();
delete from cms.site_deliveries where release_id = tests.k('a102') and site_id = tests.k('5b02');
select tests.act_as(tests.persona('editor_labak'));
select is((select pg_catalog.string_agg(pg_catalog.right(s.entry_id::text, 4) || '=' || coalesce(s.content_proof, '-'), ' ' order by s.entry_id)
           from api.publication_status s where s.entry_id in (tests.k('c201'), tests.k('c210'))),
  'c201=- c210=pending', 'a site delivered to before the change counts before its delivery of it is recorded');
-- #2's proofs not opened yet, nor those of #4, the latest: c201's rows still name #1. The mark itself is
-- not read, so an entry neither release changed (c207) is not held up.
select tests.act_as_owner();
insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at)
values (tests.k('a102'), tests.k('5b02'), tests.tenant('labak'), 'ok', 1, now() - interval '1 hour', 'ok', now() - interval '1 hour');
update cms.releases set proofs_opened_at = null where id in (tests.k('a102'), tests.k('a104'));
update cms.site_entry_proofs set release_id = tests.k('a101'), release_number = 1, content_hash = 'h-c201-a101'
where entry_id = tests.k('c201') and site_id in (tests.k('5b01'), tests.k('5b02'));
select tests.act_as(tests.persona('editor_labak'));
select is(tests.proofs(),
  'c201=pending c202=pending c203=pending c204=pending c205=unconfirmed c206=- c207=- c208=- c209=- c20a=- c20b=pending c20c=- c20d=- c20e=- c20f=- c210=pending',
  'a release whose proofs are not opened: an entry it changed is pending (its rows name an earlier release), one it did not change is not');
select tests.act_as_owner();
update cms.site_entry_proofs set release_id = tests.k('a102'), release_number = 2, content_hash = 'h-c201-a102'
where entry_id = tests.k('c201') and site_id in (tests.k('5b01'), tests.k('5b02'));
update cms.releases set proofs_opened_at = now() where id in (tests.k('a102'), tests.k('a104'));

-- ---------------------------------------------------------------------------
-- 3, again: on for all.
delete from cms.feature_switches where feature = 'status_by_content';
insert into cms.feature_switches (feature, tenant_id) values ('status_by_content', null);
select tests.act_as(tests.persona('editor_labak'));
select is(tests.proofs(),
  'c201=- c202=pending c203=pending c204=pending c205=unconfirmed c206=- c207=- c208=- c209=- c20a=- c20b=pending c20c=- c20d=- c20e=- c20f=- c210=pending',
  'on for all: the same');

-- ---------------------------------------------------------------------------
-- 5. RLS.
select tests.act_as(tests.persona('editor_demo'));
select is((select count(*)::int from api.publication_status where tenant_id = tests.tenant('labak')), 0,
  'a member of another tenant reads none of these rows');
select tests.act_as(tests.persona('outsider'));
select is((select count(*)::int from api.publication_status), 0, 'a user with no membership reads none');

-- Taken back: one delete, and every row reads as before.
select tests.act_as_owner();
delete from cms.feature_switches where feature = 'status_by_content';
select tests.act_as(tests.persona('editor_labak'));
select is(tests.proofs(),
  'c201=- c202=- c203=- c204=- c205=- c206=- c207=- c208=- c209=- c20a=- c20b=- c20c=- c20d=- c20e=- c20f=- c210=-',
  'taken back: null for every entry again');

select * from finish();
rollback;
