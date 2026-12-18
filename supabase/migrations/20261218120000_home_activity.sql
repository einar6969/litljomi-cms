-- The start page's activity (Einar, 2026-12-18): who last saved an entry, and which publications
-- reached the site. Columns appended to two security_invoker views; nothing else changes.
--
-- - api.entry_list gains updated_by: the draft's last editor (cms.drafts.updated_by, set by
--   private.force_actor, decision 11). Null where no editor's session wrote the draft (the CLI's
--   draft migration, the worker), so the start page names nobody for such a save.
-- - api.revision_list gains delivered: true when the publish request that committed the revision
--   was delivered in a release (cms.releases.status 'delivered'). A revision exists only once a
--   publish committed (§6.1); delivered says that its release also reached the bundle, so the start
--   page lists only publications that went out, never a request. It also gains the revision's
--   sort_at, the entry's type and slug, and the entry's archived_at, so the start page can write a
--   published entry's address on the site (its module's site.<type>.path) and leave the trash out.
--
-- Both views stay security_invoker, so RLS on cms.entries, cms.drafts, cms.revisions,
-- cms.publish_requests and cms.releases still decides the rows: a member reads their tenant's and
-- nobody else's. Grants are unchanged (SELECT for authenticated). Additive: appended columns only.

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
       d.updated_by
from cms.entries e
join cms.drafts d on d.tenant_id = e.tenant_id and d.entry_id = e.id;

create or replace view api.revision_list with (security_invoker = true) as
select r.id, r.tenant_id, r.entry_id, r.draft_version, r.schema_version, r.title,
       r.requested_by, r.committed_at,
       coalesce(e.published_rev_id = r.id, false) as is_published,
       exists (
         select 1
         from cms.publish_requests pr
         join cms.releases rel on rel.tenant_id = pr.tenant_id and rel.id = pr.release_id
         -- entry_id too, so the lookup can use publish_requests_tenant_entry_idx: no new index.
         where pr.tenant_id = r.tenant_id and pr.entry_id = r.entry_id and pr.revision_id = r.id and rel.status = 'delivered'
       ) as delivered,
       r.sort_at, e.type, e.slug, e.archived_at
from cms.revisions r
join cms.entries e on e.tenant_id = r.tenant_id and e.id = r.entry_id;
