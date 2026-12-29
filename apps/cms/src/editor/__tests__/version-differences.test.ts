import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';
import { differencesOf, imageChanges, imagesDiffer, lostLines, markChanges, missingLines, valueText } from '../form/version-differences';
import { refsOf, type Compared, type Data } from '../form/version-refs';

const h = t.editor.history;
const field = (key: string, kind = 'text', over: Partial<FieldDescriptor> = {}): FieldDescriptor => ({ key, kind, label: key.toUpperCase(), required: false, ...over });
const FIELDS = [field('title'), field('body'), field('tags')];
const img = (ref: string, alt = '') => ({ _ref: ref, _kind: 'asset', alt });
const items = (...values: unknown[]) => values.map((value, i) => ({ _key: `k${i}`, value }));
const compared = (version: Data, newest: Data, draft: Data, over: Partial<Compared> = {}): Compared => ({
  draftVersion: 7,
  schemaVersion: 1,
  dropsFields: false,
  version,
  newest: { revisionId: 'n', published: true, data: newest },
  draft,
  files: {},
  entries: {},
  ...over,
});
const text = (words: string, ...marks: object[]) => ({ type: 'text', text: words, ...(marks.length > 0 ? { marks } : {}) });
const link = (attrs: object) => ({ type: 'link', attrs });
const para = (...content: object[]) => ({ type: 'paragraph', content });
const doc = (...content: object[]) => ({ type: 'doc', content });
const keys = (fields: readonly FieldDescriptor[]) => fields.map((f) => f.key);

describe('differencesOf', () => {
  it("lists what differs from the newest published version in the form's order, and the rest as the same", () => {
    const d = differencesOf(FIELDS, compared({ tags: 'x', title: 'a' }, { title: 'b' }, { title: 'b' }), false);
    expect([d.against, keys(d.changed), keys(d.same), keys(d.lost), d.draftIsVersion]).toEqual(['newest', ['title', 'tags'], ['body'], [], false]);
  });

  it('loses only an unpublished change that the restore would really undo', () => {
    // title: changed in the draft, to something else than the version has. body: changed to exactly what the
    // version has. tags: the draft is as published.
    const d = differencesOf(FIELDS, compared({ title: 'old', body: 'same', tags: 'old' }, { title: 'new', body: 'new', tags: 'new' }, { title: 'mine', body: 'same', tags: 'new' }), false);
    expect(keys(d.lost)).toEqual(['title']);
  });

  it('counts a field emptied in the draft as lost, and two kinds of empty as the same', () => {
    expect(keys(differencesOf(FIELDS, compared({ title: 'old' }, { title: 'new' }, { title: null }), false).lost)).toEqual(['title']);
    const d = differencesOf(FIELDS, compared({ title: null, body: '', tags: [] }, {}, {}), false);
    expect([d.changed, d.lost, d.draftIsVersion]).toEqual([[], [], true]);
  });

  it('stands beside the draft while the entry is off the site, whichever read said so', () => {
    const c = compared({ title: 'old' }, { title: 'new' }, { title: 'old' });
    expect(differencesOf(FIELDS, c, true)).toMatchObject({ against: 'draft', changed: [], draftIsVersion: true });
    expect(differencesOf(FIELDS, { ...c, newest: { ...c.newest, published: false } }, false).against).toBe('draft');
  });
});

