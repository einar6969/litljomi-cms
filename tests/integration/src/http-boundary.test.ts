// The Data API boundary over real HTTP (spec §4.2, §4.5, §4.6, §8.1, §11.1;
// plan Task 12, gates A1, A2 and A3; decision 1). Every request goes through
// the local stack's gateway with a real session, the publishable key or the
// secret key, never through a database connection, except where a test reads
// the result back as the owner.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonClient, authHeaders, editorClient, secretClient } from './clients.ts';
import { env } from './env.ts';
import { PERSONAS, TENANT, type PersonaName } from './fixtures.ts';
import { closeAll, countDraftRefs, ownerQuery } from './sql.ts';

const registerAsset = async (persona: PersonaName, tenantId: string, assetId = randomUUID()) => {
  const c = await editorClient(persona);
  const { data, error } = await c.schema('api').rpc('register_asset', {
    p_asset_id: assetId,
    p_tenant_id: tenantId,
    p_original_path: `${tenantId}/${assetId}/a.jpg`,
    p_filename: 'a.jpg',
    p_mime: 'image/jpeg',
    p_bytes: 1024,
    p_width: 10,
    p_height: 10,
    p_sha256: 'a'.repeat(64),
  });
  expect(error).toBeNull();
  expect(data).toBe(assetId);
  return assetId;
};

afterAll(closeAll);

describe('A1: cms, private and public are not reachable over the Data API', () => {
  // The plan's Task 12 test, kept by name; the it.each below generalises it.
  it('A1: cms tables are not reachable over REST', async () => {
    const c = await editorClient('editor_labak');
    // The cast only satisfies the client's types; the request names schema cms.
    const { error } = await c.schema('cms' as 'api').from('entries').select('*');
    expect(error?.code).toBe('PGRST106'); // schema not exposed
  });

  it.each(['cms', 'private', 'public'])('A1: schema %s is refused for anon, an editor and the secret key', async (schema) => {
    for (const client of [anonClient(), await editorClient('editor_labak'), secretClient()]) {
      const tables = await client.schema(schema as 'api').from('entries').select('*');
      expect(tables.error?.code).toBe('PGRST106');
      const rpc = await client.schema(schema as 'api').rpc('extract_refs', { p_data: {} });
      expect(rpc.error?.code).toBe('PGRST106');
    }
  });

  it('A1: the raw Accept-Profile and Content-Profile headers cannot select cms', async () => {
    const read = await fetch(`${env.apiUrl}/rest/v1/entries?select=*`, {
      headers: { ...(await authHeaders('editor_labak')), 'accept-profile': 'cms' },
    });
    expect(read.status).toBe(406);
    expect((await read.json()).code).toBe('PGRST106');
    const write = await fetch(`${env.apiUrl}/rest/v1/entries`, {
      method: 'POST',
      headers: { ...(await authHeaders('editor_labak')), 'content-profile': 'cms', 'content-type': 'application/json' },
      body: JSON.stringify({ tenant_id: TENANT.labak, type: 'news' }),
    });
    expect(write.status).toBe(406);
    expect((await write.json()).code).toBe('PGRST106');
  });

  it('A1: the api schema has no cms tables of its own name', async () => {
    const c = await editorClient('editor_labak');
    const { error } = await c.schema('api').from('entries').select('*');
    expect(error?.code).toBe('PGRST205'); // relation not found in the schema cache
  });

  it('A1: the searchable text of the drafts is reached by no path of the Data API (§4.5)', async () => {
    for (const client of [anonClient(), await editorClient('editor_labak'), secretClient()]) {
      expect((await client.schema('api').from('draft_text').select('*')).error).not.toBeNull();
      expect((await client.schema('cms' as 'api').from('draft_text').select('*')).error?.code).toBe('PGRST106');
      expect((await client.schema('private' as 'api').rpc('extract_text', { p_data: {} })).error?.code).toBe('PGRST106');
    }
    // Nor beside a view that is: no relation leads to it.
    const embedded = await (await editorClient('editor_labak')).schema('api').from('entry_list').select('id, draft_text(body)').limit(1);
    expect(embedded.error?.code).toBe('PGRST200');
  });

  it('A1: the friction record is reached by no path of the Data API but its two functions (SV-10, §4.5)', async () => {
    const editor = await editorClient('editor_labak');
    for (const client of [anonClient(), editor, secretClient()]) {
      expect((await client.schema('api').from('friction_counts').select('*')).error?.code).toBe('PGRST205');
      expect((await client.schema('cms' as 'api').from('friction_counts').select('*')).error?.code).toBe('PGRST106');
      const write = await client.schema('cms' as 'api').from('friction_counts').insert({ day: '2026-12-30', kind: 'page_error', reason: 'page', count: 1 });
      expect(write.error?.code).toBe('PGRST106');
    }
    const record = (client: typeof editor, p_reason: string) => client.schema('api').rpc('record_friction', { p_kind: 'search_empty', p_reason });
    // The writer is an editor's and answers nothing; the reader is the operator's.
    const today = async () => {
      const { data, error } = await secretClient().schema('api').rpc('admin_friction', { p_since: '2026-01-01' });
      expect(error).toBeNull();
      return (data as { kind: string; count: number }[]).filter((r) => r.kind === 'search_empty').reduce((n, r) => n + r.count, 0);
    };
    const before = await today();
    const written = await record(editor, 'none');
    expect(written.error).toBeNull();
    expect(written.data).toBeNull();
    expect((await record(await editorClient('editor_demo'), 'none')).error).toBeNull();
    expect(await today()).toBe(before + 2);
    // Any other word is refused, and so is everyone who edits nothing.
    expect((await record(editor, 'jól')).error?.code).toBe('23514');
    for (const client of [anonClient(), secretClient(), await editorClient('outsider')]) expect((await record(client, 'none')).error?.code).toBe('42501');
    for (const client of [anonClient(), editor]) expect((await client.schema('api').rpc('admin_friction', { p_since: '2026-01-01' })).error?.code).toBe('42501');
    expect(await today()).toBe(before + 2);
  });

  it('A1: GraphQL endpoint is unavailable', async () => {
    for (const headers of [await authHeaders('editor_labak'), await authHeaders('anon')]) {
      const res = await fetch(`${env.apiUrl}/graphql/v1`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: '{"query":"{__typename}"}',
      });
      expect(res.ok).toBe(false);
    }
  });
});

