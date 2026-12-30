// The media tools' changes to drafts against the local stack (decision 116; spec §4.5, §5.6): the alt-text
// round, an answer into a draft, one file in another's place, and which entries may then be published
// together. Run with a client that carries the persona's own session, as the actions run them, so RLS and
// the `api` functions decide. It stands here because it publishes, as only the worker does.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { MyTenant } from '@/lib/tenant';
import { processRequestById } from '../process-request';
import { TEST_JPEG, TEST_JPEG_METADATA } from './test-image';
import { editorApiClient, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS, TENANT } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, ownerQuery } from '../../../../../../tests/integration/src/sql.ts';
import { answerUse } from '@/editor/media/image-uses';
import { countWaitingAlts, loadAltRound } from '@/editor/server/alt-round';
import { altEntries, editDraft } from '@/editor/server/draft-edits';
import { loadReplacePlan, mayReplace, replaceFile } from '@/editor/server/replace-file';

const labak = { id: TENANT.labak, slug: 'labak', name: 'labak', status: 'active' } as MyTenant;
const demo = { id: TENANT.demo, slug: 'demo', name: 'demo', status: 'active' } as MyTenant;
const entries: string[] = [];
const assets: string[] = [];
let editor: SupabaseClient;
let stranger: SupabaseClient;

async function asset(tenant: keyof typeof TENANT = 'labak'): Promise<string> {
  const id = randomUUID();
  const m = TEST_JPEG_METADATA;
  const { error } = await secretClient().storage.from('media-private').upload(`${TENANT[tenant]}/${id}/a.jpg`, TEST_JPEG, { contentType: 'image/jpeg' });
  if (error) throw error;
  await ownerQuery(
    `insert into cms.assets (id, tenant_id, original_path, filename, mime, bytes, width, height, sha256, created_by)
     values ($1::uuid, $2::uuid, $2::text || '/' || $1::text || '/a.jpg', 'a.jpg', 'image/jpeg', $4, $5, $6, $7, $3::uuid)`,
    [id, TENANT[tenant], PERSONAS.editor_labak.id, m.p_bytes, m.p_width, m.p_height, m.p_sha256],
  );
  assets.push(id);
  return id;
}

const image = (ref: string, alt = '') => ({ _ref: ref, _kind: 'asset', alt });
/** A list as a draft holds it: each item with a key of its own. */
const list = (...values: object[]) => values.map((value, i) => ({ _key: `k${i}`, value }));
const news = (main: string, more: Record<string, unknown> = {}) => ({
  title: `Frétt ${randomUUID().slice(0, 8)}`,
  date: '2026-10-15',
  excerpt: 'Inngangur.',
  image: image(main),
  body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Meginmál.' }] }] },
  ...more,
});

async function save(id: string, version: number, data: Record<string, unknown>): Promise<number> {
  const saved = await editor.rpc('save_draft', { p_entry_id: id, p_expected_version: version, p_data: data, p_schema_version: 1, p_title: data.title as string, p_sort_at: null });
  if (saved.error) throw new Error(saved.error.message);
  return saved.data as number;
}
async function entry(data: Record<string, unknown>): Promise<{ id: string; version: number }> {
  const made = await editor.rpc('create_entry', { p_tenant_id: TENANT.labak, p_type: 'news', p_slug: `alt-${randomUUID().slice(0, 8)}` });
  if (made.error) throw new Error(made.error.message);
  entries.push(made.data as string);
  return { id: made.data as string, version: await save(made.data as string, 1, data) };
}
async function publish(id: string, version: number): Promise<void> {
  const asked = await editor.rpc('request_publish', { p_entry_id: id, p_expected_draft_version: version });
  if (asked.error) throw new Error(asked.error.message);
  expect(await processRequestById(asked.data as string)).toMatchObject({ status: 'committed' });
}
const draftOf = async (id: string) => (await ownerQuery<{ data: ReturnType<typeof news>; version: number }>('select data, version from cms.drafts where entry_id = $1', [id]))[0]!;
const publishedOf = async (id: string) => (await ownerQuery<{ revision: string | null }>('select published_rev_id as revision from cms.entries where id = $1', [id]))[0]!.revision;
const groups = async (...ids: string[]) => (await altEntries(editor, labak.id, ids)).map((e) => [e.id, e.group]);

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  editor = (await editorApiClient('editor_labak')) as SupabaseClient;
  stranger = (await editorApiClient('editor_demo')) as SupabaseClient;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await ownerQuery('update cms.entries set archived_at = now() where id = any($1::uuid[]) and archived_at is null', [entries]);
  await ownerQuery('update cms.assets set archived_at = now() where id = any($1::uuid[]) and archived_at is null', [assets]);
  await closeAll();
});

