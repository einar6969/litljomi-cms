-- supabase/tests/database/157_shared_preview.test.sql
-- „Deila forskoðun“ (20270104100000_shared_preview.sql; PP-01; spec §4.3 to §4.6, §7.4, §7.5, §8.3).
--   1. The catalog: grants, policies, triggers and grantees. The key's hash, the copy and the maker, for no editor.
--   2. Making one: who may, and every refusal. The copy is the database's own.
--   3. What a reader is answered, and that a later save is not in it.
--   4. A new copy, a new link, and closing.
--   5. Every reason a link is not open, one at a time, and which of them are for good.
--   6. Answers: the copy they are for, their limits, the twentieth and the one after, and removing them.
--   7. The sweep.
--   8. The mail.
-- Time passes by tests.pass(). labak has two editors, A (editor_labak) and B (outsider). Two sessions at once, and the
-- whole path through the app, are in apps/cms/src/privileged/preview/__tests__/shared-preview.integration.test.ts.
begin;
\ir _helpers.sql
select no_plan();

select tests.seed();
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider'));
insert into cms.entries (id, tenant_id, type, created_by)
select tests.entry(k), tests.tenant('labak'), 'news', tests.persona('editor_labak') from unnest(array['c571', 'c572', 'c573']) k;
insert into cms.entries (id, tenant_id, type, created_by) values (tests.entry('c579'), tests.tenant('demo'), 'news', tests.persona('editor_demo'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
select e.id, e.tenant_id, 1, '{"title": "first"}', 'Titill', e.created_by from cms.entries e;

create function tests.outcome(p_sql text) returns text
language plpgsql set search_path = '' as $$
declare v text;
begin
  execute p_sql into v;
  return coalesce(v, 'null');
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;
grant execute on function tests.outcome(text) to anon, authenticated, service_role;
-- The hash of a key, by the key's name. Not what the app computes: only its shape matters here.
create function tests.hash(p_key text) returns text language sql immutable set search_path = ''
as $$ select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_key, 'UTF8')), 'hex') $$;
grant execute on function tests.hash(text) to anon, authenticated, service_role;
create function tests.version(p_key text) returns int language sql stable set search_path = ''
as $$ select d.version from cms.drafts d where d.entry_id = tests.entry(p_key) $$;
grant execute on function tests.version(text) to anon, authenticated, service_role;
create function tests.pass(p_time interval) returns void language plpgsql set search_path = '' as $$
begin
  alter table cms.shared_previews disable trigger user;
  update cms.shared_previews set ends_at = ends_at - p_time, closed_at = closed_at - p_time;
  alter table cms.shared_previews enable trigger user;
  update cms.shared_preview_answers set answered_at = answered_at - p_time;
end $$;
-- A makes a link to an entry with a key: 'shared', or the refusal. (Not 'ok', which a line of its own would be read as a test's.)
create function tests.share(p_entry text, p_key text, p_by text default 'editor_labak') returns text language plpgsql set search_path = '' as $$
declare
  v text;
  -- Read as the owner: somebody who can't see the entry names its true version all the same.
  v_version int := tests.version(p_entry);
begin
  perform tests.act_as(tests.persona(p_by));
  v := tests.outcome(pg_catalog.format($s$ select 'shared' from api.share_preview(%L, %L, 'Er þetta rétt?', %L) $s$,
    tests.entry(p_entry), v_version, tests.hash(p_key)));
  perform tests.act_as_owner();
  return v;
end $$;
create function tests.save(p_entry text, p_title text) returns void language plpgsql set search_path = '' as $$
begin
  perform tests.act_as(tests.persona('editor_labak'));
  perform api.save_draft(tests.entry(p_entry), tests.version(p_entry), pg_catalog.jsonb_build_object('title', p_title), 1, p_title, null);
  perform tests.act_as_owner();
end $$;
-- What the app's privileged code reads by a key.
create function tests.read(p_key text) returns jsonb language plpgsql set search_path = '' as $$
declare v jsonb;
begin
  perform tests.act_as_service();
  v := api.worker_shared_preview(null, tests.hash(p_key));
  perform tests.act_as_owner();
  return v;
end $$;
create function tests.answer(p_key text, p_copy int, p_verdict text default 'ok', p_comment text default null, p_name text default 'Jóna') returns text
language plpgsql set search_path = '' as $$
declare v text;
begin
  perform tests.act_as_service();
  v := tests.outcome(pg_catalog.format('select api.worker_answer_shared_preview(%L, %L, %L, %L, %L)', tests.hash(p_key), p_copy, p_name, p_verdict, p_comment));
  perform tests.act_as_owner();
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- 1. The catalog.
create temporary table shared (t text) on commit drop;
insert into shared values ('shared_previews'), ('shared_preview_answers');
grant select on shared to authenticated, service_role;
select set_eq($$ select r, t, priv from shared, unnest(array['anon', 'authenticated', 'service_role']) r,
       unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) priv
     where has_table_privilege(r, 'cms.' || t, priv) $$,
  $$ values ('authenticated', 'shared_previews', 'DELETE'), ('service_role', 'shared_previews', 'SELECT'), ('service_role', 'shared_previews', 'DELETE'),
            ('authenticated', 'shared_preview_answers', 'SELECT'), ('authenticated', 'shared_preview_answers', 'DELETE'),
            ('service_role', 'shared_preview_answers', 'SELECT') $$, 'the table-level grants');
