// Automatic releases against the local stack (decision 107; migration 20261220130000_auto_releases;
// spec §7.1; docs/plans/publishing-architecture.md, section 3.5, stage 4a): what the sweep's
// selection lists before and after real builds, with the switch `shared_releases` on for the demo
// tenant alone. The clock's rules are in the database suite (131_auto_releases); here the editor
// saves over the Data API, the worker builds, and the selection is asked as the sweep asks it.
//
// The demo tenant keeps whatever earlier files left, and a move they made may still count for the
// old rule. So every question is whether v2 lists demo for shared state: v2 lists it and the
// selection before it does not.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { editorClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { TENANT } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, ownerQuery, withTx } from '../../../../../../tests/integration/src/sql.ts';
import { createAdminClient } from '../../admin-client';
import { buildRelease, supabaseReleaseStorage, type BuildResult, type ReleaseStorage } from '../build-release';
import { processRequestById } from '../process-request';
import { callRpc } from '../rpc';
import { SHARED_STATE_MAX_WAIT_SECONDS, SHARED_STATE_MIN_INTERVAL_SECONDS, SHARED_STATE_QUIET_SECONDS } from '../sweep';
import { TEST_JPEG, TEST_JPEG_METADATA } from './test-image';

let demo: SupabaseClient;
const created: string[] = [];
const switchOff = () => ownerQuery(`delete from cms.feature_switches where feature = 'shared_releases'`);

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  demo = await editorClient('editor_demo');
  await withTx('service', (w) => w.query('select * from api.worker_fail_stale_releases()'));
  // A switch is the database owner's statement; no API role can write one.
  await switchOff();
  await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('shared_releases', $1)`, [TENANT.demo]);
});
afterAll(async () => {
  await switchOff();
  // Withdrawn and in the trash, so later demo builds and lists do not carry them (as release-record.integration).
  await ownerQuery(
    'update cms.entries set published_rev_id = null, published_draft_version = null, archived_at = coalesce(archived_at, now()) where id = any($1::uuid[])',
    [created],
  );
  vi.unstubAllEnvs();
  await closeAll();
});

const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await demo.schema('api').rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
  return data as T;
};

async function file(): Promise<string> {
  const id = randomUUID();
  const path = `${TENANT.demo}/${id}/mynd.jpg`;
  const { error } = await demo.storage.from('media-private').upload(path, TEST_JPEG, { contentType: 'image/jpeg' });
  if (error) throw error;
  await rpc('register_asset', { p_asset_id: id, p_tenant_id: TENANT.demo, p_original_path: path, p_filename: 'mynd.jpg', ...TEST_JPEG_METADATA });
  return id;
}
const caption = (assetId: string, text: string | null) =>
  rpc('update_asset_text', { p_asset_id: assetId, p_default_alt: null, p_caption: text, p_credit: null });

/** An event published through the real path, with the file in its gallery when one is given. */
async function published(title: string, assetId?: string): Promise<string> {
  const id = await rpc<string>('create_entry', { p_tenant_id: TENANT.demo, p_type: 'event', p_slug: `ar-${randomUUID().slice(0, 8)}` });
  created.push(id);
  const gallery = assetId ? { program: { gallery: [{ _key: 'g0', value: { _ref: assetId, _kind: 'asset', alt: 'Alt' } }] } } : {};
  const version = await rpc<number>('save_draft', {
    p_entry_id: id,
    p_expected_version: 1,
    p_data: { title, startDate: '2026-12-01', ...gallery },
    p_schema_version: 1,
    p_title: null,
    p_sort_at: null,
  });
  const request = await rpc<string>('request_publish', { p_entry_id: id, p_expected_draft_version: version });
  expect((await processRequestById(request)).status).toBe('committed');
  return id;
}

type Delivered = BuildResult & { releaseId: string; number: number };
async function build(storage?: ReleaseStorage): Promise<Delivered> {
  const result = await buildRelease(TENANT.demo, storage ? { storage } : {});
  expect(result.status, JSON.stringify(result)).toBe('delivered');
  return result as Delivered;
}
const real = () => supabaseReleaseStorage(createAdminClient());
/** A build during which `during` runs once its snapshot is read and before anything is written. */
async function buildWith(during: () => Promise<unknown>): Promise<Delivered> {
  const storage = real();
  let ran = false;
  const result = await build({
    download: (bucket, path) => storage.download(bucket, path),
    async upload(bucket, path, body, o) {
      if (!ran) {
        ran = true;
        await during();
      }
      return storage.upload(bucket, path, body, o);
    },
  });
  expect(ran).toBe(true);
  return result;
}
/** A build that fails at its pointer; returns the release's next attempt (epoch ms). */
async function failedBuild(): Promise<number> {
  const storage = real();
  const failed = await buildRelease(TENANT.demo, {
    storage: {
      download: (bucket, path) => storage.download(bucket, path),
      upload: (bucket, path, body, o) =>
        path.endsWith('current.json') ? Promise.reject(new Error('pointer upload refused by the test')) : storage.upload(bucket, path, body, o),
    },
  });
  expect(failed.status).toBe('failed');
  const [row] = await ownerQuery<{ next: Date }>('select next_attempt_at as next from cms.releases where id = $1', [failed.releaseId]);
  return row!.next.getTime();
}

const lists = async (fn: string, args: Record<string, unknown>) =>
  ((await callRpc<Array<{ tenant_id: string }> | null>(createAdminClient(), fn, args)) ?? []).some((r) => r.tenant_id === TENANT.demo);
/** Both selections at a clock, as the sweep asks them over PostgREST. */
async function listedAt(ms: number): Promise<{ before: boolean; now: boolean }> {
  const p_now = new Date(ms).toISOString();
  return {
    before: await lists('worker_tenants_to_release', { p_now }),
    now: await lists('worker_tenants_to_release_v2', {
      p_now,
      p_quiet: `${SHARED_STATE_QUIET_SECONDS} seconds`,
      p_max_wait: `${SHARED_STATE_MAX_WAIT_SECONDS} seconds`,
      p_min_interval: `${SHARED_STATE_MIN_INTERVAL_SECONDS} seconds`,
    }),
  };
}
const SHARED = { before: false, now: true };
const NOT_LISTED = { before: false, now: false };
/** Late enough for the quiet period and the interval of everything done so far, and before a first retry's doubling. */
const later = () => listedAt(Date.now() + 65_000);

const details = async (assetId: string) =>
  (await ownerQuery<{ version: number; pending: boolean }>(
    'select details_version as version, details_pending_since is not null as pending from cms.assets where id = $1',
    [assetId],
  ))[0]!;
const changesOf = (releaseId: string) =>
  ownerQuery<{ entry_id: string; change: string }>('select entry_id, change from cms.release_changes where release_id = $1', [releaseId]);

describe('a tenant whose switch is on (shared_releases)', () => {
  beforeEach(async () => {
    // What earlier tests and files left is built first. A withdrawal takes one release more; a move
    // counts for the old rule until a release begins 15 s after it, so one just made is waited out.
    for (let i = 0; i < 8 && (await later()).before; i++) {
      if (i > 1) await new Promise((resolve) => setTimeout(resolve, 3_000));
      await build();
    }
    expect((await later()).before).toBe(false);
  });

  it('is listed for a caption of a file on the site, and no more once a release has read it', async () => {
    const picture = await file();
    const entry = await published('Mynd á vef', picture);
    await build();
    expect(await later()).toEqual(NOT_LISTED);

    await caption(picture, 'Nýr myndatexti');
    expect(await listedAt(Date.now())).toEqual(NOT_LISTED); // changes may go on, and a release just began
    expect(await later()).toEqual(SHARED);

    const release = await build();
    expect(await changesOf(release.releaseId)).toEqual([{ entry_id: entry, change: 'changed' }]);
    expect(await later()).toEqual(NOT_LISTED);
    expect(await listedAt(Date.now() + 86_400_000)).toEqual(NOT_LISTED);
  });

  it('a publish that builds first carries the change, and no second release follows', async () => {
    const picture = await file();
    const entry = await published('Mynd sem bíður', picture);
    await build();
    await caption(picture, 'Bíður');
    expect(await later()).toEqual(SHARED);

    // The fast path: another entry is published, and its build reads the change.
    const other = await published('Önnur færsla');
    const release = await build();
    expect((await changesOf(release.releaseId)).map((c) => c.entry_id).sort()).toEqual([entry, other].sort());
    expect(await details(picture)).toEqual({ version: 2, pending: false });
    expect(await later()).toEqual(NOT_LISTED);
  });

  it('a change that commits during a build lists the tenant again; saved back, one release changes nothing and then it stops', async () => {
    const picture = await file();
    await caption(picture, 'Upphaflegur');
    await published('Breytt í smíði', picture);
    await buildWith(() => caption(picture, 'Í miðri smíði'));
    expect(await later()).toEqual(SHARED);

    await caption(picture, 'Upphaflegur');
    expect(await later()).toEqual(SHARED); // the version rose, whatever the value is
    const same = await build();
    expect(await changesOf(same.releaseId)).toEqual([]);
    expect(await later()).toEqual(NOT_LISTED);
  });

  it('a file of an entry in fallback: one release for its change, no loop, and it stays pending', async () => {
    const picture = await file();
    const entry = await published('Færsla sem bregst', picture);
    await build();
    // Unchanged content that no longer projects, as in fallback.integration.test.ts.
    await ownerQuery(
      `update cms.revisions v set data = v.data - 'title' from cms.entries e
       where e.id = $1 and v.tenant_id = e.tenant_id and v.id = e.published_rev_id`,
      [entry],
    );
    await caption(picture, 'Kemst ekki á vef');
    expect(await later()).toEqual(SHARED);

    const release = await build();
    expect(release.fallback?.map((f) => f.entryId)).toEqual([entry]);
    expect(await later()).toEqual(NOT_LISTED);
    expect(await listedAt(Date.now() + 86_400_000)).toEqual(NOT_LISTED);
    expect(await details(picture)).toEqual({ version: 2, pending: true });

    // A new change of it is tried once as well.
    await caption(picture, 'Ekki heldur');
    expect(await later()).toEqual(SHARED);
    await build();
    expect(await later()).toEqual(NOT_LISTED);
    expect(await details(picture)).toEqual({ version: 3, pending: true });
    await ownerQuery('update cms.entries set published_rev_id = null, published_draft_version = null, archived_at = now() where id = $1', [entry]);
  });

  it('a failed build leaves the change pending, on the retry schedule; a change made after it may build at once', async () => {
    const picture = await file();
    await published('Smíði sem bregst', picture);
    await build();
    await caption(picture, 'Bíður smíði');

    await failedBuild();
    const next = await failedBuild(); // the second failure: the next attempt is two minutes later
    expect(next - Date.now()).toBeGreaterThan(100_000);
    expect(await details(picture)).toEqual({ version: 2, pending: true });
    expect(await later()).toEqual(NOT_LISTED);
    expect(await listedAt(next - 1_000)).toEqual(NOT_LISTED);
    expect(await listedAt(next + 1_000)).toEqual(SHARED);

    await caption(picture, 'Breytt eftir bilun');
    expect(await later()).toEqual(SHARED);
    await build();
    expect(await details(picture)).toEqual({ version: 3, pending: false });
    expect(await later()).toEqual(NOT_LISTED);
  });

  it('a file on no published entry never lists it', async () => {
    await build();
    const unused = await file();
    await caption(unused, 'Hvergi á vef');
    expect(await details(unused)).toEqual({ version: 2, pending: true });
    expect(await later()).toEqual(NOT_LISTED);
    expect(await listedAt(Date.now() + 30 * 86_400_000)).toEqual(NOT_LISTED);
  });

  it('and with the switch off, a change lists nobody', async () => {
    const picture = await file();
    await published('Slökkt', picture);
    await build();
    await caption(picture, 'Bíður næstu birtingar');
    expect(await later()).toEqual(SHARED);
    await switchOff();
    expect(await later()).toEqual(NOT_LISTED);
  });
});