describe('images', () => {
  const uses = (...ids: string[]) => ids.map((id) => ({ id, alt: '' }));

  it('tells new, removed and only reordered images apart, counting an image used twice', () => {
    expect(imageChanges(uses('a', 'b', 'c'), uses('b', 'a'))).toMatchObject({ added: [false, false, true], removed: 0, reordered: true });
    expect(imageChanges(uses('a', 'c'), uses('a', 'b', 'c'))).toMatchObject({ added: [false, false], removed: 1, reordered: false });
    expect(imageChanges(uses('a', 'a'), uses('a')).added).toEqual([false, true]);
  });

  it('finds an alt text that differs on the same image', () => {
    expect(imageChanges([{ id: 'a', alt: 'x' }], [{ id: 'a', alt: 'y' }]).altered).toHaveLength(1);
  });

  // MD-06: a caption is compared as an alt text is, on the image both versions have.
  it('finds a caption that was set, changed or taken away on the same image, and none where it is the same', () => {
    const use = (caption?: string) => [{ id: 'a', alt: 'x', ...(caption === undefined ? {} : { caption }) }];
    for (const [a, b] of [[use('Nýr'), use()], [use(), use('Gamall')], [use('Nýr'), use('Gamall')]] as const) {
      const changes = imageChanges(a, b);
      expect(changes.captioned).toEqual([{ index: 0, a: a[0], b: b[0] }]);
      expect(changes.altered).toEqual([]);
      expect(imagesDiffer(changes)).toBe(true);
    }
    for (const same of [imageChanges(use('Eins'), use('Eins')), imageChanges(use(), use()), imageChanges(use(''), use())]) {
      expect(same.captioned).toEqual([]);
      expect(imagesDiffer(same)).toBe(false);
    }
    // A caption on an image the other side lacks is the image's, not a change of caption.
    expect(imageChanges([{ id: 'a', alt: '', caption: 'x' }], [{ id: 'b', alt: '' }]).captioned).toEqual([]);
  });

  it('says what was done to the draft since it was published', () => {
    expect(lostLines(items(img('c'), img('b'), img('a')), items(img('a'), img('b'), img('d'), img('e')))).toEqual(['1 mynd bættist við', '2 myndir fóru út', h.orderChanged]);
    expect(lostLines(items('x', 'y'), items('y', 'x'))).toEqual([h.orderChanged]);
    expect(lostLines(items('x', 'z'), items('y', 'x'))).toEqual([]);
  });
});

describe('refsOf', () => {
  it('finds images, linked documents and entries wherever they stand', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { asset: { _ref: 'pdf', _kind: 'asset' } } }, { type: 'link', attrs: { entry: { _ref: 'e1', _kind: 'entry' } } }] }] },
        { type: 'image', attrs: { asset: { _ref: 'i1', _kind: 'asset' }, alt: 'Hús' } },
      ],
    };
    expect(refsOf({ doc, video: { url: '', title: '', still: img('i2') }, list: items({ who: { _ref: 'e2', _kind: 'entry' } }) })).toEqual({
      images: [
        { id: 'i1', alt: 'Hús' },
        { id: 'i2', alt: '' },
      ],
      documents: ['pdf'],
      entries: ['e1', 'e2'],
    });
  });

  // MD-06: an image in a text keeps its caption beside its reference, as it keeps its alt text.
  it("reads the caption of an image in a text, and none where the image has none", () => {
    const image = (ref: string, attrs: object) => ({ type: 'image', attrs: { asset: { _ref: ref, _kind: 'asset' }, ...attrs } });
    const doc = { type: 'doc', content: [image('i1', { alt: 'Hús', caption: 'Húsið við sjóinn' }), image('i2', { alt: '' }), image('i3', { alt: '', caption: '' })] };
    expect(refsOf({ doc, cover: img('i4', 'Forsíða') }).images).toEqual([{ id: 'i1', alt: 'Hús', caption: 'Húsið við sjóinn' }, { id: 'i2', alt: '' }, { id: 'i3', alt: '' }, { id: 'i4', alt: 'Forsíða' }]);
  });

  it("takes a caption only from an image in a text: a group's own field named caption is not its picture's", () => {
    const card = { caption: 'Texti reitsins', picture: img('i1', 'Hús'), attrs: { caption: 'Ekki mynd í texta', asset: { _ref: 'i2', _kind: 'asset' }, alt: 'Brú' } };
    expect(refsOf({ card }).images).toEqual([{ id: 'i1', alt: 'Hús' }, { id: 'i2', alt: 'Brú' }]);
    // Inside a list item of a text too, it is the image's.
    const doc = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'image', attrs: { asset: { _ref: 'i3', _kind: 'asset' }, alt: '', caption: 'Í lista' } }] }] }] };
    expect(refsOf(doc).images).toEqual([{ id: 'i3', alt: '', caption: 'Í lista' }]);
  });
});

