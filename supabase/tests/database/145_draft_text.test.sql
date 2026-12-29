-- supabase/tests/database/145_draft_text.test.sql
-- The search in entries' text (20261230102000_draft_text.sql; decision 113.4):
--   1. The catalog: no api view reads cms.draft_text; the functions run as their caller. (Grants and
--      policies: 010_catalog.)
--   2. private.extract_text: what is text and what is not; a phrase across bold, a link and a hard
--      break; escapes; a group's `text`; dates; spaces; accents after their letters; the order of a long document.
--   3. The triggers: insert, a save, a save of the title only, the CLI's migration as service_role,
--      a purge; and a direct write by an editor never reaches another tenant's row.
--   4. api.search_entries as an editor: title and text, order, limits, wildcards, the trash.
--   5. Its line around the match.
--   6. Isolation: another tenant's member, a non-member, a revoked editor, a platform admin at aal2, anon.
begin;
\ir _helpers.sql
select plan(97);

select tests.seed();

-- ---------------------------------------------------------------------------
-- 1. The catalog.
select columns_are('cms', 'draft_text', array['tenant_id', 'entry_id', 'body'], 'draft_text columns');
select is_empty($$
  with recursive reads (oid) as (
    select 'cms.draft_text'::regclass::oid
    union
    select r.ev_class from reads
    join pg_depend d on d.refclassid = 'pg_class'::regclass and d.refobjid = reads.oid and d.classid = 'pg_rewrite'::regclass
    join pg_rewrite r on r.oid = d.objid)
  select c.relname from reads join pg_class c on c.oid = reads.oid where c.oid <> 'cms.draft_text'::regclass $$,
  'no view, in api or anywhere, reads cms.draft_text');
select set_eq($$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname in ('api', 'cms', 'private') and p.prosrc ~ 'draft_text' $$,
  $$ values ('private.drafts_sync_text()'), ('api.search_entries(uuid,text[],text,integer)') $$,
  'two functions name it: the trigger''s and the search');
select is_empty($$ select p.oid::regprocedure from pg_proc p
  where p.oid in ('private.extract_text(jsonb)'::regprocedure, 'private.drafts_sync_text()'::regprocedure, 'api.search_entries(uuid, text[], text, int)'::regprocedure)
    and (p.prosecdef or not p.proconfig @> array['search_path=""']) $$, 'the three run as their caller, with an empty search_path');
select ok((select provolatile = 's' from pg_proc where oid = 'api.search_entries(uuid, text[], text, int)'::regprocedure), 'the search is stable: it writes nothing');
select is((select array_agg(t.tgname::text order by t.tgname) from pg_trigger t
           where t.tgrelid = 'cms.drafts'::regclass and not t.tgisinternal and t.tgname like 'drafts_sync_%'),
  array['drafts_sync_refs_on_insert', 'drafts_sync_refs_on_update', 'drafts_sync_text_on_insert', 'drafts_sync_text_on_update'],
  'the references'' triggers sort, and so fire, before the text''s');

-- ---------------------------------------------------------------------------
-- 2. The text of a document.
create function tests.node(p_text text, variadic p_marks jsonb[] default '{}') returns jsonb language sql as $$
  select jsonb_build_object('type', 'text', 'text', p_text) || case when cardinality(p_marks) > 0 then jsonb_build_object('marks', to_jsonb(p_marks)) else '{}' end $$;
create function tests.block(p_type text, variadic p_content jsonb[]) returns jsonb language sql as $$
  select jsonb_build_object('type', p_type, 'content', to_jsonb(p_content)) $$;
create function tests.doc(variadic p_blocks jsonb[]) returns jsonb language sql as $$
  select jsonb_build_object('body', jsonb_build_object('type', 'doc', 'content', to_jsonb(p_blocks))) $$;
create function tests.link(p_attrs jsonb) returns jsonb language sql as $$ select jsonb_build_object('type', 'link', 'attrs', p_attrs) $$;
-- A paragraph with one text.
create function tests.para(p_text text) returns jsonb language sql as $$ select tests.block('paragraph', tests.node(p_text)) $$;

grant execute on function tests.node(text, jsonb[]), tests.block(text, jsonb[]), tests.doc(jsonb[]), tests.para(text) to authenticated, service_role;

