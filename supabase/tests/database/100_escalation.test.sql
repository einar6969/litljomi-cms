-- supabase/tests/database/100_escalation.test.sql
-- Privilege escalation (spec §4.2, §4.5, §4.6, §8.1; plan Task 11): editors
-- and anon cannot reach the worker's or the CLI's functions, anon cannot reach
-- any api function or view, and an editor cannot move a row to another tenant
-- or publish another tenant's entry.
--
-- Every api function is called with null arguments of its parameter types
-- (tests.api_functions); EXECUTE is checked before the body runs, so a refused
-- call never runs it, and tests.sqlstate_of runs each call in its own
-- subtransaction, so nothing a call did survives it.
--
-- Fixtures (owner context): entry ca01 (labak) and ca02 (demo), each with a
-- draft at version 1.
begin;
\ir _helpers.sql
select plan(34);

-- Every function in api, with a call statement passing a typed null for each
-- parameter. Reads only pg_catalog, so any role can run it.
create function tests.api_functions() returns table (name text, call text)
language sql
set search_path = ''
as $$
  select p.proname::text,
         pg_catalog.format('select %I.%I(%s)', n.nspname, p.proname,
           coalesce((select pg_catalog.string_agg('null::' || pg_catalog.format_type(t.oid, null), ', ' order by t.ord)
                     from pg_catalog.unnest(p.proargtypes::oid[]) with ordinality as t (oid, ord)), ''))
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'api'
$$;
-- Every view in api, with a select statement.
create function tests.api_views() returns table (name text, query text)
language sql
set search_path = ''
as $$
  select c.relname::text, pg_catalog.format('select * from %I.%I', n.nspname, c.relname)
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'api' and c.relkind = 'v'
$$;
-- The SQLSTATE a statement raises as the current role ('00000' if none).
create function tests.sqlstate_of(p_sql text) returns text
language plpgsql
set search_path = ''
as $$
begin
  execute p_sql;
  return '00000';
exception when others then
  return sqlstate;
end;
$$;
grant execute on function tests.api_functions(), tests.api_views(), tests.sqlstate_of(text)
  to anon, authenticated, service_role;

