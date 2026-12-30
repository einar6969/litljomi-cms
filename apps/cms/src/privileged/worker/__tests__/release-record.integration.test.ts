// What a release read and what it changed, against the local stack (decision 107; migration
// 20261220101000_release_record; spec §7.1; docs/plans/publishing-architecture.md, stage 1). On the
// demo tenant: its `event` type uses a file both in an image field (`program.gallery`) and in rich
// text (`description`), and its `partner` type is ordered by hand. Editors act over the Data API
// with their own sessions; the worker runs as service_role with the secret key, as in production.
// A demo build includes whatever earlier files published, so each test compares whole bundles
// where it must and otherwise asserts about the entries it creates.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Bundle, BundleEntry } from '@litljomi/cms-sdk';
import { editorClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS, TENANT } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, closeClient, expectBlocked, ownerQuery, pgAs, withTx } from '../../../../../../tests/integration/src/sql.ts';
import { createAdminClient } from '../../admin-client';
import { buildRelease, supabaseReleaseStorage, type BuildResult, type ReleaseStorage } from '../build-release';
import { processRequestById } from '../process-request';
import { TEST_JPEG, TEST_JPEG_METADATA } from './test-image';

let demo: SupabaseClient;
const created: string[] = [];

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  demo = await editorClient('editor_demo');
  // A demo release left building by a run that stopped mid-build blocks the tenant (as in
  // list-group.integration.test.ts).
  await withTx('service', (w) => w.query('select * from api.worker_fail_stale_releases()'));
});
afterAll(async () => {
  // Withdrawn and in the trash, so later demo builds and lists do not carry them (as restore.integration).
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

/** A demo file registered by editor_demo, with its original uploaded to media-private. */
async function file(): Promise<string> {
  const id = randomUUID();
  const path = `${TENANT.demo}/${id}/mynd.jpg`;
  const { error } = await demo.storage.from('media-private').upload(path, TEST_JPEG, { contentType: 'image/jpeg' });
  if (error) throw error;
  await rpc('register_asset', { p_asset_id: id, p_tenant_id: TENANT.demo, p_original_path: path, p_filename: 'mynd.jpg', ...TEST_JPEG_METADATA });
  return id;
}

type Draft = { id: string; version: number };
const save = (id: string, expectedVersion: number, data: Record<string, unknown>) =>
  rpc<number>('save_draft', { p_entry_id: id, p_expected_version: expectedVersion, p_data: data, p_schema_version: 1, p_title: null, p_sort_at: null });
async function draft(type: 'event' | 'partner', data: Record<string, unknown>): Promise<Draft> {
  const id = await rpc<string>('create_entry', { p_tenant_id: TENANT.demo, p_type: type, p_slug: `rr-${randomUUID().slice(0, 8)}` });
  created.push(id);
  return { id, version: await save(id, 1, data) };
}
async function publish(e: Draft) {
  const request = await rpc<string>('request_publish', { p_entry_id: e.id, p_expected_draft_version: e.version });
  expect((await processRequestById(request)).status).toBe('committed');
}
async function published(type: 'event' | 'partner', data: Record<string, unknown>): Promise<Draft> {
  const d = await draft(type, data);
  await publish(d);
  return d;
}
async function unpublish(id: string) {
  const request = await rpc<string>('request_unpublish', { p_entry_id: id });
  expect((await processRequestById(request)).status).toBe('committed');
}

const event = (title: string, extra: Record<string, unknown> = {}) => ({ title, startDate: '2026-12-01', ...extra });
/** The file in an image field: the gallery of the event's program, with this use's own alt text. */
const inGallery = (assetId: string) => ({ program: { gallery: [{ _key: 'g0', value: { _ref: assetId, _kind: 'asset', alt: 'Alt þessarar notkunar' } }] } });
/** The file in rich text: an image block of the description, with the block's own alt text. */
const inText = (assetId: string) => ({
  description: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Texti.' }] },
      { type: 'image', attrs: { asset: { _ref: assetId, _kind: 'asset' }, alt: 'Alt í texta' } },
    ],
  },
});

