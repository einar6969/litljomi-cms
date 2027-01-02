-- Inline code in the search's text (decision 122.4; spec §4.3, §5.4).
--
-- A rich text may hold a new mark, `code`. private.extract_text ends a line at every node type it doesn't
-- know, so „Settu www í reitinn“ with „www“ in code became two lines, and the phrase was not found.
-- `code` joins the marks that end none, as bold, italic and a link.
--
-- The body is that of 20261230102000_draft_text.sql, the only definition before this one, with `'code'`
-- added to the list and nothing else changed. Same signature, and `create or replace` keeps the grants.
-- No row is written again: no draft held the mark before this, and a save extracts its text anew.

create or replace function private.extract_text(p_data jsonb)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.translate(coalesce(pg_catalog.string_agg(
           case
             when m.a[1] = 'type' then
               case when m.a[2] in ('text', 'bold', 'italic', 'link', 'code') then ''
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
$$;
