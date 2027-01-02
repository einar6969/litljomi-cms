import { describe, expect, it } from 'vitest';
import { hasOwnPage, isSingleton, newsType as libraryNews, structureItems, workspaceOf, type AnyFieldKind, type ReleaseView, type SiteEntry } from '@litljomi/cms-schema';
import project from '../../fixtures/project.json';
import news from '../../fixtures/news.json';
import person from '../../fixtures/person.json';
import home from '../../fixtures/home.json';
import contact from '../../fixtures/contact.json';
import services from '../../fixtures/services.json';
import siteImages from '../../fixtures/site-images.json';
import dld, { CATEGORIES, HOME_LATEST_COUNT } from '../index.ts';

const type = (name: string) => dld.types.find((t) => t.name === name)!;
const field = (t: string, k: string) => type(t).fields[k] as AnyFieldKind & { max?: number; min?: number; of?: AnyFieldKind & { still?: string }; fields?: Record<string, AnyFieldKind & { max?: number }> };
const ok = (t: string, data: unknown) => type(t).publishValidator().safeParse(data).success;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const post = (n: number, sortAt: string | null = `2026-01-${String(30 - n).padStart(2, '0')}`, slug = `frett-${n}`): SiteEntry => ({ id: id(n), type: 'news', slug, sortAt });
const releaseOf = (entries: SiteEntry[], t = 'news'): ReleaseView => ({ entries: (x) => (x === t ? entries : []) });

