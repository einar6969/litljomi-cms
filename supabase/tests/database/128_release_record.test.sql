-- supabase/tests/database/128_release_record.test.sql
-- What a release read and what it changed (20261220101000_release_record.sql; decision 107;
-- docs/plans/publishing-architecture.md, sections 3.2, 3.3 and 3.9, stage 1; spec §4.3, §4.5, §7.1):
--   1. cms.assets' details version: each of the five fields raises it by one, nothing else does, no
--      caller can set any of the three columns, and the worker can clear the pending mark only.
--   2. cms.type_orders: a move of a published entry raises its type's version; a move of an
--      unpublished or trashed one does not; tenant isolation; what each role may write.
--   3. api.worker_release_snapshot_v2: everything api.worker_release_snapshot returns, plus the
--      versions; inputs stored only while the release is building.
--   4. api.worker_record_release_changes: building only, the tenant from the release, malformed
--      input refused, idempotent, the cascades.
--   5. api.worker_settle_release_inputs: delivered only; clears at or below the recorded version,
--      never above, never another tenant's.
-- The grants and policies are pinned exactly in 010_catalog.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx):
--   labak  c801, c802 news, published (d801 refers to a801, d802 to a802); c803 news, never
--          published; c804 news, published (d804) and in the trash; c805, c806 cards, published
--          files a801, a802 (referenced), a803 (referenced by nothing)
--          releases a8f0 #8000 delivered, a8f1 #8001 building
--   demo   c850, c851 news, published (d850 refers to a850); file a850; release a8f5 #8500 building
begin;
\ir _helpers.sql
select plan(144);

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
create function tests.ref(p_key text, p_kind text) returns jsonb
language sql
set search_path = ''
as $$ select pg_catalog.jsonb_build_object('_ref', tests.k(p_key), '_kind', p_kind) $$;
-- A statement's SQLSTATE and message, or 'ok'.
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
-- A file's three version columns as text: version, whether the change is timed, whether it is pending.
create function tests.details(p_key text) returns text
language sql
set search_path = ''
as $$
  select a.details_version || ' ' || (a.details_changed_at is not null) || ' ' || (a.details_pending_since is not null)
  from cms.assets a where a.id = tests.k(p_key)
$$;
-- One change element, as api.worker_record_release_changes takes it.
create function tests.change(p_entry text, p_change text, p_hash text) returns jsonb
language sql
set search_path = ''
as $$ select pg_catalog.jsonb_build_object('entry_id', tests.k(p_entry), 'change', p_change, 'content_hash', p_hash) $$;
grant execute on function tests.k(text), tests.ref(text, text), tests.outcome(text), tests.details(text),
  tests.change(text, text, text) to anon, authenticated, service_role;

select tests.seed();

insert into cms.entries (id, tenant_id, type, created_by)
select tests.k(k), tests.tenant(t), ty, tests.persona(case when t = 'labak' then 'editor_labak' else 'editor_demo' end)
from (values ('c801', 'labak', 'news'), ('c802', 'labak', 'news'), ('c803', 'labak', 'news'), ('c804', 'labak', 'news'),
             ('c805', 'labak', 'cards'), ('c806', 'labak', 'cards'),
             ('c850', 'demo', 'news'), ('c851', 'demo', 'news')) as v (k, t, ty);
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
select e.id, e.tenant_id, 1, '{}', 'Færsla ' || right(e.id::text, 4),
       tests.persona(case when e.tenant_id = tests.tenant('labak') then 'editor_labak' else 'editor_demo' end)
from cms.entries e;
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by)
select tests.k(k), tests.tenant(t), tests.tenant(t)::text || '/' || tests.k(k)::text || '/' || f, f, 'image/jpeg', 1000, 10, 10,
       repeat('a', 64), tests.persona(case when t = 'labak' then 'editor_labak' else 'editor_demo' end)
from (values ('a801', 'labak', 'eitt.jpg'), ('a802', 'labak', 'tvo.jpg'), ('a803', 'labak', 'stakt.jpg'),
             ('a850', 'demo', 'demo.jpg')) as v (k, t, f);
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by, committed_at)
select tests.k(r), e.tenant_id, e.id, 1, 1, d, 'Útgáfa ' || r, e.created_by, now() - interval '1 day'
from (values ('d801', 'c801', jsonb_build_object('img', tests.ref('a801', 'asset'))),
             ('d802', 'c802', jsonb_build_object('img', tests.ref('a802', 'asset'))),
             ('d804', 'c804', '{}'::jsonb), ('d805', 'c805', '{}'), ('d806', 'c806', '{}'),
             ('d850', 'c850', jsonb_build_object('img', tests.ref('a850', 'asset'))),
             ('d851', 'c851', '{}')) as v (r, e, d)
