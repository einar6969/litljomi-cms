import { beforeEach, describe, expect, it, vi } from 'vitest';
import { judgeDraft } from '../draft';

// The marks of an unfinished draft reach nothing but its preview (architecture §7.5): the same draft,
// given to the code that publishes and to the release build, is refused as it always was, and no mark is
// in anything either of them sends to the database or writes to Storage. (That neither may import what
// makes the marks is eslint.config.mjs's, tested in tools/checks.)

const calls: { fn: string; args: unknown }[] = [];
let answers: Record<string, (args: Record<string, unknown>) => unknown> = {};
const client = {
  rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    if (!answers[fn]) throw new Error(`unexpected rpc ${fn}`);
    return { data: answers[fn](args) ?? null, error: null };
  },
};
vi.mock('../../admin-client', () => ({ createAdminClient: () => client }));
vi.mock('../../worker/alerts', () => ({ alert: async () => {} }));
const { buildRelease } = await import('../../worker/build-release');
const { processRequestById } = await import('../../worker/process-request');

const TENANT = '00000000-0000-4000-8000-00000000a002';
const ENTRY = '0b5d4c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e';
const WHOLE = '1c6e5d2f-3a4b-4c5d-9e8f-0a1b2c3d4e5f';
const RELEASE = '00000000-0000-4000-8000-0000000000c1';
/** An event with no title and an empty line among its photos. */
const UNFINISHED = { startDate: '2026-12-01', program: { gallery: [{ _key: 'a', value: null }] } };
const MARK = 'Vantar';

beforeEach(() => {
  calls.length = 0;
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
});

describe('an unfinished draft that can be previewed', () => {
  it('is marked in its preview', () => {
    const entry = { id: ENTRY, type: 'event', slug: 'x', archived: false, first_published_at: null, last_published_at: null };
    const judged = judgeDraft('demo', { entry, draft: { data: UNFINISHED, version: 2, schema_version: 1 }, assets: [] }, null);
    expect(judged.ok && JSON.stringify(judged.data).split(MARK).length - 1).toBe(2);
    // What was read is as it was.
    expect(UNFINISHED).toEqual({ startDate: '2026-12-01', program: { gallery: [{ _key: 'a', value: null }] } });
  });

  it('is still refused by the publish, which commits nothing', async () => {
    const request = { id: 'r1', tenant_id: TENANT, entry_id: ENTRY, action: 'publish', draft_version: 2, status: 'validating', attempts: 1 };
    answers = {
      worker_claim_request: () => request,
      worker_read_request: () => ({
        request,
        entry: { id: ENTRY, tenant_id: TENANT, type: 'event', slug: 'x' },
        tenant: { id: TENANT, slug: 'demo', status: 'active' },
        draft: { data: UNFINISHED, version: 2, schema_version: 1 },
        refs: [],
      }),
      worker_reject_request: () => null,
    };
    const outcome = await processRequestById('r1');
    expect(outcome).toMatchObject({ status: 'failed_validation', errors: { code: 'invalid_data', issues: [{ path: ['title'] }, { path: ['program', 'gallery', 0, 'value'] }] } });
    expect(calls.map((c) => c.fn)).not.toContain('worker_commit_publish');
    expect(JSON.stringify(calls)).not.toContain(MARK);
  });

  it('is left out of a release, were it ever in one', async () => {
    const entryOf = (id: string, data: unknown, title: string | null) => ({
      entry_id: id, type: 'event', slug: `s-${id.slice(0, 4)}`, revision_id: id.replace(/^./, 'f'), schema_version: 1, data, title, sort_at: null,
      first_published_at: '2026-11-01T10:00:00+00:00', last_published_at: '2026-11-02T10:00:00+00:00', refs: [],
    });
    const release = { id: RELEASE, tenant_id: TENANT, number: 1, status: 'building' };
    answers = {
      worker_begin_release: () => release,
      worker_previous_release: () => ({ id: null, number: null, bundle_path: null }),
      worker_release_snapshot_v2: () => ({
        release,
        tenant: { id: TENANT, slug: 'demo' },
        entries: [entryOf(ENTRY, UNFINISHED, null), entryOf(WHOLE, { title: 'Heil', startDate: '2026-12-01' }, 'Heil')],
        assets: [],
        requests: [{ id: 'r1', entry_id: ENTRY, action: 'publish', revision_id: 'x' }],
      }),
      worker_pointer_check: () => [{ building: true, latest_delivered: null }],
      worker_finish_release: () => null,
      worker_record_release_media: () => [],
      worker_record_release_changes: (args) => (args.p_changes as unknown[]).length,
      worker_settle_release_inputs: () => null,
    };
    const written = new Map<string, Uint8Array>();
    const storage = {
      upload: async (bucket: string, path: string, body: Uint8Array) => void written.set(`${bucket}/${path}`, body),
      download: async (bucket: string, path: string) => {
        const body = written.get(`${bucket}/${path}`);
        if (!body) throw new Error(`not found: ${bucket}/${path}`);
        return body;
      },
    };
    const result = await buildRelease(TENANT, { storage });
    expect(result.status).toBe('delivered');
    const text = [...written].map(([key, body]) => `${key} ${new TextDecoder().decode(body)}`).join('\n');
    expect(text).toContain('Heil');
    expect(text).not.toContain(ENTRY);
    expect(JSON.stringify(calls) + text).not.toContain(MARK);
  });
});
