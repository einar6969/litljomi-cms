-- An entry's status says "changed" only when its draft's content differs from the published
-- revision's, not whenever the draft's version has moved past the published one (Einar's report,
-- 2026-12-03: an alt text typed and deleted again left a published singleton at „Óbirtar
-- breytingar", though its content was what the site has).
--
-- Every save adds 1 to the draft's version (drafts_bump_version), so an edit that is undone leaves
-- a newer version with the published content. The status of api.entry_detail and api.entry_list
-- compared versions alone. Now each save records whether the draft's content is the published
-- revision's, and the views read that record when the versions differ:
--
--   1. private.content_normal(jsonb): the content with every object key whose value is null, "",
--      [] or {} (after normalising that value) left out, at every depth. Array elements keep their
--      places (a list's order is content); only an object's empty keys go. An optional field
--      cleared back to empty, or written as "" or null by an import where the form leaves the key
--      out, is then the same as a field that was never set. false, 0 and " " are values.
--   2. private.same_content(int, jsonb, int, jsonb): true when the two schema versions are equal
--      and the two contents are equal as jsonb (key order never matters in jsonb) or once
--      normalised. Null on either side is false. Content too deep to normalise (the recursion
--      meets max_stack_depth at a few hundred levels; class 54) is false, not an error, so such a
--      save still goes through and reads "changed". Real content is a few levels deep.
--   3. cms.drafts.same_as_published (boolean, not null, default false): whether the draft's
--      content, as of its last write, is the content of the revision the entry published then.
--      Added with a constant default, so no row is rewritten: existing drafts read false, which
--      gives the status they have today, until their next save. No API role may write it (no
--      INSERT or UPDATE grant on the column); the trigger below sets it on every insert and update,
--      whatever the writer sent.
--   4. private.drafts_same_as_published(), a BEFORE INSERT OR UPDATE trigger on cms.drafts, run as
--      the writer (editors through save_draft and restore, service_role through the outdated-draft
--      update): reads the entry's publish pointer and that revision under the writer's RLS, and
--      sets same_as_published with same_content. Its name sorts after the other BEFORE triggers
--      (drafts_bump_version, drafts_force_actor), so it sees the row as written; neither of those
--      changes data or schema_version.
--   5. api.entry_detail and api.entry_list: when the draft's version is past the published one,
--      the status is 'published' if same_as_published, else 'changed'. Every column keeps its name,
--      type and position, so CREATE OR REPLACE keeps the grants (SELECT for authenticated only);
--      security_invoker is repeated, as a replace without it would clear it. Neither view reads
--      drafts.data or revisions.data (decision 65; 116_editor_limits): the comparison is made once
--      per save, on one row, never across rows by a read. api.entry_detail_by_id reads
--      api.entry_detail and so follows.
--
-- Why the record stays true: a revision is only ever made from the draft's current version (the
-- worker commits a publish under a lock on the draft row and supersedes a request for an older
-- version, §6.2), so the published revision cannot change while the draft's version is past it
-- without the versions becoming equal; an unpublish clears the pointer, and the status is then
-- 'draft' whatever the record says. A save that waits on the worker's lock fires its triggers on
-- the row as committed, and each statement in the trigger reads with a new snapshot, so it compares
-- against the pointer the publish just set.
--
-- The revision's title and sort_at are computed from its data when it is published, and the slug
-- is the entry's own, so data and schema version are the whole comparison. Nothing else is
-- written: published_draft_version keeps meaning the draft version a revision was made from (the
-- worker's and the preview's checks rely on it).
--
-- Grants: the trigger runs as the writer, so authenticated and service_role get execute on the two
-- comparison functions, as they have on extract_refs (decision 26); trigger functions need no
-- EXECUTE grant. Both roles already have usage on private and SELECT on cms.entries and
-- cms.revisions. anon gets nothing.

-- 1.
create function private.content_normal(p_value jsonb)
returns jsonb
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  v_result jsonb;
  v_key text;
  v_value jsonb;
begin
  -- Loops, not one query: the planner may evaluate a function in a subquery's target list once for
  -- its WHERE and again for its output, and a recursive call evaluated twice per level is
  -- exponential in the depth. Here each value is normalised exactly once.
  case pg_catalog.jsonb_typeof(p_value)
    when 'object' then
      v_result := '{}'::jsonb;
      for v_key, v_value in select o.key, o.value from pg_catalog.jsonb_each(p_value) as o loop
        v_value := private.content_normal(v_value);
        if v_value not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb) then
          v_result := v_result || pg_catalog.jsonb_build_object(v_key, v_value);
        end if;
      end loop;
      return v_result;
    when 'array' then
      v_result := '[]'::jsonb;
      for v_value in select a.value from pg_catalog.jsonb_array_elements(p_value) with ordinality as a (value, n) order by a.n loop
        v_result := v_result || pg_catalog.jsonb_build_array(private.content_normal(v_value));
      end loop;
      return v_result;
    else
      return p_value;
  end case;