describe('what the words of a text do not show', () => {
  const [plain, bold] = [doc(para(text('Sjá vefinn'))), doc(para(text('Sjá '), text('vefinn', { type: 'bold' })))];
  const to = (href: string) => doc(para(text('Sjá '), text('vefinn', link({ href }))));

  it('tells where links lead from how the text is formatted', () => {
    expect(markChanges(to('https://a.is'), to('https://b.is'))).toEqual({ links: true, format: false });
    expect(markChanges(plain, bold)).toEqual({ links: false, format: true });
    expect(markChanges(doc({ type: 'heading', attrs: { level: 2 }, content: [text('A')] }), doc({ type: 'heading', attrs: { level: 3 }, content: [text('A')] })).format).toBe(true);
    expect(markChanges(items({ body: to('https://a.is') }), items({ body: plain }))).toEqual({ links: true, format: false });
  });

  it('tells formatting and links that are on other words of the same text', () => {
    const [first, second] = [doc(para(text('Sjá', { type: 'bold' }), text(' vefinn'))), doc(para(text('Sjá '), text('vefinn', { type: 'bold' })))];
    expect(markChanges(first, second)).toEqual({ links: false, format: true });
    const target = link({ href: 'https://a.is' });
    expect(markChanges(doc(para(text('Sjá', target), text(' vefinn'))), to('https://a.is'))).toEqual({ links: true, format: false });
  });

  it('is nothing where only the words differ, however the marked ones are cut into nodes', () => {
    expect(markChanges(bold, doc(para(text('Skoða '), text('vef', { type: 'bold' }), text('inn', { type: 'bold' }))))).toEqual({ links: false, format: false });
    expect(markChanges('a', 'b')).toEqual({ links: false, format: false });
  });

  it('is said among what a restore takes', () => {
    expect(lostLines(to('https://a.is'), plain)).toEqual([h.linksChanged]);
    expect(lostLines(bold, plain)).toEqual([h.formatChanged]);
  });
});

describe('valueText', () => {
  const entries = { e1: { state: 'live', title: 'Verk' }, e2: { state: 'trashed', title: 'Gamalt', purgeAfter: '2027-01-14T10:00:00Z' }, e3: { state: 'gone' } } as const;
  const ref = (id: string) => ({ _ref: id, _kind: 'entry' });

  it('says values as the form shows them', () => {
    const options = [{ value: 'a', label: 'Íbúðir' }, { value: 'b', label: 'Samkeppni' }];
    expect(valueText(field('f', 'list', { of: field('f', 'select', { options }) }), items('a', 'b'), {})).toBe('Íbúðir, Samkeppni');
    expect(valueText(field('f', 'date'), '2026-12-21', {})).toBe('21. des. 2026');
    expect(valueText(field('f', 'number'), 1.5, {})).toBe('1,5');
    expect(valueText(field('f', 'boolean'), false, {})).toBe(t.editor.resolve.no);
    expect(valueText(field('f', 'group', { fields: [field('name'), field('pic', 'image')] }), { name: 'Anna', pic: img('i1') }, {})).toBe('NAME: Anna');
  });

  it('names an entry by its title, says of one in the trash that it is there, and only of one without a row that it is gone', () => {
    const f = field('f', 'reference');
    expect(['e1', 'e2', 'e3'].map((id) => valueText(f, ref(id), entries))).toEqual(['Verk', `Gamalt (${t.entries.statuses.archived})`, h.entryGone]);
  });
});

