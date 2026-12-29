-- The friction record: how often editors are refused, by reason and day (SV-10; decision 113; spec
-- §4.3, §4.5, §4.6, §8.3). Generic, and of no tenant.
--
-- It gives the studio numbers to rank work by. **Einar's ruling (2026-12-29): it is strictly anonymous
-- and holds no editorial content and no identifying information.** So a row is a day (UTC), a kind, a
-- reason and a count, and nothing else. It names no user, no tenant (a tenant with one editor would
-- name that person), nothing of any entry, file, path, address, search, message or text, and no time
-- finer than the day.
--
--   1. cms.friction_counts: one row per day, kind and reason. A check lists every pair allowed, so
--      nothing free-form can be stored, whoever writes. No tenant_id: it is not a tenant table (§4.3).
--   2. api.record_friction(p_kind, p_reason): adds one. For `authenticated` only.
--   3. api.admin_friction(p_since): reads the counts from a day on. For `service_role` only, as the
--      other admin_* functions; the operator's command is `friction` (tools/cli).
--
-- **What is not a reason of its own.** A reason that only some clients can produce, or that tells a
-- tenant's or a membership's state, would point at them. So a locked PDF is
-- `type` (few modules take documents), and a suspended tenant, a membership ended before the commit, a
-- file used as the wrong kind and a draft of another schema version are `other`.
--
-- `type_heic` is one named format, a photo in HEIC or HEIF, which anyone's phone can make. The browser
-- decides it and sends that word alone, never the file's type or name. Every other wrong type is `type`.
--
-- **Who may write.** A signed-in user with a membership, whichever it is: the policies ask that one
-- exists, and nothing of it is stored. An account that edits nothing is nobody the record is about,
-- and is refused (42501). anon has nothing.
--
-- **Accepted:** an editor can call the function in a loop and raise a count. The numbers rank work and
-- nothing depends on them. The rows are bounded whatever anyone does: the pairs below, times the days.
--
-- Read by no view in `api`, and `cms` is not exposed by the Data API, so an editor's SELECT (which ON
-- CONFLICT DO UPDATE needs) is reached by no request: the function returns nothing.
--
-- Deploy order: this migration first, then the code that calls it. Deployed code calls none of it.
-- Additive and forward-only: one table, two functions. Both are SECURITY INVOKER with search_path = ''
-- and schema-qualified names.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The record. apps/cms/src/editor/friction.ts has the same pairs, and a test holds the two equal.
create table cms.friction_counts (
  day date not null,
  kind text not null,
  reason text not null,
  count int not null constraint friction_counts_count_positive check (count > 0),
  primary key (day, kind, reason),
  constraint friction_counts_pair_known check (
    (kind = 'publish_refused' and reason in (
      'version_conflict', 'superseded', 'trashed', 'missing_value', 'too_long', 'invalid_value', 'invalid_reference',
      'slug_required', 'asset_missing', 'asset_mismatch', 'projection_failed', 'other'))
    or (kind = 'upload_rejected' and reason in ('type', 'type_heic', 'size', 'other'))
    or (kind = 'search_empty' and reason in ('none', 'other'))
    or (kind = 'page_error' and reason in ('page', 'other')))
);

alter table cms.friction_counts enable row level security;
revoke all on cms.friction_counts from public, anon, authenticated, service_role;
grant select on cms.friction_counts to authenticated, service_role;
grant insert (day, kind, reason, count) on cms.friction_counts to authenticated;
grant update (count) on cms.friction_counts to authenticated;

-- No tenant to ask about: any membership of the caller's will do. What ON CONFLICT DO UPDATE needs.
create policy friction_counts_select_editor on cms.friction_counts for select to authenticated
  using (exists (select 1 from cms.memberships m where m.user_id = (select auth.uid())));
create policy friction_counts_insert_editor on cms.friction_counts for insert to authenticated
  with check (exists (select 1 from cms.memberships m where m.user_id = (select auth.uid())));
create policy friction_counts_update_editor on cms.friction_counts for update to authenticated
  using (exists (select 1 from cms.memberships m where m.user_id = (select auth.uid())))
  with check (exists (select 1 from cms.memberships m where m.user_id = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- 2. The one writer. An unknown pair fails the check (23514), and the caller ignores it.
create function api.record_friction(p_kind text, p_reason text)
returns void
language sql
volatile
security invoker
set search_path = ''
as $$
  insert into cms.friction_counts (day, kind, reason, count)
  values ((pg_catalog.now() at time zone 'UTC')::date, p_kind, p_reason, 1)
  on conflict (day, kind, reason) do update set count = cms.friction_counts.count + 1
$$;

revoke all on function api.record_friction(text, text) from public, anon, authenticated, service_role;
grant execute on function api.record_friction(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The one reader, for the operator.
create function api.admin_friction(p_since date)
returns table (day date, kind text, reason text, count int)
language sql
stable
security invoker
set search_path = ''
as $$
  select f.day, f.kind, f.reason, f.count
  from cms.friction_counts f
  where f.day >= p_since
  order by f.day, f.kind, f.reason
$$;

revoke all on function api.admin_friction(date) from public, anon, authenticated, service_role;
grant execute on function api.admin_friction(date) to service_role;
