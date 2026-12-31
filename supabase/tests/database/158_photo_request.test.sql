-- supabase/tests/database/158_photo_request.test.sql
-- The photo request link (20270105100000_photo_request.sql; MD-10; decision 120; spec §4.3, §4.5, §4.6, §5.6, §8.1, §8.3).
--   1. The catalog: grants, policies, triggers and grantees. The bucket, which has no policy.
--   2. Opening a request: who may, every refusal, its days, and the tenth and the one after.
--   3. What the link shows, and every reason it shows nothing, one at a time.
--   4. Places and addresses: the fortieth and the one after, and the third address.
--   5. Judging: one at a time, three times, and what each end of it leaves.
--   6. The tray: taking and declining, the claim, and a taking that was cut short.
--   7. A place's states, whatever is sent.
--   8. Closing, the days that run out, and the sweep.
-- Time passes by tests.pass(). labak has two editors, A (editor_labak) and B (outsider). Two sessions at once, real files and
-- the rule in random orders are in apps/cms/src/privileged/inbox/__tests__/.
begin;
\ir _helpers.sql
select no_plan();

select tests.seed();
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('outsider'));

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
create function tests.hash(p_key text) returns text language sql immutable set search_path = ''
as $$ select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_key, 'UTF8')), 'hex') $$;
grant execute on function tests.hash(text) to anon, authenticated, service_role;
-- Everything there is happened this much earlier.
create function tests.pass(p_time interval) returns void language plpgsql set search_path = '' as $$
begin
  alter table cms.photo_requests disable trigger user;
  alter table cms.photo_request_places disable trigger user;
  update cms.photo_requests set made_at = made_at - p_time, ends_at = ends_at - p_time, closed_at = closed_at - p_time;
  update cms.photo_request_places set addressed_at = addressed_at - p_time, judging_until = judging_until - p_time,
    waiting_since = waiting_since - p_time, taking_until = taking_until - p_time;
  alter table cms.photo_requests enable trigger user;
  alter table cms.photo_request_places enable trigger user;
end $$;
-- A request with a key: 'opened', or the refusal.
create function tests.open(p_key text, p_by text default 'editor_labak', p_last_day date default null, p_tenant text default 'labak') returns text
language plpgsql set search_path = '' as $$
declare v text;
begin
  perform tests.act_as(tests.persona(p_by));
  v := tests.outcome(pg_catalog.format($s$ select 'opened' from api.open_photo_request(%L, 'Þrjár myndir af inngangi', %L, 'landscape', 1200, null, %L) $s$,
    tests.tenant(p_tenant), p_last_day, tests.hash(p_key)));
  perform tests.act_as_owner();
  return v;
end $$;
create function tests.request(p_key text) returns uuid language sql stable set search_path = ''
as $$ select r.id from cms.photo_requests r where r.key_hash = tests.hash(p_key) $$;
create function tests.close(p_key text, p_by text default 'editor_labak') returns text language plpgsql set search_path = '' as $$
declare
  v text;
  v_id uuid := tests.request(p_key);
begin
  perform tests.act_as(tests.persona(p_by));
  v := api.close_photo_request(v_id)::text;
  perform tests.act_as_owner();
  return v;
end $$;
create function tests.shown(p_key text) returns jsonb language plpgsql set search_path = '' as $$
declare v jsonb;
begin
  perform tests.act_as_service();
  v := api.worker_photo_request(tests.hash(p_key));
  perform tests.act_as_owner();
  return v;
end $$;
create function tests.reserve(p_key text, p_place uuid default null, p_name text default 'Jóna', p_file text default 'IMG_1.jpg') returns jsonb
language plpgsql set search_path = '' as $$
declare v jsonb;
begin
  perform tests.act_as_service();
  v := api.worker_reserve_photo_place(tests.hash(p_key), p_place, p_name, p_file);
  perform tests.act_as_owner();
  return v;
end $$;
-- The file of a place comes, as Storage would write its row.
create function tests.send(p_place uuid) returns void language sql set search_path = ''
as $$ insert into storage.objects (bucket_id, name) select 'media-inbox', p.path from cms.photo_request_places p where p.id = p_place $$;
create function tests.judge(p_place uuid, p_key text default null) returns jsonb language plpgsql set search_path = '' as $$
declare v jsonb;
begin
  perform tests.act_as_service();
  v := api.worker_claim_photo_judging(p_place, tests.hash(p_key));
  perform tests.act_as_owner();
  return v;
end $$;
create function tests.verdict(p_place uuid, p_claim int, p_good boolean default true) returns text language plpgsql set search_path = '' as $$
declare v text;
begin
  perform tests.act_as_service();
  if p_good then
    v := tests.outcome(pg_catalog.format($s$ select api.worker_record_photo_verdict(%L, %L, 'image/jpeg', 1000, 800, 600, %L) $s$, p_place, p_claim, repeat('a', 64)));
  else
    v := tests.outcome(pg_catalog.format($s$ select api.worker_record_photo_verdict(%L, %L, null, null, null, null, null) $s$, p_place, p_claim));
  end if;
  perform tests.act_as_owner();
  return v;
end $$;
-- A file that waits: reserved, sent, judged.
create function tests.waiting(p_key text) returns uuid language plpgsql set search_path = '' as $$
declare v uuid := (tests.reserve(p_key) ->> 'place')::uuid;
begin
  perform tests.send(v);
  perform tests.judge(v, p_key);
  perform tests.verdict(v, 1);
  return v;
