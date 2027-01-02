import { newsType, type AnyFieldKind, type ProjectionContext, type ReleaseView, type SiteEntry } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import fixture from '../../fixtures/news.json';
import labak, {
  HOME_CAKE_COUNT,
  HOME_MEMBER_COUNT,
  HOME_LATEST_COUNT,
  JOOMLA_SAME_DAY_ORDER,
  MANAGER_TITLES,
  NEWS_PAGE_SIZE,
  newsPageCount,
  newsPageHref,
  newsPageOf,
  siteNewsOrder,
} from '../index.ts';

const news = labak.types.find((t) => t.name === 'news')!;
const site = labak.site.news!;

const entry = (n: number): SiteEntry => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  type: 'news',
  slug: `frett-${n}`,
  sortAt: `2026-01-${String(30 - n).padStart(2, '0')}`,
});
/** A release whose news entries are entry(1)..entry(count), newest first. */
const release = (ids: number[]): ReleaseView => ({ entries: (type) => (type === 'news' ? ids.map(entry) : []) });
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe('labak module', () => {
  it('declares the tenant, locale and the five types', () => {
    expect(labak.tenant).toBe('labak');
    expect(labak.locale).toBe('is');
    expect(labak.types.map((t) => t.name)).toEqual(['news', 'member', 'cake', 'board', 'contact']);
  });
  it('has a list picture for the news, the members and the cakes', () => {
    expect(labak.types.flatMap((t) => (t.preview.media ? [[t.name, t.preview.media]] : []))).toEqual([
      ['news', 'image'],
      ['member', 'logo'],
      ['cake', 'image'],
    ]);
  });
  it('asks about a copied member’s phone and email, and after a year whether what stands is still right', () => {
    const asked = labak.types.flatMap((t) => Object.entries(t.fields).flatMap(([k, f]) => ((f as AnyFieldKind).confirmOnCopy ? [`${t.name}.${k}`] : [])));
    expect(asked).toEqual(['member.phone', 'member.email']);
    expect(labak.review).toEqual({ member: 12, board: 12, contact: 12 });
  });
  it('validates its fixture with the publish validator', () => {
    expect(news.publishValidator().safeParse(fixture).success).toBe(true);
  });
  it('adds secondaryImage and Icelandic labels; the library type is untouched', () => {
    expect(Object.keys(news.fields)).toContain('secondaryImage');
    expect(Object.keys(newsType.fields)).not.toContain('secondaryImage');
    expect(news.label).toBe('Frétt');
    expect(news.fields.title!.label).toBe('Titill');
    expect(news.fields.secondaryImage!.label).toBe('Aukamynd');
    expect(newsType.fields.title.label).toBe('Title');
  });
  it('keeps secondaryImage optional on publish', () => {
    const { secondaryImage: _omit, ...rest } = fixture;
    expect(news.publishValidator().safeParse(rest).success).toBe(true);
  });
  // Decision 42.2 (Q2): the label of the site's source button, an optional single-line text after
  // the library fields (additive; the library type is untouched).
  it('adds an optional, single-line sourceLabel of at most 80 characters', () => {
    expect(Object.keys(news.fields)).toEqual(['title', 'date', 'excerpt', 'image', 'body', 'source', 'secondaryImage', 'sourceLabel', 'gallery']);
    expect(Object.keys(newsType.fields)).not.toContain('sourceLabel');
    const field = news.fields.sourceLabel as { kind: string; label: string; required: boolean; max?: number; multiline?: boolean };
    expect(field).toMatchObject({ kind: 'text', label: 'Texti á heimildahnappi', required: false, max: 80, multiline: false });
    expect(fixture.sourceLabel).toBeTypeOf('string');
    const { sourceLabel: _omit, ...rest } = fixture;
    expect(news.publishValidator().safeParse(rest).success).toBe(true);
    expect(news.publishValidator().safeParse({ ...fixture, sourceLabel: 'x'.repeat(80) }).success).toBe(true);
    expect(news.publishValidator().safeParse({ ...fixture, sourceLabel: 'x'.repeat(81) }).success).toBe(false);
    expect(news.publishValidator().safeParse({ ...fixture, sourceLabel: 'Lesa\nmeira' }).success).toBe(false);
    // WR-03: the limit binds publishing; a draft keeps a longer text, up to the bound of its own.
    expect(news.draftValidator().safeParse({ sourceLabel: 'x'.repeat(81) }).success).toBe(true);
    expect(news.draftValidator().safeParse({ sourceLabel: 'x'.repeat(2001) }).success).toBe(false);
  });
  it('projects sourceLabel into the delivery bundle as a string or null', () => {
    expect(news.fields.sourceLabel!.tsType()).toBe('string | null');
    // A text field's projection needs no context (no references to resolve): any use of it throws.
    const ctx = new Proxy({} as ProjectionContext, {
      get: (_target, key) => {
        throw new Error(`a text projection read the context (${String(key)})`);
      },
    });
    expect(news.fields.sourceLabel!.project(undefined, ctx)).toBeNull();
    expect(news.fields.sourceLabel!.project('Lesa frétt á mbl.is', ctx)).toBe('Lesa frétt á mbl.is');
  });
  it('builds the path from the slug and refuses an entry without one', () => {
    expect(site.path!(entry(1))).toBe('/frettir/frett-1');
    expect(() => site.path!({ ...entry(1), slug: null })).toThrow();
  });
  it('checks own path, list and home for an entry among the latest six', () => {
    expect(HOME_LATEST_COUNT).toBe(6);
    const r = release(range(7));
    expect(site.checks(entry(6), r, null)).toEqual([
      { path: '/frettir/frett-6', expect: 'present' },
      { path: '/frettir', expect: 'present' },
      { path: '/', expect: 'present' },
    ]);
  });
  it('has no home check for the seventh-newest entry', () => {
    const checks = site.checks(entry(7), release(range(7)), null);
    expect(checks.map((c) => c.path)).toEqual(['/frettir/frett-7', '/frettir']);
    expect(checks.every((c) => c.expect === 'present')).toBe(true);
  });
  it('yields three absent checks when an entry at position 2 is unpublished', () => {
    const previous = release(range(8));
    const current = release([1, 3, 4, 5, 6, 7, 8]);
    expect(site.checks(entry(2), current, previous)).toEqual([
      { path: '/frettir/frett-2', expect: 'absent' },
      { path: '/frettir', expect: 'absent' },
      { path: '/', expect: 'absent' },
    ]);
  });
  it('has no home check when an unpublished entry was not among the latest six before', () => {
    const previous = release(range(8));
    const current = release([1, 2, 3, 4, 5, 6, 7]);
    expect(site.checks(entry(8), current, previous).map((c) => c.path)).toEqual(['/frettir/frett-8', '/frettir']);
  });
  it('has no home check for an absent entry when there is no previous release', () => {
    expect(site.checks(entry(1), release([]), null).map((c) => c.path)).toEqual(['/frettir/frett-1', '/frettir']);
  });
});

