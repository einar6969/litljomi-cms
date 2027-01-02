import { describe, expect, it } from 'vitest';
import { choosesAddress, entryViews, isManuallyOrdered, isSingleton, structureItems, supportsDocuments, supportsSvg, textOptions, workspaceOf, type AnyFieldKind, type ReleaseView, type SiteEntry } from '@litljomi/cms-schema';
import article from '../../fixtures/article.json';
import details from '../../fixtures/details.json';
import faq from '../../fixtures/faq.json';
import front from '../../fixtures/front.json';
import work from '../../fixtures/work.json';
import litljomi, { ARTICLE_CATEGORIES, CHARTS, SERVICES, TECHNOLOGIES } from '../index.ts';

const FAQS = ['faq-web-design', 'faq-cms', 'faq-email'];
const SINGLETONS = ['front', ...FAQS, 'details'];
const TYPES = ['work', 'article', ...SINGLETONS];
const FIXTURES: Record<string, Record<string, unknown>> = { work, article, front, details, ...Object.fromEntries(FAQS.map((t) => [t, faq])) };

const type = (name: string) => litljomi.types.find((t) => t.name === name)!;
/** Whether the type's fixture, with these fields replaced, may be published. */
const ok = (t: string, change: Record<string, unknown> = {}) => type(t).publishValidator().safeParse({ ...FIXTURES[t], ...change }).success;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const x = (n: number) => 'x'.repeat(n);
const items = (n: number, value: unknown) => Array.from({ length: n }, (_, i) => ({ _key: `k${i}`, value }));
const doc = (...content: unknown[]) => ({ type: 'doc', content });
const paragraph = (text: string, ...marks: string[]) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks.length ? { marks: marks.map((m) => ({ type: m })) } : {}) }] });
const component = (name: string, choice?: string) => ({ type: 'component', attrs: { name, ...(choice === undefined ? {} : { choice }) } });
const table = (caption: string) => ({ type: 'table', attrs: { caption, headingRow: true, headingColumn: true }, content: [{ type: 'tableRow', content: [{ type: 'tableCell' }] }] });

const picture = work.images[0]!.value;
const answer = faq.groups[0]!.value.questions[0]!.value.answer;
const question = { question: 'Q', answer };

