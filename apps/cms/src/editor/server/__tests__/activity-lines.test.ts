// „Virkni“ in words (editor/server/activity-lines.ts; decision 111.5 and 111.6): whom a line names, what
// it says it is about, and what of it may reach the browser.
import type { StructureNode } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import { groupActivity, type PublicationState } from '@/editor/activity';
import type { ActivityLine } from '@/editor/activity-line';
import type { ActivityRow, ActivityRowKind } from '@/editor/history';
import type { People } from '@/editor/home/People';
import type { ActivityFacts } from '../activity';
import { activityLines } from '../activity-lines';

const STAFF = 'd1d1d1d1-0000-4000-8000-00000000000d';
const GONE = 'e2e2e2e2-0000-4000-8000-00000000000e';
const PEOPLE: People = {
  ok: true,
  you: 'me',
  people: [
    { id: 'me', name: 'Anna Jónsdóttir', litljomi: false },
    { id: 'bjarki', name: 'Bjarki Pálsson', litljomi: false },
    { id: 'nameless', name: null, litljomi: false },
    { id: STAFF, name: null, litljomi: true },
  ],
  invitations: 0,
};
const STRUCTURE: StructureNode[] = [
  { type: 'news', label: 'Fréttir' },
  { type: 'work', label: 'Verk' },
  { type: 'contact', label: 'Tengiliðaupplýsingar', singleton: true },
];

const row = (kind: ActivityRowKind, time: string, subject: string, actor: string | null, extra: Partial<ActivityRow> = {}): ActivityRow => {
  const file = kind === 'details';
  return {
    at: `2026-12-18T${time}:00.000000+00:00`,
    key: `${kind}-${subject}-${time}`,
    kind,
    actor,
    entry_id: file ? null : subject,
    entry_type: file ? null : 'news',
    title: file ? null : `Frétt ${subject}`,
    slug: file ? null : `frett-${subject}`,
    first_published_at: file ? null : '2026-12-01T00:00:00Z',
    archived_at: null,
    latest: null,
    confirmed_at: null,
    asset_id: file ? subject : null,
    filename: file ? `${subject}.jpg` : null,
    mime: file ? 'image/jpeg' : null,
    fields: file ? ['caption'] : null,
    ...extra,
  };
};
const lines = (rows: ActivityRow[], { people = PEOPLE, states = {}, thumbs = {}, files }: { people?: People; states?: Record<string, PublicationState>; thumbs?: Record<string, string | null>; files?: string[] } = {}): ActivityLine[] => {
  const facts: ActivityFacts = {
    groups: groupActivity(rows),
    next: null,
    states: new Map(Object.entries(states)),
    thumbs: new Map(Object.entries(thumbs)),
    files: new Set(files ?? rows.flatMap((r) => r.asset_id ?? [])),
  };
  return activityLines(facts, { people, tenantSlug: 'acme', structure: STRUCTURE, typeLabel: (type) => (type === 'news' ? 'Fréttir' : type === 'work' ? 'Verk' : type === 'contact' ? 'Tengiliðaupplýsingar' : undefined), now: new Date('2026-12-18T12:00:00Z') });
};
/** The line as it is read. */
const read = (line: ActivityLine) => {
  const sub = [...line.meta, `${line.times}${line.from ? `${line.from.time}–` : ''}${line.to.time}`].join(' · ');
  return `${[line.lead, line.what, line.tail].filter(Boolean).join(' ')} | ${sub}`;
};
const said = (rows: ActivityRow[], options?: Parameters<typeof lines>[1]) => lines(rows, options).map(read);

describe('a single page', () => {
  const contact = (time: string, title: string | null, actor: string | null = 'me') => row('saved', time, 'c', actor, { entry_type: 'contact', title });

  it.each(['a@b.example', null])('goes by its label, whatever text it holds (%s), and the label is not said twice', (title) => {
    const [line] = said([contact('10:00', title)]);
    expect(line).toMatch(/^Þú vistaðir Tengiliðaupplýsingar \| /);
    expect(line!.match(/Tengiliðaupplýsingar/g)).toHaveLength(1);
  });

  it('goes by it without a person, and among several', () => {
    expect(said([contact('10:00', 'a@b.example', null)])[0]).toContain('Tengiliðaupplýsingar');
    const several = JSON.stringify(lines([contact('10:10', 'a@b.example'), row('saved', '10:00', 'a', 'me')]));
    expect(several).toContain('Tengiliðaupplýsingar');
    expect(several).not.toContain('a@b.example');
  });
});

