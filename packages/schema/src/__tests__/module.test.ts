import { describe, expect, it } from 'vitest';
import { moduleSnapshot } from '../snapshot.ts';
import { ANALYTICS_EVENTS_MAX, BRAND_MARK_MAX_BYTES, choosesAddress, defineModule, defineType, ENTRY_ICONS, entryViews, hasOwnPage, image, isSingleton, newsType, RESERVED_TYPE_NAMES, structureItems, text, type ModuleManifest } from '../index.ts';

describe('newsType', () => {
  it('has the library shape', () => {
    expect(newsType.name).toBe('news');
    expect(newsType.version).toBe(1);
    expect(Object.keys(newsType.fields)).toEqual(['title', 'date', 'excerpt', 'image', 'body', 'source']);
    expect(newsType.preview).toEqual({ title: 'title', media: 'image' });
    expect(newsType.orderBy).toBe('date');
  });
  it('requires title, date and image to publish', () => {
    const r = newsType.publishValidator().safeParse({});
    expect(r.success).toBe(false);
    const paths = r.success ? [] : r.error.issues.map((i) => i.path[0]).sort();
    expect(paths).toEqual(['date', 'image', 'title']);
  });
  // WR-03: the limit binds publishing; a draft keeps what is over it, up to the bound of its own.
  it('limits title to 200 and excerpt to 400 characters on publish, and a draft keeps more', () => {
    const draft = newsType.draftValidator();
    const published = (data: Record<string, unknown>) => newsType.publishValidator().safeParse({ title: 'T', date: '2027-01-01', image: { _ref: '00000000-0000-4000-8000-000000000001', _kind: 'asset', alt: '' }, ...data });
    expect(published({ title: 'x'.repeat(201) }).success).toBe(false);
    expect(published({ title: 'x'.repeat(200) }).success).toBe(true);
    expect(published({ excerpt: 'x'.repeat(401) }).success).toBe(false);
    expect(draft.safeParse({ title: 'x'.repeat(201) }).success).toBe(true);
    expect(draft.safeParse({ title: 'x'.repeat(2001) }).success).toBe(false);
    expect(draft.safeParse({ excerpt: 'x'.repeat(401) }).success).toBe(true);
    expect(draft.safeParse({ excerpt: 'x'.repeat(4001) }).success).toBe(false);
    expect(draft.safeParse({ excerpt: 'a\nb' }).success).toBe(true);
  });
  it('uses neutral English labels', () => {
    expect(Object.values(newsType.fields).map((f) => f.label)).toEqual(['Title', 'Date', 'Excerpt', 'Image', 'Body', 'Source']);
  });
});

