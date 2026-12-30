// „Virkni“ and „Ritstjórar“ on the start page (editor/home/People.tsx): how the diary opens, and who is
// listed. What its lines say is editor/server/activity-lines.test.ts's, and „Sýna eldri“ activity-log.test.tsx's.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ACTIVITY_LIMIT, groupActivity } from '@/editor/activity';
import type { ActivityCursor, ActivityRow } from '@/editor/history';
import { t } from '@/i18n/is';

vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));

const { Activity, Editors } = await import('../People');
const { AloneEditors } = await import('../AloneEditors');
type People = import('../People').People;

const NOW = new Date('2026-12-18T12:00:00Z');
const PEOPLE: People = {
  ok: true,
  you: 'me',
  people: [
    { id: 'me', name: 'Anna Jónsdóttir', litljomi: false },
    { id: 'bjarki', name: 'Bjarki Pálsson', litljomi: false },
    { id: 'staff', name: null, litljomi: true },
  ],
  invitations: 0,
};

describe('the diary opens', () => {
  /** `n` publications, two hours apart, the newest at `at`. */
  const publications = (n: number, at: string): ActivityRow[] =>
    Array.from({ length: n }, (_, i) => ({
      at: new Date(Date.parse(at) - i * 7_200_000).toISOString(), key: `p:${i}`, kind: 'published', actor: 'bjarki', entry_id: `e${i}`, entry_type: 'news', title: `Frétt ${i}`, slug: null,
      first_published_at: null, archived_at: null, latest: false, confirmed_at: null, asset_id: null, filename: null, mime: null, fields: null,
    }));
  const render = async (rows: ActivityRow[] | null, next: ActivityCursor | null = null) => {
    const activity = rows ? { ok: true as const, value: { groups: groupActivity(rows), next, states: new Map(), thumbs: new Map(), files: new Set<string>() } } : { ok: false as const, code: '42501' };
    return renderToStaticMarkup(await Activity({ activity, peoplePromise: Promise.resolve(PEOPLE), tenantSlug: 'acme', structure: [{ type: 'news', label: 'Fréttir' }], typeLabel: () => 'Fréttir', showWaiting: false, now: NOW }));
  };
  const count = (html: string) => html.split('data-line').length - 1;
  const NEXT = { at: '2026-12-01T00:00:00Z', key: 'p:9' };

  it('with its people named, and the end of the record said', async () => {
    const html = await render(publications(2, '2026-12-18T10:00:00Z'));
    expect(html).toContain('Bjarki Pálsson birti ');
    expect(html).toContain('href="/t/acme/news/e0"');
    expect(html).toContain(t.home.olderNone);
    expect(html).not.toContain(t.home.older);
  });

  it(`with ${ACTIVITY_LIMIT} lines at most, and the rest a press away though nothing older remains to be read`, async () => {
    const html = await render(publications(ACTIVITY_LIMIT + 2, '2026-12-18T10:00:00Z'));
    expect(count(html)).toBe(ACTIVITY_LIMIT);
    expect(html).toContain(t.home.older);
    expect(html).not.toContain(t.home.olderNone);
  });

  it('without a line after thirty quiet days, says so, and offers the older ones', async () => {
    const html = await render(publications(2, '2026-11-18T11:59:59Z'), NEXT);
    expect(html).toContain(t.home.noActivity);
    expect(count(html)).toBe(0);
    expect(html).toContain(t.home.older);
    expect(await render(publications(2, '2026-11-18T12:00:00Z'), NEXT)).not.toContain(t.home.noActivity);
  });

  it('claims no quiet month when the activity could not be read, and offers to read it again', async () => {
    const html = await render(null);
    expect(html).not.toContain(t.home.noActivity);
    expect(html).not.toContain(t.home.olderNone);
    expect(html).toContain(t.home.failed);
    expect(html).toContain(t.home.olderRetry);
  });

  it('for a tenant where nothing has happened', async () => {
    const html = await render([]);
    expect(html).toContain(t.home.noActivity);
    expect(html).toContain(t.home.olderNone);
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

  it('calls a reader without a name „Þú“ alone, never „Annar ritstjóri“', async () => {
    const people = PEOPLE as Extract<People, { ok: true }>;
    const html = await renderEditors({ ...people, people: [{ id: 'me', name: null, litljomi: false }, people.people[1]!] });
    expect(html).toContain(`<span>${t.home.you}</span>`);
    expect(html).not.toContain(t.home.otherEditor);
    expect(html).not.toContain(t.home.youSuffix);
  });

  // „One editor“: Litljómi's account does not count as a second (PP-10).
  const alone = () => ({ ...(PEOPLE as Extract<People, { ok: true }>), people: [(PEOPLE as Extract<People, { ok: true }>).people[0]!, (PEOPLE as Extract<People, { ok: true }>).people[2]!] });
  const element = (people: People) => Editors({ peoplePromise: Promise.resolve(people), tenantSlug: 'acme' });

  it('to the one editor there is, is the card with the word about it', async () => {
    expect((await element(alone()))?.type).toBe(AloneEditors);
  });

  it('has no word about it once an invitation waits', async () => {
    const html = await renderEditors({ ...alone(), invitations: 1 });
    expect(html).toContain('Anna Jónsdóttir');
    expect(html).not.toContain(t.people.alone.text);
  });

  it("says nothing of it to Litljómi, and nothing at all without names", async () => {
    expect(await element({ ...alone(), you: 'staff' })).toBeNull();
    expect(await element({ ok: false })).toBeNull();
  });
});
