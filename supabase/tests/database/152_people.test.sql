-- supabase/tests/database/152_people.test.sql
-- People working together (20270101100000_people.sql; decision 117; spec §4.3 to §4.6, §8.3).
--   1. The catalog: grants, policies, views and grantees. Nothing that answers when a person was here, or what
--      they opened, for anybody but themselves.
--   2. Notes: who reads, adds, changes and removes; the author and times are the database's; the limits.
--   3. „Allt rétt“: the latest only, by whom and when.
--   4. Presence: who is answered, for how long, never Litljómi's account, and the sweep.
--   5. A visit: when one begins, goes on and ends, and that another editor's can't be read or written.
--   6. „Changed since your last visit“, against a model written apart, over random sequences of events.
--   7. What goes with an entry, and what goes with a membership.
--
-- now() is one time throughout a transaction, so time passes by tests.pass(): everything stored moves back.
--
-- Fixtures (owner context): labak has three editors, A (editor_labak), B (outsider, given a membership here) and
-- L (platform_admin, given one, Litljómi's marked account). Entries c521 to c524 are labak's, c529 demo's.
begin;
\ir _helpers.sql
select plan(95);

select tests.seed();
insert into cms.memberships (tenant_id, user_id) values
  (tests.tenant('labak'), tests.persona('outsider')), (tests.tenant('labak'), tests.persona('platform_admin'));
insert into cms.entries (id, tenant_id, type, created_by)
select tests.entry(k), tests.tenant('labak'), 'news', tests.persona('editor_labak') from unnest(array['c521', 'c522', 'c523', 'c524']) k;
insert into cms.entries (id, tenant_id, type, created_by) values (tests.entry('c529'), tests.tenant('demo'), 'news', tests.persona('editor_demo'));
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by, updated_at)
select e.id, e.tenant_id, 1, '{"title": "x"}', 'x', e.created_by, now() - interval '30 days' from cms.entries e;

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
grant execute on function tests.outcome(text) to anon, authenticated, service_role;

create function tests.act_as_litljomi(p_mark jsonb default 'true') returns void
language plpgsql
set search_path = ''
as $$
begin
  set local role authenticated;
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', tests.persona('platform_admin'),
    'role', 'authenticated', 'aal', 'aal1', 'app_metadata', pg_catalog.jsonb_build_object('litljomi_account', p_mark))::text, true);
end;
$$;
grant execute on function tests.act_as_litljomi(jsonb) to anon, authenticated, service_role;

-- Time passes. Owner context.
create function tests.pass(p_time interval) returns void
language plpgsql
set search_path = ''
as $$
begin
  alter table cms.drafts disable trigger user;
  update cms.drafts set updated_at = updated_at - p_time;
  update cms.editor_visits set since = since - p_time, last_at = last_at - p_time;
  update cms.entry_presence set seen_at = seen_at - p_time;
  update cms.presence_windows set began_at = began_at - p_time;
  alter table cms.drafts enable trigger user;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. The catalog.
create temporary table people (t text) on commit drop;
insert into people values ('entry_notes'), ('type_confirmations'), ('entry_presence'), ('presence_windows'), ('editor_visits'), ('editor_seen');
grant select on people to authenticated, service_role;

select set_eq($$ select t, priv from people, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) priv
     where has_table_privilege('authenticated', 'cms.' || t, priv) $$,
  $$ values ('entry_notes', 'SELECT'), ('entry_notes', 'DELETE'), ('type_confirmations', 'SELECT'), ('entry_presence', 'SELECT'),
            ('entry_presence', 'DELETE'), ('presence_windows', 'SELECT'), ('editor_visits', 'SELECT'), ('editor_seen', 'SELECT'), ('editor_seen', 'DELETE') $$,
  'authenticated: the table-level grants');