describe('defineModule', () => {
  it('returns the manifest unchanged', () => {
    const m: ModuleManifest = { tenant: 't', locale: 'is', branding: { name: 'T' }, types: [], structure: [], site: {} };
    expect(defineModule(m)).toBe(m);
  });

  describe('branding.mark', () => {
    const m = (svg: string): ModuleManifest => ({ tenant: 't', locale: 'is', branding: { name: 'T', mark: { svg } }, types: [], structure: [], site: {} });
    const ok = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';

    it('accepts one SVG element with a viewBox, surrounding whitespace included', () => {
      expect(defineModule(m(ok)).branding.mark?.svg).toBe(ok);
      expect(() => defineModule(m(`\n${ok}\n`))).not.toThrow();
    });

    it('refuses what is not one SVG element', () => {
      expect(() => defineModule(m(''))).toThrow('branding: mark is not one <svg> element');
      expect(() => defineModule(m('<?xml version="1.0"?>' + ok))).toThrow('not one <svg> element');
      expect(() => defineModule(m('<img src="x.png">'))).toThrow('not one <svg> element');
    });

    it('refuses a mark without a viewBox, which could not scale to its box', () => {
      expect(() => defineModule(m('<svg width="24" height="24"><path d="M0 0"/></svg>'))).toThrow('branding: mark has no viewBox');
    });

    it(`refuses a mark over ${BRAND_MARK_MAX_BYTES} bytes, counted in UTF-8`, () => {
      const padded = (n: number) => `<svg viewBox="0 0 1 1"><desc>${'þ'.repeat(n)}</desc></svg>`;
      const overhead = new TextEncoder().encode(padded(0)).length;
      expect(() => defineModule(m(padded((BRAND_MARK_MAX_BYTES - overhead) / 2)))).not.toThrow();
      expect(() => defineModule(m(padded((BRAND_MARK_MAX_BYTES - overhead) / 2 + 1)))).toThrow('larger than');
    });

    it.each([
      ['a script', '<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>'],
      ['a foreignObject', '<svg viewBox="0 0 1 1"><foreignObject><div/></foreignObject></svg>'],
      ['an embedded image', '<svg viewBox="0 0 1 1"><image href="data:image/png;base64,AA"/></svg>'],
      ['an event attribute', '<svg viewBox="0 0 1 1" onload="alert(1)"><path d="M0 0"/></svg>'],
      ['an event attribute in another case', '<svg viewBox="0 0 1 1"><path ONCLICK="x" d="M0 0"/></svg>'],
    ])('refuses %s', (_, svg) => {
      expect(() => defineModule(m(svg))).toThrow('branding: mark holds a script, an embedded object or an event attribute');
    });
  });

  // TM-03 (decision 117.14): which types go stale, and after how many months.
  describe('review', () => {
    const type = defineType({ name: 'staff', version: 1, label: 'Staff', fields: { title: text({ label: 'Title' }) }, preview: { title: 'title' }, orderBy: 'title' });
    const m = (review: unknown): ModuleManifest => ({ tenant: 't', locale: 'is', branding: { name: 'T' }, types: [type], structure: [], site: {}, review } as ModuleManifest);
    it('names types of the module, each after 1 to 60 whole months; none is asked about without it', () => {
      expect(defineModule(m({ staff: 6 })).review).toEqual({ staff: 6 });
      expect(defineModule(m(undefined)).review).toBeUndefined();
    });
    it.each([[{ news: 6 }], [{ staff: 0 }], [{ staff: 61 }], [{ staff: 1.5 }], [{ staff: '6' }]])('refuses %j', (review) => {
      expect(() => defineModule(m(review))).toThrow(/^review:/);
    });
  });

  // Decision 100: the website id the analytics page asks Umami about comes only from here.
  describe('analytics', () => {
    const m = (analytics: unknown): ModuleManifest => ({ tenant: 't', locale: 'is', branding: { name: 'T' }, types: [], structure: [], site: {}, analytics } as ModuleManifest);

    it('takes a canonical lowercase UUID as the Umami website id', () => {
      const id = '4ab8d9d1-4991-455d-bfa2-41afcc5a6219';
      expect(defineModule(m({ umamiWebsiteId: id })).analytics).toEqual({ umamiWebsiteId: id });
      expect(defineModule(m(undefined)).analytics).toBeUndefined();
    });

    it('refuses any other website id', () => {
      for (const id of ['4AB8D9D1-4991-455D-BFA2-41AFCC5A6219', '{4ab8d9d1-4991-455d-bfa2-41afcc5a6219}', '4ab8d9d14991455dbfa241afcc5a6219', ' 4ab8d9d1-4991-455d-bfa2-41afcc5a6219', '4ab8d9d1-4991-455d-bfa2-41afcc5a6219/stats', '', 42, undefined]) {
        expect(() => defineModule(m({ umamiWebsiteId: id }))).toThrow('analytics: umamiWebsiteId is not a canonical lowercase UUID');
      }
      expect(() => defineModule(m(null))).toThrow('analytics: umamiWebsiteId is not a canonical lowercase UUID');
    });

    // Decision 122.8: a module names the events its page counts; without them the page has the three contact actions.
    it('takes named events with their labels and an optional heading, and leaves a module without them as it was', () => {
      const id = '4ab8d9d1-4991-455d-bfa2-41afcc5a6219';
      const events = [{ event: 'form-submit', label: 'Fyrirspurn send' }, { event: 'quote_started', label: 'Tilboðsferli hafið' }];
      expect(defineModule(m({ umamiWebsiteId: id, events })).analytics).toEqual({ umamiWebsiteId: id, events });
      expect(defineModule(m({ umamiWebsiteId: id, events, eventsHeading: 'Aðgerðir gesta' })).analytics?.eventsHeading).toBe('Aðgerðir gesta');
    });

    it('refuses events that are empty, too many, repeated, misnamed or unlabelled, a heading without events, and an option it does not know', () => {
      const id = '4ab8d9d1-4991-455d-bfa2-41afcc5a6219';
      const bad = (analytics: object) => () => defineModule(m({ umamiWebsiteId: id, ...analytics }));
      expect(bad({ events: [] })).toThrow('analytics: events is empty');
      expect(bad({ events: Array.from({ length: ANALYTICS_EVENTS_MAX + 1 }, (_, i) => ({ event: `e-${i}`, label: 'Atburður' })) })).toThrow(`analytics: more than ${ANALYTICS_EVENTS_MAX} events`);
      expect(bad({ events: [{ event: 'a', label: 'A' }, { event: 'a', label: 'B' }] })).toThrow('analytics: event "a" is named twice');
      for (const event of ['', 'Form-Submit', 'tel click', '-x', 'x-', 'a--b', 'ö', 'x'.repeat(51)]) expect(bad({ events: [{ event, label: 'A' }] })).toThrow('is not a name of lowercase letters');
      for (const label of ['', '   ', 'x'.repeat(61), 7]) expect(bad({ events: [{ event: 'a', label }] })).toThrow('analytics: event "a" has no label');
      expect(bad({ eventsHeading: 'Aðgerðir' })).toThrow('analytics: eventsHeading stands over named events');
      expect(bad({ events: [{ event: 'a', label: 'A' }], eventsHeading: ' ' })).toThrow('analytics: eventsHeading is empty');
      expect(bad({ cache: true })).toThrow('analytics: unknown option "cache"');
    });

    it('reserves the analytics page\'s address, and its first one that redirects there, as type names', () => {
      expect(RESERVED_TYPE_NAMES).toContain('analytics');
      expect(RESERVED_TYPE_NAMES).toContain('tolfraedi');
    });
  });

  // A type's list is the editor's page /t/<tenant>/<type>; a type named after one of the editor's
  // own pages there (/t/<tenant>/assets/…) could never be reached (A10).
  it('refuses a type named after one of the editor\'s own pages', () => {
    expect(RESERVED_TYPE_NAMES).toContain('assets');
    expect(RESERVED_TYPE_NAMES).toContain('account');
    for (const name of RESERVED_TYPE_NAMES) {
      const type = defineType({ name, version: 1, label: name, fields: { title: text({ label: 'Title' }) }, preview: { title: 'title' }, orderBy: 'title' });
      const m: ModuleManifest = { tenant: 't', locale: 'is', branding: { name: 'T' }, types: [type], structure: [{ type: name, label: name }], site: {} };
      expect(() => defineModule(m)).toThrow(new RegExp(`type "${name}" is the name of an editor page`));
    }
  });

  // generateDeliveryTypes (gen-types) takes only lower-case kebab names; defineModule refuses the rest
  // when the module is loaded, so a name such as `siteImages` fails in every test run and in check:schema.
  it('refuses a type name that is not lower-case kebab', () => {
    const m = (name: string): ModuleManifest => {
      const type = defineType({ name, version: 1, label: name, fields: { title: text({ label: 'Title' }) }, preview: { title: 'title' }, orderBy: 'title' });
      return { tenant: 't', locale: 'is', branding: { name: 'T' }, types: [type], structure: [{ type: name, label: name }], site: {} };
    };
    for (const bad of ['siteImages', 'Post', 'site_images', '-post', 'post-', 'a--b', '1post']) {
      expect(() => defineModule(m(bad))).toThrow(`type name "${bad}" is not a lower-case kebab name`);
    }
    for (const good of ['post', 'site-images', 'news2', 'a-b-c']) expect(defineModule(m(good)).types[0]!.name).toBe(good);
  });

  // A7: content with no page of its own (a staff list, a singleton's settings) declares its checks
  // on the shared pages that show it, and no path.
  it('accepts a site integration without a path of its own', () => {
    const settings = defineType({ name: 'settings', version: 1, label: 'Stillingar', fields: { title: text({ label: 'Title' }) }, preview: { title: 'title' }, orderBy: 'title' });
    const m = defineModule({
      tenant: 't',
      locale: 'is',
      branding: { name: 'T' },
      types: [settings],
      structure: [{ type: 'settings', label: 'Stillingar', singleton: true }],
      site: { settings: { checks: () => [{ path: '/', expect: 'present' }] } },
    });
    expect(m.site.settings!.path).toBeUndefined();
    expect(m.site.settings!.checks({ id: 'x', type: 'settings', slug: null, sortAt: null }, { entries: () => [] }, null)).toEqual([{ path: '/', expect: 'present' }]);
  });
});