describe('litljomi module (decision 122)', () => {
  it('declares the tenant, its seven types and which are single pages', () => {
    expect([litljomi.tenant, litljomi.locale, litljomi.branding.name]).toEqual(['litljomi', 'is', 'Litljómi']);
    expect(litljomi.types.map((t) => t.name)).toEqual(TYPES);
    expect(TYPES.filter((t) => isSingleton(litljomi, t))).toEqual(SINGLETONS);
  });

  it('has the brand mark, its viewBox tight to the drawing and at most twice as wide as tall', () => {
    const { svg } = litljomi.branding.mark!;
    const [, width, height] = /^<svg [^>]*viewBox="60 138\.48 ([\d.]+) ([\d.]+)"/.exec(svg)!;
    expect(Number(width) / Number(height)).toBeLessThanOrEqual(2);
    expect(svg).not.toMatch(/^<svg[^>]* (?:width|height)=/);
  });

  it('has exactly the fields of 122.10 to 122.12, required ones marked', () => {
    const fields = (t: string) => Object.entries(type(t).fields).map(([k, f]) => k + ((f as AnyFieldKind).required ? '*' : ''));
    expect(Object.fromEntries(TYPES.map((t) => [t, fields(t)]))).toEqual({
      work: ['name*', 'nameAccusative', 'about*', 'year*', 'liveUrl*', 'service*', 'mainImage*', 'images*', 'menuImage', 'mark', 'statement*', 'points*', 'narrative*', 'outcomes', 'challenges', 'technologies*', 'seoDescription*', 'proofCard', 'inAverage', 'matchWords', 'scores'],
      article: ['title*', 'category*', 'excerpt*', 'seoDescription*', 'date*', 'updated', 'cover', 'shareImage', 'body*'],
      front: ['works*', 'featuredArticle'],
      ...Object.fromEntries(FAQS.map((t) => [t, ['groups*']])),
      details: ['email*', 'location*', 'profiles', 'scores'],
    });
  });

  it('the workspace is 122.16: the works a grid and the articles a table, and the single pages apart', () => {
    expect(litljomi.structure.map((s) => ('group' in s ? [s.group, s.items.map((i) => ('workspace' in i ? i.workspace : i.label))] : s))).toEqual([
      ['Efni', ['Verk', 'Greinar']],
      ['Vefurinn', ['Í forgrunni', 'Spurt og svarað', 'Upplýsingar']],
    ]);
    expect(entryViews(litljomi, 'work')).toEqual(['grid']);
    expect(entryViews(litljomi, 'article')).toEqual(['table']);
    expect(workspaceOf(litljomi, 'faq-cms')?.items.map((i) => i.type)).toEqual(FAQS);
    expect(structureItems(litljomi)).toHaveLength(TYPES.length);
  });

  it('works are ordered by hand, articles by their date, and both may have their address chosen', () => {
    expect(TYPES.filter((t) => isManuallyOrdered(type(t)))).toEqual(['work']);
    expect(type('article').queryColumns(article).sortAt).toBe('2026-12-01');
    expect(TYPES.filter((t) => choosesAddress(litljomi, t))).toEqual(['work', 'article']);
  });

  it('asks whether it is still right after twelve months, and never of an article (122.15)', () => {
    expect(litljomi.review).toEqual({ work: 12, 'faq-web-design': 12, 'faq-cms': 12, 'faq-email': 12, details: 12 });
  });

  it('validates every fixture, refuses each required field missing and takes each optional one empty', () => {
    for (const t of TYPES) {
      expect(ok(t), t).toBe(true);
      for (const [k, f] of Object.entries(type(t).fields)) {
        expect(ok(t, { [k]: null }), `${t}.${k}`).toBe(!(f as AnyFieldKind).required);
      }
    }
  });

  it('holds each text at its limit', () => {
    const limits: [string, string, number][] = [
      ['work', 'name', 60], ['work', 'nameAccusative', 60], ['work', 'about', 120], ['work', 'year', 4], ['work', 'statement', 200], ['work', 'seoDescription', 250],
      ['article', 'title', 120], ['article', 'excerpt', 300], ['article', 'seoDescription', 250],
      ['details', 'email', 200], ['details', 'location', 80],
    ];
    for (const [t, k, max] of limits) {
      expect(ok(t, { [k]: x(max) }), `${t}.${k} ${max}`).toBe(true);
      expect(ok(t, { [k]: x(max + 1) }), `${t}.${k} ${max + 1}`).toBe(false);
    }
  });

  it('holds each list at its limit, and the texts inside', () => {
    const card = { value: '1', label: 'a' };
    const pair = { challenge: 'a', solution: 'b' };
    const inLineup = front.works[0]!.value;
    const group = (questions: number) => items(1, { questions: items(questions, question) });
    const lists: [string, number, (n: number) => boolean][] = [
      ['images', 12, (n) => ok('work', { images: items(n, picture) })],
      ['points', 12, (n) => ok('work', { points: items(n, 'a') })],
      ['point', 200, (n) => ok('work', { points: items(1, x(n)) })],
      // The site has a layout for one to four cards.
      ['outcomes', 4, (n) => ok('work', { outcomes: items(n, card) })],
      ['outcome value', 12, (n) => ok('work', { outcomes: items(1, { ...card, value: x(n) }) })],
      ['outcome label', 24, (n) => ok('work', { outcomes: items(1, { ...card, label: x(n) }) })],
      ['outcome body', 160, (n) => ok('work', { outcomes: items(1, { ...card, body: x(n) }) })],
      ['challenges', 6, (n) => ok('work', { challenges: items(n, pair) })],
      ['challenge', 200, (n) => ok('work', { challenges: items(1, { ...pair, challenge: x(n) }) })],
      ['solution', 200, (n) => ok('work', { challenges: items(1, { ...pair, solution: x(n) }) })],
      ['match words', 12, (n) => ok('work', { matchWords: items(n, 'logmenn') })],
      ['match word', 30, (n) => ok('work', { matchWords: items(1, x(n)) })],
      ['lineup', 6, (n) => ok('front', { works: items(n, inLineup) })],
      ['line', 160, (n) => ok('front', { works: items(1, { ...inLineup, line: x(n) }) })],
      ['question groups', 8, (n) => ok('faq-cms', { groups: items(n, { questions: items(1, question) }) })],
      ['questions', 12, (n) => ok('faq-cms', { groups: group(n) })],
      ['group heading', 60, (n) => ok('faq-cms', { groups: items(1, { heading: x(n), questions: items(1, question) }) })],
      ['question', 160, (n) => ok('faq-cms', { groups: items(1, { questions: items(1, { ...question, question: x(n) }) }) })],
      ['profiles', 8, (n) => ok('details', { profiles: items(n, { href: 'https://example.com/' }) })],
    ];
    for (const [name, max, publishes] of lists) {
      expect(publishes(max), `${name} ${max}`).toBe(true);
      expect(publishes(max + 1), `${name} ${max + 1}`).toBe(false);
    }
  });

  // Both are notices in the editor, which refuse nothing.
  it('has the editor look over an address that is no email, and a revision dated before the article', () => {
    expect(type('details').fields.email).toMatchObject({ kind: 'text', format: 'email' });
    expect(type('article').rules).toEqual([{ kind: 'notBefore', field: 'updated', other: 'date' }]);
  });

  it('needs both halves of a challenge, a work and its line in the lineup, and an answer to a question', () => {
    expect(ok('work', { challenges: items(1, { challenge: 'a' }) })).toBe(false);
    expect(ok('front', { works: items(1, { work: front.works[0]!.value.work }) })).toBe(false);
    expect(ok('front', { works: items(1, { line: 'a' }) })).toBe(false);
    expect(ok('front', { works: [] })).toBe(false);
    expect(ok('faq-cms', { groups: items(1, { questions: items(1, { question: 'Q' }) }) })).toBe(false);
  });

  it('takes a score nobody could measure as empty, and none above 100', () => {
    for (const t of ['work', 'details']) {
      expect(ok(t, { scores: { performance: null, seo: 100 } }), t).toBe(true);
      expect(ok(t, { scores: { performance: 101 } }), t).toBe(false);
      expect(ok(t, { scores: { lcpMs: 640.5 } }), t).toBe(false);
    }
  });

  // These values are in the site's data, its code and its addresses: renaming one is a new schema version.
  it('stores the choices as the site has them', () => {
    expect(SERVICES.map((s) => s.value)).toEqual(['Hönnun & vefþróun', 'Hönnun & þróun', 'Hönnun & full-stack þróun']);
    expect(ARTICLE_CATEGORIES.map((c) => c.value)).toEqual(['leidarvisar', 'taekni', 'verkefni']);
    expect(TECHNOLOGIES.map((t) => t.value)).toEqual(['nextjs', 'react', 'typescript', 'tailwind', 'motion', 'gsap', 'supabase', 'sanity', 'wordpress', 'vite']);
    expect(CHARTS.map((c) => c.value)).toEqual(['security-headers', 'performance-scores', 'loading-times', 'nextjs-in-iceland', 'nextjs-abroad']);
  });

  it('an article takes code, tables with a caption and the site’s two components, each chart by its name', () => {
    const body = (...content: unknown[]) => ok('article', { body: doc(...content) });
    expect(body(paragraph('example.is', 'code'))).toBe(true);
    expect(body(table('T'))).toBe(true);
    expect(body(table(''))).toBe(false);
    for (const { value } of CHARTS) expect(body(component('chart', value)), value).toBe(true);
    expect(body(component('chart'))).toBe(false);
    expect(body(component('chart', 'nope'))).toBe(false);
    expect(body(component('vefskodun'))).toBe(true);
    expect(body(component('vefskodun', 'loading-times'))).toBe(false);
  });

  it('a work’s narrative and an answer take none of them, and no text takes documents', () => {
    for (const block of [paragraph('a', 'code'), table('T'), component('vefskodun')]) {
      expect(ok('work', { narrative: doc(block) })).toBe(false);
      expect(ok('faq-cms', { groups: items(1, { questions: items(1, { question: 'Q', answer: doc(block) }) }) })).toBe(false);
    }
    expect(textOptions(litljomi)).toEqual({ code: true, tables: true, components: true });
    expect(supportsDocuments(litljomi)).toBe(false);
  });

  it('takes SVG files for a client’s mark and nowhere else', () => {
    const svg = TYPES.flatMap((t) => Object.entries(type(t).fields).filter(([, f]) => (f as { svg?: boolean }).svg).map(([k]) => `${t}.${k}`));
    expect(svg).toEqual(['work.mark']);
    expect(supportsSvg(litljomi)).toBe(true);
  });

  it('names its website in Umami and the events that say something, and no telephone (122.8)', () => {
    expect(litljomi.analytics?.umamiWebsiteId).toBe('b82f8ef4-2492-4bbc-824d-cd0494201b6b');
    expect(litljomi.analytics?.events?.map((e) => e.event)).toEqual(['form-submit', 'tilbod-byrjad', 'tilbod-yfirlit', 'mailto-click']);
  });
});

