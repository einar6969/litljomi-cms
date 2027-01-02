import { describe, expect, it } from 'vitest';
import { introducedBy, isManuallyOrdered, isSingleton, structureItems, supportsDocuments, workspaceOf, type AnyFieldKind, type ReleaseView, type SiteEntry } from '@litljomi/cms-schema';
import about from '../../fixtures/about.json';
import contact from '../../fixtures/contact.json';
import home from '../../fixtures/home.json';
import lawyer from '../../fixtures/lawyer.json';
import practiceArea from '../../fixtures/practice-area.json';
import practicePage from '../../fixtures/practice-page.json';
import privacy from '../../fixtures/privacy.json';
import staff from '../../fixtures/staff.json';
import tort from '../index.ts';

const TYPES = ['lawyer', 'staff', 'practice-area', 'home', 'about', 'practice-page', 'contact', 'privacy'];
const SINGLETONS = ['home', 'about', 'practice-page', 'contact', 'privacy'];
const FIXTURES: Record<string, Record<string, unknown>> = {
  lawyer, staff, 'practice-area': practiceArea, home, about, 'practice-page': practicePage, contact, privacy,
};

const type = (name: string) => tort.types.find((t) => t.name === name)!;
const field = (t: string, k: string) => type(t).fields[k] as AnyFieldKind & { max?: number; of?: AnyFieldKind };
/** Whether the type's fixture, with these fields replaced, may be published. */
const ok = (t: string, change: Record<string, unknown> = {}) => type(t).publishValidator().safeParse({ ...FIXTURES[t], ...change }).success;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const x = (n: number) => 'x'.repeat(n);
const items = (n: number, value: unknown) => Array.from({ length: n }, (_, i) => ({ _key: `k${i}`, value }));

const cvSection = { heading: 'H', items: items(1, 'A') };
const policySection = privacy.sections[0]!.value;

