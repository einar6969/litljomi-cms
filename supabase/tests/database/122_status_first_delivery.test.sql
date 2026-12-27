-- supabase/tests/database/122_status_first_delivery.test.sql
-- 20261211120000_status_first_delivery.sql changed how api.publication_status finds a site's first
-- delivery, and nothing else. This file keeps the definition from before it
-- (20261116120000_site_entry_checks.sql, word for word but for the columns later migrations appended) as tests.publication_status_before and
-- asserts that both return identical rows over a generated history: two tenants, each with
--   site A  active, first delivery at release #3 (deliveries for #3, #5, #8)
--   site B  active, connected late: first delivery at release #6 (#6, #8)
--   site C  active, never delivered to
--   site D  inactive, delivered to from #1
--   releases #1..#8 delivered: #8 just now (within its worker's run), #7 half an hour ago, the rest hours ago
--   48 entries, each published in release 1 + (i mod 8); every 5th then unpublished in a later
--   release, every 7th with a newer pending publish, every 11th with a publish a newer request
--   cancelled; before-site checks in each state on A and B for a share of them.
-- The states themselves are asserted by the suites that read the view (099, 102, 103, 105, 108,
-- 109, 112, 115, 118, 119); this one only compares.
begin;
\ir _helpers.sql
select plan(11);

create view tests.publication_status_before with (security_invoker = true) as
select r.id as request_id, r.tenant_id, r.entry_id, r.action, r.status, r.error, r.requested_at,
       rel.number as release_number, rel.status as release_status,
       coalesce(failed.in_request_release
                or (rel.status = 'delivered' and latest_delivered.number > rel.number and failed.in_latest_release),
                false) as omitted,
       case
         when r.status = 'failed_validation' and r.error ->> 'code' = 'asset_missing'
              and pg_catalog.jsonb_typeof(r.error -> 'assetIds') = 'array' then
           (select pg_catalog.array_agg(a.filename order by ids.ord)
            from pg_catalog.jsonb_array_elements_text(r.error -> 'assetIds') with ordinality as ids (id, ord)
            join cms.assets a on a.tenant_id = r.tenant_id and a.id::text = ids.id)
       end as missing_assets,
       d.site_count, d.sites_notified, d.sites_live_ok, d.sites_not_confirmed,
       (d.notify_exhausted
        or d.live_exhausted
        or (r.status = 'committed' and r.release_id is null
            and exists (select 1
                        from (select l.status, l.created_at, l.next_attempt_at from cms.releases l
                              where l.tenant_id = r.tenant_id order by l.number desc limit 1) as latest
                        where latest.status = 'failed' and latest.next_attempt_at is null
                          and latest.created_at >= r.requested_at))) as retries_exhausted,
       coalesce(d.live_pending_retry and rel.status = 'delivered', false) as live_retrying,
       newest.id as latest_request_id, newest.action as latest_action,
       -- A7: the request's own delivered release recorded that no page is checked for the entry, or a
       -- before-site check found that (its media answered, no page is checked).
       (coalesce(rel.status = 'delivered'
                 and pg_catalog.jsonb_typeof(rel.error -> 'nothingChecked') = 'array'
                 and rel.error -> 'nothingChecked' @> pg_catalog.jsonb_build_array(
                       pg_catalog.jsonb_build_object('entryId', r.entry_id::text)),
                 false)
        or d.check_nothing_checked) as nothing_checked,
       d.sites_check_pending, d.sites_check_unconfirmed,
       -- Appended by 20261220170200_send_again.sql; for a publish and an unpublish, the request's own time.
       r.requested_at as content_requested_at,
       -- Appended by 20261227100000_status_by_content_proofs.sql; null with its switch off, as here.
       null::text as content_proof
