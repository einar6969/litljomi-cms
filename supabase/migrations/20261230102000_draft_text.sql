-- Search in the text of entries (NV-04; decision 113, point 4; spec §4.3, §4.5, §4.6, §2.4).
-- Generic, every tenant.
--
-- An editor finds an entry by words in its text, not only by its title. A document's `data` stays read
-- one row at a time (decision 65): what is searched across rows is one thing derived from it, and only
-- through one function.
--
--   1. cms.draft_text: the searchable text of each draft, one row per draft. A tenant table under the
--      drafts' membership policy. In no api view, and the Data API does not expose `cms`.
--   2. private.extract_text(jsonb): the text of a document, one line per value and per block.
--   3. Two triggers on cms.drafts write it in the save's own transaction, as the saving role; the
--      drafts already there are filled in here, without touching cms.drafts.
--   4. api.search_entries: the one way to search it. SECURITY INVOKER, the caller's own membership
--      asked for first; at most 20 entries, each with at most one short line around the match.
--
-- **What is text.** Every string that is the value of a key, but: rich text's node and mark types;
-- `_ref`, `_kind` and `_key`; a string directly under `href` or `url`; and a value that is exactly an ISO
-- date or date-time. A string that stands in an array by itself is not text: no field stores one, since a
-- list's items are objects with their value under a key. `defineType` and `group` refuse a text, select or date field named type, href or url
-- (packages/schema, field-set.ts), so no field is left out by its name. A select's stored value is in
-- the text as it is stored: its label is the module's, which the database doesn't know.
--
-- **A phrase is found across formatting.** Rich text splits a sentence into text nodes wherever a word
-- is bold or a link. They are joined to one line here, and a hard break is a space; a block ends the
-- line. This rests on how jsonb orders an object's keys, by length and then by bytes: a text node is
-- always `"text": "…", "type": "text"`, its marks after, and a block's `"type"` comes before its
-- `"content"`. A field of a group may be named `text` too: there the pair that makes a text node is
-- missing, and the value is a line of its own.
--
-- **A letter has one form.** Text pasted from some PDFs and from macOS holds „ó“ as `o` and an accent
-- after it. It looks the same and is another text, so „jóla“ would not be found in it. The text is kept,
-- and the question asked, in Unicode's composed form (NFC); the document is not touched.
--
-- **Cost.** One left-to-right regular-expression scan of the JSON text, as private.extract_refs checks
-- keys: every match starts at a string's opening quote and takes the whole string, so the scan never
-- falls out of step and is linear in the document. Measured on a local stack, 2026-12-29: 1.2 ms for a
-- typical entry (9 KB), 12 ms for 100 KB, and 0.12 to 0.13 s for 1 MB, flat or nested to 110 levels; at
-- most 0.35 s for 1 MB of the shortest values there can be. A whole api.save_draft of 1 MB, every
-- trigger with it, took 0.24 s (0.12 s of it for the text), 0.31 s for a published entry with 500
-- references, and 0.55 s for 65,000 short values. A search that reads every text of a tenant with 3,000
-- entries, 30 MB of text, took 0.1 s.
--
-- **Locks.** An ordinary save updates its draft and then the row here, and takes no lock on the entry
-- for it. The row hangs on the draft, not on the entry, so that a purge reaches it only through the
-- draft: both then lock the draft first, whatever order the entry's cascades run in (they run in the
-- order of their triggers' names, which hold numbers the database gave them).
--
-- Additive: one table, one key on cms.drafts, three functions, two triggers. Code deployed before this
-- neither reads nor writes any of it; its saves keep the text up to date through the triggers.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The table.

