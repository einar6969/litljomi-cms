-- An entry made together with what was written in it, and what a copied entry still has to have looked over
-- (programme increment 6: WR-12, WR-10; spec §4.3, §4.5, §4.6, §5.5, §6.1). Generic, every tenant.
--
-- Today „Ný færsla“ makes an empty entry at once, and one that nobody writes in stays in the list. From
-- here the first save makes the entry and its draft in one call. „Afrita færslu“ makes the copy by the same
-- function: a new entry of its own with the text, and nothing else, of another.
--
--   1. cms.entries.creation_key: the form's own random key, so that creation happens once. A create whose
--      answer was lost, or one still on its way when the closing tab's save goes, must not make two entries.
--      Unique for each maker in each tenant: a key says nothing of, and collides with nothing in, another
--      tenant or another editor's work. Set on insert only, never read by a view.
--   2. api.create_entry_with_draft: the entry, its draft and the checks of a copy, all or nothing.
--   3. cms.copy_checks: for a copied entry, the places whose values came from the source and must be looked
--      over (dates, numbers, texts, the title), each with a hash of the value that was copied. A check is
--      open while its row is there **and** the value at the place still has that hash: changing the value
--      settles it with nothing written, and „Á enn við“ deletes the row. It informs the editor and refuses
--      nothing. No row says whose entry was copied: the copy keeps no link to its source.
--   4. api.confirm_copied and the view api.copy_check_list.
--
-- **A new entry is always an unpublished draft.** The function names every column it sets: the entry's tenant,
-- type and key, the draft's document and its list columns. The entry's id, slug, publication pointer and dates,
-- manual position (order_key) and archived_at are not parameters and stay at their defaults, the draft's
-- version is 1, and no revision, request, activity of the source or replaced draft is made. An editor holds no
-- INSERT on any column of publication (§4.5), so the function could not set one if it tried.
--
-- **No caller chooses entries.id** (20261102000800_api_editor.sql), still: the key is a column beside it, and
-- the function answers with the id the database made.
--
-- **Parity with api.create_entry,** which stays, unchanged, for the code deployed now: the same membership
-- check and `not_found`, the same insert as the editor under RLS and the column grants, the same triggers
-- (`singleton_exists`, the actor, the audit, the activity, the references, the search's text). That the type
-- is one of the tenant's module and the tenant active is the application's check in both.
--
-- Deploy order and compatibility. This migration first, then the code. Code deployed before it neither sends
-- a key nor reads a check, and its entries have a null key.
--
-- Additive and forward-only: one nullable column with its index, two column grants, one table with its
-- policies and grants, two functions and one view. Every function is SECURITY INVOKER with search_path = ''
-- and schema-qualified names; PUBLIC has no EXECUTE through the global default privileges, and anon and
-- service_role are revoked explicitly.

-- The column and the index lock cms.entries for a moment. Past 5 s the migration fails, whole, having changed
-- nothing, and is simply run again.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The key.
alter table cms.entries add column creation_key uuid;
create unique index entries_tenant_maker_creation_key on cms.entries (tenant_id, created_by, creation_key)
  where creation_key is not null;

-- INSERT only: nobody changes a key. The draft's list column is saved with the first document (it was UPDATE only).
grant insert (creation_key) on cms.entries to authenticated;
grant insert (preview_detail) on cms.drafts to authenticated;

-- ---------------------------------------------------------------------------
-- 2. What a copy still has to have looked over.
create table cms.copy_checks (
  tenant_id uuid not null,
  entry_id uuid not null,
  -- The way to the value in the document: field names and list items' own keys, as the form addresses them.
  place text not null constraint copy_checks_place_length check (char_length(place) between 1 and 1000),
  -- SHA-256 of the value that was copied: the value itself is not kept here.
  value_hash text not null constraint copy_checks_value_hash_shape check (value_hash ~ '^[0-9a-f]{64}$'),
  primary key (tenant_id, entry_id, place),
  foreign key (tenant_id, entry_id) references cms.entries (tenant_id, id) on delete cascade
);

-- RLS (§4.5): the membership policy of the other tenant tables, verbatim. Keep the predicate identical to
-- theirs. No console policy: a platform admin has no implicit access to content.
alter table cms.copy_checks enable row level security;

create policy copy_checks_select_member on cms.copy_checks
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = copy_checks.tenant_id and m.user_id = (select auth.uid())
  ));

