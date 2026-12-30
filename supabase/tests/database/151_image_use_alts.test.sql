-- supabase/tests/database/151_image_use_alts.test.sql
-- The alt text of each image use, the session's view of them, a file's own alt text filled where it has
-- none, and that alt text apart from what a site shows (20261231110000_image_use_alts.sql; decision 116;
-- spec §4.3, §4.5, §4.6, §7.1).
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx):
--   labak a001 to a003 pictures, a004 a PDF; demo b001 a picture
--   labak entries c181 (published with a001), c182 (a draft), c183 (in the trash); demo c189
begin;
\ir _helpers.sql
select plan(45);

create function tests.k(p_key text) returns uuid language sql set search_path = ''
as $$ select ('00000000-0000-4000-8000-00000000' || p_key)::uuid $$;
create function tests.img(p_key text, p_alt text, p_more jsonb default '{}') returns jsonb language sql set search_path = ''
as $$ select pg_catalog.jsonb_build_object('_ref', tests.k(p_key), '_kind', 'asset', 'alt', p_alt) || p_more $$;
create function tests.body(variadic p_blocks jsonb[]) returns jsonb language sql set search_path = ''
as $$ select pg_catalog.jsonb_build_object('type', 'doc', 'content', pg_catalog.to_jsonb(p_blocks)) $$;
create function tests.pic(p_key text, p_attrs jsonb) returns jsonb language sql set search_path = ''
as $$ select pg_catalog.jsonb_build_object('type', 'image', 'attrs',
        pg_catalog.jsonb_build_object('asset', pg_catalog.jsonb_build_object('_ref', tests.k(p_key), '_kind', 'asset')) || p_attrs) $$;
create function tests.filelink(p_key text) returns jsonb language sql set search_path = ''
as $$ select pg_catalog.jsonb_build_object('type', 'paragraph', 'content', pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'type', 'text', 'text', 'skjal', 'marks', pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('type', 'link', 'attrs',
          pg_catalog.jsonb_build_object('asset', pg_catalog.jsonb_build_object('_ref', tests.k(p_key), '_kind', 'asset'))))))) $$;
create function tests.fill(p_key text, p_alt text) returns text language plpgsql set search_path = '' as $$
begin
  return api.fill_asset_alt(tests.k(p_key), p_alt)::text;
exception when others then
  return case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