join cms.entries e on e.id = tests.k(v.e);
update cms.entries e set published_rev_id = v.id, published_draft_version = 1,
  first_published_at = now() - interval '1 day', last_published_at = now() - interval '1 day'
from cms.revisions v where v.entry_id = e.id;
update cms.entries set archived_at = now() where id = tests.k('c804');
insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at) values
  (tests.k('a8f0'), tests.tenant('labak'), 8000, 'delivered', 'labak/releases/8000.json', now() - interval '2 hours', now() - interval '2 hours'),
  (tests.k('a8f1'), tests.tenant('labak'), 8001, 'building', null, now(), null),
  (tests.k('a8f5'), tests.tenant('demo'), 8500, 'building', null, now(), null);

-- ---------------------------------------------------------------------------
-- 1. A file's details version.
select col_type_is('cms', 'assets', 'details_version', 'integer', 'details_version is an integer');
select col_default_is('cms', 'assets', 'details_version', '1', 'a file starts at version 1');
select is(tests.details('a801'), '1 false false', 'a registered file: version 1, never changed, nothing pending');
select is_empty($$ select 1 from cms.type_orders $$, 'the fixtures moved nothing: no order version yet');
select is_empty($$ select 1 from cms.releases where inputs is not null $$, 'no release has inputs before a snapshot records them');
-- Its trigger is the last BEFORE UPDATE row trigger on the table, by name: it sees the five fields
-- as every other trigger left them.
select is((select t.tgname::text from pg_catalog.pg_trigger t
           where t.tgrelid = 'cms.assets'::regclass and not t.tgisinternal
             and (t.tgtype & 2) <> 0 and (t.tgtype & 16) <> 0 and (t.tgtype & 1) <> 0
           order by t.tgname desc limit 1),
  'assets_zz_details_version', 'the version trigger fires after every other BEFORE UPDATE row trigger on assets');

-- Each of the five fields, one at a time, through the editor's own functions and grants.
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.update_asset(tests.k('a801'), 0.25::real, null, null) $$, 'an editor sets focal_x');
select is(tests.details('a801'), '2 true true', 'focal_x raises the version, times the change and marks it pending');
select lives_ok($$ select api.update_asset(tests.k('a801'), 0.25::real, 0.75::real, null) $$, 'an editor sets focal_y');
select is(tests.details('a801'), '3 true true', 'focal_y raises the version');
select lives_ok($$ select api.update_asset_text(tests.k('a801'), 'Lýsing', null, null) $$, 'an editor sets the alt text');
select is(tests.details('a801'), '4 true true', 'default_alt raises the version');
select lives_ok($$ select api.update_asset_text(tests.k('a801'), 'Lýsing', 'Myndatexti', null) $$, 'an editor sets the caption');
select is(tests.details('a801'), '5 true true', 'caption raises the version');
select lives_ok($$ select api.update_asset_text(tests.k('a801'), 'Lýsing', 'Myndatexti', 'Ljósmyndari') $$, 'an editor sets the credit');
select is(tests.details('a801'), '6 true true', 'credit raises the version');
select lives_ok($$ select api.update_asset_text(tests.k('a801'), null, 'Annar texti', 'Ljósmyndari') $$, 'an editor changes two texts at once');
select is(tests.details('a801'), '7 true true', 'one save of several fields raises the version by one');

-- Nothing else raises it.
select lives_ok($$ select api.update_asset_text(tests.k('a801'), null, 'Annar texti', 'Ljósmyndari') $$, 'the same texts saved again');
select lives_ok($$ select api.update_asset(tests.k('a801'), 0.25::real, 0.75::real, null) $$, 'the same focal point saved again');
select is(tests.details('a801'), '7 true true', 'a save that changes none of the five fields raises nothing');
select tests.act_as_owner();
create temp table mark on commit drop as
  select details_changed_at, details_pending_since from cms.assets where id = tests.k('a801');
grant select on mark to authenticated, service_role;
select tests.act_as(tests.persona('editor_labak'));
select is((select result from api.trash_assets(array[tests.k('a803')])), 'trashed', 'an editor trashes an unused file');
select is((select result from api.restore_assets(array[tests.k('a803')])), 'restored', 'and restores it');
select lives_ok($$ update cms.assets set thumb_path = tenant_id::text || '/' || id::text || '/thumb/320.webp' where id = tests.k('a803') $$,
  'an editor''s thumbnail write');