select set_eq($$ select t, col, priv from people, tests.column_privs('authenticated', ('cms.' || t)::regclass) $$,
  $$ values ('entry_notes', 'tenant_id', 'INSERT'), ('entry_notes', 'entry_id', 'INSERT'), ('entry_notes', 'field', 'INSERT'),
            ('entry_notes', 'text', 'INSERT'), ('entry_notes', 'remind_on', 'INSERT'),
            ('entry_notes', 'text', 'UPDATE'), ('entry_notes', 'remind_on', 'UPDATE'), ('entry_notes', 'written_at', 'UPDATE'),
            ('type_confirmations', 'tenant_id', 'INSERT'), ('type_confirmations', 'type', 'INSERT'),
            ('type_confirmations', 'confirmed_by', 'UPDATE'), ('type_confirmations', 'confirmed_at', 'UPDATE'),
            ('entry_presence', 'tenant_id', 'INSERT'), ('entry_presence', 'entry_id', 'INSERT'), ('entry_presence', 'seen_at', 'UPDATE'),
            ('editor_visits', 'tenant_id', 'INSERT'), ('editor_visits', 'since', 'UPDATE'), ('editor_visits', 'last_at', 'UPDATE'),
            ('presence_windows', 'tenant_id', 'INSERT'), ('presence_windows', 'asked', 'INSERT'),
            ('presence_windows', 'began_at', 'UPDATE'), ('presence_windows', 'asked', 'UPDATE'),
            ('editor_seen', 'tenant_id', 'INSERT'), ('editor_seen', 'entry_id', 'INSERT'), ('editor_seen', 'draft_version', 'INSERT'),
            ('editor_seen', 'draft_version', 'UPDATE') $$,
  'authenticated: the column grants, never an account, an author or a time of making');
select set_eq($$ select t, a.attname::text from people, pg_catalog.pg_attribute a
     where a.attrelid = ('cms.' || t)::regclass and a.attnum > 0 and not a.attisdropped
       and has_column_privilege('service_role', a.attrelid, a.attnum, 'SELECT, INSERT, UPDATE') $$,
  $$ values ('entry_presence', 'seen_at'), ('presence_windows', 'began_at') $$, 'service_role reads two columns of the six: the times that find what is over, not whose or of what');
select set_eq($$ select t, priv from people, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) priv
     where has_table_privilege('service_role', 'cms.' || t, priv) $$, $$ values ('entry_presence', 'DELETE'), ('presence_windows', 'DELETE') $$,
  'and may delete those, and nothing else');
select is_empty($$ select p.tablename, p.policyname from pg_catalog.pg_policies p join people on p.tablename = t
     where p.schemaname = 'cms' and (p.roles <> array['authenticated']::name[] or concat(p.qual, p.with_check) ilike '%platform_admins%') $$,
  'no policy for another role, and none for the console');
select set_eq($$ select p.tablename::text, p.policyname::text, p.cmd from pg_catalog.pg_policies p join people on p.tablename = t where p.schemaname = 'cms' $$,
  $$ values ('entry_notes', 'entry_notes_select_member', 'SELECT'), ('entry_notes', 'entry_notes_insert_member', 'INSERT'),
            ('entry_notes', 'entry_notes_delete_member', 'DELETE'), ('entry_notes', 'entry_notes_update_author', 'UPDATE'),
            ('type_confirmations', 'type_confirmations_select_member', 'SELECT'), ('type_confirmations', 'type_confirmations_insert_member', 'INSERT'),
            ('type_confirmations', 'type_confirmations_update_member', 'UPDATE'),
            ('entry_presence', 'entry_presence_select_member', 'SELECT'), ('entry_presence', 'entry_presence_insert_own', 'INSERT'),
            ('entry_presence', 'entry_presence_update_own', 'UPDATE'), ('entry_presence', 'entry_presence_delete_own', 'DELETE'),
            ('presence_windows', 'presence_windows_own', 'ALL'), ('editor_visits', 'editor_visits_own', 'ALL'), ('editor_seen', 'editor_seen_own', 'ALL') $$, 'the policies');
-- Decision 117.3: what could show a colleague's activity has no way out but these.
select set_eq($$ select distinct v.relname::text as view_name, t.relname::text as table_name from pg_catalog.pg_depend d
     join pg_catalog.pg_rewrite r on r.oid = d.objid join pg_catalog.pg_class v on v.oid = r.ev_class
     join pg_catalog.pg_namespace n on n.oid = v.relnamespace
     join pg_catalog.pg_class t on t.oid = d.refobjid join people on people.t = t.relname
     where d.classid = 'pg_rewrite'::regclass and v.relkind in ('v', 'm') $$,
  $$ values ('entry_note_list', 'entry_notes'), ('type_confirmation_list', 'type_confirmations') $$,
  'of the six only notes and confirmations are in a view: not presence, what was asked, a visit or what was seen');
select set_eq($$ select p.proname::text from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('api', 'cms', 'private') and p.prosrc ~ '(entry_presence|presence_windows|editor_visits|editor_seen)' $$,
  $$ values ('open_entry'), ('close_entry'), ('note_visit'), ('changes_since_visit'), ('worker_delete_stale_presence'), ('worker_delete_ended_presence_windows') $$,
  'and only these functions touch presence, visits and what was seen');
