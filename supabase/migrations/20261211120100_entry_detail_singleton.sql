-- supabase/migrations/20261211120100_entry_detail_singleton.sql
-- api.entry_detail_by_id also says whether the entry is its type's singleton entry.
--
-- A singleton type's page now shows its one entry in place instead of asking
-- api.create_singleton_entry for it on every open. That function answers `singleton_mismatch` for a
-- type whose live entry is an ordinary one; to keep that answer, the page shows an entry in place
-- only when it is marked a singleton, which no view in `api` says. One key is added to the document
-- the function already returns; its signature, its grants and what it lets anyone read are
-- unchanged: the caller reads cms.entries under the same RLS as the view beside it, and only for
-- the row the view has already shown them. Code deployed before this migration ignores the key;
-- code deployed after it treats a missing key as "not a singleton" and opens the type as before.

create or replace function api.entry_detail_by_id(p_entry_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.to_jsonb(v) || pg_catalog.jsonb_build_object('data', d.data, 'singleton', e.singleton)
  from api.entry_detail v
  join cms.drafts d on d.tenant_id = v.tenant_id and d.entry_id = v.id
  join cms.entries e on e.tenant_id = v.tenant_id and e.id = v.id
  where v.id = p_entry_id
$$;