describe('who a line names', () => {
  it.each([
    ['the reader', 'published', 'me', 'Þú birtir Frétt a'],
    ['an editor by name', 'saved', 'bjarki', 'Bjarki Pálsson vistaði Frétt a'],
    ['the reader, withdrawing', 'withdrawn', 'me', 'Þú tókst af vef Frétt a'],
    ['a member without a name', 'trashed', 'nameless', 'Annar ritstjóri setti í ruslakörfu Frétt a'],
    ['someone who no longer edits the tenant', 'untrashed', GONE, 'Annar ritstjóri endurheimti úr ruslakörfu Frétt a'],
    ["Litljómi's account, publishing", 'published', STAFF, 'Litljómi birti Frétt a'],
    ["Litljómi's account, withdrawing", 'withdrawn', STAFF, 'Litljómi tók af vef Frétt a'],
  ] as const)('%s', (_name, kind, actor, words) => {
    expect(said([row(kind, '10:00', 'a', actor)])[0]).toMatch(new RegExp(`^${words} \\| `));
  });

  it.each([
    ['saved', 'Breytingar vistaðar á Frétt a | Fréttir · óbirt · 10:00'],
    ['trashed', 'Sett í ruslakörfu: Frétt a | Fréttir · 10:00'],
    ['untrashed', 'Endurheimt úr ruslakörfu: Frétt a | Fréttir · 10:00'],
    ['moved', 'Röð færslna breytt | Fréttir · 10:00'],
    ['details', 'Upplýsingum um a.jpg breytt | Í myndasafninu · Myndatexti · 10:00'],
  ] as const)("nobody for Litljómi's %s, nor for the system's, in the same words", (kind, words) => {
    const [staff] = lines([row(kind, '10:00', 'a', STAFF)]);
    expect(read(staff!)).toBe(words);
    // The browser can't tell the two apart, and gets no account of any act.
    expect(lines([row(kind, '10:00', 'a', null)])).toEqual([staff]);
    expect(JSON.stringify(staff)).not.toMatch(new RegExp(`${STAFF}|litlj`, 'i'));
  });

  it('nobody by account: no line holds one', () => {
    expect(JSON.stringify(lines([row('published', '10:00', 'a', STAFF), row('saved', '09:00', 'b', GONE)]))).not.toMatch(new RegExp(`${STAFF}|${GONE}`));
  });

  it('only „Annar ritstjóri“ when the names could not be read', () => {
    expect(said([row('published', '10:00', 'a', 'bjarki')], { people: { ok: false } })).toEqual(['Annar ritstjóri birti Frétt a | Fréttir · 10:00']);
  });
});