select is(private.extract_text('{}'), '', 'an empty document has an empty text');
select is(private.extract_text(null), '', 'and so has none');
select is(private.extract_text(tests.doc(
    tests.block('paragraph', tests.node('Bakaríið '), tests.node('opnar', '{"type": "bold"}'), tests.node(' klukkan '),
                tests.node('sjö', '{"type": "italic"}', tests.link('{"href": "https://example.is/a"}')), tests.node(' á morgnana.')),
    tests.para('Næsta málsgrein'))),
  E'Bakaríið opnar klukkan sjö á morgnana.\nNæsta málsgrein', 'a phrase across bold, italic and a link is one line; a block ends it');
select is(private.extract_text(tests.doc(
    tests.block('paragraph', tests.node('sjá '), tests.node('fréttina', tests.link(jsonb_build_object('entry', jsonb_build_object('_ref', tests.entry('c900'), '_kind', 'entry')))),
                tests.node(' og '), tests.node('skjalið', tests.link(jsonb_build_object('asset', jsonb_build_object('_ref', tests.entry('c901'), '_kind', 'asset')))), tests.node(' hér')))),
  'sjá fréttina og skjalið hér', 'a link to an entry or a file breaks no phrase, and leaves no id');
select is(private.extract_text(tests.doc(tests.block('paragraph', tests.node('Laugavegur 1'), '{"type": "hardBreak"}', tests.node('101 Reykjavík')))),
  'Laugavegur 1 101 Reykjavík', 'a hard break is a space');
select is(private.extract_text(tests.doc(
    '{"type": "heading", "attrs": {"level": 2}, "content": [{"type": "text", "text": "Fyrirsögn"}]}',
    tests.block('bulletList', tests.block('listItem', tests.para('eitt')), tests.block('listItem', tests.para('tvö'))),
    '{"type": "orderedList", "attrs": {"start": 1, "type": null}, "content": [{"type": "listItem", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "þrjú"}]}]}]}',
    tests.block('blockquote', tests.para('tilvitnun')),
    '{"type": "image", "attrs": {"alt": "Ofninn", "asset": {"_ref": "00000000-0000-4000-8000-00000000a901", "_kind": "asset"}, "caption": "Mynd: Anna"}}')),
  E'Fyrirsögn\neitt\ntvö\nþrjú\ntilvitnun\nOfninn\nMynd: Anna', 'headings, list items, quotes and an image''s alt text and caption, a line each');
select is(private.extract_text(jsonb_build_object(
    'title', 'Titill', 'n', 12, 'yes', true, 'none', null, 'empty', '', 'choice', 'honnun',
    'link', jsonb_build_object('href', 'https://leynd.is'), 'url', 'https://leynd.is/a', 'film', jsonb_build_object('url', 'https://youtu.be/leynd', 'title', 'Myndband', 'still', null),
    'hero', jsonb_build_object('_ref', tests.entry('c900'), '_kind', 'asset', 'alt', 'Alt hér'),
    'rows', jsonb_build_array(jsonb_build_object('_key', 'leyndur-lykill', 'value', 'Atriði'), jsonb_build_object('_key', 'k2', 'value', jsonb_build_object('name', 'Í hópi'))))),
  E'Myndband\nAlt hér\nAtriði\nÍ hópi\nTitill\nhonnun', 'every text a field holds, in lists and groups too; no type, reference, key, address, number or yes/no');
select is(private.extract_text('{"a": "2026-05-03", "b": "2026-05-03T10:00:00.000Z", "c": "2026-05-03T10:00:00+00:00", "d": "2026-05-03 er dagurinn", "e": "2026-05-03Tertan"}'),
  E'2026-05-03 er dagurinn\n2026-05-03Tertan', 'a value that is a date or a date-time is left out, a text that starts with one is not');
select is(private.extract_text(tests.doc(tests.block('paragraph', tests.node('Fundur '), tests.node('2026-05-03', '{"type": "bold"}'), tests.node(' í Hörpu')))),
  'Fundur 2026-05-03 í Hörpu', 'a date written in a sentence is part of it');
select is(private.extract_text('{"items": [{"_key": "a", "value": {"text": "Einn", "name": "Anna"}}, {"_key": "b", "value": {"text": "Tveir"}}]}'),
  E'Anna\nEinn\nTveir', 'a group''s field named text is a line of its own');