type Delivered = BuildResult & { releaseId: string; number: number; bundle: Bundle; previousBundle: Bundle | null };
async function build(storage?: ReleaseStorage): Promise<Delivered> {
  const result = await buildRelease(TENANT.demo, storage ? { storage } : {});
  expect(result.status, JSON.stringify(result)).toBe('delivered');
  return result as Delivered;
}
/**
 * A build during which `during` runs once, when the build first writes to storage: its snapshot is
 * read by then (the build reads it before it writes anything), and the pointer is not yet written.
 */
async function buildWith(during: () => Promise<unknown>): Promise<Delivered> {
  const real = supabaseReleaseStorage(createAdminClient());
  let ran = false;
  const result = await build({
    download: (bucket, path) => real.download(bucket, path),
    async upload(bucket, path, body, o) {
      if (!ran) {
        ran = true;
        await during();
      }
      return real.upload(bucket, path, body, o);
    },
  });
  expect(ran).toBe(true);
  return result;
}

const entriesOf = (b: Bundle | null): BundleEntry[] => Object.values(b?.entries ?? {}).flat();
const hashOf = (b: Bundle, id: string) => entriesOf(b).find((e) => e.id === id)?.contentHash;

type Change = { entry_id: string; change: string; content_hash: string | null };
/** One order for both sides of a comparison: by entry id, as plain strings. */
const byEntry = (a: { entry_id: string }, b: { entry_id: string }) => (a.entry_id < b.entry_id ? -1 : a.entry_id > b.entry_id ? 1 : 0);
const recordedChanges = async (releaseId: string) =>
  (
    await ownerQuery<Change & { tenant_id: string }>('select tenant_id, entry_id, change, content_hash from cms.release_changes where release_id = $1', [
      releaseId,
    ])
  ).sort(byEntry);
/** The comparison of two bundles, written out here on its own: by entry id, across every type. */
function compared(previous: Bundle | null, bundle: Bundle): Change[] {
  const before = new Map(entriesOf(previous).map((e) => [e.id, e.contentHash]));
  const after = new Map(entriesOf(bundle).map((e) => [e.id, e.contentHash]));
  const changes: Change[] = [];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    if (!before.has(id)) changes.push({ entry_id: id, change: 'added', content_hash: after.get(id)! });
    else if (!after.has(id)) changes.push({ entry_id: id, change: 'removed', content_hash: null });
    else if (before.get(id) !== after.get(id)) changes.push({ entry_id: id, change: 'changed', content_hash: after.get(id)! });
  }
  return changes.sort(byEntry);
}

type Inputs = { assets: Record<string, number>; order: Record<string, number> };
const inputsOf = async (releaseId: string) =>
  (await ownerQuery<{ inputs: Inputs | null; status: string }>('select inputs, status from cms.releases where id = $1', [releaseId]))[0]!;
const details = async (assetId: string) =>
  (await ownerQuery<{ version: number; pending: boolean }>(
    'select details_version as version, details_pending_since is not null as pending from cms.assets where id = $1',
    [assetId],
  ))[0]!;
const order = async (type: string) =>
  (await ownerQuery<{ version: number; pending: boolean }>(
    'select version, pending_since is not null as pending from cms.type_orders where tenant_id = $1 and type = $2',
    [TENANT.demo, type],
  ))[0];