-- The lists are not vacuous: 16 editor (M2-09 added create_singleton_entry, M5-02 the two by-id reads, media library L1
-- asset_summary, update_asset_text and set_asset_thumbnail, A12 move_entry), 33 worker (M3-06
-- added 3, M3-11 added 2, M3-04 added worker_claim_alert_email, M3-08 added worker_record_pointer_lag,
-- M5-01 added worker_entry_was_delivered, the before-site checks 3)
-- and 10 admin functions (fix/preview-url added admin_set_preview_url, M4-01 added 3); 9 editor views (M3-08 added
-- release_pointer_lag, M2-16 revision_list, media library L1 asset_usage) and the 7 console views.
-- The trash (20261203100000_trash, 119_trash) added 4 editor functions (trash_entry, restore_entry,
-- trash_assets, restore_assets), worker_purge_expired, the two service_role purge functions
-- (purge_entry, purge_assets: service-only like worker_* and admin_*, so the checks below treat
-- purge_* as theirs) and the editor view trash_list.
-- R13 (20261208120000_worker_unreleased_commits, 121) added worker_has_unreleased_commits.
-- The content list's thumbnails (20261213010000_draft_asset_refs, 121) added the editor view draft_asset_refs.
-- The list's contextual column (20261213020000_preview_detail, 125) added save_draft's and admin_migrate_draft's
-- overloads with p_preview_detail and admin_set_preview_detail.
-- The editor invitations (20261215120000, 126) added six invitation_* functions, service_role only like
-- purge_*, and admin_grant_editor and admin_revoke_editor.
-- The publishing architecture's stage 1 (20261220100000 to 20261220102000; 128, 129) added
-- feature_enabled and restore_draft for editors, and worker_feature_enabled,
-- worker_release_snapshot_v2, worker_record_release_changes and worker_settle_release_inputs.
-- Its stage 2a (20261220110000_site_proofs; 130) added the seven worker functions of the sites' proofs.
-- Its stage 4a (20261220130000, 131) added worker_tenants_to_release_v2.
-- Its stage 3a (20261220150000, 132) added nine worker functions of retention by expiry.
-- Its stage 5 (20261220172200 and 20261220172300; 133, 134) added request_redeliver, save_asset_details and
-- restore_asset_details for editors, and worker_commit_redeliver and worker_prove_again.
-- The alert per outage (20261221120000, 137) added worker_sites_last_confirmed.
-- The cleanup (20261227110000_selection_without_audit) added worker_tenants_to_release_v3, and its second part
-- (20261227120000_audit_log_grant, 139) dropped worker_tenants_to_release and worker_tenants_to_release_v2.
-- Stage 6's reads (20261228100000_stage6_reads, 140) added asset_publication, type_order_publication and
-- save_asset_detail_fields for editors.
-- Stage 7's reads (20261228120000_history_reads, 141) added entry_history and tenant_activity.
-- Editor mail (20261229120000_editor_mail, 142) added four editor_mail_* functions, service_role only like
-- invitation_*.
-- The replaced drafts (20261230111000_replaced_drafts, 147) added save_draft_over, take_back_draft and
-- replaced_draft_by_id for editors, worker_delete_expired_replaced_drafts and the view replaced_draft_list.
-- A task that adds an api function or view updates these counts (and 010's 45).
-- Increment 5 of Phase V (20261230100000 and 20261230102000; 143, 145) added entry_uses and search_entries for editors;
-- increment 6 (20261230111000; 147) save_draft_over, take_back_draft and replaced_draft_by_id for editors, the worker's
-- delete of expired copies, and the view replaced_draft_list; and (20261230110000; 146) create_entry_with_draft and
-- confirm_copied for editors, and the view copy_check_list.
-- The friction record (20261230120000_friction, 149) added record_friction for editors and admin_friction.
-- Phase V's increment 7 (20261231100000_asset_names, 150) added register_upload and rename_asset for editors, and the
-- view asset_use_list. Its second release (20261231110000_image_use_alts, 151) added fill_asset_alt for editors, and the
-- view image_use_list.
-- People working together (20270101100000_people, 152) added eight functions for editors, worker_delete_stale_presence, worker_delete_ended_presence_windows, and the
-- views entry_note_list and type_confirmation_list.
-- Timed withdrawal (20270102100000_timed_withdrawal, 153) added schedule_unpublish and unschedule_unpublish for editors,
-- worker_fire_schedules, editor_mail_withdrawals_due (service_role only), and the views entry_schedule_list and scheduled_request_list.
-- Timed publication (20270103100000_timed_publication, 156) added schedule_publish and unschedule_publish for editors, and
-- editor_mail_publications_due (service_role only).
-- The link check (20270103110000_link_check, 155) added worker_begin_link_check, worker_store_links, worker_claim_link and
-- worker_record_link, and the view link_list.
-- „Deila forskoðun“ (20270104100000_shared_preview, 157) added share_preview, update_shared_preview, close_shared_preview and
-- remove_preview_answer for editors, worker_shared_preview, worker_answer_shared_preview, worker_end_shared_previews and
-- editor_mail_answers_due (service_role only), and the views shared_preview_list and preview_answer_list.
-- The share card (20270104110000_share_card, 142 and 155) added the view link_check_days.
-- The photo request (20270105100000_photo_request, 158) added open_photo_request, close_photo_request, claim_photo, finish_photo
-- and decline_photo for editors, seven worker functions, and the views photo_request_list, photo_inbox_list and photo_inbox_counts.
-- The chosen address (20270106100000_chosen_address, 159) added choose_slug for editors.
select is((select count(*)::int from tests.api_functions()), 170, 'api holds 170 functions');
select is((select count(*)::int from tests.api_functions() where name ~ '^(worker|admin)_'), 91,
  '91 of them are worker_* or admin_*');
select is((select count(*)::int from tests.api_views()), 33, 'api holds 33 views');

select tests.seed();
insert into cms.entries (id, tenant_id, type, created_by) values
  (tests.entry('ca01'), tests.tenant('labak'), 'news', tests.persona('editor_labak')),
  (tests.entry('ca02'), tests.tenant('demo'), 'news', tests.persona('editor_demo'));
insert into cms.drafts (entry_id, tenant_id, schema_version, updated_by) values
  (tests.entry('ca01'), tests.tenant('labak'), 1, tests.persona('editor_labak')),
  (tests.entry('ca02'), tests.tenant('demo'), 1, tests.persona('editor_demo'));

-- ---------------------------------------------------------------------------
-- An editor: 42501 on every worker_*, admin_*, purge_*, invitation_* and editor_mail_* function.
select tests.act_as(tests.persona('editor_labak'));
select is_empty($$ select name, tests.sqlstate_of(call) from tests.api_functions()
                   where name ~ '^(worker|admin|purge|invitation|editor_mail)_' and tests.sqlstate_of(call) <> '42501' $$,
  'editor_labak: every worker_*, admin_*, purge_*, invitation_* and editor_mail_* function raises 42501');
-- The same, named, for the functions that matter most.
select throws_ok($$ select * from api.worker_claim_requests(1) $$, '42501', null,
  'editor_labak cannot claim requests');
select throws_ok($$ select api.worker_commit_publish(gen_random_uuid(), 1, 1, 'T', null) $$, '42501', null,
  'editor_labak cannot commit');
select throws_ok($$ select api.worker_claim_request(gen_random_uuid()) $$, '42501', null,
  'editor_labak cannot claim a request by id');
select throws_ok($$ select api.worker_record_alert(tests.tenant('labak'), 'probe', null) $$, '42501', null,
  'editor_labak cannot record an alert');
select throws_ok($$ select * from api.worker_sites(tests.tenant('labak')) $$, '42501', null,
  'editor_labak cannot read site secrets');
select throws_ok($$ select api.admin_create_site(tests.tenant('labak'), 'http://x', 'http://x/r', null, 'x') $$, '42501', null,
  'editor_labak cannot create a site');
select throws_ok($$ select * from api.worker_preview_sites(tests.tenant('labak')) $$, '42501', null,
  'editor_labak cannot read preview secrets (M3-10)');
select throws_ok($$ select api.admin_set_preview_secret(gen_random_uuid(), 'x') $$, '42501', null,
  'editor_labak cannot set a preview secret (M3-10)');
select throws_ok($$ select api.admin_set_preview_url(gen_random_uuid(), 'https://evil.example') $$, '42501', null,
  'editor_labak cannot set a preview URL (fix/preview-url)');
select throws_ok($$ select api.worker_preview_tenant('labak') $$, '42501', null,
  'editor_labak cannot look up a tenant for preview (M3-11)');
select throws_ok($$ select api.worker_preview_draft(tests.tenant('labak'), tests.entry('ca01')) $$, '42501', null,
  'editor_labak cannot read a draft through the preview function (M3-11)');
select throws_ok($$ select api.admin_add_membership(tests.tenant('demo'), tests.persona('editor_labak')) $$, '42501', null,
  'editor_labak cannot add itself to another tenant');
select throws_ok($$ select api.admin_create_tenant('ny', 'Ný') $$, '42501', null, 'editor_labak cannot create a tenant');

-- A platform admin at aal2 is an authenticated user too: no worker or admin functions.
select tests.act_as(tests.persona('platform_admin'), 'aal2');
select is_empty($$ select name from tests.api_functions()
                   where name ~ '^(worker|admin|purge|invitation|editor_mail)_' and tests.sqlstate_of(call) <> '42501' $$,
  'platform_admin at aal2: every worker_*, admin_*, purge_*, invitation_* and editor_mail_* function raises 42501');

-- An editor cannot move a row to another tenant (§4.5 column grants).
select tests.act_as(tests.persona('editor_labak'));
select throws_ok($$ update cms.entries set tenant_id = tests.tenant('demo') where id = tests.entry('ca01') $$,
  '42501', null, 'editor updating entries.tenant_id: 42501');
select throws_ok($$ update cms.drafts set tenant_id = tests.tenant('demo') where entry_id = tests.entry('ca01') $$,
  '42501', null, 'editor updating drafts.tenant_id: 42501');
-- An editor cannot publish another tenant's entry: the tenant comes from the
-- row, which RLS hides (§4.5, §4.6).
select throws_ok($$ select api.request_publish(tests.entry('ca02'), 1) $$, 'P0001', 'not_found',
  'editor_labak calling request_publish on a demo entry: not_found');
select throws_ok($$ select api.request_unpublish(tests.entry('ca02')) $$, 'P0001', 'not_found',
  'editor_labak calling request_unpublish on a demo entry: not_found');
select tests.act_as_owner();
select is((select count(*)::int from cms.publish_requests), 0, 'no request was created');

-- ---------------------------------------------------------------------------
-- anon: 42501 on every api function and view.
select tests.act_as_anon();
select is_empty($$ select name, tests.sqlstate_of(call) from tests.api_functions()
                   where tests.sqlstate_of(call) <> '42501' $$,
  'anon: every api function raises 42501');
select is_empty($$ select name, tests.sqlstate_of(query) from tests.api_views()
                   where tests.sqlstate_of(query) <> '42501' $$,
  'anon: every api view raises 42501');
select throws_ok($$ select api.request_publish(gen_random_uuid(), 1) $$, '42501', null,
  'anon cannot request publication');
select throws_ok($$ select * from api.worker_claim_requests(1) $$, '42501', null, 'anon cannot claim requests');
select throws_ok($$ select * from api.worker_sites(tests.tenant('labak')) $$, '42501', null, 'anon cannot read site secrets');
select throws_ok($$ select * from api.worker_preview_sites(tests.tenant('labak')) $$, '42501', null, 'anon cannot read preview secrets (M3-10)');
select throws_ok($$ select api.worker_preview_tenant('labak') $$, '42501', null, 'anon cannot look up a tenant for preview (M3-11)');
select throws_ok($$ select api.worker_preview_draft(tests.tenant('labak'), tests.entry('ca01')) $$, '42501', null,
  'anon cannot read a draft through the preview function (M3-11)');

-- ---------------------------------------------------------------------------
-- service_role is the worker, not an editor: no editor function (they rely on
-- auth.uid() and RLS, which the secret key would bypass).
select tests.act_as_service();
select is_empty($$ select name from tests.api_functions()
                   where name !~ '^(worker|admin|purge|invitation|editor_mail)_' and tests.sqlstate_of(call) <> '42501' $$,
  'service_role: every editor function raises 42501');
select is_empty($$ select name from tests.api_views() where tests.sqlstate_of(query) <> '42501' $$,
  'service_role: every editor view raises 42501');
select tests.act_as_owner();
select is((select count(*)::int from cms.tenants), 2, 'no refused call created a tenant');

select * from finish();
rollback;