select is(private.extract_text(jsonb_build_object('a', E'Hún sagði "já" \\ nei', 'b', E'lína eitt\nlína tvö\ttab', 'c', U&'\2028x\0001')),
  E'Hún sagði "já" \\ nei\nlína eitt\nlína tvö\ttab\n' || U&'\2028x\0001', 'quotes, backslashes, line breaks and control characters as they were written');
select is(private.extract_text(tests.doc(tests.block('paragraph', tests.node('segir "text": "gildra", "type": "text" og '), tests.node('áfram', '{"type": "bold"}')))),
  'segir "text": "gildra", "type": "text" og áfram', 'a text that looks like the document''s own JSON is only a text');
select is(private.extract_text(jsonb_build_object('a', 'type', 'b', '_ref', 'c', 'href": "x')), E'type\n_ref\nhref": "x', 'so are values named as the keys left out');
select is(private.extract_text(jsonb_build_object('a', '10' || chr(160) || 'kr. fyrir vínar' || chr(173) || 'brauð')), '10 kr. fyrir vínarbrauð',
  'a non-breaking space is a space, a soft hyphen nothing');
-- An accent after its letter, as some PDFs and macOS write it: the same letter to the eye, another text.
select ok(normalize('Jólaöl', NFD) <> 'Jólaöl' and 'Jólaöl' is nfc normalized, 'the two forms of a word are two texts');
select is(private.extract_text(tests.doc(tests.para(normalize('Jólaöl í Þórsmörk, ÁÉÍÓÚÝÖ', NFD)))), 'Jólaöl í Þórsmörk, ÁÉÍÓÚÝÖ', 'a text with its accents after their letters is kept composed');
select is(private.extract_text(tests.doc(tests.block('paragraph', tests.node('Jo'), tests.node(chr(769) || 'l', '{"type": "bold"}'), tests.node(' o' || chr(173) || chr(769) || 's')))), 'Jól ós',
  'also an accent parted from its letter by formatting or a soft hyphen');
select is(private.extract_text(jsonb_build_object('a', 'Þórsmörk – „ð“ æ 😀 日本 ½ ﬁ')), 'Þórsmörk – „ð“ æ 😀 日本 ½ ﬁ', 'a text that is composed already is kept unchanged');
select is(private.extract_text(jsonb_build_object('a', 'o' || repeat(chr(769), 64))), 'o' || repeat(chr(769), 64), 'so is one with 64 accents in a row, which would take long to compose');
select is(private.extract_text(jsonb_build_object('a', 'o' || repeat(chr(769), 63))), 'ó' || repeat(chr(769), 62), 'and not one with 63');
-- Order: every line of a long document stands where it was written.
select is(private.extract_text(jsonb_build_object('body', jsonb_build_object('type', 'doc', 'content',
    (select jsonb_agg(tests.para('lína ' || g) order by g) from generate_series(1, 6000) g)))),
  (select string_agg('lína ' || g, E'\n' order by g) from generate_series(1, 6000) g), 'the order of a document of 6,000 paragraphs holds');
-- Every string of a document is in the text or is one of those left out: against the recursive path. A
-- string that stands in an array by itself is one: a list's items are objects, so no field stores it.
select is_empty($$
  with d (doc) as (values ('{"t": "aa", "l": [{"_key": "kk", "value": [{"x": "bb"}, {"deep": "cc"}, "dd"]}]}'::jsonb))
  select x from d, jsonb_path_query(d.doc, 'strict $.** ? (@.type() == "string")') as x
  where x #>> '{}' not in ('kk', 'dd') and strpos(private.extract_text(d.doc), x #>> '{}') = 0 $$,
  'nothing else is left out');
select is(private.extract_text('{"t": "aa", "l": [{"_key": "kk", "value": [{"x": "bb"}, {"deep": "cc"}, "dd"]}]}'), E'bb\ncc\naa',
  'and those are: an item''s key, and a string that is an item of an array by itself');

-- ---------------------------------------------------------------------------
-- 3. The triggers.
create function tests.text_of(p_key text) returns text language sql security definer set search_path = '' as $$
  select body from cms.draft_text where entry_id = tests.entry(p_key) $$;