describe('structure (M2-09; spec §3.2)', () => {
  const type = (name: string) => defineType({ name, version: 1, label: name, fields: { title: text({ label: 'Title' }) }, preview: { title: 'title' }, orderBy: 'title' });
  const manifest = (structure: ModuleManifest['structure']): ModuleManifest => ({
    tenant: 't',
    locale: 'is',
    branding: { name: 'T' },
    types: [type('news'), type('page'), type('settings')],
    structure,
    site: {},
  });

  it('accepts groups, order and singletons', () => {
    const m = manifest([
      { group: 'Efni', items: [{ type: 'page', label: 'Síður' }, { type: 'news', label: 'Fréttir' }] },
      { type: 'settings', label: 'Stillingar', singleton: true },
    ]);
    expect(defineModule(m)).toBe(m);
  });
  it('refuses an unknown type, at the top level and in a group', () => {
    expect(() => defineModule(manifest([{ type: 'nope', label: 'X' }]))).toThrow(/structure: unknown type "nope"/);
    expect(() => defineModule(manifest([{ group: 'G', items: [{ type: 'nope', label: 'X' }] }]))).toThrow(/structure: unknown type "nope"/);
  });
  it('refuses a type listed twice, also across groups', () => {
    expect(() => defineModule(manifest([{ type: 'news', label: 'A' }, { type: 'news', label: 'B' }]))).toThrow(/structure: type "news" is listed twice/);
    expect(() =>
      defineModule(manifest([{ group: 'G', items: [{ type: 'news', label: 'A' }] }, { group: 'H', items: [{ type: 'news', label: 'B' }] }])),
    ).toThrow(/structure: type "news" is listed twice/);
  });
  it('refuses an empty group, a duplicate group and empty labels', () => {
    expect(() => defineModule(manifest([{ group: 'G', items: [] }]))).toThrow(/structure: group "G" is empty/);
    expect(() =>
      defineModule(manifest([{ group: 'G', items: [{ type: 'news', label: 'A' }] }, { group: 'G', items: [{ type: 'page', label: 'B' }] }])),
    ).toThrow(/structure: group "G" is listed twice/);
    expect(() => defineModule(manifest([{ type: 'news', label: ' ' }]))).toThrow(/structure: type "news" has no label/);
    expect(() => defineModule(manifest([{ group: '', items: [{ type: 'news', label: 'A' }] }]))).toThrow(/structure: a group has no label/);
  });
});

