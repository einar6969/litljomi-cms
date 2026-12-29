-- When a version was on the site („Á vefnum frá …“, TM-09; decision 111.3; spec §4.6, §7.4). Generic, every
-- tenant.
--
-- api.entry_history gains three keys on each item, and nothing else changes: the same signature, columns,
-- order, pages and every other key, `confirmed_at` included.
--
--   `seen_at`  the **earliest** time every site was seen to show this very publication, by exactly the rules
--              `confirmed_at` goes by (1 to 6 of 20261228120000_history_reads.sql), which gives the latest. The
--              two differ only when the version was also sent again. For a withdrawal, whose `confirmed_at`
--              stays null, the time its own request was seen to be carried out, by the same rules: its delivery
--              confirmed on every active site, with a page checked, before the next publication's release began
--              and before the tenant's next release was delivered.
--   `seen_own` whether `seen_at` says when the change came, and not only that it had come by then: true when that
--              earliest confirmation is of the item's own request (not a send again), whose release neither left
--              the entry out nor served its older version, and came within five minutes of that release's
--              delivery (the five minutes after which a change is called a problem, §4.6). False otherwise, and
--              without a `seen_at`.
--   `held`     for a publication: that no delivered release from its own on, and before the one with the
--              entry's next publication or withdrawal, recorded the entry as left out (omitted), served from an
--              older version (fallback) or removed. Its own counts because a repeat of a version is a
--              publication too: a repeat left out of its own release took off what the first one had put
--              there. False where one did, null where the publication is in no release; always null for a
--              withdrawal.
--
-- **What may be made of them.** That the version was on the site from its own `seen_at` to the `seen_at` of
-- what came next, only when both are there, it was held, and what came next has `seen_own`: a confirmation by a
-- late retry or a send again is only an upper bound on when the older version went. A late beginning only
-- shortens what is claimed, so it needs no such proof. Without the evidence they are null or false, and
-- the editor says nothing (decision 111.3). They are times a site was *seen*, not the moment it changed.
--
-- **Who reads it:** as before: the caller's own membership first, SECURITY INVOKER, authenticated only. The
-- one table newly read is cms.release_changes, which members read already (§4.5).
--
-- Deploy order and compatibility. This migration first, then the code. Deployed code reads the keys it
-- knows. The whole body is restated from 20261228120000_history_reads.sql; the grants stay with the
-- function (create or replace), and are repeated.
--
-- Additive and forward-only: one function replaced with the same signature; no table, grant or policy.