describe('tort module', () => {
  it('declares the tenant, locale, eight types and which are single pages', () => {
    expect(tort.tenant).toBe('tort');
    expect(tort.locale).toBe('is');
    expect(tort.branding).toEqual({ name: 'TORT lögmenn' });
    expect(tort.types.map((t) => t.name)).toEqual(TYPES);
    expect(structureItems(tort).map((s) => s.type)).toEqual(['lawyer', 'staff', 'practice-area', 'practice-page', 'home', 'about', 'privacy', 'contact']);
    expect(TYPES.filter((t) => isSingleton(tort, t))).toEqual(SINGLETONS);
  });

  it('has exactly the approved fields, required ones marked', () => {
    const fields = (t: string) => Object.entries(type(t).fields).map(([k, f]) => k + ((f as AnyFieldKind).required ? '*' : ''));
    expect(Object.fromEntries(TYPES.map((t) => [t, fields(t)]))).toEqual({
      lawyer: ['name*', 'jobTitle*', 'email', 'portrait*', 'intro', 'cv'],
      staff: ['name*', 'jobTitle*', 'email', 'portrait*'],
      'practice-area': ['name*', 'summary*', 'body'],
      home: ['headline*', 'introShort*', 'introLead*', 'servicesHeading*', 'services*'],
      about: ['lead*', 'body*', 'factsHeading*', 'facts*'],
      'practice-page': ['intro*'],
      contact: ['phone*', 'email*', 'address*', 'hours*', 'mapUrl*'],
      // No draft notice: it is a launch switch, kept in the website's code.
      privacy: ['intro*', 'sections*'],
    });
  });

  it('the menu and the form headings read as approved (Einar, 2026-12-15; the groups, 2026-12-16)', () => {
    expect(tort.structure.map((s) => ('group' in s ? [s.group, s.items.map((i) => ('workspace' in i ? i.workspace : i.label))] : s))).toEqual([
      ['Efni', ['Starfsfólk', 'Starfssvið']],
      ['Vefurinn', ['Uppsetning', 'Persónuverndarstefna', 'Tengiliðaupplýsingar']],
    ]);
    expect(structureItems(tort).map((i) => i.label)).toEqual(['Lögmenn', 'Aðrir starfsmenn', 'Starfssvið', 'Inngangur að starfssviðum', 'Forsíða', 'Um TORT', 'Persónuverndarstefna', 'Tengiliðaupplýsingar']);
    expect(introducedBy(tort, 'practice-page')?.intro?.publish).toBe('Birta inngang');
    expect(workspaceOf(tort, 'about')?.items.map((i) => Object.values(i.words))).toEqual([
      ['Birta forsíðu', 'Forsíða hefur verið birt.', 'Forsíðu'],
      ['Birta „Um TORT“', 'Síðan „Um TORT“ hefur verið birt.', 'á síðunni', '„Um TORT“'],
    ]);
    expect(type('lawyer').sections!.map((x) => x.label)).toEqual(['Grunnupplýsingar', 'Kynning og ferill']);
    expect(type('home').sections!.map((x) => x.label)).toEqual(['Inngangur', 'Þjónusta']);
    // Where enquiries are sent is not in the CMS, so the label says what this address is.
    expect(field('contact', 'email').label).toBe('Netfang sem birtist á vefnum');
  });

  it('shows people as cards and the practice areas as a table (Einar, 2027-01-02)', () => {
    expect(structureItems(tort).filter((s) => !isSingleton(tort, s.type)).map((s) => [s.type, s.views])).toEqual([
      ['lawyer', ['cards']],
      ['staff', ['cards']],
      ['practice-area', undefined],
    ]);
  });

  it('asks about the email address alone in a copy, and whether people and the two pages are still right', () => {
    const asked = TYPES.flatMap((t) => Object.entries(type(t).fields).flatMap(([k, f]) => ((f as AnyFieldKind).confirmOnCopy ? [`${t}.${k}`] : [])));
    expect(asked).toEqual(['lawyer.email', 'staff.email']);
    expect(tort.review).toEqual({ lawyer: 6, staff: 6, contact: 12, privacy: 12 });
  });

  it('validates every fixture with the publish validator', () => {
    for (const t of TYPES) expect(ok(t), t).toBe(true);
  });

  it('refuses each required field missing, and takes each optional one absent or null', () => {
    for (const t of TYPES) {
      for (const [k, f] of Object.entries(type(t).fields)) {
        const { required } = f as AnyFieldKind;
        expect(ok(t, { [k]: undefined }), `${t}.${k} absent`).toBe(!required);
        expect(ok(t, { [k]: null }), `${t}.${k} null`).toBe(!required);
      }
    }
  });

  it('refuses a missing part inside a list or a group, but a note is optional', () => {
    const without = (value: Record<string, unknown>, k: string) => ({ ...value, [k]: undefined });
    const parts: [string, Record<string, unknown>, (value: unknown) => boolean][] = [
      ['CV section', cvSection, (v) => ok('lawyer', { cv: items(1, v) })],
      ['fact', { label: 'A', text: 'B' }, (v) => ok('about', { facts: items(1, v) })],
      ['address', contact.address, (v) => ok('contact', { address: v })],
      ['policy section', policySection, (v) => ok('privacy', { sections: items(1, v) })],
    ];
    for (const [name, value, publishes] of parts) {
      expect(publishes(value), name).toBe(true);
      for (const k of Object.keys(value)) expect(publishes(without(value, k)), `${name} without ${k}`).toBe(false);
    }
    expect(ok('lawyer', { cv: items(1, { ...cvSection, items: [] }) })).toBe(false);
  });

  it('holds each text at its limit and refuses one more character', () => {
    const limits: [string, string, number][] = [
      ['lawyer', 'name', 120], ['lawyer', 'jobTitle', 120], ['lawyer', 'email', 200], ['lawyer', 'intro', 1500],
      ['staff', 'name', 120], ['staff', 'jobTitle', 120], ['staff', 'email', 200],
      // The site sizes the name to fill the page's width; a longer one is too small on a phone.
      ['practice-area', 'name', 40], ['practice-area', 'summary', 600],
      ['home', 'headline', 120], ['home', 'introShort', 400], ['home', 'introLead', 400], ['home', 'servicesHeading', 80],
      ['about', 'lead', 200], ['about', 'factsHeading', 80],
      ['practice-page', 'intro', 400],
      ['contact', 'phone', 40], ['contact', 'email', 200], ['contact', 'hours', 120],
      ['privacy', 'intro', 1000],
    ];
    for (const [t, k, max] of limits) {
      expect(ok(t, { [k]: x(max) }), `${t}.${k} ${max}`).toBe(true);
      expect(ok(t, { [k]: x(max + 1) }), `${t}.${k} ${max + 1}`).toBe(false);
    }
  });

  it('holds each list at its limit, the nested ones included', () => {
    const lists: [string, number, (n: number) => boolean][] = [
      ['CV sections', 6, (n) => ok('lawyer', { cv: items(n, cvSection) })],
      ['CV items', 20, (n) => ok('lawyer', { cv: items(1, { ...cvSection, items: items(n, 'A') }) })],
      ['services', 10, (n) => ok('home', { services: items(n, 'A') })],
      ['facts', 8, (n) => ok('about', { facts: items(n, { label: 'A', text: 'B' }) })],
      ['policy sections', 20, (n) => ok('privacy', { sections: items(n, policySection) })],
    ];
    for (const [name, max, publishes] of lists) {
      expect(publishes(max), `${name} ${max}`).toBe(true);
      expect(publishes(max + 1), `${name} ${max + 1}`).toBe(false);
    }
  });

  it('holds the texts inside lists and groups at their limits', () => {
    const texts: [string, number, (s: string) => boolean][] = [
      ['CV heading', 80, (s) => ok('lawyer', { cv: items(1, { ...cvSection, heading: s }) })],
      ['CV item', 300, (s) => ok('lawyer', { cv: items(1, { ...cvSection, items: items(1, s) }) })],
      ['service', 80, (s) => ok('home', { services: items(1, s) })],
      ['fact label', 40, (s) => ok('about', { facts: items(1, { label: s, text: 'B' }) })],
      ['fact text', 200, (s) => ok('about', { facts: items(1, { label: 'A', text: s }) })],
      ['address line 1', 120, (s) => ok('contact', { address: { line1: s, line2: 'B' } })],
      ['address line 2', 120, (s) => ok('contact', { address: { line1: 'A', line2: s } })],
      ['policy heading', 120, (s) => ok('privacy', { sections: items(1, { ...policySection, heading: s }) })],
    ];
    for (const [name, max, publishes] of texts) {
      expect(publishes(x(max)), `${name} ${max}`).toBe(true);
      expect(publishes(x(max + 1)), `${name} ${max + 1}`).toBe(false);
    }
  });

  it('home, from version 1: „Reynsla“ is dropped and every other field is kept as it was', () => {
    expect(type('home').version).toBe(2);
    const reynsla = { experienceHeading: 'Reynsla', experience: items(1, { heading: 'H', people: items(1, { lawyer: { _ref: id(1), _kind: 'entry' }, note: '2000' }) }) };
    // As TORT's own stored versions are: every field filled in.
    const stored = { ...home, ...reynsla };
    const before = structuredClone(stored);
    expect(type('home').upcast(stored, 1)).toEqual(home);
    expect(stored).toEqual(before);
    expect(ok('home', type('home').upcast(stored, 1) as Record<string, unknown>)).toBe(true);
    // A draft half done, or with the section taken down, comes through as it is.
    expect(type('home').upcast({ headline: 'A', introShort: null, experience: [] }, 1)).toEqual({ headline: 'A', introShort: null });
    expect(type('home').upcast({}, 1)).toEqual({});
    expect(type('home').upcast(home, 2)).toEqual(home);
  });

  it('home: the headline opens the form, and every field is under a heading', () => {
    const sections = type('home').sections!;
    expect(sections[0]!.fields[0]).toBe('headline');
    expect(sections.flatMap((s) => [...s.fields]).sort()).toEqual(Object.keys(type('home').fields).sort());
  });

  it('contact and privacy: the address and each policy section are complete', () => {
    expect(ok('contact', { address: { line1: 'A' } })).toBe(false);
    expect(ok('contact', { mapUrl: { href: 'javascript:alert(1)' } })).toBe(false);
    expect(ok('privacy', { sections: [] })).toBe(false);
    expect(ok('privacy', { sections: items(1, { heading: 'H' }) })).toBe(false);
  });

  it('rich text takes neither images from the library nor links to files', () => {
    const sections = field('privacy', 'sections').of as unknown as { fields: { body: AnyFieldKind } };
    for (const f of [field('practice-area', 'body'), field('about', 'body'), sections.fields.body]) {
      expect(f.kind).toBe('richText');
      expect(f).not.toHaveProperty('images');
    }
    expect(supportsDocuments(tort)).toBe(false);
  });

  it('people and practice areas are ordered by hand, and no type fills the sort date', () => {
    expect(TYPES.filter((t) => isManuallyOrdered(type(t)))).toEqual(['lawyer', 'staff', 'practice-area']);
    for (const t of TYPES) expect(type(t).queryColumns(FIXTURES[t]).sortAt, t).toBeNull();
  });

  it('lists a person by name, with the job title beside it', () => {
    for (const t of ['lawyer', 'staff']) expect(type(t).preview).toEqual({ title: 'name', media: 'portrait', detail: 'jobTitle' });
    expect(type('lawyer').queryColumns(lawyer)).toEqual({ title: 'Dæmi Dæmisson', sortAt: null, detail: 'Dæmistitill' });
  });
});