from (
  select distinct on (pr.tenant_id, pr.entry_id) pr.*
  from cms.publish_requests pr
  where exists (
    select 1 from cms.memberships m
    where m.tenant_id = pr.tenant_id and m.user_id = (select auth.uid())
  )
    -- A repeat changed nothing: the state to show is the request before it.
    and not (pr.action = 'unpublish' and pr.status = 'superseded')
    -- Nor did a publish a newer request cancelled, when the unpublish before it still applies.
    and not (pr.action = 'publish' and pr.status = 'superseded' and pr.error ? 'newer_request_id'
             and coalesce((select c.action = 'unpublish' from cms.publish_requests c
                           where c.tenant_id = pr.tenant_id and c.entry_id = pr.entry_id
                             and c.status = 'committed' and c.requested_at < pr.requested_at
                           order by c.requested_at desc, c.id desc
                           limit 1), false))
  order by pr.tenant_id, pr.entry_id, pr.requested_at desc, pr.id desc
) as r
cross join lateral (
  -- The entry's newest request, shown or not: a panel waits for it, and it says why a publish ended.
  select n.id, n.action
  from cms.publish_requests n
  where n.tenant_id = r.tenant_id and n.entry_id = r.entry_id
  order by n.requested_at desc, n.id desc
  limit 1
) as newest
left join cms.releases rel on rel.tenant_id = r.tenant_id and rel.id = r.release_id
left join lateral (
  -- The tenant's latest delivered release (for `omitted` only).
  select lr.id, lr.number, lr.error
  from cms.releases lr
  where lr.tenant_id = r.tenant_id and lr.status = 'delivered'
  order by lr.number desc
  limit 1
) as latest_delivered on true
cross join lateral (
  -- Whether a release's error records the entry under `omitted` or `fallback` (each an array of
  -- objects carrying entryId). Inline: the view runs as the caller, who has no access to private.
  select bool_or(rr.which = 'request' and k.list @> pg_catalog.jsonb_build_array(
                   pg_catalog.jsonb_build_object('entryId', r.entry_id::text))) as in_request_release,
         bool_or(rr.which = 'latest' and k.list @> pg_catalog.jsonb_build_array(
                   pg_catalog.jsonb_build_object('entryId', r.entry_id::text))) as in_latest_release
  from (values ('request', rel.error), ('latest', latest_delivered.error)) as rr (which, error)
  cross join lateral (
    select rr.error -> key as list
    from (values ('omitted'), ('fallback')) as keys (key)
    where pg_catalog.jsonb_typeof(rr.error -> key) = 'array'
  ) as k
) as failed
cross join lateral (
  -- Whether a newer delivered release superseded the request's delivered release, whether the
  -- request's release is still within its worker's run (SUPERSEDED_GRACE, 420 s since its
  -- delivery), and whether the hour after its delivery ended (W1).
  select coalesce(rel.status = 'delivered' and latest_delivered.number > rel.number, false) as superseded,
         coalesce(rel.delivered_at > pg_catalog.now() - interval '420 seconds', false) as in_run,
         not coalesce(rel.delivered_at > pg_catalog.now() - interval '1 hour', false) as hour_over
) as sup
cross join lateral (
  -- Every active site of the tenant, with the request's own release's delivery for it (none
  -- before the worker has recorded the site). Never the newer release's: it did not check this
  -- entry. When superseded, a site that did not confirm the entry live counts as not_confirmed
  -- with no retry pending and not exhausted (the editor sees "Ekki staðfest á vef"), unless its own
  -- check may still be running (in_run, pending or not recorded yet, notify not failed), or (W1)
  -- the entry is an unpublish the site's delivery still checks (`withdrawals`, kept within the
  -- hour) or confirmed (`withdrawn`, live), or the entry was published before the site was
  -- connected (`before_site`): then the entry's own check on that site decides.
  select pg_catalog.count(*)::int as site_count,
         pg_catalog.count(*) filter (where sd.notify_status = 'ok')::int as sites_notified,
         pg_catalog.count(*) filter (where sd.live_status = 'ok')::int as sites_live_ok,
         pg_catalog.count(*) filter (where sd.live_status = 'not_confirmed')::int as sites_not_confirmed,
         coalesce(pg_catalog.bool_or(sd.kept and sd.notify_status = 'failed' and own.next_attempt_at is null), false) as notify_exhausted,
         coalesce(pg_catalog.bool_or(sd.live_status = 'not_confirmed' and sd.first_failed_at is not null
                                     and sd.next_attempt_at is null), false) as live_exhausted,
         coalesce(pg_catalog.bool_or(sd.live_status = 'not_confirmed' and sd.next_attempt_at is not null), false) as live_pending_retry,
         pg_catalog.count(*) filter (where bs.before_site and coalesce(ec.status, 'pending') = 'pending')::int as sites_check_pending,
         pg_catalog.count(*) filter (where bs.before_site and ec.status = 'unconfirmed')::int as sites_check_unconfirmed,
         coalesce(pg_catalog.bool_or(bs.before_site and ec.status = 'nothing_checked'), false) as check_nothing_checked
  from cms.sites s
  left join cms.site_deliveries own
    on own.tenant_id = s.tenant_id and own.site_id = s.id and own.release_id = r.release_id
  cross join lateral (
    -- Published before the site was connected: the newest request, a committed publish, whose
    -- delivered release the site never had, past its worker's run (a delivery not recorded yet is
    -- in progress, as before), and which came before the site's first delivery.
    select coalesce(own.release_id is null and r.id = newest.id and r.action = 'publish' and r.status = 'committed'
                    and rel.status = 'delivered' and not sup.in_run
                    and rel.number < (select pg_catalog.min(fr.number)
                                      from cms.site_deliveries fd
                                      join cms.releases fr on fr.tenant_id = fd.tenant_id and fr.id = fd.release_id
                                      where fd.tenant_id = s.tenant_id and fd.site_id = s.id),
                    false) as before_site
  ) as bs
  left join cms.site_entry_checks ec
    on bs.before_site and ec.tenant_id = s.tenant_id and ec.site_id = s.id and ec.entry_id = r.entry_id
       and ec.request_id = r.id
  cross join lateral (
    -- The unpublish's own withdrawal state on this site (W1).
    select coalesce(r.action = 'unpublish' and pg_catalog.jsonb_typeof(own.last_error -> 'withdrawn') = 'array'
                    and own.last_error -> 'withdrawn' ? r.entry_id::text, false) as confirmed,
           coalesce(r.action = 'unpublish' and pg_catalog.jsonb_typeof(own.last_error -> 'withdrawals') = 'array'
                    and own.last_error -> 'withdrawals' @> pg_catalog.jsonb_build_array(
                          pg_catalog.jsonb_build_object('entryId', r.entry_id::text)), false) as checking
  ) as w
  cross join lateral (
    select (not sup.superseded
            or own.live_status is not distinct from 'ok'
            or (sup.in_run and coalesce(own.live_status, 'pending') = 'pending'
                and own.notify_status is distinct from 'failed')) as keep_own
  ) as pick
  cross join lateral (
    -- Still checked past the hour: a failure, its retries unseen; exhausted once they ran out.
    -- Before the site: the entry's check, never scheduled or exhausted as a delivery is.
    select (not bs.before_site and (w.confirmed or w.checking or pick.keep_own)) as kept,
           case
             when bs.before_site then case when ec.status in ('confirmed', 'nothing_checked') then 'ok' end
             when w.confirmed then 'ok'
             else own.notify_status
           end as notify_status,
           case
             when bs.before_site then case when ec.status in ('confirmed', 'nothing_checked') then 'ok' else 'not_confirmed' end
             when w.confirmed then 'ok'
             when w.checking and sup.hour_over then 'not_confirmed'
             when w.checking or pick.keep_own then own.live_status
             else 'not_confirmed'
           end as live_status,
           case
             when bs.before_site or w.confirmed then null
             when w.checking and sup.hour_over then case when own.next_attempt_at is null then own.first_failed_at end
             when w.checking or pick.keep_own then own.first_failed_at
           end as first_failed_at,
           case
             when bs.before_site or w.confirmed or (w.checking and sup.hour_over) then null
             when w.checking or pick.keep_own then own.next_attempt_at
           end as next_attempt_at
  ) as sd
  where s.tenant_id = r.tenant_id and s.active
) as d;
grant select on tests.publication_status_before to authenticated;

