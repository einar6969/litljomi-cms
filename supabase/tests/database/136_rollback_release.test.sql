-- supabase/tests/database/136_rollback_release.test.sql
-- The repair release after a rollback (20261221104000_rollback_release.sql; docs/operations.md, section 8,
-- "Rolling back"; spec §7.2). api.worker_tenants_to_release, which code from before stage 3a asks, lists a
-- tenant whose delivered release just before the latest has been deleted, or claimed or kept for deletion,
-- by retention by expiry. Otherwise it lists exactly what it listed before: tests.before is its previous
-- definition (20261212110000_move_release.sql), compared over 300 generated histories in which nothing was
-- deleted by expiry. api.worker_tenants_to_release_v2 doesn't get the reason.
begin;
\ir _helpers.sql
select plan(15);

create function tests.at(p_seconds int) returns timestamptz
language sql stable set search_path = ''
as $$ select pg_catalog.now() + pg_catalog.make_interval(secs => p_seconds) $$;

-- The previous definition, word for word.
create function tests.before(p_now timestamptz)
returns table (tenant_id uuid, unconfirmed_release_id uuid, unconfirmed_release_number int, unconfirmed_site_ids uuid[])
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  return query
  select c.id,
         case when c.hold_over and c.to_alert is not null then c.w_id end,
         case when c.hold_over and c.to_alert is not null then c.w_number end,
         case when c.hold_over then c.to_alert end
  from (
    select t.id,
           exists (select 1 from cms.publish_requests pr
                   where pr.tenant_id = t.id and pr.status = 'committed' and pr.release_id is null) as committed,
           -- Moves of published entries since the latest building or delivered release began (less
           -- the margin), the last of them at least 30 s ago.
           (m.last_move is not null and m.last_move <= p_now - interval '30 seconds') as moved,
           w.id as w_id,
           w.number as w_number,
           u.to_alert,
           -- The hold: D withdrew something and a site is unsettled, less than an hour after D.
           (w.id is not null and u.site_ids is not null and w.delivered_at > p_now - interval '1 hour') as held,
           -- The hold ended by the hour with sites still unsettled.
           (w.id is not null and u.site_ids is not null
            and not (w.delivered_at > p_now - interval '1 hour')) as hold_over
    from cms.tenants t
    left join lateral (
      select pg_catalog.max(a.at) as last_move
      from cms.audit_log a
      join cms.entries e on e.id = a.target_id and e.tenant_id = t.id
      where a.tenant_id = t.id and a.action in ('entry.moved', 'system.entry.moved')
        and e.published_rev_id is not null
        and a.at > coalesce((select r.created_at from cms.releases r
                             where r.tenant_id = t.id and r.status in ('building', 'delivered')
                             order by r.number desc limit 1), '-infinity'::timestamptz)
                   - interval '15 seconds'
    ) as m on true
    left join lateral (
      -- D: the latest delivered release, when it withdrew something from the delivered release
      -- before it (an unpublish linked to it, or media that release referenced and it does not).
      select d.id, d.number, d.delivered_at
      from (select d.id, d.number, d.delivered_at, d.public_assets from cms.releases d
            where d.tenant_id = t.id and d.status = 'delivered'
            order by d.number desc limit 1) as d
      join lateral (select p.public_assets from cms.releases p
                    where p.tenant_id = t.id and p.status = 'delivered' and p.number < d.number
                    order by p.number desc limit 1) as p on true
      where exists (select 1 from cms.publish_requests u
                    where u.tenant_id = t.id and u.release_id = d.id and u.action = 'unpublish')
         or not (coalesce(p.public_assets, '{}') <@ coalesce(d.public_assets, '{}'))
    ) as w on true
    left join lateral (
      -- D's active sites whose delivery is unsettled (null when there are none), and those of them
      -- not alerted yet (null when there are none).
      select pg_catalog.array_agg(s.id order by s.id) as site_ids,
             pg_catalog.array_agg(s.id order by s.id)
               filter (where not coalesce(sd.last_error ? 'withdrawal_alerted', false)) as to_alert
      from cms.sites s
      left join cms.site_deliveries sd on sd.tenant_id = s.tenant_id and sd.release_id = w.id and sd.site_id = s.id
      where w.id is not null
        and s.tenant_id = t.id and s.active
        and (sd.release_id is null
             or (sd.live_status <> 'ok' and sd.next_attempt_at is not null)
             or (sd.live_status = 'pending' and sd.notify_status <> 'failed'))
    ) as u on true
    where t.status = 'active'
  ) as c
  where (c.committed or c.moved or (c.w_id is not null and not c.held))
    and not exists (
      select 1
      from (select l.status, l.created_at, l.next_attempt_at from cms.releases l
            where l.tenant_id = c.id order by l.number desc limit 1) as latest
      where latest.status = 'failed'
        and (latest.next_attempt_at is null or latest.next_attempt_at > p_now)
        and not exists (select 1 from cms.publish_requests pr
                        where pr.tenant_id = c.id and pr.status = 'committed' and pr.release_id is null
                          and pr.requested_at > latest.created_at)
        and not exists (select 1 from cms.audit_log a
                        join cms.entries e on e.id = a.target_id and e.tenant_id = c.id
                        where a.tenant_id = c.id and a.action in ('entry.moved', 'system.entry.moved')
                          and e.published_rev_id is not null
                          and a.at > latest.created_at
                          and a.at <= p_now - interval '30 seconds'))
  order by c.id;