describe('what a release changed (cms.release_changes)', () => {
  it('equals an independent comparison of the two bundles: added, changed, removed, and nothing for an unchanged entry', async () => {
    const picture = await file();
    const edited = await published('event', event('Breytt síðar', inGallery(picture)));
    const same = await published('event', event('Óbreytt'));
    const withdrawn = await published('event', event('Tekin af vef'));

    const first = await build();
    const firstChanges = await recordedChanges(first.releaseId);
    expect(firstChanges.map(({ tenant_id: _tenant, ...c }) => c)).toEqual(compared(first.previousBundle, first.bundle));
    for (const e of [edited, same, withdrawn]) {
      expect(firstChanges.find((c) => c.entry_id === e.id)).toEqual({
        tenant_id: TENANT.demo,
        entry_id: e.id,
        change: 'added',
        content_hash: hashOf(first.bundle, e.id),
      });
    }

    // One of each: an edit published, a withdrawal, a new entry; `same` is left as it is.
    await publish({ id: edited.id, version: await save(edited.id, edited.version, event('Breytt', inGallery(picture))) });
    await unpublish(withdrawn.id);
    const added = await published('event', event('Ný'));

    const second = await build();
    expect(second.previousBundle?.release).toBe(first.number);
    const secondChanges = (await recordedChanges(second.releaseId)).map(({ tenant_id: _tenant, ...c }) => c);
    expect(secondChanges).toEqual(compared(second.previousBundle, second.bundle));
    const mine = [edited.id, same.id, withdrawn.id, added.id];
    expect(secondChanges.filter((c) => mine.includes(c.entry_id)).sort((a, b) => mine.indexOf(a.entry_id) - mine.indexOf(b.entry_id))).toEqual([
      { entry_id: edited.id, change: 'changed', content_hash: hashOf(second.bundle, edited.id) },
      { entry_id: withdrawn.id, change: 'removed', content_hash: null },
      { entry_id: added.id, change: 'added', content_hash: hashOf(second.bundle, added.id) },
    ]);
    expect(hashOf(second.bundle, edited.id)).not.toBe(hashOf(first.bundle, edited.id));
    expect(hashOf(second.bundle, same.id)).toBe(hashOf(first.bundle, same.id));

    // A release that changes nothing records nothing, and still records what it read.
    const third = await build();
    expect(await recordedChanges(third.releaseId)).toEqual([]);
    expect((await inputsOf(third.releaseId)).inputs?.assets[picture]).toBe(1);
  });

  it('an editor reads their own tenant’s changes through RLS, and another tenant’s editor none of them', async () => {
    const e = await published('event', event('Lesin'));
    const release = await build();
    const mine = await withTx('editor_demo', async (c) => (await c.query('select entry_id from cms.release_changes where release_id = $1', [release.releaseId])).rows);
    expect(mine.map((r: { entry_id: string }) => r.entry_id)).toContain(e.id);
    const theirs = await withTx('editor_labak', async (c) => (await c.query('select entry_id from cms.release_changes where release_id = $1', [release.releaseId])).rows);
    expect(theirs).toEqual([]);
  });
});

