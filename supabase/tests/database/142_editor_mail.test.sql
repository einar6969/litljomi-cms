-- supabase/tests/database/142_editor_mail.test.sql
-- Editor mail (20261229120000_editor_mail.sql; decision 113, point 3; architecture §4.3, §4.5, §4.6):
-- cms.editor_mails, the switches `publish_mail` and `help_request`, and the four functions.
--   1. Catalog: the table, its grants, RLS and no policy; the functions and who may call them; the
--      switches' names.
--   2. Who reaches it: service_role through the functions; nobody else, by table or by function.
--   3. A request for help: the membership, the switch, the tenant's state, the limits.
--   4. How a sending is recorded, and what may be claimed again.
--   5. The receipt: only for a request whose mail was sent, and to its own sender.
--   6. A publish's mails: the recipient is the request's own editor; every refusal; once.
--   7. What is due: the hour, the three hours, the newest request, the second mail, the 72 hours; that
--      nothing takes a place which can't be due; and the tenants in turn.
--   8. The state: which mail each state a publish can be in calls for, if any, and that what is listed
--      has api.publication_status's own columns.
-- Claims at once are in apps/cms/src/privileged/mail/__tests__: a publish's in
-- publish-mail.integration.test.ts, requests for help and their limits in help.integration.test.ts.
--
-- Fixtures (owner context; tests.k('xxxx') = 00000000-0000-4000-8000-00000000xxxx), tenant labak with
-- one active site, 5c01. Times are minutes before now(), which is the transaction's start and so the
-- same throughout: tests.ago(90) is an hour and a half ago. tests.publish(n, age) makes entry c9nn
-- with revision d9nn committed `age` minutes ago, its request e9nn, and release b9nn (number n)
-- delivered and confirmed on the site half a minute later.
begin;
\ir _helpers.sql
select no_plan();

create function tests.k(p_key text) returns uuid language sql immutable set search_path = ''
as $$ select ('00000000-0000-4000-8000-00000000' || p_key)::uuid $$;
create function tests.nn(p_prefix text, p_n int) returns uuid language sql immutable set search_path = ''
as $$ select tests.k(p_prefix || '9' || pg_catalog.lpad(p_n::text, 2, '0')) $$;
create function tests.ago(p_minutes numeric) returns timestamptz language sql stable set search_path = ''
as $$ select pg_catalog.now() - p_minutes * interval '1 minute' $$;
-- A statement's SQLSTATE, or 'ok'.
create function tests.state(p_sql text) returns text
language plpgsql set search_path = '' as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;

select tests.seed();
alter table cms.publish_requests disable trigger user;
alter table cms.drafts disable trigger user;

insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
values (tests.k('5c01'), tests.tenant('labak'), 'https://a.example.is', 'https://a.example.is/api', gen_random_uuid(), true);

create function tests.publish(p_n int, p_age numeric, p_tenant text default 'labak', p_by text default 'editor_labak') returns void
language sql set search_path = '' as $$
  insert into cms.entries (id, tenant_id, type, created_by)
  values (tests.nn('c', p_n), tests.tenant(p_tenant), 'news', tests.persona(p_by));
  insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by, version)
  values (tests.nn('c', p_n), tests.tenant(p_tenant), 1, '{}', 'Draft', tests.persona(p_by), 2);
  insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by, committed_at)
  values (tests.nn('d', p_n), tests.tenant(p_tenant), tests.nn('c', p_n), 1, 1, '{}', 'Title ' || p_n, tests.persona(p_by), tests.ago(p_age));
  insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at)
  values (tests.nn('b', p_n), tests.tenant(p_tenant), p_n, 'delivered', 'x', tests.ago(p_age - 0.2), tests.ago(p_age - 0.5));
  insert into cms.publish_requests (id, tenant_id, entry_id, action, requested_by, requested_at, status, revision_id, release_id)
  values (tests.nn('e', p_n), tests.tenant(p_tenant), tests.nn('c', p_n), 'publish', tests.persona(p_by), tests.ago(p_age + 0.1), 'committed',
          tests.nn('d', p_n), tests.nn('b', p_n));
  insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at)
  select tests.nn('b', p_n), s.id, s.tenant_id, 'ok', 1, tests.ago(p_age - 0.5), 'ok', tests.ago(p_age - 1)
  from cms.sites s where s.tenant_id = tests.tenant(p_tenant) and s.active;
$$;

-- The site has, or has not, confirmed a publish's own delivery.
create function tests.live(p_n int, p_ok boolean) returns void language sql set search_path = '' as $$
  update cms.site_deliveries set live_status = case when p_ok then 'ok' else 'not_confirmed' end,
         live_confirmed_at = case when p_ok then tests.ago(1) end
  where release_id = tests.nn('b', p_n)
$$;
-- A publish's first mail, sent.
create function tests.sent(p_n int) returns void language sql set search_path = '' as $$
  insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, state, attempted_at, sent_at)
  select r.tenant_id, r.requested_by, 'publish_unconfirmed', r.id, 'sent', tests.ago(20), tests.ago(20)
  from cms.publish_requests r where r.id = tests.nn('e', p_n)
$$;
-- The ids of what is due now, in the order it is to be sent.
create function tests.turns(p_limit int default 20) returns text
language sql set search_path = '' as $$
  select coalesce(pg_catalog.string_agg(pg_catalog.right(p.value ->> 'request_id', 4), ' ' order by p.ordinality), '')
  from pg_catalog.jsonb_array_elements(api.editor_mail_due(pg_catalog.now(), p_limit) -> 'publishes') with ordinality as p
$$;
-- What is due now, or `p_later` minutes from now: 'e901:publish_unconfirmed e902:publish_resolved', or ''.
create function tests.due(p_later numeric default 0) returns text
language sql set search_path = '' as $$
  select coalesce(pg_catalog.string_agg(pg_catalog.right(p ->> 'request_id', 4) || ':' || (p ->> 'mail'), ' ' order by p ->> 'request_id', p ->> 'mail'), '')
  from pg_catalog.jsonb_array_elements(api.editor_mail_due(tests.ago(-p_later)) -> 'publishes') as p
$$;
create function tests.claim(p_kind text, p_subject uuid, p_later numeric default 0) returns text
language sql set search_path = '' as $$ select api.editor_mail_claim(p_kind, p_subject, tests.ago(-p_later)) ->> 'result' $$;
-- The row of a kind about a subject.
create function tests.mail(p_kind text, p_subject uuid) returns cms.editor_mails
language sql set search_path = '' as $$ select m from cms.editor_mails m where m.kind = p_kind and m.subject_id = p_subject $$;
create function tests.finish(p_kind text, p_subject uuid, p_sent boolean, p_later numeric default 0) returns text
language sql set search_path = '' as $$
  select api.editor_mail_finish((tests.mail(p_kind, p_subject)).id, (tests.mail(p_kind, p_subject)).attempts, p_sent, tests.ago(-p_later))
$$;
-- A request for help by a persona: its result, and the request's id kept under a name.
create temporary table asked (name text primary key, subject_id uuid not null);
grant select, insert on asked to service_role;
create function tests.ask(p_name text, p_persona text, p_tenant text default 'labak') returns text
language plpgsql set search_path = '' as $$
declare v jsonb := api.editor_mail_claim_help(tests.tenant(p_tenant), tests.persona(p_persona));
begin
  if v ? 'subject_id' then insert into pg_temp.asked values (p_name, (v ->> 'subject_id')::uuid); end if;
  return v ->> 'result';