describe('tort site checks', () => {
  const entry = (t: string, slug: string | null = null): SiteEntry => ({ id: id(9), type: t, slug, sortAt: null });
  const release = (...entries: SiteEntry[]): ReleaseView => ({ entries: (t) => entries.filter((e) => e.type === t) });

  it('covers every type; only a lawyer has a page of their own', () => {
    expect(Object.keys(tort.site).sort()).toEqual([...TYPES].sort());
    expect(TYPES.filter((t) => tort.site[t]!.path !== undefined)).toEqual(['lawyer']);
  });

  it('lawyer: the path is /starfsfolk/{slug}, and an entry without a slug is refused', () => {
    expect(tort.site.lawyer!.path!(entry('lawyer', 'daemi-daemisson'))).toBe('/starfsfolk/daemi-daemisson');
    expect(() => tort.site.lawyer!.path!(entry('lawyer'))).toThrow();
  });

  it('lawyer: published, their page and the list; withdrawn, the home page too', () => {
    const e = entry('lawyer', 'daemi-daemisson');
    expect(tort.site.lawyer!.checks(e, release(e), null)).toEqual([
      { path: '/starfsfolk/daemi-daemisson', expect: 'present' },
      { path: '/starfsfolk', expect: 'present' },
    ]);
    expect(tort.site.lawyer!.checks(e, release(), release(e))).toEqual([
      { path: '/starfsfolk/daemi-daemisson', expect: 'absent' },
      { path: '/starfsfolk', expect: 'absent' },
      { path: '/', expect: 'absent' },
    ]);
  });

  it('staff: published, the list only; withdrawn, the home page too', () => {
    const e = entry('staff');
    expect(tort.site.staff!.checks(e, release(e), null)).toEqual([{ path: '/starfsfolk', expect: 'present' }]);
    expect(tort.site.staff!.checks(e, release(), release(e))).toEqual([
      { path: '/starfsfolk', expect: 'absent' },
      { path: '/', expect: 'absent' },
    ]);
  });

  const shared: [string, string[]][] = [
    ['practice-area', ['/', '/starfssvid']],
    ['home', ['/']],
    ['about', ['/um-tort']],
    ['practice-page', ['/starfssvid']],
    // Every fixed page shows the contact details, in its header or footer.
    ['contact', ['/', '/um-tort', '/starfssvid', '/starfsfolk', '/hafa-samband', '/personuvernd']],
    ['privacy', ['/personuvernd']],
  ];
  for (const [t, paths] of shared) {
    it(`${t} is checked on ${paths.join(', ')}, present or absent`, () => {
      const e = entry(t);
      expect(tort.site[t]!.checks(e, release(e), null)).toEqual(paths.map((path) => ({ path, expect: 'present' })));
      expect(tort.site[t]!.checks(e, release(), release(e))).toEqual(paths.map((path) => ({ path, expect: 'absent' })));
    });
  }
});