select set_eq($$ select p.proname::text from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('api', 'cms', 'private') and p.prosrc like '%presence_windows%' $$,
  $$ values ('open_entry'), ('worker_delete_ended_presence_windows') $$, 'what an editor just asked about: by the function that counts it and the one that deletes it');
select is_empty($$ select tgname from pg_catalog.pg_trigger join people on tgrelid = ('cms.' || t)::regclass
     where not tgisinternal and tgfoid not in ('private.force_actor()'::regprocedure, 'private.check_actor()'::regprocedure) $$,
  'no trigger writes any of it to the audit log or the activity record');
select is((select array_agg(a.attname::text order by a.attnum) from pg_catalog.pg_attribute a where a.attrelid = 'api.entry_note_list'::regclass and a.attnum > 0),
  array['id', 'tenant_id', 'entry_id', 'field', 'text', 'remind_on', 'author_id', 'written_on', 'place'], 'entry_note_list: the day it was written, never the time');
select is((select format_type(a.atttypid, a.atttypmod) from pg_catalog.pg_attribute a where a.attrelid = 'api.type_confirmation_list'::regclass and a.attname = 'confirmed_on'), 'date', 'and so of a confirmation');
select set_eq($$ select p.proname::text, r from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace,
       unnest(array['anon', 'authenticated', 'service_role']) r
     where n.nspname = 'api' and has_function_privilege(r, p.oid, 'execute')
       and p.proname in ('add_entry_note', 'change_entry_note', 'remove_entry_note', 'confirm_type', 'note_visit', 'changes_since_visit',
                         'open_entry', 'close_entry', 'worker_delete_stale_presence', 'worker_delete_ended_presence_windows') $$,
  $$ values ('add_entry_note', 'authenticated'), ('change_entry_note', 'authenticated'), ('remove_entry_note', 'authenticated'),
            ('confirm_type', 'authenticated'), ('note_visit', 'authenticated'), ('changes_since_visit', 'authenticated'),
            ('open_entry', 'authenticated'), ('close_entry', 'authenticated'), ('worker_delete_stale_presence', 'service_role'),
            ('worker_delete_ended_presence_windows', 'service_role') $$, 'who may call them');

-- ---------------------------------------------------------------------------
-- 2. Notes.
create temporary table made (name text primary key, id uuid) on commit drop;
grant select, insert on made to authenticated;

select tests.act_as(tests.persona('editor_labak'));
insert into made select 'field', api.add_entry_note(tests.entry('c521'), 'price', 'Athuga gjaldið eftir aðalfund', '2027-04-01');
insert into made select 'entry', api.add_entry_note(tests.entry('c521'), null, 'Bíður eftir mynd', null);
select results_eq($$ select field, text, remind_on, author_id, written_on = current_date, place from api.entry_note_list order by field nulls last $$,
  $$ values ('price', 'Athuga gjaldið eftir aðalfund', '2027-04-01'::date, tests.persona('editor_labak'), true, (select place from api.entry_note_list where field = 'price')),
            (null, 'Bíður eftir mynd', null::date, tests.persona('editor_labak'), true, (select 3 - place from api.entry_note_list where field = 'price')) $$,
  'a note on a field with a date, and one on the entry, by their author');
select is(tests.outcome($$ insert into cms.entry_notes (tenant_id, entry_id, text, author_id) values (tests.tenant('labak'), tests.entry('c521'), 'x', tests.persona('outsider')) $$),
  '42501 permission denied for table entry_notes', 'nobody writes a note in another''s name');
select is(tests.outcome($$ select api.add_entry_note(tests.entry('c529'), null, 'x', null) $$), 'P0001 not_found', 'nor on another tenant''s entry');
select is(tests.outcome($$ insert into cms.entry_notes (tenant_id, entry_id, text) values (tests.tenant('demo'), tests.entry('c529'), 'x') $$),
  '42501 new row violates row-level security policy for table "entry_notes"', 'by the table neither');
select matches(tests.outcome($$ select api.add_entry_note(tests.entry('c521'), null, E' \n\t ', null) $$), '^23514 .*entry_notes_text_length', 'an empty note is refused');
select matches(tests.outcome($$ select api.add_entry_note(tests.entry('c521'), null, repeat('á', 1001), null) $$), '^23514 .*entry_notes_text_length', 'one of 1,001 characters is');
select is(tests.outcome($$ select api.add_entry_note(tests.entry('c522'), null, repeat('á', 1000), null) $$), 'ok', 'one of 1,000 is not');
select matches(tests.outcome($$ select api.add_entry_note(tests.entry('c521'), 'a.b', 'x', null) $$), '^23514 .*entry_notes_field_shape', 'a field is a key, not a path');

