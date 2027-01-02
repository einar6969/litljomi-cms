import { describe, expect, it } from 'vitest';
import {
  defineModule,
  defineType,
  group,
  HELP_NOTES_MAX,
  HELP_NOTE_MAX_LENGTH,
  HELP_TOPICS,
  helpTopics,
  textOptions,
  image,
  list,
  RESERVED_TYPE_NAMES,
  richText,
  text,
  type ContentType,
  type ModuleManifest,
} from '../index.ts';

// SV-02: the help page per client. Which tasks a tenant is shown is decided from its manifest, and
// a module may add notes of its own on its site and editing (`help`).

const type = (name: string, fields: ContentType['fields'], orderBy = 'title'): ContentType =>
  defineType({ name, version: 1, label: name, fields: { title: text({ label: 'Title' }), ...fields }, preview: { title: 'title' }, orderBy });

const manifest = (over: Partial<ModuleManifest> = {}): ModuleManifest => ({ tenant: 't', locale: 'is', branding: { name: 'T' }, types: [], structure: [], site: {}, ...over });

/** The topics every tenant has, whatever its module holds. */
const ALWAYS = ['writing', 'publishing', 'site-status', 'unpublishing', 'history', 'library', 'photo-requests', 'trash', 'editors', 'password', 'keys'];

describe('helpTopics', () => {
  it('gives a module with nothing of its own the tasks every editor has, in the page\'s order', () => {
    expect(helpTopics(manifest())).toEqual(ALWAYS);
  });

  it('keeps the order of HELP_TOPICS, which names each topic once', () => {
    expect(new Set(HELP_TOPICS).size).toBe(HELP_TOPICS.length);
    const all = helpTopics(
      manifest({
        types: [type('card', { picture: image({ label: 'Picture' }), body: richText({ label: 'Body', images: true, documents: true, code: true }) }, 'manual')],
        structure: [{ type: 'card', label: 'Cards' }],
        site: { card: { checks: () => [] } },
        analytics: { umamiWebsiteId: '4ab8d9d1-4991-455d-bfa2-41afcc5a6219' },
      }),
    );
    expect(all).toEqual([...HELP_TOPICS]);
  });

  it('has previewing only where the module shows something on a site', () => {
    expect(helpTopics(manifest())).not.toContain('preview');
    expect(helpTopics(manifest({ types: [type('card', {})], site: { card: { checks: () => [] } } }))).toContain('preview');
  });

  it('has pictures where a field is an image, at any depth, or a text takes images', () => {
    const has = (fields: ContentType['fields']) => helpTopics(manifest({ types: [type('card', fields)] })).includes('images');
    expect(has({})).toBe(false);
    expect(has({ body: richText({ label: 'Body' }) })).toBe(false);
    expect(has({ picture: image({ label: 'Picture' }) })).toBe(true);
    expect(has({ gallery: list(image({ label: 'Picture' }), { label: 'Gallery' }) })).toBe(true);
    expect(has({ facts: group({ label: 'Facts', fields: { inner: list(image({ label: 'Picture' }), { label: 'Pictures' }) } }) })).toBe(true);
    expect(has({ body: richText({ label: 'Body', images: true }) })).toBe(true);
  });

  it('has code, tables and components where a text takes any of them, at any depth', () => {
    const body = (o: object) => ({ parts: list(group({ label: 'Part', fields: { body: richText({ label: 'Body', ...o }) } }), { label: 'Parts' }) });
    const has = (o: object) => helpTopics(manifest({ types: [type('card', body(o))] })).includes('text-more');
    expect(has({ images: true, documents: true })).toBe(false);
    for (const o of [{ code: true }, { tables: true }, { components: [{ name: 'map', label: 'Map' }] }]) expect(has(o)).toBe(true);
    expect(textOptions(manifest({ types: [type('card', body({ tables: true }))] }))).toEqual({ code: false, tables: true, components: false });
  });

  it('has images in text only where a text takes them, and documents only where a text links to them', () => {
    const of = (fields: ContentType['fields']) => helpTopics(manifest({ types: [type('card', fields)] }));
    expect(of({ picture: image({ label: 'Picture' }), body: richText({ label: 'Body' }) })).not.toContain('text-images');
    expect(of({ body: richText({ label: 'Body' }) })).not.toContain('documents');
    expect(of({ body: richText({ label: 'Body', images: true }) })).toContain('text-images');
    expect(of({ body: richText({ label: 'Body', images: true }) })).not.toContain('documents');
    expect(of({ parts: list(group({ label: 'Part', fields: { body: richText({ label: 'Body', documents: true }) } }), { label: 'Parts' }) })).toContain('documents');
  });

  it('has ordering only where a list of the navigation is ordered by hand', () => {
    const ordered = type('card', {}, 'manual');
    expect(helpTopics(manifest({ types: [type('card', {})], structure: [{ type: 'card', label: 'Cards' }] }))).not.toContain('ordering');
    // Not in the navigation, so no editor meets its list; and a single page has one entry to order.
    expect(helpTopics(manifest({ types: [ordered] }))).not.toContain('ordering');
    expect(helpTopics(manifest({ types: [ordered], structure: [{ type: 'card', label: 'Card', singleton: true }] }))).not.toContain('ordering');
    expect(helpTopics(manifest({ types: [ordered], structure: [{ type: 'card', label: 'Cards' }] }))).toContain('ordering');
    expect(helpTopics(manifest({ types: [ordered, type('other', {}, 'manual')], structure: [{ group: 'G', items: [{ workspace: 'W', items: [{ type: 'card', label: 'Cards' }, { type: 'other', label: 'Others' }] }] }] }))).toContain('ordering');
  });

  it('has the figures only where the module names its website', () => {
    expect(helpTopics(manifest())).not.toContain('analytics');
    expect(helpTopics(manifest({ analytics: { umamiWebsiteId: '4ab8d9d1-4991-455d-bfa2-41afcc5a6219' } }))).toContain('analytics');
  });
});

