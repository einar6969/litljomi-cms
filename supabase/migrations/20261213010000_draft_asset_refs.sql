-- api.draft_asset_refs: the files a draft refers to, by where they are in it (the content list's
-- thumbnails; Einar, 2026-12-13).
--
-- cms.draft_refs already holds every reference of every draft, rebuilt by its triggers whenever a
-- draft's data is written (20261102000400_refs.sql), so this view is right for every entry without
-- a backfill. It carries reference ids and their jsonpath, never the document: a document's data
-- is still read one row at a time (decision 65; architecture §4.5). Entry references and entries in
-- the trash are left out. security_invoker, so cms.draft_refs' and cms.entries' RLS decide: an
-- editor sees their own tenants' rows only.
--
-- Additive: a new view; nothing that deployed code uses changes.

create view api.draft_asset_refs with (security_invoker = true) as
select r.tenant_id, r.entry_id, e.type, r.path, r.target_asset_id as asset_id
from cms.draft_refs r
join cms.entries e on e.tenant_id = r.tenant_id and e.id = r.entry_id
where r.target_asset_id is not null
  and e.archived_at is null;

revoke all on api.draft_asset_refs from public, anon, service_role;
grant select on api.draft_asset_refs to authenticated;
