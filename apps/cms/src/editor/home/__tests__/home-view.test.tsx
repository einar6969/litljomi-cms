// @vitest-environment jsdom
// What waits on the start page (editor/home/HomeView.tsx; decision 117): many things stay short and „Sýna
// allar“ shows them, a note long due is there, and a source that could not be read is said, never left to
// read as „nothing waits“.
import { renderToReadableStream } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DUE_LISTED, LISTED, SHOWN, type Note, type People } from '@/editor/people';
import type { HomePeople } from '@/editor/server/home-people';
import type { ChangedEntry, DueNote, TypeReview } from '@/editor/server/people';
import { DRAFTS_SHOWN, WAITING_SHOWN, type TenantOverviewData } from '@/editor/server/tenant-overview';
import { t } from '@/i18n/is';

vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('@/app/(editor)/t/[tenant]/people-actions', () => ({ confirmTypeAction: vi.fn() }));
vi.mock('../NewEntryMenu', () => ({ NewEntryMenu: () => null }));
vi.mock('../PendingActions', () => ({ PendingActions: () => null }));
vi.mock('server-only', () => ({}));
const { HomeView } = await import('../HomeView');
const { linksCookie } = await import('../links-line');

const NOW = new Date('2026-12-30T12:00:00Z');
const PEOPLE: People = { ok: true, you: 'me', people: [{ id: 'birkir', name: 'Birkir Valsson', litljomi: false }, { id: 'staff', name: null, litljomi: true }], invitations: 0 };
const entry = (id: string) => ({ id, type: 'news', title: `Færsla ${id}`, status: 'changed' as const, updated_at: '2026-12-29T16:20:00Z', updated_by: 'birkir', slug: null, first_published_at: null, archived_at: null });
const note = (id: string, over: Partial<Note> = {}): Note => ({ id, entry_id: `e-${id}`, field: null, text: `Athuga ${id}`, remind_on: '2026-12-01', author_id: 'birkir', written_on: '2026-10-03', place: 1, ...over });
const due = (id: string, over: Partial<Note> = {}): DueNote => ({ item: note(id, over), entry: entry(`e-${id}`) });
const stale = (type: string): TypeReview => ({ type, reviewed: { on: '2026-03-30', by: 'change' }, confirmedBy: null, stale: true });
const changed = (id: string, by = 'birkir'): ChangedEntry => ({ item: { entry_id: id, saved_by: by, saved_at: '2026-12-29T16:20:00Z' }, entry: entry(id) });
const many = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));

const overview = (over: Partial<TenantOverviewData> = {}): TenantOverviewData => ({
  band: { heading: 'Staðan', tag: false, lastPublished: null, viewChanges: false, siteUrl: null },
  waiting: { ok: true, value: [] },
  waitingTotal: 0,
  showingWaiting: false,
  drafts: { ok: true, value: [] },
  draftsHeld: false,
  thumbs: new Map(),
  activity: { ok: false, code: 'x' },
  trashSoon: { ok: true, value: { count: 0, soonest: null } },
  status: { ok: false, code: 'x' },
  publishing: { ok: true, value: true },
  ...over,
});
const nothing: HomePeople = { due: { ok: true, value: [] }, moreDue: false, stale: { ok: true, value: [] }, changes: { ok: true, value: [] }, changeThumbs: new Map(), agenda: { ok: true as const, value: [] }, links: { ok: true, value: { broken: 0, repaired: 0, newest: null } }, linksCheckedAt: { ok: true, value: null } };

