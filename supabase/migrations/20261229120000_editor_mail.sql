-- Editor mail: the record of what the CMS mailed an editor, and the two switches it waits for
-- (decision 113, point 3; decision 107, point 10; spec §4.3, §4.5, §4.6, §7.4, §8.3). Generic, every tenant.
--
-- The CMS mails someone only about the outcome of something they started themselves, when they would
-- otherwise miss it. Two such mails are built here: that a publish is still unconfirmed an hour after
-- its commit, and once more when the site confirms it (SV-04); and that a request for help was
-- received, with the request itself, which goes to Litljómi (SV-01). The privileged zone sends them
-- (apps/cms/src/privileged/mail); this is what it asks the database.
--
--   1. Two new switches, `publish_mail` and `help_request`: the check on cms.feature_switches is
--      replaced by one with the same six names and these two. No row is inserted: both are off.
--   2. cms.editor_mails: one row per mail asked for. It holds the tenant, the account, the kind, the id
--      of what the mail is about (a publish request, or a help request's own id), a state, the number
--      of attempts and three times. **No address, no subject line, no body and no text anyone typed.**
--      Unique on (kind, subject_id, user_id): a mail is claimed once. RLS on and no policy, as
--      cms.invitation_sends: only service_role reaches it, through the functions below.
--   3. api.editor_mail_due(p_now, p_limit): what the sweep's mail step has to send now. For each
--      publish it lists, api.publication_status's own columns, by that view's own rules, so that the
--      worker decides what the state means with the editor's own code (editor/publish/status.ts) and
--      mail and page cannot disagree. The view answers only a member (it filters on auth.uid()), so
--      the worker has this read of its own.
--   4. api.editor_mail_claim(p_kind, p_subject_id, p_now): claims one mail whose recipient the data
--      names (a publish request's editor; a help request's sender), before it is sent.
--   5. api.editor_mail_claim_help(p_tenant_id, p_actor): claims a new request for help, for the editor
--      privileged code names, within the limits.
--   6. api.editor_mail_finish(p_id, p_attempt, p_sent, p_now): records how the sending went.
--
-- **Dark.** Every claim is refused (`feature_off`) until its switch has a row for the tenant or for
-- all, and api.editor_mail_due lists nothing, a publish or a receipt, for a tenant without one. A
-- switch is one statement by the database's owner, on Einar's word (docs/operations.md, section 12).
--
-- **The recipient is never the caller's to name.** A publish mail goes to the account that asked for
-- the publish (cms.publish_requests.requested_by), a receipt to the account whose request it answers:
-- both read from the row the subject names, with its tenant. Only a new request for help names an
-- account, the one whose session privileged code has just verified, and the function checks its
-- membership itself. Every claim requires the tenant to be active and the account to be a member of
-- it at that moment. The address is read from Auth by the privileged zone at sending, and is stored
-- nowhere here.
--
-- **Sent once.** A claim inserts the row or, for a mail whose sending definitely failed, takes it for
-- another attempt: at most three in all, the second ten minutes after the first and the third twenty
-- after the second, by the caller's clock. A row left `sending` (the process ended between the claim
-- and its finish) is never claimed again: whether that mail went out is not known, and a second one is
-- the worse error. A request for help is never claimed again: its text is stored nowhere, so nothing
-- could send it.
--
-- **Which publishes.** A committed publish that is the newest request of its entry (decision 108: by
-- requested_at, then id), in an active tenant with the switch on, asked for by an account that is
-- still a member. A send again and a withdrawal have no mail.
--   first mail   its commit is at least 60 minutes and less than 3 hours old at p_now, it has no mail
--                yet, and its state calls for one. The upper bound is what keeps a state that changes later (a site connected
--                the next day, say) from mailing about old publishes; a sweep that was away for more
--                than two hours leaves the publishes of that time without a mail.
--   second mail  its first mail was sent, it has no second yet, and it now reads confirmed.
--   again        either mail failed, has attempts left and is due, and the state still calls for it.
-- Nothing is listed for a publish committed 72 hours before p_now or earlier: by then the system has
-- long stopped trying (§7.4: 24 hours), and the editor's page says what became of it.
-- "Its state calls for one": for the first mail, the tenant has an active site and some active site has
-- not confirmed the publish's own delivery (or the entry was left out of its release), and it is not
-- only waiting for the check of an entry published before the site was connected. For the second,
-- every active site has confirmed it, a page was checked, and no later content waits for its proof.
-- That is what the caller decides from the columns, and it still does, with the page's own code. Here it
-- decides what may take a place in the list: a publish that is confirmed never gets a mail and so never
-- a row, and would otherwise keep its place until its three hours were over.
--
-- **The limit, and fairness between tenants.** p_limit (1 to 50) is applied last, to what is due, over
-- both mails together. Each tenant's publishes are numbered, first mails before second ones and then the
-- oldest commit first; every tenant's first comes before any tenant's second, and so on. So a tenant
-- with a hundred due takes one place in turn with the others', and the caller, which sends a few in one
-- run and in this order, does the same.
--
-- The state is computed for every candidate before the limit. Measured on a local stack on 2026-12-29:
-- about 11 ms for 505 candidates (500 unconfirmed publishes in one tenant and 5 in another, two active
-- sites each), beside 2,000 older releases; the tenant's first deliveries are read once per tenant and
-- the rest by index. The sweep asks once a minute.
--
-- **Which receipts.** Only what api.editor_mail_claim would give out: the request's own mail was sent,
-- the switch is on, the tenant is active, its sender is still a member, and an attempt is left and due.
-- A receipt is tried again for 24 hours after it was first tried; after that it says nothing new.
--
-- **The limits on requests for help:** 5 per account in an hour and 20 per tenant in 24 hours, every
-- claim counted whether or not its mail went out, by created_at, which is the database's own clock and
-- which no role can set. The tenant's row is locked while they are counted, so requests at once in one
-- tenant are counted one after the other and both limits hold there. **Known slack:** one account that
-- asks in several tenants at the same instant is counted in each without seeing the others' uncommitted
-- request, so it can pass its 5 by one for each further tenant it is an editor of. Each tenant's 20 holds.
--
-- Deploy order and compatibility. This migration first, then the code that calls these functions.
-- Deployed code calls none of them and reads no new name; it reads cms.feature_switches by the six
-- names it knows, which stay.
--
-- Additive and forward-only: one table with its indexes and grants, four functions, and one check
-- constraint replaced by a wider one. Nothing is dropped that deployed code uses, and no signature
-- changes. Every function is SECURITY INVOKER with search_path = '' and schema-qualified names; PUBLIC
-- has no EXECUTE through the global default privileges, and anon and authenticated are revoked
-- explicitly.