revoke all on function tests.text_of(text) from public;
grant execute on function tests.text_of(text) to authenticated, service_role;
create function tests.entry_with(p_key text, p_tenant text, p_title text, p_data jsonb, p_type text default 'news') returns void
language plpgsql set search_path = '' as $$
begin
  insert into cms.entries (id, tenant_id, type, slug, created_by)
  values (tests.entry(p_key), tests.tenant(p_tenant), p_type, 's' || p_key, tests.persona('editor_' || p_tenant));
  insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by, updated_at)
  values (tests.entry(p_key), tests.tenant(p_tenant), 1, p_data, p_title, tests.persona('editor_' || p_tenant), now());
end; $$;
-- An entry's draft changed last so many hours ago (its own trigger sets the time of every update).
create function tests.aged(p_key text, p_hours int) returns void language plpgsql set search_path = '' as $$
begin
  set local session_replication_role = replica;
  update cms.drafts set updated_at = now() - make_interval(hours => p_hours) where entry_id = tests.entry(p_key);
  set local session_replication_role = origin;
end; $$;

select tests.act_as(tests.persona('editor_labak'));
select set_config('tests.e', api.create_entry(tests.tenant('labak'), 'news')::text, true);
select tests.act_as_owner();
select is((select body from cms.draft_text where entry_id = current_setting('tests.e')::uuid), '', 'creating an entry writes its empty text');
select is((select tenant_id from cms.draft_text where entry_id = current_setting('tests.e')::uuid), tests.tenant('labak'), 'under its tenant');
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft(current_setting('tests.e')::uuid, 1, tests.doc(tests.para('Fyrsta útgáfa')), 1, 'T', null), 2, 'an editor saves');
select is((select body from cms.draft_text where entry_id = current_setting('tests.e')::uuid), 'Fyrsta útgáfa', 'and the text follows, written as the editor');
select is(api.save_draft(current_setting('tests.e')::uuid, 2, tests.doc(tests.para('Önnur útgáfa')), 1, 'T', null), 3, 'again');
select is((select body from cms.draft_text where entry_id = current_setting('tests.e')::uuid), 'Önnur útgáfa', 'the text is the newest save''s alone');
select throws_ok($$ select api.save_draft(current_setting('tests.e')::uuid, 2, '{"a": "gamalt"}', 1, 'T', null) $$, 'P0001', 'version_conflict', 'a save that conflicts');
select is((select body from cms.draft_text where entry_id = current_setting('tests.e')::uuid), 'Önnur útgáfa', 'changes no text');
select tests.act_as_owner();
create temporary table before_title as select ctid as at, xmin::text as tx from cms.draft_text where entry_id = current_setting('tests.e')::uuid;
grant select on before_title to authenticated;
select tests.act_as(tests.persona('editor_labak'));
select is(api.save_draft(current_setting('tests.e')::uuid, 3, tests.doc(tests.para('Önnur útgáfa')), 1, 'Nýr titill', null), 4, 'a save of the title only');
select results_eq($$ select ctid from cms.draft_text where entry_id = current_setting('tests.e')::uuid $$, $$ select at from before_title $$, 'does not write the text again');
select is(api.save_draft(current_setting('tests.e')::uuid, 4, tests.doc(tests.para('Önnur útgáfa')) || '{"n": 5}', 1, 'Nýr titill', null), 5, 'nor does a save');
select results_eq($$ select ctid from cms.draft_text where entry_id = current_setting('tests.e')::uuid $$, $$ select at from before_title $$, '… that leaves the text the same');
select is(api.save_draft(current_setting('tests.e')::uuid, 5, tests.doc(tests.para('Með tilvísun')) || jsonb_build_object('rel', jsonb_build_object('_ref', current_setting('tests.e'), '_kind', 'entry')), 1, 'T', null), 6, 'a save with a reference');
select is((select body || ' ' || (select count(*) from cms.draft_refs r where r.entry_id = t.entry_id) from cms.draft_text t where entry_id = current_setting('tests.e')::uuid), 'Með tilvísun 1',
  'writes both the text and the reference');