end;
$$;

-- 2.
create function private.same_content(p_schema_a int, p_data_a jsonb, p_schema_b int, p_data_b jsonb)
returns boolean
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
begin
  if p_schema_a is null or p_schema_b is null or p_data_a is null or p_data_b is null
     or p_schema_a <> p_schema_b then
    return false;
  end if;
  if p_data_a = p_data_b then
    return true;
  end if;
  -- Only the normalisation is in a block with a handler (a subtransaction), not the checks above.
  begin
    return private.content_normal(p_data_a) = private.content_normal(p_data_b);
  exception
    when program_limit_exceeded then
      return false;
  end;
end;
$$;

revoke all on function private.content_normal(jsonb) from public, anon;
revoke all on function private.same_content(int, jsonb, int, jsonb) from public, anon;
grant execute on function private.content_normal(jsonb) to authenticated, service_role;
grant execute on function private.same_content(int, jsonb, int, jsonb) to authenticated, service_role;

-- 3.
alter table cms.drafts add column same_as_published boolean not null default false;

-- 4.
create function private.drafts_same_as_published()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_revision uuid;
begin
  select e.published_rev_id into v_revision
  from cms.entries e
  where e.tenant_id = new.tenant_id and e.id = new.entry_id;
  new.same_as_published := coalesce(
    (select private.same_content(new.schema_version, new.data, r.schema_version, r.data)
     from cms.revisions r
     where r.tenant_id = new.tenant_id and r.id = v_revision),
    false);
  return new;
end;
$$;

create trigger drafts_same_as_published
  before insert or update on cms.drafts
  for each row
  execute function private.drafts_same_as_published();

-- 5a. api.entry_detail, as in 20261105140100_view_data_removal.sql, with the status by content.
create or replace view api.entry_detail with (security_invoker = true) as
select e.id, e.tenant_id, e.type, e.slug, d.schema_version, d.version as draft_version,
       e.published_draft_version, e.first_published_at,
       case
         when e.archived_at is not null then 'archived'
         when e.published_rev_id is null then 'draft'
         when d.version = e.published_draft_version then 'published'
         when d.version > e.published_draft_version then
           case when d.same_as_published then 'published' else 'changed' end
       end as status
from cms.entries e
join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id;

-- 5b. api.entry_list, as in 20261112230000_manual_order.sql, with the status by content.
create or replace view api.entry_list with (security_invoker = true) as
select e.id, e.tenant_id, e.type, e.slug, d.title, d.sort_at, d.version as draft_version,
       e.published_draft_version,
       case
         when e.archived_at is not null then 'archived'
         when e.published_rev_id is null then 'draft'
         when d.version = e.published_draft_version then 'published'
         when d.version > e.published_draft_version then
           case when d.same_as_published then 'published' else 'changed' end
       end as status,
       e.archived_at, d.updated_at, e.first_published_at,
       coalesce(e.order_key, - extract(epoch from e.created_at)
                             + ('x' || pg_catalog.right(e.id::text, 12))::bit(48)::bigint * 1e-22) as order_position
from cms.entries e
join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id;