select tests.seed();
-- A member of both tenants, as the agents' account is on production.
insert into cms.memberships (tenant_id, user_id) values (tests.tenant('demo'), tests.persona('editor_labak'));

create function tests.u(p_text text) returns uuid language sql immutable set search_path = '' as $$ select pg_catalog.md5(p_text)::uuid $$;
grant execute on function tests.u(text) to authenticated;

insert into cms.sites (id, tenant_id, base_url, revalidate_url, webhook_secret_ref, active)
select tests.u(t || '-site-' || s), tests.tenant(t), 'https://' || t || '-' || s || '.example', 'https://' || t || '-' || s || '.example/r',
       tests.u(t || '-secret-' || s), s <> 'd'
from unnest(array['labak', 'demo']) as t, unnest(array['a', 'b', 'c', 'd']) as s;

insert into cms.releases (id, tenant_id, number, status, bundle_path, created_at, delivered_at)
select tests.u(t || '-rel-' || n), tests.tenant(t), n, 'delivered', t || '/releases/' || n || '.json', at, at
from unnest(array['labak', 'demo']) as t, generate_series(1, 8) as n,
     lateral (select case n when 8 then now() - interval '1 minute' when 7 then now() - interval '30 minutes'
                            else now() - make_interval(hours => 12 - n) end as at) as x;