select set_eq($$ select a.attname::text from pg_catalog.pg_attribute a
     where a.attrelid = 'cms.shared_previews'::regclass and a.attnum > 0 and has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT') $$,
  array['id', 'tenant_id', 'entry_id', 'question', 'copy', 'draft_version', 'files', 'ends_at', 'closed_at'],
  'an editor reads neither the key''s hash, the draft''s copy nor who made it');
select set_eq($$ select t, col, priv from shared, tests.column_privs('authenticated', ('cms.' || t)::regclass) where priv <> 'SELECT' $$,
  $$ values ('shared_previews', 'tenant_id', 'INSERT'), ('shared_previews', 'entry_id', 'INSERT'), ('shared_previews', 'question', 'INSERT'),
            ('shared_previews', 'key_hash', 'INSERT'), ('shared_previews', 'copy', 'UPDATE'), ('shared_previews', 'closed_at', 'UPDATE') $$,
  'and writes no copy, no maker and no end');
select set_eq($$ select t, col, priv from shared, tests.column_privs('service_role', ('cms.' || t)::regclass) where priv <> 'SELECT' $$,
  $$ select 'shared_previews'::text as t, 'closed_at'::text as col, 'UPDATE'::text as priv union all
     select 'shared_preview_answers', c, 'INSERT' from unnest(array['tenant_id', 'entry_id', 'preview_id', 'copy', 'draft_version', 'name', 'verdict', 'comment']) c $$,
  'service_role closes a link and stores an answer, and makes no link');
select set_eq($$ select p.tablename::text, p.policyname::text, p.cmd, p.roles::text from pg_catalog.pg_policies p join shared on p.tablename = t where p.schemaname = 'cms' $$,
  $$ values ('shared_previews', 'shared_previews_select_member', 'SELECT', '{authenticated}'), ('shared_previews', 'shared_previews_insert_member', 'INSERT', '{authenticated}'),
            ('shared_previews', 'shared_previews_update_member', 'UPDATE', '{authenticated}'), ('shared_previews', 'shared_previews_delete_member', 'DELETE', '{authenticated}'),
            ('shared_preview_answers', 'shared_preview_answers_select_member', 'SELECT', '{authenticated}'),
            ('shared_preview_answers', 'shared_preview_answers_delete_member', 'DELETE', '{authenticated}') $$, 'the policies');
select triggers_are('cms', 'shared_previews', array['shared_previews_force_actor', 'shared_previews_check_actor', 'shared_previews_copy_draft', 'shared_previews_forget'],
  'whose it is, the copy, and what is forgotten');
select triggers_are('cms', 'shared_preview_answers', array['shared_preview_answers_forget'], 'the last answer takes a closed link with it');
create temporary table fns (f text) on commit drop;
insert into fns values ('share_preview'), ('update_shared_preview'), ('close_shared_preview'), ('remove_preview_answer'),
  ('worker_shared_preview'), ('worker_answer_shared_preview'), ('worker_end_shared_previews'), ('editor_mail_answers_due');
select set_eq($$ select p.proname::text, r from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace join fns on f = p.proname,
       unnest(array['anon', 'authenticated', 'service_role']) r where n.nspname = 'api' and has_function_privilege(r, p.oid, 'EXECUTE') $$,
  $$ values ('share_preview', 'authenticated'), ('update_shared_preview', 'authenticated'), ('close_shared_preview', 'authenticated'),
            ('remove_preview_answer', 'authenticated'), ('worker_shared_preview', 'service_role'), ('worker_answer_shared_preview', 'service_role'),
            ('worker_end_shared_previews', 'service_role'), ('editor_mail_answers_due', 'service_role') $$, 'who may call them');
