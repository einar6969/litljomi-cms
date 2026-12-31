// The photo request against the local stack, with real files (architecture §5.6, §8.1; decision 120): the sender's three routes,
// Storage's own answers to a signed address, the tray with two editors' own sessions, a taking that is cut short, and the
// sweep. The steps alone are 158_photo_request.test.sql's and the unit tests'; the rule in random orders is photo-orders'.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { anonClient, authHeaders, editorClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, expectBlocked, ownerQuery, pgAs } from '../../../../../../tests/integration/src/sql.ts';
import { countWaitingPhotos, loadPhotoRequests, loadWaitingPhotos } from '@/editor/photo-requests';
import { newLinkKey } from '@/lib/link-key';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { MyTenant } from '@/lib/tenant';
import { createAdminClient } from '../../admin-client';
import { declinePhoto, takePhoto, trayAddresses, type TrayDeps } from '../tray';
import { assetsOf, cut, forgetTenants, HTML, JPEG, newTenant, objectsOf, openRequest, pass, placesOf, put, sender, sendPhoto, setStatus, setSwitch, signIn, sweep, type Editors, type Link } from './inbox-stack';

let who: Editors;
let on: MyTenant;
let link: Link;
const page = () => sender();
const as = (editor: SupabaseClient): TrayDeps => ({ editor, admin: createAdminClient });
const ENDED = { status: 404, body: { error: 'ended' } };
const pathOf = (place: string) => `${on.id}/${link.id}/${place}`;

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  who = await signIn();
});
afterAll(async () => {
  await forgetTenants();
  vi.unstubAllEnvs();
  await closeAll();
});
beforeEach(async () => {
  on = await newTenant();
  link = await openRequest(who.a, on.id);
});

it('the whole path: what is asked, a photo sent, seen in the tray, taken into the library, and gone from the bucket', async () => {
  const { status, body } = await page().open(link.key);
  expect({ status, body }).toEqual({ status: 200, body: { workspace: on.name, asked: 'Þrjár myndir', last_day: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), shape: null, min_width: null, min_height: null, places_left: 40 } });
  const placed = await page().place(link.key);
  expect(placed.status).toBe(200);
  const place = placed.body.place;
  expect(new URL(placed.body.url!).pathname).toBe(`/storage/v1/object/upload/sign/media-inbox/${pathOf(place)}`);
  expect(await page().arrived(link.key, place)).toEqual({ status: 200, body: { result: 'missing' } });
  expect((await put(placed.body.url!)).status).toBe(200);
  expect(await countWaitingPhotos(who.b, on.id)).toBe(0);
  expect(await page().arrived(link.key, place)).toEqual({ status: 200, body: { result: 'received' } });

  expect(await loadPhotoRequests(who.b, on.id)).toEqual([expect.objectContaining({ id: link.id, open: true, waiting: 1, places_left: 39 })]);
  expect(await loadWaitingPhotos(who.b, on.id, link.id)).toEqual([expect.objectContaining({ id: place, file_name: 'IMG_1.jpg', sender_name: 'Jóna', mime: 'image/jpeg', bytes: JPEG.byteLength, width: 8, height: 6, being_taken: false })]);
  expect(await countWaitingPhotos(who.b, on.id)).toBe(1);
  const addresses = await trayAddresses(as(who.b), on, [place]);
  if (!addresses.ok) throw new Error(addresses.code);
  expect(new Uint8Array(await (await fetch(addresses.urls[place]!)).arrayBuffer())).toEqual(JPEG);

  expect(await takePhoto(as(who.b), on, place)).toEqual({ ok: true, assetId: place, defaultAlt: null });
  const [asset] = await ownerQuery('select id, original_path, filename, coalesce(display_name, filename) as name, mime, width, height, created_by, thumb_path is not null as thumb from cms.assets where tenant_id = $1', [on.id]);
  expect(asset).toEqual({ id: place, original_path: `${on.id}/${place}/img-1.jpg`, filename: 'img-1.jpg', name: 'IMG_1.jpg', mime: 'image/jpeg', width: 8, height: 6, created_by: PERSONAS.editor_labak.id, thumb: true });
  expect(await placesOf(on.id)).toEqual([expect.objectContaining({ state: 'settled', outcome: 'taken', file_name: null, sender_name: null })]);
  expect(await objectsOf('media-inbox', on.id)).toEqual([]);
  expect(await countWaitingPhotos(who.b, on.id)).toBe(0);
  // Taken again, from a page that hasn't heard, it is the same file.
  expect(await takePhoto(as(who.a), on, place)).toEqual({ ok: true, assetId: place, defaultAlt: null });
  expect(await assetsOf(on.id)).toEqual([place]);
  // And whoever sent it hears no more than that it came.
  expect(await page().arrived(link.key, place)).toEqual({ status: 200, body: { result: 'received' } });
});

