-- supabase/tests/database/129_activity.test.sql
-- The activity record (20261220102000_activity.sql; decision 107, point 7;
-- docs/plans/publishing-architecture.md, sections 2.4 point 8 and 3.8, stage 1; spec §4.3, §4.5,
-- §4.6, §4.7):
--   1. The table: its columns, kinds, keys and triggers. The grants and policies are pinned
--      exactly in 010_catalog.
--   2. Each kind is written once, by the right actor, in the operation's own transaction, through
--      the editor's own functions (as authenticated): the writes the deployed editor makes today
--      still succeed with the new triggers firing inside them.
--   3. The same as service_role: the purge, for an editor and for the sweep; the worker's own
--      updates write nothing and still succeed.
--   4. api.restore_draft: what it refuses, and that the save and its row happen together or not
--      at all.
--   5. Nobody updates, deletes or forges a row; the actor and the time are the database's.
--   6. Who reads it: members of the tenant only.
--   7. It holds no content value.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx):
--   labak  c701 news, live, published d701 (and an older revision d700); c702 news, live
--          c703 news, in the trash, never published (an editor deletes it for good)
--          c704 news, in the trash for 31 days, never published (the sweep deletes it)
--          files a701 (live), a702 (in the trash: an editor deletes it), a703 (in the trash for 31
--          days: the sweep deletes it)
--   demo   c750 news, live, published d750; file a750
-- Entries and files that the tests create through the api get their ids from the function or from
-- tests.k('a7f1') and tests.k('a7f2').
begin;
\ir _helpers.sql
select plan(113);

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
-- Whether a statement would be accepted; whatever it wrote is undone.
create function tests.accepted(p_sql text) returns boolean
language plpgsql
set search_path = ''
as $$
begin
  begin
    execute p_sql;
    raise exception 'undo' using errcode = 'TU000';
  exception when sqlstate 'TU000' then
    return true;
  end;
exception when others then
  return false;
end;
$$;
grant execute on function tests.k(text), tests.outcome(text) to anon, authenticated, service_role;

-- What the record holds beyond a mark: the rows written since the mark, oldest first, as text,
-- read by the owner (the tests act as other roles, which may not read it all).
create table tests.seen (id bigint);
insert into tests.seen values (0);
create function tests.new_rows() returns setof text
language plpgsql
set search_path = ''
as $$
declare
  v_mark bigint;
begin
  select s.id into v_mark from tests.seen s;
  return query
    select pg_catalog.concat_ws(' | ', a.kind, coalesce(a.actor_id::text, 'system'), coalesce(a.entry_id::text, '-'),
                                coalesce(a.asset_id::text, '-'), coalesce(a.entry_type, '-'), coalesce(a.ref::text, '-'))
    from cms.activity a where a.id > v_mark order by a.id;
  update tests.seen s set id = coalesce((select pg_catalog.max(a.id) from cms.activity a), s.id);
end;
$$;
-- One expected row, in the same form.
create function tests.row_of(p_kind text, p_actor text, p_entry uuid, p_asset uuid, p_type text, p_ref jsonb) returns text
language sql
set search_path = ''
as $$
  select pg_catalog.concat_ws(' | ', p_kind, case when p_actor is null then 'system' else tests.persona(p_actor)::text end,
                              coalesce(p_entry::text, '-'),
                              coalesce(p_asset::text, '-'), coalesce(p_type, '-'), coalesce(p_ref::text, '-'))
$$;

select tests.seed();

insert into cms.entries (id, tenant_id, type, created_by)
select tests.k(k), tests.tenant(t), 'news', tests.persona(case when t = 'labak' then 'editor_labak' else 'editor_demo' end)
from (values ('c701', 'labak'), ('c702', 'labak'), ('c703', 'labak'), ('c704', 'labak'), ('c750', 'demo')) as v (k, t);
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
select e.id, e.tenant_id, 1, '{}', 'Færsla ' || right(e.id::text, 4),
       tests.persona(case when e.tenant_id = tests.tenant('labak') then 'editor_labak' else 'editor_demo' end)
from cms.entries e;
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by)
select tests.k(k), tests.tenant(t), tests.tenant(t)::text || '/' || tests.k(k)::text || '/' || f, f, 'image/jpeg', 1000, 10, 10,
       repeat('a', 64), tests.persona(case when t = 'labak' then 'editor_labak' else 'editor_demo' end)
