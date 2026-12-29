// WR-10: what a copied entry has to have looked over, where, and when it is no longer open. Every type of every
// module goes through it too, so no real field can break it.
import { contentHash, date, defineType, group, list, link, number, richText, text, image } from '@litljomi/cms-schema';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_CHECKS, placesToCheck, valueAt } from '../form/copy-checks';
import { describeFields } from '../form/descriptors';
import { stepsId } from '../publish/places';

const TYPE = defineType({
  name: 'event',
  version: 1,
  label: 'Viðburður',
  fields: {
    price: number({ label: 'Verð' }),
    seats: number({ label: 'Sæti', confirmOnCopy: false }),
    title: text({ label: 'Titill', required: true }),
    starts: date({ label: 'Upphaf' }),
    place: text({ label: 'Staður' }),
    booking: link({ label: 'Bókun', confirmOnCopy: true }),
    body: richText({ label: 'Texti' }),
    programme: list(group({ label: 'Liður', fields: { heading: text({ label: 'Heiti' }), at: date({ label: 'Dagur' }), notes: list(number({ label: 'Tala' }), { label: 'Tölur' }) } }), { label: 'Dagskrá' }),
    kept: group({ label: 'Fast', confirmOnCopy: false, fields: { since: date({ label: 'Frá' }) } }),
    photos: list(image({ label: 'Mynd', confirmOnCopy: true }), { label: 'Myndir' }),
  },
  preview: { title: 'title' },
  orderBy: 'starts',
});
const doc = (words: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: words === '' ? [] : [{ type: 'text', text: words }] }] });
const DATA = {
  price: 0,
  seats: 40,
  title: 'Tónleikar',
  starts: '2026-05-01',
  place: 'Salurinn',
  booking: 'https://x.is',
  body: doc('Kostar 4.900 kr.'),
  programme: [{ _key: 'a', value: { heading: 'Setning', at: '2026-05-01', notes: [{ _key: 'n', value: 3 }] } }, { _key: 'b', value: { heading: 'Lok' } }, { _key: 'c', value: null }],
  kept: { since: '1999-01-01' },
  photos: [{ _key: 'p', value: { _type: 'asset', _ref: 'x' } }],
};
const places = (data: Record<string, unknown>) => placesToCheck(describeFields(TYPE), 'title', data).map(stepsId);

const state = vi.hoisted(() => ({ rows: [] as unknown[], error: null as { code: string } | null }));
vi.mock('server-only', () => ({}));
const client = { from: () => { const chain = { select: () => chain, eq: () => chain, limit: async () => ({ data: state.error ? null : state.rows, error: state.error }) }; return chain; } } as never;
const { checksOf, readOpenChecks } = await import('../server/copy-checks');
const { modules } = await import('@/modules/registry');
const WHERE = { tenantId: 't', tenantSlug: 'acme', entryId: 'e', type: TYPE };
const open = async (data: Record<string, unknown>) => (await readOpenChecks(client, WHERE, data)).map(({ place }) => place);

beforeEach(() => {
  state.rows = checksOf('acme', TYPE, DATA);
  state.error = null;
});