// Decision 107 (plan §3.1): the pages that show the editors' order, each verified on the site for
// document and visual order when it was declared. The order check reads one type's markers at a
// time, so lawyers and staff each prove their own order on the one page they share.
describe('tort ordered pages', () => {
  const of = (t: string, ...ns: number[]): SiteEntry[] => ns.map((n) => ({ id: id(n), type: t, slug: `${t}-${n}`, sortAt: null }));
  const release = (...entries: SiteEntry[]): ReleaseView => ({ entries: (t) => entries.filter((e) => e.type === t) });
  const everything = release(...of('lawyer', 3, 1), ...of('staff', 5, 4), ...of('practice-area', 7, 6));

  it('lawyers: /starfsfolk, every lawyer in the release’s order', () => {
    expect(tort.site.lawyer!.ordered!(everything)).toEqual([{ path: '/starfsfolk', ids: [id(3), id(1)] }]);
    expect(tort.site.lawyer!.ordered!(release())).toEqual([{ path: '/starfsfolk', ids: [] }]);
  });

  it('staff: /starfsfolk, every member of staff in the release’s order', () => {
    expect(tort.site.staff!.ordered!(everything)).toEqual([{ path: '/starfsfolk', ids: [id(5), id(4)] }]);
    expect(tort.site.staff!.ordered!(release())).toEqual([{ path: '/starfsfolk', ids: [] }]);
  });

  it('practice areas: the home page and /starfssvid, every area in the release’s order on each', () => {
    expect(tort.site['practice-area']!.ordered!(everything)).toEqual([
      { path: '/', ids: [id(7), id(6)] },
      { path: '/starfssvid', ids: [id(7), id(6)] },
    ]);
    expect(tort.site['practice-area']!.ordered!(release())).toEqual([
      { path: '/', ids: [] },
      { path: '/starfssvid', ids: [] },
    ]);
  });

  it('only the three types ordered by hand declare ordered pages', () => {
    expect(Object.entries(tort.site).filter(([, s]) => s.ordered).map(([name]) => name)).toEqual(['lawyer', 'staff', 'practice-area']);
  });
});

