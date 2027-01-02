// An address chosen before the first publication (decision 122.6; migration 20270106100000_chosen_address), against the
// local stack, through the code the editor's pages and the worker run. The rule is docs/plans/chosen-address.md; every
// order it names is run once, as written, then random orders of everything that can happen to an entry, and the rest force what an order
// of events alone can't show: two sessions at once. What the database itself refuses is in
// supabase/tests/database/159_chosen_address.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defineModule, defineType, text, type ModuleManifest } from '@litljomi/cms-schema';
import { editorApiClient, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';
import { PERSONAS } from '../../../../../../tests/integration/src/fixtures.ts';
import { closeAll, closeClient, expectBlocked, ownerQuery, pgAs } from '../../../../../../tests/integration/src/sql.ts';
import { slugFits, syncSlug } from '@/editor/server/auto-slug';
import { addressAfterRestore, chooseAddress, giveUpAddress, readAddress } from '@/editor/server/chosen-address';
import { copyEntry } from '@/editor/server/copy-entry';
import { loadEntryContext } from '@/editor/server/entry-context';
import { takeBackDraft } from '@/editor/server/replaced-drafts';
import { restoreRevision } from '@/editor/server/restore-revision';
import { makeEntry, saveDraftIn } from '@/editor/server/save-draft';
import { updateDraftSchema } from '@/editor/server/update-draft-schema';
import { slugBase } from '@/editor/slug';
import { modules } from '@/modules/registry';
import { processRequestById } from '../process-request';

let editor: SupabaseClient<any, 'api'>;
const registered: ModuleManifest[] = [];
const tenants: string[] = [];

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.apiUrl);
  vi.stubEnv('SUPABASE_SECRET_KEY', env.secretKey);
  editor = await editorApiClient('editor_demo');
});
afterAll(async () => {
  await ownerQuery(`delete from cms.feature_switches where tenant_id = any($1)`, [tenants]);
  for (const id of tenants) await admin('admin_set_tenant_status', { p_tenant_id: id, p_status: 'suspended' });
  for (const m of registered) modules.splice(modules.indexOf(m), 1);
  vi.unstubAllEnvs();
  await closeAll();
});

async function admin<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await secretClient().schema('api').rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
  return data as T;
}
/** An editor's call: what it answers, or the refusal's message. */
async function call(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; refused: string | null }> {
  const { data, error } = await editor.rpc(fn, args);
  return { data, refused: error?.message ?? null };
}

const work = defineType({
  name: 'work',
  version: 2,
  label: 'Verk',
  fields: { title: text({ label: 'Titill', required: true }), note: text({ label: 'Athugasemd' }) },
  preview: { title: 'title' },
  orderBy: 'title',
  transforms: { 1: (data) => ({ ...(data as Record<string, unknown>), note: 'fært' }) },
});

async function start(chooses = true): Promise<{ id: string; slug: string }> {
  const slug = `adr-${randomUUID().slice(0, 8)}`;
  const module = defineModule({
    tenant: slug,
    locale: 'is',
    branding: { name: slug },
    types: [work],
    structure: [{ type: 'work', label: 'Verk' }],
    site: { work: { path: (e) => `/verk/${e.slug}/`, ...(chooses && { chooseAddress: true as const }), checks: () => [] } },
  });
  modules.push(module);
  registered.push(module);
  const id = await admin<string>('admin_create_tenant', { p_slug: slug, p_name: `Vefur ${slug}` });
  tenants.push(id);
  await admin('admin_add_membership', { p_tenant_id: id, p_user_id: PERSONAS.editor_demo.id });
  await ownerQuery(`insert into cms.feature_switches (feature, tenant_id) values ('scheduled_publishing', $1)`, [id]);
  return { id, slug };
}

