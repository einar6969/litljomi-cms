// The photo request's rule, tried in random orders of events against the local stack (decision 115; architecture §8.1). The
// events are what two editors, whoever has a link, a process that is cut short, the clock, the operator and the sweep can
// do, through the app's own code and with real files. After every one of them the rule is read from the database and Storage:
//
//   1. A request never has more than 40 places, counted from the first, whatever became of them.
//   2. A tenant never has more than ten requests.
//   3. A place's state only moves forward: reserved, then waiting or settled; waiting, then settled. Settled never changes.
//   4. A file is in the library at most once for a place, and only after an editor took it.
//   5. No address for reading is made for a place that doesn't wait, or for a session that isn't a member of its tenant.
//   6. An object in `media-inbox` that no reserved or waiting place names is gone after the next sweep.
//   7. A place is fetched for judging at most three times.
//   8. A link that never was, one that is closed, one whose days are over, one whose tenant is suspended and one whose
//      switch is off are answered alike.
//
// Each run is made by its seed alone, but for what Storage and two calls at once decide between them. A failure names the seed
// and the events up to it: `PHOTO_ORDERS_SEEDS=7 PHOTO_ORDERS_STEPS=200` runs that one again, longer.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { closeAll, ownerQuery } from '../../../../../../tests/integration/src/sql.ts';
import { newLinkKey } from '@/lib/link-key';
import { PLACES_MAX } from '@/lib/photo-request';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { MyTenant } from '@/lib/tenant';
import { createAdminClient } from '../../admin-client';
import { declinePhoto, takePhoto, trayAddresses } from '../tray';
import { assetsOf, cut, forgetTenants, HTML, newTenant, objectsOf, openRequest, pass, placesOf, put, sender, setStatus, setSwitch, signIn, sweep, type Editors, type Link, type PlaceRow } from './inbox-stack';

const SEEDS = (process.env.PHOTO_ORDERS_SEEDS ?? '1,2,3,4,5,6,7,8').split(',').map(Number);
const STEPS = Number(process.env.PHOTO_ORDERS_STEPS ?? 120);

/** An id of nothing. */
const NOTHING = '00000000-0000-4000-8000-00000000dead';

/** Mulberry32: the same numbers for the same seed. */
const randomOf = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

let who: Editors;
beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  who = await signIn();
  // A taking that is cut short says so, each time.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(async () => {
  vi.restoreAllMocks();
  await forgetTenants();
  vi.unstubAllEnvs();
  await closeAll();
});

/** What a run has seen: which kinds of end came about, so that a run that tries nothing doesn't pass for one that does. */
const seen = new Set<string>();