describe('A2: invoker api functions write cms under RLS and column grants', () => {
  let assetId: string;
  beforeAll(async () => {
    assetId = await registerAsset('editor_labak', TENANT.labak);
  });

  it('A2: create_entry and save_draft work over REST, and refs are written by trigger', async () => {
    const c = await editorClient('editor_labak');
    const { data: id, error: createError } = await c.schema('api').rpc('create_entry', {
      p_tenant_id: TENANT.labak,
      p_type: 'news',
    });
    expect(createError).toBeNull();
    const { data: v, error: saveError } = await c.schema('api').rpc('save_draft', {
      p_entry_id: id,
      p_expected_version: 1,
      p_data: { image: { _ref: assetId, _kind: 'asset', alt: 'x' } },
      p_schema_version: 1,
      p_title: 'T',
      p_sort_at: null,
    });
    expect(saveError).toBeNull();
    expect(v).toBe(2);
    expect(await countDraftRefs(id)).toBe(1);
  });

  it('A2: the actor triggers record the caller, whatever the payload says', async () => {
    const c = await editorClient('editor_labak');
    const { data: id } = await c.schema('api').rpc('create_entry', { p_tenant_id: TENANT.labak, p_type: 'news' });
    const rows = await ownerQuery<{ created_by: string; updated_by: string; actions: string[] }>(
      `select e.created_by, d.updated_by,
              (select array_agg(a.action order by a.at) from cms.audit_log a where a.target_id = e.id) as actions
       from cms.entries e join cms.drafts d on d.entry_id = e.id where e.id = $1`,
      [id],
    );
    expect(rows[0]).toMatchObject({ created_by: PERSONAS.editor_labak.id, updated_by: PERSONAS.editor_labak.id });
    expect(rows[0]?.actions).toContain('entry.created');
  });

  it('A2: the api views show the caller its own tenant only', async () => {
    const labak = await (await editorClient('editor_labak')).schema('api').from('entry_list').select('tenant_id');
    expect(labak.error).toBeNull();
    expect(new Set(labak.data?.map((r) => r.tenant_id))).toEqual(new Set([TENANT.labak]));
    const demo = await (await editorClient('editor_demo')).schema('api').from('my_tenants').select('id');
    expect(demo.data?.map((r) => r.id)).toEqual([TENANT.demo]);
  });

  it('A2: an editor of another tenant, an outsider and a revoked member are refused', async () => {
    const c = await editorClient('editor_labak');
    const { data: id } = await c.schema('api').rpc('create_entry', { p_tenant_id: TENANT.labak, p_type: 'news' });
    for (const persona of ['editor_demo', 'outsider', 'revoked'] as const) {
      const other = await editorClient(persona);
      const save = await other.schema('api').rpc('save_draft', {
        p_entry_id: id, p_expected_version: 1, p_data: { title: 'x' }, p_schema_version: 1, p_title: 'x', p_sort_at: null,
      });
      expect(save.error).toMatchObject({ code: 'P0001', message: 'not_found' });
      const create = await other.schema('api').rpc('create_entry', { p_tenant_id: TENANT.labak, p_type: 'news' });
      expect(create.error).toMatchObject({ code: 'P0001', message: 'not_found' });
    }
    expect((await ownerQuery<{ version: number }>('select version from cms.drafts where entry_id = $1', [id]))[0]?.version).toBe(1);
  });

  it('A2: a reference to another tenant\'s asset fails the write', async () => {
    const demoAsset = await registerAsset('editor_demo', TENANT.demo);
    const c = await editorClient('editor_labak');
    const { data: id } = await c.schema('api').rpc('create_entry', { p_tenant_id: TENANT.labak, p_type: 'news' });
    const { error } = await c.schema('api').rpc('save_draft', {
      p_entry_id: id, p_expected_version: 1, p_data: { image: { _ref: demoAsset, _kind: 'asset' } },
      p_schema_version: 1, p_title: 'T', p_sort_at: null,
    });
    expect(error?.code).toBe('23503'); // the composite foreign key (tenant_id, target_asset_id)
    expect(await countDraftRefs(id)).toBe(0);
    expect((await ownerQuery<{ version: number }>('select version from cms.drafts where entry_id = $1', [id]))[0]?.version).toBe(1);
  });

  it('A2: anon cannot call editor functions or read the views', async () => {
    const a = anonClient();
    expect((await a.schema('api').rpc('create_entry', { p_tenant_id: TENANT.labak, p_type: 'news' })).error?.code).toBe('42501');
    expect((await a.schema('api').from('entry_list').select('*')).error?.code).toBe('42501');
  });
});