from (values ('a701', 'labak', 'eitt.jpg'), ('a702', 'labak', 'tvo.jpg'), ('a703', 'labak', 'thrju.jpg'),
             ('a750', 'demo', 'demo.jpg')) as v (k, t, f);
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by, committed_at)
select tests.k(r), e.tenant_id, e.id, 1, 1, d, 'Útgáfa ' || r, e.created_by, now() - interval '1 day'
from (values ('d700', 'c701', '{"title": "Eldri útgáfa"}'::jsonb), ('d701', 'c701', '{"title": "Birt"}'),
             ('d750', 'c750', '{"title": "Demo"}')) as v (r, e, d)
join cms.entries e on e.id = tests.k(v.e);
update cms.entries e set published_rev_id = tests.k(v.r), published_draft_version = 1,
  first_published_at = now() - interval '1 day', last_published_at = now() - interval '1 day'
from (values ('c701', 'd701'), ('c750', 'd750')) as v (e, r) where e.id = tests.k(v.e);
update cms.entries set archived_at = now() where id = tests.k('c703');
update cms.entries set archived_at = now() - interval '31 days' where id = tests.k('c704');
update cms.assets set archived_at = now() where id = tests.k('a702');
update cms.assets set archived_at = now() - interval '31 days' where id = tests.k('a703');

-- ---------------------------------------------------------------------------
-- 1. The table.
select columns_are('cms', 'activity', array['id', 'tenant_id', 'at', 'actor_id', 'kind', 'entry_id', 'asset_id', 'entry_type', 'ref'],
  'activity columns');
select col_is_pk('cms', 'activity', array['id'], 'activity key is id');
select fk_ok('cms', 'activity', array['tenant_id'], 'cms', 'tenants', array['id'], 'activity.tenant_id references tenants');
select fk_ok('cms', 'activity', array['tenant_id', 'entry_id'], 'cms', 'entries', array['tenant_id', 'id'],
  'activity references its entry with the tenant');
select fk_ok('cms', 'activity', array['tenant_id', 'asset_id'], 'cms', 'assets', array['tenant_id', 'id'],
  'activity references its file with the tenant');
select is((select pg_catalog.count(*)::int from pg_catalog.pg_constraint c
           where c.conrelid = 'cms.activity'::regclass and c.contype = 'f' and c.confdeltype = 'c'
             and c.confrelid in ('cms.entries'::regclass, 'cms.assets'::regclass)), 2,
  'an entry''s and a file''s rows cascade with its deletion');
select ok((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'cms.activity'::regclass), 'RLS enabled on activity');
select triggers_are('cms', 'activity', array['activity_force_actor'], 'activity triggers: the forced actor and time');
select triggers_are('cms', 'purged_items', array['purged_items_audit', 'purged_items_activity', 'purged_items_kept_entries'],
  'purged_items triggers: the audit event, the activity row, and what is kept of a deleted release (132)');
-- The eleven kinds of the plan's section 3.8, and no other.
select is_empty($$
  select k from unnest(array['entry.created', 'entry.moved', 'entry.trashed', 'entry.untrashed', 'entry.deleted',
                             'draft.restored', 'asset.uploaded', 'asset.details_changed', 'asset.trashed',
                             'asset.untrashed', 'asset.deleted', 'entry.published', 'asset.updated', '']) as k
  where tests.accepted(format(
           'insert into cms.activity (tenant_id, kind, entry_id, asset_id, entry_type) values (%L, %L, %s, %s, %s)',
           tests.tenant('labak'), k,
           case when k like 'asset.%' or k like '%.deleted' then 'null' else format('%L', tests.k('c701')) end,
           case when k like 'asset.%' and k <> 'asset.deleted' then format('%L', tests.k('a701')) else 'null' end,
           case when k like 'asset.%' then 'null' else '''news''' end))
        <> (k in ('entry.created', 'entry.moved', 'entry.trashed', 'entry.untrashed', 'entry.deleted', 'draft.restored',
                  'asset.uploaded', 'asset.details_changed', 'asset.trashed', 'asset.untrashed', 'asset.deleted')) $$,
  'exactly the eleven kinds are accepted');