type Over = { overview?: Partial<TenantOverviewData>; together?: Partial<HomePeople>; notes?: Parameters<typeof HomeView>[0]['notes']; missingAlt?: number | null; linksSeen?: string; showAll?: boolean; people?: People; has?: { alts: boolean; review: boolean }; photos?: { offered: boolean; waiting: number | null } };
async function render({ overview: o, together, notes = { ok: true, value: new Map() }, missingAlt = 0, linksSeen, showAll = false, people = PEOPLE, has = { alts: true, review: true }, photos = { offered: false, waiting: 0 } }: Over = {}) {
  const stream = await renderToReadableStream(
    <HomeView
      tenantSlug="acme"
      tenantId="t1"
      userId="u1"
      linksSeen={linksSeen}
      tenantName="Acme"
      givenName={null}
      structure={[{ type: 'news', label: 'Fréttir' }, { type: 'contact', label: 'Tengiliðaupplýsingar', singleton: true }]}
      typeLabel={(type) => ({ news: 'Fréttir', staff: 'Starfsfólk', contact: 'Tengiliðaupplýsingar' })[type]}
      newTypes={[]}
      overview={overview(o)}
      missingAlt={missingAlt}
      photos={photos}
      now={NOW}
      analytics={null}
      activity={null}
      editors={null}
      together={{ ...nothing, ...together }}
      notes={notes}
      peoplePromise={Promise.resolve(people)}
      showAll={showAll}
      has={has}
    />,
  );
  await stream.allReady;
  const page = new DOMParser().parseFromString(await new Response(stream).text(), 'text/html');
  // What streamed in after its fallback stands hidden at the end of the document; put it where it belongs.
  for (const script of page.querySelectorAll('script')) script.remove();
  return page;
}
const text = (page: Document) => page.body.textContent ?? '';
const lines = (page: Document) => [...page.querySelectorAll('.home-line')];
const link = (page: Document, name: string) => [...page.querySelectorAll('a')].find((a) => a.textContent === name);

describe('a single page', () => {
  it('goes by its label wherever the page lists it, said once in a row, and never by the first text in it', async () => {
    const single = (id: string) => ({ ...entry(id), type: 'contact', title: 'a@b.example' });
    const page = await render({
      overview: { waiting: { ok: true, value: [single('w')] }, waitingTotal: 1, drafts: { ok: true, value: [{ ...single('d'), status: 'draft' }] } },
      together: {
        due: { ok: true, value: [{ ...due('n'), entry: single('e-n') }] },
        changes: { ok: true, value: [{ ...changed('c'), entry: single('c') }] },
        agenda: { ok: true, value: [{ item: { entry_id: 's', action: 'unpublish', due_at: '2027-01-05T12:00:00Z' }, entry: single('s') }] as never },
      },
    });
    expect(text(page)).not.toContain('a@b.example');
    expect(text(page).match(/Tengiliðaupplýsingar/g)).toHaveLength(5);
  });
});