describe('the alt-text round', () => {
  it('brings the images that wait, what is on the site first, and past the ones skipped', async () => {
    const [a, b] = [await asset(), await asset()];
    const live = await entry(news(a));
    await publish(live.id, live.version);
    const draft = await entry(news(b, { gallery: list(image(a, 'Brauð'), image(b)) }));
    const before = await countWaitingAlts(editor, labak);
    const { items, waiting } = await loadAltRound(editor, labak);
    expect(waiting).toBe(before);
    const mine = items.filter((i) => [live.id, draft.id].includes(i.entryId));
    expect(mine.map((i) => [i.entryId, i.path])).toEqual([[live.id, '$."image"'], [draft.id, '$."gallery"[1]."value"'], [draft.id, '$."image"']]);
    expect(mine[1]!.place).toMatch(/2$/);
    const after = await loadAltRound(editor, labak, [{ entryId: draft.id, path: '$."image"' }]);
    expect(after.waiting).toBe(waiting);
    expect(after.items.map((i) => i.entryId + i.path)).not.toContain(`${draft.id}$."image"`);
  });

  it("shows another tenant's editor nothing", async () => {
    await expect(countWaitingAlts(stranger, labak)).resolves.toBe(0);
    await expect(loadAltRound(stranger, labak)).resolves.toEqual({ items: [], waiting: 0 });
  });
});

describe('an answer into a draft', () => {
  it('is saved in the draft, publishes nothing, and leaves the round', async () => {
    const a = await asset();
    const e = await entry(news(a));
    await publish(e.id, e.version);
    const site = await publishedOf(e.id);
    await expect(groups(e.id)).resolves.toEqual([]);
    const waiting = (await countWaitingAlts(editor, labak))!;
    expect(await editDraft(editor, e.id, labak.id, (data) => answerUse(data, '$."image"', a, { alt: 'Rúgbrauð' }))).toMatchObject({ ok: true, version: e.version + 1 });
    expect((await draftOf(e.id)).data.image).toEqual(image(a, 'Rúgbrauð'));
    expect(await publishedOf(e.id)).toBe(site);
    await expect(countWaitingAlts(editor, labak)).resolves.toBe(waiting - 1);
    await expect(groups(e.id)).resolves.toEqual([[e.id, 'ready']]);
  });

  it('marks a decoration, which no longer waits', async () => {
    const a = await asset();
    const e = await entry(news(await asset(), { image: image(a) }));
    const waiting = (await countWaitingAlts(editor, labak))!;
    expect(await editDraft(editor, e.id, labak.id, (data) => answerUse(data, '$."image"', a, { decorative: true }))).toMatchObject({ ok: true });
    expect((await draftOf(e.id)).data.image).toEqual({ ...image(a), decorative: true });
    await expect(countWaitingAlts(editor, labak)).resolves.toBe(waiting - 1);
  });

  it('keeps an entry with other unpublished changes, and one not on the site, apart from those ready', async () => {
    const a = await asset();
    const more = await entry(news(a));
    await publish(more.id, more.version);
    await save(more.id, more.version, { ...(await draftOf(more.id)).data, excerpt: 'Nýr inngangur.' });
    const never = await entry(news(a));
    for (const id of [more.id, never.id]) await editDraft(editor, id, labak.id, (data) => answerUse(data, '$."image"', a, { alt: 'Ofn' }));
    await expect(groups(more.id, never.id)).resolves.toEqual([[more.id, 'more'], [never.id, 'unpublished']]);
  });

  it('is made again on what somebody saved in between, and keeps their words', async () => {
    const a = await asset();
    const e = await entry(news(a));
    let tries = 0;
    const edited = await editDraft(
      new Proxy(editor, {
        get(target, key) {
          if (key !== 'rpc') return Reflect.get(target, key, target);
          return async (name: string, args: Record<string, unknown>) => {
            if (name === 'save_draft' && ++tries === 1) await save(e.id, e.version, { ...(await draftOf(e.id)).data, excerpt: 'Hinn skrifaði.' });
            return target.rpc(name, args);
          };
        },
      }),
      e.id,
      labak.id,
      (data) => answerUse(data, '$."image"', a, { alt: 'Ofn' }),
    );
    expect(edited).toMatchObject({ ok: true });
    expect(tries).toBe(2);
    expect((await draftOf(e.id)).data).toMatchObject({ excerpt: 'Hinn skrifaði.', image: image(a, 'Ofn') });
  });

  it("changes nothing of another tenant's, whoever asks", async () => {
    const a = await asset();
    const e = await entry(news(a));
    const say = (data: Record<string, unknown>) => answerUse(data, '$."image"', a, { alt: 'x' });
    await expect(editDraft(stranger, e.id, labak.id, say)).resolves.toEqual({ ok: false, code: 'gone' });
    await expect(editDraft(editor, e.id, demo.id, say)).resolves.toEqual({ ok: false, code: 'gone' });
    expect((await draftOf(e.id)).version).toBe(e.version);
    await expect(altEntries(stranger, labak.id, [e.id])).resolves.toEqual([]);
  });
});