describe('defineModule: help', () => {
  const m = (help: unknown, over: Partial<ModuleManifest> = {}): ModuleManifest => manifest({ help, ...over } as Partial<ModuleManifest>);
  const note = { title: 'Fréttir', text: 'Fréttir raðast eftir dagsetningu.' };

  it('is optional, and accepts notes with or without a topic and a title', () => {
    expect(defineModule(manifest()).help).toBeUndefined();
    expect(() => defineModule(m({ notes: [note, { text: 'Röðin í listanum er röðin á vefnum.' }, { topic: 'trash', text: 'Eydd færsla hverfur af vefnum.' }] }))).not.toThrow();
  });

  it('reserves the page\'s address as a type name', () => {
    expect(RESERVED_TYPE_NAMES).toContain('help');
    expect(() => defineModule(manifest({ types: [type('help', {})] }))).toThrow('types: type "help" is the name of an editor page; choose another name');
  });

  it('refuses a help without notes, and more notes than a page should carry', () => {
    for (const help of [null, {}, { notes: [] }, { notes: 'x' }, []]) expect(() => defineModule(m(help))).toThrow('help: notes must be a list of one or more notes');
    const many = (n: number) => ({ notes: Array.from({ length: n }, (_, i) => ({ text: `Athugasemd númer ${i}.` })) });
    expect(() => defineModule(m(many(HELP_NOTES_MAX)))).not.toThrow();
    expect(() => defineModule(m(many(HELP_NOTES_MAX + 1)))).toThrow(`help: at most ${HELP_NOTES_MAX} notes`);
  });

  it('refuses a note that is not a short text of whole lines', () => {
    for (const bad of [null, 'text', {}, { text: '' }, { text: '   ' }, { text: 7 }]) expect(() => defineModule(m({ notes: [bad] }))).toThrow('help: note 1 has no text');
    expect(() => defineModule(m({ notes: [note, { text: 'Fyrri lína.\nSeinni lína.' }] }))).toThrow('help: note 2 is more than one paragraph');
    expect(() => defineModule(m({ notes: [{ text: 'x'.repeat(HELP_NOTE_MAX_LENGTH) }] }))).not.toThrow();
    expect(() => defineModule(m({ notes: [{ text: 'x'.repeat(HELP_NOTE_MAX_LENGTH + 1) }] }))).toThrow(`help: note 1 is longer than ${HELP_NOTE_MAX_LENGTH} characters`);
    expect(() => defineModule(m({ notes: [{ title: ' ', text: 'Texti.' }] }))).toThrow('help: note 1 has an empty title');
    expect(() => defineModule(m({ notes: [{ title: 'x'.repeat(81), text: 'Texti.' }] }))).toThrow('help: note 1 has a title longer than 80 characters');
    expect(() => defineModule(m({ notes: [note, { ...note }] }))).toThrow('help: note 2 repeats note 1');
  });

  it('refuses a value it does not know', () => {
    expect(() => defineModule(m({ notes: [note], contact: 'x' }))).toThrow('help: unknown option "contact"');
    expect(() => defineModule(m({ notes: [{ ...note, price: 1 }] }))).toThrow('help: note 1 has an unknown option "price"');
  });

  it('refuses a topic that is not one of the page\'s, and one this module\'s editors are not shown', () => {
    expect(() => defineModule(m({ notes: [{ topic: 'billing', text: 'Texti.' }] }))).toThrow('help: note 1 names an unknown topic "billing"');
    expect(() => defineModule(m({ notes: [{ topic: 'analytics', text: 'Texti.' }] }))).toThrow('help: note 1 is about "analytics", which this module\'s editors are not shown');
    expect(() => defineModule(m({ notes: [{ topic: 'analytics', text: 'Texti.' }] }, { analytics: { umamiWebsiteId: '4ab8d9d1-4991-455d-bfa2-41afcc5a6219' } }))).not.toThrow();
  });

  // The repository is public, and a client's private matters are never in it (CLAUDE.md): a guard
  // against a slip, not a judgement of what a note says.
  it('refuses what looks like an address, a telephone or identity number, or a price', () => {
    const refused = (text: string) => expect(() => defineModule(m({ notes: [{ text }] })), text).toThrow('help: note 1 holds what looks like');
    refused('Sendu póst á jon@example.is.');
    refused('Hringdu í 555 1234.');
    refused('Síminn er 555-1234.');
    refused('Kennitalan er 010101-2389.');
    refused('Hver breyting kostar 15.000 kr.');
    refused('Verðið er 120 EUR á mánuði.');
    refused('Þjónustan kostar 90 € á mánuði.');
    refused('Verðið er 15.000 kr.');
    refused('Þjónustan kostar kr. 15.000 á mánuði.');
    refused('Þjónustan kostar kr 15000.');
    refused('Þjónustan kostar kr.15.000.');
    refused('Verðið er ISK 5000.');
    refused('Þjónustan kostar €50 á mánuði.');
    refused('Þjónustan kostar $ 50.');
    refused('Þjónustan kostar 15 þús. kr.');
    refused('Þjónustan kostar 15 þúsund krónur.');
    refused('Verðið er 1 króna.');
    refused('Þetta fæst með 500 krónum.');
    refused('Hver mynd bætir 500 krónu gjaldi við.');
    refused('Vefurinn kostaði 15 millj. kr.');
    refused('Vefurinn kostaði 1,5 milljónir króna.');
    refused('Þetta fæst með 500 krónunum.');
    refused('Þar fóru 500 krónurnar.');
    refused('Vefurinn kostaði 15 mkr.');
    refused('Verkið kostaði 2 milljarða króna.');
    for (const fine of [
      'Forsíðan sýnir sex nýjustu fréttirnar.',
      'Listinn sýnir 12 á hverri síðu.',
      'Mest 40 stafir.',
      'Uppskriftin er með 3 krækiberjum og myndin sýnir 5 krakka.',
      'Bakkr 5 er heiti á síðu.',
      'Myndin sýnir 3 krónublöð.',
      'Deilimynd er helst 1200 × 630.', 'Forsíðan sýnir 6 nýjustu fréttirnar og fréttasíðan 12 á hverri síðu.', 'Heiti má mest vera 40 stafir.', 'Sjá https://example.is/frettir á vefnum.']) {
      expect(() => defineModule(m({ notes: [{ text: fine }] })), fine).not.toThrow();
    }
  });
});