describe('„Bíður þín“', () => {
  it('is not there when nothing waits', async () => {
    const page = await render();
    expect(page.querySelector('.home-work')).toBeNull();
    expect(page.querySelector('.home-changes')).toBeNull();
  });

  it(`stays short when a great deal waits: ${SHOWN.notes} notes and ${SHOWN.stale} types, the rest behind „Sýna allar“`, async () => {
    const together = { due: { ok: true as const, value: many(20, (i) => due(`n${i}`)) }, stale: { ok: true as const, value: many(5, (i) => stale(`type${i}`)) } };
    const short = await render({ together, missingAlt: 400, overview: { trashSoon: { ok: true, value: { count: 90, soonest: '2027-01-02T12:00:00Z' } } } });
    expect(lines(short)).toHaveLength(SHOWN.notes + SHOWN.stale + 2);
    expect(link(short, t.overview.showAll)?.getAttribute('href')).toBe('/t/acme?breytingar=1');
    expect(short.querySelectorAll('.home-work .home-more')).toHaveLength(1);

    const all = await render({ together, showAll: true });
    expect(lines(all)).toHaveLength(25);
    expect(link(all, t.overview.showAll)).toBeUndefined();
    expect(link(all, t.overview.showFewer)?.getAttribute('href')).toBe('/t/acme');
  });

  it('shows 4 waiting, 2 drafts, 3 notes and 3 types of a great many of every kind, and the rest when open', async () => {
    const changedRows = many(WAITING_SHOWN, (i) => entry(`w${i}`));
    const draftRows = many(DRAFTS_SHOWN, (i) => ({ ...entry(`d${i}`), status: 'draft' as const }));
    const together = { due: { ok: true as const, value: many(12, (i) => due(`n${i}`)) }, stale: { ok: true as const, value: many(6, (i) => stale(`type${i}`)) } };
    const rest = { missingAlt: 40 };
    const trashSoon = { ok: true as const, value: { count: 9, soonest: '2027-01-02T12:00:00Z' } };
    const short = await render({ ...rest, together, overview: { waiting: { ok: true, value: changedRows }, waitingTotal: 30, drafts: { ok: true, value: draftRows }, draftsHeld: true, trashSoon } });
    expect(short.querySelectorAll('.home-work-row')).toHaveLength(WAITING_SHOWN + DRAFTS_SHOWN);
    expect(lines(short)).toHaveLength(SHOWN.notes + SHOWN.stale + 2);
    expect(link(short, t.overview.showAll)?.getAttribute('href')).toBe('/t/acme?breytingar=1');

    const open = await render({ ...rest, together, showAll: true, overview: { waiting: { ok: true, value: many(30, (i) => entry(`w${i}`)) }, waitingTotal: 30, showingWaiting: true, drafts: { ok: true, value: many(9, (i) => ({ ...entry(`d${i}`), status: 'draft' as const })) }, draftsHeld: true, trashSoon } });
    expect(open.querySelectorAll('.home-work-row')).toHaveLength(39);
    expect(lines(open)).toHaveLength(12 + 6 + 2);
    expect(link(open, t.overview.showFewer)).toBeDefined();
  });

  it('offers „Sýna allar“ for drafts held back and nothing else', async () => {
    const page = await render({ overview: { drafts: { ok: true, value: [{ ...entry('d1'), status: 'draft' }] }, draftsHeld: true } });
    expect(link(page, t.overview.showAll)?.getAttribute('href')).toBe('/t/acme?breytingar=1');
  });

  it(`lists due notes well past ${LISTED}, as far as ${DUE_LISTED}, since none may go missing`, async () => {
    const page = await render({ together: { due: { ok: true, value: many(LISTED + 5, (i) => due(`n${i}`)) } }, showAll: true });
    expect(lines(page)).toHaveLength(LISTED + 5);
    expect(lines(page).map((line) => line.textContent)).not.toContain(t.people.notes.more);
    const full = { due: { ok: true as const, value: many(DUE_LISTED, (i) => due(`n${i}`)) }, moreDue: true };
    const all = await render({ together: full, showAll: true });
    expect(lines(all)).toHaveLength(DUE_LISTED + 1);
    // Never silently: the last line says that more are waiting (Einar, 2026-12-30).
    expect(lines(all)[DUE_LISTED]!.textContent).toBe(t.people.notes.more);
    // The short list has „Sýna allar“ for that.
    const few = await render({ together: full });
    expect(lines(few).map((line) => line.textContent)).not.toContain(t.people.notes.more);
    expect(link(few, t.overview.showAll)).toBeTruthy();
    // The way there also when the short view holds every note it was given, and more were found.
    expect(link(await render({ together: { due: { ok: true, value: [due('a')] }, moreDue: true } }), t.overview.showAll)).toBeTruthy();
    // Notes that could not be read are said to be that, and nothing more.
    const unread = await render({ together: { due: { ok: false, code: 'x' }, moreDue: true }, showAll: true });
    expect(lines(unread).map((line) => line.textContent)).not.toContain(t.people.notes.more);
  });

  it('says how many links don\'t work and how many work again, and leads to the list', async () => {
    const said = async (broken: number, repaired: number) => lines(await render({ together: { links: { ok: true, value: { broken, repaired, newest: '2026-12-20T09:00:00Z' } } } })).map((line) => line.querySelector('.home-line-t')!.textContent);
    expect(await said(2, 0)).toEqual(['2 tenglar virka ekki']);
    expect(await said(21, 1)).toEqual(['21 tengill virkar ekki1 tengill er kominn í lag']);
    expect(await said(0, 3)).toEqual(['3 tenglar eru komnir í lag']);
    const page = await render({ together: { links: { ok: true, value: { broken: 1, repaired: 0, newest: '2026-12-20T09:00:00Z' } } } });
    expect(link(page, t.people.review.look)?.getAttribute('href')).toBe('/t/acme/links');
  });

  it('leaves the links out once they were put away, until one is found or repaired after that', async () => {
    const newest = '2026-12-20T09:00:00Z';
    const seen = linksCookie('/t/acme', newest, true);
    expect(seen).toMatch(/^links_seen=\d+; Path=\/t\/acme; Max-Age=604800; SameSite=Lax; Secure$/);
    const linksSeen = seen.slice('links_seen='.length, seen.indexOf(';'));
    const at = async (found: string, cookie: string | undefined) => lines(await render({ linksSeen: cookie, together: { links: { ok: true, value: { broken: 1, repaired: 0, newest: found } } } })).length;
    expect(await at(newest, linksSeen)).toBe(0);
    expect(await at('2026-12-21T09:00:00Z', linksSeen)).toBe(1);
    expect(await at(newest, undefined)).toBe(1);
    expect(await at(newest, 'x')).toBe(1);
    // What couldn't be read is said all the same.
    expect(lines(await render({ linksSeen, together: { links: { ok: false, code: 'x' } } }))).toHaveLength(1);
  });

  it('says that the links could not be read, never that none is broken', async () => {
    const page = await render({ together: { links: { ok: false, code: 'x' } } });
    expect(lines(page).map((line) => line.textContent)).toEqual([expect.stringContaining(t.links.notRead)]);
  });

  it('keeps a note that fell due long ago, with its day and author', async () => {
    const page = await render({ together: { due: { ok: true, value: [due('old', { remind_on: '2024-02-01', written_on: '2024-01-05' })] } } });
    const [line] = lines(page);
    expect(line!.textContent).toContain('Færsla e-old');
    expect(line!.textContent).toContain('Athuga old');
    expect(line!.textContent).toContain('5. janúar 2024');
    expect(line!.querySelector('a')!.getAttribute('href')).toBe('/t/acme/news/e-old');
  });

  it.each<[string, Over, string]>([
    ['the dated notes', { together: { due: { ok: false, code: 'x' } } }, t.people.notes.notRead],
    ['the notes on the rows', { notes: { ok: false, code: 'x' } }, t.people.notes.notRead],
    ['the reviews', { together: { stale: { ok: false, code: 'x' } } }, t.people.review.notRead],
    ['the waiting alt texts', { missingAlt: null }, t.people.altsNotRead],
    ['the trash', { overview: { trashSoon: { ok: false, code: 'x' } } }, t.people.trashNotRead],
    ['the drafts', { overview: { drafts: { ok: false, code: 'x' } } }, t.editor.reference.loadError],
  ])('says so when %s could not be read, with „Reyna aftur“, and shows the rest', async (_name, over, message) => {
    const page = await render({ missingAlt: 3, ...over });
    const unread = lines(page).filter((line) => line.textContent?.includes(message));
    expect(unread).toHaveLength(1);
    expect(unread[0]!.querySelector('a')!.textContent).toBe(t.people.retry);
    expect(unread[0]!.querySelector('a')!.getAttribute('href')).toBe('/t/acme');
    if (over.missingAlt !== null) expect(text(page)).toContain('3 myndir bíða alt-texta');
  });

  it("shows a row's newest note with its author, and not again when it has a line of its own", async () => {
    const row = { overview: { waiting: { ok: true as const, value: [entry('e-a')] }, waitingTotal: 1 } };
    const quiet = note('a', { remind_on: null, written_on: '2026-12-29' });
    const page = await render({ ...row, notes: { ok: true, value: new Map([['e-a', quiet]]) } });
    expect(page.querySelector('.home-work-note')!.textContent).toContain('Athuga a');
    expect(text(page)).toContain('Birkir Valsson');
    const twice = await render({ ...row, notes: { ok: true, value: new Map([['e-a', note('a')]]) }, together: { due: { ok: true, value: [due('a')] } } });
    expect(twice.querySelector('.home-work-note')).toBeNull();
    expect(lines(twice)).toHaveLength(1);
  });

  it('names nobody when the names could not be read: a note has its day alone, and the reader\'s own is theirs all the same', async () => {
    const page = await render({
      people: { ok: false },
      overview: { waiting: { ok: true, value: [entry('e-mine'), entry('e-theirs')] }, waitingTotal: 2 },
      notes: { ok: true, value: new Map([['e-mine', note('mine', { remind_on: null, author_id: 'u1' })], ['e-theirs', note('theirs', { remind_on: null, written_on: '2026-12-29' })]]) },
      together: { due: { ok: true, value: [due('due')] }, changes: { ok: true, value: [changed('c')] } },
    });
    expect([...page.querySelectorAll('.home-work-note .home-note-by')].map((el) => el.textContent)).toEqual([expect.stringMatching(/^Þú, \S/), 'í gær']);
    expect(page.querySelector('.home-line .home-note-by')!.textContent).toBe('3. október');
    expect(page.querySelector('.home-changed')!.textContent).toContain('Færsla c');
    expect(page.querySelector('.home-changed .home-who')).toBeNull();
    expect(text(page)).not.toContain(t.home.otherEditor);
  });

  it('says of a stale type when it was last changed, with the way to look and to confirm it', async () => {
    const page = await render({ together: { stale: { ok: true, value: [stale('staff')] } } });
    const [line] = lines(page);
    expect(line!.textContent).toContain('Starfsfólk');
    expect(line!.textContent).toContain('Síðast breytt fyrir 9 mánuðum');
    expect(line!.querySelector('a')!.getAttribute('href')).toBe('/t/acme/staff');
    expect(line!.querySelector('button')!.getAttribute('aria-label')).toBe('Allt er rétt: Starfsfólk');
  });
});