type F = { kind: string; label: string; required: boolean; max?: number; multiline?: boolean; options?: { value: string }[]; item?: unknown };
const typeOf = (name: string) => labak.types.find((t) => t.name === name)!;
const f = (type: string, key: string) => typeOf(type).fields[key] as unknown as F;

/** A release holding entries of one type, with ids 1..n, in the given order. */
const relOf = (type: string, ids: number[]): ReleaseView => ({
  entries: (t) => (t === type ? ids.map((n) => ({ ...entry(n), type, slug: null })) : []),
});
/** Stored list items: a unique `_key` and the value. */
const items = (n: number, value: unknown) => Array.from({ length: n }, (_, i) => ({ _key: `k${i}`, value }));
const ent = (type: string, n: number): SiteEntry => ({ ...entry(n), type, slug: null });

describe('labak menu and types', () => {
  it('lists the menu in the approved order, singletons marked', () => {
    expect(labak.structure).toEqual([
      {
        group: 'Efni',
        items: [
          { type: 'news', label: 'Fréttir', create: 'Ný frétt', empty: 'Engar fréttir ennþá.', icon: 'newspaper' },
          { type: 'cake', label: 'Kaka ársins', create: 'Ný kaka ársins', empty: 'Engin kaka ársins ennþá.', icon: 'cake', views: ['grid'] },
        ],
      },
      {
        group: 'Sambandið',
        items: [
          { type: 'member', label: 'Félagsmenn', create: 'Nýr félagsmaður', empty: 'Engir félagsmenn ennþá.', icon: 'users', views: ['cards'], picture: 'whole' },
          { type: 'board', label: 'Stjórn', singleton: true },
          { type: 'contact', label: 'Tengiliðaupplýsingar', singleton: true },
        ],
      },
    ]);
  });
  it('labels the types; member is at version 2 (the copy batch), the rest at 1', () => {
    expect(labak.types.map((t) => [t.name, t.label, t.version])).toEqual([
      ['news', 'Frétt', 1],
      ['member', 'Félagsmaður', 2],
      ['cake', 'Kaka ársins', 1],
      ['board', 'Stjórn', 1],
      ['contact', 'Tengiliðaupplýsingar', 1],
    ]);
  });
  it('adds news.gallery: an optional list of images, at most 20, without touching body', () => {
    expect(f('news', 'gallery')).toMatchObject({ kind: 'list', label: 'Fleiri myndir', required: false, max: 20 });
    expect(news.publishValidator().safeParse({ ...fixture, gallery: [] }).success).toBe(true);
    const img = fixture.image;
    expect(news.publishValidator().safeParse({ ...fixture, gallery: items(20, img) }).success).toBe(true);
    expect(news.publishValidator().safeParse({ ...fixture, gallery: items(21, img) }).success).toBe(false);
    expect(Object.keys(newsType.fields)).not.toContain('gallery');
  });
  it('member: manual order, required name, location and logo, three manager titles', () => {
    const m = typeOf('member');
    expect(m.orderBy).toBe('manual');
    expect(m.preview.title).toBe('name');
    expect(Object.keys(m.fields)).toEqual(['name', 'address', 'location', 'manager', 'managerTitle', 'phone', 'fax', 'email', 'website', 'facebook', 'instagram', 'logo']);
    for (const k of ['name', 'location', 'logo']) expect(f('member', k).required).toBe(true);
    for (const k of ['address', 'manager', 'managerTitle', 'phone', 'fax', 'email', 'website', 'facebook', 'instagram']) expect(f('member', k).required).toBe(false);
    expect([f('member', 'name').max, f('member', 'address').max, f('member', 'location').max, f('member', 'manager').max]).toEqual([120, 120, 200, 120]);
    expect([f('member', 'phone').max, f('member', 'fax').max, f('member', 'email').max]).toEqual([40, 40, 200]);
    expect(f('member', 'managerTitle').options).toEqual([
      { value: 'Framkvæmdastjóri', label: 'Framkvæmdastjóri' },
      { value: 'Meistari', label: 'Meistari' },
      { value: 'Framleiðslustjóri', label: 'Framleiðslustjóri' },
    ]);
    expect(MANAGER_TITLES).toEqual(f('member', 'managerTitle').options);
    for (const k of ['website', 'facebook', 'instagram']) expect(f('member', k).kind).toBe('link');
    expect(f('member', 'logo').kind).toBe('image');
    expect(f('member', 'managerTitle').kind).toBe('select');
  });
  it('board: singleton fields with their limits', () => {
    const ok = (x: object) => typeOf('board').publishValidator().safeParse({ chairman: 'A', ...x }).success;
    expect(ok({ members: items(10, 'B'), deputies: items(10, 'C') })).toBe(true);
    expect(ok({ members: items(11, 'B') })).toBe(false);
    expect(ok({ deputies: items(11, 'C') })).toBe(false);
    expect(ok({ formerChairmen: items(60, { name: 'B', years: '1990' }) })).toBe(true);
    expect(ok({ formerChairmen: items(61, { name: 'B', years: '1990' }) })).toBe(false);
    const b = typeOf('board');
    expect(b.preview.title).toBe('chairman');
    expect(f('board', 'chairman')).toMatchObject({ kind: 'text', required: true, max: 120 });
    const inner = (key: string) => (f('board', key) as unknown as { of: F }).of;
    for (const k of ['members', 'deputies']) {
      expect(f('board', k)).toMatchObject({ kind: 'list', required: false, max: 10 });
      expect(inner(k)).toMatchObject({ kind: 'text', max: 120 });
    }
    const former = (inner('formerChairmen') as unknown as { fields: Record<string, F> }).fields;
    expect(former.years).toMatchObject({ kind: 'text', required: true, max: 40 });
    expect(f('board', 'formerChairmen')).toMatchObject({ kind: 'list', required: false, max: 60, label: 'Formenn frá upphafi' });
    const v = b.publishValidator();
    expect(v.safeParse({ chairman: 'Test Person' }).success).toBe(true);
    expect(v.safeParse({}).success).toBe(false);
    expect(v.safeParse({ chairman: 'A', formerChairmen: items(1, { name: 'B' }) }).success).toBe(false);
    expect(v.safeParse({ chairman: 'A', formerChairmen: items(1, { name: 'B', years: '1990-1995' }) }).success).toBe(true);
  });
  it('cake: manual order titled by year, year limited to 4, reference to news', () => {
    const c = typeOf('cake');
    expect(c.orderBy).toBe('manual');
    expect(c.preview.title).toBe('year');
    expect(f('cake', 'year')).toMatchObject({ kind: 'text', required: true, max: 4 });
    expect(f('cake', 'name')).toMatchObject({ required: true, max: 120 });
    expect(f('cake', 'image').required).toBe(true);
    expect(f('cake', 'description')).toMatchObject({ kind: 'text', required: false, max: 1000, multiline: true });
    expect(f('cake', 'news')).toMatchObject({ kind: 'reference', required: false, label: 'Tengd frétt' });
    expect((f('cake', 'news') as unknown as { to: string[] }).to).toEqual(['news']);
  });
  it('contact: DLD shape, email required, address group, at most 8 socials', () => {
    const v = typeOf('contact').publishValidator();
    expect(f('contact', 'email')).toMatchObject({ kind: 'text', required: true, max: 200 });
    expect(f('contact', 'phone')).toMatchObject({ required: false, max: 40 });
    expect(f('contact', 'socials')).toMatchObject({ kind: 'list', max: 8 });
    expect(v.safeParse({ email: 'test@example.is' }).success).toBe(true);
    expect(v.safeParse({}).success).toBe(false);
    expect(v.safeParse({ email: 'a@example.is', address: { line2: 'x' } }).success).toBe(false);
    expect(v.safeParse({ email: 'a@example.is', address: { line1: 'Gata 1' } }).success).toBe(true);
    const soc = (n: number) => items(n, { label: 'Facebook', url: { href: 'https://example.is' } });
    expect(v.safeParse({ email: 'a@example.is', socials: soc(8) }).success).toBe(true);
    expect(v.safeParse({ email: 'a@example.is', socials: soc(9) }).success).toBe(false);
  });
});