-- The target of the foreign key below. entry_id alone is already the primary key; the pair is what
-- ties the text's tenant to its draft's (§4.1 rule 3).
--
-- Both keys here lead by the entry. With the tenant first, statistics from before a large import make
-- the planner read all of the tenant's rows for each entry (0.9 s for 3,000 entries, and growing with
-- the square of their number); led by the entry, each is one lookup whatever the statistics say. The
-- tenant is part of the key all the same, so a duplicate tells nobody of another tenant's row
-- (decision 26).
alter table cms.drafts add constraint drafts_entry_id_tenant_id_key unique (entry_id, tenant_id);

create table cms.draft_text (
  tenant_id uuid not null,
  entry_id uuid not null,
  body text not null,
  constraint draft_text_pkey primary key (entry_id, tenant_id),
  constraint draft_text_tenant_id_entry_id_fkey foreign key (tenant_id, entry_id)
    references cms.drafts (tenant_id, entry_id) on delete cascade
);

-- RLS (§4.5): the membership policy of the other tenant tables, verbatim (20261102000400_refs.sql).
-- Keep the predicate identical to theirs. No console policy: a platform admin has no access to content.
alter table cms.draft_text enable row level security;

create policy draft_text_select_member on cms.draft_text
  for select to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = draft_text.tenant_id and m.user_id = (select auth.uid())
  ));

create policy draft_text_insert_member on cms.draft_text
  for insert to authenticated
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = draft_text.tenant_id and m.user_id = (select auth.uid())
  ));

create policy draft_text_update_member on cms.draft_text
  for update to authenticated
  using (exists (
    select 1 from cms.memberships m
    where m.tenant_id = draft_text.tenant_id and m.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from cms.memberships m
    where m.tenant_id = draft_text.tenant_id and m.user_id = (select auth.uid())
  ));

-- The trigger runs as whoever writes the draft: an editor, or service_role for the CLI's draft
-- migration (api.admin_migrate_draft). Nobody deletes: a row goes with its draft, by cascade.
revoke all on cms.draft_text from public, anon, authenticated, service_role;
grant select, insert, update on cms.draft_text to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The text of a document.

-- m.a: a string, the string value it is the key of (null when it is none), and `, "type": "text"` when
-- the two are a rich-text text node. regexp_matches stands in the select list, so its rows reach the
-- aggregate one at a time, in the order of the document; in FROM they would first be stored
-- (private.extract_refs). What the text says is folded here once and in api.search_entries the same
-- way: a non-breaking space is a space, and a soft hyphen is nothing. Runs of line breaks are closed
-- with `\n{2,}`; a pattern that also takes the spaces around them is quadratic on a long run of spaces.
--
-- The whole is then composed (NFC), last, so that an accent parted from its letter by formatting or a soft
-- hyphen joins it too. normalize() sorts the accents that follow one letter in time quadratic in their
-- number, and can't be cancelled meanwhile: minutes, for a document of nothing else. Every accent is past
-- U+02FF, so a text with 64 characters in a row from there on is kept as it is written; no text in Latin
-- letters has them.
create function private.extract_text(p_data jsonb)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select case when w.body ~ '[^\u0001-\u02ff]{64}' then w.body else pg_catalog.normalize(w.body, 'NFC') end
  from (
    select pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.translate(coalesce(pg_catalog.string_agg(
             case
               when m.a[1] = 'type' then
                 case when m.a[2] in ('text', 'bold', 'italic', 'link') then ''
                      when m.a[2] = 'hardBreak' then ' '
                      else E'\n' end
               when m.a[1] = 'text' and m.a[3] is not null then v.val
               else E'\n' || v.val || E'\n'
             end, ''), ''),
             pg_catalog.chr(160) || pg_catalog.chr(173), ' '), E'\n{2,}', E'\n', 'g'), E' \n')
    from (
      select pg_catalog.regexp_matches(p_data::text, '"((?:[^"\\]|\\.)*)"(?:: "((?:[^"\\]|\\.)*)"(, "type": "text")?)?', 'g')
    ) as m (a)
    cross join lateral (
      -- Only a string with an escape in it is read as JSON.
      select case when pg_catalog.strpos(m.a[2], '\') > 0 then ('"' || m.a[2] || '"')::jsonb #>> '{}' else m.a[2] end
    ) as v (val)
    where m.a[2] is not null
      and m.a[1] not in ('_ref', '_kind', '_key', 'href', 'url')
      -- A date a field holds; the same words as a text node are part of a sentence.
      and (m.a[3] is not null or m.a[2] !~ '^\d{4}-\d{2}-\d{2}(T[0-9:.]+(Z|[+-]\d{2}:?\d{2})?)?$')
  ) as w (body)
