-- supabase/tests/database/160_svg_files.test.sql
-- SVG files (20270106110000_svg_files.sql; decision 122.7): what the database holds one to, where none may
-- be, and that the rights on the private bucket are what they were. What a file holds is not the database's to
-- read: apps/cms/src/lib/svg.ts does, at registration and again before a publication.
begin;
\ir _helpers.sql
select plan(19);

create function tests.k(p_key text) returns uuid
language sql
set search_path = ''
as $$ select ('00000000-0000-4000-8000-00000000' || p_key)::uuid $$;

-- A row as an upload writes it, in labak, with what is given put in the place of a good SVG's.
create function tests.register(p_key text, p_name text default 'merki.svg', p_mime text default 'image/svg+xml', p_bytes bigint default 1048576,
                               p_width int default 120, p_height int default 40) returns uuid
language sql
set search_path = ''
as $$ select api.register_upload(tests.k(p_key), tests.tenant('labak'), tests.tenant('labak') || '/' || tests.k(p_key) || '/' || p_name, p_name,
                                 p_mime, p_bytes, p_width, p_height, pg_catalog.repeat('a', 64), 'Merkið.svg', null, null, null) $$;
grant execute on function tests.k(text), tests.register(text, text, text, bigint, int, int) to authenticated;

select tests.seed();
select tests.act_as(tests.persona('editor_labak'));

select lives_ok($$ select tests.register('6001') $$, 'an SVG of 1 MB with a width and a height is registered');
select results_eq($$ select kind, missing_alt, thumb_path from api.asset_list where id = tests.k('6001') $$,
  $$ values ('image'::text, true, null::text) $$, 'it is listed as an image, with its alt text to write and no thumbnail');
select throws_ok($$ select tests.register('6002', p_bytes => 1048577) $$, '23514', null, 'one over 1 MB is refused');
select throws_ok($$ select tests.register('6002', p_bytes => 0) $$, '23514', null, 'an empty one is refused');
select throws_ok($$ select tests.register('6002', p_width => null, p_height => null) $$, '23514', null, 'one without a size is refused');
select throws_ok($$ select tests.register('6002', p_name => 'merki.png') $$, '23514', null, 'one whose name is not an SVG''s is refused');
select throws_ok($$ select tests.register('6002', p_name => 'merki.svg.jpg') $$, '23514', null, 'nor one whose name only holds .svg');
select throws_ok($$ select tests.register('6002', p_mime => 'image/svg') $$, '23514', null, 'the type is matched exactly');
select throws_ok($$ select api.update_asset(tests.k('6001'), 0.5, 0.5, 'Merki') $$, '23514', null, 'it takes no focal point');
select lives_ok($$ select tests.register('6003', 'mynd.jpg', 'image/jpeg', 20971520) $$, 'an image of pixels may be 20 MB, as before');
select throws_ok($$ select tests.register('6004', 'mynd.jpg', 'image/jpeg', 20971521) $$, '23514', null, 'and no more');

select tests.act_as_owner();
select throws_ok($$ update cms.assets set focal_x = 0.5, focal_y = 0.5 where id = tests.k('6001') $$, '23514', null, 'no focal point, whoever writes');
select throws_ok($$ update cms.assets set thumb_path = tests.tenant('labak') || '/' || tests.k('6001') || '/thumb/480.webp' where id = tests.k('6001') $$,
  '23514', null, 'and no thumbnail');

-- Where no SVG may be: what somebody without an account sends (decision 120).
select results_eq($$ select allowed_mime_types from storage.buckets where id = 'media-inbox' $$,
  $$ values (array['image/jpeg', 'image/png', 'image/webp']) $$, 'the photo request''s bucket takes its three types alone');
select ok((select pg_catalog.pg_get_constraintdef(c.oid) not like '%svg%' from pg_catalog.pg_constraint c where c.conname = 'photo_request_places_mime_known'),
  'and so does a place in it');

-- The rights on what is stored are what they were: an editor can't change or delete an upload, so what was read is what is registered.
select is((select count(*) from pg_catalog.pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd not in ('SELECT', 'INSERT')), 0::bigint,
  'no policy lets anybody update or delete an object');
insert into storage.objects (bucket_id, name) values ('media-private', tests.tenant('labak') || '/' || tests.k('6005') || '/merki.svg');
select tests.act_as(tests.persona('editor_labak'));
select is((select count(*) from storage.objects where name like '%/merki.svg'), 1::bigint, 'an editor sees an SVG in their own folder');
select is_empty($$ update storage.objects set name = name where name like '%/merki.svg' returning 1 $$, 'and can''t write over it');
select tests.act_as(tests.persona('editor_demo'));
select is((select count(*) from storage.objects where name like '%/merki.svg'), 0::bigint, 'an editor of another tenant doesn''t see it');

select * from finish();
rollback;