select is(tests.details('a803'), '1 false false', 'trash, restore and a thumbnail raise nothing');
select tests.act_as_service();
select lives_ok($$ update cms.assets set public_path = 'labak/' || id::text || '/eitt.jpg' where id = tests.k('a801') $$,
  'the worker records a public copy');
select is(tests.details('a801'), '7 true true', 'the worker''s public_path raises nothing');
select ok((select a.details_changed_at = m.details_changed_at and a.details_pending_since = m.details_pending_since
           from cms.assets a, mark m where a.id = tests.k('a801')),
  'and neither time moved');

-- No caller sets any of the three columns.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ update cms.assets set details_version = 99 where id = tests.k('a801') $$),
  '42501 permission denied for table assets', 'an editor cannot set details_version');
select is(tests.outcome($$ update cms.assets set details_changed_at = now() where id = tests.k('a801') $$),
  '42501 permission denied for table assets', 'an editor cannot set details_changed_at');
select is(tests.outcome($$ update cms.assets set details_pending_since = null where id = tests.k('a801') $$),
  '42501 permission denied for table assets', 'an editor cannot clear or set details_pending_since');
select tests.act_as_service();
select is(tests.outcome($$ update cms.assets set details_version = 99 where id = tests.k('a801') $$),
  '42501 permission denied for table assets', 'the worker cannot set details_version');
select is(tests.outcome($$ update cms.assets set details_changed_at = now() where id = tests.k('a801') $$),
  '42501 permission denied for table assets', 'the worker cannot set details_changed_at');
select is(tests.outcome($$ update cms.assets set caption = 'x' where id = tests.k('a801') $$),
  '42501 permission denied for table assets', 'the worker cannot change a detail');
select lives_ok($$ update cms.assets set details_pending_since = now() + interval '1 day' where id = tests.k('a801') $$,
  'the worker''s write of another pending time is accepted');
select ok((select a.details_pending_since = m.details_pending_since from cms.assets a, mark m where a.id = tests.k('a801')),
  'and changes nothing: the mark keeps its time');
select lives_ok($$ update cms.assets set details_pending_since = now() where id = tests.k('a803') $$,
  'the worker''s write of a pending time where none is set is accepted');
select is(tests.details('a803'), '1 false false', 'and sets nothing: a mark is only ever set with a version');
select lives_ok($$ update cms.assets set details_pending_since = null where id = tests.k('a801') $$,
  'the worker clears the pending mark');
select is(tests.details('a801'), '7 true false', 'cleared: the version and its time stay');
-- The owner is held to the same rule, whatever the statement names.
select tests.act_as_owner();
update cms.assets set details_version = 50, details_changed_at = '2000-01-01', details_pending_since = '2000-01-01'
  where id = tests.k('a803');
select is(tests.details('a803'), '1 false false', 'the owner''s own values for the three columns are discarded');
update cms.assets set caption = 'Eigandi', details_version = 50, details_pending_since = null where id = tests.k('a803');
select is(tests.details('a803'), '2 true true', 'with a detail changed in the same statement: the next version, pending, whatever was named');
-- A BEFORE trigger that sorts before it and changes a detail is seen.
create trigger assets_a_probe before update on cms.assets
  for each row when (new.thumb_path is distinct from old.thumb_path)
  execute function tests.probe_set_column('credit', 'Sett af kveikju');
update cms.assets set thumb_path = tenant_id::text || '/' || id::text || '/thumb/640.webp' where id = tests.k('a803');
select is(tests.details('a803'), '3 true true', 'a detail changed by an earlier BEFORE trigger raises the version');
drop trigger assets_a_probe on cms.assets;
-- A second change while one is pending keeps the first change's time.
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.update_asset_text(tests.k('a802'), null, 'A', null) $$, 'a first change to a802');
select tests.act_as_owner();
create temp table first_change on commit drop as
  select details_changed_at, details_pending_since from cms.assets where id = tests.k('a802');
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.update_asset_text(tests.k('a802'), null, 'B', null) $$, 'a second change to a802');
select tests.act_as_owner();
select ok((select a.details_version = 3 and a.details_pending_since = f.details_pending_since
                  and a.details_changed_at > f.details_changed_at
           from cms.assets a, first_change f where a.id = tests.k('a802')),
  'the pending mark is the first unsettled change''s time; the change time is the last one''s');