end;

$$;

create function tests.v2(p_seconds int)
returns table (tenant_id uuid, unconfirmed_release_id uuid, unconfirmed_release_number int, unconfirmed_site_ids uuid[])
language sql set search_path = ''
as $$ select * from api.worker_tenants_to_release_v2(tests.at(p_seconds), interval '30 seconds', interval '120 seconds', interval '60 seconds') $$;

-- Every row one of the two lists and the other doesn't, at clocks around every interval of the selection.
create function tests.differences(p_new text default 'v1')
returns table (seconds int, side text, listed text)
language sql set search_path = ''
as $$
  with clocks as (
    select s from unnest(array[-3600, -60, 0, 10, 29, 30, 31, 60, 120, 300, 3599, 3600, 3601, 7200, 86400, 172800]) as s
  ),
  old as (select s, t::text as listed from clocks, lateral tests.before(tests.at(s)) as t),
  new as (select s, t::text as listed from clocks, lateral api.worker_tenants_to_release(tests.at(s)) as t)
  (select s, 'before only', listed from (table old except all table new) as x)
  union all (select s, 'now only', listed from (table new except all table old) as x)
$$;
create function tests.listed(p_tenant uuid, p_seconds int) returns int
language sql set search_path = ''
as $$ select count(*)::int from api.worker_tenants_to_release(tests.at(p_seconds)) as t where t.tenant_id = p_tenant $$;
grant execute on function tests.at(int), tests.before(timestamptz), tests.v2(int), tests.differences(text), tests.listed(uuid, int)
  to service_role;

-- ---------------------------------------------------------------------------
-- The function is the one it was, but for its body.
select is((select count(*)::int from pg_proc p where p.pronamespace = 'api'::regnamespace and p.proname = 'worker_tenants_to_release'), 1,
  'worker_tenants_to_release has one definition');