select is_empty($$ select p.proname from pg_catalog.pg_proc p
     where (p.proname in (select f from fns) or p.proname in ('copy_shared_draft', 'forget_unanswered_preview', 'close_shared_previews', 'editor_mail_claim'))
       and (p.prosecdef or p.proconfig is distinct from array['search_path=""']) $$, 'all SECURITY INVOKER with an empty search_path');
select set_eq($$ select v, a.attname::text from unnest(array['shared_preview_list', 'preview_answer_list']) v, pg_catalog.pg_attribute a
     where a.attrelid = ('api.' || v)::regclass and a.attnum > 0 $$,
  $$ select 'shared_preview_list', c from unnest(array['id', 'tenant_id', 'entry_id', 'question', 'copy', 'draft_version', 'ends_at', 'files_changed']) c union all
     select 'preview_answer_list', c from unnest(array['id', 'tenant_id', 'entry_id', 'question', 'name', 'verdict', 'comment', 'draft_version', 'copy_replaced', 'link_open', 'answered_on', 'place']) c $$,
  'the views say neither who made a link nor the time of an answer');
select is_empty($$ select 1 from cms.feature_switches where feature = 'shared_preview' $$, 'the migration leaves it off');

-- ---------------------------------------------------------------------------
-- 2. Making one.
select is(tests.share('c571', 'a'), 'P0001 feature_off', 'the switch is off');
insert into cms.feature_switches (feature, tenant_id) values ('shared_preview', tests.tenant('demo'));
select is(tests.share('c571', 'a'), 'P0001 feature_off', 'another tenant''s switch is not this one''s');
insert into cms.feature_switches (feature, tenant_id) values ('shared_preview', tests.tenant('labak'));
savepoint made;
select is(tests.share('c579', 'a'), 'P0001 not_found', 'another tenant''s entry is not there');
select is(tests.share('c571', 'a', 'editor_demo'), 'P0001 not_found', 'nor this one''s, for another tenant''s editor');
select is(tests.share('c571', 'a', 'revoked'), 'P0001 not_found', 'nor for somebody who has lost access');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome(format($$ select api.share_preview(%L, 9, 'x', %L) $$, tests.entry('c571'), tests.hash('a'))), 'P0001 version_conflict', 'another version than the one on the screen');
select is(tests.outcome(format($$ select api.share_preview(%L, null, 'x', %L) $$, tests.entry('c571'), tests.hash('a'))) ~ '^22023', true, 'no version');
select is(tests.outcome(format($$ select api.share_preview(%L, tests.version('c571'), E' \n', %L) $$, tests.entry('c571'), tests.hash('a'))) ~ '^23514', true, 'a question of nothing');
select is(tests.outcome(format($$ select api.share_preview(%L, tests.version('c571'), %L, %L) $$, tests.entry('c571'), repeat('x', 501), tests.hash('a'))) ~ '^23514', true, 'one that is too long');
select is(tests.outcome(format($$ select api.share_preview(%L, tests.version('c571'), 'x', 'the key itself') $$, tests.entry('c571'))) ~ '^23514', true, 'something that is no hash is not stored');
select is(tests.outcome(format($$ insert into cms.shared_previews (tenant_id, entry_id, question, key_hash, data) values (%L, %L, 'x', %L, '{}') $$, tests.tenant('labak'), tests.entry('c571'), tests.hash('a'))) ~ '^42501', true, 'nobody gives the copy');
select is(tests.outcome(format($$ insert into cms.shared_previews (tenant_id, entry_id, question, key_hash, made_by) values (%L, %L, 'x', %L, %L) $$, tests.tenant('labak'), tests.entry('c571'), tests.hash('a'), tests.persona('outsider'))) ~ '^42501', true, 'or the maker');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where slug = 'labak';
select is(tests.share('c571', 'a'), 'P0001 tenant_inactive', 'a suspended tenant');
rollback to made;
update cms.entries set archived_at = now() where id = tests.entry('c571');
select is(tests.share('c571', 'a'), 'P0001 trashed', 'an entry in the trash');
rollback to made;
select is(tests.share('c571', 'a'), 'shared', 'a link');
select results_eq($$ select made_by, copy, draft_version, schema_version, data, ends_at - now() from cms.shared_previews $$,
  $$ values (tests.persona('editor_labak'), 1, tests.version('c571'), 1, '{"title": "first"}'::jsonb, interval '7 days') $$, 'its maker, the draft''s copy, and seven days');