describe('litljomi site checks', () => {
  const entry = (t: string, slug: string | null = null, n = 9): SiteEntry => ({ id: id(n), type: t, slug, sortAt: null });
  const release = (...entries: SiteEntry[]): ReleaseView => ({ entries: (t) => entries.filter((e) => e.type === t) });

  it('a work and an article have a page of their own, and need an address for it', () => {
    expect(Object.keys(litljomi.site).sort()).toEqual([...TYPES].sort());
    expect(TYPES.filter((t) => litljomi.site[t]!.path)).toEqual(['work', 'article']);
    expect(litljomi.site.work!.path!(entry('work', 'daemi'))).toBe('/verkefni/daemi');
    expect(litljomi.site.article!.path!(entry('article', 'daemi'))).toBe('/greinar/daemi');
    expect(() => litljomi.site.work!.path!(entry('work'))).toThrow();
  });

  const pages: [string, string[], string[]][] = [
    // A withdrawn work must be gone from the home page's lineup too.
    ['work', ['/verkefni/daemi', '/verkefni'], ['/verkefni/daemi', '/verkefni', '/']],
    ['article', ['/greinar/daemi', '/greinar'], ['/greinar/daemi', '/greinar']],
    ['front', ['/', '/greinar'], ['/', '/greinar']],
    ['faq-web-design', ['/vefsidugerd'], ['/vefsidugerd']],
    ['faq-cms', ['/efnisstjornunarkerfi'], ['/efnisstjornunarkerfi']],
    ['faq-email', ['/netfong'], ['/netfong']],
    ['details', ['/hafa-samband', '/vefskodun'], ['/hafa-samband', '/vefskodun']],
  ];
  it.each(pages)('%s: where it must be once published, and gone once withdrawn', (t, published, withdrawn) => {
    const e = entry(t, litljomi.site[t]!.path ? 'daemi' : null);
    expect(litljomi.site[t]!.checks(e, release(e), null)).toEqual(published.map((path) => ({ path, expect: 'present' })));
    expect(litljomi.site[t]!.checks(e, release(), release(e))).toEqual(withdrawn.map((path) => ({ path, expect: 'absent' })));
  });

  it('/verkefni proves the order of every work, and no other type declares an order', () => {
    const everything = release(entry('work', 'b', 2), entry('work', 'a', 1), entry('article', 'c', 3));
    expect(litljomi.site.work!.ordered!(everything)).toEqual([{ path: '/verkefni', ids: [id(2), id(1)] }]);
    expect(TYPES.filter((t) => litljomi.site[t]!.ordered)).toEqual(['work']);
  });
});