-- Replacing the check locks cms.feature_switches for a moment against every read. Past 5 s the
-- migration fails, whole, having changed nothing, and is simply run again.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The switches' names (20261220100000_feature_switches.sql: "a new one is added by a migration that
-- replaces the check"). One statement, so the table is never without the check.
alter table cms.feature_switches
  drop constraint feature_switches_feature_known,
  add constraint feature_switches_feature_known check (feature in (
    'status_by_content', 'retention_expiry', 'housekeeping_off', 'shared_releases', 'send_again', 'asset_undo',
    'publish_mail', 'help_request'));

-- ---------------------------------------------------------------------------
-- 2. The record.
create table cms.editor_mails (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references cms.tenants (id),
  -- The account the mail is to; for a request for help, the account it is from. No foreign key: the
  -- record of a mail outlives the account, as the audit log's actor does.
  user_id uuid not null,
  kind text not null
    constraint editor_mails_kind_known check (kind in ('publish_unconfirmed', 'publish_resolved', 'help_request', 'help_receipt')),
  -- What the mail is about: a publish request's id, or a request for help's own id. No foreign key: a
  -- publish request goes with its entry's permanent deletion, and the record of the mail stays.
  subject_id uuid not null,
  state text not null default 'sending'
    constraint editor_mails_state_known check (state in ('sending', 'sent', 'failed')),
  attempts int not null default 1
    constraint editor_mails_attempts_bounded check (attempts between 1 and 3),
  -- The database's own clock, which no role can set: the limits count it.
  created_at timestamptz not null default now(),
  -- The caller's clock (p_now), as the worker's other schedules are kept.
  attempted_at timestamptz not null,
  sent_at timestamptz,
  constraint editor_mails_once unique (kind, subject_id, user_id)
);
-- The limits (an account's hour, a tenant's day), and the mails to try again or to follow up.
create index editor_mails_user_created on cms.editor_mails (user_id, kind, created_at);
create index editor_mails_tenant_created on cms.editor_mails (tenant_id, kind, created_at);
create index editor_mails_state on cms.editor_mails (kind, state, attempted_at);