select is(tests.share('c572', 'a') ~ '^23505', true, 'a key belongs to one link');
select tests.act_as(tests.persona('outsider'));
select results_eq($$ select entry_id, question, copy, draft_version from api.shared_preview_list $$,
  $$ values (tests.entry('c571'), 'Er þetta rétt?', 1, tests.version('c571')) $$, 'the other editor sees it');
select is(tests.outcome('select key_hash from cms.shared_previews') ~ '^42501', true, 'and not the hash of its key');
select is(tests.outcome('select data from cms.shared_previews') ~ '^42501', true, 'or the copy');
select is(tests.outcome('select made_by from cms.shared_previews') ~ '^42501', true, 'or its maker');
select tests.act_as(tests.persona('editor_demo'));
select is_empty('select 1 from api.shared_preview_list', 'another tenant''s editor sees none');
select is(tests.outcome(format('select api.close_shared_preview(%L)', tests.entry('c571'))), 'P0001 not_found', 'closes none');
select is(tests.outcome(format('select api.update_shared_preview(%L, 1)', tests.entry('c571'))), 'P0001 not_found', 'and updates none');
select tests.act_as_owner();

-- ---------------------------------------------------------------------------
-- 3. What a reader is answered.
select is(tests.read('nothing'), null, 'a key there is not');
select is(tests.read('a') - 'id' - 'entry' - 'draft' - 'assets', jsonb_build_object('open', true, 'tenant_id', tests.tenant('labak'), 'tenant_slug', 'labak',
  'tenant_name', 'Landssamband bakarameistara', 'question', 'Er þetta rétt?', 'copy', 1), 'the workspace, the question and the copy''s number, and nobody''s name');
select is(tests.read('a') -> 'draft', jsonb_build_object('data', '{"title": "first"}'::jsonb, 'version', tests.version('c571'), 'schema_version', 1), 'the copy, as a draft');
select tests.save('c571', 'second');
select is(tests.read('a') -> 'draft' -> 'data' ->> 'title', 'first', 'a later save changes nothing in it');
select isnt((tests.read('a') -> 'draft' ->> 'version')::int, tests.version('c571'), 'and it says the version it is a copy of');
update cms.entries set slug = 'second' where id = tests.entry('c571');
select is(tests.read('a') -> 'entry' ->> 'slug', null, 'an address that still follows the title is not shown');
select tests.act_as_service();
select is(tests.outcome('select api.worker_shared_preview(null, null)') ~ '^22023', true, 'by one of the two');
select is(api.worker_shared_preview((select id from cms.shared_previews), null), api.worker_shared_preview(null, tests.hash('a')), 'by its id the same');
select is(api.worker_shared_preview(tests.entry('c571'), null), null, 'an entry''s id is no link''s');
select is(api.worker_preview_draft(tests.tenant('labak'), (select id from cms.shared_previews)), null, 'and a link''s id is no entry''s');
select tests.act_as_owner();

-- ---------------------------------------------------------------------------
-- 4. A new copy, a new link, and closing.
select tests.act_as(tests.persona('outsider'));
select is(tests.outcome($$ select api.update_shared_preview(tests.entry('c571'), 1) $$), 'P0001 version_conflict', 'not from a screen that is behind');
select is(tests.outcome($$ select api.update_shared_preview(tests.entry('c571'), tests.version('c571')) $$), '2', 'another editor of the tenant updates it');
select is(tests.outcome($$ select api.update_shared_preview(tests.entry('c571'), tests.version('c571')) $$), '2', 'the same version again is the same copy');
select is(tests.outcome($$ select api.update_shared_preview(tests.entry('c572'), tests.version('c572')) $$), 'P0001 not_open', 'an entry without a link has none to update');
select tests.act_as_owner();
select is(tests.read('a') -> 'draft' -> 'data' ->> 'title', 'second', 'the reader sees the new one');
select results_eq($$ select made_by, ends_at - now() from cms.shared_previews $$, $$ values (tests.persona('editor_labak'), interval '7 days') $$, 'its maker and its end are as they were');
select tests.act_as(tests.persona('editor_labak'));
update cms.shared_previews set copy = 77 where entry_id = tests.entry('c571');
select results_eq($$ select copy from api.shared_preview_list $$, $$ values (3) $$, 'written straight, the number still goes up by one');
select tests.act_as_owner();
select is(tests.share('c571', 'b'), 'shared', 'a new link');
select is(tests.read('a'), null, 'ends the old one, which had no answer and is gone');
select is(tests.read('b') ->> 'open', 'true', 'and is open');
select is(tests.answer('b', 1), 'answered', 'it is answered');
select is(tests.share('c571', 'c'), 'shared', 'and another is made');
select is(tests.read('b'), '{"open": false}'::jsonb, 'the answered one is there and shut');
select results_eq($$ select question, data, files, closed_at is not null from cms.shared_previews where key_hash = tests.hash('b') $$,
  $$ values ('Er þetta rétt?', null::jsonb, null::jsonb, true) $$, 'with its question and without the copy');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ update cms.shared_previews set closed_at = null where closed_at is not null returning 'opened' $$) ~ '^23514', true, 'nobody opens it again');