describe('what is listed', () => {
  it('the title first; then every date, number and rich text with a value, at any depth, and what the module marks; never what it leaves out', () => {
    expect(places(DATA)).toEqual(['title', 'price', 'starts', 'booking', 'body', 'programme/#a/value/at', 'programme/#a/value/notes/#n/value', 'photos']);
  });

  it('nothing empty: no value, an empty text, an empty document, an empty list', () => {
    expect(places({ title: '', starts: null, body: doc(''), booking: '', programme: [], photos: [], kept: {} })).toEqual([]);
    expect(places({ body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '  ' }] }] } })).toEqual([]);
    expect(places({ body: { type: 'doc', content: [{ type: 'image', attrs: { asset: {} } }] } })).toEqual(['body']);
  });

  it('over the bound, or with an item key too long to store, the fields they are in stand for them', () => {
    const many = Array.from({ length: MAX_CHECKS + 1 }, (_, i) => ({ _key: `k${i}`, value: { at: '2026-05-01' } }));
    expect(checksOf('acme', TYPE, { ...DATA, programme: many }).map((c) => c.place)).toEqual(['title', 'price', 'starts', 'booking', 'body', 'programme', 'photos']);
    expect(checksOf('acme', TYPE, { title: 'T', programme: [{ _key: 'k'.repeat(1000), value: { at: '2026-05-01' } }] }).map((c) => c.place)).toEqual(['title', 'programme']);
  });

  it('is what the database takes, for every type of every module, whatever its document holds', () => {
    const SAMPLE: Record<string, unknown> = { text: 'x', number: 1, date: '2026-05-01', datetime: '2026-05-01T10:00:00Z', boolean: true, select: 'x', link: 'https://x.is', richText: doc('x'), image: { _type: 'asset', _ref: 'x' }, reference: { _type: 'ref', _ref: 'x' }, video: { url: 'x', title: 'x', still: null } };
    const fill = (f: ReturnType<typeof describeFields>[number]): unknown => (f.kind === 'group' ? Object.fromEntries(f.fields!.map((x) => [x.key, fill(x)])) : f.kind === 'list' ? [{ _key: 'a', value: fill(f.of!) }, { _key: 'b', value: fill(f.of!) }] : SAMPLE[f.kind]);
    for (const module of modules) {
      for (const type of module.types) {
        const data = Object.fromEntries(describeFields(type).map((f) => [f.key, fill(f)]));
        const checks = checksOf(module.tenant, type, data);
        expect(checks.length, type.name).toBeGreaterThan(0);
        expect(checks[0]!.place).toBe(type.preview.title);
        expect(new Set(checks.map((c) => c.place)).size).toBe(checks.length);
        for (const c of checks) expect([c.place.length <= 1000, /^[0-9a-f]{64}$/.test(c.value_hash)]).toEqual([true, true]);
      }
    }
  });
});

describe('what is still open', () => {
  it('all of it in the copy as it was made, in the same order', async () => {
    expect(await open(DATA)).toEqual(places(DATA));
    // Whatever order the database gives an object's keys.
    expect(await open({ ...DATA, body: { content: DATA.body.content, type: 'doc' } })).toContain('body');
  });

  it('a changed value is settled, and one put back is open again; an item moved is the same item, one removed is gone', async () => {
    expect(await open({ ...DATA, price: 5500 })).not.toContain('price');
    expect(await open({ ...DATA, starts: undefined })).not.toContain('starts');
    const [a, b, c] = DATA.programme;
    expect(await open({ ...DATA, programme: [c, b, a] })).toContain('programme/#a/value/at');
    expect(await open({ ...DATA, programme: [b, c] })).not.toContain('programme/#a/value/at');
    expect(await open({ ...DATA, programme: [{ ...a, value: { ...a!.value, heading: 'Annað' } }, b, c] })).toContain('programme/#a/value/at');
  });

  it('a settled row, an unknown place and no rows are not open; a failed read is thrown, with its code only', async () => {
    state.rows = [{ place: 'price', value_hash: contentHash(0) }, { place: 'gone/#x/value', value_hash: contentHash(1) }];
    expect(await open(DATA)).toEqual(['price']);
    state.rows = [];
    expect(await open(DATA)).toEqual([]);
    state.error = { code: '57014' };
    await expect(open(DATA)).rejects.toThrow('copy_check_list: 57014');
  });

  it('a field that stands for its many places is open while nothing in it has changed', async () => {
    const programme = Array.from({ length: MAX_CHECKS + 1 }, (_, i) => ({ _key: `k${i}`, value: { at: '2026-05-01' } }));
    state.rows = checksOf('acme', TYPE, { programme });
    expect(await open({ programme })).toEqual(['programme']);
    expect(await open({ programme: programme.slice(1) })).toEqual([]);
  });
});

it('valueAt reads through items by their keys, and answers nothing where one is gone', () => {
  expect(valueAt(['programme', { item: 'a' }, 'value', 'at'], DATA)).toBe('2026-05-01');
  expect(valueAt(['programme', { item: 'x' }, 'value', 'at'], DATA)).toBeUndefined();
  expect(valueAt(['title', 'no'], DATA)).toBeUndefined();
});
