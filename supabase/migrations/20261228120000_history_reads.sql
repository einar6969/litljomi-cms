-- What the editor reads for „Fyrri útgáfur“ and „Virkni“ (decision 111; spec §2.4, §4.6, §5.5, §7.4).
-- Generic, every tenant. Two functions that only read; nothing is stored for them.
--
--   1. api.entry_history(p_tenant_id, p_entry_id, p_before_at, p_before_id, p_limit): an entry's committed
--      publications and withdrawals, newest first, with what changed in each, by field name; the state
--      of its last committed request; and who saved the draft last.
--   2. api.tenant_activity(p_tenant_id, p_types, p_before_at, p_before_key, p_limit): the tenant's
--      publications, withdrawals, latest saves, and what the activity record (§4.7) holds of moves, the
--      trash and changes to files' details, newest first.
--
-- **Who reads what.** SECURITY INVOKER: every table is read as the caller. RLS alone would not do:
-- cms.publish_requests, cms.releases, cms.sites and cms.site_deliveries each have a second policy that
-- lets a platform admin at aal2 read every tenant's rows. So both functions first ask for the caller's
-- own membership of p_tenant_id, as api.publication_status does, and answer nothing without it (null,
-- and no row); and every table is filtered by p_tenant_id. Executable by authenticated only.
--
-- **No content values.** Field names, ids, times, counts, an entry's title and slug and a file's name.
--
-- **The history's order** is the requests' (requested_at, id), which is also the order they commit in: a
-- request that finds a newer one committed ends superseded (decision 108). A send again publishes
-- nothing and has no row. A version is compared with the publication before it, also across a
-- withdrawal. `fields` is null for the first one and across a schema version, and empty for identical
-- content. A page ends after p_limit rows, or where the run of identical publications that reaches its
-- end stops (at most 200 rows further on), so a run is not cut; `next` is the cursor of the following
-- page, null at the end.
--
-- **`restored_from`:** a recorded restoration (draft.restored) that resulted in exactly the draft
-- version this publication carried, so the draft was published as it was restored. Never inferred.
--
-- **`confirmed_at`:** when the sites were seen to show this very publication. A release's delivery is
-- `ok` for all its entries together, so more is asked:
--   1. the request is the entry's last in its release, so the release carried this revision;
--   2. the release doesn't record the entry as omitted, served from its older version (fallback) or with
--      no page checked (nothingChecked);
--   3. every delivery of the release is `ok` with a time, and every active site has one (a time left
--      from an earlier attempt, on a delivery that is no longer `ok`, counts for nothing);
--   4. the confirmation came before the release with the entry's next publication or withdrawal began, so
--      no late retry can have seen newer content;
--   5. the release was delivered from 2026-11-14 on: that an entry has no page to check is recorded
--      since 2026-11-13 (20261112220000_nothing_checked), and before that `ok` may mean nothing was looked at;
--   6. when the release also carries a withdrawal, the confirmation came before the tenant's next release was
--      delivered: after that the worker checks only the withdrawals again (confirmWithdrawals), and `ok` then
--      says nothing of when, or whether, the publication was seen.
-- A send again of the same revision is evidence by the same rules. Without the evidence: null.
--
-- **`site`** is the entry's last committed request in api.publication_status's own columns, by that view's
-- own rules, so that the editor decides what it means with the same code (editor/publish/status.ts).
-- The view shows only the newest request, and one refused before its commit says nothing of the site.
-- Whenever the view shows a committed request, the two are the same
-- (tests/database/141_history_reads.test.sql). One difference, only behind a newer request that was
-- refused: a check of a site connected later is not made then (api.worker_entry_check_candidates), so it
-- counts as run out and not as still to come.
--
-- **The activity.** `at` and `key` are the cursor, a total order. A publication is there from its
-- commit, before any site has confirmed it; `latest` says that nothing later was committed for the entry,
-- so api.publication_status speaks of it. Saves are the latest of each entry whose draft is not what is
-- published. An entry trashed before the record began (2026-12-20) comes from the entry itself.
-- p_types: only entries of these types (null: all).
--
-- Additive and forward-only: two new functions; no table, column, grant, policy or existing function
-- touched. search_path = '' and schema-qualified names throughout.