describe('„Breytingar frá síðustu heimsókn“', () => {
  it(`lists ${SHOWN.changes} of the changes, naming who saved each, and the rest on request`, async () => {
    const together = { changes: { ok: true as const, value: [changed('a'), changed('b', 'staff'), changed('c', 'gone'), changed('d')] } };
    const page = await render({ together });
    const rows = [...page.querySelectorAll('.home-changed')];
    expect(rows).toHaveLength(SHOWN.changes);
    expect(rows[0]!.textContent).toContain('Fréttir · ');
    expect(text(page)).toContain('Birkir Valsson');
    expect(text(page)).toContain(t.home.litljomi);
    expect(text(page)).toContain(t.home.otherEditor);
    expect(link(page, t.overview.showAll)?.getAttribute('href')).toBe('/t/acme?breytingar=1');
    expect((await render({ together, showAll: true })).querySelectorAll('.home-changed')).toHaveLength(4);
  });

  it('says so when they could not be read', async () => {
    const page = await render({ together: { changes: { ok: false, code: 'x' } } });
    expect(page.querySelector('.home-changes')!.textContent).toContain(t.people.changes.notRead);
  });
});

describe('the photos that were sent (MD-10)', () => {
  it('says how many wait, with the way to them', async () => {
    const line = (page: Document) => page.querySelector('#home-photos')?.closest('li');
    const page = await render({ photos: { offered: true, waiting: 3 } });
    expect(line(page)!.textContent).toContain('3 aðsendar myndir til yfirferðar');
    expect(line(page)!.querySelector('a')!.getAttribute('href')).toBe('/t/acme/assets/requests');
    expect(line(await render({ photos: { offered: true, waiting: 21 } }))!.textContent).toContain('21 aðsend mynd til yfirferðar');
    expect(line(await render())).toBeUndefined();
  });

  it('says so when they could not be counted', async () => {
    expect((await render({ photos: { offered: true, waiting: null } })).querySelector('#home-photos-unread')!.textContent).toContain(t.photoRequests.notRead);
  });
});