// SV-02: the help page's notes name what the model holds. A limit or a page that changes fails here,
// so that the note is changed with it.
describe('the help page\'s notes', () => {
  const notes = tort.help!.notes;
  const text = (title: string) => notes.find((n) => n.title === title)!.text;
  it('say the name\'s limit as the field has it', () => {
    const area = tort.types.find((t) => t.name === 'practice-area')!;
    expect(area.fields.name).toMatchObject({ kind: 'text', max: 40 });
    expect(text('Heiti starfssviðs')).toContain('mest vera 40 stafir');
  });
  it('say where the editors\' order shows, as the ordered pages declare it', () => {
    const none: ReleaseView = { entries: () => [] };
    expect(tort.site.lawyer!.ordered!(none).map((p) => p.path)).toEqual(['/starfsfolk']);
    expect(tort.site.staff!.ordered!(none).map((p) => p.path)).toEqual(['/starfsfolk']);
    expect(tort.site['practice-area']!.ordered!(none).map((p) => p.path)).toEqual(['/', '/starfssvid']);
    expect(notes.find((n) => n.topic === 'ordering')!.text).toBe('Röð lögmanna og annarra starfsmanna ræður röðinni á síðunni Starfsfólk. Röð starfssviða ræður röðinni á forsíðunni og á síðunni Starfssvið.');
  });
  it('say that only a lawyer has a page of their own', () => {
    expect(tort.site.lawyer!.path).toBeDefined();
    expect(tort.site.staff!.path).toBeUndefined();
    expect(text('Lögmenn og aðrir starfsmenn')).toContain('Hver lögmaður í „Lögmenn“ á sína síðu á vefnum');
  });
  it('are a handful, each beside a task or under a heading of its own', () => {
    expect(notes.length).toBeLessThanOrEqual(5);
    for (const note of notes) expect(note.topic ?? note.title).toBeTruthy();
  });
});