describe("one file in another's place", () => {
  it('goes into every place in the drafts named, keeps their alt texts, and offers only what held nothing else', async () => {
    const [from, to] = [await asset(), await asset()];
    const clean = await entry(news(from, { image: image(from, 'Gamalt'), gallery: list(image(from, 'Annað')) }));
    await publish(clean.id, clean.version);
    const changed = await entry(news(from));
    await publish(changed.id, changed.version);
    await save(changed.id, changed.version, { ...(await draftOf(changed.id)).data, excerpt: 'Óbirt.' });
    const never = await entry(news(from));

    const plan = await loadReplacePlan(editor, labak, from, to);
    expect(plan!.uses.map((u) => u.entryId).sort()).toEqual([clean.id, changed.id, never.id].sort());
    const { done, failed } = await replaceFile(editor, labak, from, to, [clean.id, changed.id, never.id]);
    expect(failed).toEqual([]);
    expect(done.map((e) => [e.id, e.group])).toEqual([[clean.id, 'ready'], [changed.id, 'more'], [never.id, 'unpublished']]);
    expect((await draftOf(clean.id)).data).toMatchObject({ image: image(to, 'Gamalt'), gallery: list(image(to, 'Annað')) });
    expect((await loadReplacePlan(editor, labak, from, to))!.uses).toEqual([]);
    // The one asked for again has nothing left to change, and is no failure.
    await expect(replaceFile(editor, labak, from, to, [clean.id])).resolves.toEqual({ done: [], failed: [] });
    // Its own version can be published as it is.
    await publish(clean.id, done[0]!.version);
  });

  it("takes no file of another tenant's, in the trash, or itself, and no stranger", async () => {
    const [from, other, trashed] = [await asset(), await asset('demo'), await asset()];
    await ownerQuery('update cms.assets set archived_at = now() where id = $1', [trashed]);
    for (const to of [other, trashed, from, randomUUID()]) await expect(mayReplace(editor, labak.id, from, to)).resolves.toBe(false);
    const to = await asset();
    await expect(mayReplace(editor, labak.id, from, to)).resolves.toBe(true);
    await expect(mayReplace(stranger, labak.id, from, to)).resolves.toBe(false);
  });
});