describe('dld module', () => {
  it("has DLD's brand mark, which defineModule accepted as the module loaded", () => {
    expect(dld.branding.mark?.svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 324\.867 190\.442">/);
    expect(dld.branding.mark?.svg).not.toContain('metadata');
  });

  it('declares the tenant, locale, seven types and the structure', () => {
    expect(dld.tenant).toBe('dld');
    expect(dld.locale).toBe('is');
    expect(dld.branding.name).toBe('Dagný Land Design');
    expect(dld.types.map((t) => t.name)).toEqual(['project', 'news', 'person', 'home', 'contact', 'services', 'site-images']);
    expect(structureItems(dld).map((s) => s.type)).toEqual(['project', 'news', 'person', 'home', 'services', 'site-images', 'contact']);
    // Decision 103.2: the views are the module's to choose; the first is the default.
    expect(structureItems(dld).filter((s) => !s.singleton).map((s) => [s.create, s.views])).toEqual([
      ['Nýtt verk', ['table', 'grid']],
      ['Ný frétt', ['table', 'grid']],
      ['Nýr starfsmaður', ['cards']],
    ]);
    // Einar, 2026-12-20: the start page's „Ný færsla“ makes a project or a news post; staff are made from their list or the search.
    expect(structureItems(dld).filter((s) => s.createOnHome === false).map((s) => s.type)).toEqual(['person']);
    for (const t of ['home', 'contact', 'services', 'site-images']) expect(isSingleton(dld, t)).toBe(true);
    for (const t of ['project', 'news', 'person']) expect(isSingleton(dld, t)).toBe(false);
  });

  it('asks about a copied project’s facts as one and a copied person’s email, and after a year whether the staff and the contact details are still right', () => {
    const asked = dld.types.flatMap((t) => Object.entries(t.fields).flatMap(([k, f]) => ((f as AnyFieldKind).confirmOnCopy ? [`${t.name}.${k}`] : [])));
    expect(asked).toEqual(['project.facts', 'person.email']);
    expect(dld.review).toEqual({ person: 12, contact: 12 });
  });

  it('a project, a news post, the home page and the services have a page; the others are shown on pages they share', () => {
    const paged = dld.types.filter((t) => hasOwnPage(dld.site[t.name]!)).map((t) => t.name);
    expect(paged).toEqual(['project', 'news', 'home', 'services']);
  });

  it('the menu reads as approved (Einar, 2026-12-16): two groups, and Uppsetning with three pages that publish by name', () => {
    expect(dld.structure.map((s) => ('group' in s ? [s.group, s.items.map((i) => ('workspace' in i ? i.workspace : i.label))] : s))).toEqual([
      ['Efni', ['Verk', 'Fréttir', 'Starfsfólk']],
      ['Vefurinn', ['Uppsetning', 'Upplýsingar']],
    ]);
    const pages = workspaceOf(dld, 'home')!;
    expect(pages.items.map((i) => [i.type, i.label, i.words?.publish])).toEqual([
      ['home', 'Forsíða', 'Birta forsíðu'],
      ['services', 'Þjónusta', 'Birta þjónustu'],
      ['site-images', 'Stakar myndir', 'Birta stakar myndir'],
    ]);
    expect(workspaceOf(dld, 'contact')).toBeUndefined();
  });

  it('validates every fixture with the publish validator', () => {
    expect(ok('project', project)).toBe(true);
    expect(ok('news', news)).toBe(true);
    expect(ok('person', person)).toBe(true);
    expect(ok('home', home)).toBe(true);
    expect(ok('contact', contact)).toBe(true);
    expect(ok('services', services)).toBe(true);
    expect(ok('site-images', siteImages)).toBe(true);
  });

  it('project: required title and images, limits, seven optional facts', () => {
    expect(ok('project', { ...project, title: '' })).toBe(false);
    expect(ok('project', { ...project, title: 'x'.repeat(121) })).toBe(false);
    expect(ok('project', { ...project, images: [] })).toBe(false);
    const { images: _i, ...noImages } = project;
    expect(ok('project', noImages)).toBe(false);
    expect(ok('project', { title: 'T', images: project.images })).toBe(true);
    const img = project.images[0]!;
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...img, _key: `k${i}` }));
    expect(ok('project', { ...project, images: many(40) })).toBe(true);
    expect(ok('project', { ...project, images: many(41) })).toBe(false);
    expect(Object.keys(field('project', 'facts').fields!)).toEqual(['client', 'year', 'contractors', 'collaborators', 'location', 'role', 'award']);
    expect(ok('project', { ...project, facts: { client: 'x'.repeat(300) } })).toBe(true);
    expect(ok('project', { ...project, facts: { client: 'x'.repeat(301) } })).toBe(false);
    expect(Object.values(field('project', 'facts').fields!).every((f) => !f.required && f.max === 300)).toBe(true);
    expect(type('project').preview).toEqual({ title: 'title', media: 'images', detail: 'categories' });
  });

  it('project: the seven categories, at most seven chosen, unknown value refused', () => {
    expect(CATEGORIES.map((c) => c.value)).toEqual(['fraedsluefni', 'honnun', 'samkeppnir', 'skipulag-utivist', 'voruhonnun', 'thatttokuhonnun', 'throunarverkefni']);
    const cats = (vals: string[]) => vals.map((value, i) => ({ _key: `c${i}`, value }));
    expect(ok('project', { ...project, categories: cats(CATEGORIES.map((c) => c.value)) })).toBe(true);
    expect(ok('project', { ...project, categories: cats(['annad']) })).toBe(false);
    expect(field('project', 'categories').max).toBe(7);
  });

  it('select values and labels are as approved, verbatim', () => {
    expect(CATEGORIES.map((c) => c.label)).toEqual(['Fræðsluefni', 'Hönnun', 'Samkeppnir', 'Skipulag / útivist', 'Vöruhönnun', 'Þátttökuhönnun', 'Þróunarverkefni, sýningar og innsetningar']);
    expect(field('project', 'categories').of).toMatchObject({ kind: 'select', options: CATEGORIES });
    expect(field('news', 'kind')).toMatchObject({
      kind: 'select',
      options: [
        { value: 'frett', label: 'Frétt eða verkefnapistill' },
        { value: 'jolakvedja', label: 'Jólakveðja' },
      ],
    });
  });

  it('editor labels of copy batch 2 are as approved', () => {
    type L = AnyFieldKind & { label?: string; of?: L; fields?: Record<string, L> };
    const f = (t: string, k: string) => field(t, k) as unknown as L;
    expect(f('contact', 'footerText').label).toBe('Texti aftan við höfundarréttarmerki í fæti');
    expect(f('contact', 'address').fields!.line1!.label).toBe('Gata og húsnúmer');
    expect(f('contact', 'address').fields!.line2!.label).toBe('Póstnúmer og staður');
    expect(f('contact', 'socials').of!.fields!.label!.label).toBe('Nafn miðils');
    expect(f('news', 'kind').label).toBe('Tegund færslu');
    const items = f('person', 'bio').of!.fields!.items!;
    expect(items.label).toBe('Atriði undir fyrirsögn');
    expect(items.of!.label).toBe('Atriði');
    expect(f('person', 'portrait').label).toBe('Andlitsmynd');
    expect(f('project', 'images').of!.label).toBe('Mynd');
    expect(f('news', 'gallery').of!.label).toBe('Mynd');
  });

  it('videos: video kind with a required still, at most six, on project and news', () => {
    for (const t of ['project', 'news']) {
      expect(field(t, 'videos')).toMatchObject({ kind: 'list', required: false, max: 6 });
      expect(field(t, 'videos').of).toMatchObject({ kind: 'video', still: 'required' });
    }
    const clip = project.videos[0]!;
    expect(ok('project', { ...project, videos: [{ ...clip, value: { ...clip.value, still: null } }] })).toBe(false);
    const seven = Array.from({ length: 7 }, (_, i) => ({ ...clip, _key: `v${i}` }));
    expect(ok('project', { ...project, videos: seven })).toBe(false);
  });

  it('project and news: an optional lead of at most 300 characters and an optional hero video with an optional still', () => {
    for (const [t, base] of [['project', project], ['news', news]] as const) {
      expect(field(t, 'lead')).toMatchObject({ kind: 'text', required: false, max: 300 });
      expect(field(t, 'heroVideo')).toMatchObject({ kind: 'video', required: false, still: 'optional' });
      const { lead: _l, heroVideo: _h, ...bare } = base;
      expect(ok(t, bare)).toBe(true);
      expect(ok(t, { ...base, lead: 'x'.repeat(300) })).toBe(true);
      expect(ok(t, { ...base, lead: 'x'.repeat(301) })).toBe(false);
      const clip = { url: 'https://vimeo.com/76979871', title: 'T' };
      expect(ok(t, { ...base, heroVideo: { ...clip, still: null } })).toBe(true);
      expect(ok(t, { ...base, heroVideo: { ...clip, still: { _ref: '33333333-3333-4333-8333-333333333333', _kind: 'asset', alt: '' } } })).toBe(true);
      expect(ok(t, { ...base, heroVideo: { ...clip, url: 'https://example.com/v.mp4', still: null } })).toBe(false);
    }
    expect(Object.keys(type('project').fields)).toEqual(['title', 'lead', 'categories', 'heroVideo', 'images', 'body', 'facts', 'videos']);
  });

  it('services: eight optional lists of at most three project references, labelled by service', () => {
    const keys = { thatttokuhonnun: 'Þátttökuhönnun', skipulag: 'Skipulag', utivistarsvaedi: 'Útivist og ferðaþjónusta', leiksvaedi: 'Leiksvæði', torg: 'Torg og bæjarrými', einkalodir: 'Einkalóðir', throunarverkefni: 'Þróunarverkefni, sýningar og landlist', voruhonnun: 'Vöruhönnun' };
    expect(type('services').label).toBe('Þjónusta');
    expect(Object.keys(type('services').fields)).toEqual(Object.keys(keys));
    for (const [k, label] of Object.entries(keys)) {
      expect(field('services', k)).toMatchObject({ kind: 'list', required: false, max: 3, label });
      expect(field('services', k).of).toMatchObject({ kind: 'reference', to: ['project'] });
    }
    const refs = (n: number) => Array.from({ length: n }, (_, i) => ({ _key: `r${i}`, value: { _ref: id(i + 1), _kind: 'entry' } }));
    expect(ok('services', {})).toBe(true);
    expect(ok('services', { voruhonnun: refs(3) })).toBe(true);
    expect(ok('services', { voruhonnun: refs(4) })).toBe(false);
    expect(ok('services', { torg: [{ _key: 'r0', value: null }] })).toBe(false);
    expect(ok('services', { torg: [{ _key: 'r0', value: { _ref: id(1), _kind: 'asset' } }] })).toBe(false);
  });

  it('site-images: three optional images, each with its own alt text', () => {
    expect(type('site-images').label).toBe('Stakar myndir');
    expect(Object.keys(type('site-images').fields)).toEqual(['homeIntro', 'aboutIntro', 'shareImage']);
    for (const k of ['homeIntro', 'aboutIntro', 'shareImage']) expect(field('site-images', k)).toMatchObject({ kind: 'image', required: false });
    expect(ok('site-images', {})).toBe(true);
    expect(ok('site-images', { aboutIntro: siteImages.homeIntro })).toBe(true);
    expect(ok('site-images', { aboutIntro: { ...siteImages.homeIntro, _kind: 'entry' } })).toBe(false);
  });

  it('news: a tenant type whose shared fields match the library type, except that the image is optional', () => {
    const n = type('news');
    expect(Object.keys(n.fields)).toEqual(['title', 'date', 'kind', 'lead', 'image', 'heroVideo', 'gallery', 'body', 'relatedProject', 'videos']);
    expect(Object.keys(n.fields)).not.toContain('excerpt');
    expect(Object.keys(n.fields)).not.toContain('source');
    for (const k of ['title', 'date', 'body']) {
      const a = n.fields[k] as AnyFieldKind & { max?: number };
      const b = libraryNews.fields[k as 'title'] as AnyFieldKind & { max?: number };
      expect({ kind: a.kind, required: a.required, max: a.max }).toEqual({ kind: b.kind, required: b.required, max: b.max });
    }
    expect(field('news', 'image')).toMatchObject({ kind: 'image', label: 'Aðalmynd', required: false });
    expect(n.orderBy).toBe('date');
    expect(n.preview).toEqual({ title: 'title', media: 'image' });
    expect(n.queryColumns(news)).toEqual({ title: 'Dæmi um frétt', sortAt: '2026-10-15', detail: null });
    expect(field('news', 'relatedProject')).toMatchObject({ kind: 'reference', to: ['project'] });
    expect(field('news', 'gallery').max).toBe(20);
  });

  it('news: kind and date are required; kind has two options', () => {
    const { kind: _k, ...noKind } = news;
    const { date: _d, ...noDate } = news;
    expect(ok('news', noKind)).toBe(false);
    expect(ok('news', noDate)).toBe(false);
    expect(ok('news', { ...news, kind: 'jolakvedja' })).toBe(true);
    expect(ok('news', { ...news, kind: 'annad' })).toBe(false);
    expect(ok('news', { ...news, title: 'x'.repeat(201) })).toBe(false);
  });

  it('news: the main image is optional, for a post that is a video or a text alone', () => {
    const { title, date, kind, body, heroVideo, image } = news;
    const post = { title, date, kind };
    expect(ok('news', { ...post, heroVideo })).toBe(true);
    expect(ok('news', { ...post, body })).toBe(true);
    // Never chosen is absent; taken out again is null.
    expect(ok('news', { ...news, image: null })).toBe(true);
    // An image that is there is still checked.
    expect(ok('news', { ...news, image: { ...image, _kind: 'entry' } })).toBe(false);
  });

  it('project and person are ordered by hand; only news is ordered by a date', () => {
    expect(type('news').orderBy).toBe('date');
    expect(type('project').orderBy).toBe('manual');
    expect(type('person').orderBy).toBe('manual');
    for (const t of ['home', 'contact']) {
      const o = field(t, type(t).orderBy);
      expect(['date', 'datetime']).not.toContain(o.kind);
    }
  });

  it('person: required name, jobTitle and portrait; bio limits', () => {
    expect(ok('person', {})).toBe(false);
    expect(ok('person', { name: 'A', jobTitle: 'B', portrait: person.portrait })).toBe(true);
    expect(ok('person', { ...person, name: 'x'.repeat(121) })).toBe(false);
    const section = (heading: string) => ({ _key: 'b' + heading.length, value: { heading, items: [] } });
    expect(ok('person', { ...person, bio: [{ _key: 'b1', value: { items: [] } }] })).toBe(false);
    expect(ok('person', { ...person, bio: [section('x'.repeat(81))] })).toBe(false);
    const seven = Array.from({ length: 7 }, (_, i) => ({ _key: `b${i}`, value: { heading: 'H', items: [] } }));
    expect(ok('person', { ...person, bio: seven })).toBe(false);
    expect(ok('person', { ...person, bio: seven.slice(0, 6) })).toBe(true);
    expect(type('person').preview).toEqual({ title: 'name', media: 'portrait', detail: 'jobTitle' });
  });

  it('home: slides 1 to 8, featured at most 6 references to project, slogans at most 12 of 120', () => {
    const imgs = (n: number) => Array.from({ length: n }, (_, i) => ({ _key: `s${i}`, value: home.slides[0]!.value }));
    expect(ok('home', { ...home, slides: [] })).toBe(false);
    expect(ok('home', { ...home, slides: imgs(8) })).toBe(true);
    expect(ok('home', { ...home, slides: imgs(9) })).toBe(false);
    expect(field('home', 'featured')).toMatchObject({ max: 6 });
    expect(field('home', 'featured').of).toMatchObject({ kind: 'reference', to: ['project'] });
    const slogans = (n: number, len = 5) => Array.from({ length: n }, (_, i) => ({ _key: `g${i}`, value: 'x'.repeat(len) }));
    expect(ok('home', { ...home, slogans: slogans(12) })).toBe(true);
    expect(ok('home', { ...home, slogans: slogans(13) })).toBe(false);
    expect(ok('home', { ...home, slogans: slogans(1, 121) })).toBe(false);
  });

  it('contact: required email, address line1, social label and url', () => {
    expect(ok('contact', {})).toBe(false);
    expect(ok('contact', { email: 'a@example.is' })).toBe(true);
    expect(ok('contact', { email: 'a@example.is', address: { line2: 'x' } })).toBe(false);
    expect(ok('contact', { email: 'a@example.is', phone: 'x'.repeat(41) })).toBe(false);
    expect(ok('contact', { email: 'a@example.is', footerText: 'x'.repeat(201) })).toBe(false);
    const social = (value: Record<string, unknown>) => ({ _key: 's1', value });
    expect(ok('contact', { email: 'a@example.is', socials: [social({ label: 'L' })] })).toBe(false);
    expect(ok('contact', { email: 'a@example.is', socials: [social({ url: { href: 'https://example.is' } })] })).toBe(false);
    const nine = Array.from({ length: 9 }, (_, i) => ({ _key: `s${i}`, value: { label: 'L', url: { href: 'https://example.is' } } }));
    expect(ok('contact', { email: 'a@example.is', socials: nine })).toBe(false);
  });

  it('has a site entry for every type; only project and news have a path of their own', () => {
    expect(Object.keys(dld.site).sort()).toEqual(['contact', 'home', 'news', 'person', 'project', 'services', 'site-images']);
    for (const t of ['person', 'home', 'contact', 'services', 'site-images']) expect(dld.site[t]!.path).toBeUndefined();
    for (const t of ['project', 'news']) expect(dld.site[t]!.path).toBeTypeOf('function');
  });

  describe('site checks for content with no `path`', () => {
    const entry = (type: string, n: number): SiteEntry => ({ id: id(n), type, slug: null, sortAt: null });
    const cases: [string, string[]][] = [
      ['person', ['/um-okkur']],
      ['home', ['/']],
      ['contact', ['/', '/hafdu-samband']],
      ['services', ['/thjonusta']],
      ['site-images', ['/', '/um-okkur']],
    ];
    for (const [t, paths] of cases) {
      it(`${t} is checked on ${paths.join(' and ')}, present or absent`, () => {
        const e = entry(t, 9);
        expect(dld.site[t]!.checks(e, releaseOf([e], t), null)).toEqual(paths.map((path) => ({ path, expect: 'present' })));
        expect(dld.site[t]!.checks(e, releaseOf([], t), null)).toEqual(paths.map((path) => ({ path, expect: 'absent' })));
      });
    }
  });

  describe('project site checks', () => {
    const site = dld.site.project!;
    const p: SiteEntry = { id: id(1), type: 'project', slug: 'braggi', sortAt: null };
    it('has the path /verk/{slug} and refuses an entry without a slug', () => {
      expect(site.path!(p)).toBe('/verk/braggi');
      expect(() => site.path!({ ...p, slug: null })).toThrow();
    });
    it('checks its own page and /verk, present or absent', () => {
      expect(site.checks(p, releaseOf([p], 'project'), null)).toEqual([
        { path: '/verk/braggi', expect: 'present' },
        { path: '/verk', expect: 'present' },
      ]);
      expect(site.checks(p, releaseOf([], 'project'), null)).toEqual([
        { path: '/verk/braggi', expect: 'absent' },
        { path: '/verk', expect: 'absent' },
      ]);
    });
  });

  // Decision 107 (plan §3.1): the pages that show the editors' order, each verified on dld.is for
  // document and visual order when it was declared.
  describe('ordered pages', () => {
    const of = (t: string, ...ns: number[]): SiteEntry[] => ns.map((n) => ({ id: id(n), type: t, slug: `${t}-${n}`, sortAt: null }));
    const view = (projects: SiteEntry[], people: SiteEntry[]): ReleaseView => ({
      entries: (t) => (t === 'project' ? projects : t === 'person' ? people : []),
    });

    it('/verk shows every project in the release’s order', () => {
      expect(dld.site.project!.ordered!(view(of('project', 3, 1, 2), of('person', 7)))).toEqual([{ path: '/verk', ids: [id(3), id(1), id(2)] }]);
      expect(dld.site.project!.ordered!(view([], []))).toEqual([{ path: '/verk', ids: [] }]);
    });

    it('/um-okkur shows every person in the release’s order', () => {
      expect(dld.site.person!.ordered!(view(of('project', 1), of('person', 8, 7)))).toEqual([{ path: '/um-okkur', ids: [id(8), id(7)] }]);
      expect(dld.site.person!.ordered!(view([], []))).toEqual([{ path: '/um-okkur', ids: [] }]);
    });

    it('only the two types ordered by hand declare ordered pages', () => {
      expect(Object.entries(dld.site).filter(([, s]) => s.ordered).map(([name]) => name)).toEqual(['project', 'person']);
    });
  });

  describe('news site checks', () => {
    const site = dld.site.news!;
    const range = (n: number) => Array.from({ length: n }, (_, i) => post(i + 1));
    it('has the path /frettir/{slug} and refuses an entry without a slug', () => {
      expect(HOME_LATEST_COUNT).toBe(3);
      expect(site.path!(post(1))).toBe('/frettir/frett-1');
      expect(() => site.path!(post(1, '2026-01-01', null as unknown as string))).toThrow();
    });
    it('checks own page, /frettir and / for the third-newest', () => {
      expect(site.checks(post(3), releaseOf(range(4)), null)).toEqual([
        { path: '/frettir/frett-3', expect: 'present' },
        { path: '/frettir', expect: 'present' },
        { path: '/', expect: 'present' },
      ]);
    });
    it('has no home check for the fourth-newest', () => {
      expect(site.checks(post(4), releaseOf(range(4)), null).map((c) => c.path)).toEqual(['/frettir/frett-4', '/frettir']);
    });
    it('sorts by date descending whatever order the release gives', () => {
      const shuffled = [post(4), post(1), post(3), post(2)];
      expect(site.checks(post(2), releaseOf(shuffled), null).map((c) => c.path)).toContain('/');
      expect(site.checks(post(4), releaseOf(shuffled), null).map((c) => c.path)).not.toContain('/');
    });
    it('breaks a date tie by slug ascending', () => {
      const a = post(1, '2026-05-01', 'a');
      const b = post(2, '2026-05-01', 'b');
      const c = post(3, '2026-05-01', 'c');
      const d = post(4, '2026-05-01', 'd');
      // The release view gives them in an arbitrary order within the tie.
      const r = releaseOf([d, b, a, c]);
      expect(site.checks(c, r, null).map((x) => x.path)).toContain('/');
      expect(site.checks(d, r, null).map((x) => x.path)).not.toContain('/');
      // A newer entry pushes the alphabetically last of the tie out of the three.
      const newer = post(5, '2026-06-01', 'z');
      expect(site.checks(c, releaseOf([d, newer, b, a, c]), null).map((x) => x.path)).not.toContain('/');
      expect(site.checks(b, releaseOf([d, newer, b, a, c]), null).map((x) => x.path)).toContain('/');
    });
    it('yields three absent checks when an unpublished entry was among the three newest', () => {
      const previous = releaseOf(range(5));
      const current = releaseOf([post(1), post(3), post(4), post(5)]);
      expect(site.checks(post(2), current, previous)).toEqual([
        { path: '/frettir/frett-2', expect: 'absent' },
        { path: '/frettir', expect: 'absent' },
        { path: '/', expect: 'absent' },
      ]);
    });
    it('has no home check when an unpublished entry was not among the three newest', () => {
      const previous = releaseOf(range(5));
      const current = releaseOf(range(4));
      expect(site.checks(post(5), current, previous).map((c) => c.path)).toEqual(['/frettir/frett-5', '/frettir']);
    });
    it('has no home check for an absent entry with no previous release', () => {
      expect(site.checks(post(1), releaseOf([]), null).map((c) => c.path)).toEqual(['/frettir/frett-1', '/frettir']);
    });
  });
});