alter table cms.editor_mails enable row level security;
revoke all on cms.editor_mails from public, anon, authenticated, service_role;
grant select on cms.editor_mails to service_role;
grant insert (tenant_id, user_id, kind, subject_id, attempted_at) on cms.editor_mails to service_role;
grant update (state, attempts, attempted_at, sent_at) on cms.editor_mails to service_role;

-- ---------------------------------------------------------------------------
-- 3. What the sweep's mail step has to send at p_now:
--   { "publishes": [ { "mail": 'publish_unconfirmed' | 'publish_resolved', …api.publication_status's columns } ],
--     "receipts":  [ { "subject_id": … } ] }
-- `publishes` holds the listed publishes ("Which publishes", above) in the order they are to be sent,
-- each with the columns the view has for it (20261227100000_status_by_content_proofs.sql), computed as the view computes them for an
-- entry whose newest request is a committed publish, which is then the request the view shows: so
-- latest_request_id is the request itself, missing_assets is null and content_requested_at is
-- requested_at. The view's clock is this function's p_now. That the two agree is tested
-- (tests/database/142_editor_mail.test.sql). `receipts` holds the receipts of requests for help
-- that are to be tried again ("Which receipts", above).
create function api.editor_mail_due(p_now timestamptz, p_limit int default 20)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with size as (
    select least(greatest(coalesce(p_limit, 20), 1), 50) as n
  ),
  eligible as materialized (
    -- The committed publishes a mail can still be about ("Which publishes", above). A request is decided
    -- within an hour of being asked for (§6.3), so one committed less than 72 hours ago was asked for less
    -- than 73 hours ago: the index on (status, requested_at) bounds the read.
    select r.id, r.requested_by, v.committed_at
    from cms.publish_requests r
    join cms.revisions v on v.tenant_id = r.tenant_id and v.entry_id = r.entry_id and v.id = r.revision_id
    join cms.tenants t on t.id = r.tenant_id
    where r.status = 'committed' and r.action = 'publish'
      and r.requested_at > p_now - interval '73 hours' and v.committed_at > p_now - interval '72 hours'
      and t.status = 'active'
      and exists (select 1 from cms.feature_switches f
                  where f.feature = 'publish_mail' and (f.tenant_id is null or f.tenant_id = r.tenant_id))
      and exists (select 1 from cms.memberships mb where mb.tenant_id = r.tenant_id and mb.user_id = r.requested_by)
      -- The newest request of its entry decides (decision 108).
      and not exists (select 1 from cms.publish_requests x
                      where x.tenant_id = r.tenant_id and x.entry_id = r.entry_id
                        and (x.requested_at, x.id) > (r.requested_at, r.id))
  ),
  -- What each mail's own record and the clock allow, whatever the state says: no limit is applied here.
  first_mail as (
    select e.id as request_id, 'publish_unconfirmed'::text as mail, e.committed_at
    from eligible e
    where e.committed_at <= p_now - interval '60 minutes' and e.committed_at > p_now - interval '3 hours'
      and not exists (select 1 from cms.editor_mails m
                      where m.kind = 'publish_unconfirmed' and m.subject_id = e.id and m.user_id = e.requested_by)
  ),
  second_mail as (
    select e.id as request_id, 'publish_resolved'::text as mail, e.committed_at
    from eligible e
    join cms.editor_mails m on m.kind = 'publish_unconfirmed' and m.subject_id = e.id and m.user_id = e.requested_by
    where m.state = 'sent'
      and not exists (select 1 from cms.editor_mails s
                      where s.kind = 'publish_resolved' and s.subject_id = e.id and s.user_id = e.requested_by)
  ),
  again as (
    select e.id as request_id, m.kind as mail, e.committed_at
    from eligible e
    join cms.editor_mails m on m.kind in ('publish_unconfirmed', 'publish_resolved') and m.subject_id = e.id and m.user_id = e.requested_by
    where m.state = 'failed' and m.attempts < 3
      and m.attempted_at <= p_now - m.attempts * interval '10 minutes'
  ),
  candidates as (
    select * from first_mail union all select * from second_mail union all select * from again
  ),
  publishes as (
    select l.mail, l.committed_at,
           r.id as request_id, r.tenant_id, r.entry_id, r.action, r.status, r.error, r.requested_at,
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
                            from (select l2.status, l2.created_at, l2.next_attempt_at from cms.releases l2
                                  where l2.tenant_id = r.tenant_id order by l2.number desc limit 1) as latest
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
           r.requested_at as content_requested_at,
           -- Stage 2b: whether the content a later release gave the entry is proven on its sites.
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
    from candidates l
    join cms.publish_requests r on r.id = l.request_id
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
      -- Whether a release's error records the entry under `omitted` or `fallback`.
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
      -- Whether a newer delivered release superseded the request's delivered release, and whether the
      -- request's release is still within its worker's run (420 s since its delivery). The view's now()
      -- is p_now here.
      select coalesce(rel.status = 'delivered' and latest_delivered.number > rel.number, false) as superseded,
             coalesce(rel.delivered_at > p_now - interval '420 seconds', false) as in_run
    ) as sup
    left join lateral (
      -- Each site's first delivered-to release number: `before_site` below compares the request's
      -- release with it.
      select pg_catalog.jsonb_object_agg(per_site.site_id::text, per_site.first_number) as by_site
      from (select fd.site_id, pg_catalog.min(fr.number) as first_number
            from cms.site_deliveries fd
            join cms.releases fr on fr.tenant_id = fd.tenant_id and fr.id = fd.release_id
            where fd.tenant_id = r.tenant_id
            group by fd.site_id) as per_site
    ) as first_delivery on true
    cross join lateral (
      -- Every active site of the tenant, with the request's own release's delivery for it, as the view
      -- reads it for a publish: never the newer release's, which did not check this entry.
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
        -- Published before the site was connected: the delivered release of this request, the entry's
        -- newest, never reached the site, is past its worker's run, and came before the site's first delivery.
        select coalesce(own.release_id is null and rel.status = 'delivered' and not sup.in_run
                        and rel.number < (first_delivery.by_site ->> s.id::text)::bigint,
                        false) as before_site
      ) as bs
      left join cms.site_entry_checks ec
        on bs.before_site and ec.tenant_id = s.tenant_id and ec.site_id = s.id and ec.entry_id = r.entry_id
           and ec.request_id = r.id
      cross join lateral (
        select (not sup.superseded
                or own.live_status is not distinct from 'ok'
                or (sup.in_run and coalesce(own.live_status, 'pending') = 'pending'
                    and own.notify_status is distinct from 'failed')) as keep_own
      ) as pick
      cross join lateral (
        -- Before the site: the entry's check, never scheduled or exhausted as a delivery is. (The view's
        -- branches for a withdrawal never apply to a publish.)
        select (not bs.before_site and pick.keep_own) as kept,
               case
                 when bs.before_site then case when ec.status in ('confirmed', 'nothing_checked') then 'ok' end
                 else own.notify_status
               end as notify_status,
               case
                 when bs.before_site then case when ec.status in ('confirmed', 'nothing_checked') then 'ok' else 'not_confirmed' end
                 when pick.keep_own then own.live_status
                 else 'not_confirmed'
               end as live_status,
               case
                 when bs.before_site then null
                 when pick.keep_own then own.first_failed_at
               end as first_failed_at,
               case
                 when bs.before_site then null
                 when pick.keep_own then own.next_attempt_at
               end as next_attempt_at
      ) as sd
      where s.tenant_id = r.tenant_id and s.active
    ) as d
  ),
  due as (
    -- Those whose state calls for the mail ("Its state calls for one", above), as displayState
    -- (editor/publish/status.ts) and publishMailState (privileged/mail/publish-mail.ts) read the same
    -- columns; and each tenant's own order, which the limit and the caller take in turn.
    -- due-filter.integration.test.ts (privileged/mail/__tests__) reads this condition from the function and
    -- holds it to theirs in every combination of the columns.
    select p.*, pg_catalog.row_number() over (partition by p.tenant_id
                                              order by p.mail = 'publish_resolved', p.committed_at, p.request_id) as turn
    from publishes p
    cross join lateral (
      select p.release_status is not distinct from 'delivered' and not p.omitted as delivered,
             p.sites_live_ok = p.site_count as all_live
    ) as s
    where p.site_count > 0
      and case p.mail
            when 'publish_resolved' then s.delivered and s.all_live and not p.nothing_checked and p.content_proof is null
            else not (s.delivered
                      and (s.all_live
                           -- Every site is settled, and those that have not confirmed it are all sites the
                           -- entry was published before: the sweep's own check there, and no failed delivery.
                           or (not p.retries_exhausted
                               and p.sites_live_ok + p.sites_not_confirmed = p.site_count
                               and p.sites_check_pending + p.sites_check_unconfirmed = p.sites_not_confirmed)))
          end
    order by turn, p.committed_at, p.request_id
    limit (select n from size)
  )
  select pg_catalog.jsonb_build_object(
    'publishes', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(p) - 'committed_at' - 'turn' order by p.turn, p.committed_at, p.request_id) from due p), '[]'::jsonb),
    'receipts', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('subject_id', q.subject_id) order by q.attempted_at, q.subject_id)
      from (select m.subject_id, m.attempted_at
            from cms.editor_mails m
            join cms.tenants t on t.id = m.tenant_id
            where m.kind = 'help_receipt' and m.state = 'failed' and m.attempts < 3
              and m.attempted_at <= p_now - m.attempts * interval '10 minutes'
              and m.created_at > p_now - interval '24 hours'
              -- What the claim checks.
              and t.status = 'active'
              and exists (select 1 from cms.feature_switches f
                          where f.feature = 'help_request' and (f.tenant_id is null or f.tenant_id = m.tenant_id))
              and exists (select 1 from cms.memberships mb where mb.tenant_id = m.tenant_id and mb.user_id = m.user_id)
              and exists (select 1 from cms.editor_mails q
                          where q.kind = 'help_request' and q.subject_id = m.subject_id and q.state = 'sent')
            order by m.attempted_at
            limit (select n from size)) as q), '[]'::jsonb))