describe('labak site checks for content with no page of its own', () => {
  it('only news has a path', () => {
    expect(Object.keys(labak.site).sort()).toEqual(['board', 'cake', 'contact', 'member', 'news']);
    for (const t of ['member', 'cake', 'board', 'contact']) expect(labak.site[t]!.path).toBeUndefined();
  });
  it('member: /um-felagid, and / for the first six', () => {
    const s = labak.site.member!;
    expect(HOME_MEMBER_COUNT).toBe(6);
    const r = relOf('member', range(7));
    expect(s.checks(ent('member', 6), r, null)).toEqual([
      { path: '/um-felagid', expect: 'present' },
      { path: '/', expect: 'present' },
    ]);
    expect(s.checks(ent('member', 7), r, null)).toEqual([{ path: '/um-felagid', expect: 'present' }]);
  });
  it('member: uses the order of the release, not the date', () => {
    // Entry 9 is the oldest by date but first in the release's order; entry 6 is the 6th by date
    // but 7th in the release.
    const s = labak.site.member!;
    const r = relOf('member', [9, 1, 2, 3, 4, 5, 6]);
    expect(s.checks(ent('member', 9), r, null).map((c) => c.path)).toEqual(['/um-felagid', '/']);
    expect(s.checks(ent('member', 6), r, null).map((c) => c.path)).toEqual(['/um-felagid']);
  });
  it('member: a withdrawn entry is placed by the previous release order, not the date', () => {
    const s = labak.site.member!;
    const previous = relOf('member', [9, 1, 2, 3, 4, 5, 6]);
    expect(s.checks(ent('member', 9), relOf('member', [1, 2, 3, 4, 5, 6]), previous)).toEqual([
      { path: '/um-felagid', expect: 'absent' },
      { path: '/', expect: 'absent' },
    ]);
    expect(s.checks(ent('member', 6), relOf('member', [9, 1, 2, 3, 4, 5]), previous)).toEqual([{ path: '/um-felagid', expect: 'absent' }]);
  });
  it('member: absent checks come from the previous release', () => {
    const s = labak.site.member!;
    const previous = relOf('member', range(8));
    expect(s.checks(ent('member', 2), relOf('member', [1, 3, 4, 5, 6, 7, 8]), previous)).toEqual([
      { path: '/um-felagid', expect: 'absent' },
      { path: '/', expect: 'absent' },
    ]);
    expect(s.checks(ent('member', 8), relOf('member', range(7)), previous)).toEqual([{ path: '/um-felagid', expect: 'absent' }]);
    expect(s.checks(ent('member', 1), relOf('member', []), null)).toEqual([{ path: '/um-felagid', expect: 'absent' }]);
  });
  it('cake: /kaka-arsins, and / for the first only', () => {
    const s = labak.site.cake!;
    expect(HOME_CAKE_COUNT).toBe(1);
    const r = relOf('cake', range(3));
    expect(s.checks(ent('cake', 1), r, null)).toEqual([
      { path: '/kaka-arsins', expect: 'present' },
      { path: '/', expect: 'present' },
    ]);
    expect(s.checks(ent('cake', 2), r, null)).toEqual([{ path: '/kaka-arsins', expect: 'present' }]);
  });
  it('cake: uses the order of the release, not the date', () => {
    const s = labak.site.cake!;
    const r = relOf('cake', [3, 1, 2]);
    expect(s.checks(ent('cake', 3), r, null).map((c) => c.path)).toEqual(['/kaka-arsins', '/']);
    expect(s.checks(ent('cake', 1), r, null).map((c) => c.path)).toEqual(['/kaka-arsins']);
  });
  it('cake: a withdrawn entry is placed by the previous release order, not the date', () => {
    const s = labak.site.cake!;
    const previous = relOf('cake', [3, 1, 2]);
    expect(s.checks(ent('cake', 3), relOf('cake', [1, 2]), previous)).toEqual([
      { path: '/kaka-arsins', expect: 'absent' },
      { path: '/', expect: 'absent' },
    ]);
    expect(s.checks(ent('cake', 1), relOf('cake', [3, 2]), previous)).toEqual([{ path: '/kaka-arsins', expect: 'absent' }]);
  });
  it('cake: absent checks come from the previous release', () => {
    const s = labak.site.cake!;
    const previous = relOf('cake', range(3));
    expect(s.checks(ent('cake', 1), relOf('cake', [2, 3]), previous)).toEqual([
      { path: '/kaka-arsins', expect: 'absent' },
      { path: '/', expect: 'absent' },
    ]);
    expect(s.checks(ent('cake', 3), relOf('cake', [1, 2]), previous)).toEqual([{ path: '/kaka-arsins', expect: 'absent' }]);
    expect(s.checks(ent('cake', 1), relOf('cake', []), null)).toEqual([{ path: '/kaka-arsins', expect: 'absent' }]);
  });
  it('board: /um-felagid, present or absent', () => {
    const s = labak.site.board!;
    expect(s.checks(ent('board', 1), relOf('board', [1]), null)).toEqual([{ path: '/um-felagid', expect: 'present' }]);
    expect(s.checks(ent('board', 1), relOf('board', []), null)).toEqual([{ path: '/um-felagid', expect: 'absent' }]);
  });
  it('contact: / and /hafa-samband, present or absent', () => {
    const s = labak.site.contact!;
    expect(s.checks(ent('contact', 1), relOf('contact', [1]), null)).toEqual([
      { path: '/', expect: 'present' },
      { path: '/hafa-samband', expect: 'present' },
    ]);
    expect(s.checks(ent('contact', 1), relOf('contact', []), null)).toEqual([
      { path: '/', expect: 'absent' },
      { path: '/hafa-samband', expect: 'absent' },
    ]);
  });
});