select is(api.close_shared_preview(tests.entry('c571')), true, 'closed by hand');
select is(api.close_shared_preview(tests.entry('c571')), false, 'once');
select is_empty('select 1 from api.shared_preview_list', 'none is open');
select results_eq('select name, question, place, copy_replaced, link_open from api.preview_answer_list', $$ values ('Jóna', 'Er þetta rétt?', 1, false, false) $$, 'the answer stays, with its question');
select tests.act_as_owner();
select is(tests.read('c'), null, 'and the link is gone');
rollback to made;

-- ---------------------------------------------------------------------------
-- 4b. A write that gives the copy no other number leaves it, whoever writes; and what a file says of itself is frozen
-- with the copy, while its place and the trash are not.
select tests.share('c571', 'a');
select tests.save('c571', 'later');
create temporary table before_it on commit drop as select copy, draft_version, schema_version, data, files from cms.shared_previews;
select tests.act_as_service();
update cms.shared_previews set closed_at = null where closed_at is null;
select tests.act_as_owner();
select results_eq('select copy, draft_version, schema_version, data, files from cms.shared_previews', 'select * from before_it', 'service_role, which closes, changes nothing in an open one');
select tests.act_as(tests.persona('editor_labak'));
update cms.shared_previews set closed_at = null, copy = copy where entry_id = tests.entry('c571');
select tests.act_as_owner();
select results_eq('select copy, draft_version, schema_version, data, files from cms.shared_previews', 'select * from before_it', 'nor does an editor who gives it the number it has');
rollback to made;

create temporary table file on commit drop as select '00000000-0000-4000-8000-0000000157a1'::uuid as id;
grant select on file to authenticated, service_role;
insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, default_alt, caption, credit, focal_x, focal_y)
select id, tests.tenant('labak'), tests.tenant('labak') || '/' || id || '/brauð.jpg', 'brauð.jpg', 'image/jpeg', 1000, 100, 50, repeat('0', 64), 'Brauð', 'Fyrsti texti', 'Jóna', 0.25, 0.5 from file;
create function tests.save_file(p_title text, p_times int default 1) returns void language plpgsql set search_path = '' as $$
begin
  perform tests.act_as(tests.persona('editor_labak'));
  perform api.save_draft(tests.entry('c571'), tests.version('c571'), pg_catalog.jsonb_build_object('title', p_title, 'photos',
    (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('_kind', 'asset', '_ref', f.id)) from pg_temp.file f, generate_series(1, p_times))), 1, p_title, null);
  perform tests.act_as_owner();
end $$;
create function tests.told(p_key text) returns jsonb language sql set search_path = '' as $$
  select a - 'id' - 'filename' - 'mime' - 'width' - 'height' - 'bytes' - 'pages' - 'original_path' from pg_catalog.jsonb_array_elements(tests.read(p_key) -> 'assets') a $$;