$$;

-- ---------------------------------------------------------------------------
-- 4. Claims one mail before it is sent. p_kind is 'publish_unconfirmed' or 'publish_resolved', with a
-- publish request's id, or 'help_receipt', with a request for help's id. The tenant and the account
-- are the subject's own; the caller names neither. { result } is:
--   claimed          with id and attempt, the tenant (tenant_id, tenant_slug, tenant_name), the
--                    account (user_id) and, for a publish, entry_id, entry_type and entry_title (the
--                    published revision's): the caller now sends the mail and reports it
--   duplicate        the mail was claimed before, and is not due for another attempt
--   feature_off      the kind's switch is off for the tenant
--   tenant_inactive, not_member (the account no longer edits the tenant)
--   superseded       a newer request of the entry exists: the publish no longer decides
--   no_first_mail    'publish_resolved' only: the first mail was not sent
--   not_found        no such committed publish, or no request for help whose mail was sent
create function api.editor_mail_claim(p_kind text, p_subject_id uuid, p_now timestamptz)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_request cms.publish_requests;
  v_tenant cms.tenants;
  v_tenant_id uuid;
  v_user_id uuid;
  v_feature text;
  v_entry_type text;
  v_entry_title text;
  v_id uuid;
  v_attempt int;
begin
  if p_kind is null or p_subject_id is null or p_now is null then
    raise exception 'p_kind, p_subject_id and p_now are required' using errcode = '22023';
  end if;
  if p_kind in ('publish_unconfirmed', 'publish_resolved') then
    select * into v_request from cms.publish_requests r
    where r.id = p_subject_id and r.action = 'publish' and r.status = 'committed';
    if not found then
      return pg_catalog.jsonb_build_object('result', 'not_found');
    end if;
    v_tenant_id := v_request.tenant_id;
    v_user_id := v_request.requested_by;
    v_feature := 'publish_mail';
  elsif p_kind = 'help_receipt' then
    select m.tenant_id, m.user_id into v_tenant_id, v_user_id from cms.editor_mails m
    where m.kind = 'help_request' and m.subject_id = p_subject_id and m.state = 'sent';
    if not found then
      return pg_catalog.jsonb_build_object('result', 'not_found');
    end if;
    v_feature := 'help_request';
  else
    raise exception 'p_kind must be publish_unconfirmed, publish_resolved or help_receipt' using errcode = '22023';
  end if;

  if not exists (select 1 from cms.feature_switches f
                 where f.feature = v_feature and (f.tenant_id is null or f.tenant_id = v_tenant_id)) then
    return pg_catalog.jsonb_build_object('result', 'feature_off');
  end if;
  select * into v_tenant from cms.tenants t where t.id = v_tenant_id;
  if v_tenant.status is distinct from 'active' then
    return pg_catalog.jsonb_build_object('result', 'tenant_inactive');
  end if;
  if not exists (select 1 from cms.memberships mb where mb.tenant_id = v_tenant_id and mb.user_id = v_user_id) then
    return pg_catalog.jsonb_build_object('result', 'not_member');
  end if;

  if v_feature = 'publish_mail' then
    if exists (select 1 from cms.publish_requests x
               where x.tenant_id = v_request.tenant_id and x.entry_id = v_request.entry_id
                 and (x.requested_at, x.id) > (v_request.requested_at, v_request.id)) then
      return pg_catalog.jsonb_build_object('result', 'superseded');
    end if;
    if p_kind = 'publish_resolved' and not exists (
         select 1 from cms.editor_mails m
         where m.kind = 'publish_unconfirmed' and m.subject_id = p_subject_id and m.user_id = v_user_id and m.state = 'sent') then
      return pg_catalog.jsonb_build_object('result', 'no_first_mail');
    end if;
    select e.type into v_entry_type from cms.entries e
    where e.tenant_id = v_request.tenant_id and e.id = v_request.entry_id;
    select v.title into v_entry_title from cms.revisions v
    where v.tenant_id = v_request.tenant_id and v.entry_id = v_request.entry_id and v.id = v_request.revision_id;
  end if;

  -- The first claim inserts. Of two at once, one inserts; the other waits for it and inserts nothing.
  insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, attempted_at)
  values (v_tenant_id, v_user_id, p_kind, p_subject_id, p_now)
  on conflict (kind, subject_id, user_id) do nothing
  returning id, attempts into v_id, v_attempt;
  if v_id is null then
    -- Claimed before: only a definite failure with attempts left, and due, is taken again. Two at once:
    -- the second finds the row `sending`.
    update cms.editor_mails m
    set state = 'sending', attempts = m.attempts + 1, attempted_at = p_now
    where m.kind = p_kind and m.subject_id = p_subject_id and m.user_id = v_user_id
      and m.state = 'failed' and m.attempts < 3
      and m.attempted_at <= p_now - m.attempts * interval '10 minutes'
    returning m.id, m.attempts into v_id, v_attempt;
    if v_id is null then
      return pg_catalog.jsonb_build_object('result', 'duplicate');
    end if;
  end if;
  return pg_catalog.jsonb_build_object(
    'result', 'claimed', 'id', v_id, 'attempt', v_attempt,
    'tenant_id', v_tenant_id, 'tenant_slug', v_tenant.slug, 'tenant_name', v_tenant.name, 'user_id', v_user_id)
    || case when v_feature = 'publish_mail' then pg_catalog.jsonb_build_object(
         'entry_id', v_request.entry_id, 'entry_type', v_entry_type, 'entry_title', v_entry_title)
       else '{}'::jsonb end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Claims a new request for help, before its mail is sent: for p_actor, whose session privileged