insert into cms.site_deliveries (release_id, site_id, tenant_id, notify_status, notify_attempts, notified_at, live_status, live_confirmed_at, first_failed_at, next_attempt_at)
select tests.u(t || '-rel-' || n), tests.u(t || '-site-' || s), tests.tenant(t),
       case when s = 'a' and n = 5 then 'failed' else 'ok' end, 1, now() - interval '1 hour',
       case when n = 8 and s = 'b' then 'not_confirmed' when n = 8 then 'pending' else 'ok' end,
       case when n < 8 then now() - interval '1 hour' end,
       case when n = 8 and s = 'b' then now() end,
       case when n = 8 and s = 'b' then now() + interval '1 minute' end
from unnest(array['labak', 'demo']) as t,
     (values ('a', 3), ('a', 5), ('a', 8), ('b', 6), ('b', 8), ('d', 1), ('d', 2), ('d', 4), ('d', 8)) as v (s, n);

insert into cms.entries (id, tenant_id, type, slug, created_by)
select tests.u(t || '-entry-' || i), tests.tenant(t), 'news', 'e-' || i, tests.persona('editor_' || t)
from unnest(array['labak', 'demo']) as t, generate_series(1, 48) as i;
insert into cms.revisions (id, tenant_id, entry_id, draft_version, schema_version, data, title, requested_by)
select tests.u(t || '-rev-' || i || '-' || v), tests.tenant(t), tests.u(t || '-entry-' || i), v, 1, '{}', 'e-' || i, tests.persona('editor_' || t)
from unnest(array['labak', 'demo']) as t, generate_series(1, 48) as i, generate_series(1, 2) as v;

-- One site's first delivery is to a release that then failed: the first delivery counts whatever became of it.
update cms.releases set status = 'failed' where id = tests.u('demo-rel-6');

-- Every entry: a publish committed in release 1 + (i mod 8).
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, revision_id, release_id)
select tests.u(t || '-req-' || i), tests.tenant(t), tests.u(t || '-entry-' || i), 'publish', 1, tests.persona('editor_' || t),
       now() - interval '13 hours', 'committed', tests.u(t || '-rev-' || i || '-1'), tests.u(t || '-rel-' || (1 + i % 8))
from unnest(array['labak', 'demo']) as t, generate_series(1, 48) as i;
-- Every 5th: unpublished afterwards, in release #7 or #8.
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, revision_id, release_id)
select tests.u(t || '-unp-' || i), tests.tenant(t), tests.u(t || '-entry-' || i), 'unpublish', null, tests.persona('editor_' || t),
       now() - interval '2 hours', 'committed', null, tests.u(t || '-rel-' || (7 + i % 2))