select tests.save_file('with a file', 2);
select is(tests.share('c571', 'a'), 'shared', 'a link to a draft that names a file twice');
select is(tests.told('a'), '{"default_alt": "Brauð", "caption": "Fyrsti texti", "credit": "Jóna", "focal_x": 0.25, "focal_y": 0.5, "archived": false}'::jsonb, 'the file, once, with its details');
select is(tests.read('a') -> 'assets' -> 0 ->> 'original_path', (select original_path from cms.assets where id = (select id from file)), 'and where it is stored');
select is(tests.answer('a', 1), 'answered', 'it is answered');
select tests.act_as(tests.persona('outsider'));
select results_eq('select files_changed from api.shared_preview_list', $$ values (false) $$, 'nothing has changed');
select results_eq('select copy_replaced, link_open from api.preview_answer_list', $$ values (false, true) $$, 'and the answer is to what the link shows');
select api.update_asset_text((select id from file), 'Annað', 'Leyndur texti', null);
select results_eq('select files_changed from api.shared_preview_list', $$ values (true) $$, 'the editor is told that a caption has');
select tests.act_as_owner();
select is(tests.told('a'), '{"default_alt": "Brauð", "caption": "Fyrsti texti", "credit": "Jóna", "focal_x": 0.25, "focal_y": 0.5, "archived": false}'::jsonb, 'the reader sees what was shared');
select tests.act_as(tests.persona('outsider'));
select is(api.update_shared_preview(tests.entry('c571'), tests.version('c571')), 2, 'the link is updated, though the draft is the same');
select is(api.update_shared_preview(tests.entry('c571'), tests.version('c571')), 2, 'and once is enough');
select results_eq('select files_changed from api.shared_preview_list', $$ values (false) $$, 'it is told no more');
select results_eq($$ select copy_replaced, link_open, draft_version = tests.version('c571') from api.preview_answer_list $$, $$ values (true, true, true) $$, 'and the answer is to an older copy, of the same version of the draft');
select tests.act_as_owner();
select is(tests.answer('a', 2), 'answered', 'another, to the new one');
select tests.act_as(tests.persona('outsider'));
select results_eq('select copy_replaced from api.preview_answer_list order by copy_replaced', $$ values (false), (true) $$, 'each says its own');
select tests.act_as_owner();
select is(tests.told('a'), '{"default_alt": "Annað", "caption": "Leyndur texti", "credit": null, "focal_x": 0.25, "focal_y": 0.5, "archived": false}'::jsonb, 'and the reader sees the new ones');
select tests.act_as(tests.persona('editor_labak'));
update cms.assets set focal_x = 0.75 where id = (select id from file);
select results_eq('select files_changed from api.shared_preview_list', $$ values (true) $$, 'a focal point counts');
update cms.assets set focal_x = 0.25 where id = (select id from file);
select results_eq('select files_changed from api.shared_preview_list', $$ values (false) $$, 'and not once it is as it was');
select tests.act_as_owner();
update cms.assets set archived_at = now() where id = (select id from file);
select is(tests.told('a') -> 'archived', 'true'::jsonb, 'a file in the trash is, for the reader too');
update cms.assets set archived_at = null where id = (select id from file);
select tests.save('c571', 'without it');
select is(jsonb_array_length(tests.read('a') -> 'assets'), 1, 'the copy has its file when the draft has it no longer');
rollback to made;

-- ---------------------------------------------------------------------------
-- 5. Why a link is not open. Each has an answer, so that the row is there to ask of.
select tests.share('c571', 'a');
select tests.answer('a', 1);
savepoint shared;
create function tests.shut(p_what text) returns setof text language plpgsql as $$
begin
  return next is(tests.read('a'), '{"open": false}'::jsonb, p_what);
  return next is(tests.answer('a', 1), 'closed', p_what || ': and no answer is taken');
end $$;
savepoint shared;
delete from cms.feature_switches where feature = 'shared_preview' and tenant_id = tests.tenant('labak');
select tests.shut('the switch is off');
insert into cms.feature_switches (feature) values ('shared_preview');
select is(tests.read('a') ->> 'open', 'true', 'on again, for every tenant, it works');
rollback to shared;
update cms.tenants set status = 'suspended' where slug = 'labak';
select tests.shut('the tenant is suspended');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.update_shared_preview(tests.entry('c571'), tests.version('c571')) $$), 'P0001 tenant_inactive', 'and it is not updated');
select is(api.close_shared_preview(tests.entry('c571')), true, 'but it can be closed');
select tests.act_as_owner();
rollback to shared;
select tests.pass('6 days 23 hours');
select is(tests.read('a') ->> 'open', 'true', 'on the seventh day it is open');
select tests.pass('1 hour');
select tests.shut('its seven days are over');
select tests.act_as(tests.persona('editor_labak'));
select is_empty('select 1 from api.shared_preview_list', 'and it is in no list before the sweep has been');
select is(tests.outcome($$ select api.update_shared_preview(tests.entry('c571'), tests.version('c571')) $$), 'P0001 not_open', 'nor updated');
select tests.act_as_owner();
rollback to shared;
select tests.act_as(tests.persona('outsider'));
select api.trash_entry(tests.entry('c571'));
select tests.act_as_owner();
select tests.shut('the entry is in the trash');
update cms.entries set archived_at = null where id = tests.entry('c571');
select tests.shut('taken out of it, for good');
select is((select data from cms.shared_previews), null, 'and the copy is gone');
rollback to shared;
delete from cms.memberships where user_id = tests.persona('outsider');
select is(tests.read('a') ->> 'open', 'true', 'another editor''s access is not the link''s');
delete from cms.memberships where user_id = tests.persona('editor_labak');
select tests.shut('its maker has lost access');
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('editor_labak'));
select tests.shut('given back, for good');
rollback to shared;
alter table cms.memberships disable trigger user;
delete from cms.memberships where user_id = tests.persona('editor_labak');
alter table cms.memberships enable trigger user;
select tests.shut('the membership is asked by itself, whatever the trigger did');
rollback to shared;
alter table cms.entries disable trigger user;
update cms.entries set archived_at = now() where id = tests.entry('c571');
alter table cms.entries enable trigger user;
select tests.shut('and so is the trash');
rollback to shared;
select lives_ok($$ delete from cms.entries where id = tests.entry('c571') $$, 'an entry that is deleted for good');
select is_empty($$ select 1 from cms.shared_previews union all select 1 from cms.shared_preview_answers $$, 'takes its links and their answers with it');
rollback to made;