-- The subject of each kind, and the bound on ref.
select is_empty($$
  select bad from (values
    ($q$ (tenant_id, kind, entry_id) values (tests.tenant('labak'), 'entry.moved', tests.k('c701')) $q$),
    ($q$ (tenant_id, kind, entry_type) values (tests.tenant('labak'), 'entry.moved', 'news') $q$),
    ($q$ (tenant_id, kind, entry_id, entry_type, asset_id) values (tests.tenant('labak'), 'entry.moved', tests.k('c701'), 'news', tests.k('a701')) $q$),
    ($q$ (tenant_id, kind, entry_id, entry_type) values (tests.tenant('labak'), 'entry.deleted', tests.k('c701'), 'news') $q$),
    ($q$ (tenant_id, kind) values (tests.tenant('labak'), 'entry.deleted') $q$),
    ($q$ (tenant_id, kind) values (tests.tenant('labak'), 'asset.trashed') $q$),
    ($q$ (tenant_id, kind, asset_id, entry_type) values (tests.tenant('labak'), 'asset.trashed', tests.k('a701'), 'news') $q$),
    ($q$ (tenant_id, kind, asset_id) values (tests.tenant('labak'), 'asset.deleted', tests.k('a701')) $q$),
    ($q$ (tenant_id, kind, asset_id, ref) values (tests.tenant('labak'), 'asset.trashed', tests.k('a701'), '[1]') $q$),
    ($q$ (tenant_id, kind, asset_id, ref) values (tests.tenant('labak'), 'asset.trashed', tests.k('a701'),
          jsonb_build_object('caption', repeat('x', 1000))) $q$),
    ($q$ (tenant_id, kind, entry_id, entry_type) values (tests.tenant('labak'), 'entry.moved', tests.k('c701'), repeat('t', 101)) $q$)
  ) as v (bad)
  where tests.outcome('insert into cms.activity ' || bad) not like '23514 %' $$,
  'a row without its kind''s subject, with another''s, or with a ref that is not a small object, is refused');
-- A cross-tenant subject is impossible (§4.1 rule 3).
select is(left(tests.outcome($$ insert into cms.activity (tenant_id, kind, entry_id, entry_type)
                               values (tests.tenant('labak'), 'entry.moved', tests.k('c750'), 'news') $$), 5), '23503',
  'a row cannot name another tenant''s entry');
select is(left(tests.outcome($$ insert into cms.activity (tenant_id, kind, asset_id)
                               values (tests.tenant('labak'), 'asset.trashed', tests.k('a750')) $$), 5), '23503',
  'nor another tenant''s file');
-- The fixtures, written by the owner: one row per entry and file created, for the system.
select is((select pg_catalog.count(*)::int from cms.activity where kind = 'entry.created' and actor_id is null), 5,
  'the owner''s five entries: entry.created, for the system');
select is((select pg_catalog.count(*)::int from cms.activity where kind = 'asset.uploaded' and actor_id is null), 4,
  'the owner''s four files: asset.uploaded, for the system');
select is((select pg_catalog.count(*)::int from cms.activity where kind = 'entry.trashed'), 2, 'the owner''s two trashed entries');
select is((select pg_catalog.count(*)::int from cms.activity where kind = 'asset.trashed'), 2, 'the owner''s two trashed files');
select is((select pg_catalog.count(*)::int from cms.activity), 13,
  'and nothing else: the publication pointer and the 31-day-old trash times wrote no row of their own');
select is((select pg_catalog.count(*)::int from tests.new_rows()), 13, '(marked as seen)');

-- ---------------------------------------------------------------------------
-- 2. As an editor, through the editor's own functions. Each call is one statement, so its row is
-- written in the call's own transaction or not at all.
select tests.act_as(tests.persona('editor_labak'));
create temp table made (entry_id uuid) on commit drop;
select lives_ok($$ insert into made select api.create_entry(tests.tenant('labak'), 'news') $$, 'an editor creates an entry');
select tests.act_as_owner();
select results_eq($$ select tests.new_rows() $$,
  $$ select tests.row_of('entry.created', 'editor_labak', (select entry_id from made), null, 'news', null) $$,
  'entry.created: once, by the editor, with the entry and its type');