end $$;
create function tests.asked(p_name text) returns uuid language sql set search_path = ''
as $$ select subject_id from pg_temp.asked where name = p_name $$;
-- Makes a change as the owner, asks as the worker, and undoes both; the caller's role is as it was.
create function tests.given(p_sql text, p_query text) returns text
language plpgsql set search_path = '' as $$
declare v text;
begin
  perform tests.act_as_owner();
  execute p_sql;
  perform tests.act_as_service();
  execute 'select (' || p_query || ')::text' into v;
  raise exception using errcode = 'ZZ001', message = coalesce(v, 'null');
exception when sqlstate 'ZZ001' then
  return sqlerrm;
end $$;
-- After a change by the owner: the mail a publish's state calls for, and whether the worker's columns for
-- it equal the view's as its editor reads them. 'first: same' for the first mail; 'second: same' for the
-- second, once the first was sent; 'neither'; or what differs. All of it is undone.
create function tests.parity(p_sql text, p_n int default 60, p_tenant text default 'labak', p_by text default 'editor_labak') returns text
language plpgsql set search_path = '' as $$
declare v_worker jsonb; v_view jsonb; v_mail text := 'first'; v text;
begin
  perform tests.act_as_owner();
  execute p_sql;
  perform tests.act_as_service();
  select p into v_worker from pg_catalog.jsonb_array_elements(api.editor_mail_due(pg_catalog.now()) -> 'publishes') as p
  where (p ->> 'request_id')::uuid = tests.nn('e', p_n);
  if v_worker is null then
    v_mail := 'second';
    perform tests.act_as_owner();
    perform tests.sent(p_n);
    perform tests.act_as_service();
    select p into v_worker from pg_catalog.jsonb_array_elements(api.editor_mail_due(pg_catalog.now()) -> 'publishes') as p
    where (p ->> 'request_id')::uuid = tests.nn('e', p_n);
  end if;
  if v_worker ->> 'mail' is distinct from (case v_mail when 'first' then 'publish_unconfirmed' else 'publish_resolved' end) and v_worker is not null then
    v_mail := 'the wrong mail, ' || (v_worker ->> 'mail');
  end if;
  v_worker := v_worker - 'mail';
  perform tests.act_as(tests.persona(p_by));
  select pg_catalog.to_jsonb(s) into v_view from api.publication_status s where s.entry_id = tests.nn('c', p_n);
  v := case when v_worker is null then 'neither'
            when v_view is null then 'the view has no row'
            when v_worker = v_view then v_mail || ': same'
            else (select pg_catalog.string_agg(w.key || ': ' || w.value::text || ' <> ' || coalesce((v_view -> w.key)::text, 'absent'), '; ' order by w.key)
                  from pg_catalog.jsonb_each(v_worker) w where w.value is distinct from v_view -> w.key)
                 || coalesce('; only in the view: ' || (select pg_catalog.string_agg(k, ', ') from pg_catalog.jsonb_object_keys(v_view) k where not v_worker ? k), '') end;
  raise exception using errcode = 'ZZ001', message = v;
exception when sqlstate 'ZZ001' then
  return sqlerrm;
end $$;
-- One column of the worker's row for a publish, after a change by the owner; both are undone.
create function tests.col(p_sql text, p_column text, p_n int default 60) returns text
language sql set search_path = '' as $$
  select tests.given(p_sql, pg_catalog.format(
    $q$ select p ->> %L from pg_catalog.jsonb_array_elements(api.editor_mail_due(pg_catalog.now()) -> 'publishes') as p where (p ->> 'request_id')::uuid = tests.nn('e', %s) $q$,
    p_column, p_n))
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;
revoke execute on function tests.seed() from anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. Catalog.
select columns_are('cms', 'editor_mails',
  array['id', 'tenant_id', 'user_id', 'kind', 'subject_id', 'state', 'attempts', 'created_at', 'attempted_at', 'sent_at'],
  'editor_mails holds ids, a kind, a state, a count and times: no address, subject line or text');
select is_empty($$ select a.attname from pg_catalog.pg_attribute a
  where a.attrelid = 'cms.editor_mails'::regclass and a.attnum > 0 and not a.attisdropped
    and a.atttypid not in ('uuid'::regtype, 'timestamptz'::regtype, 'int4'::regtype)
    and a.attname not in ('kind', 'state') $$,
  'its only text columns are the kind and the state, each one of a known few');
select is(tests.state($$ insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, attempted_at) values (tests.tenant('labak'), tests.persona('editor_labak'), 'newsletter', gen_random_uuid(), now()) $$),
  '23514', 'an unknown kind is refused');
select is(tests.state($$ insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, attempted_at, state) values (tests.tenant('labak'), tests.persona('editor_labak'), 'help_request', gen_random_uuid(), now(), 'queued') $$),
  '23514', 'an unknown state is refused');
select is(tests.state($$ insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, attempted_at, attempts) values (tests.tenant('labak'), tests.persona('editor_labak'), 'help_request', gen_random_uuid(), now(), 4) $$),
  '23514', 'a fourth attempt is refused');
select col_is_unique('cms', 'editor_mails', array['kind', 'subject_id', 'user_id'], 'one row per kind, subject and account');
select fk_ok('cms', 'editor_mails', array['tenant_id'], 'cms', 'tenants', array['id'], 'tenant_id references tenants');
select ok((select c.relrowsecurity from pg_class c where c.oid = 'cms.editor_mails'::regclass)
          and not exists (select 1 from pg_catalog.pg_policies where schemaname = 'cms' and tablename = 'editor_mails'),
  'editor_mails: RLS on, and no policy lets an API role past it');
select is_empty($$ select p.privilege_type from pg_catalog.pg_class c, pg_catalog.aclexplode(c.relacl) p
  where c.oid = 'cms.editor_mails'::regclass and p.grantee <> 'postgres'::regrole and p.grantee <> 'service_role'::regrole $$,
  'editor_mails: only service_role is granted anything on the table');
select table_privs_are('cms', 'editor_mails', 'service_role', array['SELECT'], 'service_role: select, and no table-wide insert, update, delete or truncate');
select set_eq($$ select col, priv from tests.column_privs('service_role', 'cms.editor_mails') $$,
  $$ values ('tenant_id', 'INSERT'), ('user_id', 'INSERT'), ('kind', 'INSERT'), ('subject_id', 'INSERT'), ('attempted_at', 'INSERT'),
            ('state', 'UPDATE'), ('attempts', 'UPDATE'), ('attempted_at', 'UPDATE'), ('sent_at', 'UPDATE') $$,
  'service_role inserts whom, what and about what, and updates how the sending went; never created_at, which the limits count');
select is_empty($$ select 'authenticated', * from tests.column_privs('authenticated', 'cms.editor_mails')
                   union all select 'anon', * from tests.column_privs('anon', 'cms.editor_mails') $$,
  'no column of it for authenticated or anon');