type Row = { id: string; slug: string | null; chosen: boolean; title: string; version: number; first: boolean; live: boolean; trashed: boolean; waits: boolean; scheduled: boolean; asked: boolean };
/** Every entry of the tenant as it stands, in the order they were made. */
const rowsOf = (tenantId: string) =>
  ownerQuery<Row>(
    `select e.id, e.slug, e.slug_chosen as chosen, d.title, d.version, e.first_published_at is not null as first, e.published_rev_id is not null as live, e.archived_at is not null as trashed,
       exists (select 1 from cms.entry_schedules s where s.entry_id = e.id and s.action = 'publish') as waits,
       exists (select 1 from cms.publish_requests r where r.entry_id = e.id and r.action = 'publish' and r.scheduled_for is not null and r.status in ('pending', 'validating')) as scheduled,
       exists (select 1 from cms.publish_requests r where r.entry_id = e.id and r.action = 'publish' and r.scheduled_for is null and r.status in ('pending', 'validating')) as asked
     from cms.entries e join cms.drafts d on d.entry_id = e.id where e.tenant_id = $1 order by e.created_at, e.id`,
    [tenantId],
  );
const create = async (tenantId: string, title: string): Promise<string> => {
  const made = await makeEntry(editor, tenantId, work, { key: randomUUID(), data: { title } });
  if (!made.ok) throw new Error(made.code);
  return made.entryId;
};
const save = async (id: string, title: string, version: number, over = false, context?: Awaited<ReturnType<typeof loadEntryContext>>) =>
  saveDraftIn(editor, (context ?? (await loadEntryContext(editor, id)))!, { entry: { expectedVersion: version, over }, data: { title }, schemaVersion: 2 });
const pending = (tenantId: string) => ownerQuery<{ id: string }>(`select id from cms.publish_requests where tenant_id = $1 and status = 'pending' order by requested_at, id`, [tenantId]);

/** A small generator with a seed, so that an order that fails can be run again. */
function randomFrom(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 2 ** 32) * n);
  };
}

const TITLES = ['Höfnin', 'Brúin', 'Höfnin 2', 'Vitinn'];
const TYPED = ['Höfnin', 'bruin', 'Eigið val!', 'vitinn-2'];
const EVENTS = ['save', 'save', 'save', 'stale', 'over', 'takeBack', 'transform', 'choose', 'choose', 'choose', 'giveUp', 'giveUp', 'schedule', 'unschedule', 'fire', 'ask', 'work', 'work', 'withdraw', 'trash', 'trash', 'revision', 'copy'] as const;

/** What the rule says of one entry's address after an event; every other entry's is as it was. */
type Expected = { address: { slug: string | null; chosen: boolean }; answer?: string };

type Play = { event: (typeof EVENTS)[number]; entry: number; title: string; typed: string };