describe('how a list is shown and added to (views, create, icon)', () => {
  const type = defineType({ name: 'work', version: 1, label: 'W', fields: { title: text({ label: 'T' }) }, preview: { title: 'title' }, orderBy: 'manual' });
  const m = (item: Record<string, unknown>): ModuleManifest => ({ tenant: 't', locale: 'is', branding: { name: 'T' }, types: [type], structure: [{ type: 'work', label: 'Verk', ...item } as ModuleManifest['structure'][number]], site: {} });

  it('is a table without them, and the module’s views in their order with them', () => {
    expect(entryViews(defineModule(m({})), 'work')).toEqual(['table']);
    expect(entryViews(defineModule(m({ views: ['grid', 'table'], create: 'Nýtt verk', icon: 'layers' })), 'work')).toEqual(['grid', 'table']);
    expect(entryViews(m({}), 'unlisted')).toEqual(['table']);
  });

  it('refuses views that are empty, unknown or named twice', () => {
    for (const views of [[], ['gallery'], ['table', 'table']]) expect(() => defineModule(m({ views }))).toThrow(/views must be one or more of table, grid, cards, each once/);
  });

  it('refuses an empty create and an unknown icon', () => {
    expect(() => defineModule(m({ create: ' ' }))).toThrow(/empty create/);
    expect(() => defineModule(m({ icon: 'trash' }))).toThrow(/unknown icon "trash"/);
    for (const icon of ENTRY_ICONS) expect(() => defineModule(m({ icon }))).not.toThrow();
  });

  it('takes whole pictures only where cards show pictures', () => {
    const pictured = defineType({ name: 'work', version: 1, label: 'W', fields: { title: text({ label: 'T' }), logo: image({ label: 'L' }) }, preview: { title: 'title', media: 'logo' }, orderBy: 'manual' });
    const whole = (item: Record<string, unknown>, of: ModuleManifest['types'][number] = pictured) => () => defineModule({ ...m({ picture: 'whole', ...item }), types: [of] });
    expect(whole({ views: ['cards'] })).not.toThrow();
    expect(whole({ views: ['table', 'grid'] })).not.toThrow();
    for (const refused of [whole({}), whole({ views: ['table'] }), whole({ views: ['cards'] }, type), whole({ views: ['cards'], picture: 'cut' })]) expect(refused).toThrow(/picture may only be "whole"/);
  });

  it('refuses them on a single page, which is never listed or made', () => {
    for (const extra of [{ views: ['table'] }, { picture: 'whole' }, { create: 'Nýtt' }, { icon: 'file' }]) expect(() => defineModule(m({ singleton: true, ...extra }))).toThrow(/is a single page/);
  });
});