-- ---------------------------------------------------------------------------
-- 2. A type's order version.
select col_is_pk('cms', 'type_orders', array['tenant_id', 'type'], 'type_orders key is (tenant_id, type)');
select fk_ok('cms', 'type_orders', array['tenant_id'], 'cms', 'tenants', array['id'], 'type_orders.tenant_id references tenants');
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.move_entry(tests.k('c801'), tests.k('c802'), 'after') $$, 'an editor moves a published entry');
select is((select row(version, changed_at is not null, pending_since is not null)::text
           from cms.type_orders where tenant_id = tests.tenant('labak') and type = 'news'),
  '(1,t,t)', 'the type''s first move: version 1, timed and pending');
select tests.act_as_owner();
create temp table first_move on commit drop as
  select changed_at, pending_since from cms.type_orders where tenant_id = tests.tenant('labak') and type = 'news';
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.move_entry(tests.k('c801'), tests.k('c802'), 'before') $$, 'and moves it back');
select tests.act_as_owner();
select ok((select o.version = 2 and o.pending_since = f.pending_since and o.changed_at > f.changed_at
           from cms.type_orders o, first_move f where o.tenant_id = tests.tenant('labak') and o.type = 'news'),
  'the second move: version 2, the first move''s pending time, a later change time');
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.move_entry(tests.k('c801'), tests.k('c802'), 'before') $$, 'a move to where the entry already is');
select lives_ok($$ select api.move_entry(tests.k('c803'), tests.k('c802'), 'after') $$, 'a move of an entry that is not published');
select lives_ok($$ select api.move_entry(tests.k('c803'), tests.k('c801'), 'before') $$, 'and another');
select is((select version from cms.type_orders where tenant_id = tests.tenant('labak') and type = 'news'), 2,
  'neither a move that changes nothing nor a move of an unpublished entry raises the version');
select is((select count(*)::int from cms.entries where id = tests.k('c803') and order_key is not null), 1,
  '(the unpublished entry did move)');
select lives_ok($$ select api.move_entry(tests.k('c805'), tests.k('c806'), 'after') $$, 'a move in another type');
select results_eq($$ select type, version from cms.type_orders order by type $$,
  $$ values ('cards', 1), ('news', 2) $$, 'each type has its own version');
-- An entry in the trash is never moved by an editor (api.move_entry refuses it); the trigger
-- itself leaves it out too.
select is(tests.outcome($$ select api.move_entry(tests.k('c804'), tests.k('c802'), 'after') $$), 'P0001 forbidden',
  'an editor cannot move an entry in the trash');
select tests.act_as_owner();
update cms.entries set order_key = 12345 where id = tests.k('c804');
select is((select version from cms.type_orders where tenant_id = tests.tenant('labak') and type = 'news'), 2,
  'a published entry in the trash, moved by the owner, raises nothing');
-- Publishing or withdrawing moves nothing.
update cms.entries set published_rev_id = null, published_draft_version = null where id = tests.k('c806');
update cms.entries set published_rev_id = tests.k('d806'), published_draft_version = 1 where id = tests.k('c806');
select is((select version from cms.type_orders where tenant_id = tests.tenant('labak') and type = 'cards'), 1,
  'the worker''s publication pointer raises nothing');

-- Tenant isolation, and what each role may write.
select tests.act_as(tests.persona('editor_demo'));
select is_empty($$ select 1 from cms.type_orders $$, 'an editor of another tenant sees no order version');
select is(tests.outcome($$ insert into cms.type_orders (tenant_id, type, version) values (tests.tenant('labak'), 'forged', 9) $$),
  '42501 new row violates row-level security policy for table "type_orders"', 'and cannot insert one for it');
select lives_ok($$ update cms.type_orders set version = 99 $$, 'their update of every row they can see');
select lives_ok($$ select api.move_entry(tests.k('c850'), tests.k('c851'), 'after') $$, 'their own move');
select results_eq($$ select tenant_id, type, version from cms.type_orders $$,
  $$ values (tests.tenant('demo'), 'news', 1) $$, 'they see their own tenant''s version only');
select tests.act_as_owner();
select results_eq($$ select type, version from cms.type_orders where tenant_id = tests.tenant('labak') order by type $$,
  $$ values ('cards', 1), ('news', 2) $$, 'labak''s versions are untouched by demo''s editor');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ update cms.type_orders set tenant_id = tests.tenant('demo') $$),
  '42501 permission denied for table type_orders', 'an editor cannot move a version to another tenant');
select is(tests.outcome($$ delete from cms.type_orders $$),
  '42501 permission denied for table type_orders', 'an editor cannot delete a version');
select tests.act_as(tests.persona('outsider'));
select is_empty($$ select 1 from cms.type_orders $$, 'a signed-in user with no tenant sees none');
select tests.act_as_anon();
select is(tests.outcome($$ select 1 from cms.type_orders $$),
  '42501 permission denied for schema cms', 'anon reads none');