/** One event, held to the rule. What it was, for the orders below; null where it can't happen to the entry as it stands. */
async function happens(tenant: { id: string }, before: Row[], { event, entry, title, typed }: Play, name: string, story: string[]): Promise<string[] | null> {
  const e = before[entry]!;
  const free = (slug: string) => !before.some((o) => o.id !== e.id && !o.trashed && o.slug === slug);
  const numbered = (base: string) => (free(base) ? base : [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `${base}-${n}`).find(free)!);
  const as = { slug: e.slug, chosen: e.chosen };
  /** What a save that went through leaves. */
  const followed = (to: string) => (e.first || e.chosen || slugFits(e.slug, slugBase(to)) ? as : { slug: numbered(slugBase(to)), chosen: false });
  const locked = e.waits || e.scheduled;
  let answer = '';
  let expected: Expected = { address: as };
  let made: Row | undefined;

  if (event === 'save' || event === 'over') {
    if (e.trashed) return null;
    const saved = await save(e.id, title, e.version, event === 'over');
    answer = saved.ok ? 'ok' : saved.code;
    expected = locked ? { address: as, answer: 'draft_locked' } : { address: followed(title), answer: 'ok' };
  } else if (event === 'stale') {
    // The save read the entry before the choice was made, and lands after it.
    if (e.trashed || e.first || locked || e.asked) return null;
    const context = await loadEntryContext(editor, e.id);
    const chose = await chooseAddress(editor, e.id, typed);
    const saved = await save(e.id, title, e.version, false, context);
    answer = `${chose.ok ? 'ok' : chose.code} ${saved.ok ? 'ok' : saved.code}`;
    const slug = slugBase(typed);
    expected = free(slug) ? { address: { slug, chosen: true }, answer: 'ok ok' } : { address: followed(title), answer: 'taken ok' };
  } else if (event === 'takeBack') {
    const [copy] = await ownerQuery<{ id: string }>(`select id from cms.replaced_drafts where entry_id = $1 order by replaced_at desc limit 1`, [e.id]);
    if (!copy || e.trashed) return null;
    const taken = await takeBackDraft(editor, e.id, copy.id, e.version, 2);
    answer = taken.ok ? 'ok' : 'refused';
    expected = { address: as, answer: locked ? 'refused' : 'ok' };
  } else if (event === 'transform') {
    if (e.trashed || locked) return null;
    await ownerQuery(`update cms.drafts set schema_version = 1, version = version + 1 where entry_id = $1`, [e.id]);
    const done = await updateDraftSchema(editor, e.id, e.version + 1);
    answer = done.ok ? 'ok' : done.code;
    expected = { address: as, answer: 'ok' };
  } else if (event === 'revision') {
    const [revision] = await ownerQuery<{ id: string }>(`select id from cms.revisions where entry_id = $1 order by random() limit 1`, [e.id]);
    if (!revision || e.trashed) return null;
    const done = await restoreRevision(editor, e.id, revision.id, e.version, 2);
    answer = done.ok ? 'ok' : 'refused';
    expected = { address: as, answer: locked ? 'refused' : 'ok' };
  } else if (event === 'choose') {
    const slug = slugBase(typed);
    const chose = await chooseAddress(editor, e.id, typed);
    answer = chose.ok ? 'ok' : chose.code;
    if (e.first) expected.answer = 'published';
    else if (e.trashed) expected.answer = 'trashed';
    else if (e.asked || e.scheduled) expected.answer = 'publishing';
    else if (e.waits) expected.answer = 'scheduled';
    else if (e.chosen && e.slug === slug) expected.answer = 'ok';
    else if (!free(slug)) expected.answer = 'taken';
    else expected = { address: { slug, chosen: true }, answer: 'ok' };
    if (chose.ok) expect(chose.address).toEqual({ before: '/verk/', after: '/', slug, chosen: true, offered: true });
  } else if (event === 'giveUp') {
    const gave = await giveUpAddress(editor, e.id);
    answer = gave.ok ? 'ok' : gave.code;
    if (e.first) expected.answer = 'published';
    else if (e.trashed) expected.answer = 'trashed';
    else if (!e.chosen) expected.answer = 'ok';
    else if (e.asked || e.scheduled) expected.answer = 'publishing';
    else if (e.waits) expected.answer = 'scheduled';
    else expected = { address: { slug: numbered(slugBase(e.title)), chosen: false }, answer: 'ok' };
  } else if (event === 'schedule') {
    answer = (await call('schedule_publish', { p_entry_id: e.id, p_expected_version: e.version, p_due_at: new Date(Date.now() + 30 * 60_000).toISOString() })).refused ?? 'ok';
  } else if (event === 'unschedule') {
    await call('unschedule_publish', { p_entry_id: e.id });
  } else if (event === 'fire') {
    if (!e.waits) return null;
    await ownerQuery(`update cms.entry_schedules set due_at = due_at - interval '31 minutes', set_at = set_at - interval '31 minutes' where entry_id = $1`, [e.id]);
    await admin('worker_fire_schedules', { p_limit: 50 });
  } else if (event === 'ask') {
    answer = (await call('request_publish', { p_entry_id: e.id, p_expected_draft_version: e.version })).refused ?? 'ok';
  } else if (event === 'withdraw') {
    await call('request_unpublish', { p_entry_id: e.id });
  } else if (event === 'work') {
    for (const { id } of await pending(tenant.id)) await processRequestById(id);
  } else if (event === 'trash') {
    answer = (await call(e.trashed ? 'restore_entry' : 'trash_entry', { p_entry_id: e.id })).refused ?? 'ok';
    const lost = e.trashed && e.slug !== null && !free(e.slug);
    if (lost) expected = e.first ? { address: as, answer: 'slug_taken' } : { address: { slug: null, chosen: false }, answer: 'ok' };
    else expected.answer = 'ok';
  } else {
    if (e.trashed || before.length >= 6) return null;
    const copied = await copyEntry(editor, e.id, randomUUID());
    if (!copied.ok) throw new Error(copied.code);
    made = { ...e, id: copied.href.split('/').at(-1)!, slug: numbered(slugBase(e.title)), chosen: false };
    // The source holds its own address against the copy.
    if (!e.trashed && e.slug === made.slug) made.slug = [2, 3, 4, 5, 6, 7, 8].map((n) => `${slugBase(e.title)}-${n}`).find((s) => free(s) && s !== e.slug)!;
  }

  story.push(`${event}:${before.indexOf(e)}:${title}:${typed} → ${answer}`);
  const where = `${name}:\n${story.join('\n')}\n`;
  if (expected.answer !== undefined) expect(answer, where).toBe(expected.answer);
  const wanted = before.map((o) => ({ id: o.id, slug: o.id === e.id ? expected.address.slug : o.slug, chosen: o.id === e.id ? expected.address.chosen : o.chosen }));
  if (made) wanted.push({ id: made.id, slug: made.slug, chosen: false });
  const after = await rowsOf(tenant.id);
  expect(after.map(({ id, slug, chosen }) => ({ id, slug, chosen })), where).toEqual(wanted);
  // Said again without the model: what has once been published has its address for good, and two live ones never share one.
  for (const o of before.filter((o) => o.first)) expect(after.find((a) => a.id === o.id), where).toMatchObject({ slug: o.slug, chosen: o.chosen, first: true });
  const held = after.filter((a) => !a.trashed && a.slug !== null).map((a) => a.slug);
  expect(new Set(held).size, where).toBe(held.length);
  const met = [`${event} ${answer}`.trim()];
  if (event === 'trash' && e.chosen && expected.address.slug === null) met.push('restore that loses its address');
  if (e.chosen && !e.first) met.push(`${event} of a chosen one`);
  return met;
}