end; $$;
grant execute on function tests.k(text), tests.img(text, text, jsonb), tests.body(jsonb[]), tests.pic(text, jsonb), tests.filelink(text),
  tests.fill(text, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. The catalog.
select is_empty($$ select p.oid::regprocedure::text from pg_proc p
  where p.oid in ('private.image_alt_state(jsonb, text)'::regprocedure, 'api.fill_asset_alt(uuid, text)'::regprocedure,
                  'private.drafts_sync_refs()'::regprocedure, 'private.assets_details_version()'::regprocedure, 'api.asset_publication(uuid, uuid)'::regprocedure)
    and (p.prosecdef or not coalesce(p.proconfig @> array['search_path=""'], false)) $$, 'all five run as their caller, with an empty search_path');
select set_eq($$ select p.oid::regprocedure::text, a.grantee::regrole::text from pg_proc p, aclexplode(p.proacl) a
     where p.oid in ('private.image_alt_state(jsonb, text)'::regprocedure, 'api.fill_asset_alt(uuid, text)'::regprocedure,
                     'private.assets_details_version()'::regprocedure) and a.grantee <> p.proowner $$,
  $$ values ('private.image_alt_state(jsonb,text)', 'authenticated'), ('private.image_alt_state(jsonb,text)', 'service_role'),
            ('api.fill_asset_alt(uuid,text)', 'authenticated') $$, 'who may call them');
select ok((select c.reloptions @> array['security_invoker=true'] from pg_class c where c.oid = 'api.image_use_list'::regclass),
  'image_use_list is security_invoker');
select set_eq($$ select a.grantee::regrole::text, a.privilege_type from pg_class c, aclexplode(c.relacl) a
     where c.oid = 'api.image_use_list'::regclass and a.grantee <> c.relowner $$, $$ values ('authenticated', 'SELECT') $$,
  'image_use_list: SELECT for authenticated only');
select columns_are('api', 'image_use_list', array['tenant_id', 'entry_id', 'type', 'title', 'path', 'asset_id', 'alt_state', 'on_site', 'entry_updated_at'],
  'image_use_list columns: no document, no alt text');
select is_empty($$ select r, a.attname from (values ('authenticated'), ('service_role'), ('anon')) v (r), pg_attribute a
     where a.attrelid = 'cms.assets'::regclass and a.attname = 'details_shown_version' and has_column_privilege(v.r, a.attrelid, a.attnum, 'INSERT, UPDATE') $$,
  'details_shown_version is written by no API role');

-- ---------------------------------------------------------------------------
-- 2. The state of a use.
select is(private.image_alt_state(v.d, v.p), v.s, v.what)
from (values
  (jsonb_build_object('hero', tests.img('a001', 'Bolla')), '$."hero"', 'text', 'an image field with a text'),
  (jsonb_build_object('hero', tests.img('a001', '')), '$."hero"', 'none', 'an empty text is unanswered'),
  (jsonb_build_object('hero', tests.img('a001', E' \t\n')), '$."hero"', 'none', 'and so is one of spaces'),
  (jsonb_build_object('hero', tests.img('a001', '', '{"decorative": true}')), '$."hero"', 'decorative', 'unless it is marked decorative'),
  (jsonb_build_object('hero', tests.img('a001', '', '{"decorative": false}')), '$."hero"', 'none', 'and only true marks it'),
  (jsonb_build_object('hero', tests.img('a001', 'Bolla', '{"decorative": true}')), '$."hero"', 'text', 'a text is a text, whatever the mark'),
  (jsonb_build_object('film', jsonb_build_object('still', tests.img('a001', ''))), '$."film"."still"', 'none', 'an image inside a value'),
  (jsonb_build_object('l', jsonb_build_array(jsonb_build_object('value', tests.img('a001', 'x')), jsonb_build_object('value', tests.img('a001', '')))),
    '$."l"[1]."value"', 'none', 'the second of a list is the second'),
  (jsonb_build_object('body', tests.body(tests.pic('a001', '{"alt": "Ofn"}'))), '$."body"."content"[0]."attrs"."asset"', 'text', 'an image in rich text'),
  (jsonb_build_object('body', tests.body(tests.pic('a001', '{"alt": "", "caption": "Mynd"}'))), '$."body"."content"[0]."attrs"."asset"', 'none', 'its caption is no alt text'),
  (jsonb_build_object('body', tests.body(tests.pic('a001', '{}'))), '$."body"."content"[0]."attrs"."asset"', 'none', 'nor is a text that is missing'),
  (jsonb_build_object('body', tests.body(tests.pic('a001', '{"alt": "", "decorative": true}'))), '$."body"."content"[0]."attrs"."asset"', 'decorative', 'a decorative one'),
  (jsonb_build_object('body', tests.body(tests.filelink('a004'))), '$."body"."content"[0]."content"[0]."marks"[0]."attrs"."asset"', null, 'a link to a file is no image use')
) as v (d, p, s, what);

-- ---------------------------------------------------------------------------
-- Fixtures.
select tests.seed();
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by)
select tests.k(v.k), tests.tenant(v.t), tests.tenant(v.t)::text || '/' || tests.k(v.k)::text || '/' || v.f, v.f, v.m, 1000, v.w, v.w,
       repeat('a', 64), tests.persona('editor_' || v.t)
from (values ('a001', 'labak', 'bolla.jpg', 'image/jpeg', 80), ('a002', 'labak', 'ofn.jpg', 'image/jpeg', 80), ('a003', 'labak', 'deig.jpg', 'image/jpeg', 80),
             ('a004', 'labak', 'skjal.pdf', 'application/pdf', null), ('b001', 'demo', 'demo.png', 'image/png', 80)) as v (k, t, f, m, w);
create function tests.entry_with(p_key text, p_tenant text, p_title text, p_data jsonb) returns void language plpgsql set search_path = '' as $$
begin
  insert into cms.entries (id, tenant_id, type, slug, created_by)
  values (tests.k(p_key), tests.tenant(p_tenant), 'news', 's' || p_key, tests.persona('editor_' || p_tenant));
  insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
  values (tests.k(p_key), tests.tenant(p_tenant), 1, p_data, p_title, tests.persona('editor_' || p_tenant));
end; $$;
select tests.entry_with('c181', 'labak', 'Bollur', jsonb_build_object('hero', tests.img('a001', ''),
  'body', tests.body(tests.pic('a002', '{"alt": "Ofninn"}'), tests.filelink('a004'))));
select tests.entry_with('c182', 'labak', 'Deig', jsonb_build_object('hero', tests.img('a003', '')));
select tests.entry_with('c183', 'labak', 'Gamalt', jsonb_build_object('hero', tests.img('a003', '')));
select tests.entry_with('c189', 'demo', 'Sýning', jsonb_build_object('hero', tests.img('b001', '')));

-- ---------------------------------------------------------------------------
-- 3. The trigger, as the saving role.
select results_eq($$ select path, alt_state from cms.draft_refs where entry_id = tests.k('c181') order by path $$,
  $$ values ('$."body"."content"[0]."attrs"."asset"', 'text'), ('$."body"."content"[1]."content"[0]."marks"[0]."attrs"."asset"', null), ('$."hero"', 'none') $$,
  'a new draft records each use, and none for a link');
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, requested_by)
select tests.k('e181'), tests.tenant('labak'), tests.k('c181'), 1, 1, jsonb_build_object('hero', tests.img('a001', '')), tests.persona('editor_labak');
update cms.entries set published_rev_id = tests.k('e181'), published_draft_version = 1, first_published_at = now() where id = tests.k('c181');
update cms.entries set archived_at = now() where id = tests.k('c183');