create policy copy_checks_insert_member on cms.copy_checks
  for insert to authenticated
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = copy_checks.tenant_id and m.user_id = (select auth.uid())
  ));

create policy copy_checks_delete_member on cms.copy_checks
  for delete to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = copy_checks.tenant_id and m.user_id = (select auth.uid())
  ));

-- No UPDATE: a check is made with the copy and settled by deleting it. Nothing for service_role: publishing
-- never asks here, and an entry's permanent deletion takes its checks by the foreign key.
revoke all on cms.copy_checks from public, anon, authenticated, service_role;
grant select, insert, delete on cms.copy_checks to authenticated;

-- ---------------------------------------------------------------------------
-- 3. An entry and its first draft, once for each key. Answers {entry_id, version, created}. With a key the
-- caller has used in this tenant it writes nothing and answers the entry made then (`created` false), at
-- version 1 all the same: the caller then saves at 1, so anything saved since is an ordinary conflict and
-- never overwritten. The same key for another type is not_found: a key belongs to one form.
-- p_checks: [{"place", "value_hash"}], at most 200.
create function api.create_entry_with_draft(p_tenant_id uuid, p_type text, p_creation_key uuid, p_data jsonb,
                                            p_schema_version int, p_title text, p_sort_at timestamptz,
                                            p_preview_detail text, p_checks jsonb default '[]')
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_type text;
  v_constraint text;
begin
  if not exists (
    select 1 from cms.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_creation_key is null then
    raise exception 'p_creation_key is required' using errcode = '22023';
  end if;
  if p_checks is null or pg_catalog.jsonb_typeof(p_checks) <> 'array' or pg_catalog.jsonb_array_length(p_checks) > 200 then
    raise exception 'p_checks is an array of at most 200' using errcode = '22023';
  end if;

  select e.id, e.type into v_id, v_type from cms.entries e
  where e.tenant_id = p_tenant_id and e.created_by = (select auth.uid()) and e.creation_key = p_creation_key;
  if not found then
    begin
      insert into cms.entries (tenant_id, type, creation_key)
      values (p_tenant_id, p_type, p_creation_key)
      returning id into v_id;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint <> 'entries_tenant_maker_creation_key' then
        raise;
      end if;
      -- The same form's other request committed while this insert waited on the index; this statement's
      -- fresh snapshot sees it.
      select e.id, e.type into v_id, v_type from cms.entries e
      where e.tenant_id = p_tenant_id and e.created_by = (select auth.uid()) and e.creation_key = p_creation_key;
      if not found then
        raise;
      end if;
    end;
  end if;
  -- v_type is set only where the entry was there already.
  if v_type is not null then
    if v_type <> p_type then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
    return pg_catalog.jsonb_build_object('entry_id', v_id, 'version', 1, 'created', false);
  end if;

  insert into cms.drafts (entry_id, tenant_id, schema_version, data, title, sort_at, preview_detail)
  values (v_id, p_tenant_id, p_schema_version, p_data, p_title, p_sort_at, p_preview_detail);
  insert into cms.copy_checks (tenant_id, entry_id, place, value_hash)
  select p_tenant_id, v_id, c.value ->> 'place', c.value ->> 'value_hash'
  from pg_catalog.jsonb_array_elements(p_checks) c;
  return pg_catalog.jsonb_build_object('entry_id', v_id, 'version', 1, 'created', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. „Á enn við“: the named checks of an entry, or all of them, are settled. Answers how many were open. An
-- entry the caller cannot see has none (RLS). The document is not touched and no version moves.
create function api.confirm_copied(p_entry_id uuid, p_places text[] default null)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count int;
begin
  delete from cms.copy_checks c
  using cms.entries e
  where e.id = p_entry_id and c.tenant_id = e.tenant_id and c.entry_id = e.id
    and (p_places is null or c.place = any (p_places));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create view api.copy_check_list with (security_invoker = true) as
select c.tenant_id, c.entry_id, c.place, c.value_hash
from cms.copy_checks c;

revoke all on api.copy_check_list from public, anon, authenticated, service_role;
grant select on api.copy_check_list to authenticated;

revoke all on function
  api.create_entry_with_draft(uuid, text, uuid, jsonb, int, text, timestamptz, text, jsonb),
  api.confirm_copied(uuid, text[])
  from public, anon, service_role;
grant execute on function
  api.create_entry_with_draft(uuid, text, uuid, jsonb, int, text, timestamptz, text, jsonb),
  api.confirm_copied(uuid, text[])
  to authenticated;
