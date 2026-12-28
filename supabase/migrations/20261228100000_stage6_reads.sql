-- What the editor may read of shared state on its way to the site (decision 107, stage 6;
-- docs/plans/publishing-architecture.md, section 3.10; spec §4.6, §7.1, §7.4). Generic, every tenant.
--
-- A change to a file's details, and a move in a hand-ordered list, reach the site with an automatic
-- release (§7.1). Stage 6 says where such a change is: on its way, on the site, or not seen there in
-- time. These two functions give the editor that state, read from the versions and the proofs, and
-- nothing more. They only read.
--
--   1. api.asset_publication(p_tenant_id, p_asset_id default null): per file, its details version,
--      whether the state is about a site at all (`tracked`), its state and two times.
--   2. api.type_order_publication(p_tenant_id, p_type default null): the same per type, for its order.
--
-- **The state** is 'pending', 'problem', 'unchecked' or null, and is true by versions and proofs, never
-- by a clock alone: a clock only turns a pending state into a problem. Null with recent activity is
-- the one state that says the site has it, and only after a real confirmation.
--   - A file's change at details_version v is read by R, the first delivered release whose
--     inputs.assets records v or more for the file (§7.1, "Versions of shared state": a version a
--     release records is exactly one it read). A release that left the file out records it under
--     left_out, not assets, and so reads nothing here. No such R: 'pending'.
--   - R read it: each entry R added or changed (cms.release_changes) whose current published revision,
--     outside the trash, refers to the file (cms.revision_refs) must be proven on every active site
--     that should hold it: one first delivered to by R or earlier, or by no release yet (one first
--     delivered to after R is site_entry_checks' business, as for content_proof). Per site: no row,
--     or one about a release before R, is pending; one that expects the entry absent is pending too
--     (the entry is published and shows the file, so it is not proven); pending is pending;
--     unconfirmed is a problem; confirmed is a confirmation; nothing_checked is no proof of anything
--     (§7.4: an entry nothing checks is never shown as live). An entry R did not change shows nothing
--     of the change (an image in rich text carries no caption; §7.1, "Which of a file's details a
--     site receives").
--   - Any unconfirmed proof: 'problem'. Otherwise any pending, or no delivered release has read it:
--     'pending', or 'problem' 5 minutes after the change (details_changed_at). Otherwise, at least one
--     real confirmation: null, on the site. Otherwise (only nothing_checked, or nothing R changed
--     shows the file): 'unchecked', which claims nothing: the editor says only that it was saved.
--   - An order is the same, with the type's version (cms.type_orders) for the file's, inputs.order for
--     inputs.assets, and each active site's cms.site_order_proofs row for the entries' proofs: a
--     confirmation when it is confirmed for the version or a later one (order_version), pending when
--     it has none, one for an earlier version, or is pending; nothing_checked is no proof. A type its module declares no
--     ordered page for has no proof rows and stays pending: the editor shows this state only for a
--     type with a declared page (editor/use-entry-moves.tsx).
--
-- **tracked** says whether the state is about a site: a file that a published entry outside the
-- trash uses (as the automatic releases list it, 20261220130000_auto_releases), of a tenant with an
-- active site. Not tracked: state is null and claims nothing; the editor shows no line. An order is
-- tracked when the tenant has an active site; which moves change an order is the trigger's
-- (20261220101000_release_record: a published entry outside the trash).
--
-- **Which rows.** p_asset_id null: the tenant's files with recent activity, a change waiting
-- (details_pending_since) or one made in the last day, for the library's badges. p_asset_id given:
-- that file whatever its activity, for a file's panel, which needs its version when it opens (the
-- undo's chain, apps/cms/src/editor/media/undo-chain.ts); state and times are null unless it has
-- recent activity. The same for p_type. The times, each only with recent activity: changed_at, the
-- change's (details_changed_at, type_orders.changed_at); read_at, R's delivery (null: no delivered
-- release has read it), which tells the editor that what is still pending is the proof of entries R
-- changed, each of which api.publication_status's content_proof then speaks for; confirmed_at, for a
-- state null, when it was shown to be on the site: the latest confirming check.
--
-- **Bounded.** Only the files of one tenant are scanned, each looked up by its key, and R is looked for
-- only for a recent one, among releases delivered since the change. The proofs read are those of the
-- entries R changed, by key.
--
-- **Who reads what.** SECURITY INVOKER: every table is read as the caller, under its membership
-- policies (cms.assets, cms.revision_refs, cms.revisions, cms.entries, cms.sites, cms.site_deliveries,
-- cms.releases, cms.release_changes, cms.site_entry_proofs, cms.type_orders, cms.site_order_proofs:
-- SELECT for authenticated, member rows only). A caller who is not a member of p_tenant_id reads no
-- row. Executable by authenticated only; PUBLIC (by the global default privileges), anon and
-- service_role have no EXECUTE.
--
-- Additive and forward-only: two new functions; no table, grant, policy or existing function touched.
-- search_path = '' and schema-qualified names throughout.

create function api.asset_publication(p_tenant_id uuid, p_asset_id uuid default null)
returns table (asset_id uuid, version int, tracked boolean, state text, changed_at timestamptz, read_at timestamptz,
               confirmed_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with sites as materialized (
    -- The tenant's active sites, each with the number of the first release delivered to it.
    select s.id,
           (select pg_catalog.min(fr.number)
            from cms.site_deliveries fd
            join cms.releases fr on fr.tenant_id = fd.tenant_id and fr.id = fd.release_id
            where fd.tenant_id = s.tenant_id and fd.site_id = s.id) as first_number
    from cms.sites s
    where s.tenant_id = p_tenant_id and s.active
  ),
  files as (
    select a.id, a.tenant_id, a.details_version, a.details_changed_at,
           coalesce(a.details_pending_since is not null or a.details_changed_at > pg_catalog.now() - interval '1 day', false) as recent
    from cms.assets a
    where a.tenant_id = p_tenant_id
      and case when p_asset_id is null
               then a.details_pending_since is not null or a.details_changed_at > pg_catalog.now() - interval '1 day'
               else a.id = p_asset_id end
  ),
  used as (
    select f.*,
           exists (select 1 from sites)
           and exists (select 1
                       from cms.revision_refs rr
                       join cms.revisions v on v.tenant_id = rr.tenant_id and v.id = rr.revision_id
                       join cms.entries e on e.tenant_id = v.tenant_id and e.id = v.entry_id and e.published_rev_id = v.id
                       where rr.tenant_id = f.tenant_id and rr.target_asset_id = f.id and e.archived_at is null) as tracked
    from files f
  ),
  judged as (
    select u.id, u.details_version, u.tracked, u.recent, u.details_changed_at, r.id as release_id, r.delivered_at,
           pr.unconfirmed, pr.pending, pr.confirmed, pr.checked_at
    from used u
    -- R: the first delivered release that read this version or a later one.
    left join lateral (
      select rel.id, rel.number, rel.delivered_at
      from cms.releases rel
      where u.recent and u.tracked
        and rel.tenant_id = u.tenant_id and rel.status = 'delivered' and rel.delivered_at >= u.details_changed_at
        and pg_catalog.jsonb_typeof(rel.inputs -> 'assets' -> (u.id::text)) = 'number'
        and (rel.inputs -> 'assets' ->> u.id::text)::int >= u.details_version
      order by rel.number
      limit 1
    ) as r on true
    -- The proofs of what R changed that shows the file.
    left join lateral (
      select pg_catalog.bool_or(x.proof = 'unconfirmed') as unconfirmed,
             pg_catalog.bool_or(x.proof = 'pending') as pending,
             coalesce(pg_catalog.bool_or(x.proof = 'confirmed'), false) as confirmed,
             pg_catalog.max(x.checked_at) filter (where x.proof = 'confirmed') as checked_at
      from (
        select case
                 when p.site_id is null or p.release_number < r.number then 'pending'
                 -- The entry is published and shows the file, so a proof that it is gone says nothing
                 -- of this content: not proven.
                 when p.expect <> 'present' then 'pending'
                 when p.status = 'pending' then 'pending'
                 when p.status = 'unconfirmed' then 'unconfirmed'
                 when p.status = 'confirmed' then 'confirmed'
                 -- nothing_checked: no page is checked for it, which is never a proof (§7.4).
                 else 'unchecked'
               end as proof,
               p.checked_at
        from cms.release_changes c
        join cms.entries e on e.tenant_id = c.tenant_id and e.id = c.entry_id
        cross join sites s
        left join cms.site_entry_proofs p on p.site_id = s.id and p.entry_id = c.entry_id
        where c.tenant_id = u.tenant_id and c.release_id = r.id and c.change in ('added', 'changed')
          and e.published_rev_id is not null and e.archived_at is null
          and exists (select 1 from cms.revision_refs rr
                      where rr.tenant_id = e.tenant_id and rr.revision_id = e.published_rev_id and rr.target_asset_id = u.id)
          -- A site delivered to by R or earlier, or by none yet (it should hold the change too). One
          -- first delivered to after R is site_entry_checks' business, as for content_proof.
          and (s.first_number is null or s.first_number <= r.number)
      ) as x
    ) as pr on r.id is not null
  )
  select j.id, j.details_version, j.tracked,
         case
           when not (j.tracked and j.recent) then null
           when j.release_id is not null and coalesce(j.unconfirmed, false) then 'problem'
           when j.release_id is null or coalesce(j.pending, false) then
             case when j.details_changed_at <= pg_catalog.now() - interval '5 minutes' then 'problem' else 'pending' end
           -- Read, nothing pending or refused, but no page confirmed it: nothing is claimed.
           when not coalesce(j.confirmed, false) then 'unchecked'
         end,
         case when j.recent then j.details_changed_at end,
         case when j.recent then j.delivered_at end,
         case when j.tracked and j.recent and j.release_id is not null
                   and not coalesce(j.unconfirmed, false) and not coalesce(j.pending, false) and coalesce(j.confirmed, false)
              then j.checked_at end
  from judged j
$$;

create function api.type_order_publication(p_tenant_id uuid, p_type text default null)
returns table (type text, version int, tracked boolean, state text, changed_at timestamptz, read_at timestamptz,
               confirmed_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with sites as materialized (
    select s.id,
           (select pg_catalog.min(fr.number)
            from cms.site_deliveries fd
            join cms.releases fr on fr.tenant_id = fd.tenant_id and fr.id = fd.release_id
            where fd.tenant_id = s.tenant_id and fd.site_id = s.id) as first_number
    from cms.sites s
    where s.tenant_id = p_tenant_id and s.active
  ),
  orders as (
    select o.tenant_id, o.type, o.version, o.changed_at,
           coalesce(o.pending_since is not null or o.changed_at > pg_catalog.now() - interval '1 day', false) as recent,
           exists (select 1 from sites) as tracked
    from cms.type_orders o
    where o.tenant_id = p_tenant_id
      and case when p_type is null
               then o.pending_since is not null or o.changed_at > pg_catalog.now() - interval '1 day'
               else o.type = p_type end
  ),
  judged as (
    select o.type, o.version, o.tracked, o.recent, o.changed_at, r.id as release_id, r.delivered_at,
           pr.unconfirmed, pr.pending, pr.confirmed, pr.checked_at
    from orders o
    left join lateral (
      select rel.id, rel.number, rel.delivered_at
      from cms.releases rel
      where o.recent and o.tracked
        and rel.tenant_id = o.tenant_id and rel.status = 'delivered' and rel.delivered_at >= o.changed_at
        and pg_catalog.jsonb_typeof(rel.inputs -> 'order' -> o.type) = 'number'
        and (rel.inputs -> 'order' ->> o.type)::int >= o.version
      order by rel.number
      limit 1
    ) as r on true
    left join lateral (
      select pg_catalog.bool_or(x.proof = 'unconfirmed') as unconfirmed,
             pg_catalog.bool_or(x.proof = 'pending') as pending,
             coalesce(pg_catalog.bool_or(x.proof = 'confirmed'), false) as confirmed,
             pg_catalog.max(x.checked_at) filter (where x.proof = 'confirmed') as checked_at
      from (
        select case
                 when p.site_id is null or p.order_version is null or p.order_version < o.version then 'pending'
                 when p.status = 'pending' then 'pending'
                 when p.status = 'unconfirmed' then 'unconfirmed'
                 when p.status = 'confirmed' then 'confirmed'
                 else 'unchecked'
               end as proof,
               p.checked_at
        from sites s
        left join cms.site_order_proofs p on p.site_id = s.id and p.type = o.type
        where s.first_number is null or s.first_number <= r.number
      ) as x
    ) as pr on r.id is not null
  )
  select j.type, j.version, j.tracked,
         case
           when not (j.tracked and j.recent) then null
           when j.release_id is not null and coalesce(j.unconfirmed, false) then 'problem'
           when j.release_id is null or coalesce(j.pending, false) then
             case when j.changed_at <= pg_catalog.now() - interval '5 minutes' then 'problem' else 'pending' end
           -- Read, nothing pending or refused, but no page confirmed it: nothing is claimed.
           when not coalesce(j.confirmed, false) then 'unchecked'
         end,
         case when j.recent then j.changed_at end,
         case when j.recent then j.delivered_at end,
         case when j.tracked and j.recent and j.release_id is not null
                   and not coalesce(j.unconfirmed, false) and not coalesce(j.pending, false) and coalesce(j.confirmed, false)
              then j.checked_at end
  from judged j
$$;

revoke all on function api.asset_publication(uuid, uuid), api.type_order_publication(uuid, text)
  from public, anon, service_role;
grant execute on function api.asset_publication(uuid, uuid), api.type_order_publication(uuid, text)
  to authenticated;