select tests.act_as(tests.persona('editor_labak'));
select results_eq($$ select entry_id, title, path, alt_state, on_site from api.image_use_list where alt_state = 'none' order by on_site desc, entry_id $$,
  $$ values (tests.k('c181'), 'Bollur', '$."hero"', 'none', true), (tests.k('c182'), 'Deig', '$."hero"', 'none', false) $$,
  'an editor sees what waits, what is on the site apart, and nothing in the trash or of another tenant');
select is((select on_site from api.image_use_list where asset_id = tests.k('a002')), false, 'an image the published version does not show is not on the site');
select is(api.save_draft(tests.k('c181'), 1, jsonb_build_object('hero', tests.img('a001', 'Nýbökuð bolla'),
  'body', tests.body(tests.pic('a002', '{"alt": "", "decorative": true}'))), 1, 'Bollur', null), 2, 'the editor answers both');
select results_eq($$ select path, alt_state from api.image_use_list where entry_id = tests.k('c181') order by path $$,
  $$ values ('$."body"."content"[0]."attrs"."asset"', 'decorative'), ('$."hero"', 'text') $$, 'and the record follows, written as the editor');
select throws_ok($$ insert into cms.draft_refs (tenant_id, entry_id, path, target_entry_id, alt_state) values (tests.tenant('labak'), tests.k('c181'), '$."x"', tests.k('c182'), 'none') $$,
  '23514', null, 'an entry reference has no alt text to lack');
select throws_ok($$ insert into cms.draft_refs (tenant_id, entry_id, path, target_asset_id, alt_state) values (tests.tenant('labak'), tests.k('c181'), '$."x"', tests.k('a001'), 'Bolla') $$,
  '23514', null, 'and the record can hold no text');

-- Isolation.
select tests.act_as(tests.persona('editor_demo'));
select set_eq($$ select entry_id from api.image_use_list $$, array[tests.k('c189')], 'another tenant''s editor sees their own tenant''s only');
select tests.act_as(tests.persona('revoked'));
select is_empty($$ select 1 from api.image_use_list $$, 'a former editor sees nothing');
select is(tests.fill('a001', 'x'), 'not_found', 'and fills nothing');

-- ---------------------------------------------------------------------------
-- 4. A file's own alt text, where it has none.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.fill('a001', 'Nýbökuð bolla'), 'true', 'a file with none gets it');
select is(tests.fill('a001', 'Annað'), 'false', 'a file with one keeps it');
select is((select default_alt from api.asset_list where id = tests.k('a001')), 'Nýbökuð bolla', 'as it was');
select is(tests.fill('a004', 'Skjal'), 'false', 'a document has none');
select is(tests.fill('a002', '  '), 'invalid', 'spaces are no alt text');
select is(tests.fill('a002', repeat('x', 1001)), '23514', 'the length of a file''s alt text holds here too');
select is(tests.fill('b001', 'x'), 'not_found', 'another tenant''s file is not there');
select tests.act_as_owner();
update cms.assets set default_alt = E' \n' where id = tests.k('a003');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.fill('a003', 'Deig í skál'), 'true', 'spaces count as none');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.fill('a002', 'Ofn'), 'tenant_inactive', 'nothing is filled in a tenant that is not active');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('labak');

-- ---------------------------------------------------------------------------
-- 5. A file's own alt text asks for no release.
create function tests.details(p_key text) returns text language sql set search_path = '' as $$
  select a.details_version || ' ' || coalesce(a.details_shown_version::text, '-') || ' ' || (a.details_pending_since is not null)::text || ' ' || (a.details_changed_at is not null)::text
  from cms.assets a where a.id = tests.k(p_key) $$;
select is(tests.details('a002'), '1 - false false', 'a file as it was registered');
update cms.assets set default_alt = 'Ofn' where id = tests.k('a002');
select is(tests.details('a002'), '2 1 false false', 'its own alt text raises the version, for the undo, and nothing waits');
update cms.assets set default_alt = 'Ofninn' where id = tests.k('a002');
select is(tests.details('a002'), '3 1 false false', 'again');
update cms.assets set caption = 'Myndatexti' where id = tests.k('a002');
select is(tests.details('a002'), '4 - true true', 'a caption waits for a release, at its own version');
update cms.assets set default_alt = null where id = tests.k('a002');
select is(tests.details('a002'), '5 4 true true', 'and still does when the alt text changes after it');
update cms.assets set details_pending_since = null where id = tests.k('a002');
update cms.assets set default_alt = 'Ofn', credit = 'Anna' where id = tests.k('a002');
select is(tests.details('a002'), '6 - true true', 'both at once are a change a site shows');
update cms.assets set details_shown_version = 99, details_version = 99 where id = tests.k('a002');
select is(tests.details('a002'), '6 - true true', 'nobody sets the versions by hand');

select * from finish();
rollback;