select tests.act_as(tests.persona('outsider'));
select is((select count(*)::int from api.entry_note_list), 3, 'a colleague reads them');
select is(tests.outcome(format('select api.change_entry_note(%L, %L, null)', id, 'Annað')), 'P0001 not_found', 'but can''t change one') from made where name = 'field';
select is(tests.outcome(format('update cms.entry_notes set text = %L where id = %L', 'Annað', id)), 'ok', 'an UPDATE of the table') from made where name = 'field';
select is((select text from api.entry_note_list where field = 'price'), 'Athuga gjaldið eftir aðalfund', 'changes nothing');
select is(api.remove_entry_note(id), true, 'and can remove one') from made where name = 'field';
select is(api.remove_entry_note(id), false, 'which is no error when it is gone') from made where name = 'field';

select tests.act_as(tests.persona('editor_labak'));
select tests.act_as_owner();
update cms.entry_notes set written_at = now() - interval '100 days';
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome(format('select api.change_entry_note(%L, %L, %L)', id, 'Myndin kom', '2027-02-01')), 'ok', 'its author changes one') from made where name = 'entry';
select results_eq($$ select text, remind_on, written_on = current_date from api.entry_note_list where entry_id = tests.entry('c521') $$,
  $$ values ('Myndin kom', '2027-02-01'::date, true) $$, 'and the change shows, with the day of the change');

select tests.act_as(tests.persona('editor_demo'));
select is((select count(*)::int from api.entry_note_list), 0, 'another tenant''s editor reads none');
select is(api.remove_entry_note(id), false, 'and removes none') from made where name = 'entry';
-- The view joins cms.entries, whose own policy hides the rows, so the table's policies are asked by themselves.
select is((select count(*)::int from cms.entry_notes), 0, 'nor by the table, where the notes'' own policy answers');
with gone as (delete from cms.entry_notes where true returning 1) select is((select count(*)::int from gone), 0, 'and deletes none there');
select tests.act_as(tests.persona('revoked'));
select is((select count(*)::int from api.entry_note_list), 0, 'nor does a former member');
select is((select count(*)::int from cms.entry_notes), 0, 'by the table neither');
select tests.act_as_owner();
select is((select count(*)::int from cms.entry_notes), 2, 'while the notes are there');
select set_eq($$ select tablename::text, cmd from pg_catalog.pg_policies where schemaname = 'cms' and policyname in
     ('entry_notes_select_member', 'entry_notes_delete_member', 'type_confirmations_select_member', 'entry_presence_select_member')
     and regexp_replace(qual, '\s+', ' ', 'g') = format('(EXISTS ( SELECT 1 FROM cms.memberships m WHERE ((m.tenant_id = %s.tenant_id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))', tablename) $$,
  $$ values ('entry_notes', 'SELECT'), ('entry_notes', 'DELETE'), ('type_confirmations', 'SELECT'), ('entry_presence', 'SELECT') $$,
  'the policies that let a colleague in say membership of the tenant, and nothing more');
insert into cms.entry_notes (tenant_id, entry_id, text, author_id) select tests.tenant('labak'), tests.entry('c523'), 'x', tests.persona('editor_labak') from generate_series(1, 99);
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome($$ select api.add_entry_note(tests.entry('c523'), null, 'x', null) $$), 'ok', 'an entry holds 100 notes');
select is(tests.outcome($$ select api.add_entry_note(tests.entry('c523'), null, 'x', null) $$), 'P0001 too_many_notes', 'and no more');
select is((select array_agg(place order by place) from api.entry_note_list where entry_id = tests.entry('c523')), (select array_agg(n) from generate_series(1, 100) n), 'each with its place');
select tests.act_as_owner();
delete from cms.entry_notes where entry_id = tests.entry('c523');

select tests.act_as_owner();
update cms.entries set archived_at = now() where id = tests.entry('c521');
select tests.act_as(tests.persona('editor_labak'));
select is((select count(*)::int from api.entry_note_list where entry_id = tests.entry('c521')), 0, 'the notes of an entry in the trash are not listed');
select tests.act_as_owner();
update cms.entries set archived_at = null where id = tests.entry('c521');
select is((select count(*)::int from api.entry_note_list where entry_id = tests.entry('c521')), 1, 'and are there when it comes back');

-- ---------------------------------------------------------------------------
-- 3. „Allt rétt“.
-- It publishes nothing (decision 117.11): every other table of the schema is as it was, rows counted and hashed before and after.
create function tests.rows_elsewhere() returns text
language plpgsql
set search_path = ''
as $$
declare
  t text; n bigint; h numeric; answer text := '';