describe('defineModule: site.ordered (decision 107)', () => {
  const m = (orderBy: string, site: ModuleManifest['site']): ModuleManifest => ({
    tenant: 't',
    locale: 'is',
    branding: { name: 'T' },
    types: [defineType({ name: 'card', version: 1, label: 'Card', fields: { title: text({ label: 'Title' }) }, preview: { title: 'title' }, orderBy: orderBy as 'manual' })],
    structure: [],
    site,
  });
  const ordered = { checks: () => [], ordered: () => [{ path: '/', ids: [] }] };

  it('accepts ordered pages for a type ordered by hand', () => {
    expect(() => defineModule(m('manual', { card: ordered }))).not.toThrow();
  });

  it('refuses them for a type ordered by a field, and for a type the module does not have', () => {
    expect(() => defineModule(m('title', { card: ordered }))).toThrow('site: type "card" declares ordered pages but is not ordered by hand');
    expect(() => defineModule(m('manual', { other: ordered }))).toThrow('site: type "other" declares ordered pages');
    expect(() => defineModule(m('title', { card: { checks: () => [] } }))).not.toThrow();
  });
});

describe('defineModule: site.ownPage', () => {
  const m = (site: ModuleManifest['site'], singleton = true): ModuleManifest => ({
    tenant: 't',
    locale: 'is',
    branding: { name: 'T' },
    types: [defineType({ name: 'home', version: 1, label: 'Home', fields: { title: text({ label: 'Title' }) }, preview: { title: 'title' }, orderBy: 'title' })],
    structure: [{ type: 'home', label: 'Home', ...(singleton && { singleton }) }],
    site,
  });
  const checks = () => [];

  it('accepts it on a single page', () => {
    expect(() => defineModule(m({ home: { ownPage: true, checks } }))).not.toThrow();
  });

  it('is what says that an entry without a path has a page of its own', () => {
    expect([{ checks }, { ownPage: true as const, checks }, { path: () => '/a', checks }].map(hasOwnPage)).toEqual([false, true, true]);
  });

  it('refuses it on a type with many entries, on one the module does not list, and beside a path', () => {
    expect(() => defineModule(m({ home: { ownPage: true, checks } }, false))).toThrow('site: type "home" is said to be a page itself but is not a single page');
    expect(() => defineModule(m({ other: { ownPage: true, checks } }))).toThrow('site: type "other" is said to be a page itself');
    expect(() => defineModule(m({ home: { ownPage: true, path: () => '/', checks } }))).toThrow('site: type "home" has a path');
  });
});