create or replace function api.entry_history(p_tenant_id uuid, p_entry_id uuid, p_before_at timestamptz default null,
                                  p_before_id uuid default null, p_limit int default 100)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with entry as materialized (
    select e.id, e.published_rev_id
    from cms.entries e
    where e.tenant_id = p_tenant_id and e.id = p_entry_id
      and exists (select 1 from cms.memberships m where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()))
  ),
  size as (
    select least(greatest(coalesce(p_limit, 100), 1), 100) as n
  ),
  requests as materialized (
    select pr.id, pr.entry_id, pr.action, pr.requested_at, pr.requested_by, pr.revision_id,
           pg_catalog.row_number() over (order by pr.requested_at desc, pr.id desc) as rn
    from cms.publish_requests pr
    where exists (select 1 from entry) and pr.tenant_id = p_tenant_id and pr.entry_id = p_entry_id
      and pr.status = 'committed' and pr.action in ('publish', 'unpublish')
      and (p_before_at is null or p_before_id is null or (pr.requested_at, pr.id) < (p_before_at, p_before_id))
    order by pr.requested_at desc, pr.id desc
    limit (select n + 201 from size)
  ),
  compared as materialized (
    select q.*, v.committed_at, v.draft_version, v.schema_version, v.data,
           pg_catalog.lag(q.action) over (order by q.rn desc) is not distinct from 'unpublish' as after_withdrawal,
           pg_catalog.lag(v.schema_version) over (partition by q.action order by q.rn desc) as prev_schema,
           pg_catalog.lag(v.data) over (partition by q.action order by q.rn desc) as prev_data
    from requests q
    left join cms.revisions v on v.tenant_id = p_tenant_id and v.entry_id = p_entry_id and v.id = q.revision_id
                             and q.action = 'publish'
  ),
  judged as (
    select c.*,
           -- Folds into the publication just before it: identical, and nothing in between.
           coalesce(c.action = 'publish' and not c.after_withdrawal and c.schema_version = c.prev_schema
                    and c.data = c.prev_data, false) as folds
    from compared c
  ),
  page as (
    select coalesce((select pg_catalog.min(j.rn) from judged j where j.rn >= (select n from size) and not j.folds),
                    (select pg_catalog.max(j.rn) from judged j)) as last
  ),
  ending as (
    select least(p.last, (select n + 200 from size)) as last from page p
  ),
  site as (
    select r.id as request_id, r.tenant_id, r.entry_id, r.action, r.status, r.error, r.requested_at,
           rel.number as release_number, rel.status as release_status,
           coalesce(failed.in_request_release
                    or (rel.status = 'delivered' and latest_delivered.number > rel.number and failed.in_latest_release),
                    false) as omitted,
           null::text[] as missing_assets,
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
           r.id as latest_request_id, r.action as latest_action,
           -- A7: the request's own delivered release recorded that no page is checked for the entry, or a
           -- before-site check found that (its media answered, no page is checked).
           (coalesce(rel.status = 'delivered'
                     and pg_catalog.jsonb_typeof(rel.error -> 'nothingChecked') = 'array'
                     and rel.error -> 'nothingChecked' @> pg_catalog.jsonb_build_array(
                           pg_catalog.jsonb_build_object('entryId', r.entry_id::text)),
                     false)
            or d.check_nothing_checked) as nothing_checked,
           d.sites_check_pending, d.sites_check_unconfirmed,
           -- When the content this row speaks of was asked to be published: a send again publishes nothing,
           -- so it is the publish that committed the revision it names. Null until it has committed.
           case when r.action = 'redeliver' then
             (select pg_catalog.max(p.requested_at) from cms.publish_requests p
              where p.tenant_id = r.tenant_id and p.entry_id = r.entry_id and p.revision_id = r.revision_id and p.action = 'publish')
           else r.requested_at end as content_requested_at,
           -- Stage 2b (above): whether the content a later release gave the entry is proven on its sites.
           case
             when r.action in ('publish', 'redeliver') and r.status = 'committed' and rel.status = 'delivered'
                  and exists (select 1 from cms.feature_switches f
                              where f.feature = 'status_by_content' and (f.tenant_id is null or f.tenant_id = r.tenant_id)) then
               (select case when pg_catalog.bool_or(x.proof = 'unconfirmed') then 'unconfirmed'
                            when pg_catalog.bool_or(x.proof = 'pending') then 'pending' end
                from (
                  -- The latest delivered release since the request's own that added or changed the entry.
                  select n.number
                  from cms.release_changes c
                  join cms.releases n on n.tenant_id = c.tenant_id and n.id = c.release_id
                  where c.tenant_id = r.tenant_id and c.entry_id = r.entry_id and c.change in ('added', 'changed')
                    and n.status = 'delivered' and n.number > rel.number
                  order by n.number desc
                  limit 1
                ) as changed
                cross join lateral (
                  -- Each active site delivered to by it or an earlier release, and the entry's proof there.
                  select case
                           when p.site_id is null or p.release_number < changed.number then 'pending'
                           when p.expect <> 'present' then null
                           when p.status = 'pending' then 'pending'
                           when p.status = 'unconfirmed' then 'unconfirmed'
                         end as proof
                  from cms.sites s
                  left join cms.site_entry_proofs p on p.tenant_id = s.tenant_id and p.site_id = s.id and p.entry_id = r.entry_id
                  where s.tenant_id = r.tenant_id and s.active
                    and (first_delivery.by_site ->> s.id::text)::bigint <= changed.number
                ) as x)
           end as content_proof
    from (
      select pr.* from cms.publish_requests pr
      where exists (select 1 from entry) and pr.tenant_id = p_tenant_id and pr.entry_id = p_entry_id and pr.status = 'committed'
      order by pr.requested_at desc, pr.id desc
      limit 1
    ) as r
    cross join lateral (
      -- Whether it is the entry's newest request too, but for a superseded send again (as the view reads it).
      select not exists (select 1 from cms.publish_requests x
                         where x.tenant_id = r.tenant_id and x.entry_id = r.entry_id
                           and (x.requested_at, x.id) > (r.requested_at, r.id)
                           and not (x.action = 'redeliver' and x.status = 'superseded')) as is_newest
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
    left join (
      -- Each site's first delivered-to release number, once per tenant and not once per entry and
      -- site: `before_site` below compares the request's release with it.
      select per_site.tenant_id, pg_catalog.jsonb_object_agg(per_site.site_id::text, per_site.first_number) as by_site
      from (select fd.tenant_id, fd.site_id, pg_catalog.min(fr.number) as first_number
            from cms.site_deliveries fd
            join cms.releases fr on fr.tenant_id = fd.tenant_id and fr.id = fd.release_id
            where fd.tenant_id = p_tenant_id
            group by fd.tenant_id, fd.site_id) as per_site
      group by per_site.tenant_id
    ) as first_delivery on first_delivery.tenant_id = r.tenant_id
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
             pg_catalog.count(*) filter (where bs.before_site and coalesce(ec.status, 'pending') = 'pending' and newest.is_newest)::int as sites_check_pending,
             pg_catalog.count(*) filter (where bs.before_site and (ec.status = 'unconfirmed'
                                                                   or (coalesce(ec.status, 'pending') = 'pending' and not newest.is_newest)))::int as sites_check_unconfirmed,
             coalesce(pg_catalog.bool_or(bs.before_site and ec.status = 'nothing_checked'), false) as check_nothing_checked
      from cms.sites s
      left join cms.site_deliveries own
        on own.tenant_id = s.tenant_id and own.site_id = s.id and own.release_id = r.release_id
      cross join lateral (
        -- Published before the site was connected: the newest request, a committed publish or send again,
        -- whose delivered release the site never had, past its worker's run (a delivery not recorded yet is
        -- in progress, as before), and which came before the site's first delivery. A superseded send again
        -- after it is passed over, as api.worker_entry_check_candidates does.
        select coalesce(own.release_id is null and r.action in ('publish', 'redeliver') and r.status = 'committed'
                        and rel.status = 'delivered' and not sup.in_run
                        and rel.number < (first_delivery.by_site ->> s.id::text)::bigint,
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
    ) as d
  )
  select pg_catalog.jsonb_build_object(
    'items', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', j.id,
               'action', j.action,
               'revision_id', case when j.action = 'publish' then j.revision_id end,
               'at', case when j.action = 'publish' then j.committed_at else j.requested_at end,
               'actor', j.requested_by,
               'published', coalesce(j.action = 'publish' and j.revision_id = (select e.published_rev_id from entry e), false),
               'first', j.action = 'publish' and j.prev_schema is null,
               'schema_changed', coalesce(j.schema_version <> j.prev_schema, false),
               'after_withdrawal', j.action = 'publish' and j.after_withdrawal,
               'fields', changed.fields,
               'restored_from', restored.source,
               'confirmed_at', case when j.action = 'publish' then confirmed.at end,
               'seen_at', confirmed.first_at,
               'seen_own', coalesce(confirmed.own_at = confirmed.first_at, false),
               'held', held.is) order by j.rn)
      from judged j
      cross join lateral (
        select case when j.schema_version = j.prev_schema then coalesce((
                 select pg_catalog.jsonb_agg(key order by key)
                 from pg_catalog.jsonb_each(j.data) as a (key, value)
                 full join pg_catalog.jsonb_each(j.prev_data) as b (key, value) using (key)
                 where a.value is distinct from b.value), '[]'::jsonb) end as fields
      ) as changed
      left join lateral (
        select pg_catalog.jsonb_build_object('revision_id', src.id, 'at', src.committed_at) as source
        from cms.activity a
        join cms.revisions src on src.tenant_id = a.tenant_id and src.entry_id = a.entry_id
                              and src.id::text = a.ref ->> 'revision_id'
        where j.action = 'publish' and a.tenant_id = p_tenant_id and a.entry_id = p_entry_id and a.kind = 'draft.restored'
          and a.ref -> 'draft_version' = pg_catalog.to_jsonb(j.draft_version)
        order by a.id desc
        limit 1
      ) as restored on true
      left join lateral (
        -- The publication's own confirmation (rules 1 to 6 of 20261228120000_history_reads.sql), its own request's
        -- or a send again's of the same revision; a withdrawal's, by the same rules, its own request's alone.
        -- The latest is `confirmed_at`, the earliest `seen_at`; null without the evidence. `own_at` is the item's
        -- own request's, when it was prompt.
        select pg_catalog.max(ok.at) as at, pg_catalog.min(ok.at) as first_at,
               pg_catalog.min(ok.at) filter (where ev.id = j.id and ok.at <= l.delivered_at + interval '5 minutes') as own_at
        from cms.publish_requests ev
        join cms.releases l on l.tenant_id = ev.tenant_id and l.id = ev.release_id and l.status = 'delivered'
                           and l.delivered_at >= timestamptz '2026-11-14 00:00:00+00'
        cross join lateral (
          select pg_catalog.max(sd.live_confirmed_at) as at
          from cms.site_deliveries sd
          where sd.tenant_id = ev.tenant_id and sd.release_id = l.id
          having pg_catalog.bool_and(sd.live_status = 'ok' and sd.live_confirmed_at is not null)
        ) as ok
        where ev.tenant_id = p_tenant_id and ev.entry_id = j.entry_id and ev.status = 'committed'
          and ((j.action = 'publish' and ev.revision_id = j.revision_id and ev.action in ('publish', 'redeliver'))
               or (j.action = 'unpublish' and ev.id = j.id))
          and not exists (select 1 from cms.publish_requests z
                          where z.tenant_id = ev.tenant_id and z.entry_id = ev.entry_id and z.release_id = ev.release_id
                            and z.status = 'committed' and (z.requested_at, z.id) > (ev.requested_at, ev.id))
          and not exists (select 1 from (values ('omitted'), ('fallback'), ('nothingChecked')) as k (key)
                          where pg_catalog.jsonb_typeof(l.error -> k.key) = 'array'
                            and l.error -> k.key @> pg_catalog.jsonb_build_array(
                                  pg_catalog.jsonb_build_object('entryId', ev.entry_id::text)))
          and exists (select 1 from cms.sites s where s.tenant_id = ev.tenant_id and s.active)
          and not exists (select 1 from cms.sites s
                          where s.tenant_id = ev.tenant_id and s.active
                            and not exists (select 1 from cms.site_deliveries o where o.tenant_id = l.tenant_id and o.release_id = l.id and o.site_id = s.id))
          and not exists (select 1 from cms.publish_requests n
                          join cms.releases nl on nl.tenant_id = n.tenant_id and nl.id = n.release_id
                          where n.tenant_id = ev.tenant_id and n.entry_id = ev.entry_id and n.status = 'committed'
                            and n.action in ('publish', 'unpublish') and (n.requested_at, n.id) > (ev.requested_at, ev.id)
                            and nl.created_at <= ok.at)
          and not exists (select 1 from cms.releases later
                          where later.tenant_id = l.tenant_id and later.number > l.number and later.status = 'delivered'
                            and later.delivered_at <= ok.at)
      ) as confirmed on true
      left join lateral (
        -- Whether nothing recorded says that the site was given something else, or nothing, for the entry from
        -- this publication's release on, up to that of the entry's next publication or withdrawal.
        select not exists (
                 select 1 from cms.releases l
                 where l.tenant_id = p_tenant_id and l.status = 'delivered' and l.number >= own.number
                   and (upto.number is null or l.number < upto.number)
                   and (exists (select 1 from (values ('omitted'), ('fallback')) as k (key)
                                where pg_catalog.jsonb_typeof(l.error -> k.key) = 'array'
                                  and l.error -> k.key @> pg_catalog.jsonb_build_array(
                                        pg_catalog.jsonb_build_object('entryId', j.entry_id::text)))
                        or exists (select 1 from cms.release_changes c
                                   where c.tenant_id = l.tenant_id and c.release_id = l.id and c.entry_id = j.entry_id and c.change = 'removed'))
               ) as is
        from cms.publish_requests q
        join cms.releases own on own.tenant_id = q.tenant_id and own.id = q.release_id
        left join lateral (
          select nl.number
          from cms.publish_requests n
          left join cms.releases nl on nl.tenant_id = n.tenant_id and nl.id = n.release_id
          where n.tenant_id = q.tenant_id and n.entry_id = q.entry_id and n.status = 'committed'
            and n.action in ('publish', 'unpublish') and (n.requested_at, n.id) > (q.requested_at, q.id)
          order by n.requested_at, n.id
          limit 1
        ) as upto on true
        where q.tenant_id = p_tenant_id and q.id = j.id
      ) as held on j.action = 'publish'
      where j.rn <= (select last from ending)), '[]'::jsonb),
    'next', (select pg_catalog.jsonb_build_object('at', j.requested_at, 'id', j.id)
             from judged j
             where j.rn = (select last from ending) and exists (select 1 from judged o where o.rn > j.rn)),
    'site', (select pg_catalog.to_jsonb(s) from site s),
    'draft', (select pg_catalog.jsonb_build_object('version', d.version, 'saved_at', d.updated_at, 'saved_by', d.updated_by)
              from cms.drafts d where d.tenant_id = p_tenant_id and d.entry_id = p_entry_id))
  from entry;
$$;

revoke all on function api.entry_history(uuid, uuid, timestamptz, uuid, int) from public, anon, service_role;
grant execute on function api.entry_history(uuid, uuid, timestamptz, uuid, int) to authenticated;