// The copy batch (stage 10, Einar 2026-11-23): two labels, and one stored value corrected, which
// takes member to version 2 with the transform 1 -> 2 (spec §5.3).
describe('labak copy batch', () => {
  it('labels news.image „Aðalmynd"; the gallery item and the cake image stay „Mynd"', () => {
    expect(f('news', 'image').label).toBe('Aðalmynd');
    expect((f('news', 'gallery') as unknown as { of: F }).of.label).toBe('Mynd');
    expect(f('cake', 'image').label).toBe('Mynd');
  });
  it('labels board.chairman „Núverandi formaður"; the formerChairmen items stay „Formaður"', () => {
    expect(f('board', 'chairman').label).toBe('Núverandi formaður');
    expect((f('board', 'formerChairmen') as unknown as { of: F }).of.label).toBe('Formaður');
  });

  const member = typeOf('member');
  const v1 = {
    name: 'Bakarí',
    location: 'Reykjavík',
    manager: 'Nafn Nafnsson',
    managerTitle: 'Framkvæmdarstjóri',
    phone: '555 0000',
    website: { href: 'https://example.is/' },
    logo: { _ref: '11111111-1111-4111-8111-111111111111', _kind: 'asset', alt: '' },
    unknownKey: 'kept on read',
  };

  it('ships exactly the transform 1 -> 2', () => {
    expect(member.version).toBe(2);
    expect(Object.keys(member.transforms ?? {})).toEqual(['1']);
  });
  it('maps „Framkvæmdarstjóri" to „Framkvæmdastjóri" and leaves every other field as it was', () => {
    expect(member.upcast(v1, 1)).toEqual({ ...v1, managerTitle: 'Framkvæmdastjóri' });
  });
  it('leaves the other two titles unchanged', () => {
    for (const title of ['Meistari', 'Framleiðslustjóri']) expect(member.upcast({ ...v1, managerTitle: title }, 1)).toEqual({ ...v1, managerTitle: title });
  });
  it('leaves an absent or null title as it is', () => {
    const { managerTitle: _omit, ...absent } = v1;
    const out = member.upcast(absent, 1) as Record<string, unknown>;
    expect(out).toEqual(absent);
    expect('managerTitle' in out).toBe(false);
    expect(member.upcast({ ...v1, managerTitle: null }, 1)).toEqual({ ...v1, managerTitle: null });
  });
  it('does not change the data it is given (a revision is never rewritten)', () => {
    const stored = structuredClone(v1);
    member.upcast(stored, 1);
    expect(stored).toEqual(v1);
  });
  it('returns version-2 data as it is', () => {
    const v2 = { ...v1, managerTitle: 'Framkvæmdastjóri' };
    expect(member.upcast(v2, 2)).toBe(v2);
  });
  it('turns every valid version-1 title into valid version-2 data', () => {
    const publish = member.publishValidator();
    const draft = member.draftValidator();
    for (const title of ['Framkvæmdarstjóri', 'Meistari', 'Framleiðslustjóri', undefined, null]) {
      const data = { ...v1, managerTitle: title };
      const up = member.upcast(data, 1);
      expect(draft.safeParse(up).success).toBe(true);
      expect(publish.safeParse(up).success).toBe(true);
    }
    // The old spelling is no longer a valid value at version 2: only the transform carries it over.
    expect(draft.safeParse({ ...v1, managerTitle: 'Framkvæmdarstjóri' }).success).toBe(false);
  });
});