describe('structureItems and isSingleton', () => {
  const m = {
    structure: [
      { type: 'news', label: 'Fréttir' },
      { group: 'G', items: [{ type: 'page', label: 'Síður' }, { type: 'settings', label: 'Stillingar', singleton: true }] },
    ],
  } as ModuleManifest;
  it('lists the items in navigation order', () => {
    expect(structureItems(m).map((i) => i.type)).toEqual(['news', 'page', 'settings']);
  });
  it('knows the singleton types', () => {
    expect(isSingleton(m, 'settings')).toBe(true);
    expect(isSingleton(m, 'news')).toBe(false);
    expect(isSingleton(m, 'unlisted')).toBe(false);
  });
});

describe('defineModule: site.chooseAddress (decision 122.6)', () => {
  const m = (site: ModuleManifest['site'], singleton = false): ModuleManifest => ({
    tenant: 't',
    locale: 'is',
    branding: { name: 'T' },
    types: [defineType({ name: 'work', version: 1, label: 'Work', fields: { title: text({ label: 'Title' }) }, preview: { title: 'title' }, orderBy: 'title' })],
    structure: [{ type: 'work', label: 'Work', ...(singleton && { singleton: true }) }],
    site,
  });
  const checks = () => [];
  const path = (e: { slug: string | null }) => `/work/${e.slug}`;

  it('is off until a module turns it on, for a type with a page of its own', () => {
    const on = defineModule(m({ work: { path, chooseAddress: true, checks } }));
    expect(choosesAddress(on, 'work')).toBe(true);
    expect(choosesAddress(on, 'other')).toBe(false);
    expect(choosesAddress(on, 'constructor')).toBe(false);
    expect(choosesAddress(defineModule(m({ work: { path, checks } })), 'work')).toBe(false);
  });

  it('is refused on a type without a path, on a single page, on one the module does not have, and as anything but true', () => {
    expect(() => defineModule(m({ work: { chooseAddress: true, checks } }))).toThrow('site: type "work" lets an address be chosen but has no path');
    expect(() => defineModule(m({ work: { ownPage: true, chooseAddress: true, checks } }, true))).toThrow('site: type "work" lets an address be chosen but is a single page');
    expect(() => defineModule(m({ work: { path, chooseAddress: true, checks } }, true))).toThrow('site: type "work" lets an address be chosen but is a single page');
    expect(() => defineModule(m({ other: { path, chooseAddress: true, checks } }))).toThrow('site: type "other" lets an address be chosen but is not one of the module\'s types');
    expect(() => defineModule(m({ work: { path, chooseAddress: false as unknown as true, checks } }))).toThrow('site: type "work" has a chooseAddress that is not true');
  });

  it('is how the editor behaves, and no part of the schema', () => {
    const off = moduleSnapshot(defineModule(m({ work: { path, checks } })));
    expect(moduleSnapshot(defineModule(m({ work: { path, chooseAddress: true, checks } })))).toEqual(off);
  });
});