select throws_ok($$ select api.save_draft(current_setting('tests.e')::uuid, 6, '{"ó leyfilegt": "x"}', 1, 'T', null) $$, '54000', null, 'and one the references'' trigger refuses writes neither');
select tests.act_as_service();
select is(api.admin_migrate_draft(current_setting('tests.e')::uuid, 6, 1, tests.doc(tests.para('Flutt útgáfa')), 2, 'T', null), 7, 'the CLI''s migration, as service_role');
select is((select body from cms.draft_text where entry_id = current_setting('tests.e')::uuid), 'Flutt útgáfa', 'writes the text too');
select tests.act_as_owner();
select throws_ok($$ insert into cms.draft_text (tenant_id, entry_id, body) values (tests.tenant('demo'), current_setting('tests.e')::uuid, 'x') $$, '23503', null,
  'a text can''t stand under another tenant than its draft''s, whoever writes it');

-- Direct writes, as if an editor reached the table: their own tenant's rows only.
select tests.entry_with('c901', 'demo', 'Demó', '{"a": "leyndarmál demó"}');
select tests.act_as(tests.persona('editor_labak'));
select is_empty($$ select 1 from cms.draft_text where tenant_id = tests.tenant('demo') $$, 'an editor sees no text of another tenant''s');
update cms.draft_text set body = 'yfirskrifað' where entry_id = tests.entry('c901');
select is(tests.text_of('c901'), 'leyndarmál demó', 'nor can they change it');
select throws_ok($$ insert into cms.draft_text (tenant_id, entry_id, body) values (tests.tenant('demo'), tests.entry('c901'), 'x') $$, '42501', null, 'nor add one');
select throws_ok($$ update cms.draft_text set tenant_id = tests.tenant('demo') where entry_id = current_setting('tests.e')::uuid $$, '42501', null, 'nor move their own there');
select throws_ok($$ delete from cms.draft_text $$, '42501', null, 'and nobody deletes one: an editor');
select tests.act_as_service();
select throws_ok($$ delete from cms.draft_text $$, '42501', null, '… nor service_role');

-- A purge takes it along.
select tests.act_as_owner();
update cms.entries set archived_at = now() where id = current_setting('tests.e')::uuid;
select tests.act_as_service();
select is(api.purge_entry(current_setting('tests.e')::uuid, tests.persona('editor_labak')) ->> 'result', 'deleted', 'an entry deleted for good');
select is_empty($$ select 1 from cms.draft_text where entry_id = current_setting('tests.e')::uuid $$, 'takes its text along');

-- ---------------------------------------------------------------------------
-- 4. The search, as an editor.
select tests.act_as_owner();
select tests.entry_with('c910', 'labak', 'Jólabakstur', tests.doc(tests.block('paragraph', tests.node('Við bökum '), tests.node('laufabrauð', '{"type": "bold"}'), tests.node(' saman.'))));
select tests.entry_with('c911', 'labak', 'Laufabrauð í Hörpu', '{"a": "ekkert hér"}');
select tests.entry_with('c912', 'labak', null, tests.doc(tests.para('LAUFABRAUÐ og Þorramatur')));
select tests.entry_with('c913', 'labak', 'Laufabrauð, eytt', tests.doc(tests.para('laufabrauð')));
update cms.entries set archived_at = now() where id = tests.entry('c913');
select tests.entry_with('c914', 'labak', 'Önnur tegund', tests.doc(tests.para('laufabrauð')), 'member');
select tests.entry_with('c915', 'labak', 'Merki', '{"a": "afsláttur 100% af_öllu C:\\kökur"}');
select tests.entry_with('c920', 'demo', 'Laufabrauð demó', tests.doc(tests.para('laufabrauð hjá demó')));
select tests.aged('c910', 1), tests.aged('c911', 5), tests.aged('c912', 3), tests.aged('c914', 2);

create function tests.found(p_query text, p_types text[] default array['news'], p_limit int default 20, p_tenant text default 'labak') returns uuid[]
language sql set search_path = '' as $$
  select coalesce(array_agg(s.id order by s.n), '{}') from (
    select r.id, row_number() over () as n from api.search_entries(tests.tenant(p_tenant), p_types, p_query, p_limit) r) s $$;
grant execute on function tests.found(text, text[], int, text) to authenticated, service_role, anon;