-- ---------------------------------------------------------------------------
-- 6. Answers.
select tests.share('c571', 'a');
select is(tests.answer('nothing', 1), 'closed', 'a key there is not');
select is(tests.answer('a', 2), 'changed', 'another copy than the one it shows');
select is(tests.answer('a', 1, 'change') ~ '^23514', true, 'what has to change is said');
select is(tests.answer('a', 1, 'change', E'\n ') ~ '^23514', true, 'and not with nothing');
select is(tests.answer('a', 1, 'perhaps') ~ '^23514', true, 'two verdicts');
select is(tests.answer('a', 1, 'ok', null, ' ') ~ '^23514', true, 'a name');
select is(tests.answer('a', 1, 'ok', null, repeat('x', 81)) ~ '^23514', true, 'of eighty characters');
select is(tests.answer('a', 1, 'ok', repeat('x', 2001)) ~ '^23514', true, 'a comment of two thousand');
select is_empty('select 1 from cms.shared_preview_answers', 'and nothing of these is stored');
select is(tests.answer('a', 1, 'change', repeat('ð', 2000), repeat('ð', 80)), 'answered', 'as long as it may be');
select tests.save('c571', 'second');
select tests.act_as(tests.persona('editor_labak'));
select api.update_shared_preview(tests.entry('c571'), tests.version('c571'));
select tests.act_as_owner();
select is(tests.answer('a', 1), 'changed', 'an answer to the copy that was');
select is(tests.answer('a', 2), 'answered', 'and to the one that is');
select results_eq($$ select copy, draft_version = tests.version('c571') from cms.shared_preview_answers order by copy $$, $$ values (1, false), (2, true) $$, 'each says what was answered');
select is(array_agg(tests.answer('a', 2)), array_fill('answered'::text, array[18]), 'up to the twentieth') from generate_series(1, 18);
select is(tests.answer('a', 2), 'full', 'and no further');
select is((select count(*)::int from cms.shared_preview_answers), 20, 'twenty');
select is(tests.share('c572', 'b'), 'shared', 'another link');
select is(tests.answer('b', 1), 'answered', 'has its own twenty');

select tests.act_as(tests.persona('editor_demo'));
select is_empty('select 1 from api.preview_answer_list', 'another tenant''s editor reads none');
select tests.act_as_owner();
create temporary table one on commit drop as select id from cms.shared_preview_answers where entry_id = tests.entry('c572');
grant select on one to authenticated;
select tests.act_as(tests.persona('editor_demo'));
select is(api.remove_preview_answer((select id from one)), false, 'and removes none');
select tests.act_as(tests.persona('outsider'));
select is(tests.outcome($$ update cms.shared_preview_answers set comment = 'x' $$) ~ '^42501', true, 'no editor changes one');
select is(tests.outcome($$ insert into cms.shared_preview_answers (name) values ('x') $$) ~ '^42501', true, 'or writes one');
select is(api.remove_preview_answer((select id from one)), true, 'any editor of the tenant removes one');
select is(api.remove_preview_answer((select id from one)), false, 'once');
select results_eq($$ select count(*)::int from api.shared_preview_list where entry_id = tests.entry('c572') $$, $$ values (1) $$, 'an open link without answers stays open');
select tests.act_as_owner();
select is(tests.answer('b', 1), 'answered', 'it can be answered again');
select tests.act_as(tests.persona('outsider'));
select api.close_shared_preview(tests.entry('c572'));
select tests.act_as_owner();
select is((select count(*)::int from cms.shared_previews where entry_id = tests.entry('c572')), 1, 'closed, it is kept for its answer');
select tests.act_as(tests.persona('outsider'));
select is(api.remove_preview_answer((select id from api.preview_answer_list where entry_id = tests.entry('c572'))), true, 'and when that is removed');
select tests.act_as_owner();
select is_empty($$ select 1 from cms.shared_previews where entry_id = tests.entry('c572') $$, 'the link goes with it');
rollback to made;