select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.move_entry(tests.k('c702'), tests.k('c701'), 'before') $$, 'an editor moves an entry that is not published');
select lives_ok($$ select api.move_entry(tests.k('c701'), tests.k('c702'), 'before') $$, 'and one that is');
select lives_ok($$ select api.move_entry(tests.k('c701'), tests.k('c702'), 'before') $$, 'and one to where it already is');
select tests.act_as_owner();
select results_eq($$ select tests.new_rows() $$,
  $$ values (tests.row_of('entry.moved', 'editor_labak', tests.k('c702'), null, 'news', null)),
            (tests.row_of('entry.moved', 'editor_labak', tests.k('c701'), null, 'news', null)) $$,
  'entry.moved: once per move that changed the order, published or not; none for a move that changed nothing');

select tests.act_as(tests.persona('editor_labak'));
select is((select api.trash_entry(tests.k('c702')) ->> 'result'), 'trashed', 'an editor trashes an entry');
select is((select api.trash_entry(tests.k('c702')) ->> 'result'), 'already_trashed', 'and again');
select lives_ok($$ select api.restore_entry(tests.k('c702')) $$, 'and restores it');
select lives_ok($$ select api.restore_entry(tests.k('c702')) $$, 'and again');
select is((select api.trash_entry(tests.k('c701')) ->> 'withdrawing'), 'true', 'an editor trashes a published entry (it is withdrawn)');
select lives_ok($$ select api.restore_entry(tests.k('c701')) $$, 'and restores it');
select tests.act_as_owner();
select results_eq($$ select tests.new_rows() $$,
  $$ values (tests.row_of('entry.trashed', 'editor_labak', tests.k('c702'), null, 'news', null)),
            (tests.row_of('entry.untrashed', 'editor_labak', tests.k('c702'), null, 'news', null)),
            (tests.row_of('entry.trashed', 'editor_labak', tests.k('c701'), null, 'news', null)),
            (tests.row_of('entry.untrashed', 'editor_labak', tests.k('c701'), null, 'news', null)) $$,
  'entry.trashed and entry.untrashed: once per transition, none for a repeat');

select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.register_asset(tests.k('a7f1'), tests.tenant('labak'),
                     tests.tenant('labak')::text || '/' || tests.k('a7f1')::text || '/nytt.jpg', 'nytt.jpg', 'image/jpeg',
                     1000, 10, 10, repeat('b', 64)) $$, 'an editor registers an uploaded file');
select tests.act_as_owner();
select results_eq($$ select tests.new_rows() $$,
  $$ select tests.row_of('asset.uploaded', 'editor_labak', null, tests.k('a7f1'), null, null) $$,
  'asset.uploaded: once, by the editor, with the file');

select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.update_asset(tests.k('a701'), 0.5::real, 0.5::real, 'Lýsing á mynd') $$, 'an editor sets a focal point and alt text');
select lives_ok($$ select api.update_asset_text(tests.k('a701'), 'Lýsing á mynd', 'Leynilegur myndatexti', 'Leynilegur ljósmyndari') $$,
  'and a caption and a credit');
select lives_ok($$ select api.update_asset_text(tests.k('a701'), 'Lýsing á mynd', 'Leynilegur myndatexti', 'Leynilegur ljósmyndari') $$,
  'and saves the same texts again');
select lives_ok($$ update cms.assets set thumb_path = tenant_id::text || '/' || id::text || '/thumb/320.webp' where id = tests.k('a701') $$,
  'and a thumbnail');
select tests.act_as_owner();
select results_eq($$ select tests.new_rows() $$,
  $$ values (tests.row_of('asset.details_changed', 'editor_labak', null, tests.k('a701'), null,
                          '{"fields": ["focal_x", "focal_y", "default_alt"], "details_version": 2}')),
            (tests.row_of('asset.details_changed', 'editor_labak', null, tests.k('a701'), null,
                          '{"fields": ["caption", "credit"], "details_version": 3}')) $$,
  'asset.details_changed: once per save that changed a detail, naming the fields and the version reached; none otherwise');