select is((select pg_get_function_result(p.oid) || ' / ' || p.provolatile::text || ' / ' || p.prosecdef::text || ' / ' || array_to_string(p.proconfig, ',')
           from pg_proc p where p.oid = 'api.worker_tenants_to_release(timestamptz)'::regprocedure),
  'TABLE(tenant_id uuid, unconfirmed_release_id uuid, unconfirmed_release_number integer, unconfirmed_site_ids uuid[]) / s / false / search_path=""',
  'same result, stable, SECURITY INVOKER, search_path = ''''');
select is_empty($$ select 1 from pg_proc p
  where p.oid = 'api.worker_tenants_to_release(timestamptz)'::regprocedure
    and (not has_function_privilege('service_role', p.oid, 'execute')
         or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')
         or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 or a.grantee::regrole::text not in ('postgres', 'service_role'))) $$,
  'service_role only, as before');

-- ---------------------------------------------------------------------------
-- 300 generated histories, nothing deleted by expiry. Each tenant: up to six releases, delivered, failed
-- (its next attempt past, to come or none) and at most one building, a minute to five hours old; today's
-- retention's marks where its rule (the second delivered release after it an hour old) allows them; a
-- published entry or none, committed requests in no release or linked to the latest, an unpublish
-- linked to the latest delivered release; up to two sites, active or not, with any state of delivery of
-- the latest delivered release, alerted or not; moves of the entry at any time; a few suspended.
select tests.seed();
update cms.publish_requests set status = 'failed' where status in ('pending', 'validating');
select setseed(0.1221);
do $$
declare
  v_tenant uuid;
  v_entry uuid;
  v_rev uuid;
  v_n int;
  v_status text;
  v_at int;
  v_latest_delivered uuid;
  v_site uuid;
  v_assets uuid[];
begin
  for i in 1 .. 300 loop
    v_tenant := gen_random_uuid();
    insert into cms.tenants (id, slug, name, status)
    values (v_tenant, 'gen-' || i, 'Gen ' || i, case when random() < 0.05 then 'suspended' else 'active' end);
    v_entry := gen_random_uuid();
    insert into cms.entries (id, tenant_id, type, created_by) values (v_entry, v_tenant, 'news', tests.persona('editor_labak'));
    insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, updated_by)
    values (v_entry, v_tenant, 1, '{}', 'T', tests.persona('editor_labak'));
    if random() < 0.8 then
      v_rev := gen_random_uuid();
      insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by)
      values (v_rev, v_tenant, v_entry, 1, 1, '{}', 'T', tests.persona('editor_labak'));
      update cms.entries set published_rev_id = v_rev, published_draft_version = 1, first_published_at = tests.at(-20000),
                             last_published_at = tests.at(-20000) where id = v_entry;
    end if;
    v_assets := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
    v_n := floor(random() * 7)::int;
    v_at := -18000;
    for j in 1 .. v_n loop
      v_at := v_at + 60 + floor(random() * (17940 - (v_at + 18000)) / greatest(v_n - j + 1, 1))::int;
      v_status := case when j = v_n and random() < 0.15 then 'building'
                       when random() < 0.25 then 'failed' else 'delivered' end;
      insert into cms.releases (tenant_id, number, status, bundle_path, created_at, delivered_at, next_attempt_at, public_assets)
      values (v_tenant, j, v_status, case when v_status = 'delivered' then 'x/' || j end, tests.at(v_at),
              case when v_status = 'delivered' then tests.at(v_at + 5) end,
              case when v_status = 'failed' then (array[null, tests.at(-30), tests.at(45), tests.at(4000)])[1 + floor(random() * 4)::int] end,
              array(select a from unnest(v_assets) a where random() < 0.5));
    end loop;
    -- Today's retention, where its rule allows it.
    update cms.releases r
    set cleaned_at = case when x.p < 0.5 then tests.at(-10) end,
        cleanup_claimed_at = case when x.p < 0.75 then tests.at(-20) end
    from (select r2.id, random() as p from cms.releases r2 where r2.tenant_id = v_tenant) x
    where r.id = x.id and r.status <> 'building'
      and (select d.delivered_at from cms.releases d where d.tenant_id = r.tenant_id and d.status = 'delivered' and d.number > r.number
           order by d.number offset 1 limit 1) <= tests.at(-3600);
    select id into v_latest_delivered from cms.releases where tenant_id = v_tenant and status = 'delivered' order by number desc limit 1;
    if random() < 0.3 then
      insert into cms.publish_requests (tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, release_id)
      values (v_tenant, v_entry, 'publish', 1, tests.persona('editor_labak'), tests.at(-floor(random() * 20000)::int), 'committed',
              case when random() < 0.5 then (select id from cms.releases where tenant_id = v_tenant order by number desc limit 1) end);
    end if;
    if v_latest_delivered is not null and random() < 0.35 then
      insert into cms.publish_requests (tenant_id, entry_id, action, requested_by, requested_at, status, release_id)
      values (v_tenant, v_entry, 'unpublish', tests.persona('editor_labak'), tests.at(-floor(random() * 20000)::int), 'committed', v_latest_delivered);
    end if;
    for s in 1 .. floor(random() * 3)::int loop
      v_site := gen_random_uuid();
      insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
      values (v_site, v_tenant, 'https://' || i || '-' || s || '.example', 'https://' || i || '-' || s || '.example/r', gen_random_uuid(), random() < 0.85);
      if v_latest_delivered is not null and random() < 0.8 then
        insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, live_status, next_attempt_at, last_error)
        values (v_latest_delivered, v_site, v_tenant,
                (array['pending', 'ok', 'failed'])[1 + floor(random() * 3)::int],
                (array['pending', 'ok', 'not_confirmed'])[1 + floor(random() * 3)::int],
                case when random() < 0.5 then tests.at(-60 + floor(random() * 7200)::int) end,
                case when random() < 0.3 then '{"withdrawal_alerted": true}'::jsonb else '{}'::jsonb end);
      end if;
    end loop;
    for m in 1 .. floor(random() * 3)::int loop
      insert into cms.audit_log (tenant_id, action, target_type, target_id, at)
      values (v_tenant, 'entry.moved', 'entry', v_entry, tests.at(-floor(random() * 20000)::int + 40));
    end loop;
  end loop;
end;
$$;

select tests.act_as_service();
-- Not vacuous: the histories give every reason the selection has, and its schedule.
select cmp_ok((select count(distinct t.tenant_id)::int from unnest(array[0, 60, 3600, 86400]) s, lateral tests.before(tests.at(s)) t
               where t.tenant_id in (select id from cms.tenants where slug like 'gen-%')), '>', 100,
  'over a hundred of the generated tenants are listed at some clock');
select cmp_ok((select count(*)::int from cms.releases r where r.cleaned_at is not null and r.tenant_id in (select id from cms.tenants where slug like 'gen-%')), '>', 50,
  'and over fifty of their releases were cleaned by today''s rule');
select is_empty($$ select * from tests.differences() $$,
  'with nothing deleted by expiry, the selection lists what it listed before: 300 histories, 16 clocks, row for row');

-- ---------------------------------------------------------------------------
-- A real deletion. Tenant x: releases 1 (P) and 2 (L) delivered, L an hour and a half old, nothing
-- committed, no site. Expiry deleted P's bundle.
select tests.act_as_owner();
insert into cms.tenants (id, slug, name) values ('00000000-0000-4000-8000-0000000c0001', 'repair', 'Repair');
insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at) values
  ('00000000-0000-4000-8000-0000000c0101', '00000000-0000-4000-8000-0000000c0001', 1, 'delivered', 'x/1', tests.at(-9000), tests.at(-9000)),
  ('00000000-0000-4000-8000-0000000c0102', '00000000-0000-4000-8000-0000000c0001', 2, 'delivered', 'x/2', tests.at(-5400), tests.at(-5400));
select tests.act_as_service();
select is(tests.listed('00000000-0000-4000-8000-0000000c0001', 0), 0, 'nothing deleted: not listed');
select tests.act_as_owner();
update cms.releases set kept_entries = '{}' where id = '00000000-0000-4000-8000-0000000c0101';
select tests.act_as_service();
select is(tests.listed('00000000-0000-4000-8000-0000000c0001', 0), 1, 'what was kept of P recorded: listed, once');
select tests.act_as_owner();
update cms.releases set kept_entries = null, cleanup_claimed_at = tests.at(-5) where id = '00000000-0000-4000-8000-0000000c0101';
select tests.act_as_service();
select is(tests.listed('00000000-0000-4000-8000-0000000c0001', 0), 1, 'P claimed for deletion: listed');
select tests.act_as_owner();
update cms.releases set kept_entries = '{}', cleaned_at = tests.at(-1) where id = '00000000-0000-4000-8000-0000000c0101';
select tests.act_as_service();
select is((select row(t.*)::text from api.worker_tenants_to_release(tests.at(0)) t where t.tenant_id = '00000000-0000-4000-8000-0000000c0001'),
  row('00000000-0000-4000-8000-0000000c0001'::uuid, null::uuid, null::int, null::uuid[])::text,
  'P deleted: listed once, with nothing to alert');
select is((select count(*)::int from tests.v2(0) t where t.tenant_id = '00000000-0000-4000-8000-0000000c0001'), 0,
  '_v2 doesn''t list it for that');
select is_empty($$ select * from tests.differences() where listed not like '%00000000-0000-4000-8000-0000000c0001%' $$,
  'and every other tenant is listed as before');

-- The repair build fails: the usual schedule.
select tests.act_as_owner();
insert into cms.releases (tenant_id, number, status, created_at, next_attempt_at)
values ('00000000-0000-4000-8000-0000000c0001', 3, 'failed', tests.at(-30), tests.at(90));
select tests.act_as_service();
select is(array[tests.listed('00000000-0000-4000-8000-0000000c0001', 0), tests.listed('00000000-0000-4000-8000-0000000c0001', 90)], array[0, 1],
  'a failed repair build is tried again at its next attempt, not before');
select tests.act_as_owner();
update cms.releases set next_attempt_at = null where number = 3 and tenant_id = '00000000-0000-4000-8000-0000000c0001';
select tests.act_as_service();
select is(tests.listed('00000000-0000-4000-8000-0000000c0001', 86400), 0, 'and not once its retries ran out');

-- The repair delivered: the reason is gone, and the release before it (L) is whole.
select tests.act_as_owner();
insert into cms.releases (tenant_id, number, status, bundle_path, created_at, delivered_at)
values ('00000000-0000-4000-8000-0000000c0001', 4, 'delivered', 'x/4', tests.at(-10), tests.at(-5));
select tests.act_as_service();
select is(array[tests.listed('00000000-0000-4000-8000-0000000c0001', 0), tests.listed('00000000-0000-4000-8000-0000000c0001', 86400)], array[0, 0],
  'once the repair release is delivered it is not listed again');

select * from finish();
rollback;