select is((select count(*)::int from pg_proc p
           where p.oid in ('api.editor_mail_due(timestamptz, int)'::regprocedure, 'api.editor_mail_claim(text, uuid, timestamptz)'::regprocedure,
                           'api.editor_mail_claim_help(uuid, uuid)'::regprocedure, 'api.editor_mail_finish(uuid, int, boolean, timestamptz)'::regprocedure)
             and not p.prosecdef and p.proconfig = array['search_path=""']), 4,
  'the four functions are SECURITY INVOKER with search_path = ''''');
select set_eq($$ select p.proname::text, a.grantee::regrole::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace, aclexplode(p.proacl) a
                 where n.nspname = 'api' and p.proname like 'editor\_mail\_%' $$,
  $$ select f, g from unnest(array['editor_mail_due', 'editor_mail_claim', 'editor_mail_claim_help', 'editor_mail_finish', 'editor_mail_withdrawals_due', 'editor_mail_publications_due', 'editor_mail_answers_due']) as f, unnest(array['postgres', 'service_role']) as g $$,
  'api holds exactly seven editor_mail_* functions (the fifth is 153''s, the sixth 156''s, the seventh 157''s), each for service_role only');
select is((select p.provolatile from pg_proc p where p.oid = 'api.editor_mail_due(timestamptz, int)'::regprocedure), 's', 'what is due only reads');
select lives_ok($$ insert into cms.feature_switches (feature, tenant_id)
                   select f, null from unnest(array['status_by_content', 'retention_expiry', 'housekeeping_off', 'shared_releases',
                                                    'send_again', 'asset_undo', 'publish_mail', 'help_request', 'scheduled_withdrawal', 'scheduled_publishing', 'link_check',
                                                    'shared_preview', 'share_card', 'photo_request']) as f $$,
  'the six switches of decision 107 are still known, the two of editor mail, those of a chosen time, the link check''s, the shared preview''s, the share card''s and the photo request''s');
delete from cms.feature_switches;
select is(tests.state($$ insert into cms.feature_switches (feature) values ('editor_mail') $$), '23514', 'any other name is still refused');
select is_empty($$ select 1 from cms.feature_switches union all select 1 from cms.editor_mails $$, 'the migration leaves both switches off and the record empty');

-- ---------------------------------------------------------------------------
-- 2. Who reaches it.
select tests.act_as(tests.persona('editor_labak'));
select is(tests.state($$ select 1 from cms.editor_mails $$), '42501', 'an editor cannot read the record');
select is(tests.state($$ insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, attempted_at) values (tests.tenant('labak'), tests.persona('editor_labak'), 'help_request', gen_random_uuid(), now()) $$),
  '42501', 'or write it');
select is(tests.state($$ select api.editor_mail_due(now()) $$), '42501', 'or ask what is due');
select is(tests.state($$ select api.editor_mail_claim('help_receipt', gen_random_uuid(), now()) $$), '42501', 'or claim a mail');
select is(tests.state($$ select api.editor_mail_claim_help(tests.tenant('labak'), tests.persona('editor_labak')) $$), '42501',
  'or claim a request for help: only privileged code does, once it has verified the session');
select is(tests.state($$ select api.editor_mail_finish(gen_random_uuid(), 1, true, now()) $$), '42501', 'or record a sending');
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is(tests.state($$ select 1 from cms.editor_mails $$), '42501', 'a platform admin at aal2 cannot read the record');
select is(tests.state($$ select api.editor_mail_due(now()) $$), '42501', 'or ask what is due');
select is(tests.state($$ select api.editor_mail_claim_help(tests.tenant('labak'), tests.persona('platform_admin')) $$), '42501', 'or claim a request');
select tests.act_as_anon();
select is(tests.state($$ select 1 from cms.editor_mails $$), '42501', 'anon cannot read the record');
select is(tests.state($$ select api.editor_mail_due(now()) $$), '42501', 'or ask what is due');
select is(tests.state($$ select api.editor_mail_claim('help_receipt', gen_random_uuid(), now()) $$), '42501', 'or claim a mail');
select is(tests.state($$ select api.editor_mail_claim_help(tests.tenant('labak'), tests.persona('editor_labak')) $$), '42501', 'or claim a request');
select is(tests.state($$ select api.editor_mail_finish(gen_random_uuid(), 1, true, now()) $$), '42501', 'or record a sending');
select tests.act_as_service();
select is(tests.state($$ insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, attempted_at, created_at) values (tests.tenant('labak'), tests.persona('editor_labak'), 'help_request', gen_random_uuid(), now(), now() - interval '2 days') $$),
  '42501', 'service_role cannot date a row: the limits count the database''s own clock');
select is(tests.state($$ insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, attempted_at, state) values (tests.tenant('labak'), tests.persona('editor_labak'), 'help_request', gen_random_uuid(), now(), 'sent') $$),
  '42501', 'or insert one as already sent');
select is(tests.state($$ delete from cms.editor_mails $$), '42501', 'or delete from the record');
select is(tests.state($$ truncate cms.editor_mails $$), '42501', 'or truncate it');
select is(tests.state($$ update cms.editor_mails set user_id = tests.persona('outsider') $$), '42501', 'or change whom a mail was to');
select is(tests.state($$ update cms.editor_mails set created_at = now() - interval '2 days' $$), '42501', 'or when it was asked for');
select is(tests.state($$ insert into cms.feature_switches (feature) values ('help_request') $$), '42501', 'or turn either switch on');

-- ---------------------------------------------------------------------------
-- 3. A request for help.
select is(tests.ask('off', 'editor_labak'), 'feature_off', 'with the switch off, a member''s request is refused by the database');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('help_request', tests.tenant('labak'));
select tests.act_as_service();
select is(tests.ask('x', 'editor_demo'), 'not_found', 'an editor of another tenant is no member of this one');
select is(tests.ask('x', 'outsider'), 'not_found', 'nor is an account with no tenant');
select is(tests.ask('x', 'revoked'), 'not_found', 'nor one whose membership ended');
select is(tests.ask('x', 'platform_admin'), 'not_found', 'nor a platform admin without a membership');
select is(api.editor_mail_claim_help(gen_random_uuid(), tests.persona('editor_labak')) ->> 'result', 'not_found', 'a tenant that does not exist');
select is(tests.ask('x', 'editor_demo', 'demo'), 'feature_off', 'the switch is the tenant''s: another tenant''s member is still refused in their own');
select is(tests.state($$ select api.editor_mail_claim_help(null, tests.persona('editor_labak')) $$), '22023', 'the tenant is required');
select is(tests.state($$ select api.editor_mail_claim_help(tests.tenant('labak'), null) $$), '22023', 'and the account');
select is_empty($$ select 1 from cms.editor_mails $$, 'a refusal records nothing');
select is(tests.ask('a', 'editor_labak'), 'claimed', 'a member''s request is claimed');
select results_eq($$ select tenant_id, user_id, kind, subject_id, state, attempts, created_at, sent_at from cms.editor_mails $$,
  $$ select tests.tenant('labak'), tests.persona('editor_labak'), 'help_request', tests.asked('a'), 'sending', 1, now(), null::timestamptz $$,
  'as one row: the tenant, the account, a new id of its own, and nothing of what was written');
select tests.act_as_owner();
update cms.tenants set status = 'suspended' where id = tests.tenant('labak');
select tests.act_as_service();
select is(tests.ask('x', 'editor_labak'), 'tenant_inactive', 'a suspended tenant''s editors are refused');
select tests.act_as_owner();
update cms.tenants set status = 'active' where id = tests.tenant('labak');
-- Four more members, so that the tenant's limit can be reached without any account's own.
insert into cms.memberships (tenant_id, user_id) values
  (tests.tenant('labak'), tests.persona('outsider')), (tests.tenant('labak'), tests.persona('platform_admin')),
  (tests.tenant('labak'), tests.persona('revoked')), (tests.tenant('labak'), tests.persona('editor_demo'));
insert into cms.feature_switches (feature, tenant_id) values ('help_request', tests.tenant('demo'));
select tests.act_as_service();
select is((select count(*)::int from generate_series(2, 5) n where tests.ask('a' || n, 'editor_labak') = 'claimed'), 4, 'four more from the same account within the hour: five');
select is(tests.ask('x', 'editor_labak'), 'rate_limited', 'not a sixth');
select is(tests.ask('d1', 'editor_demo', 'demo'), 'claimed', 'the account''s limit is its own: another account asks, in another tenant');
select tests.act_as_owner();
update cms.editor_mails set created_at = now() - interval '61 minutes' where subject_id = tests.asked('a');
select tests.act_as_service();
select is(tests.ask('a6', 'editor_labak'), 'claimed', 'an hour after the first there is room for one');
select is(tests.ask('x', 'editor_labak'), 'rate_limited', 'and for no more');
select is((select count(*)::int from unnest(array['outsider', 'platform_admin', 'revoked']) p, generate_series(1, 4) n where tests.ask(p || n, p) = 'claimed'), 12,
  'three colleagues ask four times each: eighteen in the tenant in a day');
select is(tests.ask('e1', 'editor_demo'), 'claimed', 'a fourth colleague: nineteen (their request in the other tenant counts for their hour, not for this tenant)');
select is(tests.ask('o5', 'outsider'), 'claimed', 'the twentieth');
select is(tests.ask('x', 'platform_admin'), 'rate_limited', 'the tenant''s twenty-first is refused, from an account with room of its own');
select is(tests.ask('d2', 'editor_demo', 'demo'), 'claimed', 'another tenant is not held back by it');
select tests.act_as_owner();
update cms.editor_mails set created_at = now() - interval '25 hours' where subject_id = tests.asked('a');
select tests.act_as_service();
select is(tests.ask('p5', 'platform_admin'), 'claimed', 'a day after the tenant''s first there is room for one');
select tests.act_as_owner();
delete from cms.editor_mails where subject_id not in (tests.asked('a'), tests.asked('a2'), tests.asked('a3'));
delete from cms.memberships where tenant_id = tests.tenant('labak') and user_id <> tests.persona('editor_labak');
delete from cms.feature_switches where tenant_id = tests.tenant('demo');
update cms.editor_mails set created_at = now();

-- ---------------------------------------------------------------------------
-- 4. How a sending is recorded.
select tests.act_as_service();
select is(tests.state($$ select api.editor_mail_finish(null, 1, true, now()) $$), '22023', 'the mail is required');
select is(api.editor_mail_finish(gen_random_uuid(), 1, true, now()), 'stale', 'a mail that does not exist: nothing recorded');
select is(api.editor_mail_finish((tests.mail('help_request', tests.asked('a'))).id, 2, true, now()), 'stale', 'another attempt than the row is at: nothing recorded');
select is(tests.finish('help_request', tests.asked('a'), true), 'sent', 'the request''s mail went out');
select results_eq($$ select state, attempts, sent_at from cms.editor_mails where subject_id = tests.asked('a') $$,
  $$ values ('sent', 1, now()) $$, 'recorded as sent, at the caller''s clock');
select is(api.editor_mail_finish((tests.mail('help_request', tests.asked('a'))).id, 1, false, now()), 'stale', 'a second answer for the same attempt changes nothing');
select is((tests.mail('help_request', tests.asked('a'))).state, 'sent', 'it is still sent');
select is(tests.finish('help_request', tests.asked('a2'), false), 'failed', 'a request whose mail failed is failed for good: its text is stored nowhere');
select is(tests.state($$ select api.editor_mail_claim('help_request', tests.asked('a2'), now()) $$), '22023', 'a request for help is never claimed a second time: the kind is refused');

-- ---------------------------------------------------------------------------
-- 5. The receipt.
select is(tests.claim('help_receipt', gen_random_uuid()), 'not_found', 'no receipt for a request that does not exist');
select is(tests.claim('help_receipt', tests.asked('a2')), 'not_found', 'or for one whose mail failed');
select is(tests.claim('help_receipt', tests.asked('a3')), 'not_found', 'or for one still being sent');
select is(tests.state($$ select api.editor_mail_claim('help_receipt', null, now()) $$), '22023', 'the subject is required');
select is(tests.state($$ select api.editor_mail_claim('digest', gen_random_uuid(), now()) $$), '22023', 'an unknown kind is refused');
select is(api.editor_mail_claim('help_receipt', tests.asked('a'), now()) - 'id',
  jsonb_build_object('result', 'claimed', 'attempt', 1, 'tenant_id', tests.tenant('labak'), 'tenant_slug', 'labak',
                     'tenant_name', 'Landssamband bakarameistara', 'user_id', tests.persona('editor_labak')),
  'the receipt of a request whose mail was sent: to its own sender, in its own tenant, neither named by the caller');
select is(tests.claim('help_receipt', tests.asked('a')), 'duplicate', 'claimed once');
select is(tests.finish('help_receipt', tests.asked('a'), false), 'retry', 'its sending failed: it has attempts left');
select is(tests.claim('help_receipt', tests.asked('a'), 9), 'duplicate', 'not claimed again nine minutes later');
select is(api.editor_mail_due(tests.ago(-9)) -> 'receipts', '[]'::jsonb, 'nor listed');
select is(api.editor_mail_due(tests.ago(-10)) -> 'receipts', jsonb_build_array(jsonb_build_object('subject_id', tests.asked('a'))), 'listed ten minutes later');
-- Only what the claim would give out is listed: each refusal of the claim's, and the retry's own end.
select tests.act_as_owner();
create function tests.receipts(p_later numeric, p_limit int default 20) returns text language sql set search_path = ''
as $$ select (api.editor_mail_due(tests.ago(-p_later), p_limit) -> 'receipts')::text $$;
grant execute on function tests.receipts(numeric, int) to service_role;
select tests.act_as_service();
select is(tests.given('select 1', 'tests.receipts(10) <> ''[]'''), 'true', 'listed, before anything is changed');
select is(tests.given($$ delete from cms.feature_switches where feature = 'help_request' $$, 'tests.receipts(10)'), '[]', 'the switch taken back: not listed');
select is(tests.given($$ update cms.tenants set status = 'suspended' where id = tests.tenant('labak') $$, 'tests.receipts(10)'), '[]', 'the tenant suspended: not listed');
select is(tests.given($$ delete from cms.memberships where user_id = tests.persona('editor_labak') $$, 'tests.receipts(10)'), '[]', 'the sender no longer a member: not listed');
select is(tests.given($$ update cms.editor_mails set state = 'failed', sent_at = null where kind = 'help_request' and subject_id = tests.asked('a') $$, 'tests.receipts(10)'), '[]',
  'the request''s own mail not sent: not listed');