describe('the quiet day (SI-02)', () => {
  const q = t.home.quiet;
  const quiet = (page: Document) => page.querySelector('.home-quiet')?.textContent ?? null;
  const list = (...what: string[]) => `${what.slice(0, -1).join(', ')}${q.and}${what.at(-1)}`;
  // 12:00 in Reykjavík, which is UTC.
  const said = (...what: string[]) => `${q.head} ${q.checked.replace('{time}', '12:00').replace('{what}', list(...what))}`;
  const all = [q.drafts, q.failed, q.notes, q.alts, q.review];
  const checked = q.links.replace('{day}', '28. des.');

  it('says that nothing waits, what was looked at and when', async () => {
    const page = await render();
    expect(quiet(page)).toBe(said(...all));
    expect(page.querySelector('.home-work')).toBeNull();
  });

  it('names the link check, with the day it last looked, where it has looked', async () => {
    expect(quiet(await render({ together: { linksCheckedAt: { ok: true, value: '2026-12-28T03:00:00Z' } } }))).toBe(said(...all, checked));
  });

  it.each<[string, Over, string[]]>([
    ['no site to publish to', { overview: { publishing: { ok: true, value: false } } }, [q.drafts, q.notes, q.alts, q.review]],
    ['no pictures', { has: { alts: false, review: true } }, [q.drafts, q.failed, q.notes, q.review]],
    ['nothing that goes stale', { has: { alts: true, review: false } }, [q.drafts, q.failed, q.notes, q.alts]],
    ['photos can be asked for', { photos: { offered: true, waiting: 0 } }, [...all, q.photos]],
    ['none of the three', { overview: { publishing: { ok: true, value: false } }, has: { alts: false, review: false } }, [q.drafts, q.notes]],
  ])('never names what the tenant has not: %s', async (_name, over, what) => {
    expect(quiet(await render(over))).toBe(said(...what));
  });

  it.each<[string, Over]>([
    ['an entry waits', { overview: { waiting: { ok: true, value: [entry('a')] }, waitingTotal: 1 } }],
    ['a change waits that could not be listed', { overview: { waitingTotal: 1 } }],
    ['a draft was held back', { overview: { draftsHeld: true } }],
    ['a draft', { overview: { drafts: { ok: true, value: [{ ...entry('d'), status: 'draft' }] } } }],
    ['a note is due', { together: { due: { ok: true, value: [due('a')] } } }],
    ['a type is stale', { together: { stale: { ok: true, value: [stale('staff')] } } }],
    ['a picture lacks its text', { missingAlt: 1 }],
    ['a photo was sent', { photos: { offered: true, waiting: 1 } }],
    ['the photos could not be counted', { photos: { offered: true, waiting: null } }],
    ['a link is broken', { together: { links: { ok: true, value: { broken: 1, repaired: 0, newest: null } } } }],
    ['a link is repaired', { together: { links: { ok: true, value: { broken: 0, repaired: 1, newest: null } } } }],
    ['a broken link\'s line was put away', { together: { links: { ok: true, value: { broken: 1, repaired: 0, newest: '2027-01-02T12:00:00Z' } } }, linksSeen: String(Date.parse('2027-01-02T12:00:00Z')) }],
    ['the trash empties soon', { overview: { trashSoon: { ok: true, value: { count: 1, soonest: '2027-01-02T12:00:00Z' } } } }],
    ['what was published could not be read', { overview: { publishing: { ok: false, code: 'x' } } }],
    ['the drafts could not be read', { overview: { drafts: { ok: false, code: 'x' } } }],
    ['the waiting rows could not be read', { overview: { waiting: { ok: false, code: 'x' } } }],
    ['the dated notes could not be read', { together: { due: { ok: false, code: 'x' } } }],
    ['the rows\' notes could not be read', { notes: { ok: false, code: 'x' } }],
    ['the reviews could not be read', { together: { stale: { ok: false, code: 'x' } } }],
    ['the alt texts could not be counted', { missingAlt: null }],
    ['the links could not be read', { together: { links: { ok: false, code: 'x' } } }],
    ['the day of the link check could not be read', { together: { linksCheckedAt: { ok: false, code: 'x' } } }],
    ['the trash could not be read', { overview: { trashSoon: { ok: false, code: 'x' } } }],
    ['what is set to happen could not be read', { together: { agenda: { ok: false, code: 'x' } } }],
    ['what others changed could not be read', { together: { changes: { ok: false, code: 'x' } } }],
  ])('says nothing of a quiet day when %s', async (_name, over) => {
    expect(quiet(await render(over))).toBeNull();
  });

  it('says so beside a change that is set to be published by itself, which the site\'s state still counts', async () => {
    const page = await render({ overview: { band: { heading: '1 breyting bíður birtingar.', tag: true, lastPublished: '2026-12-28T10:00:00Z', viewChanges: true, siteUrl: null } } });
    expect(quiet(page)).toBe(said(...all));
    expect(page.querySelector('.home-work')).toBeNull();
    expect(page.querySelector('.home-dot-wait')).not.toBeNull();
    expect(page.querySelector('.home-status')!.textContent).not.toContain(t.overview.lastPublished);
  });

  it('stays quiet beside what others changed, which asks nothing of the reader', async () => {
    expect(quiet(await render({ together: { changes: { ok: true, value: [changed('a')] } } }))).toBe(said(...all));
  });
});