begin
  for t in select c.oid::regclass::text from pg_catalog.pg_class c where c.relnamespace = 'cms'::regnamespace and c.relkind = 'r' and c.relname <> 'type_confirmations' order by 1 loop
    -- Not by xmin: a row written after a savepoint carries the subtransaction's id.
    execute 'select pg_catalog.count(*), coalesce(sum(pg_catalog.hashtextextended(x::text, 0)), 0) from ' || t || ' x' into n, h;
    answer := answer || t || '=' || n || ':' || h || ' ';
  end loop;
  return answer;
end;
$$;
create temporary table before_confirming on commit drop as select tests.rows_elsewhere() as counts;
select tests.act_as(tests.persona('editor_labak'));
select is(api.confirm_type(tests.tenant('labak'), 'news'), current_date, 'confirmed');
select tests.act_as_owner();
update cms.type_confirmations set confirmed_at = now() - interval '300 days';
select tests.act_as(tests.persona('outsider'));
select is(api.confirm_type(tests.tenant('labak'), 'news'), current_date, 'and again by another');
select results_eq($$ select type, confirmed_by, confirmed_on = current_date from api.type_confirmation_list $$,
  $$ values ('news', tests.persona('outsider'), true) $$, 'one row: who was the last, and when');
select tests.act_as_owner();
select is(tests.rows_elsewhere(), (select counts from before_confirming), 'and nothing else was written: no request, no release, no line in a log');
select tests.act_as(tests.persona('outsider'));
select is(tests.outcome($$ select api.confirm_type(tests.tenant('demo'), 'news') $$), 'P0001 not_found', 'not in another''s tenant');
select is(tests.outcome($$ select api.confirm_type(tests.tenant('labak'), 'anything') $$), 'P0001 not_found', 'nor for a type the tenant has nothing of');
select matches(tests.outcome($$ update cms.type_confirmations set confirmed_by = tests.persona('editor_labak') $$), '^ok$', 'a confirmation written in another''s name');
select is((select confirmed_by from api.type_confirmation_list), tests.persona('outsider'), 'is the writer''s own');
select tests.act_as(tests.persona('editor_demo'));
select is((select count(*)::int from api.type_confirmation_list), 0, 'another tenant''s editor sees none');

-- ---------------------------------------------------------------------------
-- 4. Presence.
select tests.act_as(tests.persona('editor_labak'));
select is(api.open_entry(tests.entry('c521'), 1), '{}'::uuid[], 'alone in the entry');
select tests.act_as(tests.persona('outsider'));
select is(api.open_entry(tests.entry('c521'), 1), array[tests.persona('editor_labak')], 'the second is told of the first');
select is(api.open_entry(tests.entry('c522'), 1), '{}'::uuid[], 'and in another entry of nobody');
select tests.act_as(tests.persona('editor_demo'));
select is((select count(*)::int from cms.entry_presence), 0, 'another tenant''s editor reads none, by the table''s own policy');
select tests.act_as(tests.persona('revoked'));
select is((select count(*)::int from cms.entry_presence), 0, 'nor does a former member');
select tests.act_as_litljomi();
select is(cardinality(api.open_entry(tests.entry('c521'), 1)), 2, 'Litljómi''s account is told of both');
select tests.act_as_owner();
select is_empty($$ select 1 from cms.entry_presence where user_id = tests.persona('platform_admin') $$, 'and is never stored as having one open');
select tests.act_as_litljomi('"true"');
select is(cardinality(api.open_entry(tests.entry('c523'), 1)), 0, 'the mark is exactly true');
select tests.act_as_owner();
select is((select count(*)::int from cms.entry_presence where user_id = tests.persona('platform_admin')), 1, 'anything else counts as a client''s editor, as in the app');
delete from cms.entry_presence where user_id = tests.persona('platform_admin');
select tests.act_as(tests.persona('editor_labak'));
select is(api.open_entry(tests.entry('c521'), 1), array[tests.persona('outsider')], 'the first learns of the second at the next sign');
select is(tests.outcome($$ select api.open_entry(tests.entry('c529'), 1) $$), 'P0001 not_found', 'another tenant''s entry is not_found');
select api.open_entry(tests.entry('c523'), 1);
select is(tests.outcome($$ select api.close_entry(tests.entry('c521')) $$), 'ok', 'the first leaves');
select is((select array_agg(entry_id) from cms.entry_presence where user_id = tests.persona('editor_labak')), array[tests.entry('c523')], 'that entry, and not the other one they have open');
select api.close_entry(tests.entry('c523'));
select tests.act_as(tests.persona('outsider'));
select is(api.open_entry(tests.entry('c521'), 1), '{}'::uuid[], 'and is no longer named; leaving took nobody else''s');
select tests.act_as_owner();
select tests.pass('89 seconds');
select tests.act_as(tests.persona('editor_labak'));
select is(api.open_entry(tests.entry('c521'), 1), array[tests.persona('outsider')], 'a sign 89 seconds old counts');
select tests.act_as_owner();
select tests.pass('2 seconds');
select tests.act_as(tests.persona('editor_labak'));
select is(api.open_entry(tests.entry('c521'), 1), '{}'::uuid[], 'one of 91 doesn''t');
select tests.act_as_owner();
select tests.pass('4 minutes');
select tests.act_as_service();
select is(api.worker_delete_stale_presence(), 2, 'the sweep deletes what is older than five minutes (the second''s two)');
select is(tests.outcome('select user_id from cms.entry_presence'), '42501 permission denied for table entry_presence', 'and can''t read whose any is');
select tests.act_as_owner();
select is((select array_agg(user_id) from cms.entry_presence), array[tests.persona('editor_labak')], 'the one of four minutes stays');