end $$;
create function tests.claim(p_place uuid, p_by text default 'editor_labak', p_tenant text default 'labak') returns text language plpgsql set search_path = '' as $$
declare v text;
begin
  perform tests.act_as(tests.persona(p_by));
  v := tests.outcome(pg_catalog.format('select api.claim_photo(%L, %L) ->> %L', tests.tenant(p_tenant), p_place, 'result'));
  perform tests.act_as_owner();
  return v;
end $$;
create function tests.finish(p_place uuid, p_claim int, p_taken boolean, p_by text default 'editor_labak') returns text language plpgsql set search_path = '' as $$
declare v text;
begin
  perform tests.act_as(tests.persona(p_by));
  v := tests.outcome(pg_catalog.format('select api.finish_photo(%L, %L, %L)', p_place, p_claim, p_taken));
  perform tests.act_as_owner();
  return v;
end $$;
create function tests.decline(p_place uuid, p_by text default 'editor_labak', p_tenant text default 'labak') returns text language plpgsql set search_path = '' as $$
declare v text;
begin
  perform tests.act_as(tests.persona(p_by));
  v := tests.outcome(pg_catalog.format('select api.decline_photo(%L, %L) ->> %L', tests.tenant(p_tenant), p_place, 'result'));
  perform tests.act_as_owner();
  return v;
end $$;
create function tests.register(p_place uuid) returns void language plpgsql set search_path = '' as $$
begin
  perform tests.act_as(tests.persona('editor_labak'));
  perform api.register_upload(p_place, tests.tenant('labak'), tests.tenant('labak') || '/' || p_place || '/img-1.jpg', 'img-1.jpg', 'image/jpeg',
                              1000, 800, 600, repeat('a', 64), null, null, null, null);
  perform tests.act_as_owner();
end $$;
create function tests.tend() returns jsonb language plpgsql set search_path = '' as $$
declare v jsonb;
begin
  perform tests.act_as_service();
  v := api.worker_tend_photo_requests();
  perform tests.act_as_owner();
  return v;
end $$;
create function tests.orphans() returns setof text language plpgsql set search_path = '' as $$
begin
  perform tests.act_as_service();
  return query select o.name from api.worker_inbox_orphans() o;
  perform tests.act_as_owner();
end $$;
create function tests.unreported() returns setof uuid language plpgsql set search_path = '' as $$
begin
  perform tests.act_as_service();
  return query select u.place_id from api.worker_unreported_photos() u;
  perform tests.act_as_owner();
end $$;
create function tests.state(p_place uuid) returns text language sql stable set search_path = ''
as $$ select coalesce((select pg_catalog.concat_ws(' ', p.state, p.outcome) from cms.photo_request_places p where p.id = p_place), 'none') $$;