select tests.act_as(tests.persona('editor_labak'));
select is((select result from api.trash_assets(array[tests.k('a701')])), 'trashed', 'an editor trashes a file');
select is((select result from api.trash_assets(array[tests.k('a701')])), 'already_trashed', 'and again');
select is((select result from api.restore_assets(array[tests.k('a701')])), 'restored', 'and restores it');
select tests.act_as_owner();
select results_eq($$ select tests.new_rows() $$,
  $$ values (tests.row_of('asset.trashed', 'editor_labak', null, tests.k('a701'), null, null)),
            (tests.row_of('asset.untrashed', 'editor_labak', null, tests.k('a701'), null, null)) $$,
  'asset.trashed and asset.untrashed: once per transition');
-- What is not in the record: saving a draft, a slug, a publish request.
select tests.act_as(tests.persona('editor_labak'));
select lives_ok($$ select api.save_draft(tests.k('c702'), 1, '{"title": "Vistað"}', 1, 'Vistað', null, null) $$, 'an editor saves a draft');
select lives_ok($$ select api.set_slug(tests.k('c702'), 'vistad') $$, 'and its slug');
select lives_ok($$ select api.request_publish(tests.k('c702'), 2) $$, 'and asks for its publication');
select tests.act_as_owner();
select is_empty($$ select tests.new_rows() $$, 'a save, a slug and a publish request write no activity row');
-- The audit log is written as before, beside it.
select is((select pg_catalog.count(*)::int from cms.audit_log
           where actor_id = tests.persona('editor_labak')
             and action in ('entry.created', 'entry.moved', 'entry.trashed', 'entry.restored', 'asset.registered',
                            'asset.updated', 'asset.trashed', 'asset.restored')), 12,
  'the audit log holds its own event for each of the twelve operations above');

-- ---------------------------------------------------------------------------
-- 3. As service_role: the purge. An editor's „Eyða endanlega" names the editor; the sweep nobody.
select is((select pg_catalog.count(*)::int from cms.activity where entry_id = tests.k('c703')), 2,
  'c703 has its two rows before it is deleted (created, trashed)');
select tests.act_as_service();
select is(api.purge_entry(tests.k('c703'), tests.persona('editor_labak')) ->> 'result', 'deleted', 'an editor deletes an entry for good');
select is((select result from api.purge_assets(array[tests.k('a702')], tests.persona('editor_labak'))), 'deleted',
  'and a file');
select tests.act_as_owner();
select results_eq($$ select tests.new_rows() $$,
  $$ values (tests.row_of('entry.deleted', 'editor_labak', null, null, 'news', null)),
            (tests.row_of('asset.deleted', 'editor_labak', null, null, null, null)) $$,
  'entry.deleted with the type only, asset.deleted with nothing: once each, by the editor the purge was made for');
select is_empty($$ select 1 from cms.activity where entry_id = tests.k('c703') or asset_id = tests.k('a702') $$,
  'the deleted item''s own rows went with it');
select is((select row(a.actor_id, a.action)::text from cms.audit_log a
           where a.target_id = tests.k('c703') and a.action like '%entry.deleted'),
  row(tests.persona('editor_labak'), 'entry.deleted')::text, 'the audit log names the same editor');
select tests.act_as_service();
select results_eq($$ select kind, result from api.worker_purge_expired(now(), 50) order by kind $$,
  $$ values ('asset', 'deleted'), ('entry', 'deleted') $$, 'the sweep deletes what has been in the trash for 30 days');
select tests.act_as_owner();
select results_eq($$ select tests.new_rows() $$,
  $$ values (tests.row_of('asset.deleted', null, null, null, null, null)),
            (tests.row_of('entry.deleted', null, null, null, 'news', null)) $$,
  'the sweep''s deletions: once each, for the system');
-- A refused purge writes nothing.
select tests.act_as_service();
select is(api.purge_entry(tests.k('c702'), tests.persona('editor_labak')) ->> 'result', 'not_trashed', 'a purge that is refused');
select is(api.purge_entry(tests.k('c750'), tests.persona('editor_labak')) ->> 'result', 'not_found',
  'a purge for an editor of another tenant');
