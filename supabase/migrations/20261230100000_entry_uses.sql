-- Which entries refer to this one („Færslur sem vísa hingað“, ST-06; decision 113; spec §4.6).
-- Generic, every tenant. One function that only reads; no table, no index and no other grant.
--
-- api.entry_uses(p_entry_id) answers what private.trash_uses gives for an entry: a JSON array with one
-- { entry_id, type, title, where } per entry and place, where `where` is 'draft' (the current draft of
-- an entry outside the trash refers to it) or 'published' (the current published revision of an entry
-- does). It is the same rule that decides whether an entry can be deleted for good, so the card and
-- the refusal agree. Names and ids only, never a document's content.
--
-- SECURITY INVOKER: the tenant is read from the entry's own row under RLS, so an entry the caller
-- can't see is `not_found`, whatever the reason, and trash_uses reads cms.entries, cms.drafts,
-- cms.draft_refs, cms.revisions and cms.revision_refs under the caller's membership policies. None of
-- these has a policy for platform admins. authenticated already executes trash_uses
-- (20261203100000_trash), and the indexes draft_refs_target_entry_tenant_idx and
-- revision_refs_target_entry_tenant_idx serve it.

set local lock_timeout = '5s';

create function api.entry_uses(p_entry_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_tenant_id uuid;
begin
  select e.tenant_id into v_tenant_id from cms.entries e where e.id = p_entry_id;
  if v_tenant_id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return private.trash_uses(v_tenant_id, 'entry', p_entry_id);
end;
$$;

revoke all on function api.entry_uses(uuid) from public, anon, authenticated, service_role;
grant execute on function api.entry_uses(uuid) to authenticated;