/** A tenant with three entries, at the addresses `hofnin`, `bruin` and `hofnin-2`, for one order of events. */
async function orderOf(play: (tenant: { id: string }) => Promise<void>): Promise<void> {
  const tenant = await start();
  for (const title of TITLES.slice(0, 3)) await create(tenant.id, title);
  await play(tenant);
  // Nothing is left to wait: the sweep takes ten requests a run, of any tenant, and the files after this one sweep.
  await ownerQuery('delete from cms.entry_schedules where tenant_id = $1', [tenant.id]);
  for (const { id } of await pending(tenant.id)) await processRequestById(id);
}

/**
 * The orders the rule says something of, each by itself and every time, so that none is left to chance. The last event of each
 * must be what its name says. `of a chosen one`: the address was chosen, and the entry never published.
 */
const ORDERS: readonly [reaches: string, ...events: [event: Play['event'], entry: number, text?: string][]][] = [
  ['choose ok', ['choose', 0, 'Eigið val!']],
  ['choose ok', ['schedule', 0], ['unschedule', 0], ['choose', 0, 'Eigið val!']],
  ['choose taken', ['choose', 0, 'bruin']],
  ['choose published', ['choose', 0, 'Eigið val!'], ['ask', 0], ['work', 0], ['choose', 0, 'vitinn-2']],
  ['choose published', ['choose', 0, 'Eigið val!'], ['ask', 0], ['work', 0], ['withdraw', 0], ['work', 0], ['choose', 0, 'vitinn-2']],
  ['choose scheduled', ['schedule', 0], ['choose', 0, 'Eigið val!']],
  ['choose publishing', ['ask', 0], ['choose', 0, 'Eigið val!']],
  ['choose publishing', ['schedule', 0], ['fire', 0], ['choose', 0, 'Eigið val!']],
  ['choose trashed', ['trash', 0], ['choose', 0, 'Eigið val!']],
  ['giveUp ok', ['choose', 0, 'Eigið val!'], ['giveUp', 0]],
  ['giveUp published', ['choose', 0, 'Eigið val!'], ['ask', 0], ['work', 0], ['giveUp', 0]],
  ['giveUp scheduled', ['choose', 0, 'Eigið val!'], ['schedule', 0], ['giveUp', 0]],
  ['giveUp publishing', ['choose', 0, 'Eigið val!'], ['ask', 0], ['giveUp', 0]],
  ['giveUp publishing', ['choose', 0, 'Eigið val!'], ['schedule', 0], ['fire', 0], ['giveUp', 0]],
  ['giveUp trashed', ['choose', 0, 'Eigið val!'], ['trash', 0], ['giveUp', 0]],
  ['stale ok ok', ['stale', 0, 'Eigið val!']],
  ['save of a chosen one', ['choose', 0, 'Eigið val!'], ['save', 0, 'Vitinn']],
  ['over of a chosen one', ['choose', 0, 'Eigið val!'], ['over', 0, 'Vitinn']],
  ['takeBack of a chosen one', ['choose', 0, 'Eigið val!'], ['over', 0, 'Vitinn'], ['takeBack', 0]],
  ['transform of a chosen one', ['choose', 0, 'Eigið val!'], ['transform', 0]],
  ['revision ok', ['choose', 0, 'Eigið val!'], ['ask', 0], ['work', 0], ['save', 0, 'Vitinn'], ['revision', 0]],
  ['copy of a chosen one', ['choose', 0, 'Eigið val!'], ['copy', 0]],
  ['trash of a chosen one', ['choose', 0, 'Eigið val!'], ['trash', 0], ['trash', 0]],
  ['restore that loses its address', ['choose', 0, 'Eigið val!'], ['trash', 0], ['choose', 1, 'Eigið val!'], ['trash', 0]],
];