from unnest(array['labak', 'demo']) as t, generate_series(1, 48) as i where i % 5 = 0;
-- Every 7th: a newer publish still pending.
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status)
select tests.u(t || '-pend-' || i), tests.tenant(t), tests.u(t || '-entry-' || i), 'publish', 2, tests.persona('editor_' || t),
       now() - interval '1 minute', 'pending'
from unnest(array['labak', 'demo']) as t, generate_series(1, 48) as i where i % 7 = 0;
-- Every 11th: a newer publish that a newer request cancelled.
insert into cms.publish_requests (id, tenant_id, entry_id, action, draft_version, requested_by, requested_at, status, error)
select tests.u(t || '-canc-' || i), tests.tenant(t), tests.u(t || '-entry-' || i), 'publish', 2, tests.persona('editor_' || t),
       now() - interval '90 minutes', 'superseded', jsonb_build_object('newer_request_id', tests.u(t || '-none-' || i))
from unnest(array['labak', 'demo']) as t, generate_series(1, 48) as i where i % 11 = 0;

-- Before-site checks on A and B, in every state, for the entries' first request.
insert into cms.site_entry_checks (site_id, entry_id, tenant_id, request_id, revision_id, status, attempts, next_attempt_at)
select tests.u(t || '-site-' || s), tests.u(t || '-entry-' || i), tests.tenant(t), tests.u(t || '-req-' || i), tests.u(t || '-rev-' || i || '-1'),
       st, 1, case when st = 'pending' then now() + interval '10 minutes' end
from unnest(array['labak', 'demo']) as t, unnest(array['a', 'b', 'd']) as s, generate_series(1, 48) as i,
     lateral (select (array['pending', 'confirmed', 'unconfirmed', 'nothing_checked'])[1 + (i + ascii(s)) % 4] as st) as x
where (i + ascii(s)) % 5 <> 0;

create function tests.only_before() returns bigint language sql stable set search_path = ''
as $$ select pg_catalog.count(*) from (select * from tests.publication_status_before except all select * from api.publication_status) as x $$;
create function tests.only_after() returns bigint language sql stable set search_path = ''
as $$ select pg_catalog.count(*) from (select * from api.publication_status except all select * from tests.publication_status_before) as x $$;
grant execute on function tests.only_before(), tests.only_after() to authenticated;

-- Both tenants at once.
select tests.act_as(tests.persona('editor_labak'));
select is((select count(*) from api.publication_status), 96::bigint, 'a member of both tenants reads a row per entry of each');
select ok((select count(*) from api.publication_status where sites_check_pending > 0) > 0
          and (select count(*) from api.publication_status where sites_check_unconfirmed > 0) > 0
          and (select count(*) from api.publication_status where nothing_checked) > 0
          and (select count(*) from api.publication_status where sites_live_ok > 0) > 0
          and (select count(*) from api.publication_status where sites_not_confirmed > 0) > 0
          and (select count(distinct site_count) from api.publication_status) = 1,
          'the history reaches the before-site states, on three active sites');
select is(tests.only_before(), 0::bigint, 'both tenants: no row only in the definition before');
select is(tests.only_after(), 0::bigint, 'both tenants: no row only in the definition after');

-- One tenant: the other's deliveries decide nothing.
select tests.act_as(tests.persona('editor_demo'));
select is((select count(*) from api.publication_status), 48::bigint, 'a member of one tenant reads that tenant');
select is(tests.only_before() + tests.only_after(), 0::bigint, 'one tenant: identical rows');

-- A single entry, as the publish panel reads it.
select is((select count(*) from (
             select * from tests.publication_status_before where entry_id = tests.u('demo-entry-13')
             except all select * from api.publication_status where entry_id = tests.u('demo-entry-13')) as x)
          + (select count(*) from (
             select * from api.publication_status where entry_id = tests.u('demo-entry-13')
             except all select * from tests.publication_status_before where entry_id = tests.u('demo-entry-13')) as y),
          0::bigint, 'one entry: identical row');
select is((select count(*) from api.publication_status where entry_id = tests.u('demo-entry-13')), 1::bigint, 'one entry: one row');

-- Nobody's tenant: nothing, in both.
select tests.act_as(tests.persona('outsider'));
select is((select count(*) from api.publication_status) + (select count(*) from tests.publication_status_before), 0::bigint,
          'a non-member reads nothing from either');