-- Nobody can go over the site to see who is where (decision 117.3), not even on a small one: 21 more entries, the first editor in
-- each, and a colleague and Litljómi's account asking about them all, leaving each at once.
insert into cms.entries (id, tenant_id, type, created_by)
select ('00000000-0000-4000-8000-0000000a' || lpad(n::text, 4, '0'))::uuid, tests.tenant('labak'), 'news', tests.persona('editor_labak') from generate_series(1, 21) n;
insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by, updated_at)
select e.id, e.tenant_id, 1, '{"title": "x"}', 'x', e.created_by, now() - interval '30 days' from cms.entries e where e.id::text like '%-0000000a%';
delete from cms.entry_presence;
delete from cms.presence_windows;
insert into cms.entry_presence (tenant_id, user_id, entry_id) select tenant_id, tests.persona('editor_labak'), id from cms.entries where id::text like '%-0000000a%';
create function tests.scan() returns int
language plpgsql
set search_path = ''
as $$
declare
  k int; v_id uuid; found_in int := 0;
begin
  for k in 1..21 loop
    v_id := ('00000000-0000-4000-8000-0000000a' || pg_catalog.lpad(k::text, 4, '0'))::uuid;
    found_in := found_in + pg_catalog.cardinality(api.open_entry(v_id, 1));
    perform api.close_entry(v_id);
  end loop;
  return found_in;
end;
$$;
grant execute on function tests.scan() to authenticated;
select tests.act_as(tests.persona('outsider'));
select is(tests.scan(), 10, 'a scan of 21 entries is answered for 10');
select is(tests.scan(), 10, 'and again only for the same 10');
select tests.act_as_litljomi();
select is(tests.scan(), 10, 'Litljómi''s account no more than a colleague');
select tests.act_as_owner();
select is((select array_agg(pg_catalog.cardinality(asked)) from cms.presence_windows), array[10, 10], 'ten ids each are kept, and no more');
update cms.presence_windows set began_at = now() - interval '9 minutes 59 seconds';
select tests.act_as_service();
select is(api.worker_delete_ended_presence_windows(), 0, 'the sweep leaves a window that still counts');
select is(tests.outcome('select asked from cms.presence_windows'), '42501 permission denied for table presence_windows', 'and can''t read what was asked');
select is(tests.outcome('select user_id from cms.presence_windows'), '42501 permission denied for table presence_windows', 'or by whom');
select tests.act_as(tests.persona('outsider'));
select is(api.open_entry('00000000-0000-4000-8000-0000000a0021', 1), '{}'::uuid[], 'nor within ten minutes');
select tests.act_as_owner();
update cms.presence_windows set began_at = now() - interval '10 minutes';
select tests.act_as(tests.persona('outsider'));
select is(api.open_entry('00000000-0000-4000-8000-0000000a0021', 1), array[tests.persona('editor_labak')], 'after them it answers again');
select is((select array_agg(asked) from cms.presence_windows), array[array['00000000-0000-4000-8000-0000000a0021']::uuid[]]::uuid[], 'a new window has written over the last, and an editor sees their own alone');
select tests.act_as_owner();
-- The window is no history (Einar, 2026-12-30): it goes with its ten minutes, though the editor never comes back.
update cms.presence_windows set began_at = now() - interval '10 minutes' where user_id = tests.persona('outsider');
select tests.act_as_service();
select is(api.worker_delete_ended_presence_windows(), 2, 'the sweep deletes the windows that are over, nobody having come back');
select tests.act_as_owner();
select is((select count(*)::int from cms.presence_windows), 0, 'and nothing of what was asked is left');
delete from cms.entries where id::text like '%-0000000a%';