describe('the rule (docs/plans/chosen-address.md)', () => {
  it.each(ORDERS.map(([reaches, ...events]) => ({ reaches, by: events.map(([event]) => event).join(', '), events })))('holds in a known order: $reaches, by $by', async ({ reaches, events }) => {
    await orderOf(async (tenant) => {
      const story: string[] = [];
      let met: string[] | null = null;
      for (const [event, entry, text = 'Vitinn'] of events) {
        met = await happens(tenant, await rowsOf(tenant.id), { event, entry, title: text, typed: text }, reaches, story);
        expect(met, `${event} could not happen after\n${story.join('\n')}`).not.toBeNull();
      }
      expect(met, story.join('\n')).toContain(reaches);
    });
  });

  // The search for what nobody thought of: which orders these reach is chance, so nothing is asked of that.
  it('holds after every one of random orders of events', { timeout: 240_000 }, async () => {
    const first = Number(process.env.ADDRESS_SEED ?? Math.floor(Math.random() * 1e9));
    for (let seed = first; seed < first + 6; seed += 1) {
      await orderOf(async (tenant) => {
        const pick = randomFrom(seed);
        const story: string[] = [];
        for (let step = 0; step < 70; step += 1) {
          const before = await rowsOf(tenant.id);
          const entry = pick(before.length);
          await happens(tenant, before, { event: EVENTS[pick(EVENTS.length)]!, entry, title: TITLES[pick(TITLES.length)]!, typed: TYPED[pick(TYPED.length)]! }, `seed ${seed}, step ${step}`, story);
        }
      });
    }
  });
});