-- code has verified, in p_tenant_id. The tenant's row is locked first, as api.invitation_create locks
-- it, so that two requests at once are counted one after the other. { result } is:
--   claimed          with id, subject_id (the request's own id, made here) and attempt
--   rate_limited     5 were asked for by the account in the last hour, or 20 in the tenant in the last
--                    24 hours, whether or not their mails went out
--   feature_off      the switch `help_request` is off for the tenant
--   tenant_inactive, not_found (no such tenant, or p_actor is no member of it)
create function api.editor_mail_claim_help(p_tenant_id uuid, p_actor uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_id uuid;
  v_subject uuid;
begin
  if p_tenant_id is null or p_actor is null then
    raise exception 'p_tenant_id and p_actor are required' using errcode = '22023';
  end if;
  select t.status into v_status from cms.tenants t where t.id = p_tenant_id for no key update;
  if not found or not exists (select 1 from cms.memberships m where m.tenant_id = p_tenant_id and m.user_id = p_actor) then
    return pg_catalog.jsonb_build_object('result', 'not_found');
  end if;
  if v_status <> 'active' then
    return pg_catalog.jsonb_build_object('result', 'tenant_inactive');
  end if;
  if not exists (select 1 from cms.feature_switches f
                 where f.feature = 'help_request' and (f.tenant_id is null or f.tenant_id = p_tenant_id)) then
    return pg_catalog.jsonb_build_object('result', 'feature_off');
  end if;
  if (select pg_catalog.count(*) from cms.editor_mails m
      where m.user_id = p_actor and m.kind = 'help_request' and m.created_at > pg_catalog.now() - interval '1 hour') >= 5
     or (select pg_catalog.count(*) from cms.editor_mails m
         where m.tenant_id = p_tenant_id and m.kind = 'help_request' and m.created_at > pg_catalog.now() - interval '24 hours') >= 20 then
    return pg_catalog.jsonb_build_object('result', 'rate_limited');
  end if;
  insert into cms.editor_mails (tenant_id, user_id, kind, subject_id, attempted_at)
  values (p_tenant_id, p_actor, 'help_request', pg_catalog.gen_random_uuid(), pg_catalog.now())
  returning id, subject_id into v_id, v_subject;
  return pg_catalog.jsonb_build_object('result', 'claimed', 'id', v_id, 'subject_id', v_subject, 'attempt', 1);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Records how the sending of a claimed mail went, for the attempt the caller has just made: only
-- while the row is still `sending` at that attempt. It answers:
--   sent     recorded as sent, at p_now
--   retry    recorded as failed; the mail has attempts left and is listed again when due
--   failed   recorded as failed, for good: a request for help (never sent again), or the third attempt
--   stale    nothing recorded: no such row, or it is not `sending` at that attempt
create function api.editor_mail_finish(p_id uuid, p_attempt int, p_sent boolean, p_now timestamptz)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_kind text;
  v_attempts int;
begin
  if p_id is null or p_attempt is null or p_sent is null or p_now is null then
    raise exception 'p_id, p_attempt, p_sent and p_now are required' using errcode = '22023';
  end if;
  update cms.editor_mails m
  set state = case when p_sent then 'sent' else 'failed' end,
      sent_at = case when p_sent then p_now end
  where m.id = p_id and m.state = 'sending' and m.attempts = p_attempt
  returning m.kind, m.attempts into v_kind, v_attempts;
  if not found then
    return 'stale';
  end if;
  if p_sent then
    return 'sent';
  end if;
  return case when v_kind = 'help_request' or v_attempts >= 3 then 'failed' else 'retry' end;
end;
$$;

revoke all on function api.editor_mail_due(timestamptz, int) from public, anon, authenticated;
revoke all on function api.editor_mail_claim(text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function api.editor_mail_claim_help(uuid, uuid) from public, anon, authenticated;
revoke all on function api.editor_mail_finish(uuid, int, boolean, timestamptz) from public, anon, authenticated;
grant execute on function api.editor_mail_due(timestamptz, int) to service_role;
grant execute on function api.editor_mail_claim(text, uuid, timestamptz) to service_role;
grant execute on function api.editor_mail_claim_help(uuid, uuid) to service_role;
grant execute on function api.editor_mail_finish(uuid, int, boolean, timestamptz) to service_role;
