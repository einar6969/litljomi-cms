// „Virkni“ and „Ritstjórar“ on the start page (editor/home/People.tsx): who each row names, from the
// names privileged/editors gives, and never a guess. An account marked as Litljómi's is „Litljómi“
// for a publication only (decision 95); its save or trashing names nobody (decision 94.5).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ActivityDay, ActivityKind } from '@/editor/activity';
import { t } from '@/i18n/is';

vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('@/editor/EntryThumb', () => ({ EntryThumb: () => <span data-thumb="" /> }));

const { Activity, Editors } = await import('../People');
type People = import('../People').People;

const NOW = new Date('2026-12-18T12:00:00Z');
const PEOPLE: People = {
  ok: true,
  you: 'me',
  people: [
    { id: 'me', name: 'Anna Jónsdóttir', litljomi: false },
    { id: 'bjarki', name: 'Bjarki Pálsson', litljomi: false },
    { id: 'nameless', name: null, litljomi: false },
    { id: 'staff', name: null, litljomi: true },
  ],
  invitations: 0,
};
const day = (kind: ActivityKind, actor: string | null): ActivityDay[] => [
  { key: '2026-12-18', events: [{ kind, at: '2026-12-18T10:00:00Z', actor, entry: { id: 'e1', type: 'news', title: 'Frétt', slug: 'frett', first_published_at: '2026-12-01T00:00:00Z', archived_at: null } }] },
];
const render = async (days: ActivityDay[], people: People = PEOPLE) =>
  renderToStaticMarkup(await Activity({ days, peoplePromise: Promise.resolve(people), tenantSlug: 'acme', structure: [{ type: 'news', label: 'Fréttir' }], typeLabel: () => 'Fréttir', thumbs: new Map(), now: NOW }));
const who = (html: string) => html.match(/<span class="home-ev-who">([^<]*)<\/span>/)?.[1];

describe('the timeline names', () => {
  it.each([
    ['the reader', 'me', 'published', `${t.home.you} ${t.home.verbs.published.you}`],
    ['an editor by name', 'bjarki', 'saved', `Bjarki Pálsson ${t.home.verbs.saved.other}`],
    ['a member without a name', 'nameless', 'trashed', `${t.home.otherEditor} ${t.home.verbs.trashed.other}`],
    ['someone who no longer edits the tenant', 'gone', 'published', `${t.home.otherEditor} ${t.home.verbs.published.other}`],
    ["Litljómi's account, for a publication", 'staff', 'published', `${t.home.litljomi} ${t.home.verbs.published.other}`],
  ] as const)('%s', async (_name, actor, kind, line) => {
    expect(who(await render(day(kind, actor)))).toBe(line);
  });

  it.each([['saved'], ['trashed']] as const)("nobody for a %s by Litljómi's account", async (kind) => {
    const html = await render(day(kind, 'staff'));
    expect(who(html)).toBe(t.home.savedByNobody);
    expect(html).not.toContain(t.home.litljomi);
  });

  it('nobody for a save no editor wrote', async () => {
    expect(who(await render(day('saved', null)))).toBe(t.home.savedByNobody);
  });

  it('only the reader and "another editor" when the names could not be read', async () => {
    expect(who(await render(day('published', 'bjarki'), { ok: false }))).toBe(`${t.home.otherEditor} ${t.home.verbs.published.other}`);
  });

  it('says so when nothing happened', async () => {
    expect(await render([])).toContain(t.home.noActivity);
  });
});

describe('„Ritstjórar“', () => {
  const renderEditors = async (people: People) => renderToStaticMarkup((await Editors({ peoplePromise: Promise.resolve(people), tenantSlug: 'acme' })) ?? <></>);

  it("lists the tenant's editors, the reader marked, without Litljómi's accounts", async () => {
    const html = await renderEditors(PEOPLE);
    expect(html).toContain('Anna Jónsdóttir');
    expect(html).toContain('Bjarki Pálsson');
    expect(html).not.toContain(t.home.litljomi);
  });

  it('is not there for one editor alone, or without names', async () => {
    expect(await renderEditors({ ...PEOPLE, people: [PEOPLE.people[0]!, PEOPLE.people[3]!] })).toBe('');
    expect(await renderEditors({ ok: false })).toBe('');
  });
});