-- ---------------------------------------------------------------------------
-- 5. A visit.
delete from cms.editor_visits;
delete from cms.editor_seen;
select tests.act_as(tests.persona('editor_labak'));
select is((select count(*)::int from api.changes_since_visit(tests.tenant('labak'))), 0, 'with no visit yet nothing is new');
select is(tests.outcome($$ select api.note_visit(tests.tenant('demo')) $$), 'P0001 not_found', 'no visit to another''s tenant');
select api.note_visit(tests.tenant('labak'));
select api.open_entry(tests.entry('c522'), 99);
select results_eq('select draft_version from cms.editor_seen', $$ values (1) $$, 'a version that isn''t there yet is not seen ahead of time');
select tests.act_as(tests.persona('outsider'));
select is((select count(*)::int from cms.editor_visits) + (select count(*)::int from cms.editor_seen), 0, 'a colleague can''t read a visit, or what was seen in it');
select is(tests.outcome($$ update cms.editor_visits set since = now() - interval '1 year' $$), 'ok', 'nor reach one to change it');
select tests.act_as_litljomi();
select is((select count(*)::int from cms.editor_visits) + (select count(*)::int from cms.editor_seen), 0, 'and neither can Litljómi''s account');
select tests.act_as_owner();
select tests.pass('5 hours 59 minutes');
select tests.act_as(tests.persona('editor_labak'));
select api.note_visit(tests.tenant('labak'));
select results_eq($$ select now() - since, now() - last_at from cms.editor_visits $$, $$ values (interval '5 hours 59 minutes', interval '0') $$, 'within six hours the visit goes on');
select tests.act_as_owner();
select tests.pass('6 hours 1 minute');
select tests.act_as(tests.persona('editor_labak'));
select api.note_visit(tests.tenant('labak'));
select results_eq($$ select now() - since, now() - last_at from cms.editor_visits $$, $$ values (interval '6 hours 1 minute', interval '0') $$, 'after them the next begins, from the last sign');
select is((select count(*)::int from cms.editor_seen), 0, 'and what the last one saw is deleted');
select tests.act_as_owner();

-- ---------------------------------------------------------------------------
-- 6. The rule, against a model of it written apart, over random events: saves by A, by B and by nobody (the
-- CLI), A opening an entry, A's signs, the trash and back, and time passing. After each, A's list is what the
-- model says, both before and after the visit's first sign is noted.
create function tests.random_visits(p_rounds int, p_steps int) returns text
language plpgsql
set search_path = ''
as $$
declare
  a constant uuid := tests.persona('editor_labak');
  b constant uuid := tests.persona('outsider');
  keys constant text[] := array['c521', 'c522', 'c523', 'c524'];
  -- The model's clock counts minutes; A's visit, and each entry's last save, saver, version, seen version, trash.
  clock int; v_since int; v_last int; saved int[]; saver text[]; ver int[]; seen int[]; trashed boolean[];
  i int; event int; minutes int; expected text; got text; story text; shown int := 0;