select is(tests.given($$ update cms.editor_mails set created_at = tests.ago(24 * 60 - 11) where kind = 'help_receipt' $$, 'tests.receipts(10) <> ''[]'''), 'true', 'still tried a minute before 24 hours');
select is(tests.given($$ update cms.editor_mails set created_at = tests.ago(24 * 60 - 10) where kind = 'help_receipt' $$, 'tests.receipts(10)'), '[]', 'and not from then on');
select is(tests.given($$ insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, state, attempted_at)
                         select tests.tenant('demo'), tests.persona('editor_demo'), k, tests.nn('c', n), case k when 'help_request' then 'sent' else 'failed' end, tests.ago(300)
                         from generate_series(1, 25) n, unnest(array['help_request', 'help_receipt']) k $$, 'tests.receipts(10)'),
  jsonb_build_array(jsonb_build_object('subject_id', tests.asked('a')))::text, 'twenty-five older ones that can never be claimed hold none back');
select is(api.editor_mail_claim('help_receipt', tests.asked('a'), tests.ago(-10)) ->> 'attempt', '2', 'and claimed for a second attempt');
select is(tests.claim('help_receipt', tests.asked('a'), 10), 'duplicate', 'which is claimed once too');
select is(api.editor_mail_due(tests.ago(-60)) -> 'receipts', '[]'::jsonb, 'a mail being sent is never listed, however long ago: whether it went out is not known');
select is(tests.finish('help_receipt', tests.asked('a'), false, 10), 'retry', 'the second failed');
select is(tests.claim('help_receipt', tests.asked('a'), 29), 'duplicate', 'the third is not due nineteen minutes after the second');
select is(api.editor_mail_claim('help_receipt', tests.asked('a'), tests.ago(-30)) ->> 'attempt', '3', 'but twenty minutes after it');
select is(tests.finish('help_receipt', tests.asked('a'), false, 30), 'failed', 'the third failure is final');
select is(tests.claim('help_receipt', tests.asked('a'), 600), 'duplicate', 'and it is never claimed again');
select is(api.editor_mail_due(tests.ago(-600)) -> 'receipts', '[]'::jsonb, 'or listed');
-- The checks are made again at every claim.
select is(tests.finish('help_request', tests.asked('a3'), true), 'sent', 'another request''s mail went out');
select is(tests.given($$ delete from cms.feature_switches where feature = 'help_request' $$, $$ tests.claim('help_receipt', tests.asked('a3')) $$),
  'feature_off', 'the switch taken back: no receipt');