// SV-02: the help page's notes name what the model holds. A field or a page that changes fails here,
// so that the note is changed with it.
describe('the help page\'s notes', () => {
  const notes = dld.help!.notes;
  const text = (title: string) => notes.find((n) => n.title === title)!.text;
  const post = dld.types.find((t) => t.name === 'news')!;
  it('say that a news post needs no main image, as the field has it', () => {
    expect((post.fields.image as { required?: boolean }).required).not.toBe(true);
    expect(post.fields.image!.label).toBe('Aðalmynd');
    expect(post.fields.heroVideo!.label).toBe('Myndband efst');
    expect(text('Frétt án aðalmyndar')).toMatch(/^Frétt þarf ekki „Aðalmynd“\./);
  });
  it('say where the editors\' order shows, as the ordered pages declare it', () => {
    const none: ReleaseView = { entries: () => [] };
    expect(dld.site.project!.ordered!(none).map((p) => p.path)).toEqual(['/verk']);
    expect(dld.site.person!.ordered!(none).map((p) => p.path)).toEqual(['/um-okkur']);
    expect(notes.find((n) => n.topic === 'ordering')!.text).toMatch(/^Röð verka ræður röðinni á síðunni Verk og röð starfsfólks röðinni á síðunni Um okkur\./);
  });
  it('are a handful, each beside a task or under a heading of its own', () => {
    expect(notes.length).toBeLessThanOrEqual(5);
    for (const note of notes) expect(note.topic ?? note.title).toBeTruthy();
  });
});
