-- An entry's status says "changed" only when its draft's content differs from the published
-- revision's, not whenever the draft's version has moved past the published one (Einar's report,
-- 2026-12-03: an alt text typed and deleted again left a published singleton at „Óbirtar
-- breytingar", though its content was what the site has).
--
-- Every save adds 1 to the draft's version (drafts_bump_version), so an edit that is undone leaves
-- a newer version with the published content. The status of api.entry_detail and api.entry_list
-- compared versions alone. Now each write of a draft records whether its content is the published
-- revision's, and the views read that record when the versions differ:
--
--   1. cms.drafts.same_as_published (boolean, not null, default false): whether the draft's
--      content, as of its last write, is the content of the revision the entry published then.
--      Added with a constant default, so no row is rewritten: existing drafts read false, which
--      gives the status they have today, until their next save. No API role may write it (no
--      INSERT or UPDATE grant on the column); the trigger below sets it on every insert and update,
--      whatever the writer sent.
--   2. private.drafts_same_as_published(), a BEFORE INSERT OR UPDATE trigger on cms.drafts, run as
--      the writer (editors through save_draft and restore, service_role through the outdated-draft
--      update). It reads the entry's publish pointer and that revision under the writer's RLS (none
--      visible: false). The content is the same when the schema versions are equal and either the
--      two documents are equal as jsonb (key order never matters in jsonb), or they are equal once
--      every object key whose value is null, "", [] or {} is left out, at every depth, and a key
--      left empty by that goes too: an optional field cleared back to empty, a rich-text node's
--      attribute set to null by the editor, or a value written as "" or null by an import where the
--      form leaves the key out, is then the same as a field that was never set. Array elements keep
--      their places (a list's order is content); false, 0 and " " are values.
--      "Left out" uses linear built-in passes, no recursion of ours (security review r1: a
--      recursive plpgsql walk cost depth x size in memory and was quadratic in time). Each pass
--      makes every key's "", [] or {} null in the jsonb's text, then jsonb_strip_nulls drops the
--      null keys; a key emptied by that is caught by the next pass. In jsonb's text every quote
--      inside a string is escaped, and a key is [A-Za-z0-9_-] only (refused otherwise by
--      private.extract_refs, decision 27), so a key character, a quote and `: ` match only a key
--      that ends there; an array's elements follow `[` or `, `, never a key. At most 4 passes on
--      each side (a chain of more nested keys that only empties reads "changed", the safe
--      direction), so the cost stays a few linear passes over at most 1 MB: a document over the
--      drafts' 1 MB limit is not compared (false), and the table's data check refuses it after the
--      BEFORE triggers anyway.
--      Its name sorts after the other BEFORE triggers (drafts_bump_version, drafts_force_actor), so
--      it sees the row as written; neither of those changes data or schema_version. A trigger
--      function needs no EXECUTE grant, so nothing in private is granted (decision 26, §4.5).
--   3. api.entry_detail and api.entry_list: when the draft's version is past the published one,
--      the status is 'published' if same_as_published, else 'changed'. Every column keeps its name,
--      type and position, so CREATE OR REPLACE keeps the grants (SELECT for authenticated only);
--      security_invoker is repeated, as a replace without it would clear it. Neither view reads
--      drafts.data or revisions.data (decision 65; 116_editor_limits): the comparison is made once
--      per write, on one row, never across rows by a read. api.entry_detail_by_id reads
--      api.entry_detail and so follows.
--
-- Why the record stays true: a revision is only ever made from the draft's current version (the
-- worker commits a publish under a lock on the draft row and supersedes a request for an older
-- version, §6.2), so the published revision cannot change while the draft's version is past it
-- without the versions becoming equal; an unpublish clears the pointer, and the status is then
-- 'draft' whatever the record says. A save that waits on the worker's lock fires its BEFORE
-- triggers on the row as committed and, at READ COMMITTED (PostgREST's level for every call here;
-- nothing in the repository uses another), each statement in the trigger reads with a new
-- snapshot, so it compares against the pointer the publish just set.
--
-- The revision's title and sort_at are computed from its data when it is published, and the slug
-- is the entry's own, so data and schema version are the whole comparison. Nothing else is
-- written: published_draft_version keeps meaning the draft version a revision was made from (the
-- worker's and the preview's checks rely on it).

-- 1.
alter table cms.drafts add column same_as_published boolean not null default false;

-- 2.
create function private.drafts_same_as_published()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_schema_version int;
  v_published jsonb;
  v_draft jsonb;
  v_next_published jsonb;
  v_next_draft jsonb;
begin
  new.same_as_published := false;
  select r.schema_version, r.data into v_schema_version, v_published
  from cms.entries e
  join cms.revisions r on r.tenant_id = e.tenant_id and r.id = e.published_rev_id
  where e.tenant_id = new.tenant_id and e.id = new.entry_id;
  if not found or v_schema_version is distinct from new.schema_version then
    return new;
  end if;
  if v_published = new.data then
    new.same_as_published := true;
    return new;
  end if;
  if pg_catalog.octet_length(new.data::text) > 1048576 then
    return new;
  end if;
  v_draft := new.data;
  for i in 1..4 loop
    v_next_draft := pg_catalog.jsonb_strip_nulls(
      pg_catalog.regexp_replace(v_draft::text, '([A-Za-z0-9_-])": (""|\[\]|\{\})', '\1": null', 'g')::jsonb);
    v_next_published := pg_catalog.jsonb_strip_nulls(
      pg_catalog.regexp_replace(v_published::text, '([A-Za-z0-9_-])": (""|\[\]|\{\})', '\1": null', 'g')::jsonb);
    if v_next_draft = v_next_published then
      new.same_as_published := true;
      return new;
    end if;
    -- Nothing more to leave out on either side: they differ.
    if v_next_draft = v_draft and v_next_published = v_published then
      return new;
    end if;
    v_draft := v_next_draft;
    v_published := v_next_published;
  end loop;
  return new;
end;
$$;

create trigger drafts_same_as_published
  before insert or update on cms.drafts
  for each row
  execute function private.drafts_same_as_published();

-- 3a. api.entry_detail, as in 20261105140100_view_data_removal.sql, with the status by content.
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

-- 3b. api.entry_list, as in 20261112230000_manual_order.sql, with the status by content.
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