select tests.act_as(tests.persona('editor_labak'));
select is(tests.found('laufabrauð'), array[tests.entry('c911'), tests.entry('c910'), tests.entry('c912')],
  'title matches first, then the latest change; none from the trash, another type or another tenant');
select is(tests.found('  LAUFAbrauð' || chr(160)), array[tests.entry('c911'), tests.entry('c910'), tests.entry('c912')], 'whatever the case and the spaces around it');
select is(tests.found('laufa' || chr(173) || 'brauð'), tests.found('laufabrauð'), 'a soft hyphen in the question is nothing');
select is(tests.found('bökum laufabrauð saman'), array[tests.entry('c910')], 'a phrase across bold');
select is(tests.found('þorramatur'), array[tests.entry('c912')], 'Icelandic letters in either case');
select is(tests.found('laufabrauð', array['news', 'member']), array[tests.entry('c911'), tests.entry('c910'), tests.entry('c914'), tests.entry('c912')], 'every type asked for');
select is(tests.found('laufabrauð', array['news'], 1), array[tests.entry('c911')], 'the limit');
select is(cardinality(tests.found('laufabrauð', array['news'], 0)), 1, 'at least 1');
select is(tests.found('100%'), array[tests.entry('c915')], '% is itself');
select is(tests.found('af_ö'), array[tests.entry('c915')], '_ is itself');
select is(tests.found('c:\k'), array[tests.entry('c915')], '\ is itself');
select is(tests.found('1%0'), '{}'::uuid[], 'and none of them stands for anything else');
select is(cardinality(tests.found('l')) + cardinality(tests.found(' l ')) + cardinality(tests.found('')) + cardinality(tests.found(null)) + cardinality(tests.found(repeat('l', 201))), 0,
  'one character, none, null and over 200 find nothing');
select is(cardinality(tests.found('laufabrauð', null)) + cardinality(tests.found('laufabrauð', '{}')), 0, 'no types, no rows');
select results_eq($$ select id, type, slug, title, status, first_published_at, archived_at, in_title, snippet from api.search_entries(tests.tenant('labak'), array['news'], 'laufabrauð', 2) $$,
  $$ values (tests.entry('c911'), 'news', 'sc911', 'Laufabrauð í Hörpu', 'draft', null::timestamptz, null::timestamptz, true, null::text),
            (tests.entry('c910'), 'news', 'sc910', 'Jólabakstur', 'draft', null, null, false, 'Við bökum laufabrauð saman.') $$, 'what a row holds: a line only where the title doesn''t say it');
select tests.act_as_owner();
select tests.entry_with('c0' || lpad(to_hex(g), 2, '0'), 'labak', 'Fjöldi ' || g, '{}') from generate_series(1, 25) g;
select tests.act_as(tests.persona('editor_labak'));
select is(cardinality(tests.found('fjöldi', array['news'], 1000)), 20, 'at most 20 rows, whatever is asked for');

-- ---------------------------------------------------------------------------
-- 5. The line around the match.
select tests.act_as_owner();
create function tests.line(p_query text) returns text language sql set search_path = '' as $$
  select r.snippet from api.search_entries(tests.tenant('labak'), array['line'], p_query, 1) r $$;
grant execute on function tests.line(text) to authenticated;
select tests.entry_with('c930', 'labak', 'Lína', jsonb_build_object(
  'a', 'Fyrsta línan er hér.', 'b', 'Stutt lína með nál.',
  'c', repeat('fyrir ', 40) || 'miðjan' || repeat(' eftir', 40),
  'd', repeat('x', 300) || 'samfellt' || repeat('y', 300), 'e', 'byrjun ' || repeat('orð ', 60) || 'endir'), 'line');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.line('nál'), 'Stutt lína með nál.', 'a short line is whole, and alone');
