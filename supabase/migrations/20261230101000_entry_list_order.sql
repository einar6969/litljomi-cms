-- The entry list in the editor's own order, and the picker's search past the first page (NV-02, NV-05,
-- CF-02; decision 113; spec §4.6, §10.1). Generic, every tenant. Four columns appended to
-- api.entry_list; its first fifteen, and so every deployed read of it, are as they were
-- (20261218120000_home_activity, which last replaced it). Additive.
--
-- - title_order, detail_order: the title and the contextual fact (preview_detail) under Icelandic
--   collation, for `order=` only. PostgREST can't name a collation, but it orders by a column's own.
--   The database's default order puts á among a and þ, æ and ö where English does; "is-x-icu" gives
--   a, á, b … z, þ, æ, ö. The text is the same as in title and preview_detail.
-- - status_rank: 1 a draft never published, 2 withdrawn, 3 published with changes, 4 published, 5 in
--   the trash. The same rule as `status` above it, with the withdrawn told from the drafts by
--   first_published_at, as the list's status tabs tell them (editor/entry-list-filter.ts).
-- - search_text: the title, the fact and the slug, one to a line, so one filter searches all three:
--   what asset_list.search_text is to the library. It holds nothing the view doesn't already show,
--   and nothing of a document's data (§4.5).
--
-- The view stays security_invoker, so RLS on cms.entries and cms.drafts decides the rows. Grants are
-- unchanged (SELECT for authenticated).

set local lock_timeout = '5s';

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
                             + ('x' || pg_catalog.right(e.id::text, 12))::bit(48)::bigint * 1e-22) as order_position,
       d.preview_detail,
       d.updated_by,
       d.title collate pg_catalog."is-x-icu" as title_order,
       d.preview_detail collate pg_catalog."is-x-icu" as detail_order,
       case
         when e.archived_at is not null then 5
         when e.published_rev_id is null and e.first_published_at is null then 1
         when e.published_rev_id is null then 2
         when d.version > e.published_draft_version and not d.same_as_published then 3
         else 4
       end as status_rank,
       pg_catalog.concat_ws(E'\n', d.title, d.preview_detail, e.slug) as search_text
from cms.entries e
join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id;