describe('a signed address', () => {
  it('writes its own path, once, and nothing else', async () => {
    const { body } = await page().place(link.key);
    const url = new URL(body.url!);
    const elsewhere = [url.pathname.replace(body.place, '00000000-0000-4000-8000-00000000dead'), url.pathname.replace('media-inbox', 'media-private'), url.pathname.replace('media-inbox', 'media-public')];
    for (const path of elsewhere) expect((await put(`${url.origin}${path}${url.search}`)).ok).toBe(false);
    expect((await put(body.url!, JPEG, { 'content-type': 'text/html' })).ok).toBe(false);
    expect((await put(body.url!, new Uint8Array(20_971_521))).ok).toBe(false);
    expect(await objectsOf('media-inbox', on.id)).toEqual([]);
    expect((await put(body.url!)).ok).toBe(true);
    expect((await put(body.url!, HTML)).ok).toBe(false);
    expect((await put(body.url!, HTML, { 'x-upsert': 'true' })).ok).toBe(false);
    expect(await objectsOf('media-inbox', on.id)).toEqual([pathOf(body.place)]);
    expect(await objectsOf('media-private', on.id)).toEqual([]);
    expect(await page().arrived(link.key, body.place)).toMatchObject({ body: { result: 'received' } });
  });
  it('reads nothing back, and no session or key of a browser reads, lists, signs, writes or deletes in the bucket', async () => {
    const place = await sendPhoto(link.key);
    const { body } = await page().place(link.key);
    const token = new URL(body.url!).searchParams.get('token')!;
    const path = pathOf(place);
    for (const url of [`object/media-inbox/${path}`, `object/authenticated/media-inbox/${path}`, `object/public/media-inbox/${path}`, `object/sign/media-inbox/${path}?token=${token}`]) {
      for (const headers of [{}, await authHeaders('anon'), await authHeaders('editor_demo')]) expect((await fetch(`${env.apiUrl}/storage/v1/${url}`, { headers })).ok, url).toBe(false);
    }
    for (const client of [anonClient(), await editorClient('editor_demo')]) {
      const inbox = client.storage.from('media-inbox');
      expect((await inbox.download(path)).data).toBeNull();
      expect((await inbox.list(`${on.id}/${link.id}`)).data ?? []).toEqual([]);
      expect((await inbox.createSignedUrl(path, 60)).data).toBeNull();
      expect((await inbox.createSignedUploadUrl(`${on.id}/${link.id}/x`)).data).toBeNull();
      expect((await inbox.upload(`${on.id}/${link.id}/x`, JPEG, { contentType: 'image/jpeg' })).error).not.toBeNull();
      await inbox.remove([path]);
    }
    expect(await objectsOf('media-inbox', on.id)).toEqual([path]);
  });
  it('works still when its place is settled, and what comes on it is shown to nobody and swept', async () => {
    const { body } = await page().place(link.key);
    await put(body.url!, HTML);
    expect(await page().arrived(link.key, body.place)).toEqual({ status: 200, body: { result: 'refused', reason: 'type' } });
    expect(await objectsOf('media-inbox', on.id)).toEqual([]);
    expect((await put(body.url!)).ok).toBe(true);
    expect(await page().arrived(link.key, body.place)).toEqual({ status: 200, body: { result: 'refused', reason: null } });
    expect(await trayAddresses(as(who.a), on, [body.place])).toEqual({ ok: true, urls: {} });
    await sweep();
    expect(await objectsOf('media-inbox', on.id)).toEqual([]);
  });
  it('given again for a place whose upload failed is good, and one for a file that has come is not made', async () => {
    const { body } = await page().place(link.key);
    const again = await page().place(link.key, body.place);
    expect(again.body.place).toBe(body.place);
    expect((await put(again.body.url!)).ok).toBe(true);
    expect((await page().place(link.key, body.place)).body).toEqual({ place: body.place, url: null });
    expect(await placesOf(on.id)).toHaveLength(1);
  });
});