select is(tests.line('miðjan'), '…' || btrim(repeat('fyrir ', 10)) || ' miðjan' || repeat(' eftir', 15) || '…', 'a long one is cut at a space on both sides, with the marks');
select ok(char_length(tests.line('miðjan')) <= 160 and strpos(tests.line('miðjan'), 'miðjan') <= 62, 'within its limits: 60 before, 160 in all');
select is(char_length(tests.line('samfellt')), 160, 'a line without a space is cut where it must be');
select ok(tests.line('samfellt') like '…%samfellt%…', '… with the match in it');
select is(tests.line('byrjun'), 'byrjun' || repeat(' orð', 38) || '…', 'from the line''s start, only its end is cut');
select ok(tests.line('endir') like '…%orð endir', 'to its end, only its start');
-- At the limit: 60 characters before the match are shown whole, 61 are cut.
select tests.act_as_owner();
select tests.entry_with('c932', 'labak', 'Mörk', jsonb_build_object('a', repeat('ab ', 20) || 'sextíu'), 'line');
select tests.entry_with('c933', 'labak', 'Mörk', jsonb_build_object('a', repeat('cd ', 20) || 'ystrax'), 'line');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.line('sextíu'), repeat('ab ', 20) || 'sextíu', '60 characters before the match: the line is whole');
select is(tests.line('strax'), '…' || repeat('cd ', 19) || 'ystrax', '61: it is cut, at the start of the text too');
select ok(char_length(tests.line(repeat('orð ', 45) || 'orð')) <= 160, 'a question longer than the line is cut too');
select tests.act_as_owner();
select tests.entry_with('c931', 'labak', 'Brot', jsonb_build_object('a', repeat('İ', 90) || ' punktur'), 'line');
select tests.act_as(tests.persona('editor_labak'));
select ok(tests.line('punktur') like '%punktur', 'letters that change length as they are folded don''t move the line off the match');

-- Accents after their letters, in the text or in the question: found all the same, and the line is composed.
select tests.act_as_owner();
select tests.entry_with('c934', 'labak', 'Form', tests.doc(tests.para(normalize('Við seljum jólakökur og öl.', NFD))), 'line');
select tests.entry_with('c935', 'labak', 'Form', tests.doc(tests.para('Hér fást páskaegg á vorin.')), 'line');
select tests.act_as(tests.persona('editor_labak'));
select is(tests.found('jólakökur', array['line']), array[tests.entry('c934')], 'a composed question finds a text pasted with its accents apart');
select is(tests.found(normalize('PÁSKAEGG Á', NFD), array['line']), array[tests.entry('c935')], 'a question with its accents apart finds a composed text');
select is(tests.found(normalize('jólakökur', NFD), array['line']), array[tests.entry('c934')], 'and one that was pasted the same way');
select is(tests.line('jólakökur'), 'Við seljum jólakökur og öl.', 'its line holds the match as it was asked for');
select is(tests.line(normalize('páskaegg', NFD)), 'Hér fást páskaegg á vorin.', '… whichever way it was asked');
select is(tests.found('o' || chr(769), array['line']), '{}'::uuid[], 'one letter and its accent are one character, and find nothing');

-- ---------------------------------------------------------------------------
-- 6. Isolation. The words are in both tenants.
select is(tests.found('laufabrauð', array['news'], 20, 'demo'), '{}'::uuid[], 'labak''s editor finds nothing of demo''s');
select tests.act_as(tests.persona('editor_demo'));
select is(tests.found('laufabrauð', array['news'], 20, 'demo'), array[tests.entry('c920')], 'demo''s editor finds demo''s');
select is(tests.found('laufabrauð'), '{}'::uuid[], 'and nothing of labak''s');
select tests.act_as(tests.persona('outsider'));
select is(cardinality(tests.found('laufabrauð')) + (select count(*)::int from cms.draft_text), 0, 'a non-member: no row, from the search or the table');
select tests.act_as(tests.persona('revoked'));
select is(cardinality(tests.found('laufabrauð')) + (select count(*)::int from cms.draft_text), 0, 'a revoked editor: the same');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is(cardinality(tests.found('laufabrauð')) + (select count(*)::int from cms.draft_text), 0, 'a platform admin at aal2: the same');
select tests.act_as_anon();
select throws_ok($$ select * from api.search_entries(tests.tenant('labak'), array['news'], 'laufabrauð', 5) $$, '42501', null, 'anon may not ask');
select throws_ok($$ select 1 from cms.draft_text $$, '42501', null, 'nor read the table');
select tests.act_as_service();
select throws_ok($$ select * from api.search_entries(tests.tenant('labak'), array['news'], 'laufabrauð', 5) $$, '42501', null, 'service_role has no use for it and may not either');

select tests.act_as_owner();
select * from finish();
rollback;
