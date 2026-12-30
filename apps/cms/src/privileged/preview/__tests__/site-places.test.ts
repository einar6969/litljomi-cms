import { describe, expect, it } from 'vitest';
import { date, defineType, group, image, link, list, number, reference, richText, select, text, video, type ProjectionContext } from '@litljomi/cms-schema';
import { fillDraft } from '../fill';
import { placeOf, textPlaces } from '../site-places';

const ctx: ProjectionContext = { asset: () => null, entry: () => null };
const doc = (words: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: words }] }] });

const type = defineType({
  name: 'thing', version: 1, label: 'Hlutur', orderBy: 'title', preview: { title: 'title' },
  fields: {
    title: text({ label: 'Titill', required: true }),
    email: text({ label: 'Netfang', format: 'email' }),
    phone: text({ label: 'Sími', format: 'phone' }),
    year: text({ label: 'Ár' }),
    address: text({ label: 'Slóð' }),
    body: richText({ label: 'Texti' }),
    day: date({ label: 'Dagur' }),
    count: number({ label: 'Fjöldi' }),
    kind: select({ label: 'Flokkur', options: [{ value: 'a', label: 'A' }] }),
    web: link({ label: 'Vefur' }),
    photo: image({ label: 'Mynd', required: true }),
    near: reference({ label: 'Tengt', to: ['thing'] }),
    clip: video({ label: 'Myndband' }),
    cv: list(group({ label: 'Kafli', fields: { heading: text({ label: 'Heiti', required: true }), lines: list(text({ label: 'Lína' }), { label: 'Línur' }) } }), { label: 'Ferill' }),
    team: list(text({ label: 'Nafn' }), { label: 'Starfsfólk', required: true }),
  },
});
const draft = {
  title: 'Hús', email: 'a@b.is', phone: '555 1234', year: '2026', address: 'https://example.is/x', body: doc('Orð'), day: '2026-12-01', count: 3, kind: 'a',
  web: { href: 'https://example.is/' }, photo: null, near: null, clip: { url: 'https://youtu.be/aaaaaaaaaaa', title: 'Mynd', still: null },
  cv: [{ _key: 'k1', value: { heading: 'Nám', lines: [{ _key: 'l1', value: 'Próf' }, { _key: 'l2', value: ' ' }] } }, { _key: 'k2', value: { heading: null, lines: null } }],
  team: [],
};

describe('what a preview says of its places', () => {
  it('only the texts a visitor reads, by their items\' own keys', () => {
    const filled = fillDraft(type, draft);
    expect(textPlaces(type, filled.project(ctx))).toEqual([
      { path: 'title', label: 'Titill' },
      { path: 'body', label: 'Texti' },
      { path: 'cv/@k1/heading', label: 'Heiti' },
      { path: 'cv/@k1/lines/@l1', label: 'Lína' },
      { path: 'cv/@k2/heading', label: 'Heiti' },
      { path: 'team/@vantar-1', label: 'Nafn' },
    ]);
  });

  it('the gaps, with the words that stand on the page', () => {
    expect(fillDraft(type, draft).gaps).toEqual([
      { path: 'photo', label: 'Mynd', text: '[Vantar: Mynd]' },
      { path: 'cv/@k2/heading', label: 'Heiti', text: '[Vantar: Heiti]' },
      { path: 'team/@vantar-1', label: 'Starfsfólk', text: '[Vantar: Starfsfólk]' },
    ]);
  });

  it('looks through a long text once, whatever is in it', () => {
    const start = performance.now();
    const long = `${'@.'.repeat(50_000)} x`;
    expect(textPlaces(defineType({ name: 'long', version: 1, label: 'x', fields: { title: text({ label: 'Titill' }) }, preview: { title: 'title' }, orderBy: 'title' }), { title: long })).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(500);
  });
  it.each(['+354 555 1234', '101', 'www.example.is', 'post@example.is', 'tel:5551234', '12:30–14:00'])('no text a site computes with (%s)', (value) => {
    expect(textPlaces(type, { title: value })).toEqual([]);
  });

  it.each(['Gata 12, 101 Reykjavík', 'Ath: opið', '3. hæð', 'A/B'])('a text that only holds such things is one (%s)', (value) => {
    expect(textPlaces(type, { title: value })).toHaveLength(1);
  });

  it('a field that is called „value“ keeps its name', () => {
    expect(placeOf(['value'], { value: 'x' })).toBe('value');
    expect(placeOf(['a', 0, 'value', 'value'], { a: [{ _key: 'k', value: { value: 'x' } }] })).toBe('a/@k/value');
  });
});