begin
  for round in 1..p_rounds loop
    perform tests.act_as_owner();
    delete from cms.editor_visits; delete from cms.editor_seen; delete from cms.entry_presence;
    update cms.entries set archived_at = null where tenant_id = tests.tenant('labak');
    alter table cms.drafts disable trigger user;
    update cms.drafts set version = 1, updated_by = a, updated_at = pg_catalog.now() - interval '1 year' where tenant_id = tests.tenant('labak');
    alter table cms.drafts enable trigger user;
    clock := 0; v_since := null; v_last := null; story := '';
    saved := array[-500000, -500000, -500000, -500000]; saver := array['a', 'a', 'a', 'a']; ver := array[1, 1, 1, 1];
    seen := array[0, 0, 0, 0]; trashed := array[false, false, false, false];
    for step in 1..p_steps loop
      i := 1 + pg_catalog.floor(pg_catalog.random() * 4)::int;
      event := pg_catalog.floor(pg_catalog.random() * 10)::int;
      story := story || ' ' || event || ':' || i;
      if event <= 3 and not trashed[i] then
        -- A save: by B (0, 1), by A (2) or by the CLI (3).
        if event = 3 then perform tests.act_as_owner(); else perform tests.act_as(case when event = 2 then a else b end); end if;
        if event = 3 then
          update cms.drafts set data = pg_catalog.jsonb_build_object('title', story), updated_by = null, updated_at = pg_catalog.now() where entry_id = tests.entry(keys[i]);
        else
          perform api.save_draft(tests.entry(keys[i]), ver[i], pg_catalog.jsonb_build_object('title', story), 1, 'x', null, null);
        end if;
        ver[i] := ver[i] + 1; saved[i] := clock; saver[i] := case event when 3 then null when 2 then 'a' else 'b' end;
      elsif event in (4, 5) and not trashed[i] or event = 6 then
        -- A opens the entry, or is elsewhere in the CMS (6). Either is a sign.
        if v_last is null then v_since := clock; v_last := clock;
        elsif clock - v_last > 360 then v_since := v_last; v_last := clock; seen := array[0, 0, 0, 0];
        elsif clock - v_last > 1 then v_last := clock; end if;
        perform tests.act_as(a);
        if event = 6 then perform api.note_visit(tests.tenant('labak'));
        else perform api.open_entry(tests.entry(keys[i]), ver[i]); seen[i] := ver[i]; end if;
      elsif event = 7 then
        trashed[i] := not trashed[i];
        perform tests.act_as_owner();
        update cms.entries set archived_at = case when trashed[i] then pg_catalog.now() end where id = tests.entry(keys[i]);
      elsif event >= 8 then
        minutes := (array[1, 2, 45, 359, 361, 3000])[1 + pg_catalog.floor(pg_catalog.random() * 6)::int];
        story := story || '+' || minutes;
        clock := clock + minutes;
        perform tests.act_as_owner();
        perform tests.pass(pg_catalog.make_interval(mins => minutes));
      end if;

      select coalesce(pg_catalog.string_agg(keys[n], ' ' order by keys[n]), '') into expected
      from pg_catalog.generate_series(1, 4) n
      where v_last is not null and not trashed[n] and saver[n] = 'b'
        and saved[n] > case when clock - v_last > 360 then v_last else v_since end and seen[n] < ver[n];
      if expected <> '' then shown := shown + 1; end if;
      perform tests.act_as(a);
      select coalesce(pg_catalog.string_agg(pg_catalog.right(c.entry_id::text, 4), ' ' order by c.entry_id), '') into got
      from api.changes_since_visit(tests.tenant('labak')) c;
      if got <> expected then
        return pg_catalog.format('round %s step %s: got [%s], expected [%s] after%s', round, step, got, expected, story);
      end if;
    end loop;
  end loop;
  perform tests.act_as_owner();
  return case when shown > p_rounds then 'ok' else 'vacuous' end;
end;
$$;
select is(tests.random_visits(60, 40), 'ok', 'the list is the model''s after every one of 2,400 random events');
select tests.act_as_owner();

-- ---------------------------------------------------------------------------
-- 7. What goes with what.
update cms.entries set archived_at = null where archived_at is not null; -- as the random events left them
select tests.act_as(tests.persona('outsider'));
select api.open_entry(tests.entry('c524'), 1000);
select api.add_entry_note(tests.entry('c524'), null, 'Eftir B', null);
select api.open_entry(tests.entry('c523'), 1000);
select tests.act_as_owner();
delete from cms.memberships where user_id = tests.persona('outsider');
select is((select count(*)::int from cms.editor_visits where user_id = tests.persona('outsider'))
        + (select count(*)::int from cms.editor_seen where user_id = tests.persona('outsider'))
        + (select count(*)::int from cms.presence_windows where user_id = tests.persona('outsider'))
        + (select count(*)::int from cms.entry_presence where user_id = tests.persona('outsider')), 0,
  'a membership that ends takes the visit, what was seen, what was asked and presence with it');
select is((select count(*)::int from cms.entry_notes where author_id = tests.persona('outsider')), 1, 'and leaves the notes');
select tests.act_as(tests.persona('editor_labak'));
select api.open_entry(tests.entry('c524'), 1000);
select tests.act_as_owner();
delete from cms.entries where id = tests.entry('c524');
select is((select count(*)::int from cms.entry_notes where entry_id = tests.entry('c524'))
        + (select count(*)::int from cms.editor_seen where entry_id = tests.entry('c524'))
        + (select count(*)::int from cms.entry_presence where entry_id = tests.entry('c524')), 0,
  'an entry deleted for good takes its notes, and who saw it or had it open');

select * from finish();
rollback;