create function api.entry_history(p_tenant_id uuid, p_entry_id uuid, p_before_at timestamptz default null,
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
               'confirmed_at', confirmed.at) order by j.rn)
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
        -- The publication's own confirmation (rules 1 to 6 above), its own request's or a send again's of the
        -- same revision; null without the evidence.
        select pg_catalog.max(ok.at) as at
        from cms.publish_requests ev
        join cms.releases l on l.tenant_id = ev.tenant_id and l.id = ev.release_id and l.status = 'delivered'
                           and l.delivered_at >= timestamptz '2026-11-14 00:00:00+00'
        cross join lateral (
          select pg_catalog.max(sd.live_confirmed_at) as at
          from cms.site_deliveries sd
          where sd.tenant_id = ev.tenant_id and sd.release_id = l.id
          having pg_catalog.bool_and(sd.live_status = 'ok' and sd.live_confirmed_at is not null)
        ) as ok
        where ev.tenant_id = p_tenant_id and ev.entry_id = j.entry_id and ev.revision_id = j.revision_id
          and ev.status = 'committed' and ev.action in ('publish', 'redeliver')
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
          and not (exists (select 1 from cms.publish_requests w
                           where w.tenant_id = ev.tenant_id and w.release_id = l.id and w.status = 'committed' and w.action = 'unpublish')
                   and exists (select 1 from cms.releases later
                               where later.tenant_id = l.tenant_id and later.number > l.number and later.status = 'delivered'
                                 and later.delivered_at <= ok.at))
      ) as confirmed on j.action = 'publish'
      where j.rn <= (select last from ending)), '[]'::jsonb),
    'next', (select pg_catalog.jsonb_build_object('at', j.requested_at, 'id', j.id)
             from judged j
             where j.rn = (select last from ending) and exists (select 1 from judged o where o.rn > j.rn)),
    'site', (select pg_catalog.to_jsonb(s) from site s),
    'draft', (select pg_catalog.jsonb_build_object('version', d.version, 'saved_at', d.updated_at, 'saved_by', d.updated_by)
              from cms.drafts d where d.tenant_id = p_tenant_id and d.entry_id = p_entry_id))
  from entry;
$$;

create function api.tenant_activity(p_tenant_id uuid, p_types text[] default null, p_before_at timestamptz default null,
                                    p_before_key text default null, p_limit int default 50)