select tests.act_as_owner();
select is_empty($$ select tests.new_rows() $$, 'a refused purge writes no row');
-- A tombstone for an item this database does not hold (the owner's recovery procedure) records nothing.
select lives_ok($$ insert into cms.purged_items (tenant_id, id, kind, purged_by)
                   values (tests.tenant('labak'), tests.k('cfff'), 'entry', tests.persona('editor_labak')),
                          (tests.tenant('labak'), tests.k('afff'), 'asset', null) $$,
  'the owner writes tombstones for items that are not there');
select is_empty($$ select tests.new_rows() $$, 'and they write no activity row');
-- The worker's own writes meet no activity trigger and still succeed.
select tests.act_as_service();
select lives_ok($$ update cms.entries set published_rev_id = tests.k('d700'), published_draft_version = 1, last_published_at = now()
                   where id = tests.k('c701') $$, 'the worker moves a publication pointer');
select lives_ok($$ update cms.assets set public_path = 'labak/' || id::text || '/eitt.jpg' where id = tests.k('a701') $$,
  'the worker records a public copy');
select tests.act_as_owner();
select is_empty($$ select tests.new_rows() $$, 'neither writes an activity row');

-- ---------------------------------------------------------------------------
-- 4. Restore from a publication. c702's draft is at version 2 (part 2); c701's at 1.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.restore_draft(tests.k('c702'), tests.k('d700'), 2, '{"title": "x"}', 1, 'x', null, null) $$),
  'P0001 not_found', 'a revision of another entry of the tenant: not_found');
select is(tests.outcome($$ select api.restore_draft(tests.k('c701'), tests.k('d750'), 1, '{"title": "x"}', 1, 'x', null, null) $$),
  'P0001 not_found', 'a revision of another tenant: not_found');
select is(tests.outcome($$ select api.restore_draft(tests.k('c750'), tests.k('d750'), 1, '{"title": "x"}', 1, 'x', null, null) $$),
  'P0001 not_found', 'another tenant''s entry and revision: not_found');
select is(tests.outcome($$ select api.restore_draft(tests.k('c701'), gen_random_uuid(), 1, '{"title": "x"}', 1, 'x', null, null) $$),
  'P0001 not_found', 'an unknown revision: not_found');
select is(tests.outcome($$ select api.restore_draft(tests.k('c701'), null, 1, '{"title": "x"}', 1, 'x', null, null) $$),
  'P0001 not_found', 'no revision: not_found');
select is(tests.outcome($$ select api.restore_draft(tests.k('c701'), tests.k('d700'), 7, '{"title": "x"}', 1, 'x', null, null) $$),
  'P0001 version_conflict', 'a draft that moved on: save_draft''s version_conflict, unchanged');
select is(left(tests.outcome($$ select api.restore_draft(tests.k('c701'), tests.k('d700'), 1, '[]', 1, 'x', null, null) $$), 5),
  '23514', 'data the draft refuses: the draft''s own error, unchanged');
select tests.act_as_owner();
select is_empty($$ select tests.new_rows() $$, 'a refused restore writes no row');
select is((select row(version, title)::text from cms.drafts where entry_id = tests.k('c701')), '(1,"Færsla c701")',
  'and leaves the draft as it was');

select tests.act_as(tests.persona('editor_labak'));
select is(api.restore_draft(tests.k('c701'), tests.k('d700'), 1, '{"title": "Eldri útgáfa"}', 1, 'Eldri útgáfa', null, 'Atriði'), 2,
  'a restore returns the draft''s new version, as save_draft does');
select tests.act_as_owner();
select is((select row(version, data, title, preview_detail, updated_by)::text from cms.drafts where entry_id = tests.k('c701')),
  row(2, '{"title": "Eldri útgáfa"}'::jsonb, 'Eldri útgáfa', 'Atriði', tests.persona('editor_labak'))::text,
  'the draft holds what was saved, by the editor');
select results_eq($$ select tests.new_rows() $$,
  $$ select tests.row_of('draft.restored', 'editor_labak', tests.k('c701'), null, 'news',
                         jsonb_build_object('revision_id', tests.k('d700'), 'draft_version', 2)) $$,
  'draft.restored: once, by the editor, naming the source revision and the version that resulted');