describe('what a line is about', () => {
  it('counts several entries and names two, then how many more', () => {
    const rows = ['a', 'b', 'c', 'd'].map((id, i) => row('published', `10:${40 - i}`, id, 'me'));
    expect(said(rows)).toEqual(['Þú birtir 4 færslur | Frétt a, Frétt b og 2 til · 10:37–10:40']);
    expect(said(rows.slice(0, 2))).toEqual(['Þú birtir 2 færslur | Frétt a, Frétt b · 10:39–10:40']);
  });

  it('takes the singular at 21, not at 11', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => row('trashed', `10:${String(59 - i)}`, `e${i}`, 'me'));
    expect(said(many(21))[0]).toMatch(/^Þú settir í ruslakörfu 21 færslu \| Frétt e0, Frétt e1 og 19 til/);
    expect(said(many(11))[0]).toMatch(/^Þú settir í ruslakörfu 11 færslur \| /);
    expect(said(Array.from({ length: 21 }, (_, i) => row('published', `10:${59 - i}`, 'a', 'me')))).toEqual(['Þú birtir Frétt a | Fréttir · 21 sinni, 10:39–10:59']);
  });

  it('names one entry once, however often', () => {
    const [line] = lines([row('published', '14:03', 'a', 'me'), row('published', '14:00', 'a', 'me'), row('published', '13:58', 'a', 'me')]);
    expect(read(line!)).toBe('Þú birtir Frétt a | Fréttir · 3 sinnum, 13:58–14:03');
    expect(line!.items).toEqual([]);
    expect(line!.href).toBe('/t/acme/news/frett-a');
  });

  it('opens several to each, with how often, its own time and its address', () => {
    const [line] = lines([row('published', '10:41', 'a', 'me'), row('published', '10:32', 'b', 'me'), row('published', '10:30', 'b', 'me')]);
    expect(line!.href).toBeNull();
    expect(line!.items.map(({ title, detail, time, href }) => [title, detail, time, href])).toEqual([
      ['Frétt a', '', '10:41', '/t/acme/news/frett-a'],
      ['Frétt b', '2 sinnum', '10:32', '/t/acme/news/frett-b'],
    ]);
  });

  it('names the entries instead of counting them where nobody did it', () => {
    expect(said([row('saved', '10:10', 'a', null), row('saved', '10:05', 'b', null), row('saved', '10:00', 'c', null)])).toEqual(['Breytingar vistaðar á Frétt a, Frétt b og 1 til | óbirt · 10:00–10:10']);
  });

  it("names the fields of one file, the focal point's two as one", () => {
    const fields = ['focal_x', 'focal_y', 'default_alt', 'credit', 'caption'];
    expect(said([row('details', '09:31', 'bryggja', 'bjarki', { fields })])).toEqual(['Bjarki Pálsson breytti upplýsingum um bryggja.jpg | Í myndasafninu · Myndatexti, höfundur, alt-texti, þungamiðja · 09:31']);
    expect(said([row('details', '09:31', 'bryggja', 'me', { fields: ['focal_y'] })])).toEqual(['Þú breyttir upplýsingum um bryggja.jpg | Í myndasafninu · Þungamiðja · 09:31']);
  });

  it('counts images as images, and as files with a document among them', () => {
    const images = [row('details', '09:31', 'x', 'bjarki', { fields: ['credit', 'caption'] }), row('details', '09:30', 'y', 'bjarki'), row('details', '09:22', 'x', 'bjarki', { fields: ['default_alt'] })];
    const [line] = lines(images);
    expect(read(line!)).toBe('Bjarki Pálsson breytti upplýsingum um 2 myndir | Í myndasafninu · 09:22–09:31');
    expect(line!.items.map((i) => [i.title, i.detail, i.href, i.picture])).toEqual([
      ['x.jpg', '2 sinnum · Myndatexti, höfundur, alt-texti', '/t/acme/assets/x', 'x'],
      ['y.jpg', 'Myndatexti', '/t/acme/assets/y', 'y'],
    ]);
    const pdf = row('details', '09:21', 'z', 'bjarki', { filename: 'z.pdf', mime: 'application/pdf' });
    expect(said([...images, pdf])[0]).toMatch(/^Bjarki Pálsson breytti upplýsingum um 3 skrár \|/);
    expect(said([...images, pdf].map((r) => ({ ...r, actor: null })))[0]).toMatch(/^Upplýsingum um 3 skrár breytt \|/);
  });

  it('is about the list for a move, once however many were moved, and opens to the lists when there are more', () => {
    const [line] = lines([row('moved', '15:12', 'a', 'me'), row('moved', '15:10', 'b', 'me')]);
    expect(read(line!)).toBe('Þú breyttir röð færslna | Fréttir · 15:10–15:12');
    expect(line).toMatchObject({ href: '/t/acme/news', items: [], pictures: [] });
    const [both] = lines([row('moved', '15:12', 'a', 'me'), row('moved', '15:10', 'w', 'me', { entry_type: 'work' })]);
    expect(read(both!)).toBe('Þú breyttir röð færslna | Fréttir, Verk · 15:10–15:12');
    expect(both!.items.map((i) => [i.title, i.href])).toEqual([['Fréttir', '/t/acme/news'], ['Verk', '/t/acme/work']]);
  });
});