$$;

-- As extract_refs (§4.5 "Reference-extraction grant"): the trigger runs as the invoking role and calls it.
revoke all on function private.extract_text(jsonb) from public, anon, authenticated, service_role;
grant execute on function private.extract_text(jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The triggers, and the drafts already there.

-- AFTER triggers fire in the order of their names, so drafts_sync_refs_* has run first and refused a
-- document that is nested too deep, has a key it may not have or holds too many references. A row
-- whose text is the same is not written again.
create function private.drafts_sync_text()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.data is not distinct from old.data then
    return null;
  end if;
  insert into cms.draft_text (tenant_id, entry_id, body)
  values (new.tenant_id, new.entry_id, private.extract_text(new.data))
  on conflict (tenant_id, entry_id) do update set body = excluded.body
    where draft_text.body is distinct from excluded.body;
  return null;
end;
$$;

revoke all on function private.drafts_sync_text() from public, anon, authenticated, service_role;

create trigger drafts_sync_text_on_insert
  after insert on cms.drafts
  for each row
  execute function private.drafts_sync_text();

create trigger drafts_sync_text_on_update
  after update on cms.drafts
  for each row
  when (old.data is distinct from new.data)
  execute function private.drafts_sync_text();

-- Every draft there is. cms.drafts is locked against writers since the key above, so none is missed.
insert into cms.draft_text (tenant_id, entry_id, body)
select d.tenant_id, d.entry_id, private.extract_text(d.data)
from cms.drafts d
on conflict (tenant_id, entry_id) do nothing;

-- ---------------------------------------------------------------------------
-- 4. The search.

-- The entries of p_types in p_tenant_id, outside the trash, whose title or text holds p_query: those
-- with it in the title first, then the latest change. The query is one piece of text, found as it is
-- written whatever the case: `%`, `_` and `\` are themselves. Under 2 or over 200 characters it finds
-- nothing. p_limit is held to 1 to 20.
--
-- The caller's own membership is asked for first, as api.entry_history does: without it there is no
-- row, whatever else the caller is. Every table is then read as the caller, under RLS, and by tenant.
--
-- snippet: null when the title holds the query. Otherwise the line of the text that holds it, at most
-- 60 characters before the match and 160 in all, cut at a space, with „…“ where it is cut.
create function api.search_entries(p_tenant_id uuid, p_types text[], p_query text, p_limit int default 20)
returns table (
  id uuid, type text, slug text, title text, status text, first_published_at timestamptz,
  archived_at timestamptz, updated_at timestamptz, in_title boolean, snippet text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  c_before constant int := 60;
  c_whole constant int := 160;
  -- Folded as the text is; and one line, as every line of the text is. Composed below, once its length is known.
  v_query text := pg_catalog.lower(pg_catalog.btrim(
    pg_catalog.translate(p_query, pg_catalog.chr(160) || E'\t\r\n' || pg_catalog.chr(173), '    '), ' '));
  v_row record;
  v_folded text;
  v_body text;
  v_at int;
  v_from int;
  v_head text;
  v_tail text;
  v_cut_head boolean;
  v_cut_tail boolean;
  v_room int;
  v_space int;
begin
  if not exists (
    select 1 from cms.memberships m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
  ) then
    return;
  end if;
  if v_query is null or pg_catalog.char_length(v_query) not between 2 and 200 then
    return;
  end if;
  -- As the text is (private.extract_text). Two characters may have been one letter and its accent.
  v_query := pg_catalog.normalize(v_query, 'NFC');
  if pg_catalog.char_length(v_query) < 2 then
    return;
  end if;

  for v_row in
    select f.*
    from (
      select l.id, l.type, l.slug, l.title, l.status, l.first_published_at, l.archived_at, l.updated_at,
             coalesce(pg_catalog.strpos(pg_catalog.lower(l.title), v_query) > 0, false) as in_title,
             x.body
      from api.entry_list l
      left join cms.draft_text x on x.tenant_id = l.tenant_id and x.entry_id = l.id
      where l.tenant_id = p_tenant_id
        and l.type = any (p_types)
        and l.archived_at is null
        and (pg_catalog.strpos(pg_catalog.lower(l.title), v_query) > 0
             or pg_catalog.strpos(pg_catalog.lower(x.body), v_query) > 0)
    ) f
    order by f.in_title desc, f.updated_at desc, f.id
    limit least(greatest(coalesce(p_limit, 20), 1), 20)
  loop
    id := v_row.id;
    type := v_row.type;
    slug := v_row.slug;
    title := v_row.title;
    status := v_row.status;
    first_published_at := v_row.first_published_at;
    archived_at := v_row.archived_at;
    updated_at := v_row.updated_at;
    in_title := v_row.in_title;
    snippet := null;
    if not v_row.in_title then
      -- The match is placed in the folded text. A few letters change length as they are folded; the
      -- folded text is then what is shown, so that the line still holds what was found.
      v_folded := pg_catalog.lower(v_row.body);
      v_body := case when pg_catalog.char_length(v_folded) = pg_catalog.char_length(v_row.body) then v_row.body else v_folded end;
      v_at := pg_catalog.strpos(v_folded, v_query);
      -- Before the match, back to the start of its line or to a space within the limit. One character
      -- more is read, to know whether the line goes on.
      v_from := greatest(v_at - c_before - 1, 1);
      v_head := pg_catalog.substr(v_body, v_from, v_at - v_from);
      v_cut_head := false;
      if pg_catalog.strpos(v_head, E'\n') > 0 then
        v_head := pg_catalog.split_part(v_head, E'\n', -1);
      elsif pg_catalog.char_length(v_head) > c_before then
        v_cut_head := true;
        v_space := pg_catalog.strpos(v_head, ' ');
        v_head := case when v_space > 0 then pg_catalog.substr(v_head, v_space + 1) else pg_catalog.right(v_head, c_before) end;
      end if;
      -- From the match on, to the end of the line or to a space within the limit, but never inside the
      -- match for a space's sake. Two characters are kept for the marks of what is cut.
      v_room := c_whole - 2 - pg_catalog.char_length(v_head);
      v_tail := pg_catalog.substr(v_body, v_at, v_room + 1);
      v_cut_tail := false;
      if pg_catalog.strpos(v_tail, E'\n') > 0 then
        v_tail := pg_catalog.split_part(v_tail, E'\n', 1);
      elsif pg_catalog.char_length(v_tail) > v_room then
        v_cut_tail := true;
        v_space := v_room + 2 - pg_catalog.strpos(pg_catalog.reverse(v_tail), ' ');
        v_tail := case when v_space <= v_room + 1 and v_space > pg_catalog.char_length(v_query)
                       then pg_catalog.left(v_tail, v_space - 1) else pg_catalog.left(v_tail, v_room) end;
      end if;
      snippet := case when v_cut_head then '…' else '' end
                 || pg_catalog.btrim(v_head || v_tail, ' ')
                 || case when v_cut_tail then '…' else '' end;
    end if;
    return next;
  end loop;
end;
$$;

revoke all on function api.search_entries(uuid, text[], text, int) from public, anon, authenticated, service_role;
grant execute on function api.search_entries(uuid, text[], text, int) to authenticated;