returns table (at timestamptz, key text, kind text, actor uuid, entry_id uuid, entry_type text, title text, slug text,
               first_published_at timestamptz, archived_at timestamptz, latest boolean, confirmed_at timestamptz,
               asset_id uuid, filename text, mime text, fields jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  with member as materialized (
    select least(greatest(coalesce(p_limit, 50), 1), 200) as n
    from cms.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
  ),
  -- Each source gives at most a page of its own, already past the cursor.
  published as (
    select v.committed_at as at, 'p:' || pr.id as key, 'published' as kind, pr.requested_by as actor, pr.entry_id,
           v.title, pr.revision_id, pr.requested_at, pr.id
    from cms.publish_requests pr
    join cms.revisions v on v.tenant_id = pr.tenant_id and v.entry_id = pr.entry_id and v.id = pr.revision_id
    join cms.entries e on e.tenant_id = pr.tenant_id and e.id = pr.entry_id
    where exists (select 1 from member) and pr.tenant_id = p_tenant_id and pr.status = 'committed' and pr.action = 'publish'
      and (p_types is null or e.type = any (p_types))
      and (p_before_at is null or (v.committed_at, ('p:' || pr.id) collate "C") < (p_before_at, coalesce(p_before_key, '') collate "C"))
    order by v.committed_at desc, ('p:' || pr.id) collate "C" desc
    limit (select n from member)
  ),
  withdrawn as (
    select pr.requested_at as at, 'u:' || pr.id as key, 'withdrawn' as kind, pr.requested_by as actor, pr.entry_id
    from cms.publish_requests pr
    join cms.entries e on e.tenant_id = pr.tenant_id and e.id = pr.entry_id
    where exists (select 1 from member) and pr.tenant_id = p_tenant_id and pr.status = 'committed' and pr.action = 'unpublish'
      and (p_types is null or e.type = any (p_types))
      and (p_before_at is null or (pr.requested_at, ('u:' || pr.id) collate "C") < (p_before_at, coalesce(p_before_key, '') collate "C"))
    order by pr.requested_at desc, ('u:' || pr.id) collate "C" desc
    limit (select n from member)
  ),
  saved as (
    -- Not what is published, as api.entry_detail says „draft“ or „changed“.
    select d.updated_at as at, 's:' || d.entry_id as key, 'saved' as kind, d.updated_by as actor, d.entry_id
    from cms.drafts d
    join cms.entries e on e.tenant_id = d.tenant_id and e.id = d.entry_id
    where exists (select 1 from member) and d.tenant_id = p_tenant_id and e.archived_at is null
      and (e.published_rev_id is null or (d.version > e.published_draft_version and not d.same_as_published))
      and (p_types is null or e.type = any (p_types))
      and (p_before_at is null or (d.updated_at, ('s:' || d.entry_id) collate "C") < (p_before_at, coalesce(p_before_key, '') collate "C"))
    order by d.updated_at desc, ('s:' || d.entry_id) collate "C" desc
    limit (select n from member)
  ),
  recorded as (
    select a.at, 'a:' || a.id as key,
           case a.kind when 'entry.moved' then 'moved' when 'entry.trashed' then 'trashed'
                       when 'entry.untrashed' then 'untrashed' else 'details' end as kind,
           a.actor_id as actor, a.entry_id, a.asset_id, a.ref -> 'fields' as fields
    from cms.activity a
    where exists (select 1 from member) and a.tenant_id = p_tenant_id
      and a.kind in ('entry.moved', 'entry.trashed', 'entry.untrashed', 'asset.details_changed')
      and (a.entry_type is null or p_types is null or a.entry_type = any (p_types))
      and (p_before_at is null or (a.at, ('a:' || a.id) collate "C") < (p_before_at, coalesce(p_before_key, '') collate "C"))
    order by a.at desc, ('a:' || a.id) collate "C" desc
    limit (select n from member)
  ),
  trashed_before as (
    select e.archived_at as at, 't:' || e.id as key, 'trashed' as kind, e.trashed_by as actor, e.id as entry_id
    from cms.entries e
    where exists (select 1 from member) and e.tenant_id = p_tenant_id and e.archived_at is not null
      and not exists (select 1 from cms.activity a
                      where a.tenant_id = e.tenant_id and a.entry_id = e.id and a.kind = 'entry.trashed')
      and (p_types is null or e.type = any (p_types))
      and (p_before_at is null or (e.archived_at, ('t:' || e.id) collate "C") < (p_before_at, coalesce(p_before_key, '') collate "C"))
    order by e.archived_at desc, ('t:' || e.id) collate "C" desc
    limit (select n from member)
  ),
  events as (
    select u.*
    from (
      select x.at, x.key, x.kind, x.actor, x.entry_id, x.title, x.revision_id, x.requested_at, x.id, null::uuid as asset_id, null::jsonb as fields from published x
      union all
      select x.at, x.key, x.kind, x.actor, x.entry_id, null, null, null, null, null, null from withdrawn x
      union all
      select x.at, x.key, x.kind, x.actor, x.entry_id, null, null, null, null, null, null from saved x
      union all
      select x.at, x.key, x.kind, x.actor, x.entry_id, null, null, null, null, x.asset_id, x.fields from recorded x
      union all
      select x.at, x.key, x.kind, x.actor, x.entry_id, null, null, null, null, null, null from trashed_before x
    ) as u
    order by u.at desc, u.key collate "C" desc
    limit (select n from member)
  )
  select event.at, event.key, event.kind, event.actor, event.entry_id, e.type, coalesce(event.title, d.title), e.slug,
         e.first_published_at, e.archived_at, later.latest, confirmed.at, event.asset_id, f.filename, f.mime, event.fields
  from events event
  left join cms.entries e on e.tenant_id = p_tenant_id and e.id = event.entry_id
  left join cms.drafts d on d.tenant_id = p_tenant_id and d.entry_id = event.entry_id
  left join cms.assets f on f.tenant_id = p_tenant_id and f.id = event.asset_id
  left join lateral (
    select not exists (select 1 from cms.publish_requests n
                       where n.tenant_id = p_tenant_id and n.entry_id = event.entry_id and n.status = 'committed'
                         and n.action in ('publish', 'unpublish') and (n.requested_at, n.id) > (event.requested_at, event.id)) as latest
  ) as later on event.kind = 'published'
  left join lateral (
    -- The publication's own confirmation (rules 1 to 6 above), its own request's or a send again's of the
    -- same revision; null without the evidence.
    select pg_catalog.max(ok.at) as at
    from cms.publish_requests ev
    join cms.releases l on l.tenant_id = ev.tenant_id and l.id = ev.release_id and l.status = 'delivered'
                       and l.delivered_at >= timestamptz '2026-11-14 00:00:00+00'
    cross join lateral (
      select pg_catalog.max(sd.live_confirmed_at) as at
      from cms.site_deliveries sd
      where sd.tenant_id = ev.tenant_id and sd.release_id = l.id
      having pg_catalog.bool_and(sd.live_status = 'ok' and sd.live_confirmed_at is not null)
    ) as ok
    where ev.tenant_id = p_tenant_id and ev.entry_id = event.entry_id and ev.revision_id = event.revision_id
      and ev.status = 'committed' and ev.action in ('publish', 'redeliver')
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
      and not (exists (select 1 from cms.publish_requests w
                       where w.tenant_id = ev.tenant_id and w.release_id = l.id and w.status = 'committed' and w.action = 'unpublish')
               and exists (select 1 from cms.releases later
                           where later.tenant_id = l.tenant_id and later.number > l.number and later.status = 'delivered'
                             and later.delivered_at <= ok.at))
  ) as confirmed on event.kind = 'published'
  order by event.at desc, event.key collate "C" desc;
$$;

revoke all on function api.entry_history(uuid, uuid, timestamptz, uuid, int),
  api.tenant_activity(uuid, text[], timestamptz, text, int) from public, anon, service_role;
grant execute on function api.entry_history(uuid, uuid, timestamptz, uuid, int),
  api.tenant_activity(uuid, text[], timestamptz, text, int) to authenticated;