describe('the tray', () => {
  it('is its own tenant\'s: another\'s editor gets no address, takes nothing and declines nothing', async () => {
    const place = await sendPhoto(link.key);
    expect(await trayAddresses(as(who.stranger), on, [place])).toEqual({ ok: false, code: 'off' });
    expect(await takePhoto(as(who.stranger), on, place)).toEqual({ ok: false, code: 'gone' });
    expect(await declinePhoto(as(who.stranger), on, place)).toEqual({ ok: false, code: 'gone' });
    const other = await newTenant();
    expect(await trayAddresses(as(who.a), other, [place])).toEqual({ ok: true, urls: {} });
    expect(await takePhoto(as(who.a), other, place)).toEqual({ ok: false, code: 'gone' });
    expect(await loadWaitingPhotos(who.stranger, on.id, link.id)).toEqual([]);
    expect(await objectsOf('media-inbox', on.id)).toEqual([pathOf(place)]);
  });
  it.each<[string, () => Promise<unknown>]>([
    ['the switch is off', () => setSwitch(on.id, false)],
    ['the tenant is suspended', () => setStatus(on.id, 'suspended')],
  ])('answers nothing while %s', async (_name, shut) => {
    const place = await sendPhoto(link.key);
    await shut();
    expect(await takePhoto(as(who.a), on, place)).toEqual({ ok: false, code: 'off' });
    expect(await declinePhoto(as(who.a), on, place)).toEqual({ ok: false, code: 'off' });
    expect(await page().arrived(link.key, place)).toEqual(ENDED);
    expect(await objectsOf('media-inbox', on.id)).toEqual([pathOf(place)]);
  });
  it('declines: the file is gone at once', async () => {
    const place = await sendPhoto(link.key);
    expect(await declinePhoto(as(who.b), on, place)).toEqual({ ok: true, taken: false });
    expect(await objectsOf('media-inbox', on.id)).toEqual([]);
    expect(await takePhoto(as(who.a), on, place)).toEqual({ ok: false, code: 'gone' });
    expect(await assetsOf(on.id)).toEqual([]);
  });
  it('of two editors who take at once, one does, and there is one file', async () => {
    const place = await sendPhoto(link.key);
    const both = await Promise.all([takePhoto(as(who.a), on, place), takePhoto(as(who.b), on, place), declinePhoto(as(who.b), on, place)]);
    expect(both.filter((r) => r.ok && 'assetId' in r).length + both.filter((r) => r.ok && 'taken' in r && !r.taken).length).toBeGreaterThanOrEqual(1);
    const library = await assetsOf(on.id);
    const [row] = await placesOf(on.id);
    expect([row!.outcome, library]).toEqual(row!.outcome === 'taken' ? ['taken', [place]] : ['declined', []]);
    expect(await objectsOf('media-inbox', on.id)).toEqual([]);
  });
  it.each<[string, (editor: SupabaseClient) => SupabaseClient]>([
    ['before the file was written', (editor) => cut(editor, 'upload', 'before')],
    ['after the file was written', (editor) => cut(editor, 'upload', 'after')],
    ['after the file was registered', (editor) => cut(editor, 'register_upload', 'after')],
    ['as it was settled', (editor) => cut(editor, 'finish_photo', 'before')],
  ])('a taking that was cut short %s is finished by the next', async (_name, dying) => {
    const place = await sendPhoto(link.key);
    expect(await takePhoto(as(dying(who.a)), on, place)).toMatchObject({ ok: false });
    expect(await takePhoto(as(who.b), on, place)).toEqual({ ok: false, code: 'busy' });
    expect(await declinePhoto(as(who.b), on, place)).toEqual({ ok: false, code: 'busy' });
    await pass(on.id, '5 minutes');
    expect(await takePhoto(as(who.b), on, place)).toMatchObject({ ok: true, assetId: place });
    expect(await assetsOf(on.id)).toEqual([place]);
    expect((await objectsOf('media-private', on.id)).filter((name) => !name.includes('/thumb/'))).toEqual([`${on.id}/${place}/img-1.jpg`]);
    expect(await objectsOf('media-inbox', on.id)).toEqual([]);
  });
  it('one that was cut short after the file was registered was a taking, also when the next one declines', async () => {
    const place = await sendPhoto(link.key);
    await takePhoto(as(cut(who.a, 'register_upload', 'after')), on, place);
    await pass(on.id, '5 minutes');
    expect(await declinePhoto(as(who.b), on, place)).toEqual({ ok: true, taken: true });
    expect(await assetsOf(on.id)).toEqual([place]);
  });
});

describe('the limits, at once', () => {
  it('of 45 places asked for together, 40 are given', async () => {
    const all = await Promise.all(Array.from({ length: 45 }, () => page().place(link.key)));
    expect(all.filter((r) => r.status === 200)).toHaveLength(40);
    expect(all.filter((r) => r.status === 409 && r.body.error === 'full')).toHaveLength(5);
    expect((await page().open(link.key)).body).toMatchObject({ places_left: 0 });
  });
  it('of twelve requests made together by two editors, nine join the one there is', async () => {
    const all = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => openRequest(i % 2 ? who.a : who.b, on.id)));
    expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(9);
    for (const r of all) if (r.status === 'rejected') expect(String(r.reason)).toContain('too_many');
  });
  it('a file said to have arrived ten times together is fetched once', async () => {
    const { body } = await page().place(link.key);
    await put(body.url!);
    const all = await Promise.all(Array.from({ length: 10 }, () => page().arrived(link.key, body.place)));
    expect(all.every((r) => r.status === 200 && ['received', 'pending'].includes(r.body.result))).toBe(true);
    expect((await placesOf(on.id))[0]).toMatchObject({ state: 'waiting', judgings: 1 });
  });
  it('a place asked for as the request is closed waits, and is refused', async () => {
    const closing = await pgAs('editor_demo');
    await closing.query('select api.close_photo_request($1)', [link.id]);
    const asked = await pgAs('service');
    const hash = (await ownerQuery<{ key_hash: string }>('select key_hash from cms.photo_requests where id = $1', [link.id]))[0]!.key_hash;
    const late = asked.query(`select api.worker_reserve_photo_place($1, null, 'Jóna', 'x.jpg') as answer`, [hash]);
    await expectBlocked(asked);
    await closing.query('commit');
    expect((await late).rows).toEqual([{ answer: { result: 'closed' } }]);
    await asked.query('commit');
    expect(await placesOf(on.id)).toEqual([]);
  });
});