async function run(seed: number): Promise<void> {
  const random = randomOf(seed);
  const pick = <T>(all: readonly T[]): T | undefined => all[Math.floor(random() * all.length)];
  const tenant: MyTenant = await newTenant();
  const real = createAdminClient();
  /** How often each path was fetched to be judged. */
  const fetched = new Map<string, number>();
  const counting = {
    rpc: (fn: string, args: Record<string, unknown>) => real.rpc(fn, args),
    storage: {
      from: (bucket: string) => {
        const files = real.storage.from(bucket);
        return {
          createSignedUploadUrl: files.createSignedUploadUrl.bind(files),
          remove: files.remove.bind(files),
          download: (path: string) => (fetched.set(path, (fetched.get(path) ?? 0) + 1), files.download(path)),
        };
      },
    },
  } as unknown as SupabaseClient;
  const page = sender(counting);

  const links: Link[] = [];
  /** Every address ever given: none can be taken back. */
  const addresses: string[] = [];
  /** The places an editor has tried to take. */
  const tried = new Set<string>();
  const known = new Map<string, PlaceRow>();
  const events: string[] = [];
  let on = true;
  let active = true;
  let swept = false;
  /** Whether the event is one that may delete a photo that waited: the sweep; and the photos an editor took or declined in it. */
  let tended = false;
  const acted = new Set<string>();

  const editor = () => (random() < 0.5 ? who.a : who.b);
  const some = (state?: PlaceRow['state']) => pick([...known.values()].filter((p) => state === undefined || p.state === state));
  /** One of the latest, mostly: the older a link is, the likelier it is to be over. */
  const aLink = () => pick(random() < 0.7 ? links.slice(-3) : links);
  const keyOf = (place: PlaceRow) => links.find((l) => l.id === place.request_id)?.key ?? newLinkKey().key;
  const take = (place: PlaceRow, as = editor()) => (tried.add(place.id), acted.add(place.id), takePhoto({ editor: as, admin: createAdminClient }, tenant, place.id));
  const decline = (place: PlaceRow) => (acted.add(place.id), declinePhoto({ editor: editor(), admin: createAdminClient }, tenant, place.id));
  const place = async (link: Link) => {
    const { body } = await page.place(link.key);
    if (body.url) addresses.push(body.url);
    return body;
  };

  const all: [name: string, weight: number, act: () => Promise<unknown>][] = [
    ['a request is opened', 3, async () => links.push(await openRequest(editor(), tenant.id).catch((e: Error) => (seen.add(e.message.trim()), { id: '', key: newLinkKey().key })))],
    ['four are opened at once', 4, async () => {
      const made = await Promise.allSettled(Array.from({ length: 4 }, () => openRequest(editor(), tenant.id)));
      for (const m of made) if (m.status === 'fulfilled') links.push(m.value);
        else seen.add((m.reason as Error).message);
    }],
    ['a photo is sent and said to have arrived', 10, async () => {
      const link = aLink();
      const placed = link && (await place(link));
      if (!placed?.url) return;
      await put(placed.url);
      await page.arrived(link!.key, placed.place);
    }],
    ['something else is sent, and said to have arrived', 2, async () => {
      const link = aLink();
      const placed = link && (await place(link));
      if (!placed?.url) return;
      await put(placed.url, HTML);
      await page.arrived(link!.key, placed.place);
    }],
    ['a photo is sent, and the page closed', 4, async () => {
      const link = aLink();
      const placed = link && (await place(link));
      if (placed?.url) await put(placed.url);
    }],
    ['a place is reserved, and nothing sent', 3, async () => { const link = aLink(); if (link) await place(link); }],
    ['forty-five places are asked for at once', 2, async () => { const link = aLink(); if (link) for (const { error } of await Promise.all(Array.from({ length: 45 }, () => place(link)))) if (error) seen.add(error); }],
    ['another address is asked for', 3, async () => { const p = some(); if (p) { const { body } = await page.place(keyOf(p), p.id); if (body.url) addresses.push(body.url); } }],
    ['something comes on an address given long ago', 5, async () => { const url = pick(addresses); if (url) await put(url, random() < 0.5 ? HTML : undefined); }],
    ['a file is said to have arrived', 6, async () => { const p = some('reserved') ?? some(); if (p) await page.arrived(keyOf(p), p.id); }],
    ['it is said three times at once', 3, async () => { const p = some('reserved') ?? some(); if (p) await Promise.all([1, 2, 3].map(() => page.arrived(keyOf(p), p.id))); }],
    ['a judging is cut short', 4, async () => { const p = some('reserved'); if (p) { const { data } = await real.rpc('worker_claim_photo_judging', { p_place_id: p.id, p_key_hash: null }); if ((data as { result: string }).result === 'claimed') fetched.set(p.path, (fetched.get(p.path) ?? 0) + 1); } }],
    ['a photo is taken', 5, async () => { const p = some('waiting') ?? some(); if (p) await take(p); }],
    ['two editors take one', 3, async () => { const p = some('waiting') ?? some(); if (p) await Promise.all([take(p, who.a), take(p, who.b)]); }],
    ['one takes and one declines', 3, async () => { const p = some('waiting'); if (p) await Promise.all([take(p), decline(p)]); }],
    ['a taking is cut short', 6, async () => {
      const p = some('waiting');
      const [at, when] = pick([['upload', 'before'], ['upload', 'after'], ['register_upload', 'after'], ['finish_photo', 'before'], ['finish_photo', 'after']] as const)!;
      if (p) await take(p, cut(editor(), at, when));
    }],
    ['a taking is cut short once the file is registered, and another editor comes to it five minutes later', 4, async () => {
      const p = some('waiting');
      if (!p) return;
      await take(p, cut(editor(), 'register_upload', 'after'));
      await pass(tenant.id, '5 minutes');
      await (random() < 0.7 ? decline(p) : take(p));
    }],
    ['a photo is declined', 3, async () => { const p = some('waiting') ?? some(); if (p) await decline(p); }],
    ['a stranger to the tenant takes and declines', 1, async () => { const p = some('waiting'); if (p) { await takePhoto({ editor: who.stranger, admin: createAdminClient }, tenant, p.id); await declinePhoto({ editor: who.stranger, admin: createAdminClient }, tenant, p.id); } }],
    ['a request is closed', 2, async () => { await editor().rpc('close_photo_request', { p_request_id: aLink()?.id || NOTHING }); }],
    ['a request is closed as photos come and go', 2, async () => {
      const link = aLink();
      const p = some('waiting');
      const q = some('reserved');
      await Promise.all([link && editor().rpc('close_photo_request', { p_request_id: link.id || NOTHING }), link && place(link), p && take(p), q && page.arrived(keyOf(q), q.id)]);
    }],
    ['five minutes pass', 6, () => pass(tenant.id, '5 minutes')],
    ['eleven minutes pass', 4, () => pass(tenant.id, '11 minutes')],
    ['twenty-seven hours pass', 2, () => pass(tenant.id, '27 hours')],
    ['six days pass', 2, () => pass(tenant.id, '6 days')],
    ['thirty days pass', 1, () => pass(tenant.id, '30 days')],
    ['the switch is turned', 3, () => setSwitch(tenant.id, (on = !on))],
    ['the tenant is suspended, or active again', 2, () => setStatus(tenant.id, (active = !active) ? 'active' : 'suspended')],
    ['the sweep', 9, async () => { swept = true; tended = true; await sweep(counting); }],
    ['the sweep, twice at once, and a photo said to have arrived', 2, async () => {
      tended = true;
      const p = some('reserved');
      await Promise.all([sweep(counting), sweep(counting), p && page.arrived(keyOf(p), p.id)]);
    }],
  ];
  const deck = all.flatMap(([name, weight, act]) => Array.from({ length: weight }, () => ({ name, act })));

  const check = async () => {
    const rows = await placesOf(tenant.id);
    const requests = await ownerQuery<{ id: string; open: boolean }>('select id, closed_at is null and ends_at > now() as open from cms.photo_requests where tenant_id = $1', [tenant.id]);
    const library = await assetsOf(tenant.id);
    const waiting = rows.filter((p) => p.state === 'waiting').map((p) => p.id);

    // 1 and 2.
    for (const { id } of requests) expect(rows.filter((p) => p.request_id === id).length, 'rule 1').toBeLessThanOrEqual(40);
    expect(requests.length, 'rule 2').toBeLessThanOrEqual(10);
    // 3. And a request is deleted only when nothing of it waits: what waited has been settled by an editor, or by the sweep.
    for (const now of rows) {
      const was = known.get(now.id);
      if (was?.state === 'waiting') expect(now.state, 'rule 3').not.toBe('reserved');
      if (was?.state === 'settled') expect([now.state, now.outcome], 'rule 3').toEqual(['settled', was.outcome]);
      if (now.state === 'settled') {
        expect([now.file_name, now.sender_name], 'a settled place keeps neither name').toEqual([null, null]);
        // 4, seen from the place.
        expect(library.includes(now.id), 'rule 4').toBe(now.outcome === 'taken');
        seen.add(now.outcome!);
      }
    }
    for (const was of known.values()) if (was.state === 'waiting' && !rows.some((p) => p.id === was.id)) expect(tended || acted.has(was.id), 'only an editor, or the sweep in time, settles what waits').toBe(true);
    // 4.
    for (const id of library) expect(tried.has(id), 'rule 4').toBe(true);
    expect(new Set(library).size, 'rule 4').toBe(library.length);
    const originals = (await objectsOf('media-private', tenant.id)).filter((path) => !path.includes('/thumb/')).map((path) => path.split('/')[1]!);
    expect(new Set(originals).size, 'rule 4').toBe(originals.length);
    // 5.
    const ids = [...new Set([...rows.map((p) => p.id), ...known.keys()])];
    if (ids.length > 0) {
      expect(await trayAddresses({ editor: who.stranger, admin: createAdminClient }, tenant, ids.slice(0, PLACES_MAX)), 'rule 5').toEqual({ ok: false, code: 'off' });
      const given: string[] = [];
      // As many at a time as the action takes; far more don't fit in the address of the question.
      for (let from = 0; from < ids.length; from += PLACES_MAX) {
        const signed = await trayAddresses({ editor: who.b, admin: createAdminClient }, tenant, ids.slice(from, from + PLACES_MAX));
        expect(signed.ok ? 'signed' : signed.code, 'rule 5').toBe(on ? 'signed' : 'off');
        if (signed.ok) given.push(...Object.keys(signed.urls));
      }
      expect(given.sort(), 'rule 5').toEqual(on ? [...waiting].sort() : []);
    }
    // 6.
    if (swept) {
      const named = new Set(rows.filter((p) => p.state !== 'settled').map((p) => p.path));
      expect((await objectsOf('media-inbox', tenant.id)).filter((path) => !named.has(path)), 'rule 6').toEqual([]);
      seen.add('swept');
    }
    // 7.
    for (const [path, times] of fetched) expect(times, `rule 7: ${path}`).toBeLessThanOrEqual(3);
    // 8.
    const never = newLinkKey().key;
    const link = pick(links);
    if (link) {
      const open = on && active && requests.some((r) => r.id === link.id && r.open);
      expect((await page.open(link.key)).status, 'rule 8').toBe(open ? 200 : 404);
      if (!open) {
        seen.add('not open');
        const p = rows.find((row) => row.request_id === link.id)?.id ?? NOTHING;
        const answers = async (key: string) => [await page.open(key), await page.place(key), await page.place(key, p), await page.arrived(key, p)];
        expect(await answers(link.key), 'rule 8').toEqual(await answers(never));
      }
    }
    // What is gone is remembered as it last was, and asked about again.
    for (const now of rows) known.set(now.id, now);
    for (const [id, was] of known) if (!rows.some((p) => p.id === id) && was.state !== 'settled') known.set(id, { ...was, state: 'settled' });
  };

  links.push(await openRequest(who.a, tenant.id));
  for (let step = 0; step < STEPS; step++) {
    // Neither is for long: while one lasts, nearly nothing else happens.
    const back = random() < 0.3 && (!on ? 'the switch is turned' : !active ? 'the tenant is suspended, or active again' : null);
    const { name, act } = back ? deck.find((event) => event.name === back)! : pick(deck)!;
    events.push(name);
    swept = tended = false;
    acted.clear();
    try {
      await act();
      await check();
    } catch (error) {
      throw new Error(`seed ${seed}, event ${step + 1} (${name}): ${error instanceof Error ? error.message : String(error)}\n${events.join('\n')}`, { cause: error });
    }
  }
}

describe('the rule holds in any order', () => {
  it.each(SEEDS)('seed %i', { timeout: 600_000 }, run);
  it.skipIf(process.env.PHOTO_ORDERS_SEEDS !== undefined)('and the runs came to every end there is', () => {
    expect([...seen].sort()).toEqual(expect.arrayContaining(['declined', 'expired', 'full', 'not open', 'refused', 'swept', 'taken', 'too_many']));
  });
});