select is(tests.given($$ update cms.tenants set status = 'suspended' where id = tests.tenant('labak') $$, $$ tests.claim('help_receipt', tests.asked('a3')) $$),
  'tenant_inactive', 'the tenant suspended: no receipt');
select is(tests.given($$ delete from cms.memberships where user_id = tests.persona('editor_labak') $$, $$ tests.claim('help_receipt', tests.asked('a3')) $$),
  'not_member', 'the sender no longer a member: no receipt');
select tests.act_as_owner();
delete from cms.editor_mails;

-- ---------------------------------------------------------------------------
-- 6. A publish's mails. e901 committed 90 minutes ago, in labak; e951 in demo, which has no site.
select tests.publish(1, 90);
select tests.publish(51, 90, 'demo', 'editor_demo');
select tests.act_as_service();
select is(tests.claim('publish_unconfirmed', tests.nn('e', 1)), 'feature_off', 'with the switch off, no mail is claimed for a publish');
select is(tests.due(), '', 'and none is due');
select tests.act_as_owner();
insert into cms.feature_switches (feature, tenant_id) values ('publish_mail', tests.tenant('labak'));
select tests.act_as_service();
select is(tests.claim('publish_unconfirmed', tests.nn('e', 51)), 'feature_off', 'a tenant''s switch is its own');
select is(tests.claim('publish_unconfirmed', gen_random_uuid()), 'not_found', 'a request that does not exist');
select is(tests.claim('publish_unconfirmed', tests.nn('c', 1)), 'not_found', 'an entry''s id is no request');
select is(tests.given($$ update cms.publish_requests set status = 'failed_validation', revision_id = null, release_id = null where id = tests.nn('e', 1) $$,
                      $$ tests.claim('publish_unconfirmed', tests.nn('e', 1)) $$), 'not_found', 'a publish refused before its commit has no mail');
select is(tests.given($$ update cms.publish_requests set action = 'unpublish', revision_id = null where id = tests.nn('e', 1) $$,
                      $$ tests.claim('publish_unconfirmed', tests.nn('e', 1)) $$), 'not_found', 'nor has a withdrawal');
select is(tests.given($$ update cms.publish_requests set action = 'redeliver' where id = tests.nn('e', 1) $$,
                      $$ tests.claim('publish_unconfirmed', tests.nn('e', 1)) $$), 'not_found', 'nor a send again');
select is(tests.given($$ update cms.tenants set status = 'suspended' where id = tests.tenant('labak') $$,
                      $$ tests.claim('publish_unconfirmed', tests.nn('e', 1)) $$), 'tenant_inactive', 'nor a suspended tenant''s publish');
select is(tests.given($$ delete from cms.memberships where user_id = tests.persona('editor_labak') $$,
                      $$ tests.claim('publish_unconfirmed', tests.nn('e', 1)) $$), 'not_member', 'nor one whose editor no longer edits the tenant');
select is(tests.given($$ insert into cms.publish_requests (tenant_id, entry_id, action, requested_by, requested_at, status)
                         values (tests.tenant('labak'), tests.nn('c', 1), 'unpublish', tests.persona('editor_labak'), tests.ago(5), 'pending') $$,
                      $$ tests.claim('publish_unconfirmed', tests.nn('e', 1)) $$), 'superseded', 'nor one a newer request has followed, whatever became of that one');
select is(tests.given($$ insert into cms.publish_requests (id, tenant_id, entry_id, action, requested_by, requested_at, status)
                         select 'ffffffff-ffff-4fff-8fff-ffffffffffff', tenant_id, entry_id, 'publish', requested_by, requested_at, 'failed_validation' from cms.publish_requests where id = tests.nn('e', 1) $$,
                      $$ tests.claim('publish_unconfirmed', tests.nn('e', 1)) $$), 'superseded', 'at the same instant, the greater id is the newer (decision 108)');
select is(tests.claim('publish_resolved', tests.nn('e', 1)), 'no_first_mail', 'the second mail is not claimed before the first');
select is(tests.state($$ select api.editor_mail_claim('publish_unconfirmed', tests.nn('e', 1), null) $$), '22023', 'the clock is required');
select is_empty($$ select 1 from cms.editor_mails $$, 'a refusal records nothing');
select is(api.editor_mail_claim('publish_unconfirmed', tests.nn('e', 1), now()) - 'id',
  jsonb_build_object('result', 'claimed', 'attempt', 1, 'tenant_id', tests.tenant('labak'), 'tenant_slug', 'labak',
                     'tenant_name', 'Landssamband bakarameistara', 'user_id', tests.persona('editor_labak'),
                     'entry_id', tests.nn('c', 1), 'entry_type', 'news', 'entry_title', 'Title 1'),
  'the first mail: to the account that asked for the publish, with the entry and the published title, none of it named by the caller');
select results_eq($$ select tenant_id, user_id, kind, subject_id, state, attempts, attempted_at, sent_at from cms.editor_mails $$,
  $$ select tests.tenant('labak'), tests.persona('editor_labak'), 'publish_unconfirmed', tests.nn('e', 1), 'sending', 1, now(), null::timestamptz $$,
  'recorded as one row');