select is((select pg_catalog.count(*)::int from cms.revisions where entry_id = tests.k('c701')), 2, 'no revision was written or changed');
-- Together or not at all: when the row cannot be written, the save is undone.
create trigger activity_zz_probe before insert on cms.activity
  for each row when (new.kind = 'draft.restored')
  execute function tests.probe_set_column('kind', 'not.a.kind');
select tests.act_as(tests.persona('editor_labak'));
select is(left(tests.outcome($$ select api.restore_draft(tests.k('c701'), tests.k('d701'), 2, '{"title": "Birt"}', 1, 'Birt', null, null) $$), 5),
  '23514', 'a restore whose activity row is refused fails');
select tests.act_as_owner();
select is((select row(version, title)::text from cms.drafts where entry_id = tests.k('c701')), '(2,"Eldri útgáfa")',
  'and its save did not happen');
drop trigger activity_zz_probe on cms.activity;
select is_empty($$ select tests.new_rows() $$, '(no row)');
-- A restore is for editors.
select tests.act_as_service();
select is(tests.outcome($$ select api.restore_draft(tests.k('c701'), tests.k('d700'), 2, '{}', 1, 'x', null, null) $$),
  '42501 permission denied for function restore_draft', 'the worker cannot restore');
select tests.act_as_anon();
select is(tests.outcome($$ select api.restore_draft(tests.k('c701'), tests.k('d700'), 2, '{}', 1, 'x', null, null) $$),
  '42501 permission denied for schema api', 'anon cannot restore');
select tests.act_as(tests.persona('editor_demo'));
select is(tests.outcome($$ select api.restore_draft(tests.k('c701'), tests.k('d700'), 2, '{}', 1, 'x', null, null) $$),
  'P0001 not_found', 'an editor of another tenant cannot restore labak''s entry');
select tests.act_as(tests.persona('revoked'));
select is(tests.outcome($$ select api.restore_draft(tests.k('c701'), tests.k('d700'), 2, '{}', 1, 'x', null, null) $$),
  'P0001 not_found', 'nor an editor whose membership ended');

-- ---------------------------------------------------------------------------
-- 5. Nobody updates, deletes or forges a row.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ update cms.activity set kind = 'entry.created' $$),
  '42501 permission denied for table activity', 'an editor cannot update a row');
select is(tests.outcome($$ update cms.activity set actor_id = tests.persona('editor_demo') $$),
  '42501 permission denied for table activity', 'nor its actor');
select is(tests.outcome($$ delete from cms.activity $$),
  '42501 permission denied for table activity', 'nor delete one');
select is(tests.outcome($$ truncate cms.activity $$),
  '42501 permission denied for table activity', 'nor truncate');
select is(tests.outcome($$ insert into cms.activity (tenant_id, kind, entry_id, entry_type, at)
                           values (tests.tenant('labak'), 'entry.moved', tests.k('c701'), 'news', '2000-01-01') $$),
  '42501 permission denied for table activity', 'an editor cannot name a row''s time');
select is(tests.outcome($$ insert into cms.activity (id, tenant_id, kind, entry_id, entry_type) overriding system value
                           values (1, tests.tenant('labak'), 'entry.moved', tests.k('c701'), 'news') $$),
  '42501 permission denied for table activity', 'nor its id');
-- The privileges would let an editor's session insert a row; the database still decides who and when.
select lives_ok($$ insert into cms.activity (tenant_id, actor_id, kind, entry_id, entry_type)
                   values (tests.tenant('labak'), tests.persona('editor_demo'), 'entry.moved', tests.k('c701'), 'news') $$,
  'an insert naming another editor as the actor is accepted');
select tests.act_as_owner();
select results_eq($$ select tests.new_rows() $$,
  $$ select tests.row_of('entry.moved', 'editor_labak', tests.k('c701'), null, 'news', null) $$,
  'and records the signed-in editor, whatever it named');
select is((select at from cms.activity order by id desc limit 1), now(), 'at the database''s time');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ insert into cms.activity (tenant_id, kind, entry_id, entry_type)
                           values (tests.tenant('demo'), 'entry.moved', tests.k('c750'), 'news') $$),
  '42501 new row violates row-level security policy for table "activity"', 'an editor cannot write a row for another tenant');