select tests.act_as_service();
select is(tests.outcome($$ insert into cms.type_orders (tenant_id, type, version) values (tests.tenant('labak'), 'forged', 9) $$),
  '42501 permission denied for table type_orders', 'the worker cannot insert a version');
select is(tests.outcome($$ update cms.type_orders set version = 99 $$),
  '42501 permission denied for table type_orders', 'the worker cannot set a version');
select is(tests.outcome($$ delete from cms.type_orders $$),
  '42501 permission denied for table type_orders', 'the worker cannot delete a version');

-- ---------------------------------------------------------------------------
-- 3. The snapshot with versions. labak now: a801 at 7, a802 at 3; news at 2, cards at 1.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.worker_release_snapshot_v2(tests.k('a8f1')) $$),
  '42501 permission denied for function worker_release_snapshot_v2', 'an editor cannot take a snapshot');
select tests.act_as_service();
select is(tests.outcome($$ select api.worker_release_snapshot_v2(gen_random_uuid()) $$), 'P0001 not_found',
  'an unknown release: not_found');
create temp table snap on commit drop as select api.worker_release_snapshot_v2(tests.k('a8f1')) as v;
select is(
  (select pg_catalog.jsonb_set(s.v - 'order_versions', '{assets}',
            (select pg_catalog.jsonb_agg(a.e - array['details_version', 'bytes', 'pages'] order by a.ord)
             from pg_catalog.jsonb_array_elements(s.v -> 'assets') with ordinality as a (e, ord)))
   from snap s),
  api.worker_release_snapshot(tests.k('a8f1')),
  'without the two additions, and the document facts of 20270102110000, it is exactly what api.worker_release_snapshot returns for the release');
select is((select pg_catalog.jsonb_object_agg(a ->> 'id', a -> 'details_version')
           from snap s, pg_catalog.jsonb_array_elements(s.v -> 'assets') a),
  jsonb_build_object(tests.k('a801')::text, 7, tests.k('a802')::text, 3),
  'each referenced file carries its details version (the unreferenced a803 is not in the snapshot)');
select is((select s.v -> 'order_versions' from snap s), '{"news": 2, "cards": 1}'::jsonb,
  'order_versions holds the tenant''s types that have a version, and no other tenant''s');
select is((select inputs from cms.releases where id = tests.k('a8f1')),
  jsonb_build_object('assets', jsonb_build_object(tests.k('a801')::text, 7, tests.k('a802')::text, 3),
                     'order', '{"news": 2, "cards": 1}'::jsonb),
  'the building release records exactly the versions the snapshot returned');
select is((select api.worker_release_snapshot_v2(tests.k('a8f0')) -> 'release' ->> 'status'), 'delivered',
  'a release that is not building is still returned');
select is((select inputs from cms.releases where id = tests.k('a8f0')), null,
  'and records nothing: inputs are stored only while building');
select is((select api.worker_release_snapshot_v2(tests.k('a8f5')) -> 'order_versions'), '{"news": 1}'::jsonb,
  'demo''s snapshot holds demo''s version only');
select is((select inputs from cms.releases where id = tests.k('a8f5')),
  jsonb_build_object('assets', jsonb_build_object(tests.k('a850')::text, 1), 'order', '{"news": 1}'::jsonb),
  'and demo''s release records demo''s inputs');
select is((select count(*)::int from cms.releases where inputs is not null), 2, 'no other release was written');
-- A change after the snapshot is above what the release recorded.
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.update_asset_text(tests.k('a802'), 'C', null, null) $$, 'a file is changed after the snapshot');
select lives_ok($$ select api.move_entry(tests.k('c805'), tests.k('c806'), 'before') $$, 'and an entry is moved after it');
select tests.act_as_owner();
select ok((select a.details_version > (r.inputs -> 'assets' ->> a.id::text)::int
           from cms.assets a, cms.releases r where a.id = tests.k('a802') and r.id = tests.k('a8f1'))
          and (select o.version > (r.inputs -> 'order' ->> o.type)::int
               from cms.type_orders o, cms.releases r
               where o.tenant_id = tests.tenant('labak') and o.type = 'cards' and r.id = tests.k('a8f1')),
  'both versions are now above the recorded ones; the record did not move');

-- ---------------------------------------------------------------------------
-- 4. What a release changed.
select col_is_pk('cms', 'release_changes', array['release_id', 'entry_id'], 'release_changes key is (release_id, entry_id)');
select fk_ok('cms', 'release_changes', array['tenant_id', 'release_id'], 'cms', 'releases', array['tenant_id', 'id'],
  'release_changes references its release with the tenant');