-- ---------------------------------------------------------------------------
-- 7. The sweep.
select tests.share('c571', 'a');
select tests.share('c572', 'b');
select tests.answer('b', 1);
select tests.pass('1 day');
select tests.share('c573', 'c');
select tests.act_as_service();
select is(api.worker_end_shared_previews(), 0, 'none is over');
select tests.act_as_owner();
select tests.pass('6 days');
update cms.tenants set status = 'suspended' where slug = 'labak';
select tests.act_as_service();
select is(api.worker_end_shared_previews(1), 1, 'no more at once than it is told');
select is(api.worker_end_shared_previews(), 1, 'and the other, a suspended tenant''s too');
select is(api.worker_end_shared_previews(), 0, 'and no more');
select tests.act_as_owner();
select results_eq($$ select entry_id, data is null and files is null from cms.shared_previews order by entry_id $$,
  $$ values (tests.entry('c572'), true), (tests.entry('c573'), false) $$, 'the one with no answer is gone, the answered has no copy, and the third is open');
rollback to made;

-- ---------------------------------------------------------------------------
-- 8. The mail.
create function tests.due() returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  perform tests.act_as_service();
  select count(*)::int into n from api.editor_mail_answers_due(pg_catalog.now(), 20);
  perform tests.act_as_owner();
  return n;
end $$;
create function tests.claim() returns jsonb language plpgsql set search_path = '' as $$
declare v jsonb;
begin
  perform tests.act_as_service();
  v := api.editor_mail_claim('preview_answer', (select a.id from cms.shared_preview_answers a), pg_catalog.now());
  perform tests.act_as_owner();
  return v;
end $$;
select tests.share('c571', 'a');
select tests.answer('a', 1, 'change', 'Leyndarmál', 'Jóna');
select is(tests.due(), 0, 'the mail switch is off: none');
select is(tests.claim() ->> 'result', 'feature_off', 'nor at the claim');
insert into cms.feature_switches (feature, tenant_id) values ('publish_mail', tests.tenant('labak'));
savepoint mail;
select is(tests.due(), 1, 'one is due');
create temporary table claimed on commit drop as select tests.claim() as c;
select results_eq($$ select c ->> 'result', c ->> 'user_id', c ->> 'entry_id', c ->> 'entry_type', c ->> 'entry_title' from claimed $$,
  $$ values ('claimed', tests.persona('editor_labak')::text, tests.entry('c571')::text, 'news', 'Titill') $$, 'for the maker, about the entry by the draft''s title');
select ok((select c::text from claimed) !~ 'Leyndarmál|Jóna', 'with nothing of what the reader typed');
select is(tests.claim() ->> 'result', 'duplicate', 'once');
select is(tests.due(), 0, 'and due no more');
select is(tests.answer('a', 1), 'answered', 'another answer');
select is(tests.due(), 1, 'is another mail');
rollback to mail;
select tests.act_as(tests.persona('editor_labak'));
select api.close_shared_preview(tests.entry('c571'));
select tests.act_as_owner();
select is(tests.due(), 1, 'closing the link does not unsay the answer');
rollback to mail;
select tests.pass('190 minutes');
select is(tests.due(), 0, 'not one of long ago');
rollback to mail;
delete from cms.memberships where user_id = tests.persona('editor_labak');
select is(tests.due(), 0, 'nor to somebody without access');
select is(tests.claim() ->> 'result', 'not_member', 'at the claim either');
rollback to mail;
update cms.entries set archived_at = now() where id = tests.entry('c571');
select is(tests.due(), 0, 'nor of an entry in the trash');
rollback to mail;
update cms.tenants set status = 'suspended' where slug = 'labak';
select is(tests.due(), 0, 'nor in a suspended tenant');

select * from finish();
rollback;