-- api.worker_entry_check_candidates, which 20261220170200_send_again.sql replaced for a third kind of
-- request: with none in the history it names what the definition before it
-- (20261204120000_entry_checks_claim_once.sql, word for word) names.
select tests.act_as_owner();
create function tests.candidates_before(p_site_id uuid default null)
returns table (tenant_id uuid, tenant_slug text, site_id uuid, entry_id uuid, request_id uuid, revision_id uuid,
               release_id uuid, release_number int, bundle_path text, previous_bundle_path text)
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode = 'force_generic_plan'
as $$
#variable_conflict use_column
begin
  return query
  with latest as (
    -- Each active tenant's latest delivered release: what its sites serve.
    select distinct on (r.tenant_id) r.id, r.tenant_id, r.number, r.bundle_path
    from cms.releases r
    join cms.tenants t on t.id = r.tenant_id and t.status = 'active'
    where r.status = 'delivered'
    order by r.tenant_id, r.number desc
  )
  select l.tenant_id, t.slug, s.id, e.id, n.id, n.revision_id, l.id, l.number, l.bundle_path,
         (select p.bundle_path from cms.releases p
          where p.tenant_id = l.tenant_id and p.status = 'delivered' and p.number < l.number
          order by p.number desc limit 1)
  from latest l
  join cms.tenants t on t.id = l.tenant_id
  join cms.sites s on s.tenant_id = l.tenant_id and s.active and (p_site_id is null or s.id = p_site_id)
  -- The site accepted the latest release.
  join cms.site_deliveries ld on ld.tenant_id = l.tenant_id and ld.release_id = l.id and ld.site_id = s.id
                             and ld.notify_status = 'ok'
  cross join lateral (
    -- The site's first recorded delivery: when it was connected, as far as the releases tell.
    select pg_catalog.min(fr.number) as number
    from cms.site_deliveries fd
    join cms.releases fr on fr.tenant_id = fd.tenant_id and fr.id = fd.release_id
    where fd.tenant_id = s.tenant_id and fd.site_id = s.id
  ) as first_delivery
  join cms.entries e on e.tenant_id = l.tenant_id and e.published_rev_id is not null and e.archived_at is null
  cross join lateral (
    -- The entry's newest request, whatever its status (as api.publication_status's `newest`).
    select pr.id, pr.action, pr.status, pr.revision_id, pr.release_id
    from cms.publish_requests pr
    where pr.tenant_id = e.tenant_id and pr.entry_id = e.id
    order by pr.requested_at desc, pr.id desc
    limit 1
  ) as n
  join cms.releases own on own.tenant_id = e.tenant_id and own.id = n.release_id and own.status = 'delivered'
  where n.action = 'publish' and n.status = 'committed' and n.revision_id = e.published_rev_id
    and own.number < first_delivery.number
    -- Past its worker's run (420 s, decision 37.1): a delivery still to be recorded is not missing.
    and own.delivered_at <= pg_catalog.now() - interval '420 seconds'
    and not exists (select 1 from cms.site_deliveries x
                    where x.site_id = s.id and x.release_id = own.id);
end;
$$;
grant execute on function tests.candidates_before(uuid) to service_role;
update cms.entries e set published_rev_id = tests.u(t.slug || '-rev-' || i || '-1'), published_draft_version = 1, first_published_at = now(), last_published_at = now()
from cms.tenants t, generate_series(1, 48) as i
where t.id = e.tenant_id and e.id = tests.u(t.slug || '-entry-' || i) and i % 5 <> 0;
select tests.act_as_service();
select ok((select count(*) from tests.candidates_before()) > 10, 'the history has entries from before a site was connected');
select is((select count(*) from (select * from tests.candidates_before() except all select * from api.worker_entry_check_candidates()) x)
          + (select count(*) from (select * from api.worker_entry_check_candidates() except all select * from tests.candidates_before()) y),
          0::bigint, 'the candidates: identical rows');
select tests.act_as_owner();

select * from finish();
rollback;