describe('what a publication claims', () => {
  const a = row('published', '10:10', 'a', 'me');
  const b = row('published', '10:00', 'b', 'me');

  it.each([
    ['proven', true, 'Fréttir · 10:10'],
    ['onTheWay', false, 'Fréttir · á leiðinni · 10:10'],
    ['notConfirmed', false, 'Fréttir · ekki staðfest á vef · 10:10'],
    [null, false, 'Fréttir · 10:10'],
  ] as const)('%s', (state, proven, sub) => {
    const [line] = lines([a], { states: { [a.key]: state } });
    expect(line!.proven).toBe(proven);
    expect(read(line!)).toBe(`Þú birtir Frétt a | ${sub}`);
  });

  it('is green for several only when each is proven, and says inside which is not', () => {
    expect(lines([a, b], { states: { [a.key]: 'proven', [b.key]: 'proven' } })[0]!.proven).toBe(true);
    const [mixed] = lines([a, b], { states: { [a.key]: 'proven', [b.key]: 'notConfirmed' } });
    expect(mixed!.proven).toBe(false);
    expect(read(mixed!)).toBe('Þú birtir 2 færslur | Frétt a, Frétt b · 10:00–10:10');
    expect(mixed!.items.map((i) => i.detail)).toEqual(['', 'ekki staðfest á vef']);
  });

  it('says once what holds for all of them', () => {
    const [line] = lines([a, b], { states: { [a.key]: 'onTheWay', [b.key]: 'onTheWay' } });
    expect(read(line!)).toBe('Þú birtir 2 færslur | Frétt a, Frétt b · á leiðinni · 10:00–10:10');
    expect(line!.items.map((i) => i.detail)).toEqual(['', '']);
  });

  it("speaks for an entry published more than once by its newest", () => {
    const earlier = row('published', '10:00', 'a', 'me');
    expect(lines([a, earlier], { states: { [a.key]: 'onTheWay', [earlier.key]: 'proven' } })[0]!.proven).toBe(false);
    expect(lines([a, earlier], { states: { [a.key]: 'proven', [earlier.key]: null } })[0]!.proven).toBe(true);
  });
});

describe('links and pictures', () => {
  it('leads to an entry in the trash by its id, without a picture', () => {
    const [line] = lines([row('trashed', '10:00', 'a', 'me', { archived_at: '2026-12-18T10:00:00Z' })], { thumbs: { a: 'p' } });
    expect(line).toMatchObject({ href: '/t/acme/news/a', pictures: [] });
  });

  it('leads nowhere for an entry or a file that is not there', () => {
    expect(lines([row('trashed', '10:00', 'a', 'me', { entry_type: null, title: null })])[0]).toMatchObject({ href: null, what: 'Án titils' });
    expect(lines([row('details', '10:00', 'x', 'me')], { files: [] })[0]).toMatchObject({ href: null, pictures: [] });
  });

  it('keeps an empty box for one entry with no picture, and none for a type without', () => {
    expect(lines([row('published', '10:00', 'a', 'me')], { thumbs: { a: null } })[0]!.pictures).toEqual([null]);
    expect(lines([row('published', '10:00', 'a', 'me')])[0]!.pictures).toEqual([]);
  });

  it('stacks the first three pictures there are', () => {
    const rows = ['a', 'b', 'c', 'd', 'e'].map((id, i) => row('published', `10:${40 - i}`, id, 'me'));
    expect(lines(rows, { thumbs: { a: 'pa', b: null, c: 'pc', d: 'pd', e: 'pe' } })[0]!.pictures).toEqual(['pa', 'pc', 'pd']);
  });

  it('shows no picture of a document', () => {
    expect(lines([row('details', '10:00', 'z', 'me', { filename: 'z.pdf', mime: 'application/pdf' })])[0]).toMatchObject({ href: '/t/acme/assets/z', pictures: [] });
  });
});

it('heads the days „Í dag“, „Í gær“ and by date, with the year when it is another', () => {
  const on = (at: string) => row('published', '10:00', at, 'me', { at });
  const days = lines([on('2026-12-18T10:00:00Z'), on('2026-12-17T10:00:00Z'), on('2026-12-01T10:00:00Z'), on('2025-12-01T10:00:00Z')]);
  expect(days.map((l) => l.dayLabel)).toEqual(['Í dag', 'Í gær', '1. des.', '1. des. 2025']);
});