select is(tests.claim('publish_unconfirmed', tests.nn('e', 1)), 'duplicate', 'claimed once');
select is(tests.claim('publish_resolved', tests.nn('e', 1)), 'no_first_mail', 'the second mail waits while the first is being sent');
select is(tests.finish('publish_unconfirmed', tests.nn('e', 1), false), 'retry', 'the first failed');
select is(tests.claim('publish_resolved', tests.nn('e', 1), 5), 'no_first_mail', 'no second mail after a first that failed');
select is(tests.claim('publish_unconfirmed', tests.nn('e', 1), 9), 'duplicate', 'the first is not due again nine minutes later');
select is(api.editor_mail_claim('publish_unconfirmed', tests.nn('e', 1), tests.ago(-10)) ->> 'attempt', '2', 'but ten');
select is(tests.finish('publish_unconfirmed', tests.nn('e', 1), true, 10), 'sent', 'and sent');
select is(tests.claim('publish_unconfirmed', tests.nn('e', 1), 600), 'duplicate', 'a mail that was sent is never claimed again');
select is(api.editor_mail_claim('publish_resolved', tests.nn('e', 1), tests.ago(-20)) ->> 'result', 'claimed', 'the second mail, once the first was sent');
select is(tests.claim('publish_resolved', tests.nn('e', 1), 20), 'duplicate', 'claimed once');
select is((select count(*)::int from cms.editor_mails), 2, 'two rows in all for the publish');
select tests.act_as_owner();
delete from cms.editor_mails;

-- ---------------------------------------------------------------------------
-- 7. What is due.
select tests.publish(2, 59.5);
select tests.publish(3, 60);
select tests.publish(4, 179);
select tests.publish(5, 180);
select tests.act_as_service();
select is(tests.due(), '', 'confirmed on the site, each of them: no mail is due');
select tests.act_as_owner();
select tests.live(n, false) from generate_series(1, 5) n;
select tests.act_as_service();
select is(tests.due(), 'e901:publish_unconfirmed e903:publish_unconfirmed e904:publish_unconfirmed',
  'the first mail is due from the sixtieth minute after the commit and before the third hour; never for a tenant with its switch off');
select is(tests.due(1), 'e901:publish_unconfirmed e902:publish_unconfirmed e903:publish_unconfirmed',
  'a minute later the next has had its hour, and the oldest is past three');
select is(jsonb_array_length(api.editor_mail_due(now(), 2) -> 'publishes'), 2, 'at most p_limit');
select is(jsonb_array_length(api.editor_mail_due(now(), 0) -> 'publishes'), 1, 'and at least one');
select is(tests.given($$ delete from cms.feature_switches where feature = 'publish_mail' $$, $$ tests.due() $$), '', 'the switch taken back: nothing is due');
select is(tests.given($$ delete from cms.feature_switches; insert into cms.feature_switches (feature) values ('publish_mail') $$, $$ tests.due() $$),
  'e901:publish_unconfirmed e903:publish_unconfirmed e904:publish_unconfirmed', 'on for all: every tenant''s, but none for one with no active site');
select is(tests.given($$ delete from cms.feature_switches; insert into cms.feature_switches (feature) values ('publish_mail');
                         insert into cms.sites (tenant_id, base_url, revalidate_url, webhook_secret_ref, active) values (tests.tenant('demo'), 'https://d.example.is', 'https://d.example.is/api', gen_random_uuid(), true) $$, $$ tests.due() $$),
  'e901:publish_unconfirmed e903:publish_unconfirmed e904:publish_unconfirmed e951:publish_unconfirmed', 'and once it has a site that has not confirmed it, its too');
select is(tests.given($$ update cms.tenants set status = 'suspended' where id = tests.tenant('labak') $$, $$ tests.due() $$), '', 'a suspended tenant: nothing');
select is(tests.given($$ delete from cms.memberships where user_id = tests.persona('editor_labak') $$, $$ tests.due() $$), '', 'an editor who no longer edits the tenant: nothing');
select is(tests.given($$ insert into cms.publish_requests (tenant_id, entry_id, action, requested_by, requested_at, status)
                         values (tests.tenant('labak'), tests.nn('c', 1), 'publish', tests.persona('editor_labak'), tests.ago(2), 'failed_validation') $$, $$ tests.due() $$),
  'e903:publish_unconfirmed e904:publish_unconfirmed', 'a publish a newer request has followed is not due, even when that one was refused');
select is(tests.given($$ update cms.publish_requests set action = 'unpublish' where id = tests.nn('e', 1) $$, $$ tests.due() $$),
  'e903:publish_unconfirmed e904:publish_unconfirmed', 'a withdrawal is never due');
select is(tests.claim('publish_unconfirmed', tests.nn('e', 4)), 'claimed', 'one is claimed');
select is(tests.due(), 'e901:publish_unconfirmed e903:publish_unconfirmed', 'and no longer due while it is being sent');
select is(tests.finish('publish_unconfirmed', tests.nn('e', 4), false), 'retry', 'its sending failed');
select is(tests.due(9), 'e901:publish_unconfirmed e902:publish_unconfirmed e903:publish_unconfirmed', 'not due again nine minutes later');
select is(tests.due(10), 'e901:publish_unconfirmed e902:publish_unconfirmed e903:publish_unconfirmed e904:publish_unconfirmed',
  'due again after ten, though its three hours are over by then: a mail that was tried is tried to its end');
select is(tests.given($$ select tests.live(4, true) $$, $$ tests.due(10) $$), 'e901:publish_unconfirmed e902:publish_unconfirmed e903:publish_unconfirmed',
  'but not once the site has confirmed it: the first mail would no longer be true');
select is(tests.claim('publish_unconfirmed', tests.nn('e', 4), 10), 'claimed', 'claimed again');
select is(tests.finish('publish_unconfirmed', tests.nn('e', 4), true, 10), 'sent', 'and sent');
select is(tests.due(11), 'e901:publish_unconfirmed e902:publish_unconfirmed e903:publish_unconfirmed',
  'a publish whose first mail was sent has no second while the site has not confirmed it');
select tests.act_as_owner();
select tests.live(4, true);
select tests.act_as_service();
select is(tests.due(11), 'e901:publish_unconfirmed e902:publish_unconfirmed e903:publish_unconfirmed e904:publish_resolved',
  'and is due for its second once it has');
select is(tests.given($$ insert into cms.publish_requests (tenant_id, entry_id, action, requested_by, requested_at, status)
                         values (tests.tenant('labak'), tests.nn('c', 4), 'unpublish', tests.persona('editor_labak'), tests.ago(1), 'committed') $$, $$ tests.due(11) $$),
  'e901:publish_unconfirmed e902:publish_unconfirmed e903:publish_unconfirmed', 'not once a withdrawal has followed it');
select is(tests.due(72 * 60 - 180), 'e904:publish_resolved', 'still listed a minute before 72 hours after its commit');
select is(tests.due(72 * 60 - 179), '', 'and not from then on');
select is(tests.claim('publish_resolved', tests.nn('e', 4), 11), 'claimed', 'the second is claimed');
select is(tests.due(11), 'e901:publish_unconfirmed e902:publish_unconfirmed e903:publish_unconfirmed', 'and no longer due');
select is(tests.finish('publish_resolved', tests.nn('e', 4), false, 11), 'retry', 'it failed');
select is(tests.due(21), 'e901:publish_unconfirmed e902:publish_unconfirmed e903:publish_unconfirmed e904:publish_resolved', 'and is due again after ten minutes');
select is(tests.claim('publish_resolved', tests.nn('e', 4), 21), 'claimed', 'claimed again');
select is(tests.finish('publish_resolved', tests.nn('e', 4), true, 21), 'sent', 'sent');
select is(tests.due(2000), '', 'nothing more is ever due for it, or for the publishes whose three hours passed unmailed');
select tests.act_as_owner();
delete from cms.editor_mails;