describe('two at once', () => {
  it('a choice waits for a time being set, and is then refused; the address published is the one that was there', async () => {
    const tenant = await start();
    const id = await create(tenant.id, 'Höfnin');
    const [setter, chooser] = [await pgAs('editor_demo'), await pgAs('editor_demo')];
    try {
      await setter.query(`select api.schedule_publish($1, 1, now() + interval '1 hour')`, [id]);
      const late = chooser.query(`select api.choose_slug($1, 'onnur', true)`, [id]).then(() => 'chosen', (error: Error) => error.message);
      await expectBlocked(chooser);
      await setter.query('commit');
      expect(await late).toBe('draft_locked');
    } finally {
      await closeClient(setter);
      await closeClient(chooser);
    }
    expect(await rowsOf(tenant.id)).toMatchObject([{ slug: 'hofnin', chosen: false }]);
  });

  it('a choice that waits for the commit of the first publication is refused', async () => {
    const tenant = await start();
    const id = await create(tenant.id, 'Höfnin');
    const { data: request } = await call('request_publish', { p_entry_id: id, p_expected_draft_version: 1 });
    await admin('worker_claim_request', { p_request_id: request });
    const [worker, chooser] = [await pgAs('service'), await pgAs('editor_demo')];
    try {
      await worker.query(`select api.worker_commit_publish($1, 1, 2, 'Höfnin', null)`, [request]);
      const late = chooser.query(`select api.choose_slug($1, 'onnur', true)`, [id]).then(() => 'chosen', (error: Error) => error.message);
      await expectBlocked(chooser);
      await worker.query('commit');
      expect(await late).toBe('slug_locked');
    } finally {
      await closeClient(worker);
      await closeClient(chooser);
    }
  });

  it('a save that lands as the choice is given up leaves the address of the newest title', async () => {
    const tenant = await start();
    const id = await create(tenant.id, 'Höfnin');
    await chooseAddress(editor, id, 'valin');
    // The save goes through after the old title was read and before the choice is given up, and is refused the address.
    const between = new Proxy(editor, {
      get(client, key) {
        if (key !== 'rpc') return Reflect.get(client, key) as unknown;
        return async (fn: string, args: Record<string, unknown>) => {
          if (fn === 'choose_slug') await save(id, 'Brúin', 1);
          return client.rpc(fn, args);
        };
      },
    });
    expect(await giveUpAddress(between, id)).toMatchObject({ ok: true, address: { slug: 'bruin', chosen: false } });
  });
});

describe('the trash', () => {
  it('an entry restored without its address gets the one its title makes, with a number if that is taken', async () => {
    const tenant = await start();
    const [id, other] = [await create(tenant.id, 'Höfnin'), await create(tenant.id, 'Brúin')];
    await chooseAddress(editor, id, 'valin');
    await call('trash_entry', { p_entry_id: id });
    await chooseAddress(editor, other, 'valin');
    await create(tenant.id, 'Höfnin');
    await call('restore_entry', { p_entry_id: id });
    await addressAfterRestore(editor, (await loadEntryContext(editor, id))!);
    expect((await rowsOf(tenant.id)).map(({ slug, chosen }) => [slug, chosen])).toEqual([['hofnin-2', false], ['valin', true], ['hofnin', false]]);
  });
});

describe('a module that does not allow it', () => {
  it('offers no address, changes none, and its entries follow their titles', async () => {
    const tenant = await start(false);
    const id = await create(tenant.id, 'Höfnin');
    expect(await readAddress(editor, id)).toBeNull();
    expect(await chooseAddress(editor, id, 'valin')).toEqual({ ok: false, code: 'error' });
    expect(await giveUpAddress(editor, id)).toEqual({ ok: false, code: 'error' });
    await save(id, 'Brúin', 1);
    expect(await rowsOf(tenant.id)).toMatchObject([{ slug: 'bruin', chosen: false }]);
  });

  it('once it did: an address that was chosen stays and can be given up, which ends it', async () => {
    const tenant = await start();
    const id = await create(tenant.id, 'Höfnin');
    await chooseAddress(editor, id, 'valin');
    delete modules.find((m) => m.tenant === tenant.slug)!.site.work!.chooseAddress;
    expect(await readAddress(editor, id)).toMatchObject({ slug: 'valin', chosen: true, offered: false });
    expect(await chooseAddress(editor, id, 'onnur')).toEqual({ ok: false, code: 'error' });
    await save(id, 'Brúin', 1);
    expect(await giveUpAddress(editor, id)).toEqual({ ok: true, address: null });
    expect(await rowsOf(tenant.id)).toMatchObject([{ slug: 'bruin', chosen: false }]);
  });

  it('a member who calls the database by themself can make the slug of their own unpublished entry stay, and nothing else', async () => {
    const tenant = await start(false);
    const id = await create(tenant.id, 'Höfnin');
    expect((await call('choose_slug', { p_entry_id: id, p_slug: 'valin', p_chosen: true })).refused).toBeNull();
    await syncSlug(editor, id, 'valin', 'Brúin');
    expect(await rowsOf(tenant.id)).toMatchObject([{ slug: 'valin', chosen: true }]);
    const other = await editorApiClient('editor_labak');
    const { error } = await other.rpc('choose_slug', { p_entry_id: id, p_slug: 'tekin', p_chosen: true });
    expect(error?.message).toBe('not_found');
  });
});