describe('missingLines', () => {
  const now = new Date('2026-12-28T12:00:00Z');
  const trashed = (purgeAfter: string) => ({ state: 'trashed' as const, url: null, purgeAfter });
  const of = (files: Compared['files'], entries: Compared['entries'] = {}) =>
    missingLines(compared({ images: items(...Object.keys(files).map((id) => img(id))), related: Object.keys(entries).map((id) => ({ _ref: id, _kind: 'entry' })) }, {}, {}, { files, entries }), now);

  it('says when files in the trash are deleted: the day, or the first of several', () => {
    expect(of({ a: trashed('2027-01-14T10:00:00Z') }).trashed).toBe('1 mynd er í ruslakörfunni og eyðist 14. jan. Taktu hana þaðan áður en þú birtir.');
    expect(of({ a: trashed('2027-05-04T10:00:00Z') }).trashed).toContain('eyðist 4. maí. Taktu');
    expect(of({ a: trashed('2027-01-14T10:00:00Z'), b: trashed('2027-01-14T18:00:00Z') }).trashed).toBe(h.trashedMany.replace('{n}', '2').replace('{day}', '14. jan'));
    expect(of({ a: trashed('2027-01-14T10:00:00Z'), b: trashed('2027-01-09T10:00:00Z') }).trashed).toBe(h.trashedManyFrom.replace('{n}', '2').replace('{day}', '9. jan'));
  });

  it('counts only files that are gone, each once, and never one whose picture could not be shown', () => {
    expect(of({ a: { state: 'live', url: null } })).toEqual({ trashed: null, gone: null });
    expect(of({ a: { state: 'gone' }, b: { state: 'live', url: null } }).gone).toBe(h.goneOne.replace('{n}', '1'));
    const twice = compared({ cover: img('a'), images: items(img('a')) }, {}, {}, { files: { a: { state: 'gone' } } });
    expect(missingLines(twice, now).gone).toBe(h.goneOne.replace('{n}', '1'));
  });

  it('says the same of linked entries and documents, each kind in its own sentence', () => {
    const gone = { state: 'gone' as const };
    const binned = (purgeAfter: string) => ({ state: 'trashed' as const, title: 'Verk', purgeAfter });
    expect(of({}, { e: gone })).toEqual({ trashed: null, gone: '1 færsla er ekki lengur til. Veldu aðra áður en þú birtir.' });
    expect(of({}, { e: binned('2027-01-14T10:00:00Z') }).trashed).toBe('1 færsla er í ruslakörfunni og eyðist 14. jan. Taktu hana þaðan áður en þú birtir.');
    const linked = (...ids: string[]) => ({ body: doc(...ids.map((id) => para(text(id, link({ asset: { _ref: id, _kind: 'asset' } }))))) });
    const read = (files: Compared['files'], entries: Compared['entries'] = {}) =>
      missingLines(compared({ ...linked(...Object.keys(files)), related: Object.keys(entries).map((id) => ({ _ref: id, _kind: 'entry' })) }, {}, {}, { files, entries }), now);
    expect(read({ d: trashed('2027-01-14T10:00:00Z') })).toEqual({ trashed: '1 skjal er í ruslakörfunni og eyðist 14. jan. Taktu það þaðan áður en þú birtir.', gone: null });
    expect(read({ d: gone, f: gone }).gone).toBe('2 skjöl eru ekki lengur til. Veldu önnur eða fjarlægðu tenglana áður en þú birtir.');
    expect(read({ d: trashed('2027-01-14T10:00:00Z') }, { e: binned('2027-01-20T10:00:00Z') }).trashed).toBe(
      '1 skjal er í ruslakörfunni og eyðist 14. jan. Taktu það þaðan áður en þú birtir. 1 færsla er í ruslakörfunni og eyðist 20. jan. Taktu hana þaðan áður en þú birtir.',
    );
  });

  it('names images and entries that are gone together', () => {
    expect(of({ a: { state: 'gone' }, b: { state: 'gone' } }, { e: { state: 'gone' } }).gone).toBe('2 myndir og 1 færsla eru ekki lengur til. Veldu aðrar áður en þú birtir.');
  });
});