select tests.act_as(tests.persona('outsider'));
select is(tests.outcome($$ insert into cms.activity (tenant_id, kind, entry_id, entry_type)
                           values (tests.tenant('labak'), 'entry.moved', tests.k('c701'), 'news') $$),
  '42501 new row violates row-level security policy for table "activity"', 'a signed-in user with no tenant cannot write a row');
-- The forced actor does not depend on trigger order: a BEFORE trigger that sorts after it and
-- names someone else is refused by the policy.
select tests.act_as_owner();
create trigger zz_probe before insert on cms.activity
  for each row execute function tests.probe_set_column('actor_id', '00000000-0000-4000-8000-00000000b002');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.move_entry(tests.k('c702'), tests.k('c701'), 'before') $$),
  '42501 new row violates row-level security policy for table "activity"',
  'a later trigger that changes the actor fails the write: no row under another name');
select tests.act_as_owner();
drop trigger zz_probe on cms.activity;
select is_empty($$ select tests.new_rows() $$, '(no row)');
select tests.act_as_service();
select is(tests.outcome($$ update cms.activity set kind = 'entry.created' $$),
  '42501 permission denied for table activity', 'the worker cannot update a row');
select is(tests.outcome($$ delete from cms.activity $$),
  '42501 permission denied for table activity', 'nor delete one');
select is(tests.outcome($$ select 1 from cms.activity $$),
  '42501 permission denied for table activity', 'nor read the record');
select is(tests.outcome($$ insert into cms.activity (tenant_id, kind, entry_type, at)
                           values (tests.tenant('labak'), 'entry.deleted', 'news', '2000-01-01') $$),
  '42501 permission denied for table activity', 'nor name a row''s time');
select tests.act_as_anon();
select is(tests.outcome($$ insert into cms.activity (tenant_id, kind, entry_type) values (tests.tenant('labak'), 'entry.deleted', 'news') $$),
  '42501 permission denied for schema cms', 'anon writes nothing');

-- ---------------------------------------------------------------------------
-- 6. Who reads it.
select tests.act_as_owner();
select ok((select pg_catalog.count(*) from cms.activity where tenant_id = tests.tenant('labak')) > 0
          and (select pg_catalog.count(*) from cms.activity where tenant_id = tests.tenant('demo')) = 2,
  'both tenants have rows (demo: its entry and its file)');
select tests.act_as(tests.persona('editor_labak'));
select is_empty($$ select 1 from cms.activity where tenant_id <> tests.tenant('labak') $$, 'labak''s editor reads no other tenant''s row');
select ok((select pg_catalog.count(*) from cms.activity) > 0, 'and reads labak''s');
select tests.act_as(tests.persona('editor_demo'));
select results_eq($$ select kind from cms.activity order by id $$, $$ values ('entry.created'), ('asset.uploaded') $$,
  'demo''s editor reads demo''s two rows and nothing of labak''s');
select tests.act_as(tests.persona('outsider'));
select is_empty($$ select 1 from cms.activity $$, 'a signed-in user with no tenant reads nothing');
select tests.act_as(tests.persona('revoked'));
select is_empty($$ select 1 from cms.activity $$, 'an editor whose membership ended reads nothing');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is_empty($$ select 1 from cms.activity $$, 'a platform admin at aal2 reads nothing: no console policy');
select tests.act_as_anon();
select is(tests.outcome($$ select 1 from cms.activity $$), '42501 permission denied for schema cms', 'anon reads nothing');
-- The audit log stays console-only.
select tests.act_as(tests.persona('editor_labak'));
select is_empty($$ select 1 from cms.audit_log $$, 'an editor still reads nothing of the audit log');

-- ---------------------------------------------------------------------------
-- 7. No content value. The texts saved in part 2 and the restored title are nowhere in the record.
select tests.act_as_owner();
select is_empty($$ select 1 from cms.activity a
                   where a::text ilike any (array['%Leynileg%', '%Lýsing%', '%Eldri útgáfa%', '%Vistað%', '%nytt.jpg%']) $$,
  'no row holds a caption, a credit, an alt text, a title or a filename');
select is_empty($$ select 1 from cms.activity a, pg_catalog.jsonb_object_keys(a.ref) k
                   where k not in ('fields', 'details_version', 'revision_id', 'draft_version') $$,
  'ref holds only field names, a version, a revision id and a draft version');

select * from finish();
rollback;