select fk_ok('cms', 'release_changes', array['tenant_id', 'entry_id'], 'cms', 'entries', array['tenant_id', 'id'],
  'release_changes references its entry with the tenant');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.worker_record_release_changes(tests.k('a8f1'), '[]') $$),
  '42501 permission denied for function worker_record_release_changes', 'an editor cannot record changes');
select is(tests.outcome($$ insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash)
                           values (tests.tenant('labak'), tests.k('a8f1'), tests.k('c801'), 'added', 'h') $$),
  '42501 permission denied for table release_changes', 'nor write the table');
select tests.act_as_service();
select is(tests.outcome($$ select api.worker_record_release_changes(null, '[]') $$),
  '22023 p_release_id, p_changes (an array) and p_left_out are required', 'a null release: 22023');
select is(tests.outcome($$ select api.worker_record_release_changes(tests.k('a8f1'), null) $$),
  '22023 p_release_id, p_changes (an array) and p_left_out are required', 'null changes: 22023');
select is(tests.outcome($$ select api.worker_record_release_changes(tests.k('a8f1'), '{"entry_id": "x"}') $$),
  '22023 p_release_id, p_changes (an array) and p_left_out are required', 'changes that are not an array: 22023');
select is_empty($$
  select bad from (values
    ('["c801"]'::jsonb),
    (jsonb_build_array(jsonb_build_object('change', 'added', 'content_hash', 'h'))),
    (jsonb_build_array(jsonb_build_object('entry_id', 'not-a-uuid', 'change', 'added', 'content_hash', 'h'))),
    (jsonb_build_array(jsonb_build_object('entry_id', upper(tests.k('c801')::text), 'change', 'added', 'content_hash', 'h'))),
    (jsonb_build_array(jsonb_build_object('entry_id', 7, 'change', 'added', 'content_hash', 'h'))),
    (jsonb_build_array(jsonb_build_object('entry_id', tests.k('c801'), 'content_hash', 'h'))),
    (jsonb_build_array(tests.change('c801', 'published', 'h'))),
    (jsonb_build_array(jsonb_build_object('entry_id', tests.k('c801'), 'change', 1, 'content_hash', 'h'))),
    (jsonb_build_array(tests.change('c801', 'added', null))),
    (jsonb_build_array(jsonb_build_object('entry_id', tests.k('c801'), 'change', 'changed'))),
    (jsonb_build_array(tests.change('c801', 'changed', ''))),
    (jsonb_build_array(tests.change('c801', 'changed', repeat('h', 201)))),
    (jsonb_build_array(jsonb_build_object('entry_id', tests.k('c801'), 'change', 'added', 'content_hash', 5))),
    (jsonb_build_array(tests.change('c801', 'removed', 'h'))),
    (jsonb_build_array(tests.change('c802', 'added', 'h'), 'stray'))
  ) as v (bad)
  where tests.outcome(format('select api.worker_record_release_changes(%L, %L)', tests.k('a8f1'), bad))
        <> '22023 p_changes holds a malformed element' $$,
  'every malformed element is refused with 22023');
select is(tests.outcome(format('select api.worker_record_release_changes(%L, %L)', tests.k('a8f1'),
            jsonb_build_array(tests.change('c801', 'added', 'h'), tests.change('c801', 'changed', 'h2')))),
  '22023 p_changes names an entry twice', 'an entry named twice: 22023');
select is(tests.outcome($$ select api.worker_record_release_changes(gen_random_uuid(), '[]') $$), 'P0001 not_found',
  'an unknown release: not_found');
select is(tests.outcome(format('select api.worker_record_release_changes(%L, %L)', tests.k('a8f0'),
            jsonb_build_array(tests.change('c801', 'added', 'h')))),
  'P0001 forbidden', 'a release that is not building: forbidden');
select is(tests.outcome(format('select api.worker_record_release_changes(%L, %L)', tests.k('a8f1'),
            jsonb_build_array(tests.change('c801', 'added', 'h'), tests.change('c850', 'changed', 'h')))),
  'P0001 forbidden', 'a changed entry of another tenant: forbidden, and nothing is recorded');
select is(tests.outcome(format('select api.worker_record_release_changes(%L, %L)', tests.k('a8f1'),
            jsonb_build_array(tests.change('cfff', 'added', 'h')))),
  'ok', 'an added entry that no longer exists (deleted for good during the build) is skipped, not refused');
select is(tests.outcome($$ select api.worker_record_release_changes(tests.k('a8f1'), '[]', null) $$),
  '22023 p_release_id, p_changes (an array) and p_left_out are required', 'a null list of files left out: 22023');