-- Nothing takes a place that can't be due, and no tenant takes another's. In demo, with a site of its own
-- (5c09) and the switch on, one publish; ahead of it in labak, more than the limit of twenty.
-- p_ok: whether labak's are confirmed; p_first: whether their first mails were sent.
create function tests.crowd(p_ok boolean, p_first boolean) returns void language plpgsql set search_path = '' as $$
begin
  insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
  values (tests.k('5c09'), tests.tenant('demo'), 'https://d.example.is', 'https://d.example.is/api', gen_random_uuid(), true);
  insert into cms.feature_switches (feature, tenant_id) values ('publish_mail', tests.tenant('demo'));
  for n in 61 .. 85 loop
    perform tests.publish(n, 200 - n), tests.live(n, p_ok);
    if p_first then perform tests.sent(n); end if;
  end loop;
  perform tests.publish(90, 70, 'demo', 'editor_demo'), tests.live(90, false);
  -- The three of the section above, out of the way.
  perform tests.live(n, true) from generate_series(1, 5) n;
  -- And demo's from before its site, as if withdrawn since.
  update cms.publish_requests set action = 'unpublish' where id = tests.nn('e', 51);
end $$;
select tests.act_as_service();
select is(tests.given('select tests.crowd(true, false)', 'tests.turns()'), 'e990',
  'twenty-five confirmed publishes in one tenant hold back no unconfirmed one of another''s');
select is(tests.given('select tests.crowd(false, true), tests.sent(90), tests.live(90, true)', 'tests.turns()'), 'e990',
  'nor do twenty-five that were mailed about and are still unconfirmed hold back another''s second mail');
select is(tests.given($$ select tests.crowd(false, false); update cms.sites set active = false where id = tests.k('5c01') $$, 'tests.turns()'), 'e990',
  'a tenant with no active site takes no place');
select is(tests.given($$ select tests.crowd(false, false); update cms.sites set active = false where id = tests.k('5c01');
                         update cms.releases set status = 'building', delivered_at = null where tenant_id = tests.tenant('labak') and number = 85 $$, 'tests.turns()'), 'e990',
  'nor does it while a release of its own is still to be delivered');
select is(tests.given('select tests.crowd(true, true); update cms.editor_mails set state = ''failed'', sent_at = null, attempted_at = tests.ago(30)', 'tests.turns()'), 'e990',
  'nor does a first mail that failed, about a publish confirmed since');
select is(tests.given('select tests.crowd(false, false), tests.publish(91, 65, ''demo'', ''editor_demo''), tests.live(91, false)', 'tests.turns(5)'), 'e961 e990 e962 e991 e963',
  'with twenty-five due in one tenant and two in another, the tenants take turns, each from its oldest: what is sent first is not one tenant''s alone');
select is(tests.given('select tests.crowd(false, false)', 'pg_catalog.cardinality(pg_catalog.string_to_array(tests.turns(), '' ''))'), '20', 'twenty in all by default');
select is(tests.given('select tests.crowd(true, true)', 'tests.turns(3)'), 'e961 e990 e962',
  'a tenant''s waiting second mails hold back no other tenant''s first');
select is(tests.given('select tests.crowd(true, true), tests.live(85, false); delete from cms.editor_mails where subject_id = tests.nn(''e'', 85)', 'tests.turns(3)'), 'e985 e990 e961',
  'and within a tenant a first mail, which has an end, goes before the second ones');
select tests.act_as_owner();

-- ---------------------------------------------------------------------------
-- 8. The state: which mail it calls for, and that the worker's columns are the view's, as the publish's
-- own editor reads it.
-- e960 is the tenant's newest release, so nothing has replaced its delivery until a scenario says so.
select tests.publish(60, 90);
insert into cms.feature_switches (feature, tenant_id) values ('publish_mail', tests.tenant('demo'));
select is(tests.parity('select 1'), 'second: same', 'confirmed on the site');
select is(tests.col('select tests.sent(60)', 'sites_live_ok'), '1', 'which the worker reads as one site of one confirmed');
select is(tests.parity($$ update cms.site_deliveries set live_status = 'pending', live_confirmed_at = null $$), 'first: same', 'notified, the check still running');
select is(tests.parity($$ update cms.site_deliveries set notify_status = 'pending', live_status = 'pending', notified_at = null, live_confirmed_at = null $$), 'first: same', 'not yet notified');
select is(tests.parity($$ update cms.site_deliveries set live_status = 'not_confirmed', live_confirmed_at = null, first_failed_at = tests.ago(80), next_attempt_at = tests.ago(-3) $$),
  'first: same', 'not confirmed, to be checked again');
select is(tests.col($$ update cms.site_deliveries set live_status = 'not_confirmed', live_confirmed_at = null, first_failed_at = tests.ago(80), next_attempt_at = tests.ago(-3) $$, 'live_retrying'),
  'true', 'which the worker reads as retrying');
select is(tests.parity($$ update cms.site_deliveries set live_status = 'not_confirmed', live_confirmed_at = null, first_failed_at = tests.ago(80), next_attempt_at = null $$),
  'first: same', 'not confirmed, the retries run out');
select is(tests.col($$ update cms.site_deliveries set live_status = 'not_confirmed', live_confirmed_at = null, first_failed_at = tests.ago(80), next_attempt_at = null $$, 'retries_exhausted'),
  'true', 'which the worker reads as given up');
select is(tests.parity($$ update cms.site_deliveries set notify_status = 'failed', live_status = 'pending', live_confirmed_at = null, first_failed_at = tests.ago(80), next_attempt_at = null $$),
  'first: same', 'the notification failed for good');
select is(tests.parity($$ delete from cms.site_deliveries $$), 'first: same', 'delivered, and no delivery recorded for the site');
select is(tests.parity($$ delete from cms.site_deliveries; update cms.publish_requests set release_id = null where id = tests.nn('e', 60); update cms.releases set status = 'failed', delivered_at = null, bundle_path = null, next_attempt_at = tests.ago(-1) $$),
  'first: same', 'in no release yet, the build to be tried again');
select is(tests.parity($$ delete from cms.site_deliveries; update cms.publish_requests set release_id = null where id = tests.nn('e', 60); update cms.releases set status = 'failed', delivered_at = null, bundle_path = null; update cms.releases set next_attempt_at = null $$),
  'first: same', 'in no release, the builds given up on');
select is(tests.col($$ delete from cms.site_deliveries; update cms.publish_requests set release_id = null where id = tests.nn('e', 60); update cms.releases set status = 'failed', delivered_at = null, bundle_path = null; update cms.releases set next_attempt_at = null $$, 'retries_exhausted'),
  'true', 'which the worker reads as given up');
select is(tests.parity($$ update cms.releases set error = jsonb_build_object('omitted', jsonb_build_array(jsonb_build_object('entryId', tests.nn('c', 60)))) $$),
  'first: same', 'left out of its release');
select is(tests.col($$ update cms.releases set error = jsonb_build_object('omitted', jsonb_build_array(jsonb_build_object('entryId', tests.nn('c', 60)))) $$, 'omitted'),
  'true', 'which the worker reads as left out');
select is(tests.parity($$ update cms.releases set error = jsonb_build_object('nothingChecked', jsonb_build_array(jsonb_build_object('entryId', tests.nn('c', 60)))) $$),
  'neither', 'no page checked for it');