-- ---------------------------------------------------------------------------
-- 1. The catalog.
create temporary table photo (t text) on commit drop;
insert into photo values ('photo_requests'), ('photo_request_places');
grant select on photo to public;
select is_empty($$ select t, r, p from photo, unnest(array['anon', 'public']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
  where has_table_privilege(r, 'cms.' || t, p) or (p in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege(r, 'cms.' || t, p)) $$, 'anon has nothing on either');
select set_eq($$ select t, r, p from photo, unnest(array['authenticated', 'service_role']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
     where has_table_privilege(r, 'cms.' || t, p) $$,
  $$ values ('photo_requests', 'authenticated', 'DELETE'), ('photo_requests', 'service_role', 'SELECT'), ('photo_requests', 'service_role', 'DELETE'),
            ('photo_request_places', 'authenticated', 'SELECT'), ('photo_request_places', 'service_role', 'SELECT') $$, 'the grants on the whole tables');
select set_eq($$ select a.attname::text from pg_catalog.pg_attribute a where a.attrelid = 'cms.photo_requests'::regclass and a.attnum > 0 and not a.attisdropped
     and has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT') $$,
  array['id', 'tenant_id', 'asked', 'shape', 'min_width', 'min_height', 'made_at', 'ends_at', 'closed_at'], 'an editor reads neither the key''s hash nor who made it');
select set_eq($$ select t, col, priv from photo, tests.column_privs('authenticated', ('cms.' || t)::regclass) $$,
  $$ select 'photo_requests'::text as t, c as col, 'INSERT'::text as priv from unnest(array['tenant_id', 'asked', 'key_hash', 'shape', 'min_width', 'min_height', 'ends_at']) c union all
     select 'photo_requests', 'closed_at', 'UPDATE' union all
     select 'photo_request_places', c, 'UPDATE' from unnest(array['state', 'outcome', 'takings', 'taking_until']) c $$,
  'an editor makes and closes a request, and claims and settles a place');
select set_eq($$ select t, col, priv from photo, tests.column_privs('service_role', ('cms.' || t)::regclass) $$,
  $$ select 'photo_requests'::text as t, 'closed_at'::text as col, 'UPDATE'::text as priv union all
     select 'photo_request_places', c, 'INSERT' from unnest(array['tenant_id', 'request_id', 'file_name', 'sender_name']) c union all
     select 'photo_request_places', c, 'UPDATE' from unnest(array['state', 'outcome', 'addresses', 'judgings', 'mime', 'bytes', 'width', 'height', 'sha256']) c $$,
  'service_role makes a place and writes its verdict, and makes no request');
select set_eq($$ select p.tablename::text, p.policyname::text, p.cmd, p.roles::text from pg_catalog.pg_policies p join photo on p.tablename = t where p.schemaname = 'cms' $$,
  $$ values ('photo_requests', 'photo_requests_select_member', 'SELECT', '{authenticated}'), ('photo_requests', 'photo_requests_insert_member', 'INSERT', '{authenticated}'),
            ('photo_requests', 'photo_requests_update_member', 'UPDATE', '{authenticated}'), ('photo_requests', 'photo_requests_delete_member', 'DELETE', '{authenticated}'),
            ('photo_request_places', 'photo_request_places_select_member', 'SELECT', '{authenticated}'),
            ('photo_request_places', 'photo_request_places_update_member', 'UPDATE', '{authenticated}') $$, 'the policies');
select triggers_are('cms', 'photo_requests', array['photo_requests_force_actor', 'photo_requests_check_actor', 'photo_requests_keep', 'photo_requests_forget'], 'whose it is, the one change, and what closing does');
select triggers_are('cms', 'photo_request_places', array['photo_request_places_keep', 'photo_request_places_forget'], 'the states, and the last that waits');
create temporary table fns (f text, r text) on commit drop;
insert into fns values ('open_photo_request', 'authenticated'), ('close_photo_request', 'authenticated'), ('claim_photo', 'authenticated'), ('finish_photo', 'authenticated'),
  ('decline_photo', 'authenticated'), ('worker_photo_request', 'service_role'), ('worker_reserve_photo_place', 'service_role'), ('worker_claim_photo_judging', 'service_role'),
  ('worker_record_photo_verdict', 'service_role'), ('worker_tend_photo_requests', 'service_role'), ('worker_unreported_photos', 'service_role'), ('worker_inbox_orphans', 'service_role');
select set_eq($$ select p.proname::text, r.r from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace join fns on f = p.proname,
       unnest(array['anon', 'authenticated', 'service_role']) r(r) where n.nspname = 'api' and has_function_privilege(r.r, p.oid, 'EXECUTE') $$,
  'select f, r from fns', 'who may call them, and nobody else');
select is_empty($$ select p.proname from pg_catalog.pg_proc p
     where (p.proname in (select f from fns) or p.proname in ('keep_photo_place', 'keep_photo_request', 'forget_photo_request', 'close_photo_requests'))
       and (p.prosecdef or p.proconfig is distinct from array['search_path=""']) $$, 'all SECURITY INVOKER with an empty search_path');
select set_eq($$ select v, a.attname::text from unnest(array['photo_request_list', 'photo_inbox_list', 'photo_inbox_counts']) v, pg_catalog.pg_attribute a
     where a.attrelid = ('api.' || v)::regclass and a.attnum > 0 $$,
  $$ select 'photo_request_list'::text as v, c from unnest(array['id', 'tenant_id', 'asked', 'shape', 'min_width', 'min_height', 'made_on', 'last_day', 'open', 'waiting', 'places_left', 'deleted_on']) c union all
     select 'photo_inbox_list', c from unnest(array['id', 'tenant_id', 'request_id', 'file_name', 'sender_name', 'mime', 'bytes', 'width', 'height', 'waiting_since', 'being_taken']) c union all
     select 'photo_inbox_counts', c from unnest(array['tenant_id', 'waiting']) c $$, 'the views say neither who made a request nor anything of its key');
select is_empty($$ select 1 from cms.feature_switches where feature = 'photo_request' $$, 'the migration leaves it off');

select results_eq($$ select name, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'media-inbox' $$,
  $$ values ('media-inbox'::text, false, 20971520::bigint, array['image/jpeg', 'image/png', 'image/webp']) $$, 'the bucket: private, 20 MB, three types');
select is_empty($$ select policyname from pg_catalog.pg_policies where schemaname = 'storage' and coalesce(qual, '') || coalesce(with_check, '') like '%media-inbox%' $$, 'no policy names it');
select is_empty($$ select policyname from pg_catalog.pg_policies where schemaname = 'storage' and tablename = 'objects'
     and coalesce(qual, with_check) not like '%bucket_id = ''media-private''%' $$, 'and every policy there is, is held to another bucket');
insert into storage.objects (bucket_id, name) values ('media-inbox', tests.tenant('labak') || '/a/b');
create function tests.shut_out(p_who text) returns setof text language plpgsql as $$
begin
  perform set_config('storage.allow_delete_query', 'true', true);
  return next is_empty($q$ select 1 from storage.objects where bucket_id = 'media-inbox' $q$, p_who || ' sees nothing in the bucket');
  return next is(tests.outcome(format($q$ insert into storage.objects (bucket_id, name) values ('media-inbox', %L) $q$, tests.tenant('labak') || '/a/c')) ~ '^42501', true, p_who || ' puts nothing in it');
  return next is_empty($q$ update storage.objects set name = 'x' where bucket_id = 'media-inbox' returning 1 $q$, p_who || ' changes nothing in it');
  return next is_empty($q$ delete from storage.objects where bucket_id = 'media-inbox' returning 1 $q$, p_who || ' deletes nothing from it');
  perform set_config('storage.allow_delete_query', 'false', true);
end $$;
grant execute on function tests.shut_out(text) to anon, authenticated;
savepoint catalog;
select tests.act_as(tests.persona('editor_labak'));
select tests.shut_out('an editor of that very tenant');
select tests.act_as_anon();
select tests.shut_out('anon');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select tests.shut_out('a platform admin');
select tests.act_as_owner();
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects;
select set_config('storage.allow_delete_query', 'false', true);

-- ---------------------------------------------------------------------------
-- 2. Opening one.
select is(tests.open('a'), 'P0001 feature_off', 'the switch is off');
insert into cms.feature_switches (feature, tenant_id) values ('photo_request', tests.tenant('demo'));
select is(tests.open('a'), 'P0001 feature_off', 'another tenant''s switch is not this one''s');
insert into cms.feature_switches (feature, tenant_id) values ('photo_request', tests.tenant('labak'));
savepoint made;
select is(tests.open('a', 'editor_demo'), 'P0001 not_found', 'not in another tenant');
select is(tests.open('a', 'revoked'), 'P0001 not_found', 'nor for somebody who has lost access');
select is(tests.open('a', p_last_day => (now() at time zone 'UTC')::date - 1), 'P0001 last_day', 'a day that is past');
select is(tests.open('a', p_last_day => (now() at time zone 'UTC')::date + 30), 'P0001 last_day', 'a day whose end is past the thirtieth');
create function tests.asked(p_asked text, p_shape text default null, p_width int default null, p_hash text default null) returns text language sql set search_path = ''
as $$ select tests.outcome(pg_catalog.format($s$ select 'opened' from api.open_photo_request(%L, %L, null, %L, %L, null, %L) $s$, tests.tenant('labak'), p_asked, p_shape, p_width, coalesce(p_hash, tests.hash('x')))) $$;
grant execute on function tests.asked(text, text, int, text) to authenticated;
select tests.act_as(tests.persona('editor_labak'));
select is(tests.asked(E' \n') ~ '^23514', true, 'nothing asked');
select is(tests.asked(repeat('ð', 501)) ~ '^23514', true, 'too much asked');
select is(tests.asked(null) ~ '^22023', true, 'null asked');
select is(tests.asked('x', 'round') ~ '^23514', true, 'no such shape');
select is(tests.asked('x', null, 0) ~ '^23514', true, 'no such size');
select is(tests.asked('x', null, null, 'the key itself') ~ '^23514', true, 'something that is no hash is not stored');
select is(tests.outcome(format($$ insert into cms.photo_requests (tenant_id, asked, key_hash, made_by) values (%L, 'x', %L, %L) $$, tests.tenant('labak'), tests.hash('x'), tests.persona('outsider'))) ~ '^42501', true, 'nobody gives the maker');
select is(tests.outcome(format($$ insert into cms.photo_requests (tenant_id, asked, key_hash, ends_at) values (%L, 'x', %L, now() + interval '31 days') $$, tests.tenant('labak'), tests.hash('x'))) ~ '^23514', true, 'or more than 30 days, written straight');
select is(tests.outcome(format($$ insert into cms.photo_request_places (tenant_id, request_id, sender_name) values (%L, gen_random_uuid(), 'x') $$, tests.tenant('labak'))) ~ '^42501', true, 'an editor makes no place');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where slug = 'labak';
select is(tests.open('a'), 'P0001 tenant_inactive', 'a suspended tenant');
rollback to made;
select is(tests.open('a'), 'opened', 'a request');
select is(tests.open('a') ~ '^23505', true, 'a key belongs to one request');
select results_eq($$ select made_by, asked, shape, min_width, min_height, closed_at from cms.photo_requests $$,
  $$ values (tests.persona('editor_labak'), 'Þrjár myndir af inngangi', 'landscape', 1200, null::int, null::timestamptz) $$, 'its maker, and what was asked');
select is((select ends_at from cms.photo_requests), ((now() at time zone 'UTC')::date + 15)::timestamp at time zone 'UTC', 'to the end of the fourteenth day from today');
select is(tests.open('b', p_last_day => (now() at time zone 'UTC')::date + 29), 'opened', 'the furthest day there is');
select is(tests.open('c', p_last_day => (now() at time zone 'UTC')::date), 'opened', 'and today');
select tests.act_as(tests.persona('outsider'));
select results_eq($$ select asked, last_day - made_on, open, waiting, places_left, deleted_on - made_on from api.photo_request_list order by last_day $$,
  $$ values ('Þrjár myndir af inngangi', 0, true, 0, 40, 31), ('Þrjár myndir af inngangi', 14, true, 0, 40, 45), ('Þrjár myndir af inngangi', 29, true, 0, 40, 60) $$, 'the other editor sees them');
select is(tests.outcome('select key_hash from cms.photo_requests limit 1') ~ '^42501', true, 'and not the hash of a key');
select is(tests.outcome('select made_by from cms.photo_requests limit 1') ~ '^42501', true, 'or a maker');
select tests.act_as(tests.persona('editor_demo'));
select is_empty('select 1 from api.photo_request_list', 'another tenant''s editor sees none');
select tests.act_as_owner();
select is(tests.close('a', 'editor_demo'), 'false', 'and closes none');
select is(tests.shown('a') is null, false, 'it is open still');
select tests.open('k' || i) from generate_series(4, 10) i;
select is((select count(*)::int from cms.photo_requests), 10, 'ten');
select is(tests.open('eleventh'), 'P0001 too_many', 'and no more');
select is(tests.open('demo', 'editor_demo', p_tenant => 'demo'), 'opened', 'another tenant has its own ten');
select is(tests.close('b'), 'true', 'one is closed');
select is(tests.open('eleventh'), 'opened', 'and makes room');
rollback to made;

-- ---------------------------------------------------------------------------
-- 3. What the link shows.
select is(tests.shown('nothing'), null, 'a key there never was');
select tests.open('a');
select is(tests.shown('a'), jsonb_build_object('workspace', 'Landssamband bakarameistara', 'asked', 'Þrjár myndir af inngangi', 'last_day', (now() at time zone 'UTC')::date + 14,
  'shape', 'landscape', 'min_width', 1200, 'min_height', null, 'places_left', 40), 'the site, what is asked and for how long, and nobody''s name');
create temporary table one on commit drop as select (tests.reserve('a') ->> 'place')::uuid as id;
grant select on one to public;
select is((tests.shown('a') ->> 'places_left')::int, 39, 'and how many are left');
savepoint opened;
create function tests.shut(p_what text) returns setof text language plpgsql as $$
begin
  return next is(tests.shown('a'), null, p_what);
  return next is(tests.reserve('a'), tests.reserve('nothing'), p_what || ': no place, as for a key there never was');
  return next is(tests.reserve('a', (select id from one)), tests.reserve('nothing', (select id from one)), p_what || ': no address');
  return next is(tests.judge((select id from one), 'a'), tests.judge((select id from one), 'nothing'), p_what || ': and nothing is judged');
end $$;
savepoint opened;
delete from cms.feature_switches where feature = 'photo_request' and tenant_id = tests.tenant('labak');
select tests.shut('the switch is off');
select tests.act_as(tests.persona('editor_labak'));
select is_empty('select 1 from api.photo_request_list', 'and an editor is shown none');
select tests.act_as_owner();
insert into cms.feature_switches (feature) values ('photo_request');
select isnt(tests.shown('a'), null, 'on again, for every tenant, it works');
rollback to opened;
update cms.tenants set status = 'suspended' where slug = 'labak';
select tests.shut('the tenant is suspended');
select is(tests.close('a'), 'true', 'but it can be closed');
rollback to opened;
select tests.pass('14 days');
select isnt(tests.shown('a'), null, 'on its last day it is open');
select tests.pass('1 day');
select tests.shut('its days are over');
rollback to opened;
select tests.close('a');
select tests.shut('it was closed');
rollback to opened;
delete from cms.memberships where user_id = tests.persona('outsider');
select isnt(tests.shown('a'), null, 'another editor''s access is not the link''s');
delete from cms.memberships where user_id = tests.persona('editor_labak');
select tests.shut('its maker has lost access');
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('labak'), tests.persona('editor_labak'));
select tests.shut('given back, for good');
rollback to opened;
alter table cms.memberships disable trigger user;
delete from cms.memberships where user_id = tests.persona('editor_labak');
alter table cms.memberships enable trigger user;
select tests.shut('the membership is asked by itself, whatever the trigger did');
rollback to opened;

-- ---------------------------------------------------------------------------
-- 4. Places and addresses.
select results_eq($$ select p.state, p.outcome, p.file_name, p.sender_name, p.addresses, p.judgings, p.path from cms.photo_request_places p $$,
  $$ select 'reserved', null, 'IMG_1.jpg', 'Jóna', 1, 0, tests.tenant('labak') || '/' || tests.request('a') || '/' || id from one $$, 'a place, with the names as they were given, and a path of the server''s ids');
select is(tests.reserve('a', (select id from one)) ->> 'result', 'reserved', 'a second address');
select is(tests.reserve('a', (select id from one)) ->> 'result', 'reserved', 'and a third');
select is(tests.reserve('a', (select id from one)) ->> 'result', 'gone', 'and no more');
select is((select count(*)::int from cms.photo_request_places), 1, 'on the one place');
select tests.open('b');
select is(tests.reserve('b', (select id from one)) ->> 'result', 'gone', 'a place is of its own request');
select is(tests.reserve('a', gen_random_uuid()) ->> 'result', 'gone', 'one there never was');
select tests.act_as_service();
select is(tests.outcome($$ select api.worker_reserve_photo_place(tests.hash('a'), null, ' ', 'x.jpg') $$) ~ '^23514', true, 'nobody''s name');
select is(tests.outcome($$ select api.worker_reserve_photo_place(tests.hash('a'), null, repeat('x', 81), 'x.jpg') $$) ~ '^23514', true, 'one that is too long');
select is(tests.outcome($$ select api.worker_reserve_photo_place(tests.hash('a'), null, 'x', repeat('x', 201)) $$) ~ '^23514', true, 'a file''s name that is too long');
select tests.act_as_owner();
select is(tests.reserve('a', p_file => null) ->> 'result', 'reserved', 'a file without a name');
rollback to opened;
select tests.send((select id from one));
select is(tests.reserve('a', (select id from one)) ->> 'result', 'there', 'a file that has come needs no other address');
select is((select addresses from cms.photo_request_places), 1, 'and none is counted');
select tests.judge((select id from one), 'a');
select tests.verdict((select id from one), 1, false);
select tests.reserve('a') from generate_series(1, 38);
select is((tests.shown('a') ->> 'places_left')::int, 1, 'a refused one is counted');
select is(tests.reserve('a') ->> 'result', 'reserved', 'the fortieth');
select is(tests.reserve('a') ->> 'result', 'full', 'and no more');
select is((tests.shown('a') ->> 'places_left')::int, 0, 'none is left');
rollback to opened;

-- ---------------------------------------------------------------------------
-- 5. Judging.
select is(tests.judge((select id from one), 'a') ->> 'result', 'missing', 'no file has come');
select is((select judgings from cms.photo_request_places), 0, 'and no judging is used up');
select tests.send((select id from one));
select tests.open('b');
select is(tests.judge((select id from one), 'b') ->> 'result', 'gone', 'another request''s link judges nothing of this one');
select is(tests.judge((select id from one), 'a'), jsonb_build_object('result', 'claimed', 'claim', 1, 'path', (select path from cms.photo_request_places)), 'the first to say so');
select is(tests.judge((select id from one), 'a') ->> 'result', 'busy', 'the second waits');
select is(tests.judge((select id from one)) ->> 'result', 'busy', 'and so does the sweep');
savepoint judging;
select is(tests.verdict((select id from one), 1), 'waiting', 'it is let in');
select results_eq($$ select state, mime, bytes, width, height, sha256, judging_until, waiting_since from cms.photo_request_places $$,
  $$ values ('waiting', 'image/jpeg', 1000::bigint, 800, 600, repeat('a', 64), null::timestamptz, now()) $$, 'with what was found');
select is(tests.verdict((select id from one), 1, false), 'late', 'once');
select is(tests.judge((select id from one), 'a') ->> 'result', 'received', 'the page is told that it has come');
select is(tests.reserve('a', (select id from one)) ->> 'result', 'there', 'and gets no other address for it');
rollback to judging;
select is(tests.verdict((select id from one), 1, false), 'refused', 'or it is refused');
select is(tests.state((select id from one)), 'settled refused', 'and settled');
select is(tests.verdict((select id from one), 1, false), 'refused', 'a judging that comes after it says the same');
select is(tests.verdict((select id from one), 2, false), 'refused', 'whatever its claim');
select is((select num_nonnulls(file_name, sender_name, mime, sha256, judging_until) from cms.photo_request_places), 0, 'with neither name');
select is(tests.judge((select id from one), 'a') ->> 'result', 'refused', 'the page is told so again');
select is(tests.reserve('a', (select id from one)) ->> 'result', 'gone', 'the place is used');
rollback to judging;
select tests.pass('5 minutes');
select is(tests.judge((select id from one), 'a') ->> 'claim', '2', 'one that was cut short is judged again after five minutes');
select is(tests.verdict((select id from one), 1), 'late', 'and the first is too late');
select tests.pass('5 minutes');
select is(tests.judge((select id from one)) ->> 'claim', '3', 'a third time');
select is(tests.judge((select id from one), 'a') ->> 'result', 'busy', 'which is under way');
select tests.pass('5 minutes');
select is(tests.judge((select id from one), 'a') ->> 'result', 'gone', 'and never a fourth');
select is(tests.judge((select id from one)) ->> 'result', 'gone', 'for the sweep either');
rollback to judging;
select tests.close('a');
select is(tests.verdict((select id from one), 1), 'ended', 'the request was closed meanwhile, and the link is not open');
rollback to judging;
select tests.pass('15 days');
select is(tests.verdict((select id from one), 1), 'ended', 'its days ran out meanwhile, before the sweep has been');
select is(tests.judge((select id from one)) ->> 'result', 'gone', 'and the sweep judges nothing after them');
rollback to judging;
select tests.act_as_service();
select is(tests.outcome(format($$ select api.worker_record_photo_verdict(%L, 1, 'image/gif', 1, 1, 1, %L) $$, (select id from one), repeat('a', 64))) ~ '^23514', true, 'no other type is let in');
select is(tests.outcome(format($$ select api.worker_record_photo_verdict(%L, 1, 'image/png', 20971521, 1, 1, %L) $$, (select id from one), repeat('a', 64))) ~ '^23514', true, 'or a larger file');
select is(tests.outcome(format($$ select api.worker_record_photo_verdict(%L, 1, 'image/png', 1, 1, null, %L) $$, (select id from one), repeat('a', 64))) ~ '^23514', true, 'or one with a fact missing');
select tests.act_as_owner();
rollback to opened;

-- ---------------------------------------------------------------------------
-- 6. The tray.
create temporary table two on commit drop as select tests.waiting('a') as id, tests.request('a') as request;
grant select on two to public;
savepoint tray;
select tests.act_as(tests.persona('outsider'));
select results_eq($$ select id, request_id, file_name, sender_name, mime, bytes, width, height, being_taken from api.photo_inbox_list $$,
  $$ select id, request, 'IMG_1.jpg', 'Jóna', 'image/jpeg', 1000::bigint, 800, 600, false from two $$, 'the other editor sees it, and not the one no file has come to');
select results_eq($$ select tenant_id, waiting from api.photo_inbox_counts $$, $$ values (tests.tenant('labak'), 1) $$, 'and that one waits');
select is((select waiting from api.photo_request_list), 1, 'beside its request too');
select tests.act_as(tests.persona('editor_demo'));
select is_empty('select 1 from api.photo_inbox_list', 'another tenant''s editor sees none');
select is_empty('select 1 from api.photo_inbox_counts', 'and is told of none');
select is_empty('select 1 from cms.photo_request_places', 'not even in the table');
select tests.act_as_owner();
select is(tests.claim((select id from two), 'editor_demo'), 'P0001 not_found', 'nor takes it');
select is(tests.claim((select id from two), 'editor_demo', 'demo'), 'gone', 'by their own tenant''s name either');
select is(tests.decline((select id from two), 'editor_demo'), 'P0001 not_found', 'nor declines it');
select is(tests.decline((select id from two), 'editor_demo', 'demo'), 'gone', 'by neither name');
select is(tests.claim((select id from two), 'revoked'), 'P0001 not_found', 'nor does somebody who has lost access');
select is(tests.claim((select id from one)), 'gone', 'one that only is reserved is not taken');
select is(tests.decline((select id from one)), 'gone', 'or declined');
delete from cms.feature_switches where feature = 'photo_request' and tenant_id = tests.tenant('labak');
select is(tests.claim((select id from two)), 'P0001 feature_off', 'with the switch off nothing is taken');
select is(tests.decline((select id from two)), 'P0001 feature_off', 'or declined');
select tests.act_as(tests.persona('editor_labak'));
select is_empty('select 1 from api.photo_inbox_list', 'or shown');
select tests.act_as_owner();
rollback to tray;
update cms.tenants set status = 'suspended' where slug = 'labak';
select is(tests.claim((select id from two)), 'P0001 tenant_inactive', 'nor in a suspended tenant');
select is(tests.decline((select id from two)), 'P0001 tenant_inactive', 'either of them');
rollback to tray;
select tests.act_as(tests.persona('editor_labak'));
select is(api.claim_photo(tests.tenant('labak'), (select id from two)), jsonb_build_object('result', 'claimed', 'claim', 1, 'path', (select path from cms.photo_request_places where id = (select id from two)),
  'file_name', 'IMG_1.jpg', 'mime', 'image/jpeg', 'sha256', repeat('a', 64)), 'taken by the first');
select ok((select being_taken from api.photo_inbox_list), 'which the others see');
select tests.act_as_owner();
select is(tests.claim((select id from two), 'outsider'), 'busy', 'and nobody else takes it meanwhile');
select is(tests.decline((select id from two), 'outsider'), 'busy', 'or declines it');
savepoint taking;
select is(tests.finish((select id from two), 1, true), 'P0001 not_in_library', 'it is not said to be taken when the library has no such file');
select is(tests.finish((select id from two), 1, true, 'editor_demo'), 'false', 'or by another tenant''s editor');
select is(tests.finish((select id from two), 1, false), 'true', 'given back');
select is(tests.decline((select id from two), 'outsider'), 'declined', 'it can be declined');
select is(tests.state((select id from two)), 'settled declined', 'for good');
select is((select num_nonnulls(file_name, sender_name, mime, sha256, waiting_since) from cms.photo_request_places where id = (select id from two)), 0, 'and keeps neither name');
select is(tests.claim((select id from two)), 'gone', 'then it is not taken');
select is(tests.judge((select id from two), 'a') ->> 'result', 'received', 'and whoever sent it is not told');
rollback to taking;
select tests.pass('5 minutes');
select is(tests.claim((select id from two), 'outsider'), 'claimed', 'a taking that was cut short is another''s after five minutes');
select is(tests.finish((select id from two), 1, false), 'false', 'and the first has no say in it');
select tests.register((select id from two));
select is(tests.finish((select id from two), 1, true), 'false', 'none at all');
select is(tests.finish((select id from two), 2, true, 'outsider'), 'true', 'the second settles it');
select is(tests.state((select id from two)), 'settled taken', 'as taken');
select is(tests.claim((select id from two)), 'taken', 'which the next is told');
select is(tests.judge((select id from two), 'a') ->> 'result', 'received', 'and whoever sent it is not');
rollback to taking;
select tests.register((select id from two));
select tests.pass('5 minutes');
select is(tests.decline((select id from two)), 'taken', 'cut short after the file was registered, it was taken, whatever is asked for next');
select is(tests.state((select id from two)), 'settled taken', 'and that is what is written');
rollback to tray;

-- ---------------------------------------------------------------------------
-- 7. The states, whatever is sent. `both` tries a change as an editor and as the server.
create function tests.both(p_place uuid, p_set text) returns text language plpgsql set search_path = '' as $$
declare
  a text;
  b text;
begin
  perform tests.act_as(tests.persona('editor_labak'));
  a := tests.outcome(pg_catalog.format('update cms.photo_request_places set %s where id = %L returning state', p_set, p_place));
  perform tests.act_as_service();
  b := tests.outcome(pg_catalog.format('update cms.photo_request_places set %s where id = %L returning state', p_set, p_place));
  perform tests.act_as_owner();
  return pg_catalog.left(a, 5) || ' ' || pg_catalog.left(b, 5);
end $$;
select is(tests.both((select id from one), $$ state = 'waiting' $$), '23514 23514', 'a file is not let in without its facts');
select is(tests.both((select id from one), $$ state = 'settled' $$), '23514 23514', 'or settled without an end');
select is(tests.both((select id from one), $$ state = 'settled', outcome = 'taken' $$), '23514 23514', 'what never came is not taken');
select is(tests.both((select id from one), $$ state = 'settled', outcome = 'declined' $$), '23514 23514', 'or declined');
select is(tests.both((select id from two), $$ state = 'reserved' $$), '23514 23514', 'what waits does not go back');
select is(tests.both((select id from two), $$ state = 'settled', outcome = 'refused' $$), '23514 23514', 'and is not refused any more');
select is(tests.both((select id from two), $$ state = 'settled', outcome = 'taken' $$), 'P0001 P0001', 'or taken without a file in the library');
select is(tests.both((select id from two), $$ sha256 = repeat('b', 64) $$), '42501 23514', 'its hash is the one that was judged');
select is(tests.both((select id from two), $$ sender_name = 'Annar' $$), '42501 42501', 'and its names are as they were given');
select is(tests.both((select id from two), $$ path = 'x' $$) ~ '^42(501|8C9) 42(501|8C9)$', true, 'and its path');
select is(tests.both((select id from two), $$ addressed_at = now() $$), '42501 42501', 'the times are nobody''s to give');
update cms.photo_request_places set state = 'settled', outcome = 'expired' where id = (select id from one);
select is(tests.both((select id from one), $$ outcome = 'refused' $$), '23514 23514', 'what is settled is settled');
select is(tests.both((select id from one), $$ state = 'reserved', outcome = null $$), '23514 23514', 'for good');
select tests.act_as(tests.persona('editor_labak'));
update cms.photo_request_places set takings = 77, taking_until = now() + interval '1 year' where id = (select id from two);
select results_eq($$ select takings, taking_until - now() from cms.photo_request_places where id = (select id from two) $$, $$ values (1, interval '5 minutes') $$, 'a claim written straight is the next, and holds five minutes');
select is(tests.outcome($$ update cms.photo_request_places set takings = 78 where id = (select id from two) $$) ~ '^23514', true, 'and is nobody else''s meanwhile');
select is(tests.outcome($$ update cms.photo_requests set closed_at = now() - interval '1 year' returning closed_at = now() $$), 'true', 'a request is closed when it is closed');
select is(tests.outcome($$ update cms.photo_requests set closed_at = null returning 1 $$) ~ '^23514', true, 'and stays closed');
select tests.act_as_service();
select is(tests.outcome('delete from cms.photo_request_places') ~ '^42501', true, 'a place is not deleted by itself');
select is(tests.outcome($$ update cms.photo_requests set asked = 'x' $$) ~ '^42501', true, 'nor what was asked changed');
select tests.act_as_owner();
rollback to tray;

-- ---------------------------------------------------------------------------
-- 8. Closing, the days, and the sweep.
select is(tests.close('a', 'outsider'), 'true', 'another editor of the tenant closes it');
select is(tests.state((select id from one)), 'settled expired', 'what was reserved is settled');
select is(tests.state((select id from two)), 'waiting', 'and what waits, waits');
select is(tests.close('a'), 'false', 'once');
select tests.act_as(tests.persona('editor_labak'));
select results_eq('select open, waiting, deleted_on - made_on from api.photo_request_list', $$ values (false, 1, 30) $$, 'it is listed for the file, until 30 days from now');
select tests.act_as_owner();
select is(tests.decline((select id from two)), 'declined', 'the last of them is settled');
select is_empty('select 1 from cms.photo_requests union all select 1 from cms.photo_request_places', 'and the request is gone, with the names and all');
rollback to tray;
select tests.open('b');
select tests.reserve('b');
select tests.close('b');
select is(tests.request('b'), null, 'with nothing waiting it is gone as it is closed');
rollback to tray;
delete from cms.memberships where user_id = tests.persona('editor_labak');
select is(tests.state((select id from two)), 'waiting', 'a file of a request whose maker has left still waits');
select is(tests.decline((select id from two), 'outsider'), 'declined', 'for the others');
rollback to tray;

select is(tests.tend(), '{"ended": 0, "lapsed": 0, "expired": 0}'::jsonb, 'nothing is due');
select is_empty('select tests.orphans()', 'and every object is named');
insert into storage.objects (bucket_id, name) values ('media-inbox', 'left/over'), ('media-private', tests.tenant('labak') || '/x/y.jpg');
select set_eq('select tests.orphans()', array['left/over'], 'but for one that no place names, in this bucket alone');
select tests.send((select id from one));
select is_empty('select tests.unreported()', 'a file whose address is new may still be reported');
select tests.pass('10 minutes');
select set_eq('select tests.unreported()', 'select id from one', 'after ten minutes the sweep looks');
savepoint unreported;
select tests.judge((select id from one));
select is_empty('select tests.unreported()', 'and not while it is judged');
select tests.pass('5 minutes');
select set_eq('select tests.unreported()', 'select id from one', 'again when that was cut short');
select tests.judge((select id from one));
select tests.pass('5 minutes');
select tests.judge((select id from one));
select tests.pass('5 minutes');
select is_empty('select tests.unreported()', 'and not after the third');
select is(tests.tend() ->> 'lapsed', '0', 'it is left until its address can bring nothing more');
select tests.pass('26 hours');
select is(tests.tend() ->> 'lapsed', '1', 'and is settled then');
select set_eq('select tests.orphans()', $$ select 'left/over' union all select path from cms.photo_request_places where id = (select id from one) $$, 'its file is named by nothing');
rollback to unreported;
select tests.pass('26 hours');
select is(tests.tend() ->> 'lapsed', '0', 'one whose file has come is judged first, however late');
rollback to tray;
select tests.pass('25 hours 59 minutes');
select is(tests.tend() ->> 'lapsed', '0', 'a place an upload may still reach');
select tests.pass('1 minute');
select is(tests.tend(), '{"ended": 0, "lapsed": 1, "expired": 0}'::jsonb, 'and one that none does');
select is(tests.state((select id from two)), 'waiting', 'what waits is not touched');
rollback to tray;
update cms.tenants set status = 'suspended' where slug = 'labak';
delete from cms.feature_switches;
select tests.pass('15 days');
select is(tests.tend(), '{"ended": 1, "lapsed": 0, "expired": 0}'::jsonb, 'its days are over, whatever became of the tenant and the switch');
select is(tests.state((select id from one)), 'settled expired', 'what was reserved is settled');
select tests.pass('29 days');
select is(tests.tend() ->> 'expired', '0', 'what waits has its thirty days');
select tests.pass('1 day');
select is(tests.tend() ->> 'expired', '1', 'and no more');
select is_empty('select 1 from cms.photo_requests', 'the request is gone with it');
select set_eq('select tests.orphans()', 'select name from storage.objects', 'and its files are named by nothing');
rollback to tray;
select tests.close('a');
select tests.pass('30 days');
select tests.claim((select id from two));
select is(tests.tend() ->> 'expired', '0', 'closed early, the thirty days run from then; what is being taken is left alone');
select tests.pass('5 minutes');
select tests.register((select id from two));
select is(tests.tend() ->> 'expired', '1', 'until that is over');
select is_empty('select 1 from cms.photo_requests', 'and nothing is left');
rollback to tray;
select tests.act_as(tests.persona('editor_labak'));
select is(tests.outcome('select api.worker_tend_photo_requests()') ~ '^42501', true, 'an editor calls none of the server''s');
select is(tests.outcome('select api.worker_photo_request(tests.hash($$a$$))') ~ '^42501', true, 'not even to read');
select tests.act_as_anon();
select is(tests.outcome('select 1 from api.photo_inbox_list') ~ '^42501', true, 'and anon reads nothing');
select is(tests.outcome('select api.worker_photo_request(tests.hash($$a$$))') ~ '^42501', true, 'and calls nothing');
select tests.act_as_owner();
select lives_ok($$ delete from cms.photo_requests $$, 'the owner takes the rows');
select is_empty('select 1 from cms.photo_request_places', 'and the places go with them');

select * from finish();
rollback;