select is_empty($$ select 1 from cms.release_changes $$, 'none of these calls recorded anything');

select is(api.worker_record_release_changes(tests.k('a8f1'), jsonb_build_array(
            tests.change('c801', 'added', 'hash-1'), tests.change('c802', 'changed', 'hash-2'),
            tests.change('c803', 'removed', null),
            jsonb_build_object('entry_id', tests.k('c805'), 'change', 'removed'))),
  4, 'four changes recorded (a removed entry with content_hash null, and one with none given)');
select results_eq($$ select tenant_id, entry_id, change, content_hash from cms.release_changes
                     where release_id = tests.k('a8f1') order by entry_id $$,
  $$ values (tests.tenant('labak'), tests.k('c801'), 'added', 'hash-1'), (tests.tenant('labak'), tests.k('c802'), 'changed', 'hash-2'),
            (tests.tenant('labak'), tests.k('c803'), 'removed', null), (tests.tenant('labak'), tests.k('c805'), 'removed', null) $$,
  'the rows carry the release''s tenant, the change and the hash');
select is(api.worker_record_release_changes(tests.k('a8f1'), jsonb_build_array(
            tests.change('c801', 'added', 'hash-1'), tests.change('c802', 'changed', 'hash-2'),
            tests.change('c803', 'removed', null), tests.change('c805', 'removed', null))),
  4, 'the same call again answers the same');
select is((select count(*)::int from cms.release_changes), 4, 'and records nothing twice');
select is(api.worker_record_release_changes(tests.k('a8f1'), jsonb_build_array(
            tests.change('c801', 'changed', 'other'), tests.change('c850', 'removed', null), tests.change('cfff', 'removed', null))),
  1, 'a removed entry of another tenant, and one that no longer exists, are skipped');
select results_eq($$ select change, content_hash from cms.release_changes
                     where release_id = tests.k('a8f1') and entry_id = tests.k('c801') $$,
  $$ values ('added', 'hash-1') $$, 'a recorded change is never rewritten by a later call');
select is((select count(*)::int from cms.release_changes), 4, 'and the skipped entries have no row');
select is(api.worker_record_release_changes(tests.k('a8f1'), '[]'), 0, 'an empty array records nothing');
-- Files whose details the release did not carry (a fallback or omitted entry's).
select is((select inputs from cms.releases where id = tests.k('a8f1')),
  jsonb_build_object('assets', jsonb_build_object(tests.k('a801')::text, 7, tests.k('a802')::text, 3),
                     'order', '{"news": 2, "cards": 1}'::jsonb),
  'with no file left out, what the snapshot recorded stands');
select is(api.worker_record_release_changes(tests.k('a8f1'), '[]', array[tests.k('a802'), tests.k('a803'), tests.k('a850')]), 0,
  'files left out are recorded with the changes; ones the snapshot did not record are ignored');
select is((select inputs from cms.releases where id = tests.k('a8f1')),
  jsonb_build_object('assets', jsonb_build_object(tests.k('a801')::text, 7),
                     'order', '{"news": 2, "cards": 1}'::jsonb,
                     'left_out', jsonb_build_object(tests.k('a802')::text, 3)),
  'the file left out no longer counts as delivered, and its version is kept apart');
select is(api.worker_record_release_changes(tests.k('a8f1'), '[]', array[tests.k('a802')]), 0, 'the same call again');
select is((select inputs -> 'left_out' from cms.releases where id = tests.k('a8f1')),
  jsonb_build_object(tests.k('a802')::text, 3), 'changes nothing');
select is(api.worker_record_release_changes(tests.k('a8f5'), jsonb_build_array(tests.change('c850', 'added', 'hash-d'))), 1,
  'demo''s release records demo''s entry');
select is(tests.outcome($$ update cms.release_changes set change = 'changed' $$),
  '42501 permission denied for table release_changes', 'the worker cannot rewrite a change');
select is(tests.outcome($$ delete from cms.release_changes $$),
  '42501 permission denied for table release_changes', 'nor delete one');
-- Who reads them.
select tests.act_as(tests.persona('editor_labak'));
select is((select count(*)::int from cms.release_changes), 4, 'an editor reads their own tenant''s changes');
select tests.act_as(tests.persona('editor_demo'));
select results_eq($$ select entry_id from cms.release_changes $$, $$ values (tests.k('c850')) $$,
  'an editor of another tenant reads only their own');
select tests.act_as(tests.persona('outsider'));
select is_empty($$ select 1 from cms.release_changes $$, 'a signed-in user with no tenant reads none');
-- The cascades: an entry's rows go with its permanent deletion, a release's with the release.
select tests.act_as_owner();
delete from cms.entries where id = tests.k('c803');
select is_empty($$ select 1 from cms.release_changes where entry_id = tests.k('c803') $$,
  'a deleted entry''s change rows go with it');
select is((select count(*)::int from cms.release_changes where release_id = tests.k('a8f1')), 3, 'and no other row does');

-- ---------------------------------------------------------------------------
-- 5. Settling. a8f1 recorded a801 at 7, a802 at 3, news at 2, cards at 1. Since then a802 went to 4
-- and cards to 2. a803 (version 3, pending) is in no release. a801's mark was cleared in part 1, so
-- it is changed once more, by the worker's own grant being unable to: the owner sets the mark back
-- through a detail change and the record is raised to match.
select tests.act_as_service();
select is(tests.outcome($$ select api.worker_settle_release_inputs(null) $$), '22023 p_release_id is required',
  'a null release: 22023');
select is(tests.outcome($$ select api.worker_settle_release_inputs(gen_random_uuid()) $$), 'P0001 not_found',
  'an unknown release: not_found');
select is(tests.outcome($$ select api.worker_settle_release_inputs(tests.k('a8f1')) $$), 'P0001 forbidden',
  'a release that is still building: forbidden');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.worker_settle_release_inputs(tests.k('a8f0')) $$),
  '42501 permission denied for function worker_settle_release_inputs', 'an editor cannot settle');