// The site paginates `/frettir` (its commit 14f6cc6, 2026-11-23): twelve articles a page, newest
// first; page 1 is /frettir, page n /frettir/sida/<n>. The checks look on the page the article is on.
describe('labak news checks on the paginated /frettir', () => {
  /** n articles, entry(1) newest: dated 2026-01-01 minus i days so any count stays newest first. */
  const dated = (n: number, sortAt?: string): SiteEntry => ({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    type: 'news',
    slug: `frett-${n}`,
    sortAt: sortAt ?? new Date(Date.UTC(2026, 0, 1) - n * 86_400_000).toISOString(),
  });
  const rel = (list: SiteEntry[]): ReleaseView => ({ entries: (type) => (type === 'news' ? list : []) });
  const many = (count: number) => Array.from({ length: count }, (_, i) => dated(i + 1));
  const paths = (cs: { path: string; expect: string }[]) => cs.map((c) => `${c.expect} ${c.path}`);

  it('mirrors the site: twelve a page, /frettir then /frettir/sida/<n>, at least one page', () => {
    expect(NEWS_PAGE_SIZE).toBe(12);
    expect([0, 11, 12, 23, 24, 63].map(newsPageOf)).toEqual([1, 1, 2, 2, 3, 6]);
    expect([0, 1, 12, 13, 64].map(newsPageCount)).toEqual([1, 1, 1, 2, 6]);
    expect([1, 2, 6].map(newsPageHref)).toEqual(['/frettir', '/frettir/sida/2', '/frettir/sida/6']);
  });

  it('a page boundary: the twelfth article is on /frettir, the thirteenth on /frettir/sida/2', () => {
    const r = rel(many(30));
    expect(paths(site.checks(dated(12), r, null))).toEqual(['present /frettir/frett-12', 'present /frettir']);
    expect(paths(site.checks(dated(13), r, null))).toEqual(['present /frettir/frett-13', 'present /frettir/sida/2']);
  });

  it('an unchanged republish of an old article (the 2026-12-04 case): its own page, no absent check', () => {
    const r = rel(many(64));
    expect(paths(site.checks(dated(61), r, r))).toEqual(['present /frettir/frett-61', 'present /frettir/sida/6']);
  });

  it('a new article: present on page 1 and the home page, nothing it left', () => {
    const before = many(30);
    const added = dated(0);
    expect(paths(site.checks(added, rel([added, ...before]), rel(before)))).toEqual(['present /frettir/frett-0', 'present /frettir', 'present /']);
  });

  it('newer articles push an article over a boundary: present on its new page, absent from the one it left', () => {
    const before = many(30); // frett-12 at position 11: page 1
    const now = [dated(0), ...before]; // frett-12 at position 12: page 2
    expect(paths(site.checks(dated(12), rel(now), rel(before)))).toEqual([
      'present /frettir/frett-12',
      'present /frettir/sida/2',
      'absent /frettir',
    ]);
  });

  it('a date change moves an article from the home page to page 3: present there, absent from page 1 and the home page', () => {
    const before = many(40); // frett-2 at position 1: page 1, on the home page
    const moved = dated(2, new Date(Date.UTC(2026, 0, 1) - 30.5 * 86_400_000).toISOString());
    // The site sorts by day: the moved article now shares frett-31's day and, listed after it in the
    // release, comes after it (position 30, page 3).
    const now = siteNewsOrder([...before.filter((x) => x.id !== moved.id), moved]);
    expect(positionIn(now, moved)).toBe(30);
    expect(paths(site.checks(moved, rel(now), rel(before)))).toEqual([
      'present /frettir/frett-2',
      'present /frettir/sida/3',
      'absent /frettir',
      'absent /',
    ]);
  });

  it('a date change within its page: no absent check', () => {
    const before = many(30);
    const moved = dated(20, new Date(Date.UTC(2026, 0, 1) - 22.5 * 86_400_000).toISOString());
    const now = siteNewsOrder([...before.filter((x) => x.id !== moved.id), moved]);
    expect(paths(site.checks(moved, rel(now), rel(before)))).toEqual(['present /frettir/frett-20', 'present /frettir/sida/2']);
  });

  it('a withdrawal: absent from its own page and the page of /frettir it was on', () => {
    const before = many(64);
    const gone = dated(40);
    expect(paths(site.checks(gone, rel(before.filter((x) => x.id !== gone.id)), rel(before)))).toEqual([
      'absent /frettir/frett-40',
      'absent /frettir/sida/4',
    ]);
  });

  it('a withdrawal that empties the last page checks the new last page (an absent check needs a page that answers 200)', () => {
    const before = many(25); // frett-25 alone on page 3
    const gone = dated(25);
    expect(paths(site.checks(gone, rel(before.filter((x) => x.id !== gone.id)), rel(before)))).toEqual([
      'absent /frettir/frett-25',
      'absent /frettir/sida/2',
    ]);
  });

  it('a withdrawal from the home page: absent from /frettir and the home page', () => {
    const before = many(20);
    const gone = dated(3);
    expect(paths(site.checks(gone, rel(before.filter((x) => x.id !== gone.id)), rel(before)))).toEqual([
      'absent /frettir/frett-3',
      'absent /frettir',
      'absent /',
    ]);
  });

  it('the site’s same-day order: imported pairs in the old site’s order, before the day’s other articles', () => {
    const day = '2017-03-22T00:00:00.000Z';
    const at = (n: number, slug: string, sortAt = day): SiteEntry => ({ ...dated(n), slug, sortAt });
    // The release lists them by id: the pair in the opposite order, another article of the day first.
    const other = at(1, 'onnur-frett-sama-dag');
    const kona = at(2, 'kona-i-stjorn-labak-2017');
    const urslit = at(3, 'nemakeppni-2017-urslit');
    expect(JOOMLA_SAME_DAY_ORDER.indexOf('nemakeppni-2017-urslit')).toBeLessThan(JOOMLA_SAME_DAY_ORDER.indexOf('kona-i-stjorn-labak-2017'));
    expect(siteNewsOrder([other, kona, urslit]).map((x) => x.slug)).toEqual(['nemakeppni-2017-urslit', 'kona-i-stjorn-labak-2017', 'onnur-frett-sama-dag']);
    // Straddling a page boundary, the order decides the page: eleven newer articles, then the day.
    const newer = Array.from({ length: 11 }, (_, i) => at(100 + i, `nyrri-${i}`, `2018-01-${String(20 - i).padStart(2, '0')}T00:00:00.000Z`));
    const r = rel([...newer, other, kona, urslit]);
    expect(paths(site.checks(urslit, r, null))[1]).toBe('present /frettir');
    expect(paths(site.checks(kona, r, null))[1]).toBe('present /frettir/sida/2');
  });

  it('an article with no date is listed last, as the site does', () => {
    const undated = { ...dated(99), sortAt: null };
    expect(siteNewsOrder([undated, ...many(3)]).at(-1)!.id).toBe(undated.id);
  });
});

// SV-02: the help page's notes say in words what the constants above say in numbers. A constant that
// changes fails here, so that the note is changed with it.
describe('the help page\'s notes', () => {
  const notes = labak.help!.notes;
  it('say what the home page and the news pages list, as the module computes it', () => {
    expect([HOME_CAKE_COUNT, HOME_MEMBER_COUNT, HOME_LATEST_COUNT, NEWS_PAGE_SIZE]).toEqual([1, 6, 6, 12]);
    expect(notes.find((n) => n.topic === 'ordering')!.text).toBe('Forsíða vefsins sýnir efstu kökuna í „Kaka ársins“ og sex efstu félagsmennina í „Félagsmenn“.');
    expect(notes.find((n) => n.title === 'Fréttir')!.text).toContain('Forsíðan sýnir sex nýjustu fréttirnar og fréttasíðan tólf á hverri síðu.');
  });
  it('are a handful, each beside a task or under a heading of its own', () => {
    expect(notes.length).toBeLessThanOrEqual(5);
    for (const note of notes) expect(note.topic ?? note.title).toBeTruthy();
  });
});

const positionIn = (list: SiteEntry[], e: SiteEntry) => list.findIndex((x) => x.id === e.id);