describe('what a release read (cms.releases.inputs)', () => {
  // The plan wants this known (section 3.2): which of a file's five detail fields reach a bundle.
  // Every one of them raises the file's version; the release a version causes may change nothing.
  it('each of a file’s five detail fields raises its version, and the bundle shows which of them a site receives', async () => {
    const picture = await file();
    const text = { alt: 'Sjálfgefinn alt-texti', caption: 'Myndatexti', credit: 'Ljósmyndari' };
    const focal = { x: 0.25, y: 0.75 };
    const setFocal = () => rpc('update_asset', { p_asset_id: picture, p_focal_x: focal.x, p_focal_y: focal.y, p_default_alt: text.alt });
    const setText = () => rpc('update_asset_text', { p_asset_id: picture, p_default_alt: text.alt, p_caption: text.caption, p_credit: text.credit });
    await setFocal();
    await setText();
    const field = await published('event', event('Mynd í myndasvæði', inGallery(picture)));
    const prose = await published('event', event('Mynd í texta', inText(picture)));
    let before = await build();
    expect((await inputsOf(before.releaseId)).inputs?.assets[picture]).toBe((await details(picture)).version);

    const changes: Array<[string, () => Promise<unknown>]> = [
      ['focal_x', () => ((focal.x = 0.5), setFocal())],
      ['focal_y', () => ((focal.y = 0.5), setFocal())],
      ['default_alt', () => ((text.alt = 'Annar sjálfgefinn alt-texti'), setText())],
      ['caption', () => ((text.caption = 'Annar myndatexti'), setText())],
      ['credit', () => ((text.credit = 'Annar ljósmyndari'), setText())],
    ];
    const reaches: Record<string, { imageField: boolean; richText: boolean }> = {};
    for (const [name, change] of changes) {
      const was = await details(picture);
      await change();
      const now = await details(picture);
      // The version rises by one for each field, and the change waits for a release: but for the file's
      // own alt text, which is on no site (20261231110000_image_use_alts).
      expect([name, now.version, now.pending]).toEqual([name, was.version + 1, name !== 'default_alt']);

      const after = await build();
      reaches[name] = {
        imageField: hashOf(after.bundle, field.id) !== hashOf(before.bundle, field.id),
        richText: hashOf(after.bundle, prose.id) !== hashOf(before.bundle, prose.id),
      };
      // The release read that version, recorded exactly the entries whose record it changed, and
      // settled the file: nothing is pending once it is delivered.
      expect((await inputsOf(after.releaseId)).inputs?.assets[picture]).toBe(now.version);
      const recorded = (await recordedChanges(after.releaseId)).map((c) => c.entry_id);
      expect([name, recorded.includes(field.id), recorded.includes(prose.id)]).toEqual([name, reaches[name]!.imageField, reaches[name]!.richText]);
      expect([name, await details(picture)]).toEqual([name, { version: now.version, pending: false }]);
      before = after;
    }

    // What is true today (reported with stage 1): an image field delivers the file's focal point,
    // caption and credit, and its alt text is the use's own, never the file's default. Rich text
    // delivers none of the file's details: its image block has its own alt text and caption.
    expect(reaches).toEqual({
      focal_x: { imageField: true, richText: false },
      focal_y: { imageField: true, richText: false },
      default_alt: { imageField: false, richText: false },
      caption: { imageField: true, richText: false },
      credit: { imageField: true, richText: false },
    });
  });

  it('a file changed during a build stays above the version the release recorded, and pending, until the next release', async () => {
    const picture = await file();
    await rpc('update_asset_text', { p_asset_id: picture, p_default_alt: null, p_caption: 'Fyrir smíði', p_credit: null });
    const e = await published('event', event('Mynd breytt í smíði', inGallery(picture)));
    const read = await details(picture);

    const release = await buildWith(() => rpc('update_asset_text', { p_asset_id: picture, p_default_alt: null, p_caption: 'Í miðri smíði', p_credit: null }));

    // The release holds, and recorded, what its snapshot read; the later change is above it.
    const caption = (b: Bundle) =>
      (entriesOf(b).find((x) => x.id === e.id)!.data as { program: { gallery: Array<{ value: { caption: string | null } | null }> } }).program.gallery[0]!.value?.caption;
    expect(caption(release.bundle)).toBe('Fyrir smíði');
    expect((await inputsOf(release.releaseId)).inputs?.assets[picture]).toBe(read.version);
    expect(await details(picture)).toEqual({ version: read.version + 1, pending: true });

    // The next release reads it, and only then is it settled.
    const next = await build();
    expect(caption(next.bundle)).toBe('Í miðri smíði');
    expect((await inputsOf(next.releaseId)).inputs?.assets[picture]).toBe(read.version + 1);
    expect(await details(picture)).toEqual({ version: read.version + 1, pending: false });
    expect((await recordedChanges(next.releaseId)).find((c) => c.entry_id === e.id)?.change).toBe('changed');
  });

  it('a move before the snapshot is at the recorded order version and in the bundle; one after it is above and waits', async () => {
    const move = (entryId: string, targetId: string, place: 'before' | 'after') =>
      rpc<null>('move_entry', { p_entry_id: entryId, p_target_id: targetId, p_place: place });
    const a = await published('partner', { title: 'Alfa' });
    const b = await published('partner', { title: 'Beta' });
    const c = await published('partner', { title: 'Gamma' });
    const ids = [a.id, b.id, c.id];
    const listed = (bundle: Bundle) => (bundle.entries['partner'] ?? []).map((e) => e.id).filter((id) => ids.includes(id));
    // Newest first until moved.
    expect(listed((await build()).bundle)).toEqual([c.id, b.id, a.id]);

    // Before the build: in its snapshot, with its version.
    await move(a.id, c.id, 'before');
    const moved = (await order('partner'))!;
    expect(moved.pending).toBe(true);

    // During the build, after its snapshot: not in it.
    const release = await buildWith(() => move(b.id, a.id, 'before'));

    expect(listed(release.bundle)).toEqual([a.id, c.id, b.id]);
    expect((await inputsOf(release.releaseId)).inputs?.order['partner']).toBe(moved.version);
    // The second move is above what the release recorded, so settling left it pending.
    expect(await order('partner')).toEqual({ version: moved.version + 1, pending: true });
    // A move changes no entry's record: the order is the list's.
    const recorded = (await recordedChanges(release.releaseId)).map((x) => x.entry_id);
    expect(recorded.filter((id) => ids.includes(id))).toEqual([]);

    // The next release carries it, records its version, and nothing is pending.
    const next = await build();
    expect(listed(next.bundle)).toEqual([b.id, a.id, c.id]);
    expect((await inputsOf(next.releaseId)).inputs?.order['partner']).toBe(moved.version + 1);
    expect(await order('partner')).toEqual({ version: moved.version + 1, pending: false });

    // A move of a partner that is not published raises nothing: it is not in a release.
    const unpublishedPartner = await draft('partner', { title: 'Delta' });
    await move(unpublishedPartner.id, a.id, 'after');
    expect(await order('partner')).toEqual({ version: moved.version + 1, pending: false });
  });

  it('a failed build records its inputs and settles nothing: only a delivered release counts', async () => {
    const picture = await file();
    await published('event', event('Smíði sem bregst', inGallery(picture)));
    await rpc('update_asset_text', { p_asset_id: picture, p_default_alt: null, p_caption: 'Bíður', p_credit: null });
    const waiting = await details(picture);
    expect(waiting.pending).toBe(true);

    const real = supabaseReleaseStorage(createAdminClient());
    const failed = await buildRelease(TENANT.demo, {
      storage: {
        download: (bucket, path) => real.download(bucket, path),
        upload: (bucket, path, body, o) => (path.endsWith('current.json') ? Promise.reject(new Error('pointer upload refused by the test')) : real.upload(bucket, path, body, o)),
      },
    });
    expect(failed.status).toBe('failed');
    const row = await inputsOf(failed.releaseId!);
    expect(row.status).toBe('failed');
    expect(row.inputs?.assets[picture]).toBe(waiting.version);
    expect(await details(picture)).toEqual(waiting);
    // Settling a release that is not delivered is refused by the database.
    await expect(
      withTx('service', (w) => w.query('select api.worker_settle_release_inputs($1)', [failed.releaseId])),
    ).rejects.toThrow('forbidden');

    const next = await build();
    expect((await inputsOf(next.releaseId)).inputs?.assets[picture]).toBe(waiting.version);
    expect(await details(picture)).toEqual({ version: waiting.version, pending: false });
  });
});