select lives_ok($$ select api.update_asset_text(tests.k('a801'), 'Aftur', 'Enn annar texti', 'Ljósmyndari') $$,
  'a801 is changed again (version 8, pending)');
select tests.act_as_owner();
-- The release as it would be had its snapshot read a801 at 8; and a forged entry for demo's file,
-- far above its version, which must clear nothing outside the release's tenant.
update cms.assets set caption = 'Demo' where id = tests.k('a850');
update cms.releases
  set inputs = jsonb_set(jsonb_set(inputs, array['assets', tests.k('a801')::text], '8'),
                         array['assets', tests.k('a850')::text], '99')
               || jsonb_build_object('left_out', jsonb_build_object(tests.k('a803')::text, 3)),
      status = 'delivered', bundle_path = 'labak/releases/8001.json', delivered_at = now()
  where id = tests.k('a8f1');
create temp table before_settle on commit drop as
  select id, details_version, details_changed_at from cms.assets;
select tests.act_as_service();
select lives_ok($$ select api.worker_settle_release_inputs(tests.k('a8f0')) $$,
  'a delivered release with no inputs settles');
select tests.act_as_owner();
select is((select count(*)::int from cms.assets where details_pending_since is not null), 4,
  'and clears nothing (a801, a802, a803 and demo''s a850 are pending)');
select tests.act_as_service();
select lives_ok($$ select api.worker_settle_release_inputs(tests.k('a8f1')) $$, 'the delivered release settles');
select tests.act_as_owner();
select is(tests.details('a801'), '8 true false', 'a file at the recorded version is no longer pending');
select is(tests.details('a802'), '4 true true', 'a file above the recorded version stays pending');
select is(tests.details('a803'), '3 true true', 'a file the release left out stays pending, though it recorded the version it tried');
select is(tests.details('a850'), '2 true true', 'another tenant''s file named in the inputs is not touched');
select is_empty($$ select 1 from cms.assets a join before_settle b on b.id = a.id
                   where a.details_version <> b.details_version or a.details_changed_at is distinct from b.details_changed_at $$,
  'settling changes no version and no change time');
select results_eq($$ select type, version, pending_since is not null from cms.type_orders
                     where tenant_id = tests.tenant('labak') order by type $$,
  $$ values ('cards', 2, true), ('news', 2, false) $$,
  'an order at the recorded version is no longer pending; one above it stays pending');
select is((select pending_since is not null from cms.type_orders where tenant_id = tests.tenant('demo')), true,
  'another tenant''s order is not touched');
-- The next move of a settled type starts a new pending time.
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.move_entry(tests.k('c801'), tests.k('c802'), 'after') $$, 'a move after settling');
select tests.act_as_service();
select lives_ok($$ select api.worker_settle_release_inputs(tests.k('a8f1')) $$, 'settling the same release again');
select tests.act_as_owner();
select results_eq($$ select version, pending_since is not null from cms.type_orders
                     where tenant_id = tests.tenant('labak') and type = 'news' $$,
  $$ values (3, true) $$, 'leaves the newer move pending');

select * from finish();
rollback;