it('a link that ended has the answer of one there never was, on all three routes', async () => {
  const place = await sendPhoto(link.key);
  const never = newLinkKey().key;
  const ends: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
    ['off', () => setSwitch(on.id, false), () => setSwitch(on.id, true)],
    ['suspended', () => setStatus(on.id, 'suspended'), () => setStatus(on.id, 'active')],
    ['over', () => pass(on.id, '15 days'), () => pass(on.id, '-15 days')],
    ['closed', () => who.a.rpc('close_photo_request', { p_request_id: link.id }) as unknown as Promise<unknown>, async () => {}],
  ];
  for (const [name, shut, open] of ends) {
    expect((await page().open(link.key)).status, name).toBe(200);
    await shut();
    for (const key of [link.key, never]) for (const answer of [await page().open(key), await page().place(key), await page().place(key, place), await page().arrived(key, place)]) expect(answer, name).toEqual(ENDED);
    await open();
  }
});

describe('the sweep', () => {
  it('judges what nobody reported: a photo is let in, and anything else goes', async () => {
    const good = (await page().place(link.key)).body;
    const bad = (await page().place(link.key)).body;
    await put(good.url!);
    await put(bad.url!, HTML);
    await sweep();
    expect(new Set((await placesOf(on.id)).map((p) => p.state))).toEqual(new Set(['reserved']));
    await pass(on.id, '10 minutes');
    await sweep();
    expect(Object.fromEntries((await placesOf(on.id)).map((p) => [p.id, p.outcome ?? p.state]))).toEqual({ [good.place]: 'waiting', [bad.place]: 'refused' });
    expect(await objectsOf('media-inbox', on.id)).toEqual([pathOf(good.place)]);
  });
  it('takes the file whose delete failed, and leaves the one that waits', async () => {
    const [stays, goes] = [await sendPhoto(link.key), await sendPhoto(link.key)];
    const broken = (): SupabaseClient => ({ storage: { from: () => ({ remove: async () => ({ data: null, error: { name: 'down' } }) }) } }) as unknown as SupabaseClient;
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    expect(await declinePhoto({ editor: who.a, admin: broken }, on, goes)).toEqual({ ok: true, taken: false });
    expect(await objectsOf('media-inbox', on.id)).toHaveLength(2);
    await sweep();
    expect(await objectsOf('media-inbox', on.id)).toEqual([pathOf(stays)]);
  });
  it('ends what is over and deletes it after thirty days, in a suspended tenant with the switch off', async () => {
    await sendPhoto(link.key);
    await page().place(link.key);
    await setSwitch(on.id, false);
    await setStatus(on.id, 'suspended');
    await pass(on.id, '15 days');
    await sweep();
    expect((await placesOf(on.id)).map((p) => p.state).sort()).toEqual(['settled', 'waiting']);
    expect(await objectsOf('media-inbox', on.id)).toHaveLength(1);
    await pass(on.id, '30 days');
    await sweep();
    expect(await ownerQuery('select 1 from cms.photo_requests where tenant_id = $1', [on.id])).toEqual([]);
    expect(await objectsOf('media-inbox', on.id)).toEqual([]);
  });
});

it('the end of the maker\'s membership ends the link, and the tray stays for the others', async () => {
  const place = await sendPhoto(link.key);
  await ownerQuery('delete from cms.memberships where tenant_id = $1 and user_id = $2', [on.id, PERSONAS.editor_demo.id]);
  expect(await page().open(link.key)).toEqual(ENDED);
  expect(await takePhoto(as(who.a), on, place)).toEqual({ ok: false, code: 'gone' });
  expect(await loadPhotoRequests(who.b, on.id)).toEqual([expect.objectContaining({ open: false, waiting: 1 })]);
  expect(await takePhoto(as(who.b), on, place)).toMatchObject({ ok: true });
  expect(await ownerQuery('select 1 from cms.photo_requests where tenant_id = $1', [on.id])).toEqual([]);
});