select is(tests.parity($$ update cms.sites set active = false $$), 'neither', 'no active site');
select is(tests.parity('select 1', 51, 'demo', 'editor_demo'), 'neither', 'a tenant that never had a site');
-- A newer delivered release of the tenant: the request's own delivery is read as the view reads it.
create function tests.newer(p_error jsonb default null) returns void language sql set search_path = '' as $$
  insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at, error)
  values (tests.k('b999'), tests.tenant('labak'), 99, 'delivered', 'x', tests.ago(30), tests.ago(29.5), p_error);
  insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at)
  values (tests.k('b999'), tests.k('5c01'), tests.tenant('labak'), 'ok', 1, tests.ago(29.5), 'ok', tests.ago(29));
$$;
select is(tests.parity($$ select tests.newer() $$), 'second: same', 'confirmed, and a newer release since');
select is(tests.parity($$ select tests.newer(); update cms.site_deliveries set live_status = 'not_confirmed', live_confirmed_at = null, first_failed_at = tests.ago(80), next_attempt_at = tests.ago(-3) where release_id = tests.nn('b', 60) $$),
  'first: same', 'not confirmed when a newer release replaced its own');
select is(tests.col($$ select tests.newer(); update cms.site_deliveries set live_status = 'not_confirmed', live_confirmed_at = null, first_failed_at = tests.ago(80), next_attempt_at = tests.ago(-3) where release_id = tests.nn('b', 60) $$, 'live_retrying'),
  'false', 'which nothing retries any more');
select is(tests.parity($$ select tests.newer(jsonb_build_object('fallback', jsonb_build_array(jsonb_build_object('entryId', tests.nn('c', 60))))) $$),
  'first: same', 'served from its older version by a newer release');
select is(tests.parity($$ select tests.newer(); delete from cms.site_deliveries where release_id <> tests.k('b999') $$), 'neither',
  'published before the site had any delivery of its own: its check there is still to come');
select is(tests.parity($$ select tests.newer(); delete from cms.site_deliveries where release_id <> tests.k('b999');
                          insert into cms.site_entry_checks (tenant_id, site_id, entry_id, request_id, revision_id, status) values (tests.tenant('labak'), tests.k('5c01'), tests.nn('c', 60), tests.nn('e', 60), tests.nn('d', 60), 'unconfirmed') $$),
  'neither', 'published before the site, the check run out');
select is(tests.parity($$ select tests.newer(); delete from cms.site_deliveries where release_id <> tests.k('b999');
                          insert into cms.site_entry_checks (tenant_id, site_id, entry_id, request_id, revision_id, status) values (tests.tenant('labak'), tests.k('5c01'), tests.nn('c', 60), tests.nn('e', 60), tests.nn('d', 60), 'confirmed') $$),
  'second: same', 'published before the site, and confirmed there');
-- (A trigger schedules the next build when a release fails, so the scenario above clears it afterwards.)
-- The content a later release gave the entry (stage 2b).
select is(tests.parity($$ insert into cms.feature_switches (feature) values ('status_by_content'); select tests.newer();
                          insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash) values (tests.tenant('labak'), tests.k('b999'), tests.nn('c', 60), 'changed', 'h') $$),
  'neither', 'changed by a later release, its proof not opened');
-- The same with the publish's own delivery unconfirmed too, so that the row is listed and its proof read.
select is(tests.parity($$ insert into cms.feature_switches (feature) values ('status_by_content'); select tests.newer(), tests.live(60, false);
                          insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash) values (tests.tenant('labak'), tests.k('b999'), tests.nn('c', 60), 'changed', 'h') $$),
  'first: same', 'not confirmed, and changed by a later release whose proof is not opened');
select is(tests.col($$ insert into cms.feature_switches (feature) values ('status_by_content'); select tests.newer(), tests.live(60, false);
                       insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash) values (tests.tenant('labak'), tests.k('b999'), tests.nn('c', 60), 'changed', 'h') $$, 'content_proof'),
  'pending', 'which the worker reads as pending');
select is(tests.parity($$ select tests.live(60, false); update cms.releases set error = jsonb_build_object('nothingChecked', jsonb_build_array(jsonb_build_object('entryId', tests.nn('c', 60)))) $$),
  'first: same', 'not confirmed, and no page checked for it');
select is(tests.parity($$ insert into cms.feature_switches (feature) values ('status_by_content'); select tests.newer();
                          insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash) values (tests.tenant('labak'), tests.k('b999'), tests.nn('c', 60), 'changed', 'h');
                          insert into cms.site_entry_proofs (site_id, entry_id, tenant_id, release_id, release_number, expect, content_hash, status)
                          values (tests.k('5c01'), tests.nn('c', 60), tests.tenant('labak'), tests.k('b999'), 99, 'present', 'h', 'unconfirmed') $$),
  'neither', 'changed by a later release, its proof run out');
select is(tests.parity($$ select tests.newer();
                          insert into cms.release_changes (tenant_id, release_id, entry_id, change, content_hash) values (tests.tenant('labak'), tests.k('b999'), tests.nn('c', 60), 'changed', 'h') $$),
  'second: same', 'the same with the switch `status_by_content` off');
-- Two active sites (5c02 beside 5c01): one that has not confirmed it is enough for the first mail, and the
-- second waits for both.
create function tests.second_site(p_live text) returns void language sql set search_path = '' as $$
  insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
  values (tests.k('5c02'), tests.tenant('labak'), 'https://b.example.is', 'https://b.example.is/api', gen_random_uuid(), true);
  insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at)
  select tests.nn('b', 60), tests.k('5c02'), tests.tenant('labak'), 'ok', 1, tests.ago(89), p_live, case when p_live = 'ok' then tests.ago(88) end
  where p_live is not null;
$$;
select is(tests.parity($$ select tests.second_site('ok') $$), 'second: same', 'two sites, both confirmed');
select is(tests.parity($$ select tests.second_site('not_confirmed') $$), 'first: same', 'two sites, one confirmed and one not');
select is(tests.col($$ select tests.second_site('not_confirmed') $$, 'sites_live_ok') || ' of ' || tests.col($$ select tests.second_site('not_confirmed') $$, 'site_count'),
  '1 of 2', 'which the worker reads as one of two');
select is(tests.parity($$ select tests.second_site('pending') $$), 'first: same', 'two sites, the check still running on one');
select is(tests.parity($$ select tests.second_site(null) $$), 'first: same', 'two sites, nothing recorded of one');
select is(tests.parity($$ select tests.second_site(null), tests.newer();
                          insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at)
                          values (tests.k('b999'), tests.k('5c02'), tests.tenant('labak'), 'ok', 1, tests.ago(29.5), 'ok', tests.ago(29)) $$),
  'neither', 'confirmed on one, and published before the other was connected: only its check there is to come');
select is(tests.parity($$ select tests.second_site(null), tests.newer(), tests.live(60, false);
                          insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at)
                          values (tests.k('b999'), tests.k('5c02'), tests.tenant('labak'), 'ok', 1, tests.ago(29.5), 'ok', tests.ago(29)) $$),
  'first: same', 'not confirmed on one, and published before the other was connected');
-- Within its worker's run (420 s) the view reads a delivery as still being made; the hour a mail waits
-- is long past that, at the worker's clock as at the view's.
select is(tests.col($$ select tests.newer(); update cms.site_deliveries set live_status = 'pending', live_confirmed_at = null where release_id = tests.nn('b', 60) $$, 'sites_not_confirmed'),
  '1', 'a delivery left pending behind a newer release is not confirmed, an hour on');

select * from finish();
rollback;