describe('A3: worker and admin functions are for the secret key only', () => {
  it('A3: worker functions refuse editors and accept the secret key', async () => {
    const e = await editorClient('editor_labak');
    expect((await e.schema('api').rpc('worker_claim_requests', { p_limit: 1 })).error?.code).toBe('42501');
    expect((await secretClient().schema('api').rpc('worker_claim_requests', { p_limit: 1 })).error).toBeNull();
  });

  it.each([
    ['worker_claim_requests', { p_limit: 1 }],
    ['worker_read_request', { p_request_id: randomUUID() }],
    ['worker_commit_publish', { p_request_id: randomUUID(), p_validated_draft_version: 1, p_validated_schema_version: 1, p_title: 'T', p_sort_at: null }],
    ['worker_commit_unpublish', { p_request_id: randomUUID() }],
    ['worker_reject_request', { p_request_id: randomUUID(), p_status: 'failed', p_error: {} }],
    ['worker_begin_release', { p_tenant_id: TENANT.labak }],
    ['worker_release_snapshot', { p_release_id: randomUUID() }],
    ['worker_finish_release', { p_release_id: randomUUID(), p_status: 'failed', p_bundle_path: null, p_error: {}, p_request_ids: [], p_public_assets: [] }],
    ['worker_previous_release', { p_tenant_id: TENANT.labak }],
    ['worker_sites', { p_tenant_id: TENANT.labak }],
    ['worker_record_delivery', { p_release_id: randomUUID(), p_site_id: randomUUID(), p_notify_status: 'sent', p_live_status: 'pending', p_error: null, p_now: new Date().toISOString() }],
    // M3-02.
    ['worker_next_attempt_at', { p_first_failed_at: new Date().toISOString(), p_attempts: 1, p_now: new Date().toISOString() }],
    ['worker_release_retry', { p_release_id: randomUUID() }],
    ['worker_deliveries_to_retry', { p_now: new Date().toISOString() }],
    // R13.
    ['worker_has_unreleased_commits', { p_tenant_id: TENANT.labak }],
    // Decision 107, stage 1: the switches and the release record.
    ['worker_feature_enabled', { p_feature: 'send_again', p_tenant_id: TENANT.labak }],
    ['worker_release_snapshot_v2', { p_release_id: randomUUID() }],
    ['worker_record_release_changes', { p_release_id: randomUUID(), p_changes: [] }],
    ['worker_settle_release_inputs', { p_release_id: randomUUID() }],
    // The sweep's selection of tenants (Task 21, M3-02, decision 107's stage 4a and its cleanup).
    ['worker_tenants_to_release_v3', { p_now: new Date().toISOString(), p_quiet: '30 seconds', p_max_wait: '120 seconds', p_min_interval: '60 seconds' }],
    // Its stage 2a: what each site was shown to hold.
    ['worker_open_proofs', { p_release_id: randomUUID(), p_absent: [], p_orders: [] }],
    ['worker_releases_to_open', { p_now: new Date().toISOString() }],
    ['worker_claim_proofs', { p_now: new Date().toISOString() }],
    ['worker_record_proof', { p_site_id: randomUUID(), p_entry_id: randomUUID(), p_claimed_at: new Date().toISOString(), p_release_id: randomUUID(), p_content_hash: 'h', p_outcome: 'confirmed', p_error: null, p_now: new Date().toISOString() }],
    ['worker_record_order_proof', { p_site_id: randomUUID(), p_type: 't', p_claimed_at: new Date().toISOString(), p_release_id: randomUUID(), p_outcome: 'confirmed', p_error: null, p_now: new Date().toISOString() }],
    ['worker_record_second_look', { p_site_id: randomUUID(), p_entry_id: randomUUID(), p_claimed_at: new Date().toISOString(), p_release_id: randomUUID(), p_content_hash: 'h', p_outcome: 'confirmed', p_error: null, p_now: new Date().toISOString() }],
    ['worker_record_delivery_proofs', { p_release_id: randomUUID(), p_site_id: randomUUID(), p_results: [], p_now: new Date().toISOString() }],
    // Decision 107, stage 5: send again.
    ['worker_commit_redeliver', { p_request_id: randomUUID() }],
    ['worker_prove_again', { p_release_id: randomUUID() }],
    ['admin_create_tenant', { p_slug: 'x-a3', p_name: 'x' }],
    ['admin_create_site', { p_tenant_id: TENANT.labak, p_base_url: 'http://x', p_revalidate_url: 'http://x', p_preview_url: null, p_webhook_secret: 's' }],
    ['admin_add_membership', { p_tenant_id: TENANT.labak, p_user_id: PERSONAS.outsider.id }],
    // M4-01.
    ['admin_set_webhook_secret', { p_site_id: randomUUID(), p_webhook_secret: 'x'.repeat(32) }],
    ['admin_set_tenant_status', { p_tenant_id: TENANT.labak, p_status: 'suspended' }],
    ['admin_remove_membership', { p_tenant_id: TENANT.labak, p_user_id: PERSONAS.editor_labak.id }],
    ['admin_revoke_editor', { p_tenant_id: TENANT.labak, p_user_id: PERSONAS.editor_labak.id, p_email: PERSONAS.editor_labak.email }],
  ] as const)('A3: %s is refused for anon and every editor persona (42501)', async (fn, args) => {
    for (const persona of ['anon', 'editor_labak', 'editor_demo', 'outsider', 'revoked', 'platform_admin'] as const) {
      const c = persona === 'anon' ? anonClient() : await editorClient(persona);
      const { error } = await c.schema('api').rpc(fn, args);
      expect(error?.code, `${fn} as ${persona}`).toBe('42501');
    }
  });

  it('A3: the secret key reaches the worker read functions', async () => {
    const s = secretClient().schema('api');
    expect((await s.rpc('worker_previous_release', { p_tenant_id: TENANT.labak })).error).toBeNull();
    // R13: the follow-on build's question, a boolean either way.
    expect(typeof (await s.rpc('worker_has_unreleased_commits', { p_tenant_id: TENANT.labak })).data).toBe('boolean');
    const sites = await s.rpc('worker_sites', { p_tenant_id: TENANT.demo });
    expect(sites.error).toBeNull();
    expect(sites.data?.length).toBeGreaterThan(0);
  });

  it('A3: the secret key is refused the editor functions (no EXECUTE for service_role)', async () => {
    const { error } = await secretClient().schema('api').rpc('create_entry', { p_tenant_id: TENANT.labak, p_type: 'news' });
    expect(error?.code).toBe('42501');
  });

  // Decision 107, stage 1. A switch is the database owner's to write: the Data API reaches the
  // table through no function, and the two questions answer off while no row exists.
  it('A3: the switches are asked, never written, over the Data API; each role has its own question', async () => {
    const e = (await editorClient('editor_labak')).schema('api');
    const s = secretClient().schema('api');
    expect((await e.rpc('feature_enabled', { p_feature: 'send_again', p_tenant_id: TENANT.labak })).data).toBe(false);
    expect((await s.rpc('worker_feature_enabled', { p_feature: 'send_again', p_tenant_id: TENANT.labak })).data).toBe(false);
    expect((await s.rpc('feature_enabled', { p_feature: 'send_again', p_tenant_id: TENANT.labak })).error?.code).toBe('42501');
    expect((await anonClient().schema('api').rpc('feature_enabled', { p_feature: 'send_again', p_tenant_id: TENANT.labak })).error?.code).toBe('42501');
    // cms is not exposed: no role reaches the table itself, to read or to write.
    for (const c of [await editorClient('editor_labak'), secretClient()]) {
      const direct = await c.schema('cms' as 'api').from('feature_switches').insert({ feature: 'send_again', tenant_id: TENANT.labak });
      expect(direct.error).not.toBeNull();
    }
    expect(await ownerQuery('select 1 from cms.feature_switches')).toEqual([]);
  });

  // Decision 107, stage 5. No switch has a row, so both are refused for everyone: the functions are
  // there to call, and the refusal is the database's.
  it('A3: send again and the undo of a file’s details are refused over the Data API while their switches are off', async () => {
    const file = await registerAsset('editor_labak', TENANT.labak);
    const c = (await editorClient('editor_labak')).schema('api');
    const { data: entry } = await c.rpc('create_entry', { p_tenant_id: TENANT.labak, p_type: 'news' });
    const details = { p_asset_id: file, p_focal_x: 0.1, p_focal_y: 0.1, p_default_alt: 'x', p_caption: 'x', p_credit: 'x' };
    const calls = [
      ['request_redeliver', { p_entry_id: entry, p_expected_draft_version: 1 }],
      ['restore_asset_details', { ...details, p_expected_version: 1 }],
    ] as const;
    const refusals = async () => {
      for (const [fn, args] of calls) {
        for (const [persona, refusal] of [['editor_labak', 'feature_off'], ['editor_demo', 'not_found'], ['outsider', 'not_found'], ['revoked', 'not_found'], ['platform_admin', 'not_found']] as const) {
          const { error } = await (await editorClient(persona)).schema('api').rpc(fn, args);
          expect([error?.code, error?.message], `${fn} as ${persona}`).toEqual(['P0001', refusal]);
        }
        for (const other of [anonClient(), secretClient()]) expect((await other.schema('api').rpc(fn, args)).error?.code, fn).toBe('42501');
      }
    };
    await refusals();
    // Another tenant's rows change nothing.
    await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) select f, $1 from unnest(array['send_again', 'asset_undo']) f`, [TENANT.demo]);
    try {
      await refusals();
    } finally {
      await ownerQuery('delete from cms.feature_switches');
    }
    expect(await ownerQuery('select 1 from cms.publish_requests where entry_id = $1', [entry])).toEqual([]);
    expect(await ownerQuery('select details_version, caption from cms.assets where id = $1', [file])).toEqual([{ details_version: 1, caption: null }]);
    // The save beside them is no new power: it is the two of today in one, with the version it reached.
    expect((await c.rpc('save_asset_details', details)).data).toBe(2);
    expect((await (await editorClient('editor_demo')).schema('api').rpc('save_asset_details', details)).error?.message).toBe('not_found');
    for (const other of [anonClient(), secretClient()]) expect((await other.schema('api').rpc('save_asset_details', details)).error?.code).toBe('42501');
  });

  it('A3: restore_draft is the editor’s only: the secret key and anon are refused', async () => {
    const args = {
      p_entry_id: randomUUID(), p_revision_id: randomUUID(), p_expected_version: 1, p_data: {}, p_schema_version: 1,
      p_title: null, p_sort_at: null, p_preview_detail: null,
    };
    expect((await secretClient().schema('api').rpc('restore_draft', args)).error?.code).toBe('42501');
    expect((await anonClient().schema('api').rpc('restore_draft', args)).error?.code).toBe('42501');
    const { error } = await (await editorClient('editor_labak')).schema('api').rpc('restore_draft', args);
    expect([error?.code, error?.message]).toEqual(['P0001', 'not_found']);
  });

  // Decision 113.7 (20261230111000_replaced_drafts): the copies are documents.
  it('A3: a replaced draft is read and taken back by its tenant’s editors alone, one at a time, and the list never carries it', async () => {
    const c = (await editorClient('editor_labak')).schema('api');
    const { data: entry } = await c.rpc('create_entry', { p_tenant_id: TENANT.labak, p_type: 'news' });
    const save = (version: number, title: string) => ({ p_entry_id: entry, p_expected_version: version, p_data: { title }, p_schema_version: 1, p_title: title, p_sort_at: null, p_preview_detail: null });
    expect((await c.rpc('save_draft', save(1, 'Leyndarmál'))).data).toBe(2);
    expect((await c.rpc('save_draft_over', save(2, 'Mitt'))).data).toBe(3);
    const { data: list } = await c.from('replaced_draft_list').select('*').eq('entry_id', entry);
    expect(list).toHaveLength(1);
    expect(Object.keys(list![0]!)).not.toContain('data');
    expect((await c.from('replaced_draft_list').select('data').eq('entry_id', entry)).error?.code).toBe('42703');
    const id = list![0]!.id as string;
    expect((await c.rpc('replaced_draft_by_id', { p_id: id })).data).toMatchObject({ id, entry_id: entry, reason: 'conflict', data: { title: 'Leyndarmál' } });

    const takeBack = { ...save(3, 'x'), p_replaced_id: id };
    for (const persona of ['editor_demo', 'outsider', 'revoked', 'platform_admin'] as const) {
      const other = (await editorClient(persona)).schema('api');
      expect((await other.from('replaced_draft_list').select('id').eq('entry_id', entry)).data, persona).toEqual([]);
      expect(await other.rpc('replaced_draft_by_id', { p_id: id }), persona).toMatchObject({ data: null, error: null });
      expect((await other.rpc('take_back_draft', takeBack)).error?.message, persona).toBe('not_found');
      expect((await other.rpc('save_draft_over', save(3, 'x'))).error?.message, persona).toBe('not_found');
    }
    for (const other of [anonClient(), secretClient()]) {
      expect((await other.schema('api').from('replaced_draft_list').select('id')).error?.code).toBe('42501');
      for (const [fn, args] of [['replaced_draft_by_id', { p_id: id }], ['take_back_draft', takeBack], ['save_draft_over', save(3, 'x')]] as const) {
        expect((await other.schema('api').rpc(fn, args)).error?.code, fn).toBe('42501');
      }
    }
    expect((await c.rpc('worker_delete_expired_replaced_drafts', { p_now: '2999-01-01', p_limit: 100 })).error?.code).toBe('42501');
    // The declaration is a setting of the transaction, and nothing an editor calls sets it as they like.
    expect((await c.rpc('set_config', { setting_name: 'cms.draft_write', new_value: 'edit', is_local: false })).error?.code).toBe('PGRST202');
    expect((await c.rpc('take_back_draft', takeBack)).data).toBe(4);
  });
});

// Architecture §8.3 (R20): deleting an auth user who holds memberships through
// the Auth admin API fails. Since 20261212100000 the foreign key itself refuses
// it (23503, no action). Before, it cascaded, and the delete failed only because
// the memberships audit trigger ran as supabase_auth_admin without USAGE on cms
// (observed 2026-11-02, Task 10 deferred Minor); an owner's SQL delete went
// through. The owner's path is in supabase/tests/database/123_membership_user_fk.
// Removing the memberships first, then the user, works.
describe('Auth admin user deletion with memberships (§8.3, R20)', () => {
  it('deleting a user who holds a membership fails closed; after the membership is removed it succeeds', async () => {
    const s = secretClient();
    const email = `delete-${randomUUID()}@test.local`;
    const created = await s.auth.admin.createUser({ email, email_confirm: true });
    expect(created.error).toBeNull();
    const userId = created.data.user!.id;
    expect((await s.schema('api').rpc('admin_add_membership', { p_tenant_id: TENANT.labak, p_user_id: userId })).error).toBeNull();

    const refused = await s.auth.admin.deleteUser(userId);
    expect(refused.error).toMatchObject({ status: 500, message: 'Database error deleting user' });
    expect(await ownerQuery('select 1 from auth.users where id = $1', [userId])).toHaveLength(1);
    expect(await ownerQuery('select 1 from cms.memberships where user_id = $1', [userId])).toHaveLength(1);

    // As an operator would: remove the membership first (audited), then the user.
    await ownerQuery('delete from cms.memberships where user_id = $1', [userId]);
    const deleted = await s.auth.admin.deleteUser(userId);
    expect(deleted.error).toBeNull();
    expect(await ownerQuery('select 1 from auth.users where id = $1', [userId])).toEqual([]);
    const audit = await ownerQuery<{ action: string; actor_id: string | null; tenant_id: string }>(
      `select action, actor_id, tenant_id from cms.audit_log
       where target_type = 'membership' and target_id = $1 order by at, id`,
      [userId],
    );
    expect(audit).toEqual([
      { action: 'system.membership.added', actor_id: null, tenant_id: TENANT.labak },
      { action: 'system.membership.removed', actor_id: null, tenant_id: TENANT.labak },
    ]);
  });
});