/**
 * The admin client with the build's own settling held back, as when the worker stops between the
 * finish and the settling: the release it builds is delivered and has settled nothing.
 */
const withoutSettling = () =>
  new Proxy(createAdminClient(), {
    get(target, property, receiver) {
      if (property !== 'rpc') return Reflect.get(target, property, receiver) as unknown;
      return (fn: string, args: Record<string, unknown>) =>
        fn === 'worker_settle_release_inputs' ? Promise.resolve({ data: null, error: null, status: 204 }) : target.rpc(fn, args);
    },
  });

describe('settling against a change made at the same moment (api.worker_settle_release_inputs)', () => {
  // A commit, a trash, a restore and a purge lock a tenant's files in id order. Settling in any
  // other order deadlocked with them and could cancel an editor's publish (security review, #241).
  it('locks the files in id order, so it never holds a later one while it waits for an earlier', async () => {
    const files = [await file(), await file(), await file()].sort();
    const first = files[0]!;
    const rest = files.slice(1);
    await published('event', event('Þrjár myndir', { program: { gallery: files.map((id, i) => ({ _key: `g${i}`, value: { _ref: id, _kind: 'asset', alt: 'Alt' } })) } }));
    for (const id of files) await rpc('update_asset_text', { p_asset_id: id, p_default_alt: null, p_caption: 'Texti', p_credit: null });
    const result = await buildRelease(TENANT.demo, { db: withoutSettling() });
    expect(result.status, JSON.stringify(result)).toBe('delivered');

    // The table's own order is made the opposite of the id order for the first file, and the worker's
    // session may only read the table in its own order: the plan that deadlocked. (With an index, or
    // the keys of the recorded versions, the rows can come in id order by luck.)
    const isLast = async () =>
      (await ownerQuery<{ last: boolean }>('select (select ctid from cms.assets where id = $1) > all (select ctid from cms.assets where id = any($2::uuid[])) as last', [first, rest]))[0]!.last;
    // An older snapshot held open keeps the space of replaced row versions from being used again, so
    // each new version lands after the one before it; without it the first row could go round in
    // freed places for ever.
    const snapshot = await pgAs('owner');
    try {
      await snapshot.query('set transaction isolation level repeatable read');
      await snapshot.query('select 1 from cms.tenants limit 1');
      for (let i = 0; i < 100 && !(await isLast()); i++) {
        for (const id of [...rest, first]) await ownerQuery('update cms.assets set public_path = public_path where id = $1', [id]);
      }
    } finally {
      await closeClient(snapshot);
    }
    expect(await isLast()).toBe(true);

    const holder = await pgAs('owner');
    const worker = await pgAs('service');
    for (const path of ['indexscan', 'bitmapscan', 'nestloop', 'mergejoin']) await worker.query(`set local enable_${path} = off`);
    const other = await pgAs('owner');
    try {
      await holder.query('select 1 from cms.assets where id = $1 for share', [first]); // tx open, as a commit's lock
      const settling = worker.query('select api.worker_settle_release_inputs($1)', [result.releaseId]);
      await expectBlocked(worker); // on the first file
      // Every later file is still free: nowait would fail if the settling held one.
      await other.query('select 1 from cms.assets where id = any($1::uuid[]) order by id for share nowait', [rest]);
      await other.query('commit');
      await holder.query('commit');
      await settling;
      await worker.query('commit');
    } finally {
      for (const c of [holder, worker, other]) await closeClient(c);
    }
    for (const id of files) expect((await details(id)).pending).toBe(false);
  });

  it('a change still open when the release settles is seen once it commits: the file stays pending at its new version', async () => {
    const picture = await file();
    await published('event', event('Breytt um leið og smíði lýkur', inGallery(picture)));
    await rpc('update_asset_text', { p_asset_id: picture, p_default_alt: null, p_caption: 'Lesið af útgáfunni', p_credit: null });
    const read = await details(picture);

    // A delivered release that has read the file and not settled it yet.
    const result = await buildRelease(TENANT.demo, { db: withoutSettling() });
    expect(result.status, JSON.stringify(result)).toBe('delivered');
    expect((await inputsOf(result.releaseId!)).inputs?.assets[picture]).toBe(read.version);
    expect(await details(picture)).toEqual({ version: read.version, pending: true });

    // An editor's change, not yet committed, and the settling at the same moment.
    const editor = await pgAs('editor_demo');
    const worker = await pgAs('service');
    try {
      await editor.query(`select api.update_asset_text($1, null, 'Breytt á meðan', null)`, [picture]); // tx open
      const settling = worker.query('select api.worker_settle_release_inputs($1)', [result.releaseId]);
      await expectBlocked(worker); // on the file's row
      await editor.query('commit');
      await settling;
      await worker.query('commit');
    } finally {
      await closeClient(editor);
      await closeClient(worker);
    }
    // The settling read the row again under its lock: the version is above the recorded one.
    expect(await details(picture)).toEqual({ version: read.version + 1, pending: true });

    // The next release reads the change and settles it.
    const next = await build();
    expect((await inputsOf(next.releaseId)).inputs?.assets[picture]).toBe(read.version + 1);
    expect(await details(picture)).toEqual({ version: read.version + 1, pending: false });
  });
});

describe('the activity record of what this file did (cms.activity)', () => {
  it('holds one row per move and per file change, by the editor, and no content value', async () => {
    const rows = await ownerQuery<{ kind: string; actor_id: string | null; n: number }>(
      `select kind, actor_id, count(*)::int as n from cms.activity
       where tenant_id = $1 and (entry_id = any($2::uuid[]) or asset_id in (select id from cms.assets where tenant_id = $1 and created_by = $3))
         and kind in ('entry.moved', 'asset.details_changed')
       group by kind, actor_id`,
      [TENANT.demo, created, PERSONAS.editor_demo.id],
    );
    // Every one by the signed-in editor.
    expect(rows.every((r) => r.actor_id === PERSONAS.editor_demo.id)).toBe(true);
    // The moves of the partners above: three (the fourth entry moved was never published: it is a move all the same).
    expect(rows.find((r) => r.kind === 'entry.moved')?.n).toBe(3);
    const leaked = await ownerQuery(
      `select 1 from cms.activity where tenant_id = $1 and (ref::text ilike '%myndatexti%' or ref::text ilike '%smíði%' or ref::text ilike '%ljósmyndari%')`,
      [TENANT.demo],
    );
    expect(leaked).toEqual([]);
  });
});
